import { crmRuntimeDatabaseMode } from './postgresConfig.ts';
import { fetchSepidarV101Customer, fetchSepidarV101CustomerBatch } from './sepidarV101Customer.ts';
import { createHash, randomUUID } from 'node:crypto';
import { readSepidarProbeSettings, runSepidarGetProbe } from './sepidarGetProbe.ts';

type Customer = { externalId: string; accountingCode: string; name: string; type: 'person' | 'company' };
type Actor = { id: string; fullName: string };
type Sql = { query(sql: string, values?: any[]): Promise<{ rows: any[]; rowCount?: number | null }> };
export class CustomerImportError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
export function sepidarCustomerFeaturePolicy(env: NodeJS.ProcessEnv) {
  const hasDatabase = env.CRM_RUNTIME_BACKEND === 'postgres' && env.DATA_BACKEND === 'postgres' &&
    crmRuntimeDatabaseMode(env) !== null && env.CRM_PREVIEW_MODE !== '1' && Boolean(env.DATABASE_ENV);
  const allowApply = hasDatabase && env.DATABASE_SCHEMA === 'crm' && env.CRM_SEPIDAR_CUSTOMER_IMPORT === '1' &&
    env.NODE_ENV !== 'production' && ['test', 'staging'].includes(env.DATABASE_ENV!);
  const allowPreview = hasDatabase && (env.CRM_SEPIDAR_CUSTOMER_PREVIEW === '1' || allowApply);
  return { allowPreview, allowApply };
}
export function assertSepidarCustomerAction(policy: ReturnType<typeof sepidarCustomerFeaturePolicy>, mode: unknown) {
  if (!policy.allowPreview || (mode === 'apply' && !policy.allowApply))
    throw new CustomerImportError(403, 'SEPIDAR_CUSTOMER_READ_ONLY');
}
const safeField = /^(?!constructor$|prototype$|__proto__$)[A-Za-z][A-Za-z0-9_]{0,62}$/;
const strictText = (value: unknown, max: number) => typeof value === 'string' && value.trim().length && value.trim().length <= max &&
  !/[\x00-\x1f\x7f]/.test(value.trim()) ? value.trim() : null;
const identifier = (v: unknown) => Number.isSafeInteger(v) ? String(v) : strictText(v, 100);

export async function collectSepidarCustomers(body: any, env: NodeJS.ProcessEnv, request: typeof fetch = fetch) {
  if (env.CRM_SEPIDAR_CUSTOMER_PROTOCOL === 'v101') {
    const tenant=env.CRM_SEPIDAR_TENANT;
    if(!tenant||!/^[A-Za-z0-9_-]{1,40}$/.test(tenant)) throw new CustomerImportError(503,'SEPIDAR_CUSTOMER_IMPORT_NOT_CONFIGURED');

    const rows=body?.batch===true
      ? await fetchSepidarV101CustomerBatch(env,body,request)
      : [await fetchSepidarV101Customer(env,body,request)];
    return rows.map(row=>{
      const accountingCode=identifier(row.code),name=strictText(row.title,200);
      if(!accountingCode||!name)throw new CustomerImportError(422,'SEPIDAR_CUSTOMER_MAPPING_INVALID');
      return {externalId:'sepidar:'+tenant+':'+row.id,accountingCode,name,type:row.type};
    }).sort((a,b)=>a.externalId<b.externalId?-1:a.externalId>b.externalId?1:0);
  }
  const cfg = readSepidarProbeSettings(env);
  const fields = [env.CRM_SEPIDAR_CUSTOMER_CODE_FIELD, env.CRM_SEPIDAR_CUSTOMER_NAME_FIELD, env.CRM_SEPIDAR_CUSTOMER_TYPE_FIELD];
  const tenant = env.CRM_SEPIDAR_TENANT;
  const personValue = env.CRM_SEPIDAR_CUSTOMER_PERSON_VALUE;
  const companyValue = env.CRM_SEPIDAR_CUSTOMER_COMPANY_VALUE;
  const sample = cfg?.samples?.customers;
  if (!sample || !tenant || !/^[A-Za-z0-9_-]{1,40}$/.test(tenant) || !personValue || !companyValue ||
      personValue === companyValue || fields.some(f => !f || !safeField.test(f)) || new Set(fields).size !== fields.length)
    throw new CustomerImportError(503, 'SEPIDAR_CUSTOMER_IMPORT_NOT_CONFIGURED');
  let rows: readonly Record<string, unknown>[] | undefined;
  const result = await runSepidarGetProbe(cfg, { apiKey: body?.apiKey, loginToken: body?.loginToken, dataset: 'customers' },
    request, value => { rows = value; });
  if (result.outcome === 'invalid_credentials') throw new CustomerImportError(400, 'SEPIDAR_CREDENTIALS_REQUIRED');
  if (result.outcome !== 'sample_read' || !rows) throw new CustomerImportError(502, 'SEPIDAR_CUSTOMER_READ_FAILED');
  const seen = new Set<string>(), seenIds = new Set<string>();
  const output: Customer[] = [];
  for (const row of rows) {
    const externalId = identifier(row[sample.identityField]);
    const accountingCode = identifier(Object.hasOwn(row, fields[0]!) && row[fields[0]!]);
    const name = strictText(Object.hasOwn(row, fields[1]!) && row[fields[1]!], 200);
    const rawType = Object.hasOwn(row, fields[2]!) ? row[fields[2]!] : null;
    const type = (typeof rawType === 'string' || typeof rawType === 'number' || typeof rawType === 'boolean')
      ? String(rawType) === personValue ? 'person' : String(rawType) === companyValue ? 'company' : null : null;
    if (!externalId || !accountingCode || !name || !type || seen.has(accountingCode) || seenIds.has(externalId)) throw new CustomerImportError(422, 'SEPIDAR_CUSTOMER_MAPPING_INVALID');
    seen.add(accountingCode); seenIds.add(externalId);
    output.push({ externalId: 'sepidar:' + tenant + ':' + externalId, accountingCode, name, type });
  }
  return output.sort((a,b) => a.externalId < b.externalId ? -1 : a.externalId > b.externalId ? 1 : 0);
}

/** The preview does not apply changes. Apply runs inside the existing CRM write transaction and lock. */
export async function planSepidarCustomers(client: Sql, customers: Customer[]) {
  // Normalize at collection, then reject duplicates again at the plan boundary (including trimmed codes).
  if(new Set(customers.map(row=>row.accountingCode)).size!==customers.length ||
      new Set(customers.map(row=>row.externalId)).size!==customers.length)
    throw new CustomerImportError(422,'SEPIDAR_CUSTOMER_MAPPING_INVALID');
  const matches = customers.length ? (await client.query(
    'SELECT id,source_system,external_id,accounting_code,name,type FROM crm.contacts WHERE accounting_code = ANY($1::text[]) OR (source_system=$2 AND external_id = ANY($3::text[]))',
    [customers.map(x => x.accountingCode), 'crm', customers.map(x => x.externalId)],
  )).rows : [];
  const plan = customers.map(row => {
    const keyed = matches.filter(x => x.accounting_code === row.accountingCode ||
      (x.source_system === 'crm' && x.external_id === row.externalId));
    const match = keyed[0];
    const exact = keyed.length===1 && match.source_system==='crm' &&
      match.external_id===row.externalId && match.accounting_code===row.accountingCode;
    const action = !keyed.length ? 'create' as const : exact ? 'existing' as const : 'conflict' as const;
    const reviewReason = keyed.length>1 ? 'multiple_records' as const
      : action==='conflict' && match.source_system==='crm' && match.external_id===row.externalId ? 'accounting_code_changed' as const
      : action==='conflict' ? 'accounting_code_in_use' as const : null;
    const profileDrift = exact && (match.name!==row.name || match.type!==row.type);
    return { ...row, action, reviewReason, profileDrift, matches: keyed.map(x => String(x.id)).sort() };
  });
  const digest = createHash('sha256').update(JSON.stringify(plan)).digest('hex');
  return { digest, plan };
}

export async function applySepidarCustomerPlan(client: Sql, customers: Customer[], expectedDigest: string, actor: Actor) {
  if(customers.length>100)throw new CustomerImportError(413,'SEPIDAR_CUSTOMER_APPLY_LIMIT');
  const { digest, plan } = await planSepidarCustomers(client, customers);
  if (digest !== expectedDigest) throw new CustomerImportError(409, 'SEPIDAR_CUSTOMER_PREVIEW_CHANGED');
  if (plan.some(row => row.action === 'conflict')) throw new CustomerImportError(409, 'SEPIDAR_CUSTOMER_REQUIRES_REVIEW');
  const now = new Date().toISOString();
  const date = new Intl.DateTimeFormat('fa-IR-u-ca-persian',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tehran'}).format(new Date(now));
  let created = 0;
  for (const row of plan) {
    if (row.action !== 'create') continue;
    const id = 'cnt-' + randomUUID();
    await client.query(`
      INSERT INTO crm.contacts (
        id,source_system,external_id,name,type,accounting_code,customer_code,owner,
        commercial_data_status,portal_account_enabled,portal_account_status,portal_account_site_url,portal_account_username,
        created_at_date,raw_date,updated_at,accent_color,
        payment_profile_cash_discount_percent,payment_profile_credit_limit,payment_profile_credit_used,
        payment_profile_credit_term_days,payment_profile_check_limit,payment_profile_check_max_days,
        payment_profile_active_checks_count,payment_profile_active_checks_amount
      ) VALUES ($1,'crm',$2,$3,$10,$4,$5,$6,'needs_review',false,'not_created','','',$7,$8,$9,'teal',0,0,0,0,0,0,0,0)`,
      [id,row.externalId,row.name,row.accountingCode,'C-'+randomUUID(),actor.fullName,date,now.slice(0,10),now,row.type]);
    await client.query(
      "INSERT INTO crm.audit_logs(id,timestamp,created_at,user_id,user_name,action,module,entity_type,entity_id,status) VALUES($1,$2,$2,$3,$4,'sepidar_customer_imported','contacts','contact',$5,'success')",
      ['audit-'+randomUUID(),now,actor.id,actor.fullName,id]);
    created++;
  }
  if (created) await client.query('UPDATE crm.schema_metadata SET updated_at=$1 WHERE id=1',[now]);
  return { created, existing: plan.length-created };
}
