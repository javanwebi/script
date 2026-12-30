import test from 'node:test';
import assert from 'node:assert/strict';
import type { SepidyarParty } from '../server/sepidyarLoginClient.ts';
import { applySepidyarContactSync, planSepidyarContactSync } from '../server/sepidyarContactSync.ts';

function party(overrides:Partial<SepidyarParty>={}):SepidyarParty {
  return {partyId:123,code:'C-123',name:'Ali',lastName:'Test',phone:'09120000000',address:'Yazd',
    zipCode:'891',maximumCredit:250000,isCustomer:true,partyType:'Person',title:null,email:'a@example.test',
    economicCode:null,identificationCode:'ID-123',cityTitle:'Yazd',provinceTitle:'Yazd',...overrides};
}
function fakeSql(selectRows:any[]=[]){
  const calls:Array<{sql:string;values:unknown[]}>=[];
  return {calls,query:async(sql:string,values:unknown[]=[]):Promise<{rows:any[];rowCount:number}>=>{
    calls.push({sql,values});
    if(sql.includes('SELECT id,source_system,external_id,accounting_code'))return {rows:selectRows,rowCount:selectRows.length};
    return {rows:[],rowCount:1};
  }};
}
test('plans a new Sepidyar party without touching CRM data',async()=>{
  const db=fakeSql();
  const plan=await planSepidyarContactSync(db,[party()],'http://78.39.83.109:8585','sync-user');
  assert.equal(plan.create,1);assert.equal(plan.update,0);assert.equal(plan.conflict,0);
  assert.match(plan.rows[0].externalId,/^sepidyar:[a-f0-9]{64}:123$/);
  assert.equal(db.calls.length,1);
});
test('plans an update for an exact previously imported Sepidyar-owned external identity',async()=>{
  const preview=await planSepidyarContactSync(fakeSql(),[party()],'https://sepidyar.example.test','sync-user');
  const db=fakeSql([{id:'cnt-existing',source_system:'sepidyar_v1',external_id:preview.rows[0].externalId,accounting_code:'C-123'}]);
  const plan=await planSepidyarContactSync(db,[party()],'https://sepidyar.example.test','sync-user');
  assert.equal(plan.update,1);assert.equal(plan.conflict,0);
});
test('does not adopt a manual contact with a matching accounting code',async()=>{
  const db=fakeSql([{id:'cnt-manual',source_system:'crm',external_id:null,accounting_code:'C-123'}]);
  const plan=await planSepidyarContactSync(db,[party()],'https://sepidyar.example.test','sync-user');
  assert.equal(plan.conflict,1);
  assert.equal(plan.rows[0].reason,'accounting_code_already_in_use');
});
test('applies new records transactionally using only permitted source_system and preserves no guessed price list',async()=>{
  const db=fakeSql();
  const plan=await planSepidyarContactSync(db,[party()],'https://sepidyar.example.test','sync-user');
  const result=await applySepidyarContactSync(db,[party()],'https://sepidyar.example.test','sync-user',plan.digest);
  assert.deepEqual(result.created,1);assert.equal(result.updated,0);
  const insert=db.calls.find(x=>x.sql.includes('INSERT INTO crm.contacts'));
  assert.ok(insert);
  assert.match(insert.sql,/'sepidyar_v1'/);
  assert.match(insert.sql,/NULL,'E'/);
  assert.equal(insert.values[7],'C-123');
  assert.equal(insert.values[12],250000);
});
test('refuses to apply if the preview digest changed',async()=>{
  const db=fakeSql();
  await assert.rejects(applySepidyarContactSync(db,[party()],'https://sepidyar.example.test','sync-user','wrong'),/SEPIDYAR_IMPORT_PLAN_CHANGED/);
  assert.equal(db.calls.some(x=>x.sql.includes('INSERT INTO crm.contacts')),false);
});


test('maps Sepidyar numeric party types from the verified live contract',async()=>{
  const person=await planSepidyarContactSync(fakeSql(),[party({partyType:'1'})],'https://sepidyar.example.test','sync-user');
  const company=await planSepidyarContactSync(fakeSql(),[party({partyId:124,code:'C-124',name:'Example Co',lastName:'',partyType:'2',title:'Example Co'})],'https://sepidyar.example.test','sync-user');
  assert.equal(person.create,1);
  assert.equal(company.create,1);
  await assert.rejects(planSepidyarContactSync(fakeSql(),[party({partyType:'3'})],'https://sepidyar.example.test','sync-user'),/SEPIDYAR_IMPORT_UNKNOWN_PARTY_TYPE/);
});

test('rejects unknown customer type and changed source profile',async()=>{
  const db=fakeSql();
  await assert.rejects(planSepidyarContactSync(db,[party({partyType:'unknown'})],'https://sepidyar.example.test','sync-user'),/SEPIDYAR_IMPORT_UNKNOWN_PARTY_TYPE/);
  const original=await planSepidyarContactSync(db,[party()],'https://sepidyar.example.test','sync-user');
  await assert.rejects(applySepidyarContactSync(db,[party({phone:'09999999999'})],'https://sepidyar.example.test','sync-user',original.digest),/SEPIDYAR_IMPORT_PLAN_CHANGED/);
});


test('updates source-owned fields on an existing Sepidyar contact without touching CRM-managed commercial fields',async()=>{
 const preview=await planSepidyarContactSync(fakeSql(),[party()],'https://sepidyar.example.test','sync-user');
 const db=fakeSql([{id:'cnt-existing',source_system:'sepidyar_v1',external_id:preview.rows[0].externalId,accounting_code:'C-123'}]);
 const changed=party({name:'Updated Name',phone:'09990000000',maximumCredit:900000,address:'Updated address'});
 const plan=await planSepidyarContactSync(db,[changed],'https://sepidyar.example.test','sync-user');
 assert.equal(plan.update,1);
 const result=await applySepidyarContactSync(db,[changed],'https://sepidyar.example.test','sync-user',plan.digest);
 assert.equal(result.updated,1);
 const update=db.calls.find(x=>x.sql.includes('UPDATE crm.contacts SET'));
 assert.ok(update);
 assert.match(update.sql,/payment_profile_credit_limit/);
 assert.doesNotMatch(update.sql,/price_list_id|grade_code|owner=|portal_account/);
 assert.equal(update.values[1],'Updated Name Test');
 assert.equal(update.values[4],'09990000000');
});

test('automatic repeat import preserves existing contact and avoids revision churn',async()=>{
  const origin='https://sepidyar.example.test',username='sync-user';
  const preview=await planSepidyarContactSync(fakeSql(),[party()],origin,username);
  const db=fakeSql([{id:'cnt-existing',source_system:'sepidyar_v1',external_id:preview.rows[0].externalId,accounting_code:'C-123'}]);
  const result=await applySepidyarContactSync(db,[party({phone:'09999999999'})],origin,username,undefined,{preserveExisting:true});
  assert.equal(result.created,0);
  assert.equal(result.updated,0);
  assert.equal(result.total,1);
  assert.equal(db.calls.some(x=>/UPDATE crm\.(contacts|schema_metadata)|INSERT INTO crm\.contacts/.test(x.sql)),false);
});

test('bulk identity planning uses one database lookup for 300 source parties',async()=>{
  const origin='https://sepidyar.example.test',username='sync-user';
  const parties=Array.from({length:300},(_,i)=>party({partyId:i+1,code:'C-'+(i+1)}));
  const preview=await planSepidyarContactSync(fakeSql(),parties,origin,username);
  const db=fakeSql([
    {id:'existing',source_system:'sepidyar_v1',external_id:preview.rows[0].externalId,accounting_code:'C-1'},
    {id:'manual',source_system:'crm',external_id:null,accounting_code:'C-2'}
  ]);
  const plan=await planSepidyarContactSync(db,parties,origin,username);
  assert.equal(db.calls.length,1);
  assert.equal(plan.update,1);
  assert.equal(plan.conflict,1);
  assert.equal(plan.create,298);
});

test('automatic source changes use previous verified values as compare-and-set guards',async()=>{
  const origin='https://sepidyar.example.test',username='sync-user';
  const previous=party();
  const next=party({name:'New name',phone:'09999999999'});
  const preview=await planSepidyarContactSync(fakeSql(),[next],origin,username);
  const db=fakeSql([{id:'cnt-existing',source_system:'sepidyar_v1',external_id:preview.rows[0].externalId,accounting_code:'C-123'}]);
  const result=await applySepidyarContactSync(db,[next],origin,username,undefined,{preserveExisting:true,previousSourceRows:[previous]});
  assert.equal(result.updated,1);
  const update=db.calls.find(x=>x.sql.includes('UPDATE crm.contacts SET'));
  assert.ok(update);
  assert.match(update.sql,/name=CASE WHEN name IS NOT DISTINCT FROM \$4 THEN \$5 ELSE name END/);
  assert.match(update.sql,/phone=CASE WHEN phone IS NOT DISTINCT FROM \$6 THEN \$7 ELSE phone END/);
  assert.doesNotMatch(update.sql,/grade_code|owner=|price_list_id|description=|email=/);
  assert.deepEqual(update.values.slice(3),['Ali Test','New name Test','09120000000','09999999999']);
});
