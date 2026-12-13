import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySepidarCustomerPlan, assertSepidarCustomerAction, collectSepidarCustomers, planSepidarCustomers, sepidarCustomerFeaturePolicy } from '../server/sepidarCustomerImport.ts';
const env = { CRM_SEPIDAR_GET_TEST:'1', CRM_SEPIDAR_GET_TEST_URL:'https://example.test/health', CRM_SEPIDAR_API_KEY_HEADER:'X-API-Key',
 CRM_SEPIDAR_LOGIN_TOKEN_HEADER:'Authorization', CRM_SEPIDAR_LOGIN_TOKEN_SCHEME:'bearer',
 CRM_SEPIDAR_SAMPLE_READS_JSON:'{"customers":{"path":"/fixture-customers?limit=2","listPath":"items","identityField":"id"}}',
 CRM_SEPIDAR_TENANT:'industry-pish-test', CRM_SEPIDAR_CUSTOMER_CODE_FIELD:'code', CRM_SEPIDAR_CUSTOMER_NAME_FIELD:'label',
 CRM_SEPIDAR_CUSTOMER_TYPE_FIELD:'kind', CRM_SEPIDAR_CUSTOMER_PERSON_VALUE:'1', CRM_SEPIDAR_CUSTOMER_COMPANY_VALUE:'2' };
const actor={id:'staff:test',fullName:'Test admin'};
test('reads credentials using GET and persists a confirmed batch in the actual CRM table shape without duplicates',async()=>{
 const creds={apiKey:'mock-key',loginToken:'mock-token'};
 const collect=(items: object[])=>collectSepidarCustomers(creds,env,async(url,init)=>{
   assert.equal(url,'https://example.test/fixture-customers?limit=2');assert.equal(init?.method,'GET');
   assert.equal(init?.body,undefined);assert.equal(new Headers(init?.headers).get('authorization'),'Bearer mock-token');
   return Response.json({items});
 });
 const rows=await collect([{id:1,code:'0007',label:'Fixture Co.',kind:2}]);
 assert.deepEqual(rows,[{externalId:'sepidar:industry-pish-test:1',accountingCode:'0007',name:'Fixture Co.',type:'company'}]);
 await assert.rejects(collect([{id:1,code:'0007',label:'Fixture Co.',kind:2},{id:2,code:'0007',label:'Other Co.',kind:2}]),/MAPPING_INVALID/);
 const sql=readFileSync(new URL('../database/migrations/0001_crm_relational_foundation.sql',import.meta.url),'utf8');
 const database=new PGlite();
 try {
  await database.exec('CREATE SCHEMA crm;'+['contacts','schema_metadata','audit_logs'].map(table=>{
   const begin=sql.indexOf('CREATE TABLE crm."'+table+'" (');assert.ok(begin>=0);return sql.slice(begin,sql.indexOf('\n);',begin)+3);
  }).join('\n'));
  await database.query("INSERT INTO crm.schema_metadata(id,schema_version,supabase_compatible,updated_at) VALUES(1,'test',true,'initial')");
  const p=await planSepidarCustomers(database,rows);
  assert.equal(p.plan[0].action,'create');
  assert.equal((await database.query('SELECT id FROM crm.contacts')).rows.length,0);
  await assert.rejects(database.transaction(tx=>applySepidarCustomerPlan(tx,[{...rows[0],name:'Changed'}],p.digest,actor)),/PREVIEW_CHANGED/);
  assert.deepEqual(await database.transaction(tx=>applySepidarCustomerPlan(tx,rows,p.digest,actor)),{created:1,existing:0});
  assert.deepEqual((await database.query('SELECT name,type,accounting_code,portal_account_status FROM crm.contacts')).rows,
    [{name:'Fixture Co.',type:'company',accounting_code:'0007',portal_account_status:'not_created'}]);
  const rerun=await planSepidarCustomers(database,rows);
  assert.equal(rerun.plan[0].action,'existing');
  assert.deepEqual(await database.transaction(tx=>applySepidarCustomerPlan(tx,rows,rerun.digest,actor)),{created:0,existing:1});
  const conflictRows=[{...rows[0],externalId:'sepidar:other-test:1'}];
  const conflict=await planSepidarCustomers(database,conflictRows);
  assert.equal(conflict.plan[0].action,'conflict');
  await assert.rejects(database.transaction(tx=>applySepidarCustomerPlan(tx,conflictRows,conflict.digest,actor)),/REQUIRES_REVIEW/);
  assert.equal((await database.query('SELECT id FROM crm.contacts')).rows.length,1);
 } finally {await database.close();}
});

test('the single live CRM can enable read-only preview, but never persistence',()=>{
 const prod={CRM_RUNTIME_BACKEND:'postgres',DATA_BACKEND:'postgres',DATABASE_SCHEMA:'adopted',DATABASE_ENV:'production',NODE_ENV:'production'};
 assert.deepEqual(sepidarCustomerFeaturePolicy(prod),{allowPreview:false,allowApply:false});
 const policy=sepidarCustomerFeaturePolicy({...prod,CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',CRM_SEPIDAR_CUSTOMER_IMPORT:'1'});
 assert.deepEqual(policy,{allowPreview:true,allowApply:false});
 assert.doesNotThrow(()=>assertSepidarCustomerAction(policy,'preview'));
 assert.throws(()=>assertSepidarCustomerAction(policy,'apply'),/SEPIDAR_CUSTOMER_READ_ONLY/);
 assert.equal(sepidarCustomerFeaturePolicy({...prod,CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',CRM_PREVIEW_MODE:'1'}).allowPreview,false);
 assert.equal(sepidarCustomerFeaturePolicy({...prod,CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',DATA_BACKEND:'json'}).allowPreview,false);
 assert.deepEqual(sepidarCustomerFeaturePolicy({...prod,DATABASE_ENV:'test',NODE_ENV:'test',CRM_SEPIDAR_CUSTOMER_IMPORT:'1'}),{allowPreview:true,allowApply:true});
});
