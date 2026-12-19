/** Runtime-only compatibility with the adopted shared PostgreSQL database.
 * This does not authorize schema migrations, imports or production deployment.
 */
export function crmRuntimeDatabaseMode(env: NodeJS.ProcessEnv): 'crm' | 'adopted' | null {
  if (env.DATABASE_SCHEMA === 'crm') return 'crm';
  if (env.DATABASE_SCHEMA === 'adopted' && env.CRM_SHARED_DATABASE_APPROVED === '1') return 'adopted';
  return null;
}

export function assertCrmRuntimeDatabase(env: NodeJS.ProcessEnv = process.env) {
  const mode = crmRuntimeDatabaseMode(env);
  if (!mode || env.DATA_BACKEND !== 'postgres' || !env.DATABASE_ENV || !env.DATABASE_URL) {
    throw new Error('CRM_POSTGRES_RUNTIME_CONFIGURATION_INVALID');
  }
  let url: URL;
  let databaseName: string;
  try {
    url = new URL(env.DATABASE_URL);
    databaseName = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error('CRM_DATABASE_IDENTITY_INVALID');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !databaseName || databaseName.includes('/')) {
    throw new Error('CRM_DATABASE_IDENTITY_INVALID');
  }
  if ((mode === 'adopted' || env.NODE_ENV === 'production') &&
      (!env.CRM_DATABASE_NAME || databaseName !== env.CRM_DATABASE_NAME)) {
    throw new Error('CRM_DATABASE_IDENTITY_INVALID');
  }
  if (env.NODE_ENV === 'production' &&
      (env.DATABASE_ENV !== 'production' || env.DATABASE_SSL !== 'require')) {
    throw new Error('CRM_PRODUCTION_DATABASE_TLS_REQUIRED');
  }
  return {mode, databaseName};
}

export async function assertAdoptedCrmDatabase(
  client: {query(sql: string): Promise<{rows: any[]}>},
  env: NodeJS.ProcessEnv = process.env,
) {
  const {mode, databaseName} = assertCrmRuntimeDatabase(env);
  if (mode !== 'adopted') return;
  const result = await client.query(
    'SELECT current_database() AS database_name, storage_engine, supabase_compatible FROM crm.schema_metadata WHERE id=1',
  );
  const row = result.rows[0];
  if (result.rows.length !== 1 || row.database_name !== databaseName ||
      row.storage_engine !== 'postgresql' || row.supabase_compatible !== true) {
    throw new Error('CRM_ADOPTED_DATABASE_IDENTITY_OR_SCHEMA_INVALID');
  }
}
