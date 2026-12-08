import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { database, closeDatabase, transaction } from '../../server/db/connection.ts';

const command = process.argv[2] || 'plan';
const sha256 = (value: string | Buffer) => crypto.createHash('sha256').update(value).digest('hex');

async function loadEnvironment() {
  const cwd = path.resolve(process.cwd());
  const root = path.basename(cwd) === 'crm' ? path.resolve(cwd, '..') : cwd;
  dotenv.config({ path: path.join(root, '.env') });
  dotenv.config({ path: path.join(root, 'crm', '.env') });
  if (!process.env.DATABASE_CA_CERT) {
    const caPath = path.join(root, 'certs', 'supabase-root-2021-ca.crt');
    try { process.env.DATABASE_CA_CERT = await fs.readFile(caPath, 'utf8'); } catch { /* connection helper will report a missing CA */ }
  }
  return root;
}

async function hashBackup(filePath: string) {
  const data = await fs.readFile(filePath);
  return sha256(data);
}

async function verifyApproval(planSha: string) {
  if (process.env.CRM_SCHEMA_MIGRATION_APPROVED !== 'yes') {
    throw new Error('اجرای Migration نیازمند تأیید صریح مالک است: CRM_SCHEMA_MIGRATION_APPROVED=yes');
  }
  const reviewed = String(process.env.REVIEWED_PLAN_SHA256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(reviewed) || reviewed !== planSha) {
    throw new Error('REVIEWED_PLAN_SHA256 با برنامه فعلی تطبیق ندارد؛ ابتدا crm:db:plan را اجرا و خروجی را بازبینی کنید.');
  }
  const backupPath = String(process.env.VERIFIED_BACKUP_PATH || '').trim();
  const expected = String(process.env.VERIFIED_BACKUP_SHA256 || '').trim().toLowerCase();
  if (!path.isAbsolute(backupPath) || !/^[a-f0-9]{64}$/.test(expected)) {
    throw new Error('برای هر محیط باید مسیر مطلق نسخه پشتیبان و SHA-256 آن مشخص شود.');
  }
  const stat = await fs.stat(backupPath);
  if (!stat.isFile() || stat.size === 0) throw new Error('نسخه پشتیبان خالی یا نامعتبر است.');
  if (await hashBackup(backupPath) !== expected) throw new Error('SHA-256 نسخه پشتیبان معتبر نیست.');
}

async function buildPlan(client: any, migrationSql: string, migrationName: string) {
  const checks = (await client.query(
    "select current_database() as database,inet_server_addr()::text as host,to_regclass('public.user_profiles') is not null as user_profiles,to_regclass('auth.users') is not null as auth_users,exists(select 1 from information_schema.schemata where schema_name='crm') as crm_schema_exists"
  )).rows[0];
  if (!checks.user_profiles || !checks.auth_users) {
    throw new Error('دیتابیس مقصد، Supabase سایت صنعت‌پیش نیست یا جداول public.user_profiles و auth.users را ندارد.');
  }
  const expectedTables = [...migrationSql.matchAll(/CREATE TABLE crm\."([^"]+)"/g)].map((match) => match[1]);
  const plan = {
    target: { database: checks.database, host: checks.host, schema: 'crm', environment: process.env.DATABASE_ENV },
    prerequisites: { userProfiles: checks.user_profiles, authUsers: checks.auth_users, crmSchemaAlreadyExists: checks.crm_schema_exists },
    migration: { name: migrationName, sha256: sha256(migrationSql), expectedTableCount: expectedTables.length },
    action: checks.crm_schema_exists ? 'refuse-existing-schema' : 'create-private-crm-schema',
    productionWritePerformed: false,
  };
  return { plan, planSha256: sha256(JSON.stringify(plan)), expectedTables };
}

async function main() {
  const root = await loadEnvironment();
  if (!['development', 'test', 'production'].includes(String(process.env.DATABASE_ENV || ''))) {
    throw new Error('DATABASE_ENV باید صریحاً development، test یا production باشد.');
  }
  if (process.env.DATA_BACKEND !== 'postgres' || process.env.DATABASE_SCHEMA !== 'adopted') {
    throw new Error('CRM باید به همان دیتابیس Supabase سایت متصل باشد: DATA_BACKEND=postgres و DATABASE_SCHEMA=adopted الزامی است.');
  }
  if (process.env.DATABASE_ENV === 'production' && process.env.DATABASE_SSL !== 'require') {
    throw new Error('اتصال دیتابیس Production باید DATABASE_SSL=require داشته باشد.');
  }
  if (!['plan', 'apply'].includes(command)) throw new Error('Usage: npm run crm:db:plan | npm run crm:db:migrate');
  const migrationName = '0001_crm_relational_foundation.sql';
  const migrationPath = path.join(root, 'crm', 'database', 'migrations', migrationName);
  const migrationSql = await fs.readFile(migrationPath, 'utf8');
  if (!migrationSql.trim()) throw new Error('فایل Migration خالی است.');
  // CRM-owned relationships may use foreign keys inside crm only. Website/Auth
  // identities are linked by the shared backend and validated in application code.
  const externalReferenceSchemas = [...migrationSql.matchAll(/\\bREFERENCES\\s+([a-z_][a-z0-9_]*)\\s*\\./gi)]
    .map((match) => match[1].toLowerCase())
    .filter((schema) => schema !== 'crm');
  if (externalReferenceSchemas.length) {
    throw new Error('CRM migration must not declare foreign keys to website-owned schemas; use direct backend validation.');
  }
  const db = database();
  try {
    const initial = await buildPlan(db, migrationSql, migrationName);
    console.log(JSON.stringify({ ...initial.plan, planSha256: initial.planSha256 }, null, 2));
    if (command === 'plan') return;
    if (initial.plan.prerequisites.crmSchemaAlreadyExists) {
      throw new Error('schema crm از قبل وجود دارد؛ اجرای دوباره Migration ممنوع است. وضعیت فعلی را جداگانه بررسی کنید.');
    }
    await verifyApproval(initial.planSha256);
    await transaction(async (client) => {
      await client.query("select pg_advisory_xact_lock(hashtextextended('sanatpish:crm_schema_migration',0))");
      const locked = await buildPlan(client, migrationSql, migrationName);
      if (locked.planSha256 !== initial.planSha256) throw new Error('برنامه Migration پس از قفل دیتابیس تغییر کرده است؛ دوباره plan بگیرید.');
      await verifyApproval(locked.planSha256);
      const sqlLines = migrationSql.split(/\r?\n/);
      const executionSql = sqlLines.filter((line, index) => {
        const statement = line.trim().toUpperCase();
        return !(statement === 'BEGIN;' && index < 12) && !(statement === 'COMMIT;' && index > sqlLines.length - 4);
      }).join('\n');
      await client.query(executionSql);
      const actual = Number((await client.query("select count(*)::int as n from information_schema.tables where table_schema='crm' and table_type='BASE TABLE'")).rows[0]?.n || 0);
      if (actual !== locked.expectedTables.length) {
        throw new Error('تعداد جدول‌های ساخته‌شده با Migration تطبیق ندارد؛ transaction لغو شد.');
      }
      await client.query(
        "insert into crm.schema_metadata(id,schema_version,storage_engine,supabase_compatible,updated_at,admin_claimed) values(1,'3.0.0','postgresql',true,now()::text,false)"
      );
    });
    console.log(JSON.stringify({ applied: true, tablesCreated: initial.expectedTables.length, dataImported: false, productionRuntimeSwitched: false }, null, 2));
  } finally {
    await closeDatabase();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
