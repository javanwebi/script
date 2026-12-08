import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CrmDatabase } from './db.ts';
import { assertProductionDatabaseConfig, database, transaction } from '../../server/db/connection.ts';
import { buildRelationalRows, PlannedRow, RelationalTableMeta, RelationalTableSpec } from '../database/relational-mapper.ts';
import { loadRelationalSnapshot, RelationalSnapshot, SqlExecutor } from '../database/relational-snapshot.ts';

const AUTH_OWNED_TABLES = new Set([
  'departments', 'roles', 'roles_permissions', 'staff_users', 'staff_users_role_ids',
  'staff_users_permission_overrides', 'user_sessions', 'approval_requests', 'settings_lists_crm_users',
]);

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
  private cache: CrmDatabase | null = null;
  private revision = '';
  private pendingSnapshot: CrmDatabase | null = null;
  private flushPromise: Promise<void> | null = null;
  private flushScheduled = false;
  private exclusiveQueue: Promise<unknown> = Promise.resolve();
  private readonly readOnly: boolean;

  constructor() {
    this.readOnly = process.env.CRM_PREVIEW_MODE === '1';
  }

  private assertConfigured(): void {
    if (process.env.DATA_BACKEND !== 'postgres') {
      throw new Error('CRM PostgreSQL repository requires DATA_BACKEND=postgres.');
    }
    if (process.env.DATABASE_SCHEMA !== 'adopted') {
      throw new Error('CRM must use the existing website database schema: DATABASE_SCHEMA=adopted.');
    }
    if (!process.env.DATABASE_ENV) {
      throw new Error('DATABASE_ENV must be explicitly configured for CRM PostgreSQL runtime.');
    }
    if (process.env.NODE_ENV === 'production') assertProductionDatabaseConfig();
  }

  private async readConsistentSnapshot(): Promise<RelationalSnapshot> {
    const client = await database().connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const loaded = await loadRelationalSnapshot(client as SqlExecutor);
      await client.query('COMMIT');
      return loaded;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private applyLoadedSnapshot(loaded: RelationalSnapshot): void {
    const snapshot = loaded.snapshot as CrmDatabase;
    snapshot.meta.storageEngine = 'postgresql';
    this.cache = snapshot;
    this.revision = loaded.revision;
  }

  public async initialize(): Promise<void> {
    this.assertConfigured();
    const loaded = await this.readConsistentSnapshot();
    this.applyLoadedSnapshot(loaded);
    const mapped = loaded.specs.size;
    console.log('CRM_POSTGRES_REPOSITORY_READY tables=' + mapped + ' revision=' + loaded.revision);
  }

  public read(): CrmDatabase {
    if (!this.cache) {
      throw new Error('CRM PostgreSQL repository is not initialized; server startup must await crmRepo.initialize().');
    }
    return this.cache;
  }

  public update(mutator: (db: CrmDatabase) => void): CrmDatabase {
    if (this.readOnly) throw new Error('CRM preview mode is read-only.');
    const db = this.read();
    const rollback = clone(db);
    try {
      mutator(db);
      this.pendingSnapshot = clone(db);
      this.scheduleFlush();
      return db;
    } catch (error) {
      this.cache = rollback;
      throw error;
    }
  }

  public write(db: CrmDatabase): CrmDatabase {
    if (this.readOnly) throw new Error('CRM preview mode is read-only.');
    if (!db || !db.meta || !Array.isArray(db.contacts) || !Array.isArray(db.priceLists)) {
      throw new Error('CRM snapshot structure is invalid; PostgreSQL write was refused.');
    }
    this.cache = db;
    this.pendingSnapshot = clone(db);
    this.scheduleFlush();
    return db;
  }

  public invalidateCache(): void {
    this.cache = null;
    this.revision = '';
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      void this.flush().catch((error) => {
        const message = error instanceof Error ? error.message : 'unknown error';
        console.error('CRM_POSTGRES_ASYNC_FLUSH_FAILED', message.slice(0, 500));
      });
    });
  }

  public async refresh(): Promise<void> {
    await this.flush();
    this.assertConfigured();
    const result = await database().query(
      'SELECT updated_at FROM crm.schema_metadata WHERE id=1'
    );
    const currentRevision = String(result.rows[0]?.updated_at || '');
    if (!this.cache || !currentRevision || currentRevision !== this.revision) {
      const loaded = await this.readConsistentSnapshot();
      this.applyLoadedSnapshot(loaded);
    }
  }

  public async flush(): Promise<void> {
    if (this.flushPromise) {
      await this.flushPromise;
      if (this.pendingSnapshot) await this.flush();
      return;
    }
    if (!this.pendingSnapshot) return;
    if (this.readOnly) throw new Error('CRM preview mode is read-only.');

    const batch = this.pendingSnapshot;
    this.pendingSnapshot = null;
    const run = transaction(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
      await client.query("select pg_advisory_xact_lock(hashtextextended('sanatpish:crm_runtime_write',0))");
      const latest = await loadRelationalSnapshot(client as SqlExecutor);
      if (latest.revision !== this.revision) {
        throw new Error('CRM_CONCURRENT_DATABASE_CHANGE: داده CRM در اتصال دیگری تغییر کرده است؛ درخواست دوباره بارگذاری شود.');
      }

      batch.meta.storageEngine = 'postgresql';
      batch.meta.updatedAt = new Date().toISOString();
      await this.persistSnapshot(client as SqlExecutor, latest, batch);
      await client.query(
        'UPDATE crm.schema_metadata SET updated_at=$1 WHERE id=1',
        [batch.meta.updatedAt],
      );
      const revisionResult = await client.query('SELECT updated_at FROM crm.schema_metadata WHERE id=1');
      return String(revisionResult.rows[0]?.updated_at || batch.meta.updatedAt);
    }).then((revision) => {
      this.revision = revision;
      if (!this.pendingSnapshot) this.cache = batch;
    });

    this.flushPromise = run;
    try {
      await run;
    } catch (error) {
      if (!this.pendingSnapshot) this.pendingSnapshot = clone(this.cache || batch);
      throw error;
    } finally {
      this.flushPromise = null;
    }
    if (this.pendingSnapshot) await this.flush();
  }

  private async persistSnapshot(
    client: SqlExecutor,
    latest: RelationalSnapshot,
    snapshot: CrmDatabase,
  ): Promise<void> {
    const plan = buildRelationalRows(snapshot, latest.rules, latest.tables, process.env);
    const nextRowsByTable = groupPlannedRows(plan.rows);
    const nextKeysByTable = new Map<string, Set<string>>();
    for (const [table, rows] of nextRowsByTable) {
      nextKeysByTable.set(table, new Set(rows.map((row) => row.sourceKey)));
    }

    // Delete removed child rows before their parents. Auth-owned tables are
    // exclusively managed by the Supabase Auth/RBAC repository.
    for (const spec of [...latest.orderedSpecs].reverse()) {
      if (AUTH_OWNED_TABLES.has(spec.name)) continue;
      const table = latest.tables.get(spec.name)!;
      const primaryKey = table.primaryKey[0];
      const oldKeys = rowKeysForTable(latest, spec.name);
      const nextKeys = nextKeysByTable.get(spec.name) || new Set<string>();
      for (const [sourceKey, primaryValue] of oldKeys) {
        if (nextKeys.has(sourceKey)) continue;
        await client.query(
          'DELETE FROM crm.' + quoteIdentifier(spec.name) + ' WHERE ' + quoteIdentifier(primaryKey) + '=$1',
          [primaryValue],
        );
      }
    }

    const databaseKeys = new Map<string, unknown>();
    for (const spec of latest.orderedSpecs) {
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

        if (AUTH_OWNED_TABLES.has(spec.name)) {
          if (oldPrimaryValue === undefined || oldPrimaryValue === null) {
            throw new Error('رکورد احراز هویت/نقش در جدول crm.' + spec.name + ' وجود ندارد؛ این جدول فقط از مسیر Auth مدیریت می‌شود.');
          }
          databaseKeys.set(key, oldPrimaryValue);
          continue;
        }

        const prepared = prepareMappedRow(row, spec, table);
        if (oldPrimaryValue !== undefined && oldPrimaryValue !== null) {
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

  public async runExclusive<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = this.exclusiveQueue.then(async () => {
      await this.flush();
      const value = await fn();
      await this.flush();
      return value;
    });
    this.exclusiveQueue = next.catch(() => undefined);
    return next;
  }

  public async createBackup(reason = 'manual'): Promise<{ fileName: string; sizeBytes: number; createdAt: string }> {
    this.assertConfigured();
    await this.flush();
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

  public async restoreBackup(fileName: string): Promise<CrmDatabase> {
    if (this.readOnly) throw new Error('CRM preview mode is read-only.');
    const cleanName = path.basename(String(fileName || '').trim());
    if (!cleanName || cleanName !== fileName || !cleanName.startsWith('crm-db-') || !cleanName.endsWith('.dump')) {
      throw new Error('نام فایل پشتیبان PostgreSQL نامعتبر است.');
    }
    const directory = path.join(repositoryRoot(), 'data', 'backups');
    const target = path.resolve(directory, cleanName);
    if (!target.startsWith(path.resolve(directory) + path.sep)) throw new Error('مسیر پشتیبان نامعتبر است.');
    const stat = await fs.stat(target).catch(() => null);
    if (!stat?.isFile() || !stat.size) throw new Error('فایل پشتیبان PostgreSQL پیدا نشد یا خالی است.');

    await this.createBackup('pre_restore');
    await runPgTool('pg_restore', [
      '--clean', '--if-exists', '--no-owner', '--no-acl', '--schema=crm', '--exit-on-error', '--single-transaction',
      target,
    ]);
    this.invalidateCache();
    await this.initialize();
    return this.read();
  }
}
