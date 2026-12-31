import fs from 'node:fs/promises';
import path from 'node:path';
import {
  buildRelationalRows,
  buildRelationalTableSpecs,
  orderRelationalTables,
  parseRelationalMapping,
  resolveTableContexts,
  ColumnMeta,
  MappingRule,
  PathToken,
  RelationalTableMeta,
  RelationalTableSpec,
} from './relational-mapper.ts';

export type SqlExecutor = { query(text: string, values?: unknown[]): Promise<{ rows: any[]; rowCount?: number | null }> };
export type RelationalSnapshot = {
  snapshot: Record<string, any>;
  revision: string;
  rules: MappingRule[];
  tables: Map<string, RelationalTableMeta>;
  specs: Map<string, RelationalTableSpec>;
  orderedSpecs: RelationalTableSpec[];
  rowKeys: Map<string, unknown>;
};

const ARRAY_ROOTS = new Set([
  'proformas', 'proformaVersions', 'finalInvoices', 'customerEvents', 'apiAuditLogs',
  'priceLists', 'priceListItems', 'customerSpecialPrices', 'priceHistory', 'contacts', 'customerAddresses',
  'customerRelatedPersons', 'customerMergeLogs', 'pipelines', 'deals', 'inquiries', 'orders', 'payments',
  'cheques', 'creditReservations', 'supplyRequests', 'shipments', 'returns', 'activities', 'notifications',
  'supportTickets', 'smsMessages', 'smsReceived', 'smsTemplates', 'smsLines', 'smsAutomationRules',
  'dailyTasks', 'cards', 'cardPipelines', 'automationRules', 'automationRuns', 'salesGoals', 'commissionRules',
  'commissionRecords', 'factories', 'forzaRecords', 'departments', 'roles', 'users', 'userSessions',
  'approvalRequests', 'auditLogs', 'failedJobs', 'processedWebhookEventIds', 'accountingLogs', 'importLogs',
  'exportLogs', 'customFieldDefinitions', 'attachments', 'pinnedRecords', 'dossierNotes',
  'inventoryLocations', 'inventoryStockLedger', 'inventoryReceipts', 'inventoryReceiptItems',
  'inventoryReservations', 'inventoryReservationItems', 'inventoryDiscrepancies',
  'stockCountSessions', 'stockCountItems', 'warehouseExitChecks',
  'orderFulfillmentTasks', 'fulfillmentTaskItems',
  'productCreationRequests', 'productApprovalHistory',
]);

const APPEND_ONLY_TABLES = new Set(['audit_logs']);

function repositoryRoot(): string {
  const cwd = path.resolve(process.cwd());
  return path.basename(cwd) === 'crm' ? path.resolve(cwd, '..') : cwd;
}

function sourcePathTokens(source: string): PathToken[] {
  return source.split('.').map((part) => {
    const each = part.endsWith('[]');
    return { key: each ? part.slice(0, -2) : part, each };
  });
}

function buildSnapshotSkeleton(rules: MappingRule[]): Record<string, any> {
  const snapshot: Record<string, any> = {};
  for (const rule of rules) {
    const root = rule.tokens[0]?.key;
    if (!root || Object.prototype.hasOwnProperty.call(snapshot, root)) continue;
    snapshot[root] = ARRAY_ROOTS.has(root) ? [] : {};
  }
  return snapshot;
}

const relationalMetadataCache = new Map<string, { tables: Map<string, RelationalTableMeta>; cachedAt: number }>();
const RELATIONAL_METADATA_CACHE_TTL_MS = 5 * 60_000;

function relationalMetadataCacheKey(): string | null {
  const raw = process.env.DATABASE_URL;
  // Pure mapper/unit fixtures may use a mock executor without a configured
  // database. Do not share their schema metadata across unrelated fixtures.
  if (!raw) return null;
  const url = new URL(raw);
  // Never include credentials or query parameters in the cache key.
  return [url.protocol, url.hostname, url.port, url.pathname, process.env.DATABASE_SCHEMA || 'crm'].join('|');
}

/** Explicitly invalidate metadata after DDL/migrations; cache is scoped to the configured database. */
export function invalidateRelationalTableMetadata(): void {
  const cacheKey = relationalMetadataCacheKey();
  if (cacheKey) relationalMetadataCache.delete(cacheKey);
}

export async function loadRelationalTableMetadata(client: SqlExecutor): Promise<Map<string, RelationalTableMeta>> {
  // node-postgres returns a different pooled client for each transaction.
  // Keying by that transient client defeats caching and reloads all catalog
  // tables on every request; use the configured database identity instead.
  const cacheKey = relationalMetadataCacheKey();
  const cached = cacheKey ? relationalMetadataCache.get(cacheKey) : undefined;
  if (cached && Date.now() - cached.cachedAt < RELATIONAL_METADATA_CACHE_TTL_MS) {
    return cached.tables;
  }
  // node-postgres clients serialize queries; run these sequentially to avoid
  // queuing concurrent client.query() calls on the same connection.
  // Only persistent CRM base tables participate in the business snapshot and
  // its no-JSON storage policy. Read-only projections (e.g. a ledger view
  // aggregating normalized document items) are not stored business JSON and
  // must never be treated as writable tables.
  const columnResult = await client.query(
    "select c.table_name,c.column_name,c.is_nullable,c.column_default,c.is_identity,c.data_type,c.udt_name from information_schema.columns c join information_schema.tables t on t.table_catalog=c.table_catalog and t.table_schema=c.table_schema and t.table_name=c.table_name where c.table_schema='crm' and t.table_type='BASE TABLE' order by c.table_name,c.ordinal_position"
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
      tables.set(row.table_name, {
        name: row.table_name,
        columns: new Map<string, ColumnMeta>(),
        primaryKey: [],
        foreignKeys: [],
      });
    }
    tables.get(row.table_name)!.columns.set(row.column_name, {
      nullable: row.is_nullable === 'YES',
      hasDefault: row.column_default !== null,
      identity: row.is_identity === 'YES',
      dataType: row.data_type,
      udtName: row.udt_name,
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
    });
  }
  if (cacheKey) relationalMetadataCache.set(cacheKey, { tables, cachedAt: Date.now() });
  return tables;
}

function quoteIdentifier(value: string): string {
  return '"' + value.replaceAll('"', '""') + '"';
}

function normaliseDatabaseValue(value: any, meta?: ColumnMeta): any {
  if (value === null || value === undefined) return undefined;
  if (value instanceof Date) {
    const iso = value.toISOString();
    return meta?.dataType === 'date' ? iso.slice(0, 10) : iso;
  }
  const type = meta?.dataType || '';
  if (['smallint', 'integer', 'bigint', 'numeric', 'decimal', 'real', 'double precision'].includes(type)) {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error('مقدار عددی نامعتبر در دیتابیس CRM دریافت شد.');
    return number;
  }
  if (type === 'boolean') return value === true || value === 'true';
  return value;
}

function resolveSecretReference(value: any, preserveMissing = false): any {
  if (typeof value !== 'string' || !value.startsWith('env:')) return value;
  const name = value.slice(4);
  return process.env[name] || (preserveMissing ? value : '');
}

function setPath(target: Record<string, any>, tokens: PathToken[], value: any): void {
  if (!tokens.length) return;
  let current = target;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.each) throw new Error('مسیر آرایه‌ای در ستون عادی CRM پشتیبانی نمی‌شود: ' + token.key);
    if (index === tokens.length - 1) {
      if (value !== undefined) current[token.key] = value;
      return;
    }
    if (!current[token.key] || typeof current[token.key] !== 'object' || Array.isArray(current[token.key])) {
      current[token.key] = {};
    }
    current = current[token.key];
  }
}

function ensureObjectPath(target: Record<string, any>, tokens: PathToken[]): Record<string, any> {
  let current = target;
  for (const token of tokens) {
    if (token.each) throw new Error('مسیر map نباید به آرایه ختم شود.');
    if (!current[token.key] || typeof current[token.key] !== 'object' || Array.isArray(current[token.key])) {
      current[token.key] = {};
    }
    current = current[token.key];
  }
  return current;
}

function ensureArrayPath(target: Record<string, any>, tokens: PathToken[]): any[] {
  if (!tokens.length || !tokens[tokens.length - 1].each) {
    throw new Error('مسیر جدول فرزند باید به یک مجموعه ختم شود.');
  }
  let current = target;
  for (let index = 0; index < tokens.length - 1; index += 1) {
    const token = tokens[index];
    if (token.each) throw new Error('آرایه میانی در مسیر جدول فرزند پشتیبانی نمی‌شود.');
    if (!current[token.key] || typeof current[token.key] !== 'object' || Array.isArray(current[token.key])) {
      current[token.key] = {};
    }
    current = current[token.key];
  }
  const last = tokens[tokens.length - 1];
  if (!Array.isArray(current[last.key])) current[last.key] = [];
  return current[last.key];
}

function decodeCustomField(row: Record<string, any>, table: RelationalTableMeta): any {
  const textValue = normaliseDatabaseValue(row.text_value, table.columns.get('text_value'));
  if (textValue !== undefined) return textValue;
  const numberValue = normaliseDatabaseValue(row.number_value, table.columns.get('number_value'));
  if (numberValue !== undefined) return numberValue;
  const dateValue = normaliseDatabaseValue(row.date_value, table.columns.get('date_value'));
  if (dateValue !== undefined) return dateValue;
  const booleanValue = normaliseDatabaseValue(row.boolean_value, table.columns.get('boolean_value'));
  if (booleanValue !== undefined) return booleanValue;
  return '';
}

function mappedRecordValue(
  row: Record<string, any>,
  spec: RelationalTableSpec,
  table: RelationalTableMeta,
): any {
  const hasMappedColumns = spec.rules.some((rule) => Boolean(rule.column));
  if (spec.name === 'webhook_inbox') return String(row.id);
  if (!hasMappedColumns) {
    if (table.columns.has('value')) return normaliseDatabaseValue(row.value, table.columns.get('value'));
    if (table.columns.has('id') && spec.name === 'webhook_inbox') return String(row.id);
    throw new Error('ساختار رکورد CRM قابل بازسازی نیست: ' + spec.name);
  }

  const value: Record<string, any> = {};
  if (spec.mode !== 'single' && table.columns.has('id') && row.id !== undefined && row.id !== null) {
    value.id = String(row.id);
  }
  for (const rule of spec.rules) {
    if (!rule.column) continue;
    const suffix = rule.tokens.slice(spec.prefix.length);
    let columnValue = normaliseDatabaseValue(row[rule.column], table.columns.get(rule.column));
    if (rule.annotation?.includes('external secret reference; no plaintext')) {
      columnValue = resolveSecretReference(columnValue);
    }
    if (rule.annotation?.includes('hash, never raw token')) {
      if (!suffix.length) throw new Error('مسیر هش توکن CRM نامعتبر است: ' + rule.source);
      const hashSuffix = suffix.map((token) => ({ ...token }));
      hashSuffix[hashSuffix.length - 1].key += 'Hash';
      setPath(value, hashSuffix, columnValue);
    } else {
      setPath(value, suffix, columnValue);
    }
  }
  return value;
}

function attachChildRecord(
  parentValue: any,
  parentSpec: RelationalTableSpec,
  spec: RelationalTableSpec,
  table: RelationalTableMeta,
  row: Record<string, any>,
  recordValue: any,
): void {
  const suffix = spec.prefix.slice(parentSpec.prefix.length);
  if (!suffix.length) throw new Error('مسیر اتصال جدول فرزند CRM خالی است: ' + spec.name);

  if (spec.mode === 'map') {
    const map = ensureObjectPath(parentValue, suffix);
    if (table.columns.has('field_key')) {
      map[String(row.field_key)] = decodeCustomField(row, table);
      return;
    }
    if (table.columns.has('header_name')) {
      const headerValue = row.secret_ref ? resolveSecretReference(row.secret_ref, true) : row.value_template;
      map[String(row.header_name)] = headerValue ?? '';
      return;
    }
    if (table.columns.has('map_key')) {
      const key = String(row.map_key);
      const value = normaliseDatabaseValue(row.value, table.columns.get('value'));
      if (spec.name === 'roles_permissions' || spec.name === 'staff_users_permission_overrides') {
        if (!Array.isArray(map[key])) map[key] = [];
        map[key].push(value);
      } else {
        map[key] = value;
      }
      return;
    }
    throw new Error('نوع map جدول CRM پشتیبانی نمی‌شود: ' + spec.name);
  }

  if (suffix[suffix.length - 1].each) {
    const array = ensureArrayPath(parentValue, suffix);
    array.push(recordValue);
    return;
  }
  setPath(parentValue, suffix, recordValue);
}

function orderByForTable(spec: RelationalTableSpec, table: RelationalTableMeta): string {
  const columns: string[] = [];
  if (spec.parent) columns.push(quoteIdentifier(spec.parent.column));
  if (table.columns.has('position')) columns.push(quoteIdentifier('position'));
  if (table.columns.has('created_at')) columns.push(quoteIdentifier('created_at'));
  if (table.columns.has('name')) columns.push(quoteIdentifier('name'));
  for (const key of table.primaryKey) columns.push(quoteIdentifier(key));
  return columns.length ? ' ORDER BY ' + [...new Set(columns)].join(', ') : '';
}

export function makeRelationalSchemaPlan(
  rules: MappingRule[],
  tables: Map<string, RelationalTableMeta>,
): { snapshotSkeleton: Record<string, any>; specs: Map<string, RelationalTableSpec>; orderedSpecs: RelationalTableSpec[] } {
  const snapshotSkeleton = buildSnapshotSkeleton(rules);
  const specs = buildRelationalTableSpecs(rules, tables, snapshotSkeleton);
  const orderedSpecs = orderRelationalTables(specs);
  return { snapshotSkeleton, specs, orderedSpecs };
}

declare const __CRM_RELEASE_MAPPING_TEXT__: string | undefined;

export async function loadRelationalSnapshot(
  client: SqlExecutor,
  options: { mappingPath?: string; roots?: readonly string[] } = {},
): Promise<RelationalSnapshot> {
  const root = repositoryRoot();
  const mappingPath = options.mappingPath || path.join(root, 'crm', 'docs', 'POSTGRESQL_FIELD_MAPPING.md');
  const mappingText = !options.mappingPath && typeof __CRM_RELEASE_MAPPING_TEXT__ === 'string'
    ? __CRM_RELEASE_MAPPING_TEXT__
    : await fs.readFile(mappingPath, 'utf8');
  // Adopted Supabase stores identity/session links, never CRM-owned password or token hashes.
  const adopted = process.env.DATABASE_SCHEMA === 'adopted' && process.env.CRM_SHARED_DATABASE_APPROVED === '1';
  const effectiveMapping = adopted ? mappingText.split('\n').filter(line => !/^\s*-\s+(users\[\]\.(passwordHash|passwordResetTokenHash|passwordResetExpiresAt)|userSessions\[\]\.tokenHash)\s+->/.test(line)).join('\n') + '\n' + "- users[].authUserId -> staff_users.auth_user_id\n- userSessions[].authSessionId -> user_sessions.auth_session_id\n" : mappingText;
  const rules = parseRelationalMapping(effectiveMapping);
  if (!rules.length) throw new Error('سند نگاشت CRM خالی است.');

  const metadataResult = await client.query(
    "select schema_version,storage_engine,supabase_compatible,updated_at,admin_claimed from crm.schema_metadata where id=1"
  );
  if (!metadataResult.rows[0]) {
    throw new Error('رکورد schema_metadata پیدا نشد؛ ابتدا Migration و Import کنترل‌شده CRM را اجرا کنید.');
  }
  const revision = String(metadataResult.rows[0].updated_at || '');
  const tables = await loadRelationalTableMetadata(client);
  if (adopted && (!tables.get('staff_users')?.columns.has('auth_user_id') || !tables.get('user_sessions')?.columns.has('auth_session_id'))) {
    // Do not retain an incomplete schema snapshot after a failed validation.
    // Provisioning/migration may add these columns before the next retry on
    // the same database executor.
    invalidateRelationalTableMetadata();
    throw new Error('CRM_ADOPTED_AUTH_SCHEMA_MISMATCH');
  }
  const jsonColumns = [...tables.values()].flatMap((table) =>
    [...table.columns.entries()]
      .filter(([columnName, column]) =>
        (column.dataType === 'json' || column.dataType === 'jsonb') &&
        // Migration 0006 stores only bounded, validated vendor read projections here.
        // This cache is not part of the CRM business snapshot or repository write plan.
        !(table.name === 'sepidar_sync_snapshots' && columnName === 'rows' && column.dataType === 'jsonb') &&
        // Sepidyar Gateway v1 stores bounded, validated source snapshots separately
        // from the CRM business snapshot, matching the native V101 read projection.
        !(table.name === 'sepidyar_v1_sync_snapshots' && columnName === 'rows' && column.dataType === 'jsonb') &&
        // The transactional outbox is infrastructure, not part of the CRM
        // business snapshot or relational mapping. Its bounded event payload
        // is intentionally JSONB for durable event replay.
        !(table.name === 'event_outbox' && columnName === 'payload' && column.dataType === 'jsonb'))
      .map(([column]) => table.name + '.' + column)
  );
  if (jsonColumns.length) {
    throw new Error('برای رعایت سیاست ذخیره‌سازی رابطه‌ای، ستون JSON/JSONB در CRM مجاز نیست: ' + jsonColumns.join(', '));
  }

  const { snapshotSkeleton, specs, orderedSpecs } = makeRelationalSchemaPlan(rules, tables);
  const snapshot = snapshotSkeleton;
  // Root-scoped replacement transactions need only their declared collections
  // and mapping ancestors. Unrelated business tables are never read or written.
  const selectedTables = new Set<string>();
  const include = (spec: RelationalTableSpec) => {
    if (selectedTables.has(spec.name)) return;
    selectedTables.add(spec.name);
    if (spec.parent) {
      const parent = specs.get(spec.parent.referencedTable);
      if (!parent) throw new Error('CRM parent specification missing: ' + spec.name);
      include(parent);
    }
  };
  for (const spec of orderedSpecs) {
    if (!options.roots || options.roots.includes(spec.prefix[0].key)) include(spec);
  }
  const readSpecs = orderedSpecs.filter(spec => selectedTables.has(spec.name));
  const rowsByTable = new Map<string, Record<string, any>[]>();
  const contextsByTable = new Map<string, Map<string, any>>();
  const rowKeys = new Map<string, unknown>();

  // Fetch every selected CRM table in one PostgreSQL round-trip. A single
  // statement runs inside the caller's existing REPEATABLE READ transaction,
  // preserving a consistent snapshot while eliminating 100+ sequential RTTs.
  const tableQueries = readSpecs.map((spec, index) => {
    const table = tables.get(spec.name);
    if (!table) throw new Error('جدول CRM در schema مقصد وجود ندارد: ' + spec.name);
    if (!table.primaryKey[0]) throw new Error('کلید اصلی جدول CRM مشخص نیست: ' + spec.name);
    const relation = 'crm.' + quoteIdentifier(spec.name);
    const where = spec.name === 'webhook_inbox' ? " WHERE status='processed'" : '';
    const order = orderByForTable(spec, table).replace(/^ ORDER BY /, '');
    const aggregateOrder = order ? ' ORDER BY ' + order : '';
    return "SELECT " + index + "::int AS table_index, COALESCE(jsonb_agg(to_jsonb(t)" + aggregateOrder + "), '[]'::jsonb) AS rows FROM " + relation + " AS t" + where;
  });
  const groupedResult = await client.query(tableQueries.join(' UNION ALL ') + ' ORDER BY table_index');
  for (const item of groupedResult.rows) {
    const spec = readSpecs[Number(item.table_index)];
    if (!spec) throw new Error('CRM grouped snapshot returned an unknown table index.');
    rowsByTable.set(spec.name, Array.isArray(item.rows) ? item.rows : []);
  }

  for (const spec of readSpecs) {
    const table = tables.get(spec.name)!;
    const primaryKey = table.primaryKey[0];
    const rows = rowsByTable.get(spec.name) || [];
    const contexts = new Map<string, any>();
    contextsByTable.set(spec.name, contexts);

    if (spec.parent) {
      const parentContexts = contextsByTable.get(spec.parent.referencedTable);
      const parentSpec = specs.get(spec.parent.referencedTable);
      if (!parentContexts || !parentSpec) throw new Error('جدول والد CRM بارگذاری نشده است: ' + spec.parent.referencedTable);
      // Empty child collections must remain usable by existing CRM domain logic.
      const suffix = spec.prefix.slice(parentSpec.prefix.length);
      for (const parent of parentContexts.values()) {
        if (parent === undefined || parent === null || typeof parent !== 'object') continue;
        if (spec.mode === 'map') ensureObjectPath(parent, suffix);
        else if (suffix.at(-1)?.each) ensureArrayPath(parent, suffix);
      }
      for (const row of rows) {
        const parentValue = parentContexts.get(String(row[spec.parent.column]));
        if (parentValue === undefined) {
          throw new Error('رکورد والد در CRM پیدا نشد؛ جدول: ' + spec.name);
        }
        const recordValue = spec.mode === 'map' ? undefined : mappedRecordValue(row, spec, table);
        attachChildRecord(parentValue, parentSpec, spec, table, row, recordValue);
        contexts.set(String(row[primaryKey]), recordValue);
      }
    } else if (spec.mode === 'single') {
      if (rows.length !== 1) {
        throw new Error('جدول تنظیمات اصلی CRM باید دقیقاً یک رکورد داشته باشد: ' + spec.name + ' (' + rows.length + ')');
      }
      const value = mappedRecordValue(rows[0], spec, table);
      const rootKey = spec.prefix[0].key;
      snapshot[rootKey] = value;
      contexts.set(String(rows[0][primaryKey]), value);
    } else {
      const rootKey = spec.prefix[0].key;
      if (!Array.isArray(snapshot[rootKey])) snapshot[rootKey] = [];
      for (const row of rows) {
        const value = mappedRecordValue(row, spec, table);
        snapshot[rootKey].push(value);
        contexts.set(String(row[primaryKey]), value);
      }
    }
  }

  // Match children within the actual database parent, not the global query order.
  // Source parent order and lexical SQL parent-ID order are not equivalent.
  for (const spec of readSpecs) {
    const table = tables.get(spec.name)!;
    const primaryKey = table.primaryKey[0];
    const rows = rowsByTable.get(spec.name) || [];
    const contexts = resolveTableContexts(snapshot, spec);
    if (contexts.length !== rows.length) {
      throw new Error('CRM row count mismatch: ' + spec.name);
    }
    const remaining = new Set(rows);
    const parentSpec = spec.parent ? specs.get(spec.parent.referencedTable)! : undefined;
    // Keep insertion order, while avoiding a scan of every remaining row for
    // every context. Child rows are partitioned by their real parent and rows
    // with an id can be matched directly inside that partition.
    const groups = new Map<string, Set<Record<string, any>>>();
    const ids = new Map<string, Map<string, Set<Record<string, any>>>>();
    for (const row of rows) {
      const groupKey = spec.parent ? String(row[spec.parent.column]) : '';
      if (!groups.has(groupKey)) groups.set(groupKey, new Set());
      groups.get(groupKey)!.add(row);
      if (row.id !== undefined) {
        if (!ids.has(groupKey)) ids.set(groupKey, new Map());
        const groupIds = ids.get(groupKey)!;
        const id = String(row.id);
        if (!groupIds.has(id)) groupIds.set(id, new Set());
        groupIds.get(id)!.add(row);
      }
    }
    for (const context of contexts) {
      const parentContext = parentSpec ? context.ancestors.get(sourcePathForDebug(parentSpec.prefix)) : undefined;
      const parentKey = parentContext && parentSpec ? rowKeys.get(parentSpec.name + '|' + parentContext.sourceKey) : undefined;
      if (spec.parent && parentKey === undefined) throw new Error('CRM parent key missing: ' + spec.name);
      const groupKey = spec.parent ? String(parentKey) : '';
      const candidates = groups.get(groupKey) || new Set<Record<string, any>>();
      let match: Record<string, any> | undefined;
      if (spec.mode === 'map') {
        match = [...candidates].find(row => {
          const key = row.field_key ?? row.header_name ?? row.map_key;
          if (String(key) !== context.mapKey) return false;
          if (spec.name === 'roles_permissions' || spec.name === 'staff_users_permission_overrides') return row.value === context.value;
          return true;
        });
      } else if (spec.name === 'webhook_inbox') {
        match = ids.get(groupKey)?.get(String(context.value))?.values().next().value;
      } else if (spec.mode === 'single') {
        match = candidates.values().next().value;
      } else if (context.value && typeof context.value === 'object' && context.value.id !== undefined) {
        match = ids.get(groupKey)?.get(String(context.value.id))?.values().next().value;
      } else {
        match = candidates.values().next().value; // ordered by position within parent
      }
      if (!match) throw new Error('CRM source key could not be matched: ' + spec.name);
      const key = spec.name + '|' + context.sourceKey;
      if (rowKeys.has(key)) throw new Error('Duplicate CRM source key: ' + spec.name);
      rowKeys.set(key, match[primaryKey]);
      remaining.delete(match);
      candidates.delete(match);
      if (match.id !== undefined) ids.get(groupKey)?.get(String(match.id))?.delete(match);
    }
    if (remaining.size) throw new Error('Unmatched CRM rows: ' + spec.name);
  }

  const expectedTableNames = new Set(rules.map((rule) => rule.table));
  const missing = [...expectedTableNames].filter((name) => !tables.has(name));
  if (missing.length) throw new Error('جدول‌های CRM در مقصد ناقص هستند: ' + missing.join(', '));

  return {
    snapshot,
    revision,
    rules,
    tables,
    specs,
    orderedSpecs,
    rowKeys,
  };
}

export async function planRelationalSnapshot(
  snapshot: Record<string, any>,
  rules: MappingRule[],
  tables: Map<string, RelationalTableMeta>,
) {
  return buildRelationalRows(snapshot, rules, tables, process.env);
}

export function sourcePathForDebug(tokens: PathToken[]): string {
  return tokens.map((token) => token.key + (token.each ? '[]' : '')).join('.');
}
