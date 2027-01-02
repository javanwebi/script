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
};

type RuntimeRepository = Pick<
  PostgresCrmRepository,
  'readVersioned' | 'readRevision' | 'update' | 'createBackup' | 'listBackups' | 'restoreBackup' | 'claimWebhookEventId' | 'failWebhookEventIds'
>;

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

const MISSING_VALUE = Symbol('crm-runtime-missing');

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function copyMergeValue(value: unknown): unknown {
  return value === MISSING_VALUE ? MISSING_VALUE : clone(value);
}

/**
 * Three-way merge request-local changes onto the latest committed snapshot.
 * Arrays of records are keyed by stable id; objects merge by field. Concurrent
 * edits to the same scalar/array field still conflict instead of overwriting.
 */
function mergeConcurrentValue(original: unknown, staged: unknown, latest: unknown): unknown {
  if (isDeepStrictEqual(staged, original)) return copyMergeValue(latest);
  if (isDeepStrictEqual(latest, original)) return copyMergeValue(staged);
  if (isDeepStrictEqual(staged, latest)) return copyMergeValue(staged);

  if (Array.isArray(original) && Array.isArray(staged) && Array.isArray(latest)) {
    const toStableMap = (items: unknown[]) => {
      const map = new Map<string, Record<string, unknown>>();
      for (const item of items) {
        if (!isPlainRecord(item) || !('id' in item) ||
          !(['string', 'number'].includes(typeof item.id)) || String(item.id).length === 0) {
          return null;
        }
        const id = String(item.id);
        if (map.has(id)) return null;
        map.set(id, item);
      }
      return map;
    };
    const originalMap = toStableMap(original);
    const stagedMap = toStableMap(staged);
    const latestMap = toStableMap(latest);
    if (!originalMap || !stagedMap || !latestMap) throw new CrmPostgresWriteConflict();

    const changedIds = [...new Set([...originalMap.keys(), ...stagedMap.keys()])]
      .filter(id => !isDeepStrictEqual(
        originalMap.has(id) ? originalMap.get(id) : MISSING_VALUE,
        stagedMap.has(id) ? stagedMap.get(id) : MISSING_VALUE,
      ));
    const merged = latest.map(item => clone(item));
    for (const id of changedIds) {
      const before = originalMap.has(id) ? originalMap.get(id) : MISSING_VALUE;
      const after = stagedMap.has(id) ? stagedMap.get(id) : MISSING_VALUE;
      const current = latestMap.has(id) ? latestMap.get(id) : MISSING_VALUE;
      const value = mergeConcurrentValue(before, after, current);
      const index = merged.findIndex(item => isPlainRecord(item) && String(item.id) === id);
      if (value === MISSING_VALUE) {
        if (index >= 0) merged.splice(index, 1);
      } else if (index >= 0) {
        merged[index] = value as Record<string, unknown>;
      } else {
        merged.push(value as Record<string, unknown>);
      }
    }
    return merged;
  }

  if (isPlainRecord(original) && isPlainRecord(staged) && isPlainRecord(latest)) {
    const merged: Record<string, unknown> = clone(latest);
    const keys = new Set([...Object.keys(original), ...Object.keys(staged)]);
    for (const key of keys) {
      const before = Object.prototype.hasOwnProperty.call(original, key) ? original[key] : MISSING_VALUE;
      const after = Object.prototype.hasOwnProperty.call(staged, key) ? staged[key] : MISSING_VALUE;
      if (isDeepStrictEqual(before, after)) continue;
      const current = Object.prototype.hasOwnProperty.call(latest, key) ? latest[key] : MISSING_VALUE;
      const value = mergeConcurrentValue(before, after, current);
      if (value === MISSING_VALUE) delete merged[key];
      else merged[key] = value;
    }
    return merged;
  }

  throw new CrmPostgresWriteConflict();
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
  let cache: VersionedSnapshot | null = null;
  let loadPromise: { generation: number; promise: Promise<VersionedSnapshot> } | null = null;
  let cacheGeneration = 0;

  const invalidate = () => {
    cacheGeneration += 1;
    cache = null;
  };

  async function loadCachedSnapshot(): Promise<VersionedSnapshot> {
    if (cache && Date.now() - cache.loadedAt < cacheTtlMs) return cache;
    // Cache expired: check revision before doing a full snapshot read.
    // If the revision hasn't changed, refresh the TTL without re-reading.
    if (cache) {
      try {
        const currentRevision = await repository.readRevision();
        if (currentRevision === cache.revision) {
          cache.loadedAt = Date.now();
          return cache;
        }
      } catch {
        // Revision check unavailable — fall through to full read.
      }
    }
    const generationAtStart = cacheGeneration;
    // Check the cheap transactional revision marker before rebuilding the full
    // relational snapshot. Most reads happen while CRM data is unchanged.
    if (cache && repository.readRevision) {
      const currentRevision = await repository.readRevision();
      if (cacheGeneration !== generationAtStart) return loadCachedSnapshot();
      if (currentRevision === cache.revision) {
        cache = { ...cache, loadedAt: Date.now() };
        return cache;
      }
    }
    if (!loadPromise || loadPromise.generation !== generationAtStart) {
      const promise = repository.readVersioned()
        .then((loaded) => {
          const entry: VersionedSnapshot = {
            snapshot: loaded.snapshot,
            revision: loaded.revision,
            loadedAt: Date.now(),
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

  async function createStore(): Promise<SnapshotStore> {
    const loaded = await loadCachedSnapshot();
    const snapshot = clone(loaded.snapshot);
    return {
      snapshot,
      // The cached snapshot is immutable to request handlers; only the working copy is mutated.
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

  async function persistWithSerializationRetry(
    roots: readonly (keyof CrmDatabase)[],
    apply: (latest: CrmDatabase) => void,
    options: { completeWebhookEventIds?: readonly string[]; outboxEvents?: OutboxEvent[] },
  ): Promise<void> {
    const maxAttempts = 3;
    for (let attempt = 1; ; attempt += 1) {
      try {
        await repository.update(roots, apply, options);
        return;
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
        // PostgreSQL guarantees these transactions were aborted. Retry only
        // serialization/deadlock failures; never retry ambiguous connection loss.
        if (!['40001', '40P01'].includes(code) || attempt >= maxAttempts) throw error;
        await new Promise<void>((resolve) => setTimeout(resolve, 10 * attempt));
      }
    }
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

      await persistWithSerializationRetry(roots, (latest) => {
        for (const root of roots) {
          (latest as any)[root] = mergeConcurrentValue(
            (store.original as any)[root],
            (store.snapshot as any)[root],
            (latest as any)[root],
          );
        }
      }, {
        completeWebhookEventIds: store.claimedWebhookEventIds,
        outboxEvents: store.pendingOutboxEvents,
      });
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
    readRevision: () => repository.readRevision(),
    update: (mutator, outboxEvents) => {
      const store = currentStore();
      // Capture outbox events from options or from the mutator return value,
      // so they are inserted in the same PostgreSQL transaction as the
      // business data when flush() commits.
      const paramEvents = (outboxEvents || []).slice();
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

    void createStore().then((store) => {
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
        void flush(store)
          .then(() => originalEnd(...args))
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
