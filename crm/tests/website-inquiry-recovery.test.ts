import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { buildInitialDatabase, installCrmRepositoryAdapter } from '../server/db.ts';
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

test('website inquiries in the shared store become CRM proformas (admin + customer), with no duplicates and auto-recovery', async () => {
  const originalEnv = { ...process.env };
  const pg = new PGlite();
  const db = buildInitialDatabase();
  db.contacts = [];
  db.proformas = [];
  db.customerEvents = [];
  db.syncState.pollingEnabled = false;
  db.syncState.isPaused = true;
  const restore = installCrmRepositoryAdapter({
    read: () => db,
    update: (fn) => { fn(db); return db; },
    createBackup: () => { throw Error('unexpected backup'); },
    listBackups: () => [],
    restoreBackup: () => { throw Error('unexpected restore'); },
  });
  try {
    Object.assign(process.env, {
      CRM_RUNTIME_BACKEND: 'postgres',
      DATA_BACKEND: 'postgres',
      DATABASE_SCHEMA: 'adopted',
      DATABASE_ENV: 'test',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/sanatpish_crm',
      CRM_PREVIEW_MODE: '0',
    });
    delete process.env.SANATPISH_CLIENT_ID;
    delete process.env.SANATPISH_CLIENT_SECRET;

    await pg.exec(`create table public.price_inquiries (
      id text primary key, status text, raw_payload jsonb not null default '{}'::jsonb,
      customer_name text, company_name text, phone text,
      product_code text, product_name text, quantity int, unit text,
      created_at timestamptz not null default now()
    );`);

    // Seed: one administrator inquiry and one ordinary customer inquiry.
    for (const [id, owner, name] of [
      ['INQ-admin', 'owner-admin', 'مدیر سایت'],
      ['INQ-customer', 'customer-1', 'مشتری عادی'],
    ]) {
      await pg.query('insert into public.price_inquiries(id,status,raw_payload,customer_name,product_code,product_name,quantity,unit) values($1,$2,$3,$4,$5,$6,$7,$8)', inquiryRow(id, owner, name) as unknown as [string, string, string, string, string, string, string, number]);
    }

    const readShared = (cursor?: string) => readAdoptedWebsiteInquiries((sql, values) => pg.query(sql, values), cursor);

    // 1. The shared store exposes both inquiries, including the administrator's.
    const firstRead = await readShared();
    assert.equal(firstRead.inquiries.length, 2);
    const byId = new Map(firstRead.inquiries.map((r) => [r.inquiryNumber, r]));
    assert.equal(byId.get('INQ-admin')?.customerId, 'owner-admin');
    assert.equal(byId.get('INQ-customer')?.customerId, 'customer-1');

    // 2. First import creates exactly one proforma per inquiry (admin included).
    const first = await pollSanatpishNow({ trigger: 'poller', inquiryOnly: true }, { readShared });
    assert.equal(first.newInquiries, 2, 'expected 2 new inquiries imported');
    assert.equal(db.proformas.length, 2);
    for (const [id, owner] of [['INQ-admin', 'owner-admin'], ['INQ-customer', 'customer-1']]) {
      const pf = db.proformas.find((p) => p.externalInquiryId === id)!;
      assert.ok(pf, `proforma for ${id} must be created`);
      assert.equal(pf.externalCustomerId, owner);
      assert.equal(pf.status, 'inquiry_new');
      assert.equal(pf.source, 'website_sanatpish');
      assert.equal(pf.items[0].quantity, 2);
    }
    assert.equal(db.contacts.length, 2, 'one contact per distinct customer');

    // 3. Re-poll imports nothing new (idempotent, no duplicates).
    const second = await pollSanatpishNow({ trigger: 'poller', inquiryOnly: true }, { readShared });
    assert.equal(second.newInquiries, 0);
    assert.equal(db.proformas.length, 2);

    // 4. Auto-recovery: a newly committed inquiry is picked up on the next cycle
    //    even though the cursor has already advanced (recent-window + re-scan).
    await pg.query('insert into public.price_inquiries(id,status,raw_payload,customer_name,product_code,product_name,quantity,unit) values($1,$2,$3,$4,$5,$6,$7,$8)', inquiryRow('INQ-late', 'owner-admin', 'مدیر سایت') as unknown as [string, string, string, string, string, string, string, number]);
    const third = await pollSanatpishNow({ trigger: 'poller', inquiryOnly: true }, { readShared });
    assert.equal(third.newInquiries, 1, 'late inquiry must be recovered automatically');
    assert.equal(db.proformas.length, 3);
    assert.ok(db.proformas.find((p) => p.externalInquiryId === 'INQ-late'));

    // 5. fullRecovery re-scans from the start and remains duplicate-free.
    db.syncState.lastInquiryCursor = 'site-pg-v1:' + (db.syncState.lastInquiryCursor || 'zzz');
    const recovery = await pollSanatpishNow({ fullRecovery: true, trigger: 'manual' }, { readShared });
    assert.equal(recovery.newInquiries, 0, 'full recovery must not re-create existing proformas');
    assert.equal(db.proformas.length, 3);

    // 6. The store-backed path does not require site OAuth credentials.
    assert.equal(process.env.SANATPISH_CLIENT_ID, undefined);
    assert.equal(process.env.SANATPISH_CLIENT_SECRET, undefined);
  } finally {
    restore();
    for (const k of Object.keys(process.env)) if (!(k in originalEnv)) delete process.env[k];
    Object.assign(process.env, originalEnv);
    await pg.close();
  }
});
