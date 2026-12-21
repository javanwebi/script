import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readAdoptedWebsiteInquiries, usesAdoptedWebsiteInquirySource, websitePollMode } from '../server/websiteInquirySource.ts';

test('adopted runtime alone selects the shared inquiry source', () => {
  const env = {CRM_RUNTIME_BACKEND:'postgres',DATA_BACKEND:'postgres',DATABASE_SCHEMA:'adopted',DATABASE_ENV:'test'};
  assert.equal(usesAdoptedWebsiteInquirySource(env), true);
  assert.equal(usesAdoptedWebsiteInquirySource({...env,DATABASE_SCHEMA:'legacy'}), false);
  assert.equal(usesAdoptedWebsiteInquirySource({...env,CRM_RUNTIME_BACKEND:'memory'}), false);
  assert.equal(usesAdoptedWebsiteInquirySource({...env,CRM_PREVIEW_MODE:'1'}), false);
});

test('shared PostgreSQL projection keeps exact website requests across pages and excludes other sources', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table public.price_inquiries (
      id text primary key, status text, raw_payload jsonb, customer_name text,
      company_name text, phone text, product_code text, product_name text,
      quantity int, unit text, created_at timestamptz not null default now()
    );
    insert into public.price_inquiries(id,status,raw_payload,customer_name,product_code,quantity)
    select 'INQ-' || lpad(i::text,4,'0'), 'pending',
      jsonb_build_object('id','INQ-' || lpad(i::text,4,'0'),'source','sanatpish.com','customerId','owner-A','inquiryNumber','do-not-use',
      'items',jsonb_build_array(jsonb_build_object('productCode','SKU-1','quantity',2)),'notes','test','requestKey','private-unused'),
      'fixture','SKU-1',2 from generate_series(1,201) i;
    insert into public.price_inquiries(id,status,raw_payload) values
      ('OTHER','pending','{"source":"sepidar","id":"OTHER","customerId":"owner-B"}'),
      ('NO-OWNER','pending','{"source":"sanatpish.com","id":"NO-OWNER"}'),
      ('WRONG-ID','pending','{"source":"sanatpish.com","id":"mismatch","customerId":"owner-Z"}');`);
    const read = (cursor?: string)=>readAdoptedWebsiteInquiries((sql,values)=>db.query(sql,values),cursor);
    const first = await read('legacy-cursor-is-not-used');
    assert.equal(first.sweepCount,200);
    assert.ok(first.nextCursor);
    assert.equal(first.inquiries[0].inquiryNumber,'INQ-0201');
    assert.equal(first.inquiries.length,201);
    assert.equal(new Set(first.inquiries.map(row=>row.id)).size,201);
    const second = await read(first.nextCursor);
    assert.equal(second.sweepCount,1);
    assert.equal(second.inquiries.length,30);
    assert.equal(second.nextCursor,'site-pg-v1:');
    const oldest=first.inquiries.find(row=>row.id==='INQ-0001');
    assert.equal(oldest?.inquiryNumber,'INQ-0001');
    assert.equal(oldest?.customerId,'owner-A');
    assert.deepEqual(oldest?.items,[{productCode:'SKU-1',quantity:2}]);
    assert.equal(oldest?.notes,'test');
    assert.equal(Object.hasOwn(oldest!,'requestKey'),false);
    assert.deepEqual((await read(second.nextCursor)).inquiries, first.inquiries);
    await db.exec("update public.price_inquiries set status='reviewing' where id='INQ-0001'");
    assert.equal((await read()).inquiries.find(row=>row.id==='INQ-0001')?.status,'reviewing');
  } finally { await db.close(); }
});

test('storage failure propagates; success cannot be manufactured with an empty inbox', async () => {
  await assert.rejects(readAdoptedWebsiteInquiries(async()=>{throw new Error('inaccessible');}), /inaccessible/);
});

 test('local inquiry intake is mandatory even when remote sync is paused or has no credentials', () => {
  for (const state of [{pollingEnabled:false,isPaused:true},{pollingEnabled:true,isPaused:true},undefined]) {
    assert.equal(websitePollMode(true,false,state,false),'inquiry-only');
    assert.equal(websitePollMode(true,true,state,true),'inquiry-only');
    assert.equal(websitePollMode(false,false,state,false),'skip');
  }
  assert.equal(websitePollMode(true,false,{pollingEnabled:true,isPaused:false},true),'full');
  assert.equal(websitePollMode(true,true,{pollingEnabled:true,isPaused:false},true),'inquiry-only');
  assert.equal(websitePollMode(false,false,{pollingEnabled:true,isPaused:false},true),'full');
});
