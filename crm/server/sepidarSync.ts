import {
  isSepidarV101Resource, previewSepidarV101Resource, verifySepidarV101Connection,
  sepidarReadSessionBinding, SepidarV101Error, type SepidarV101Resource,
} from './sepidarV101Customer.ts';

type Credentials = { loginToken: string; apiKey?: string };
type Row = Awaited<ReturnType<typeof previewSepidarV101Resource>>['sample'][number];
export type SepidarSnapshot = {
  sourceBinding: string;
  resource: SepidarV101Resource;
  readAt: string;
  rows: Row[];
};
export type SepidarSnapshotSink = {
  // Implement with an isolated, transactional PostgreSQL adapter. Replace only the
  // source snapshot, never delete local CRM business records because a row is absent.
  // Reject obsolete connection bindings; preserve last committed snapshot on failure.
  commit(snapshot: SepidarSnapshot): Promise<void>;
};
type Cycle = { status: 'ok' | 'partial' | 'failed' | 'authorization_required'; updated: SepidarV101Resource[]; failed: SepidarV101Resource[] };
type Options = {
  connection: () => Promise<{env: NodeJS.ProcessEnv; credentials: Credentials; resources: SepidarV101Resource[]}>;
  sink: SepidarSnapshotSink;
  request?: typeof fetch;
  intervalMs?: number;
};

const defaultInterval = 30_000;
const maxBackoff = 300_000;

function authorizationError(error: unknown) {
  return error instanceof SepidarV101Error && (error.status === 401 || error.status === 403);
}

/**
 * Server-side polling core. Explicit activation by the runtime owner only.
 * Does not store credentials or wire to the existing JSON repository. The caller
 * must supply a verified durable connection and transactional source snapshot sink.
 */
export function createSepidarSyncWorker(options: Options) {
  const interval = options.intervalMs ?? defaultInterval;
  if (!Number.isSafeInteger(interval) || interval < 15_000 || interval > maxBackoff)
    throw new RangeError('SEPIDAR_SYNC_INTERVAL_INVALID');
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<Cycle> | undefined;
  let failures = 0;
  let generation = 0;
  const request = options.request ?? fetch;

  async function cycle(): Promise<Cycle> {
    const updated: SepidarV101Resource[] = [];
    const failed: SepidarV101Resource[] = [];
    try {
      const {env, credentials, resources} = await options.connection();
      if (!resources.length || resources.some(r => !isSepidarV101Resource(r)) ||
          new Set(resources).size !== resources.length)
        throw new Error('SEPIDAR_SYNC_SELECTION_INVALID');
      const sourceBinding = sepidarReadSessionBinding(env);
      await verifySepidarV101Connection(env, credentials, request);
      // Sequential requests avoid an unbounded load on the accounting server.
      for (const resource of resources) {
        try {
          const result = await previewSepidarV101Resource(env, {...credentials, resource, full: true}, request);
          if (result.truncated || result.total !== result.sample.length)
            throw new Error('SEPIDAR_SYNC_INCOMPLETE_SNAPSHOT');
          await options.sink.commit({sourceBinding, resource, readAt: result.readAt, rows: result.sample});
          updated.push(resource);
        } catch (error) {
          failed.push(resource);
          if (authorizationError(error))
            return {status: 'authorization_required', updated, failed};
        }
      }
      return {status: failed.length ? (updated.length ? 'partial' : 'failed') : 'ok', updated, failed};
    } catch (error) {
      return {status: authorizationError(error) ? 'authorization_required' : 'failed', updated, failed};
    }
  }

  function runOnce(): Promise<Cycle> {
    if (inFlight) return inFlight;
    const pending = cycle();
    inFlight = pending;
    void pending.finally(() => { if (inFlight === pending) inFlight = undefined; });
    return pending;
  }

  function schedule(epoch: number, delay: number) {
    if (!running || epoch !== generation) return;
    timer = setTimeout(() => { void tick(epoch); }, delay);
    timer.unref();
  }

  async function tick(epoch: number) {
    if (!running || epoch !== generation) return;
    const result = await runOnce();
    if (!running || epoch !== generation) return;
    if (result.status === 'authorization_required') {
      running = false; // Operator must supply a valid pre-issued token; never POST to login.
      return;
    }
    failures = result.status === 'ok' ? 0 : Math.min(failures + 1, 8);
    schedule(epoch, Math.min(maxBackoff, interval * 2 ** failures));
  }

  return {
    runOnce,
    start() {
      if (running) return;
      running = true;
      failures = 0;
      void tick(++generation);
    },
    stop() {
      // Already-running reads may finish; the sink must fence revoked bindings.
      running = false;
      generation++;
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
    isRunning: () => running,
  };
}
