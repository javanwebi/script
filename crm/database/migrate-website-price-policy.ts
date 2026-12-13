import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { database, closeDatabase, transaction } from '../../server/db/connection.ts';

const command = process.argv[2] || 'plan';
const releaseSha = String(process.argv[3] || '').trim();
const BASE_MIGRATIONS = [
  '0001_crm_relational_foundation.sql',
  '0002_crm_shipping_catalog.sql',
  '0003_crm_quote_checkout.sql',
  '0004_crm_checkout_settlement.sql',
] as const;
const TARGET_MIGRATION = '0005_crm_website_price_policy.sql';
const EXPECTED_BASE_TABLE_COUNT = 139;
const EXPECTED_NEW_TABLE_COUNT = 3;
const sha256 = (value: string | Buffer) => crypto.createHash('sha256').update(value).digest('hex');

export function parseCrmMigrationTables(sql: string): string[] {
  return [...sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?crm\.(?:"([^"]+)"|([a-zA-Z0-9_]+))/gi)]
    .map((match) => match[1] || match[2]);
}

export function classifyWebsitePricePolicySchema(
  actualTables: string[],
  baseTables: string[],
  targetTables: string[],
): 'apply-0005-only' | 'already-applied' {
  if (new Set(actualTables).size !== actualTables.length ||
      new Set(baseTables).size !== baseTables.length ||
      new Set(targetTables).size !== targetTables.length) {
    throw new Error('CRM_SCHEMA_TABLE_SET_HAS_DUPLICATES');
  }
  const actual = new Set(actualTables);
  const expected = new Set([...baseTables, ...targetTables]);
  const missingBase = baseTables.filter((name) => !actual.has(name));
  const unexpected = actualTables.filter((name) => !expected.has(name));
  const presentTarget = targetTables.filter((name) => actual.has(name));
  if (missingBase.length || unexpected.length) {
    throw new Error('CRM_SCHEMA_BASELINE_MISMATCH: missing=' + missingBase.join(',') + '; unexpected=' + unexpected.join(','));
  }
  if (presentTarget.length === 0) return 'apply-0005-only';
  if (presentTarget.length === targetTables.length) return 'already-applied';
  throw new Error('CRM_INCREMENTAL_MIGRATION_PARTIAL: ' + presentTarget.join(','));
}

export function stripMigrationTransactionWrapper(sql: string): string {
  const withoutBegin = sql.replace(/^\s*(?:--[^\r\n]*\r?\n\s*)*BEGIN;\s*/i, '');
  const withoutCommit = withoutBegin.replace(/\s*COMMIT;\s*$/i, '').trim();
  if (/^\s*BEGIN;\s*$/im.test(withoutCommit) || /^\s*COMMIT;\s*$/im.test(withoutCommit)) {
    throw new Error('CRM_MIGRATION_TRANSACTION_WRAPPER_NOT_REMOVED');
  }
  return withoutCommit;
}

async function loadEnvironment() {
  const cwd = path.resolve(process.cwd());
  const root = path.basename(cwd) === 'crm' ? path.resolve(cwd, '..') : cwd;
  dotenv.config({ path: path.join(root, '.env') });
  dotenv.config({ path: path.join(root, 'crm', '.env') });
  if (!process.env.DATABASE_CA_CERT) {
    const caPath = path.join(root, 'certs', 'supabase-root-2021-ca.crt');
    try { process.env.DATABASE_CA_CERT = await fs.readFile(caPath, 'utf8'); } catch { /* connection helper reports missing CA */ }
  }
  return root;
}

async function verifyApproval(planSha: string) {
  if (process.env.CRM_SCHEMA_MIGRATION_APPROVED !== 'yes') {
    throw new Error('CRM_SCHEMA_MIGRATION_APPROVED=yes is required for the explicitly approved 0005 migration.');
  }
  const reviewed = String(process.env.REVIEWED_PLAN_SHA256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(reviewed) || reviewed !== planSha) {
    throw new Error('REVIEWED_PLAN_SHA256 does not match the freshly inspected database plan.');
  }
  const backupPath = String(process.env.VERIFIED_BACKUP_PATH || '').trim();
  const expectedBackupSha = String(process.env.VERIFIED_BACKUP_SHA256 || '').trim().toLowerCase();
  if (!path.isAbsolute(backupPath) || !/^[a-f0-9]{64}$/.test(expectedBackupSha)) {
    throw new Error('An absolute VERIFIED_BACKUP_PATH and VERIFIED_BACKUP_SHA256 are required.');
  }
  if (process.env.VERIFIED_BACKUP_RESTORE !== 'yes') {
    throw new Error('VERIFIED_BACKUP_RESTORE=yes is required; a backup must have passed a restore rehearsal.');
  }
  const stat = await fs.stat(backupPath);
  if (!stat.isFile() || stat.size === 0) throw new Error('Verified backup file is empty or invalid.');
  const actualBackupSha = sha256(await fs.readFile(backupPath));
  if (actualBackupSha !== expectedBackupSha) throw new Error('VERIFIED_BACKUP_SHA256 does not match the backup file.');
}

async function buildPlan(client: any, root: string) {
  const migrationDirectory = path.join(root, 'crm', 'database', 'migrations');
  const baseSql = await Promise.all(BASE_MIGRATIONS.map((name) => fs.readFile(path.join(migrationDirectory, name), 'utf8')));
  const migrationSql = await fs.readFile(path.join(migrationDirectory, TARGET_MIGRATION), 'utf8');
  if (baseSql.some((sql) => !sql.trim()) || !migrationSql.trim()) throw new Error('CRM_MIGRATION_FILE_EMPTY');
  const baseTables = baseSql.flatMap(parseCrmMigrationTables);
  const targetTables = parseCrmMigrationTables(migrationSql);
  if (baseTables.length !== EXPECTED_BASE_TABLE_COUNT || new Set(baseTables).size !== baseTables.length) {
    throw new Error('CRM_EXPECTED_139_TABLE_BASELINE_CHANGED');
  }
  if (targetTables.length !== EXPECTED_NEW_TABLE_COUNT || new Set(targetTables).size !== targetTables.length) {
    throw new Error('CRM_EXPECTED_THREE_0005_TABLES_CHANGED');
  }
  const externalReferenceSchemas = [...migrationSql.matchAll(/\bREFERENCES\s+([a-z_][a-z0-9_]*)\s*\./gi)]
    .map((match) => match[1].toLowerCase())
    .filter((schema) => schema !== 'crm');
  if (externalReferenceSchemas.length ||
      /\b(?:CREATE|ALTER|DROP|TRUNCATE)\s+(?:TABLE|SCHEMA)\s+public\./i.test(migrationSql)) {
    throw new Error('CRM_0005_MUST_REMAIN_PRIVATE_TO_CRM_SCHEMA');
  }

  const identity = (await client.query(
    "SELECT current_database() AS database,inet_server_addr()::text AS host," +
    "to_regclass('public.user_profiles') IS NOT NULL AS user_profiles," +
    "to_regclass('auth.users') IS NOT NULL AS auth_users," +
    "to_regclass('crm.schema_metadata') IS NOT NULL AS crm_metadata"
  )).rows[0];
  if (!identity?.user_profiles || !identity?.auth_users || !identity?.crm_metadata) {
    throw new Error('CRM_TARGET_MUST_BE_THE_EXISTING_SHARED_SUPABASE_DATABASE');
  }
  const metadata = (await client.query(
    'SELECT schema_version,storage_engine,supabase_compatible FROM crm.schema_metadata WHERE id=1'
  )).rows[0];
  if (!metadata || metadata.storage_engine !== 'postgresql' || metadata.supabase_compatible !== true) {
    throw new Error('CRM_SCHEMA_METADATA_NOT_READY_FOR_POSTGRESQL_RUNTIME');
  }
  const actualTables = (await client.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='crm' AND table_type='BASE TABLE' ORDER BY table_name"
  )).rows.map((row: any) => String(row.table_name));
  const action = classifyWebsitePricePolicySchema(actualTables, baseTables, targetTables);
  const privileges = (await client.query(
    "SELECT has_schema_privilege(current_user,'crm','USAGE') AS can_use," +
    "has_schema_privilege(current_user,'crm','CREATE') AS can_create," +
    "has_table_privilege(current_user,'crm.contacts','REFERENCES') AS can_reference_contacts"
  )).rows[0];

  const plan = {
    target: {
      database: identity.database,
      host: identity.host,
      schema: 'crm',
      environment: process.env.DATABASE_ENV,
    },
    schema: {
      actualTableCount: actualTables.length,
      expectedBaseTableCount: EXPECTED_BASE_TABLE_COUNT,
      expectedAfterMigrationTableCount: EXPECTED_BASE_TABLE_COUNT + EXPECTED_NEW_TABLE_COUNT,
      newTables: targetTables,
      missingTargetTables: targetTables.filter((name) => !actualTables.includes(name)),
    },
    migration: {
      name: TARGET_MIGRATION,
      sha256: sha256(migrationSql),
      storageEngine: metadata.storage_engine,
      schemaVersion: metadata.schema_version,
    },
    databasePrivileges: {
      canUseSchema: privileges?.can_use === true,
      canCreateSchema: privileges?.can_create === true,
      canReferenceContacts: privileges?.can_reference_contacts === true,
    },
    action,
    productionWritePerformed: false,
  };
  return { plan, planSha256: sha256(JSON.stringify(plan)), migrationSql };
}

async function main() {
  if (!['plan', 'apply'].includes(command)) throw new Error('Usage: npm run crm:db:website-pricing:plan|apply -- EXACT_RELEASE_SHA');
  if (!/^[a-f0-9]{40}$/.test(releaseSha)) throw new Error('EXACT_RELEASE_SHA_REQUIRED');
  const root = await loadEnvironment();
  if (!['development', 'test', 'production'].includes(String(process.env.DATABASE_ENV || ''))) {
    throw new Error('DATABASE_ENV must be explicitly development, test or production.');
  }
  if (process.env.DATA_BACKEND !== 'postgres' || process.env.DATABASE_SCHEMA !== 'adopted') {
    throw new Error('Use the existing shared website PostgreSQL database: DATA_BACKEND=postgres and DATABASE_SCHEMA=adopted.');
  }
  if (process.env.DATABASE_ENV === 'production' && process.env.DATABASE_SSL !== 'require') {
    throw new Error('Production database connections must set DATABASE_SSL=require.');
  }
  const checkedOutSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  if (checkedOutSha !== releaseSha) throw new Error('CHECKED_OUT_RELEASE_SHA_MISMATCH');

  const db = database();
  try {
    const initial = await buildPlan(db, root);
    console.log(JSON.stringify({ ...initial.plan, planSha256: initial.planSha256 }, null, 2));
    if (command === 'plan') {
      console.log('READ_ONLY_PLAN_ONLY; no schema or data changes were performed.');
      return;
    }
    if (initial.plan.action === 'already-applied') {
      console.log('MIGRATION_0005_ALREADY_APPLIED; no changes were performed.');
      return;
    }
    if (initial.plan.action !== 'apply-0005-only') throw new Error('UNEXPECTED_INCREMENTAL_MIGRATION_ACTION');
    const privileges = initial.plan.databasePrivileges;
    if (!privileges.canUseSchema || !privileges.canCreateSchema || !privileges.canReferenceContacts) {
      throw new Error('DATABASE_ROLE_LACKS_REQUIRED_CRM_SCHEMA_OR_CONTACT_REFERENCE_PRIVILEGES');
    }
    await verifyApproval(initial.planSha256);

    await transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_website_price_policy_migration',0))");
      const locked = await buildPlan(client, root);
      if (locked.planSha256 !== initial.planSha256) {
        throw new Error('CRM_SCHEMA_CHANGED_AFTER_PLAN; re-run plan and review its new SHA-256.');
      }
      await verifyApproval(locked.planSha256);
      const executableSql = stripMigrationTransactionWrapper(locked.migrationSql);
      await client.query(executableSql);

      const after = await buildPlan(client, root);
      if (after.plan.action !== 'already-applied') throw new Error('CRM_0005_POST_MIGRATION_SCHEMA_VERIFICATION_FAILED');
      const policy = await client.query("SELECT requested_mode FROM crm.website_sale_policy WHERE id=1");
      const gradeCount = await client.query('SELECT count(*)::int AS total FROM crm.website_price_grades');
      const assignmentCount = await client.query('SELECT count(*)::int AS total FROM crm.website_customer_price_grades');
      if (policy.rows.length !== 1 || policy.rows[0].requested_mode !== 'quote_only' ||
          Number(gradeCount.rows[0]?.total || 0) !== 0 ||
          Number(assignmentCount.rows[0]?.total || 0) !== 0) {
        throw new Error('CRM_0005_DEFAULT_POLICY_OR_EMPTY_PRICE_GRADE_VERIFICATION_FAILED');
      }
    });

    console.log(JSON.stringify({
      status: 'migration_0005_applied_and_verified',
      migration: TARGET_MIGRATION,
      tablesAdded: EXPECTED_NEW_TABLE_COUNT,
      priceGradesSeeded: 0,
      customerAssignmentsSeeded: 0,
      importedCustomerData: false,
      sepidarRequestsSent: 0,
      runtimeOrNginxChanged: false,
    }, null, 2));
  } finally {
    await closeDatabase();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write('CRM_WEBSITE_PRICE_POLICY_MIGRATION_FAILED: ' +
      String(error instanceof Error ? error.message : error) + '\n');
    process.exitCode = 1;
  });
}
