import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { adoptedDatabase } from './adopted.fixture';

test('CRM website grades persist separately from accounting, with quote-only default',async()=>{
 const db=await adoptedDatabase();
 try{
   await db.exec(await readFile('crm/database/migrations/0001_crm_relational_foundation.sql','utf8'));
   await db.exec(await readFile('crm/database/migrations/0005_crm_website_price_policy.sql','utf8'));
   const state=(await db.query('select requested_mode,revision from crm.website_sale_policy')).rows;
   assert.deepEqual(state,[{requested_mode:'quote_only',revision:1}]);
   assert.deepEqual((await db.query('select code from crm.website_price_grades')).rows,[]);
   await assert.rejects(db.exec("insert into crm.website_price_grades(code,adjustment_basis_points,updated_by) values('B',-10000,'manager')"));
   await db.exec("insert into crm.website_price_grades(code,adjustment_basis_points,active,updated_by) values('B',-500,true,'manager')");
   assert.equal((await db.query("select adjustment_basis_points from crm.website_price_grades where code='B'")).rows[0].adjustment_basis_points,-500);
   await assert.rejects(db.exec("insert into crm.website_customer_price_grades(contact_id,grade_code,updated_by) values('unknown-customer','B','manager')"));
   await db.exec('set role anon');
   await assert.rejects(db.query('select * from crm.website_price_grades'));
 }finally{await db.close();}
});
