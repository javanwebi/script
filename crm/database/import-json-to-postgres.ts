import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { database, closeDatabase, transaction } from '../../server/db/connection.ts';
import { validateCrmSnapshot } from './preflight-json-migration.ts';
import {
  buildRelationalRows,
  CRM_RUNTIME_MANAGED_TABLES,
  parseRelationalMapping,
  ColumnMeta,
  ForeignKeyMeta,
  RelationalTableMeta,
  PlannedRow,
} from './relational-mapper.ts';
import { loadRelationalSnapshot } from './relational-snapshot.ts';

// Only schema metadata is migration-owned. The standalone CRM owns its own
// users, roles, permissions, and sessions, so those records must round-trip.
const MIGRATION_OWNED_TABLES = new Set(['schema_metadata']);
const sha256 = (value: string | Buffer) => crypto.createHash('sha256').update(value).digest('hex');

type Snapshot = Record<string, any>;
type ImportPlan = {
  target: { database: string; host: string | null; environment: string };
  source: { file: string; bytes: number; sha256: string };
  mapping: { fileSha256: string; rules: number; mappedTables: number };
  runtimeManagedTables: string[];
  runtimeManagedRows: Record<string, number>;
  schema: { sha256: string; tables: number };
  rowCounts: Record<string, number>;
  expectedBusinessRows: Record<string, number>;
  staff: { count: number; validScryptHashes: number };
  blocked: string[];
  warnings: string[];
  writesPerformed: false;
};

async function loadEnvironment() {
  const cwd = path.resolve(process.cwd());
  const root = path.basename(cwd) === 'crm' ? path.resolve(cwd, '..') : cwd;
  await dotenv.config({ path: path.join(root, '.env') });
  await dotenv.config({ path: path.join(root, 'crm', '.env') });
  if (!process.env.DATABASE_CA_CERT) {
    const caPath = path.join(root, 'certs', 'supabase-root-2021-ca.crt');
    try { process.env.DATABASE_CA_CERT = await fs.readFile(caPath, 'utf8'); } catch { /* connection helper reports missing CA */ }
  }
  return root;
}

async function loadTableMetadata(client: any): Promise<Map<string, RelationalTableMeta>> {
  // node-postgres clients serialize queries; run these sequentially to avoid
  // queuing concurrent client.query() calls on the same connection.
  const columnResult = await client.query(
    "select table_name,column_name,is_nullable,column_default,is_identity from information_schema.columns where table_schema='crm' order by table_name,ordinal_position"
  );
  const primaryResult = await client.query(
    "select tc.table_name,kcu.column_name,kcu.ordinal_position from information_schema.table_constraints tc join information_schema.key_column_usage kcu on tc.constraint_name=kcu.constraint_name and tc.constraint_schema=kcu.constraint_schema where tc.table_schema='crm' and tc.constraint_type='PRIMARY KEY' order by tc.table_name,kcu.ordinal_position"
  );
  const foreignResult = await client.query(
    "select tc.table_name,kcu.column_name,ccu.table_name as referenced_table,ccu.column_name as referenced_column from information_schema.table_constraints tc join information_schema.key_column_usage kcu on tc.constraint_name=kcu.constraint_name and tc.constraint_schema=kcu.constraint_schema join information_schema.constraint_column_usage ccu on ccu.constraint_name=tc.constraint_name and ccu.constraint_schema=tc.constraint_schema where tc.table_schema='crm' and tc.constraint_type='FOREIGN KEY' order by tc.table_name,kcu.ordinal_position"
  );
  const tables = new Map<string, RelationalTableMeta>();
  for (const row of columnResult.rows) {
    if (!tables.has(row.table_name)) {
      tables.set(row.table_name, { name: row.table_name, columns: new Map<string, ColumnMeta>(), primaryKey: [], foreignKeys: [] });
    }
    tables.get(row.table_name)!.columns.set(row.column_name, {
      nullable: row.is_nullable === 'YES',
      hasDefault: row.column_default !== null,
      identity: row.is_identity === 'YES',
    });
  }
  for (const row of primaryResult.rows) {
    const table = tables.get(row.table_name);
    if (table) table.primaryKey.push(row.column_name);
  }
  for (const row of foreignResult.rows) {
    const table = tables.get(row.table_name);
    if (table) table.foreignKeys.push({
      column: row.column_name,
      referencedTable: row.referenced_table,
      referencedColumn: row.referenced_column,
    } as ForeignKeyMeta);
  }
  return tables;
}

async function inspectTarget(client: any, managedTables: string[]) {
  const checks = (await client.query(
    "select current_database() as database,inet_server_addr()::text as host,exists(select 1 from information_schema.schemata where schema_name='crm') as crm_schema_exists"
  )).rows[0];
  const blocked: string[] = [];
  if (checks.database !== 'sanatpish_crm') blocked.push('مقصد باید دیتابیس مستقل sanatpish_crm باشد؛ واردکردن داده به دیتابیس دیگری ممنوع است.');
  if (!checks.crm_schema_exists) blocked.push('schema crm در دیتابیس مقصد نصب نشده است.');
  const metadata = checks.crm_schema_exists
    ? (await client.query("select storage_engine from crm.schema_metadata where id=1")).rows[0]
    : null;
  if (checks.crm_schema_exists && metadata?.storage_engine !== 'postgresql') {
    blocked.push('schema_metadata نشان نمی‌دهد که CRM روی PostgreSQL نصب شده باشد.');
  }

  const missingTables: string[] = [];
  const occupied: Array<{ table: string; rows: number }> = [];
  const runtimeManagedRows: Record<string, number> = {};
  for (const table of managedTables) {
    const exists = await client.query(
      "select exists(select 1 from information_schema.tables where table_schema='crm' and table_name=$1 and table_type='BASE TABLE') as ok",
      [table],
    );
    if (!exists.rows[0]?.ok) {
      missingTables.push(table);
      continue;
    }
    if (MIGRATION_OWNED_TABLES.has(table)) continue;
    const count = await client.query('select count(*)::int as n from crm."' + table.replaceAll('"', '""') + '"');
    const rows = Number(count.rows[0]?.n || 0);
    if (CRM_RUNTIME_MANAGED_TABLES.has(table)) {
      runtimeManagedRows[table] = rows;
      continue;
    }
    if (rows > 0) occupied.push({ table, rows });
  }
  if (missingTables.length) blocked.push('جدول‌های مقصد ناقص هستند: ' + missingTables.join(', '));
  if (occupied.length) blocked.push('جداول عملیاتی مقصد خالی نیستند؛ مهاجرت خودکار برای جلوگیری از ادغام ناامن متوقف شد: ' + occupied.map((item) => item.table + '=' + item.rows).join(', '));
  return { target: { database: checks.database, host: checks.host, environment: process.env.DATABASE_ENV || '' }, blocked, runtimeManagedRows };
}

async function validateStaffIdentities(_client: any, snapshot: Snapshot) {
  const users = Array.isArray(snapshot.users) ? snapshot.users : [];
  const hashes = users.map((user: any) => String(user?.passwordHash || '').trim());
  const invalid = hashes.some((hash) => !/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/i.test(hash));
  return {
    count: users.length,
    linked: invalid ? 0 : users.length,
    blocked: invalid ? ['یک یا چند کارمند رمز عبور scrypt معتبر ندارند؛ plaintext یا قالب ناشناخته قابل انتقال نیست.'] : [],
  };
}

function schemaFingerprint(tables: Map<string, RelationalTableMeta>) {
  const shape = [...tables.values()].sort((a, b) => a.name.localeCompare(b.name)).map((table) => ({
    name: table.name,
    columns: [...table.columns.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, meta]) => ({
      name, nullable: meta.nullable, hasDefault: meta.hasDefault, identity: meta.identity,
    })),
    primaryKey: table.primaryKey,
    foreignKeys: table.foreignKeys.map((fk) => ({
      column: fk.column, referencedTable: fk.referencedTable, referencedColumn: fk.referencedColumn,
    })).sort((a, b) => a.column.localeCompare(b.column)),
  }));
  return sha256(JSON.stringify(shape));
}

function expectedBusinessRows(snapshot: Snapshot) {
  return {
    contacts: (snapshot.contacts || []).length,
    deals: (snapshot.deals || []).length,
    inquiries: (snapshot.inquiries || []).length,
    proformas: (snapshot.proformas || []).length,
    final_invoices: (snapshot.finalInvoices || []).length,
    orders: (snapshot.orders || []).length,
    price_lists: (snapshot.priceLists || []).length,
    price_list_items: (snapshot.priceListItems || []).length,
  };
}

function sumAmounts(rows: any[], field: string): number {
  return (rows || []).reduce((sum, row) => sum + (Number(row?.[field]) || 0), 0);
}

function canonicalRows(rows: PlannedRow[]) {
  return rows
    .filter((row) => row.table !== 'schema_metadata')
    .map((planned) => ({
      table: planned.table,
      sourceKey: planned.sourceKey,
      parentTable: planned.parentTable || null,
      parentSourceKey: planned.parentSourceKey || null,
      row: Object.fromEntries(Object.entries(planned.row).sort(([a], [b]) => a.localeCompare(b))),
    }))
    .sort((a, b) => a.table.localeCompare(b.table) || a.sourceKey.localeCompare(b.sourceKey));
}

export async function verifyImportedBusinessData(
  client: any,
  snapshot: Snapshot,
  expectedTableRows: Record<string, number>,
  rules: ReturnType<typeof parseRelationalMapping>,
  tables: Map<string, RelationalTableMeta>,
  mappingPath: string,
  expectedRuntimeManagedRows: Record<string, number>,
) {
  // Verify every mapped table, not only the headline customer/order tables.
  // This catches silently skipped child rows, audit events and settings.
  for (const [table, expected] of Object.entries(expectedTableRows).sort(([a], [b]) => a.localeCompare(b))) {
    const actual = Number((await client.query('select count(*)::int as n from crm."' + table.replaceAll('"', '""') + '"')).rows[0]?.n || 0);
    if (actual !== expected) {
      throw new Error('تعداد رکوردهای crm.' + table + ' پس از مهاجرت برابر منبع نیست؛ transaction لغو شد.');
    }
  }
  for (const [table, expected] of Object.entries(expectedRuntimeManagedRows)) {
    const actual = Number((await client.query('select count(*)::int as n from crm."' + table.replaceAll('"', '""') + '"')).rows[0]?.n || 0);
    if (actual !== expected) {
      throw new Error('تعداد رکوردهای جدول عملیاتی ' + table + ' در حین مهاجرت تغییر کرد؛ transaction لغو شد.');
    }
  }
  const checks: Array<{ table: string; expected: number }> = [
    { table: 'contacts', expected: (snapshot.contacts || []).length },
    { table: 'deals', expected: (snapshot.deals || []).length },
    { table: 'inquiries', expected: (snapshot.inquiries || []).length },
    { table: 'proformas', expected: (snapshot.proformas || []).length },
    { table: 'final_invoices', expected: (snapshot.finalInvoices || []).length },
    { table: 'orders', expected: (snapshot.orders || []).length },
    { table: 'price_lists', expected: (snapshot.priceLists || []).length },
    { table: 'price_list_items', expected: (snapshot.priceListItems || []).length },
  ];
  for (const check of checks) {
    const actual = Number((await client.query('select count(*)::int as n from crm."' + check.table + '"')).rows[0]?.n || 0);
    if (actual !== check.expected) {
      throw new Error('تعداد رکوردهای crm.' + check.table + ' پس از مهاجرت برابر منبع نیست؛ transaction لغو شد.');
    }
  }
  const financialChecks = [
    { table: 'proformas', field: 'payable_amount', source: snapshot.proformas || [], sourceField: 'payableAmount' },
    { table: 'orders', field: 'payable_amount', source: snapshot.orders || [], sourceField: 'payableAmount' },
    { table: 'final_invoices', field: 'payable_amount', source: snapshot.finalInvoices || [], sourceField: 'payableAmount' },
  ];
  for (const check of financialChecks) {
    const actual = Number((await client.query('select coalesce(sum("' + check.field + '"),0)::text as total from crm."' + check.table + '"')).rows[0]?.total || 0);
    const expected = sumAmounts(check.source, check.sourceField);
    if (Math.abs(actual - expected) > 0.0001) {
      throw new Error('جمع مالی crm.' + check.table + ' با منبع تطبیق ندارد؛ transaction لغو شد.');
    }
  }

  // Rehydrate the entire normalized schema and compare every mapped business
  // field against the source plan. This detects same-count but wrong-value rows.
  const reloaded = await loadRelationalSnapshot(client, { mappingPath });
  const expectedRows = canonicalRows(buildRelationalRows(snapshot, rules, tables).rows);
  const actualRows = canonicalRows(buildRelationalRows(reloaded.snapshot, rules, tables).rows);
  if (sha256(JSON.stringify(actualRows)) !== sha256(JSON.stringify(expectedRows))) {
    const expectedByKey = new Map(expectedRows.map((row) => [row.table + '|' + row.sourceKey, row]));
    const actualByKey = new Map(actualRows.map((row) => [row.table + '|' + row.sourceKey, row]));
    const mismatchCounts = new Map<string, number>();
    const recordMismatch = (path: string) => mismatchCounts.set(path, (mismatchCounts.get(path) || 0) + 1);
    for (const key of new Set([...expectedByKey.keys(), ...actualByKey.keys()])) {
      const expected = expectedByKey.get(key);
      const actual = actualByKey.get(key);
      const table = expected?.table || actual!.table;
      if (!expected || !actual) {
        recordMismatch(table + (expected ? '.__missing_from_snapshot__' : '.__extra_in_snapshot__'));
        continue;
      }
      if (expected.parentTable !== actual.parentTable || expected.parentSourceKey !== actual.parentSourceKey) {
        recordMismatch(table + '.__parent__');
      }
      for (const column of new Set([...Object.keys(expected.row), ...Object.keys(actual.row)])) {
        if (!isDeepStrictEqual(expected.row[column], actual.row[column])) recordMismatch(table + '.' + column);
      }
    }
    const mismatchTables = new Set([...mismatchCounts.keys()].map((field) => field.split('.')[0]));
    const rowCounts = [...mismatchTables].sort().map((table) =>
      table + '.__row_counts__=' + expectedRows.filter((row) => row.table === table).length + '/' + actualRows.filter((row) => row.table === table).length,
    );
    const diagnostic = [...mismatchCounts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 30)
      .map(([field, count]) => field + '=' + count)
      .concat(rowCounts)
      .join(', ');
    throw new Error('CRM PostgreSQL round-trip mismatch (tables/fields only; values and IDs withheld): ' + diagnostic);
  }
}

function lookupColumns(table: RelationalTableMeta, row: Record<string, unknown>): string[] {
  if (row.parent_id !== undefined && row.id !== undefined) return ['parent_id', 'id'];
  if (row.id !== undefined) return ['id'];
  if (row.parent_id !== undefined && row.map_key !== undefined) return ['parent_id', 'map_key'];
  if (row.parent_id !== undefined && row.field_key !== undefined) return ['parent_id', 'field_key'];
  if (row.parent_id !== undefined && row.header_name !== undefined) return ['parent_id', 'header_name'];
  if (row.parent_id !== undefined && row.position !== undefined) return ['parent_id', 'position'];
  return table.primaryKey;
}

export async function insertPlannedRows(client: any, planned: PlannedRow[], tables: Map<string, RelationalTableMeta>) {
  const databaseKeys = new Map<string, unknown>();
  for (const plannedRow of planned) {
    const table = tables.get(plannedRow.table);
    if (!table) throw new Error('جدول مقصد ' + plannedRow.table + ' وجود ندارد.');
    if (plannedRow.table === 'schema_metadata') continue; // Installed and versioned by the guarded schema migration.
    const row: Record<string, unknown> = { ...plannedRow.row };
    if (plannedRow.parentTable) {
      const parentKey = databaseKeys.get(plannedRow.parentTable + '|' + plannedRow.parentSourceKey);
      if (parentKey === undefined || parentKey === null) {
        throw new Error('کلید والد برای crm.' + plannedRow.table + ' پیدا نشد؛ transaction لغو شد.');
      }
      row.parent_id = parentKey;
    }
    const columns = Object.keys(row).filter((column) => table.columns.has(column) && row[column] !== undefined);
    if (!columns.length) throw new Error('هیچ ستونی برای درج در crm.' + plannedRow.table + ' ساخته نشد.');
    const primaryKey = table.primaryKey[0];
    if (!primaryKey) throw new Error('کلید اصلی crm.' + plannedRow.table + ' مشخص نیست.');
    const quotedColumns = columns.map((column) => '"' + column.replaceAll('"', '""') + '"').join(',');
    const placeholders = columns.map((_, index) => '$' + (index + 1)).join(',');
    const values = columns.map((column) => row[column]);
    const result = await client.query(
      'insert into crm."' + plannedRow.table.replaceAll('"', '""') + '" (' + quotedColumns + ') values (' + placeholders + ') on conflict do nothing returning "' + primaryKey + '"',
      values,
    );
    let databaseKey = result.rows[0]?.[primaryKey];
    if (databaseKey === undefined) {
      if (primaryKey !== 'row_id' && row[primaryKey] !== undefined) {
        databaseKey = row[primaryKey];
      } else {
        const whereColumns = lookupColumns(table, row).filter((column) => row[column] !== undefined);
        if (!whereColumns.length) throw new Error('رکورد تکراری crm.' + plannedRow.table + ' قابل بازیابی نیست.');
        const where = whereColumns.map((column, index) => '"' + column + '"=$' + (index + 1)).join(' and ');
        const found = await client.query(
          'select "' + primaryKey + '" from crm."' + plannedRow.table.replaceAll('"', '""') + '" where ' + where + ' limit 1',
          whereColumns.map((column) => row[column]),
        );
        databaseKey = found.rows[0]?.[primaryKey];
      }
    }
    if (databaseKey === undefined || databaseKey === null) {
      throw new Error('کلید اصلی رکورد crm.' + plannedRow.table + ' پس از درج بازیابی نشد.');
    }
    databaseKeys.set(plannedRow.table + '|' + plannedRow.sourceKey, databaseKey);
  }
}

async function verifyApproval(planSha: string) {
  if (process.env.CRM_DATA_IMPORT_APPROVED !== 'yes') {
    throw new Error('اجرای Import نیازمند تأیید صریح مالک است: CRM_DATA_IMPORT_APPROVED=yes');
  }
  const reviewed = String(process.env.CRM_REVIEWED_IMPORT_PLAN_SHA256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(reviewed) || reviewed !== planSha) {
    throw new Error('CRM_REVIEWED_IMPORT_PLAN_SHA256 با برنامه فعلی تطبیق ندارد؛ ابتدا crm:db:import:plan را اجرا و خروجی را بازبینی کنید.');
  }
  const backupPath = String(process.env.VERIFIED_BACKUP_PATH || '').trim();
  const expected = String(process.env.VERIFIED_BACKUP_SHA256 || '').trim().toLowerCase();
  if (!path.isAbsolute(backupPath) || !/^[a-f0-9]{64}$/.test(expected)) {
    throw new Error('برای Import باید مسیر مطلق نسخه پشتیبان دیتابیس و SHA-256 آن مشخص شود.');
  }
  const stat = await fs.stat(backupPath);
  if (!stat.isFile() || stat.size === 0) throw new Error('نسخه پشتیبان خالی یا نامعتبر است.');
  if (sha256(await fs.readFile(backupPath)) !== expected) throw new Error('SHA-256 نسخه پشتیبان معتبر نیست.');
}

async function createPlan(root: string, clientOverride?: any) {
  const sourcePath = path.resolve(process.env.CRM_JSON_SOURCE || path.join(root, 'crm', 'data', 'crm-db.json'));
  const mappingPath = path.join(root, 'crm', 'docs', 'POSTGRESQL_FIELD_MAPPING.md');
  if (!await fs.stat(sourcePath).then(() => true).catch(() => false)) {
    throw new Error('فایل JSON مبنا پیدا نشد؛ مسیر واقعی را با CRM_JSON_SOURCE مشخص کنید.');
  }
  const sourceBytes = await fs.readFile(sourcePath);
  const snapshot = JSON.parse(sourceBytes.toString('utf8')) as Snapshot;
  const mappingBytes = await fs.readFile(mappingPath);
  const mappingText = mappingBytes.toString('utf8');
  const rules = parseRelationalMapping(mappingText);
  const validation = validateCrmSnapshot(snapshot, rules);
  if (validation.errors.length) {
    throw new Error('اعتبارسنجی فایل CRM ناموفق است: ' + validation.errors.join(' | '));
  }
  const client = clientOverride || database();
  const mappedTables = [...new Set(rules.map((rule) => rule.table))];
  const runtimeManagedTables = [...CRM_RUNTIME_MANAGED_TABLES];
  const managedTables = [...new Set([...mappedTables, ...runtimeManagedTables])];
  const inspected = await inspectTarget(client, managedTables);
  const tables = await loadTableMetadata(client);
  const unclassifiedTables = [...tables.keys()].filter((table) => !managedTables.includes(table));
  if (unclassifiedTables.length) inspected.blocked.push('جدول‌های CRM فاقد مالکیت نگاشت یا runtime هستند: ' + unclassifiedTables.join(', '));
  const missingColumns: string[] = [];
  for (const rule of rules) {
    const table = tables.get(rule.table);
    if (!table) continue;
    if (rule.column && !table.columns.has(rule.column)) missingColumns.push(rule.table + '.' + rule.column);
  }
  if (missingColumns.length) inspected.blocked.push('ستون‌های نگاشت‌شده در مقصد وجود ندارند: ' + [...new Set(missingColumns)].join(', '));
  const relational = buildRelationalRows(snapshot, rules, tables);
  const staff = await validateStaffIdentities(client, snapshot);
  inspected.blocked.push(...staff.blocked);
  const plan: ImportPlan = {
    target: inspected.target,
    source: { file: path.basename(sourcePath), bytes: sourceBytes.length, sha256: sha256(sourceBytes) },
    mapping: { fileSha256: sha256(mappingBytes), rules: rules.length, mappedTables: mappedTables.length },
    runtimeManagedTables,
    runtimeManagedRows: inspected.runtimeManagedRows,
    schema: { sha256: schemaFingerprint(tables), tables: tables.size },
    rowCounts: relational.counts,
    expectedBusinessRows: expectedBusinessRows(snapshot),
    staff: { count: staff.count, validScryptHashes: staff.linked },
    blocked: [...new Set(inspected.blocked)],
    warnings: validation.warnings,
    writesPerformed: false,
  };
  return {
    plan,
    planSha256: sha256(JSON.stringify(plan)),
    sourcePath,
    snapshot,
    rules,
    tables,
    relational,
  };
}

async function main() {
  const root = await loadEnvironment();
  const command = process.argv[2] || 'plan';
  if (process.env.CRM_PREVIEW_MODE === '1') {
    throw new Error('CRM data import is disabled in the read-only preview environment.');
  }
  if (!['plan', 'apply'].includes(command)) throw new Error('Usage: npm run crm:db:import:plan | npm run crm:db:import');
  if (process.env.DATA_BACKEND !== 'postgres' || process.env.DATABASE_SCHEMA !== 'crm' || !process.env.DATABASE_URL) {
    throw new Error('CRM import requires DATA_BACKEND=postgres, DATABASE_SCHEMA=crm, and the dedicated CRM DATABASE_URL.');
  }
  const databaseName = decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.replace(/^\//, ''));
  if (databaseName !== 'sanatpish_crm' || (process.env.CRM_DATABASE_NAME && process.env.CRM_DATABASE_NAME !== databaseName)) {
    throw new Error('Refusing import unless target database is the separately named sanatpish_crm database.');
  }
  if (!process.env.DATABASE_ENV) throw new Error('DATABASE_ENV باید صریحاً تنظیم شود.');
  if (process.env.DATABASE_ENV === 'production' && (process.env.DATABASE_SSL !== 'require' || process.env.CRM_DATABASE_NAME !== databaseName)) {
    throw new Error('اتصال دیتابیس Production باید DATABASE_SSL=require داشته باشد.');
  }

  try {
    const prepared = await createPlan(root);
    console.log(JSON.stringify({ ...prepared.plan, planSha256: prepared.planSha256 }, null, 2));
    if (prepared.plan.blocked.length) {
      process.exitCode = 1;
      return;
    }
    if (command === 'plan') return;
    await verifyApproval(prepared.planSha256);
    await transaction(async (client) => {
      await client.query("select pg_advisory_xact_lock(hashtextextended('sanatpish:crm_data_import',0))");
      const current = await createPlan(root, client);
      if (current.planSha256 !== prepared.planSha256) {
        throw new Error('وضعیت دیتابیس یا فایل منبع پس از بازبینی تغییر کرده است؛ Import متوقف شد.');
      }
      if (current.plan.blocked.length) throw new Error(current.plan.blocked.join(' | '));
      await verifyApproval(current.planSha256);
      await insertPlannedRows(client, current.relational.rows, current.tables);
      await verifyImportedBusinessData(client, current.snapshot, current.relational.counts, current.rules, current.tables, path.join(root, 'crm', 'docs', 'POSTGRESQL_FIELD_MAPPING.md'), current.plan.runtimeManagedRows);
    });
    console.log(JSON.stringify({
      imported: true,
      sourceSha256: prepared.plan.source.sha256,
      importedTableCount: prepared.plan.mapping.mappedTables,
      verifiedTableCount: Object.keys(prepared.plan.rowCounts).length,
      verifiedTableRows: prepared.plan.rowCounts,
      preservedRuntimeManagedTables: prepared.plan.runtimeManagedTables,
      preservedRuntimeManagedRows: prepared.plan.runtimeManagedRows,
      verifiedBusinessRows: prepared.plan.expectedBusinessRows,
      financialTotalsVerified: true,
      productionRuntimeSwitched: false,
      jsonSourceDeleted: false,
    }, null, 2));
  } finally {
    await closeDatabase().catch(() => undefined);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
