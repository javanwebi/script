import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { database, closeDatabase } from '../../server/db/connection.ts';
import { CRM_RUNTIME_MANAGED_TABLES } from './relational-mapper.ts';

type Snapshot = Record<string, any>;
type MappingRule = { source: string; table: string; column?: string; annotation?: string };

const AUTH_OWNED_TABLES = new Set([
  'schema_metadata', 'departments', 'roles', 'roles_permissions', 'staff_users', 'staff_users_role_ids',
  'staff_users_permission_overrides', 'user_sessions', 'settings_lists_crm_users',
]);

export const REQUIRED_ARRAYS = [
  'priceLists', 'priceListItems', 'priceHistory', 'contacts', 'customerAddresses', 'customerRelatedPersons',
  'customerMergeLogs', 'pipelines', 'deals', 'inquiries', 'proformas', 'proformaVersions',
  'finalInvoices', 'customerEvents', 'orders', 'payments', 'cheques', 'creditReservations',
  'supplyRequests', 'shipments', 'returns', 'activities', 'notifications', 'supportTickets',
  'smsMessages', 'smsReceived', 'smsTemplates', 'smsLines', 'smsAutomationRules', 'dailyTasks',
  'cards', 'cardPipelines', 'automationRules', 'automationRuns', 'salesGoals', 'commissionRules',
  'commissionRecords', 'factories', 'forzaRecords', 'departments', 'roles', 'users', 'apiAuditLogs', 'accountingLogs', 'processedWebhookEventIds', 'customerSpecialPrices',
  'userSessions', 'approvalRequests', 'auditLogs', 'failedJobs', 'importLogs', 'exportLogs',
  'customFieldDefinitions', 'attachments', 'pinnedRecords', 'dossierNotes',
];

function uniqueDuplicates(values: unknown[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (value === undefined || value === null || value === '') continue;
    const key = String(value);
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return [...duplicates].sort();
}

export function parseMappingDocument(markdown: string): MappingRule[] {
  const rules: MappingRule[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.startsWith('- ') || !line.includes(' -> ')) continue;
    const parts = line.slice(2).split(' -> ');
    const source = parts[0].trim();
    const target = parts.slice(1).join(' -> ').trim();
    if (target.startsWith('NOT MIGRATED')) continue;
    const match = target.match(/^([a-z][a-z0-9_]*)(?:\.([a-z][a-z0-9_]*))?(?:\s+\((.*)\))?$/);
    if (!match) continue;
    rules.push({ source, table: match[1], column: match[2], annotation: match[3] });
  }
  return rules;
}

export function validateCrmSnapshot(snapshot: Snapshot, rules: MappingRule[]) {
  const errors: string[] = [];
  const warnings: string[] = [];
  const counts: Record<string, number> = {};
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return { errors: ['ریشه فایل CRM باید یک شیء JSON باشد.'], warnings, counts, sourceRoots: [] as string[], mappedTables: [] as string[] };
  }

  for (const name of REQUIRED_ARRAYS) {
    if (!Array.isArray(snapshot[name])) errors.push('فیلد ' + name + ' باید آرایه باشد.');
    else counts[name] = snapshot[name].length;
  }
  if (!snapshot.meta || typeof snapshot.meta !== 'object') {
    errors.push('فیلد meta در فایل مبنا وجود ندارد.');
  } else if (snapshot.meta.schemaVersion !== '3.0.0') {
    errors.push('نسخه فایل CRM باید 3.0.0 باشد؛ ابتدا مهاجرت داخلی نسخه JSON را انجام دهید.');
  }
  if (snapshot.meta?.storageEngine === 'preview_read_only' ||
      (snapshot.contacts || []).some((row: any) => String(row?.id || '').startsWith('preview-customer-')) ||
      (snapshot.priceListItems || []).some((row: any) => String(row?.id || '').startsWith('preview-sku-'))) {
    errors.push('فایل منبع شامل داده‌های پیش‌نمایش CRM است؛ واردکردن مشتریان و کالاهای نمونه به دیتابیس عملیاتی ممنوع است.');
  }
  for (const name of ['sellerProfile', 'sanatpishConfig', 'syncState', 'settingsLists', 'smsGatewayConfig', 'systemSettings', 'accountingConfig', 'websiteIntegration']) {
    if (!snapshot[name] || typeof snapshot[name] !== 'object' || Array.isArray(snapshot[name])) {
      errors.push('فیلد ' + name + ' باید یک شیء معتبر باشد.');
    }
  }

  const sourceRoots = [...new Set(rules.map((rule) => rule.source.split(/[.\[\]]/)[0]).filter(Boolean))];
  for (const key of Object.keys(snapshot)) {
    if (!sourceRoots.includes(key)) warnings.push('فیلد ریشه ' + key + ' در سند نگاشت دیده نشد.');
  }

  const idCollections = REQUIRED_ARRAYS;
  for (const name of idCollections) {
    if (!Array.isArray(snapshot[name])) continue;
    const duplicates = uniqueDuplicates(snapshot[name].map((row: any) => row?.id));
    if (duplicates.length) errors.push(name + ': شناسه تکراری (' + duplicates.length + ' مورد).');
  }

  if (Array.isArray(snapshot.priceLists)) {
    const duplicateCodes = uniqueDuplicates(snapshot.priceLists.map((row: any) => row?.code));
    if (duplicateCodes.length) errors.push('priceLists: کد لیست قیمت تکراری (' + duplicateCodes.length + ' مورد).');
  }
  for (const [collection, field] of [
    ['orders', 'orderNumber'], ['proformas', 'proformaSerial'], ['finalInvoices', 'invoiceSerial'],
  ] as Array<[string, string]>) {
    if (!Array.isArray(snapshot[collection])) continue;
    const duplicates = uniqueDuplicates(snapshot[collection].map((row: any) => row?.[field]));
    if (duplicates.length) errors.push(collection + ': مقدار یکتای ' + field + ' تکراری است.');
  }
  if (Array.isArray(snapshot.contacts)) {
    const contactIds = new Set(snapshot.contacts.map((row: any) => String(row?.id || '')));
    const priceListIds = new Set((snapshot.priceLists || []).map((row: any) => String(row?.id || '')));
    for (const contact of snapshot.contacts) {
      if (!contact?.id || !String(contact.name || '').trim()) errors.push('contacts: پرونده‌ای بدون شناسه یا نام وجود دارد.');
      if (contact?.priceListId && !priceListIds.has(String(contact.priceListId))) {
        warnings.push('contacts: حداقل یک مشتری به لیست قیمت ناموجود اشاره می‌کند.');
      }
    }
    const references: Array<[string, string]> = [
      ['deals', 'contactId'], ['inquiries', 'contactId'], ['proformas', 'contactId'],
      ['finalInvoices', 'contactId'], ['orders', 'contactId'], ['payments', 'contactId'],
      ['cheques', 'contactId'], ['creditReservations', 'contactId'], ['shipments', 'contactId'],
      ['returns', 'contactId'], ['customerEvents', 'contactId'], ['customerAddresses', 'contactId'],
      ['customerRelatedPersons', 'contactId'], ['customerSpecialPrices', 'contactId'], ['factories', 'contactId'],
    ];
    for (const [collection, field] of references) {
      for (const row of snapshot[collection] || []) {
        const id = row?.[field];
        if (id && !contactIds.has(String(id))) {
          errors.push(collection + ': ارجاع به پرونده مشتری ناموجود وجود دارد.');
          break;
        }
      }
    }
  }

  if (Array.isArray(snapshot.deals)) {
    const pipelineIds = new Set((snapshot.pipelines || []).map((row: any) => String(row?.id || '')));
    for (const deal of snapshot.deals) {
      if (deal?.pipelineId && !pipelineIds.has(String(deal.pipelineId))) {
        errors.push('deals: حداقل یک فرصت فروش به قیف ناموجود اشاره می‌کند.');
        break;
      }
    }
  }

  const secretFields = [
    ['sanatpishConfig', 'clientSecret'], ['smsGatewayConfig', 'apiKey'],
    ['smsGatewayConfig', 'password'], ['smsGatewayConfig', 'webhookSecret'],
    ['accountingConfig', 'apiKeyOrToken'], ['accountingConfig', 'incomingWebhookSecret'],
    ['websiteIntegration', 'webhookSecret'],
  ];
  for (const pair of secretFields) {
    const parent = pair[0], field = pair[1];
    if (snapshot[parent]?.[field]) warnings.push('راز اتصال ' + parent + '.' + field + ' باید به secret manager منتقل شود؛ مقدار خام وارد دیتابیس CRM نمی‌شود.');
  }
  if ((snapshot.proformas || []).some((row: any) => row?.shareToken)) {
    warnings.push('توکن‌های اشتراک پیش‌فاکتور باید فقط به‌صورت hash یک‌طرفه وارد شوند.');
  }
  if ((snapshot.users || []).some((row: any) => row?.passwordHash || row?.passwordResetTokenHash)) {
    warnings.push('هش رمز و توکن بازیابی قدیمی کاربران عمداً مهاجرت داده نمی‌شوند؛ هویت کارکنان با Supabase Auth تطبیق داده می‌شود.');
  }

  const mappedTables = [...new Set(rules.map((rule) => rule.table))].sort();
  return { errors, warnings: [...new Set(warnings)], counts, sourceRoots, mappedTables };
}

async function inspectDatabase(rules: MappingRule[]) {
  const db = database();
  const schemaExists = (await db.query("select exists(select 1 from information_schema.schemata where schema_name='crm') as ok")).rows[0]?.ok;
  if (!schemaExists) throw new Error('schema crm در دیتابیس مقصد وجود ندارد؛ ابتدا migration بازبینی‌شده باید جداگانه تأیید و نصب شود.');
  const columns = await db.query(
    "select table_name,column_name from information_schema.columns where table_schema='crm' order by table_name,ordinal_position"
  );
  const byTable = new Map<string, Set<string>>();
  for (const row of columns.rows) {
    if (!byTable.has(row.table_name)) byTable.set(row.table_name, new Set());
    byTable.get(row.table_name)!.add(row.column_name);
  }
  const missing: string[] = [];
  for (const rule of rules) {
    const tableColumns = byTable.get(rule.table);
    if (!tableColumns) {
      missing.push('جدول crm.' + rule.table + ' وجود ندارد.');
      continue;
    }
    if (rule.column && !tableColumns.has(rule.column)) missing.push('ستون crm.' + rule.table + '.' + rule.column + ' وجود ندارد.');
  }
  const mappedTables = [...new Set(rules.map((rule) => rule.table))];
  const runtimeManagedTables = [...CRM_RUNTIME_MANAGED_TABLES];
  const tableNames = [...new Set([...mappedTables, ...runtimeManagedTables])];
  const occupied: Array<{ table: string; rows: number }> = [];
  const runtimeManagedRows: Record<string, number> = {};
  for (const table of tableNames) {
    if (AUTH_OWNED_TABLES.has(table) || !byTable.has(table)) continue;
    const count = await db.query('select count(*)::int as n from crm."' + table.replaceAll('"', '""') + '"');
    const rows = Number(count.rows[0]?.n || 0);
    if (CRM_RUNTIME_MANAGED_TABLES.has(table)) runtimeManagedRows[table] = rows;
    else if (rows > 0) occupied.push({ table, rows });
  }
  const unclassifiedTables = [...byTable.keys()].filter((table) => !tableNames.includes(table));
  return {
    tableCount: byTable.size,
    mappedTableCount: mappedTables.length,
    runtimeManagedTables,
    runtimeManagedRows,
    missing,
    occupied,
    unclassifiedTables,
  };
}

async function main() {
  const cwd = path.resolve(process.cwd());
  const repoRoot = path.basename(cwd) === 'crm' ? path.resolve(cwd, '..') : cwd;
  dotenv.config({ path: path.join(repoRoot, '.env') });
  dotenv.config({ path: path.join(repoRoot, 'crm', '.env') });
  if (!process.env.DATABASE_CA_CERT) {
    const caPath = path.join(repoRoot, 'certs', 'supabase-root-2021-ca.crt');
    if (fs.existsSync(caPath)) process.env.DATABASE_CA_CERT = fs.readFileSync(caPath, 'utf8');
  }
  const sourcePath = path.resolve(process.env.CRM_JSON_SOURCE || path.join(repoRoot, 'crm', 'data', 'crm-db.json'));
  const mappingPath = path.join(repoRoot, 'crm', 'docs', 'POSTGRESQL_FIELD_MAPPING.md');
  if (!fs.existsSync(sourcePath)) throw new Error('فایل JSON مبنا پیدا نشد: ' + sourcePath + '. مسیر واقعی را با CRM_JSON_SOURCE مشخص کنید.');
  if (!fs.existsSync(mappingPath)) throw new Error('سند POSTGRESQL_FIELD_MAPPING.md پیدا نشد.');
  const sourceBytes = fs.readFileSync(sourcePath);
  const snapshot = JSON.parse(sourceBytes.toString('utf8')) as Snapshot;
  const mapping = fs.readFileSync(mappingPath, 'utf8');
  const rules = parseMappingDocument(mapping);
  const validation = validateCrmSnapshot(snapshot, rules);
  const sourceSha256 = crypto.createHash('sha256').update(sourceBytes).digest('hex');
  let databaseReport: any = { checked: false, note: 'DATABASE_URL تنظیم نشده؛ فقط فایل مبنا و نگاشت بررسی شدند.' };
  if (process.env.DATABASE_URL) {
    const inspected = await inspectDatabase(rules);
    databaseReport = { checked: true, ...inspected };
  }
  const report = {
    mode: 'read-only-preflight',
    sourceFile: path.basename(sourcePath),
    sourceBytes: sourceBytes.length,
    sourceSha256,
    mappingRules: rules.length,
    ...validation,
    database: databaseReport,
    writesPerformed: 0,
  };
  console.log(JSON.stringify(report, null, 2));
  if (validation.errors.length) process.exitCode = 1;
  if (databaseReport.checked && (databaseReport.missing.length || databaseReport.occupied.length || databaseReport.unclassifiedTables.length)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }).finally(async () => {
    await closeDatabase().catch(() => undefined);
  });
}
