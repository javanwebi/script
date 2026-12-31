import crypto from 'node:crypto';

export type MappingRule = {
  source: string;
  table: string;
  column?: string;
  annotation?: string;
  tokens: PathToken[];
};

export type PathToken = { key: string; each: boolean };
export type ColumnMeta = {
  nullable: boolean;
  hasDefault: boolean;
  identity: boolean;
  dataType?: string;
  udtName?: string;
};
export type ForeignKeyMeta = {
  column: string;
  referencedTable: string;
  referencedColumn: string;
};
/**
 * These tables are deliberately not reconstructed from the legacy CrmDatabase
 * snapshot. They are owned by direct PostgreSQL integration services:
 * website identity/catalog links and the transactional integration outbox.
 * Importers must preserve and verify them, never synthesize them from JSON.
 */
export const CRM_RUNTIME_MANAGED_TABLES = new Set([
  'website_customer_links',
  'website_catalog_links',
  'integration_outbox',
  'event_outbox',
]);

// Tables added by migrations 0002-0021 that are owned by dedicated PostgreSQL services
// (shipping/checkout, Sepidar/Sepidyar sync and reference data, inventory, fulfillment,
// proforma delivery, stock counts, warehouse checks). They are intentionally NOT part of
// the JSON snapshot import, so they are explicitly classified here: a schema table that
// is in none of the three sets (mapped, runtime-managed, database-native) fails the
// round-trip test instead of being silently ignored.
export const CRM_DATABASE_NATIVE_TABLES = new Set([
  // Read-only view created by migration 0021 (not a base table).
  'sepidyar_v1_sales_documents_active',
  'fulfillment_task_items',
  'inventory_discrepancies',
  'inventory_locations',
  'inventory_receipt_items',
  'inventory_receipts',
  'inventory_reservation_items',
  'inventory_reservations',
  'inventory_stock_ledger',
  'order_fulfillment_tasks',
  'product_approval_history',
  'product_creation_requests',
  'quote_checkout_lines',
  'quote_checkout_requests',
  'quote_checkout_settlements',
  'sepidar_customer_links',
  'sepidar_sync_config',
  'sepidar_sync_snapshots',
  'sepidyar_v1_products',
  'sepidyar_v1_proforma_delivery',
  'sepidyar_v1_proforma_delivery_events',
  'sepidyar_v1_reference_records',
  'sepidyar_v1_sales_document_item_stocks',
  'sepidyar_v1_sales_document_items',
  'sepidyar_v1_sales_documents',
  'sepidyar_v1_stock_balances',
  'sepidyar_v1_sync_config',
  'sepidyar_v1_sync_resource_state',
  'sepidyar_v1_sync_snapshots',
  'sepidyar_v1_warehouses',
  'shipping_carriers',
  'shipping_services',
  'stock_count_items',
  'stock_count_sessions',
  'warehouse_exit_checks',
  'website_customer_price_grades',
  'website_price_grades',
  'website_sale_policy',
]);

export type RelationalTableMeta = {
  name: string;
  columns: Map<string, ColumnMeta>;
  primaryKey: string[];
  foreignKeys: ForeignKeyMeta[];
};
export type SourceContext = {
  value: any;
  sourceKey: string;
  index: number;
  mapKey?: string;
  ancestors: Map<string, SourceContext>;
  indices: number[];
};
export type RelationalTableSpec = {
  name: string;
  prefix: PathToken[];
  mode: 'single' | 'records' | 'map';
  parent?: ForeignKeyMeta;
  rules: MappingRule[];
};
export type PlannedRow = {
  table: string;
  row: Record<string, unknown>;
  sourceKey: string;
  parentTable?: string;
  parentSourceKey?: string;
};

const SECRET_ENV_BY_SOURCE: Record<string, string> = {
  'sanatpishConfig.clientSecret': 'SANATPISH_CLIENT_SECRET',
  'smsGatewayConfig.apiKey': 'SMS_GATEWAY_API_KEY',
  'smsGatewayConfig.password': 'SMS_GATEWAY_PASSWORD',
  'smsGatewayConfig.webhookSecret': 'SMS_GATEWAY_WEBHOOK_SECRET',
  'accountingConfig.apiKeyOrToken': 'ACCOUNTING_API_KEY',
  'accountingConfig.incomingWebhookSecret': 'ACCOUNTING_WEBHOOK_SECRET',
  'websiteIntegration.webhookSecret': 'SANATPISH_WEBHOOK_SECRET',
};

function pathKey(tokens: PathToken[]): string {
  return tokens.map((token) => token.key + (token.each ? '[]' : '')).join('.');
}

export function parseSourcePath(source: string): PathToken[] {
  return source.split('.').map((part) => {
    const each = part.endsWith('[]');
    const key = each ? part.slice(0, -2) : part;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
      throw new Error('مسیر فیلد در سند نگاشت نامعتبر است: ' + source);
    }
    return { key, each };
  });
}

export function parseRelationalMapping(markdown: string): MappingRule[] {
  const rules: MappingRule[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.startsWith('- ') || !line.includes(' -> ')) continue;
    const parts = line.slice(2).split(' -> ');
    const source = parts.shift()?.trim() || '';
    const target = parts.join(' -> ').trim();
    if (!source || target.startsWith('NOT MIGRATED')) continue;
    const match = target.match(/^([a-z][a-z0-9_]*)(?:\.([a-z][a-z0-9_]*))?(?:\s+\((.*)\))?$/);
    if (!match) continue;
    rules.push({
      source,
      table: match[1],
      column: match[2],
      annotation: match[3],
      tokens: parseSourcePath(source),
    });
  }
  return rules;
}

function prefixForRule(rule: MappingRule, table: RelationalTableMeta): PathToken[] {
  if (rule.column) {
    const lastArrayIndex = rule.tokens.reduce((last, token, index) => token.each ? index : last, -1);
    if (lastArrayIndex >= 0) return rule.tokens.slice(0, lastArrayIndex + 1);
    return rule.tokens.slice(0, 1);
  }
  if (table.columns.has('map_key') || table.columns.has('field_key') || table.columns.has('header_name')) {
    return rule.tokens;
  }
  const tokens = rule.tokens.map((token) => ({ ...token }));
  if (tokens.length) tokens[tokens.length - 1].each = true;
  return tokens;
}

function samePath(a: PathToken[], b: PathToken[]): boolean {
  return pathKey(a) === pathKey(b);
}

export function buildRelationalTableSpecs(
  rules: MappingRule[],
  tables: Map<string, RelationalTableMeta>,
  snapshot: Record<string, any>,
): Map<string, RelationalTableSpec> {
  const byTable = new Map<string, MappingRule[]>();
  for (const rule of rules) {
    if (!tables.has(rule.table)) throw new Error('جدول crm.' + rule.table + ' در مقصد وجود ندارد.');
    const list = byTable.get(rule.table) || [];
    list.push(rule);
    byTable.set(rule.table, list);
  }

  const specs = new Map<string, RelationalTableSpec>();
  for (const [name, tableRules] of byTable) {
    const table = tables.get(name)!;
    const parent = table.foreignKeys.find((fk) => fk.column === 'parent_id');
    let prefix: PathToken[];
    if (!parent) {
      const first = tableRules[0].tokens[0];
      if (!first) throw new Error('ریشه نگاشت برای crm.' + name + ' مشخص نیست.');
      const rootIsArray = name === 'webhook_inbox' || Array.isArray(snapshot[first.key]);
      prefix = [{ key: first.key, each: rootIsArray || first.each }];
    } else {
      const candidates = tableRules.map((rule) => prefixForRule(rule, table));
      prefix = candidates[0];
      const mismatched = candidates.find((candidate) => !samePath(candidate, prefix));
      if (mismatched) {
        throw new Error('مسیرهای منبع برای crm.' + name + ' یکسان نیستند: ' + pathKey(prefix) + ' / ' + pathKey(mismatched));
      }
    }
    const mode: RelationalTableSpec['mode'] = !parent
      ? (prefix.some((token) => token.each) ? 'records' : 'single')
      : (table.columns.has('map_key') || table.columns.has('field_key') || table.columns.has('header_name') ? 'map' : 'records');
    specs.set(name, { name, prefix, mode, parent, rules: tableRules });
  }

  // A mapped child table may point at a parent table whose source prefix is
  // not directly represented by a rule (for example a flattened singleton).
  // Derive only missing parent prefixes from the child's actual source path.
  let changed = true;
  while (changed) {
    changed = false;
    for (const spec of specs.values()) {
      if (!spec.parent || specs.has(spec.parent.referencedTable)) continue;
      const parentTable = tables.get(spec.parent.referencedTable);
      if (!parentTable) throw new Error('جدول والد crm.' + spec.parent.referencedTable + ' وجود ندارد.');
      const parentPrefix = spec.prefix.slice(0, -1);
      if (!parentPrefix.length) throw new Error('مسیر والد برای crm.' + spec.name + ' قابل تشخیص نیست.');
      specs.set(parentTable.name, {
        name: parentTable.name,
        prefix: parentPrefix,
        mode: parentPrefix.some((token) => token.each) ? 'records' : 'single',
        rules: [],
      });
      changed = true;
    }
  }

  for (const spec of specs.values()) {
    if (spec.parent && !specs.has(spec.parent.referencedTable)) {
      throw new Error('مسیر منبع جدول والد crm.' + spec.parent.referencedTable + ' مشخص نیست.');
    }
  }
  return specs;
}

function contextKey(
  prefix: PathToken[],
  value: any,
  indices: number[],
  parentKey?: string,
  mapKey?: string,
  stableParentProperty = false,
): string {
  const path = pathKey(prefix);
  if (mapKey !== undefined) return path + '|' + (parentKey || '') + '|' + mapKey;
  if (value && typeof value === 'object' && !Array.isArray(value) && value.id !== undefined && value.id !== null && value.id !== '') {
    return path + '|' + (parentKey || '') + '|' + String(value.id);
  }
  // A non-array object property belongs to its stable parent record. Do not
  // include the parent's transient array offset in this child's identity.
  if (stableParentProperty && parentKey) return path + '|' + parentKey;
  if (!prefix.some((token) => token.each) && !parentKey) return path + '|singleton';
  return path + '|' + (parentKey || '') + '|' + indices.join('.');
}

function walkPath(snapshot: Record<string, any>, tokens: PathToken[]): SourceContext[] {
  let contexts: SourceContext[] = [{
    value: snapshot,
    sourceKey: 'root',
    index: 0,
    ancestors: new Map(),
    indices: [],
  }];
  const consumed: PathToken[] = [];
  for (const token of tokens) {
    consumed.push(token);
    const key = pathKey(consumed);
    const next: SourceContext[] = [];
    for (const current of contexts) {
      const value = current.value && typeof current.value === 'object' ? current.value[token.key] : undefined;
      if (token.each) {
        if (value === undefined || value === null) continue;
        if (!Array.isArray(value)) {
          throw new Error('فیلد آرایه‌ای در منبع، آرایه نیست: ' + key);
        }
        value.forEach((item, index) => {
          const ancestors = new Map(current.ancestors);
          const indices = [...current.indices, index];
          const child: SourceContext = {
            value: item,
            sourceKey: contextKey(consumed, item, indices, current.sourceKey),
            index,
            ancestors,
            indices,
          };
          ancestors.set(key, child);
          next.push(child);
        });
      } else {
        const ancestors = new Map(current.ancestors);
        const child: SourceContext = {
          value,
          sourceKey: contextKey(consumed, value, current.indices, current.sourceKey, undefined, true),
          index: current.index,
          ancestors,
          indices: current.indices,
        };
        ancestors.set(key, child);
        next.push(child);
      }
    }
    contexts = next;
  }
  return contexts;
}

function getNestedValue(root: any, tokens: PathToken[]): any {
  let value = root;
  for (const token of tokens) {
    if (token.each) throw new Error('فیلد آرایه‌ای تو در تو باید جدول مستقل داشته باشد.');
    if (value === undefined || value === null) return undefined;
    value = value[token.key];
  }
  return value;
}

function applyMappedValue(rule: MappingRule, value: any, env: NodeJS.ProcessEnv): any {
  if (value === undefined || value === null) return value;
  if (rule.annotation?.includes('hash, never raw token')) {
    return crypto.createHash('sha256').update(String(value)).digest('hex');
  }
  if (rule.annotation?.includes('external secret reference; no plaintext')) {
    if (value === '') return undefined;
    const envName = SECRET_ENV_BY_SOURCE[rule.source];
    if (!envName) throw new Error('مرجع متغیر محیطی برای راز ' + rule.source + ' تعریف نشده است.');
    if (!env[envName] || String(value) !== env[envName]) {
      throw new Error('راز ' + rule.source + ' باید پیش از مهاجرت در متغیر محیطی سمت سرور ' + envName + ' تنظیم شود.');
    }
    return 'env:' + envName;
  }
  return value;
}

function typedCustomField(row: Record<string, unknown>, key: string, value: any): void {
  row.field_key = key;
  if (value === null || value === undefined || value === '') return;
  if (typeof value === 'boolean') row.boolean_value = value;
  else if (typeof value === 'number' && Number.isFinite(value)) row.number_value = value;
  else if (typeof value === 'string') row.text_value = value;
  else if (value && typeof value === 'object' && 'value' in value) {
    const raw = value.value;
    const type = String(value.type || '').toLowerCase();
    if (type === 'number' && Number.isFinite(Number(raw))) row.number_value = Number(raw);
    else if (type === 'boolean') row.boolean_value = raw === true || raw === 'true';
    else if (type === 'date') row.date_value = String(raw);
    else if (raw === null || raw === undefined) return;
    else row.text_value = String(raw);
  } else {
    throw new Error('مقدار فیلد سفارشی ' + key + ' از نوع پشتیبانی‌نشده است.');
  }
}

function customHeaderRow(row: Record<string, unknown>, key: string, value: any, env: NodeJS.ProcessEnv): void {
  row.header_name = key;
  const sensitive = /(authorization|token|secret|api[-_]?key|password|credential)/i.test(key);
  if (sensitive && typeof value === 'string' && value.startsWith('env:')) {
    row.secret_ref = value;
    return;
  }
  // Placeholders such as "Bearer {apiKey}" are templates, not credentials.
  // Keep the template in the database; the actual secret remains in env.
  if (sensitive && typeof value === 'string' && /\{[A-Za-z0-9_]+\}/.test(value)) {
    row.value_template = value;
    return;
  }
  if (sensitive && value !== undefined && value !== null && value !== '') {
    const envName = 'SMS_CUSTOM_HEADER_' + key.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase();
    if (!env[envName]) {
      throw new Error('مقدار محرمانه هدر ' + key + ' باید در متغیر محیطی ' + envName + ' تنظیم شود.');
    }
    row.secret_ref = 'env:' + envName;
  } else if (value !== undefined && value !== null) {
    row.value_template = String(value);
  }
}

function parseMapValue(value: any, table: string): Record<string, any> {
  if (value === undefined || value === null || value === '') return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      throw new Error('not an object');
    } catch {
      throw new Error('ساختار نگاشت ' + table + ' باید یک شیء معتبر باشد.');
    }
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('ساختار نگاشت ' + table + ' باید یک شیء باشد.');
  }
  return value;
}

export function resolveTableContexts(snapshot: Record<string, any>, spec: RelationalTableSpec): SourceContext[] {
  const walked = walkPath(snapshot, spec.prefix);
  // Webhook event IDs are scalar values whose identity is the event ID, not
  // their current array position. A newly prepended event must not inherit the
  // database key of the event that previously occupied that position.
  if (spec.name === 'webhook_inbox') {
    const seen = new Set<string>();
    return walked.map((context) => {
      const eventId = String(context.value ?? '').trim();
      if (!eventId) throw new Error('شناسه رویداد وب‌هوک CRM خالی است.');
      if (seen.has(eventId)) throw new Error('شناسه رویداد وب‌هوک CRM تکراری است.');
      seen.add(eventId);
      return {
        ...context,
        sourceKey: pathKey(spec.prefix) + '|' + eventId,
      };
    });
  }
  if (spec.mode !== 'map') return walked;
  const result: SourceContext[] = [];
  for (const container of walked) {
    const mapValue = parseMapValue(container.value, spec.name);
    if (spec.name === 'roles_permissions' || spec.name === 'staff_users_permission_overrides') {
      let position = 0;
      for (const [mapKey, actions] of Object.entries(mapValue)) {
        if (!Array.isArray(actions)) {
          throw new Error('مجوزهای هر نقش باید آرایه‌ای از actionها باشد.');
        }
        for (const action of actions) {
          const ancestors = new Map(container.ancestors);
          result.push({
            value: action,
            sourceKey: contextKey(spec.prefix, action, [position], container.sourceKey, mapKey + ':' + String(action)),
            index: position,
            mapKey,
            ancestors,
            indices: [...container.indices, position],
          });
          position += 1;
        }
      }
      continue;
    }
    Object.entries(mapValue).forEach(([mapKey, value], index) => {
      const ancestors = new Map(container.ancestors);
      result.push({
        value,
        sourceKey: contextKey(spec.prefix, value, [index], container.sourceKey, mapKey),
        index,
        mapKey,
        ancestors,
        indices: [...container.indices, index],
      });
    });
  }
  return result;
}

export function orderRelationalTables(specs: Map<string, RelationalTableSpec>): RelationalTableSpec[] {
  const ordered: RelationalTableSpec[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (name: string) => {
    if (visited.has(name)) return;
    if (visiting.has(name)) throw new Error('چرخه Foreign Key در schema CRM شناسایی شد: ' + name);
    visiting.add(name);
    const spec = specs.get(name);
    if (!spec) throw new Error('جدول ' + name + ' در برنامه مهاجرت وجود ندارد.');
    if (spec.parent) visit(spec.parent.referencedTable);
    visiting.delete(name);
    visited.add(name);
    ordered.push(spec);
  };
  for (const name of specs.keys()) visit(name);
  return ordered;
}

export function buildRelationalRows(
  snapshot: Record<string, any>,
  rules: MappingRule[],
  tables: Map<string, RelationalTableMeta>,
  env: NodeJS.ProcessEnv = process.env,
): { specs: Map<string, RelationalTableSpec>; orderedTables: string[]; rows: PlannedRow[]; counts: Record<string, number> } {
  const specs = buildRelationalTableSpecs(rules, tables, snapshot);
  const ordered = orderRelationalTables(specs);
  const rows: PlannedRow[] = [];
  const counts: Record<string, number> = {};
  for (const spec of ordered) {
    const table = tables.get(spec.name)!;
    const contexts = resolveTableContexts(snapshot, spec);
    counts[spec.name] = contexts.length;
    for (const context of contexts) {
      const row: Record<string, unknown> = {};
      for (const rule of spec.rules) {
        if (!rule.column) continue;
        if (spec.name !== 'webhook_inbox' && pathKey(rule.tokens.slice(0, spec.prefix.length)) !== pathKey(spec.prefix)) {
          throw new Error('مسیر فیلد ' + rule.source + ' با مسیر جدول crm.' + spec.name + ' هم‌خوان نیست.');
        }
        const suffix = rule.tokens.slice(spec.prefix.length);
        let value = suffix.length ? getNestedValue(context.value, suffix) : context.value;
        // The legacy baseline predates migration 0008. Reads/imports without
        // new return state may continue, but writing that state requires 0008.
        if (!table.columns.has(rule.column)) {
          if(spec.name==='returns'&&rule.column==='quantity_applied'&&value===undefined)continue;
          throw new Error('ستون crm.' + spec.name + '.' + rule.column + ' وجود ندارد.');
        }
        let alreadyHashed = false;
        if (value === undefined && rule.annotation?.includes('hash, never raw token') && suffix.length) {
          const storedHashPath = suffix.map((token) => ({ ...token }));
          storedHashPath[storedHashPath.length - 1].key += 'Hash';
          value = getNestedValue(context.value, storedHashPath);
          if (value !== undefined && value !== null) {
            if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) throw new Error('Invalid stored token hash: ' + rule.source);
            alreadyHashed = true;
          }
        }
        if (value !== undefined) row[rule.column] = alreadyHashed ? String(value).toLowerCase() : applyMappedValue(rule, value, env);
      }

      if (table.columns.has('id') && row.id === undefined && context.value && typeof context.value === 'object' && !Array.isArray(context.value) && context.value.id !== undefined) {
        row.id = String(context.value.id);
      }
      if (!spec.parent && spec.mode === 'records' && table.columns.has('id') && row.id === undefined && typeof context.value === 'string') {
        row.id = String(context.value ?? '');
      }
      if (!spec.parent && table.columns.has('id') && row.id === undefined && spec.mode === 'single') row.id = 1;

      if (spec.mode === 'map') {
        if (context.mapKey === undefined) throw new Error('کلید map برای crm.' + spec.name + ' وجود ندارد.');
        if (table.columns.has('map_key')) row.map_key = context.mapKey;
        if (table.columns.has('field_key')) typedCustomField(row, context.mapKey, context.value);
        if (table.columns.has('header_name')) customHeaderRow(row, context.mapKey, context.value, env);
        if (table.columns.has('value') && row.value === undefined) row.value = context.value;
      } else if (table.columns.has('value') && row.value === undefined && (context.value === null || typeof context.value !== 'object')) {
        row.value = context.value;
      }

      if (table.columns.has('position')) row.position = context.index;
      if (spec.name === 'webhook_inbox') row.status = 'processed';

      let parentTable: string | undefined;
      let parentSourceKey: string | undefined;
      if (spec.parent) {
        parentTable = spec.parent.referencedTable;
        const parentSpec = specs.get(parentTable);
        if (!parentSpec) throw new Error('جدول والد crm.' + parentTable + ' در نگاشت وجود ندارد.');
        const parentContext = context.ancestors.get(pathKey(parentSpec.prefix));
        if (!parentContext) {
          throw new Error('رکورد والد برای crm.' + spec.name + ' پیدا نشد؛ مسیر والد ' + pathKey(parentSpec.prefix));
        }
        parentSourceKey = parentContext.sourceKey;
      }

      const requiredMissing = [...table.columns.entries()]
        .filter(([column, meta]) => column !== 'parent_id' && !meta.nullable && !meta.hasDefault && !meta.identity && row[column] === undefined)
        .map(([column]) => column);
      if (requiredMissing.length) {
        throw new Error('فیلدهای الزامی در منبع برای crm.' + spec.name + ' موجود نیستند: ' + requiredMissing.join(', '));
      }
      rows.push({ table: spec.name, row, sourceKey: context.sourceKey, parentTable, parentSourceKey });
    }
  }
  return { specs, orderedTables: ordered.map((spec) => spec.name), rows, counts };
}
