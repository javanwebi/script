// Process-local wakeup after durable commits. The bounded wait also recovers
// writes from other processes, missed events and reconnects. No record data is sent.
const waiters = new Set<() => void>();
let generation = 0;
export function crmRevisionGeneration() { return generation; }
export function signalCrmRevision() {
  generation += 1;
  for (const wake of [...waiters]) wake();
}
export function waitForCrmRevision(since: number, signal: AbortSignal, timeoutMs = 20_000): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  if (generation !== since) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = (changed: boolean) => {
      clearTimeout(timer);
      waiters.delete(wake);
      signal.removeEventListener('abort', abort);
      resolve(changed);
    };
    const wake = () => finish(true);
    const abort = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    waiters.add(wake);
    signal.addEventListener('abort', abort, { once: true });
  });
}
