import { spawn } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CrmDatabase, OutboxEvent } from './db.ts';
import { database, transaction } from '../../server/db/connection.ts';
import { assertCrmRuntimeDatabase, assertAdoptedCrmDatabase } from './postgresConfig.ts';
import { buildRelationalRows, PlannedRow, RelationalTableMeta, RelationalTableSpec } from '../database/relational-mapper.ts';
import { loadRelationalSnapshot, RelationalSnapshot, SqlExecutor } from '../database/relational-snapshot.ts';

async function withCrmRuntimeWriteLock<T>(run: (client: any) => Promise<T>): Promise<T> {
  const client = await database().connect();
  let locked = false;
  let began = false;
  let discardConnection: Error | undefined;
  const configuredTimeout = Number(process.env.CRM_RUNTIME_WRITE_LOCK_TIMEOUT_MS || 10000);
  const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout >= 50
    ? Math.min(configuredTimeout, 60000) : 10000;
  const deadline = Date.now() + timeoutMs;
  try {
    // Use try-lock with a bounded wait. A timeout is explicit and never leaves
    // a session advisory lock held on a pooled connection.
    while (!locked) {
      let result;
      try {
        result = await client.query(
          "SELECT pg_try_advisory_lock(hashtextextended('sanatpish:crm_runtime_write',0)) AS acquired",
        );
      } catch (error) {
        discardConnection = error instanceof Error ? error : new Error('CRM runtime lock acquisition failed');
        throw error;
      }
      locked = result.rows?.[0]?.acquired === true;
      if (locked) break;
      if (Date.now() >= deadline) {
        const timeoutError = new Error('CRM_RUNTIME_WRITE_LOCK_TIMEOUT: PostgreSQL CRM writer lock was not available before the configured deadline.');
        (timeoutError as Error & { code?: string }).code = 'CRM_RUNTIME_WRITE_LOCK_TIMEOUT';
        throw timeoutError;
      }
      await new Promise<void>(resolve => setTimeout(resolve, Math.min(10, Math.max(1, deadline - Date.now()))));
    }

    await client.query('BEGIN');
    began = true;
    const result = await run(client);
    await client.query('COMMIT');
    began = false;
    return result;
  } catch (error) {
    if (began) {
      try {
        await client.query('ROLLBACK');
        began = false;
      } catch (rollbackError) {
        // A connection with an uncertain transaction state must never return
        // to the pool. Closing it also releases any session-level advisory lock.
        discardConnection = rollbackError instanceof Error
          ? rollbackError : new Error('CRM runtime rollback failed; discard pooled connection');
      }
    }
    throw error;
  } finally {
    if (locked && !discardConnection) {
      try {
        const unlock = await client.query(
          "SELECT pg_advisory_unlock(hashtextextended('sanatpish:crm_runtime_write',0)) AS unlocked",
        );
        if (unlock.rows?.[0]?.unlocked !== true) {
          discardConnection = new Error('CRM_RUNTIME_ADVISORY_UNLOCK_FAILED: pooled connection did not own the expected lock.');
        }
      } catch (unlockError) {
        // Destroy rather than release a session that may still own the lock.
        discardConnection = unlockError instanceof Error
          ? unlockError : new Error('CRM runtime advisory unlock failed; discard pooled connection');
      }
    }
    client.release(discardConnection);
  }
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function quoteIdentifier(value: string): string {
  return '"' + value.replaceAll('"', '""') + '"';
}

function repositoryRoot(): string {
  const cwd = path.resolve(process.cwd());
  return path.basename(cwd) === 'crm' ? path.resolve(cwd, '..') : cwd;
}

function safeReason(value: string): string {
  return String(value || 'manual').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || 'manual';
}

function pgToolEnvironment(): NodeJS.ProcessEnv {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL برای عملیات پشتیبان PostgreSQL تنظیم نشده است.');
  const url = new URL(raw);
  const root = repositoryRoot();
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, '')),
  };
  if (process.env.DATABASE_SSL === 'require') {
    env.PGSSLMODE = 'verify-full';
    env.PGSSLROOTCERT = path.join(root, 'certs', 'supabase-root-2021-ca.crt');
  }
  return env;
}

async function runPgTool(command: 'pg_dump' | 'pg_restore', args: string[], outputFd?: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      env: pgToolEnvironment(),
      stdio: ['ignore', outputFd === undefined ? 'ignore' : outputFd, 'pipe'],
    });
    let stderr = '';
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 5000) stderr = stderr.slice(-5000);
    });
    child.on('error', () => reject(new Error(command + ' در سرور در دسترس نیست یا اجرا نشد. بسته PostgreSQL client را نصب کنید.')));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(command + ' ناموفق بود؛ عملیات دیتابیس کامل نشد. ' + stderr.trim().slice(-1200)));
    });
  });
}

function rowKey(table: string, sourceKey: string): string {
  return table + '|' + sourceKey;
}

function mappedColumns(spec: RelationalTableSpec): Set<string> {
  return new Set(spec.rules.map((rule) => rule.column).filter((value): value is string => Boolean(value)));
}

function prepareMappedRow(
  row: Record<string, unknown>,
  spec: RelationalTableSpec,
  table: RelationalTableMeta,
): Record<string, unknown> {
  const prepared = { ...row };
  for (const rule of spec.rules) {
    if (!rule.column || prepared[rule.column] !== undefined) continue;
    // Keep an external secret reference untouched when the runtime environment
    // intentionally does not expose that secret to this process.
    if (rule.annotation?.includes('external secret reference; no plaintext')) continue;
    if (table.columns.get(rule.column)?.nullable) prepared[rule.column] = null;
  }
  if (table.columns.has('field_key')) {
    for (const column of ['text_value', 'number_value', 'date_value', 'boolean_value']) {
      if (prepared[column] === undefined) prepared[column] = null;
    }
  }
  if (table.columns.has('header_name')) {
    if (prepared.value_template === undefined) prepared.value_template = null;
    if (prepared.secret_ref === undefined) prepared.secret_ref = null;
  }
  return prepared;
}

function groupPlannedRows(rows: PlannedRow[]): Map<string, PlannedRow[]> {
  const grouped = new Map<string, PlannedRow[]>();
  for (const row of rows) {
    const current = grouped.get(row.table) || [];
    current.push(row);
    grouped.set(row.table, current);
  }
  return grouped;
}

function rowKeysForTable(snapshot: RelationalSnapshot, table: string): Map<string, unknown> {
  const result = new Map<string, unknown>();
  const prefix = table + '|';
  for (const [key, value] of snapshot.rowKeys) {
    if (key.startsWith(prefix)) result.set(key.slice(prefix.length), value);
  }
  return result;
}

export class PostgresCrmRepository {
  private readonly readOnly: boolean;
  constructor(private readonly options: { mappingPath?: string } = {}) {
    this.readOnly = process.env.CRM_PREVIEW_MODE === '1';
  }

  private assertConfigured(): void {
    assertCrmRuntimeDatabase();
  }

  public async readVersioned(): Promise<{ snapshot: CrmDatabase; revision: string }> {
    this.assertConfigured();
    const client = await database().connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await assertAdoptedCrmDatabase(client);
      const loaded = await loadRelationalSnapshot(client as SqlExecutor, this.options);
      await client.query('COMMIT');
      return { snapshot: loaded.snapshot as CrmDatabase, revision: loaded.revision };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  public async read(): Promise<CrmDatabase> {
    return (await this.readVersioned()).snapshot;
  }

  public async readRevision(): Promise<string> {
    this.assertConfigured();
    const result = await database().query(
      'SELECT updated_at::text AS revision FROM crm.schema_metadata WHERE id=1'
    );
    if (!result.rows[0]) {
      throw new Error('رکورد schema_metadata پیدا نشد؛ ابتدا Migration و Import کنترل‌شده CRM را اجرا کنید.');
    }
    return String(result.rows[0].revision || '');
  }

  // This method must be awaited by every migrated HTTP handler. No pending
  // in-memory writes, cache fallback or background flush is allowed.
  public async update<T>(roots: readonly (keyof CrmDatabase)[], mutator: (db: CrmDatabase) => T | readonly OutboxEvent[], options: { completeWebhookEventIds?: readonly string[]; outboxEvents?: OutboxEvent[] } = {}): Promise<T> {
    this.assertConfigured();
    if (this.readOnly) throw new Error('CRM preview mode is read-only.');
    const scope = new Set<string>(roots);
    const completeWebhookEventIds = Array.from(new Set((options.completeWebhookEventIds || []).map((id) => String(id).trim()).filter(Boolean)));
    const paramOutboxEvents = (options.outboxEvents || []).slice();
    if ((!scope.size && !completeWebhookEventIds.length) || scope.has('meta')) {
      throw new Error('CRM mutation requires explicit business roots or claimed webhook IDs.');
    }
    // Acquire the session-level gate before BEGIN. A transaction-scoped lock
    // inside SERIALIZABLE can take its snapshot before waiting, then fail with
    // 40001 when it locks schema_metadata after the previous writer commits.
    // Taking the session lock first preserves SERIALIZABLE semantics while
    // ensuring every writer reads a fresh post-lock snapshot.
    return withCrmRuntimeWriteLock(async client => {
      await client.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
      await assertAdoptedCrmDatabase(client);
      await client.query('SELECT id FROM crm.schema_metadata WHERE id=1 FOR UPDATE');
      const latest = await loadRelationalSnapshot(client as SqlExecutor, this.options);
      const before = latest.snapshot as CrmDatabase;
      const next = clone(before);
      const mutatorResult = mutator(next);
      if (mutatorResult && typeof (mutatorResult as any).then === 'function') {
        throw new Error('CRM mutation callbacks must be synchronous and must not perform external side effects.');
      }
      // If the mutator returned outbox event descriptors, merge them with
      // any outbox events passed via options. All are inserted in the same
      // transaction as the business data.
      const mutatorOutboxEvents = Array.isArray(mutatorResult) ? mutatorResult : [];
      const allOutboxEvents = [...paramOutboxEvents, ...mutatorOutboxEvents];
      const changed = Object.keys({...before,...next}).filter(key =>
        !isDeepStrictEqual((before as any)[key], (next as any)[key])
      );
      for (const root of changed) {
        if (!scope.has(root)) throw new Error('CRM mutation outside declared scope: ' + root);
      }
      const changedRoots = new Set(changed);
      if (changedRoots.size) {
        await this.persistSnapshot(client as SqlExecutor, latest, next, changedRoots);
      }
      // Insert outbox events in the SAME transaction as the business data.
      for (const event of allOutboxEvents) {
        await client.query(
          `INSERT INTO crm."event_outbox"(
            id, event_type, aggregate_type, aggregate_id, payload, version,
            created_at, processed_at, retry_count, correlation_id, causation_id
          ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            event.id,
            event.eventType,
            event.aggregateType,
            event.aggregateId,
            JSON.stringify(event.payload),
            event.version,
            event.createdAt,
            event.processedAt,
            event.retryCount,
            event.correlationId,
            event.causationId,
          ]
        );
      }
      for (const eventId of completeWebhookEventIds) {
        const completed = await client.query(
          "UPDATE crm.webhook_inbox SET status='processed',processed_at=now(),last_error=NULL WHERE id=$1 AND status='processing' RETURNING id",
          [eventId],
        );
        if (!completed.rowCount) throw new Error('CRM_WEBHOOK_CLAIM_LOST: the webhook event could not be completed.');
      }
      if (changedRoots.size || completeWebhookEventIds.length || allOutboxEvents.length) {
        // This revision is updated in the same transaction as business records,
        // outbox events, and webhook completion state.
        await client.query(
          'UPDATE crm.schema_metadata SET updated_at=$1 WHERE id=1',
          [new Date().toISOString()],
        );
      }
      return mutatorResult as T;
    });
  }

  private async persistSnapshot(
    client: SqlExecutor,
    latest: RelationalSnapshot,
    snapshot: CrmDatabase,
    changedRoots: Set<string>,
  ): Promise<void> {
    const rules = latest.rules.filter(rule => changedRoots.has(rule.tokens[0].key));
    for (const root of changedRoots) if (!rules.some(rule => rule.tokens[0].key === root)) throw new Error('Unmapped CRM root: ' + root);
    const selected = latest.orderedSpecs.filter(spec => changedRoots.has(spec.prefix[0].key));
    const plan = buildRelationalRows(snapshot, rules, latest.tables, process.env);
    const previous = buildRelationalRows(latest.snapshot, rules, latest.tables, process.env);
    const previousRows = new Map(previous.rows.map(row => [rowKey(row.table,row.sourceKey),row.row]));
    if (plan.rows.length !== new Set(plan.rows.map(row => rowKey(row.table,row.sourceKey))).size) {
      throw new Error('Duplicate CRM record key; mutation refused.');
    }
    const nextRowsByTable = groupPlannedRows(plan.rows);
    const nextKeysByTable = new Map<string, Set<string>>();
    for (const [table, rows] of nextRowsByTable) {
      nextKeysByTable.set(table, new Set(rows.map((row) => row.sourceKey)));
    }

    // Delete removed child rows before their parents in the same transaction.
    for (const spec of [...selected].reverse()) {
      const table = latest.tables.get(spec.name)!;
      const primaryKey = table.primaryKey[0];
      const oldKeys = rowKeysForTable(latest, spec.name);
      const nextKeys = nextKeysByTable.get(spec.name) || new Set<string>();
      for (const [sourceKey, primaryValue] of oldKeys) {
        if (nextKeys.has(sourceKey)) continue;
        if (spec.name === 'audit_logs') throw new Error('Audit records are append-only.');
        await client.query(
          'DELETE FROM crm.' + quoteIdentifier(spec.name) + ' WHERE ' + quoteIdentifier(primaryKey) + '=$1',
          [primaryValue],
        );
      }
    }

    // A front insertion or swap in a child array (e.g. orders.history) can
    // collide with UNIQUE(parent_id, position) before its old row is shifted.
    // Move only existing rows whose planned ordinal changes to free, temporary
    // non-negative ordinals first. Keep primary/FK identities intact; the
    // normal write loop sets their final ordinal in this same transaction.
    for (const spec of selected) {
      const table=latest.tables.get(spec.name)!;
      if(!table.columns.has('position'))continue;
      const primaryKey=table.primaryKey[0];
      const oldKeys=rowKeysForTable(latest,spec.name);
      const rows=nextRowsByTable.get(spec.name)||[];
      const moved=rows.filter(planned=>{
        const old=previousRows.get(rowKey(spec.name,planned.sourceKey));
        return oldKeys.has(planned.sourceKey)&&old?.position!==undefined&&planned.row.position!==undefined&&
          Number(old.position)!==Number(planned.row.position);
      });
      if(!moved.length)continue;
      const maxDb=Number((await client.query('SELECT COALESCE(max("position"),0) AS max_position FROM crm.'+quoteIdentifier(spec.name))).rows[0].max_position);
      let ceiling=maxDb;
      for(const row of rows)if(row.row.position!==undefined)ceiling=Math.max(ceiling,Number(row.row.position));
      if(!Number.isSafeInteger(ceiling)||ceiling<0||ceiling+moved.length>2147483647)throw new Error('CRM_POSITION_RANGE_INVALID: '+spec.name);
      for(const planned of moved) {
        const primaryValue=oldKeys.get(planned.sourceKey);
        const updated=await client.query('UPDATE crm.'+quoteIdentifier(spec.name)+' SET "position"=$1 WHERE '+quoteIdentifier(primaryKey)+'=$2',
          [++ceiling,primaryValue]);
        if(updated.rowCount!==1)throw new Error('CRM_POSITION_ROW_MISSING: '+spec.name);
      }
    }

    const databaseKeys = new Map<string, unknown>();
    for (const spec of selected) {
      const table = latest.tables.get(spec.name)!;
      const primaryKey = table.primaryKey[0];
      const rows = nextRowsByTable.get(spec.name) || [];
      const oldKeys = rowKeysForTable(latest, spec.name);

      for (const planned of rows) {
        const key = rowKey(spec.name, planned.sourceKey);
        const oldPrimaryValue = oldKeys.get(planned.sourceKey);
        const row: Record<string, unknown> = { ...planned.row };

        if (planned.parentTable) {
          const parentKey = databaseKeys.get(rowKey(planned.parentTable, String(planned.parentSourceKey)));
          if (parentKey === undefined || parentKey === null) {
            throw new Error('کلید رکورد والد برای جدول crm.' + spec.name + ' پیدا نشد.');
          }
          row.parent_id = parentKey;
        }

        const prepared = prepareMappedRow(row, spec, table);
        if (oldPrimaryValue !== undefined && oldPrimaryValue !== null) {
          if (isDeepStrictEqual(planned.row, previousRows.get(key))) {
            databaseKeys.set(key, oldPrimaryValue);
            continue;
          }
          if (spec.name === 'audit_logs') {
            const previous = {...previousRows.get(key)};
            const next = {...planned.row};
            delete previous.position;
            delete next.position;
            if (!isDeepStrictEqual(previous,next)) throw new Error('Audit records are append-only.');
          }
          if (prepared[primaryKey] === undefined) prepared[primaryKey] = oldPrimaryValue;
          if (primaryKey === 'id' && String(prepared[primaryKey]) !== String(oldPrimaryValue)) {
            throw new Error('شناسه رکورد CRM در حین ذخیره‌سازی تغییر کرد: ' + spec.name);
          }
          const columns = Object.keys(prepared)
            .filter((column) => table.columns.has(column) && column !== primaryKey && prepared[column] !== undefined);
          if (columns.length) {
            const assignments = columns.map((column, index) => quoteIdentifier(column) + '=$' + (index + 1)).join(',');
            const values = columns.map((column) => prepared[column]);
            values.push(oldPrimaryValue);
            await client.query(
              'UPDATE crm.' + quoteIdentifier(spec.name) + ' SET ' + assignments + ' WHERE ' + quoteIdentifier(primaryKey) + '=$' + values.length,
              values,
            );
          }
          databaseKeys.set(key, oldPrimaryValue);
          continue;
        }

        const columns = Object.keys(prepared)
          .filter((column) => table.columns.has(column) && prepared[column] !== undefined);
        if (!columns.length) throw new Error('هیچ ستونی برای درج جدول crm.' + spec.name + ' موجود نیست.');
        const names = columns.map(quoteIdentifier).join(',');
        const placeholders = columns.map((_, index) => '$' + (index + 1)).join(',');
        const values = columns.map((column) => prepared[column]);
        const inserted = await client.query(
          'INSERT INTO crm.' + quoteIdentifier(spec.name) + ' (' + names + ') VALUES (' + placeholders + ') RETURNING ' + quoteIdentifier(primaryKey),
          values,
        );
        const primaryValue = inserted.rows[0]?.[primaryKey];
        if (primaryValue === undefined || primaryValue === null) {
          throw new Error('کلید اصلی رکورد جدید جدول crm.' + spec.name + ' برنگشت.');
        }
        databaseKeys.set(key, primaryValue);
      }
    }
  }

  /** Atomically reserve a webhook event before any business handler runs. */
  public async claimWebhookEventId(eventId: string): Promise<'claimed' | 'processed' | 'processing'> {
    this.assertConfigured();
    if (this.readOnly) throw new Error('CRM preview mode is read-only.');
    const id = String(eventId || '').trim();
    if (!id || id.length > 500) throw new Error('CRM webhook event ID is invalid.');
    return transaction(async (client) => {
      await assertAdoptedCrmDatabase(client);
      const claimed = await client.query(
        "INSERT INTO crm.webhook_inbox(id,source_system,status,received_at,attempts) VALUES($1,'sanatpish','processing',now(),1) " +
        "ON CONFLICT(id) DO UPDATE SET status='processing',received_at=now(),attempts=crm.webhook_inbox.attempts+1,last_error=NULL " +
        "WHERE crm.webhook_inbox.status IN ('failed','received') OR (crm.webhook_inbox.status='processing' AND crm.webhook_inbox.received_at < now() - interval '5 minutes') " +
        'RETURNING id',
        [id],
      );
      if (claimed.rowCount) {
        await client.query('UPDATE crm.schema_metadata SET updated_at=$1 WHERE id=1', [new Date().toISOString()]);
        return 'claimed';
      }
      const existing = await client.query('SELECT status FROM crm.webhook_inbox WHERE id=$1', [id]);
      return existing.rows[0]?.status === 'processed' ? 'processed' : 'processing';
    });
  }

  /** Release failed claims so a valid sender can safely retry the event. */
  public async failWebhookEventIds(eventIds: readonly string[], reason: string): Promise<void> {
    this.assertConfigured();
    if (this.readOnly) throw new Error('CRM preview mode is read-only.');
    const ids = Array.from(new Set(eventIds.map((id) => String(id).trim()).filter(Boolean)));
    if (!ids.length) return;
    await transaction(async (client) => {
      await assertAdoptedCrmDatabase(client);
      const failed = await client.query(
        "UPDATE crm.webhook_inbox SET status='failed',last_error=$2 WHERE id=ANY($1::text[]) AND status='processing'",
        [ids, String(reason || 'Webhook processing failed').slice(0, 500)],
      );
      if (failed.rowCount) {
        await client.query('UPDATE crm.schema_metadata SET updated_at=$1 WHERE id=1', [new Date().toISOString()]);
      }
    });
  }

  public async createBackup(reason = 'manual'): Promise<{ fileName: string; sizeBytes: number; createdAt: string }> {
    this.assertConfigured();
    // Shared database backup remains an offline operator task until the actual
    // production role and backup target have been independently verified.
    if (assertCrmRuntimeDatabase().mode === 'adopted') throw new Error('CRM_SHARED_BACKUP_OFFLINE_REQUIRED');
    const directory = path.join(repositoryRoot(), 'data', 'backups');
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = 'crm-db-' + stamp + '-' + safeReason(reason) + '.dump';
    const target = path.join(directory, fileName);
    const handle = await fs.open(target, 'wx', 0o600);
    try {
      await runPgTool('pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--schema=crm'], handle.fd);
    } catch (error) {
      await fs.unlink(target).catch(() => undefined);
      throw error;
    } finally {
      await handle.close();
    }
    const stat = await fs.stat(target);
    if (!stat.size) {
      await fs.unlink(target).catch(() => undefined);
      throw new Error('نسخه پشتیبان PostgreSQL خالی است.');
    }
    return { fileName, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
  }

  public async listBackups(): Promise<{ fileName: string; sizeBytes: number; modifiedAt: string }[]> {
    const directory = path.join(repositoryRoot(), 'data', 'backups');
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
    const backups: { fileName: string; sizeBytes: number; modifiedAt: string }[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.startsWith('crm-db-') || !entry.name.endsWith('.dump')) continue;
      const stat = await fs.stat(path.join(directory, entry.name));
      backups.push({ fileName: entry.name, sizeBytes: stat.size, modifiedAt: stat.mtime.toISOString() });
    }
    return backups.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  public async restoreBackup(_fileName: string): Promise<never> {
    throw new Error('CRM restore requires an offline verified maintenance procedure; HTTP restore is disabled.');
  }
}
