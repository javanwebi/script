import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { buildInitialDatabase, installCrmRepositoryAdapter } from '../server/db.ts';
import { pollSanatpishNow } from '../server/sanatpishClient.ts';
import { readAdoptedWebsiteInquiries } from '../server/websiteInquirySource.ts';

test('an administrator and an ordinary customer submitting on the site each become one CRM proforma, independent of legacy sync', async () => {
  const originalEnv = {...process.env};
  const pg = new PGlite();
  const db = buildInitialDatabase();
  db.contacts = []; db.proformas = []; db.customerEvents = [];
  db.syncState.pollingEnabled = false; db.syncState.isPaused = true;
  const restore = installCrmRepositoryAdapter({
    read: () => db, update: fn => { fn(db); return db; },
    createBackup: () => { throw Error('unexpected backup'); },
    listBackups: () => [], restoreBackup: () => { throw Error('unexpected restore'); },
  });
  try {
    Object.assign(process.env,{CRM_RUNTIME_BACKEND:'postgres',DATA_BACKEND:'postgres',DATABASE_SCHEMA:'adopted',DATABASE_ENV:'test',CRM_PREVIEW_MODE:'0'});
    delete process.env.SANATPISH_CLIENT_ID; delete process.env.SANATPISH_CLIENT_SECRET;
    await pg.exec(`create table public.price_inquiries (
      id text primary key, status text, raw_payload jsonb, customer_name text,
      company_name text, phone text, product_code text, product_name text,
      quantity int, unit text, created_at timestamptz not null default now()
    );`);
    for (const [id, owner, name] of [['INQ-admin','owner-admin','مدیر سایت'],['INQ-customer','customer-1','مشتری عادی']]) {
      await pg.query('insert into public.price_inquiries(id,status,raw_payload,customer_name,product_code,product_name,quantity,unit) values($1,$2,$3,$4,$5,$6,$7,$8)',[id,'pending',JSON.stringify({id,source:'sanatpish.com',customerId:owner,inquiryNumber:id,items:[{productCode:'SKU-1',productName:'تسمه',quantity:2}],revision:1}),name,'SKU-1','تسمه',2,'عدد']);
    }
    const readShared = (cursor?: string) => readAdoptedWebsiteInquiries((sql,values)=>pg.query(sql,values),cursor);
    const first = await pollSanatpishNow({trigger:'poller',inquiryOnly:true},{readShared});
    assert.equal(first.newInquiries,2);
    assert.equal(db.proformas.length,2);
    for (const [id,owner] of [['INQ-admin','owner-admin'],['INQ-customer','customer-1']]) {
      const pf=db.proformas.find(p=>p.externalInquiryId===id)!;
      assert.equal(pf.externalCustomerId,owner); assert.equal(pf.status,'inquiry_new');
      assert.equal(pf.source,'website_sanatpish'); assert.equal(pf.items[0].quantity,2);
    }
    const second = await pollSanatpishNow({trigger:'poller',inquiryOnly:true},{readShared});
    assert.equal(second.newInquiries,0); assert.equal(db.proformas.length,2);
    assert.equal(db.contacts.length,2);
    assert.equal(db.syncState.isPaused,true);
  } finally {
    restore();
    for (const k of Object.keys(process.env)) if (!(k in originalEnv)) delete process.env[k];
    Object.assign(process.env,originalEnv);
    await pg.close();
  }
});
