import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  buildInitialDatabase,
  crmRepo,
  installCrmRepositoryAdapter,
} from '../server/db.ts';
import { closeDatabase, database, transaction } from '../../server/db/connection.ts';
import { createPostgresCrmRuntime } from '../server/postgresRuntime.ts';
import { PostgresCrmRepository } from '../server/postgresRepository.ts';
import { parseRelationalMapping } from '../database/relational-mapper.ts';
import { buildRelationalRows, CRM_RUNTIME_MANAGED_TABLES } from '../database/relational-mapper.ts';
import { loadRelationalTableMetadata } from '../database/relational-snapshot.ts';
import { insertPlannedRows } from '../database/import-json-to-postgres.ts';
import { pollSanatpishNow } from '../server/sanatpishClient.ts';
import { readAdoptedWebsiteInquiries } from '../server/websiteInquirySource.ts';

function inquiryRow(id: string, owner: string, name: string, status = 'pending') {
  return [
    id,
    status,
    JSON.stringify({
      id,
      source: 'sanatpish.com',
      customerId: owner,
      inquiryNumber: id,
      customerName: name,
      items: [{ productCode: 'SKU-1', productName: 'تسمه', quantity: 2 }],
      revision: 1,
    }),
    name,
    'SKU-1',
    'تسمه',
    2,
    'عدد',
  ];
}

async function readFile(rel: string): Promise<string> {
  const fs = await import('node:fs/promises');
  return fs.readFile(rel, 'utf8');
}

async function runInContext<T>(runtime: Awaited<ReturnType<typeof createPostgresCrmRuntime>>, fn: () => T | Promise<T>): Promise<T> {
  return runtime.runWithSnapshot(fn);
}

async function proformasInPG(): Promise<{ id: string; external_inquiry_id: string; status: string; source: string; contact_id: string | null }[]> {
  const { rows } = await database().query(
    `select id, external_inquiry_id, status, source, contact_id from crm.proformas order by id`
  );
  return rows;
}

async function contactsInPG(): Promise<{ external_id: string; price_list_id: string | null }[]> {
  const { rows } = await database().query(
    `select external_id, price_list_id from crm.contacts where source_system='sanatpish' order by external_id`
  );
  return rows;
}

test('website inquiries become CRM proformas on real PostgreSQL without any price list, with FK intact and no duplicates', async () => {
  const url = new URL(
    process.env.CRM_WEBSITE_RECOVERY_TEST_DATABASE_URL ||
      process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL ||
      'postgresql://invalid/invalid'
  );
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.ok(url.pathname.startsWith('/sanatpish_crm'));
  process.env.DATABASE_URL = url.toString();
  process.env.DATA_BACKEND = 'postgres';
  process.env.DATABASE_SCHEMA = 'adopted';
  // This fixture intentionally targets its disposable adopted-schema database;
  // production approval remains a separate, explicit deployment setting.
  process.env.CRM_SHARED_DATABASE_APPROVED = '1';
  process.env.CRM_DATABASE_NAME = decodeURIComponent(url.pathname.slice(1));
  process.env.DATABASE_ENV = 'test';
  process.env.DATABASE_SSL = 'disable';
  process.env.CRM_PREVIEW_MODE = '0';
  process.env.CRM_RUNTIME_BACKEND = 'postgres';
  // No Sepidar/OAuth credentials: website inquiries must still import from the
  // shared adopted store.
  delete process.env.SANATPISH_CLIENT_ID;
  delete process.env.SANATPISH_CLIENT_SECRET;

  const root = process.cwd();
  const mappingPath = path.join(root, 'crm', 'docs', 'POSTGRESQL_FIELD_MAPPING.md');
  const originalEnv = { ...process.env };

  try {
    // 1. Schema metadata (idempotent) + nullable price_list_id fix (0009).
    //    FK to crm.price_lists(id) remains enabled: a non-null price_list_id must
    //    still reference an existing price list; NULL means unassigned.
    await database().query(
      "INSERT INTO crm.schema_metadata(id,schema_version,storage_engine,supabase_compatible,updated_at,admin_claimed) VALUES(1,'3.0.0','postgresql',true,now()::text,false) ON CONFLICT(id) DO NOTHING"
    );
    await database().query('ALTER TABLE crm."contacts" ALTER COLUMN "price_list_id" DROP NOT NULL');
    // The production CRM runtime writes transactional events into this table.
    // Apply the same additive outbox migrations before exercising the real adapter.
    await database().query(await readFile(path.join(root, 'crm', 'database', 'migrations', '010_crm_event_outbox_realtime.sql')));
    await database().query(await readFile(path.join(root, 'crm', 'database', 'migrations', '011_crm_event_outbox_notify_trigger.sql')));


    // Adopted mode requires the Supabase identity link columns that provisioning adds to
    // the CRM staff/session tables. Emulate exactly those columns in this disposable DB.
    await database().query(`
      ALTER TABLE crm.staff_users ADD COLUMN IF NOT EXISTS auth_user_id uuid UNIQUE;
      ALTER TABLE crm.user_sessions ADD COLUMN IF NOT EXISTS auth_session_id uuid UNIQUE;
    `);
    // 2. Shared adopted store: public.price_inquiries (same PostgreSQL database as CRM).
    await database().query(`
      CREATE TABLE IF NOT EXISTS public.price_inquiries (
        id text primary key,
        status text,
        raw_payload jsonb not null default '{}'::jsonb,
        customer_name text,
        company_name text,
        phone text,
        product_code text,
        product_name text,
        quantity int,
        unit text,
        created_at timestamptz not null default now()
      );
    `);

    // 3. Import a CRM snapshot that has NO price lists (database without price list).
    const source = buildInitialDatabase();
    // Secrets are external references: the mapper only accepts a secret value that is
    // already provided by the server environment (same contract as the round-trip test).
    const secretEnv: Record<string, string | undefined> = {
      SANATPISH_CLIENT_SECRET: source.sanatpishConfig.clientSecret,
      SMS_GATEWAY_API_KEY: source.smsGatewayConfig.apiKey,
      SMS_GATEWAY_PASSWORD: source.smsGatewayConfig.password,
      SMS_GATEWAY_WEBHOOK_SECRET: source.smsGatewayConfig.webhookSecret,
      ACCOUNTING_API_KEY: source.accountingConfig.apiKeyOrToken,
      ACCOUNTING_WEBHOOK_SECRET: source.accountingConfig.incomingWebhookSecret,
      SANATPISH_WEBHOOK_SECRET: source.websiteIntegration.webhookSecret,
    };
    for (const [name, value] of Object.entries(secretEnv)) {
      if (value) process.env[name] = value;
    }
    // CI-only secret references are deliberately injected into this isolated
    // fixture; no production credential is read or persisted as plaintext.
    process.env.SANATPISH_WEBHOOK_SECRET = 'whsec_ci_test_website_not_production';
    if (source.websiteIntegration) {
      source.websiteIntegration.webhookSecret = process.env.SANATPISH_WEBHOOK_SECRET;
    }
    // The relational mapper intentionally refuses to persist plaintext webhook
    // secrets. The isolated fixture must use the dedicated CI secret reference.
    if (source.smsGatewayConfig) {
      source.smsGatewayConfig.webhookSecret = process.env.SMS_GATEWAY_WEBHOOK_SECRET || '';
    }
    if (source.accountingConfig) {
      source.accountingConfig.incomingWebhookSecret = process.env.ACCOUNTING_WEBHOOK_SECRET || '';
    }
    source.priceLists = [];
    source.priceListItems = [];
    const rules = parseRelationalMapping(await readFile(mappingPath));
    const tables = await loadRelationalTableMetadata(database());
    const planned = buildRelationalRows(source, rules, tables);
    assert.equal(CRM_RUNTIME_MANAGED_TABLES.size, 4);
    await transaction(async (client) => {
      await insertPlannedRows(client, planned.rows, tables);
    });

    // 4. Install the real PostgreSQL CRM runtime adapter so crmRepo.write hits PG.
    const repository = new PostgresCrmRepository({ mappingPath });
    const runtime = createPostgresCrmRuntime(repository);
    const restoreAdapter = installCrmRepositoryAdapter(runtime.adapter);

    try {
      const readShared = (cursor?: string) =>
        readAdoptedWebsiteInquiries((sql, values) => database().query(sql, values), cursor);

      // Seed: one administrator inquiry and one ordinary customer inquiry in the shared store.
      for (const [id, owner, name] of [
        ['INQ-PG-ADMIN', 'owner-admin', 'مدیر سایت'],
        ['INQ-PG-CUSTOMER', 'customer-1', 'مشتری عادی'],
      ]) {
        await database().query(
          'insert into public.price_inquiries(id,status,raw_payload,customer_name,product_code,product_name,quantity,unit) values($1,$2,$3,$4,$5,$6,$7,$8)',
          inquiryRow(id, owner, name)
        );
      }

      // 5. First import creates exactly one proforma per inquiry (administrator included).
      const first = await runInContext(runtime, () =>
        pollSanatpishNow({ trigger: 'poller', inquiryOnly: true }, { readShared })
      );
      assert.equal(first.newInquiries, 2, 'expected 2 new inquiries imported');
      let pfs = await proformasInPG();
      assert.equal(pfs.length, 2);
      for (const [id, owner] of [['INQ-PG-ADMIN', 'owner-admin'], ['INQ-PG-CUSTOMER', 'customer-1']]) {
        const pf = pfs.find((p) => p.external_inquiry_id === id);
        assert.ok(pf, `proforma for ${id} must be created`);
        assert.equal(pf.status, 'inquiry_new');
        assert.equal(pf.source, 'website_sanatpish');
        assert.ok(pf.contact_id, 'proforma must be linked to its contact');
      }

      // 6. Contacts created with NO price list (price_list_id = NULL) — no FK violation
      //    because the column is nullable while the FK remains enabled.
      let contacts = await contactsInPG();
      assert.equal(contacts.length, 2);
      for (const row of contacts) {
        assert.equal(row.price_list_id, null, `contact ${row.external_id} must be unassigned when no price list exists`);
      }
      // FK is still enforced: inventing a price list that does not exist must fail.
      await assert.rejects(
        database().query(
          `INSERT INTO crm.contacts(
            id,source_system,external_id,name,type,owner,price_list_id,grade_code,
            payment_profile_default_method,payment_profile_cash_discount_percent,
            payment_profile_credit_limit,payment_profile_credit_used,payment_profile_credit_term_days,
            payment_profile_check_limit,payment_profile_check_max_days,
            payment_profile_active_checks_count,payment_profile_active_checks_amount,
            portal_account_enabled,portal_account_site_url,portal_account_username,
            portal_account_portal_user_id,portal_account_status,
            created_at_date,raw_date,updated_at
          ) VALUES($1,'sanatpish',$2,'FK-CHECK','person','وب‌سایت sanatpish.com','pl-grade-e','E',
            'cash',0,0,0,0,0,0,0,0,true,'https://sanatpish.com','fk-check','fk-check','not_created',
            $3,$3,$3)`,
          ['cnt-fk-check', 'FK-CHECK', new Date().toISOString()]
        ),
        /violates foreign key constraint/
      );

      // 7. Re-poll imports nothing new (idempotent, no duplicates).
      const second = await runInContext(runtime, () =>
        pollSanatpishNow({ trigger: 'poller', inquiryOnly: true }, { readShared })
      );
      assert.equal(second.newInquiries, 0);
      pfs = await proformasInPG();
      assert.equal(pfs.length, 2);

      // 8. Auto-recovery: a newly committed inquiry (e.g. while CRM was offline) is
      //    picked up on the next cycle without duplicates.
      await database().query(
        'insert into public.price_inquiries(id,status,raw_payload,customer_name,product_code,product_name,quantity,unit) values($1,$2,$3,$4,$5,$6,$7,$8)',
        inquiryRow('INQ-PG-LATE', 'owner-admin', 'مدیر سایت')
      );
      const third = await runInContext(runtime, () =>
        pollSanatpishNow({ trigger: 'poller', inquiryOnly: true }, { readShared })
      );
      assert.equal(third.newInquiries, 1, 'late inquiry must be recovered automatically');
      pfs = await proformasInPG();
      assert.equal(pfs.length, 3);
      assert.ok(pfs.find((p) => p.external_inquiry_id === 'INQ-PG-LATE'));

      // 9. fullRecovery re-scans from the start and remains duplicate-free.
      await runInContext(runtime, () =>
        crmRepo.update((d) => {
          d.syncState.lastInquiryCursor = 'site-pg-v1:' + (d.syncState.lastInquiryCursor || 'zzz');
        })
      );
      const recovery = await runInContext(runtime, () =>
        pollSanatpishNow({ fullRecovery: true, trigger: 'manual' }, { readShared })
      );
      assert.equal(recovery.newInquiries, 0, 'full recovery must not re-create existing proformas');
      pfs = await proformasInPG();
      assert.equal(pfs.length, 3);

      // 10. Website-sourced proformas are visible in the CRM data store (API/UI source).
      const websitePfs = pfs.filter((p) => p.source === 'website_sanatpish');
      assert.equal(websitePfs.length, 3);
      for (const pf of websitePfs) {
        assert.equal(pf.status, 'inquiry_new');
      }
    } finally {
      restoreAdapter();
    }
  } finally {
    await closeDatabase().catch(() => undefined);
    for (const k of Object.keys(process.env)) if (!(k in originalEnv)) delete process.env[k];
    Object.assign(process.env, originalEnv);
  }
});
