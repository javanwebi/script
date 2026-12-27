import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';
import type { RequestHandler } from 'express';
import { redactSensitiveText } from './db.ts';
import type { CrmDatabase, CrmRepositoryAdapter, OutboxEvent } from './db.ts';
import { PostgresCrmRepository } from './postgresRepository.ts';
import { signalCrmRevision } from './revisionSignal.ts';

type SnapshotStore = {
  snapshot: CrmDatabase;
  original: CrmDatabase;
  committed: boolean;
  claimedWebhookEventIds: string[];
  pendingOutboxEvents: OutboxEvent[];
  flushPromise?: Promise<void>;
};

type VersionedSnapshot = {
  snapshot: CrmDatabase;
  revision: string;
  loadedAt: number;
  fullLoadedAt: number;
};

type RuntimeRepository = Pick<
  PostgresCrmRepository,
  'readVersioned' | 'update' | 'createBackup' | 'listBackups' | 'restoreBackup' | 'claimWebhookEventId' | 'failWebhookEventIds'
> & Partial<Pick<PostgresCrmRepository, 'readRevision'>>;

export class CrmPostgresWriteConflict extends Error {
  public readonly statusCode = 409;

  constructor() {
    super('اطلاعات این پرونده هم‌زمان توسط کاربر دیگری تغییر کرده است. صفحه را تازه‌سازی کنید و دوباره تلاش کنید.');
    this.name = 'CrmPostgresWriteConflict';
  }
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Adapts the legacy synchronous CRM domain handlers to an awaited PostgreSQL
 * transaction at the HTTP boundary. Every request receives an isolated
 * snapshot; writes are committed before its response is sent. No JSON fallback
 * is available when this adapter is installed.
 */
export function createPostgresCrmRuntime(repository: RuntimeRepository = new PostgresCrmRepository()) {
  const storage = new AsyncLocalStorage<SnapshotStore>();
  const cacheTtlMs = 1_000;
  // Some infrastructure metadata (session activity, audit) can change without
  // advancing the business revision, so periodically rebuild the full snapshot.
  const maxSnapshotAgeMs = 30_000;
  let cache: VersionedSnapshot | null = null;
  let loadPromise: { generation: number; promise: Promise<VersionedSnapshot> } | null = null;
  let cacheGeneration = 0;

  const invalidate = () => {
    cacheGeneration += 1;
    cache = null;
  };

  async function loadCachedSnapshot(): Promise<VersionedSnapshot> {
    if (cache && Date.now() - cache.loadedAt < cacheTtlMs) return cache;
    const generationAtStart = cacheGeneration;
    if (!loadPromise || loadPromise.generation !== generationAtStart) {
      const candidate = cache;
      const promise = (async () => {
        if (candidate && Date.now() - candidate.fullLoadedAt < maxSnapshotAgeMs && repository.readRevision && await repository.readRevision() === candidate.revision) {
          return { snapshot: candidate.snapshot, revision: candidate.revision, fullLoadedAt: candidate.fullLoadedAt };
        }
        return { ...await repository.readVersioned(), fullLoadedAt: Date.now() };
      })().then((loaded) => {
          const entry: VersionedSnapshot = {
            snapshot: loaded.snapshot,
            revision: loaded.revision,
            loadedAt: Date.now(),
            fullLoadedAt: loaded.fullLoadedAt,
          };
          if (cacheGeneration === generationAtStart) cache = entry;
          return entry;
        })
        .finally(() => {
          if (loadPromise?.promise === promise) loadPromise = null;
        });
      loadPromise = { generation: generationAtStart, promise };
    }
    const loaded = await loadPromise.promise;
    // A write may have invalidated the cache while the read was in flight.
    if (cacheGeneration !== generationAtStart) return loadCachedSnapshot();
    return loaded;
  }

  async function createStore(readOnly = false): Promise<SnapshotStore> {
    const loaded = await loadCachedSnapshot();
    // These explicitly read-only endpoints never mutate repository data. They can
    // safely share the immutable cached snapshot instead of cloning every CRM row.
    const snapshot = readOnly ? loaded.snapshot : clone(loaded.snapshot);
    return {
      snapshot,
      // Read-only requests share the same reference; writes always receive an isolated copy.
      original: loaded.snapshot,
      committed: false,
      claimedWebhookEventIds: [],
      pendingOutboxEvents: [],
    };
  }

  function currentStore(): SnapshotStore {
    const store = storage.getStore();
    if (!store) {
      throw new Error('CRM_POSTGRES_REQUEST_CONTEXT_REQUIRED: business data must be accessed inside an HTTP request or an explicit background transaction.');
    }
    if (store.committed || store.flushPromise) {
      throw new Error('CRM_POSTGRES_REQUEST_ALREADY_COMMITTED: writes after the response boundary are not allowed.');
    }
    return store;
  }

  async function rollback(store: SnapshotStore, reason: string): Promise<void> {
    if (store.committed) return;
    store.committed = true;
    invalidate();
    const claimed = [...store.claimedWebhookEventIds];
    store.claimedWebhookEventIds = [];
    if (claimed.length) {
      await repository.failWebhookEventIds(claimed, reason).catch((error) => {
        console.error('CRM_WEBHOOK_CLAIM_RELEASE_FAILED', redactSensitiveText(error instanceof Error ? error.message : String(error), 200));
      });
    }
  }

  async function claimWebhookEventId(eventId: string): Promise<'claimed' | 'processed' | 'processing'> {
    const store = currentStore();
    const claimed = await repository.claimWebhookEventId(eventId);
    if (claimed === 'claimed') {
      store.claimedWebhookEventIds.push(eventId);
      invalidate();
    }
    return claimed;
  }

  async function flush(store: SnapshotStore): Promise<void> {
    if (store.flushPromise) return store.flushPromise;
    const pending = (async () => {
      const roots = (Object.keys(store.snapshot) as (keyof CrmDatabase)[])
        .filter((root) => root !== 'meta' && !isDeepStrictEqual(store.original[root], store.snapshot[root]));

      if (!roots.length && !store.claimedWebhookEventIds.length && !store.pendingOutboxEvents.length) {
        store.committed = true;
        return;
      }

      const commit = () => repository.update(roots, (latest) => {
        for (const root of roots) {
          if (!isDeepStrictEqual(latest[root], store.original[root])) {
            throw new CrmPostgresWriteConflict();
          }
          (latest as any)[root] = clone((store.snapshot as any)[root]);
        }
      }, {
        completeWebhookEventIds: store.claimedWebhookEventIds,
        outboxEvents: store.pendingOutboxEvents,
        scopedReplacement: true,
      });
      // PostgreSQL guarantees these errors abort the transaction. Retry only
      // those explicit failures; never retry an ambiguous connection failure.
      for (let attempt = 0; ; attempt++) {
        try {
          await commit();
          break;
        } catch (error) {
          const code = (error as { code?: string } | null)?.code;
          if (attempt >= 2 || (code !== '40001' && code !== '40P01')) throw error;
          await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
        }
      }
      store.claimedWebhookEventIds = [];
      store.pendingOutboxEvents = [];

      invalidate();
      store.committed = true;
      signalCrmRevision();
    })().catch(async (error) => {
      await rollback(store, error instanceof Error ? error.message : 'CRM transaction failed');
      throw error;
    });
    store.flushPromise = pending;
    return pending;
  }

  const adapter: CrmRepositoryAdapter = {
    read: () => currentStore().snapshot,
    update: (mutator, outboxEvents) => {
      const store = currentStore();
      // Capture outbox events from options or from the mutator return value,
      // so they are inserted in the same PostgreSQL transaction as the
      // business data when flush() commits.
      const paramEvents = (outboxEvents || []).slice();
      // A GET may attempt to record an audit log. Never mutate the shared read snapshot.
      if (store.snapshot === store.original) store.snapshot = clone(store.snapshot);
      const before = clone(store.snapshot);
      try {
        const result = mutator(store.snapshot) as unknown;
        if (result && typeof (result as any).then === 'function') {
          throw new Error('CRM mutation callbacks must be synchronous; await external work before calling crmRepo.update().');
        }
        const mutatorEvents = Array.isArray(result) ? result : [];
        store.pendingOutboxEvents = [...paramEvents, ...mutatorEvents];
      } catch (error) {
        store.snapshot = before;
        store.pendingOutboxEvents = [];
        throw error;
      }
      return store.snapshot;
    },
    createBackup: (reason) => repository.createBackup(reason),
    listBackups: () => repository.listBackups(),
    restoreBackup: (fileName) => repository.restoreBackup(fileName),
  };

  const middleware: RequestHandler = (req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();

    const readOnlyRequest =
      process.env.DATABASE_SCHEMA === 'adopted' && process.env.CRM_SHARED_DATABASE_APPROVED === '1' &&
      req.method === 'GET' &&
      (
        req.path === '/api/auth/status' ||
        req.path === '/api/crm/auth/status' ||
        req.path === '/api/crm/bootstrap' ||
        req.path === '/api/crm/bootstrap/version' ||
        /^\/api\/crm\/modules\/(contacts|inquiries|deals|proformas|orders|payments|activities|supply|shipments|returns|cheques)$/.test(req.path)
      );

    const snapshotStartedAt = performance.now();
    void createStore(readOnlyRequest).then((store) => {
      res.append('Server-Timing', `crm-snapshot;dur=${(performance.now() - snapshotStartedAt).toFixed(1)}`);
      const originalEnd = res.end.bind(res);
      let endStarted = false;

      (res as any).end = (...args: any[]) => {
        if (endStarted) return res;
        endStarted = true;
        // Failed responses must discard staged business mutations.
        if (res.statusCode >= 400 || res.destroyed || req.aborted) {
          void rollback(store, 'HTTP ' + res.statusCode + ' response; webhook business operation was not committed')
            .finally(() => originalEnd(...args));
          return res;
        }
        const commitStartedAt = performance.now();
        void flush(store)
          .then(() => {
            if (!res.headersSent) res.append('Server-Timing', `crm-commit;dur=${(performance.now() - commitStartedAt).toFixed(1)}`);
            originalEnd(...args);
          })
          .catch((error: unknown) => {
            invalidate();
            const conflict = error instanceof CrmPostgresWriteConflict;
            const statusCode = conflict ? 409 : 500;
            console.error(
              'CRM_POSTGRES_RUNTIME_COMMIT_FAILED',
              redactSensitiveText(error instanceof Error ? error.message : String(error), 240),
            );

            if (res.headersSent) {
              (res as any).destroy(error instanceof Error ? error : undefined);
              return;
            }

            res.statusCode = statusCode;
            res.removeHeader('Content-Length');
            res.removeHeader('ETag');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            const body = conflict
              ? { ok: false, code: 'CRM_WRITE_CONFLICT', error: 'اطلاعات هم‌زمان تغییر کرده است؛ صفحه را تازه‌سازی کنید و دوباره تلاش کنید.' }
              : { ok: false, code: 'CRM_DATABASE_COMMIT_FAILED', error: 'ذخیره اطلاعات در دیتابیس CRM انجام نشد؛ تغییری به‌عنوان موفق ثبت نشده است.' };
            originalEnd(JSON.stringify(body));
          });
        return res;
      };

      const invalidateAfterResponse = () => {
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) invalidate();
      };
      res.once('finish', invalidateAfterResponse);
      res.once('close', () => {
        if (!endStarted) void rollback(store, 'Client connection closed before CRM response commit');
        invalidateAfterResponse();
      });

      storage.run(store, () => next());
    }).catch(next);
  };

  async function runWithSnapshot<T>(operation: () => Promise<T> | T): Promise<T> {
    if (storage.getStore()) return await operation();
    const store = await createStore();
    return storage.run(store, async () => {
      try {
        const result = await operation();
        await flush(store);
        return result;
      } catch (error) {
        // Never commit staged changes when an enclosing operation fails.
        await rollback(store, error instanceof Error ? error.message : 'CRM background operation failed');
        throw error;
      }
    });
  }

  async function warm(): Promise<void> {
    await loadCachedSnapshot();
  }

  const runtime = { adapter, middleware, warm, invalidate, runWithSnapshot, claimWebhookEventId };
  activeRuntime = runtime;
  return runtime;
}

type ActiveRuntime = ReturnType<typeof createPostgresCrmRuntime>;
let activeRuntime: ActiveRuntime | null = null;

/** Run poller/background work through the same PostgreSQL snapshot and commit boundary. */
export async function claimPostgresCrmWebhookEvent(eventId: string): Promise<'claimed' | 'processed' | 'processing'> {
  if (!activeRuntime) throw new Error('CRM_POSTGRES_RUNTIME_NOT_INSTALLED');
  return activeRuntime.claimWebhookEventId(eventId);
}

export async function runWithPostgresCrmSnapshot<T>(operation: () => Promise<T> | T): Promise<T> {
  if (!activeRuntime) {
    throw new Error('CRM_POSTGRES_RUNTIME_NOT_INSTALLED');
  }
  return activeRuntime.runWithSnapshot(operation);
}
