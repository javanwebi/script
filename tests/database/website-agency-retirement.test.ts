import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { adoptedDatabase } from './adopted.fixture';

const tables = ['agencies', 'agency_applications', 'agency_deposit_receipts', 'agency_supply_requests', 'agency_messages'];

test('retirement revokes direct website table and column grants and keeps archived rows', async () => {
  const db = await adoptedDatabase(async db => {
    await db.exec(`
      insert into public.agencies(id,code,name,phone,province,city) values('historical-agency','A-01','Historical','1','Yazd','Yazd');
      insert into public.agency_applications(id,full_name,phone,province,city) values('historical-application','Applicant','1','Yazd','Yazd');
      insert into public.agency_deposit_receipts(id,agency_id,dealer_name,amount,tracking_code) values('historical-receipt','historical-agency','Historical',10,'T1');
      insert into public.agency_supply_requests(id,agency_id,agency_name,product_code,product_name,quantity) values('historical-supply','historical-agency','Historical','CODE','Part',1);
      insert into public.agency_messages(id,agency_id,sender,body) values('historical-message','historical-agency','Historical','Preserved');
      grant select (body) on public.agency_messages to public;
      grant insert (id,full_name,phone,province,city) on public.agency_applications to authenticated;
      grant select,insert,update,delete on public.agencies to service_role;
    `);
  });
  try {
    await db.exec(await readFile('supabase/adopted/migrations/20261212222000_disable_website_agency_api.sql', 'utf8'));
    for (const table of tables) {
      for (const role of ['anon', 'authenticated']) {
        const { rows } = await db.query<{ table_access:boolean; column_access:boolean }>(`
          select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') as table_access,
                 has_any_column_privilege($1,$2,'SELECT,INSERT,UPDATE,REFERENCES') as column_access
        `, [role, 'public.' + table]);
        assert.deepEqual(rows[0], { table_access:false, column_access:false }, role + ':' + table);
      }
      const result = await db.query<{count:number}>('select count(*)::int as count from public.' + table);
      assert.equal(result.rows[0].count, 1, table);
    }
    const { rows } = await db.query<{service_access:boolean;catalog_access:boolean;customer_auth_unchanged:boolean}>(`
      select has_table_privilege('service_role','public.agencies','SELECT') as service_access,
             has_any_column_privilege('anon','public.catalog_variants','SELECT') as catalog_access,
             has_any_column_privilege('authenticated','public.user_profiles','SELECT') as customer_auth_unchanged
    `);
    assert.deepEqual(rows[0], { service_access:true, catalog_access:true, customer_auth_unchanged:true });
  } finally { await db.close(); }
});
