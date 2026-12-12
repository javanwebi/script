import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertCanonicalLinkIdentity, classifyExistingLink, validateCanonicalLinkInput, verifyCanonicalCustomerLink, CanonicalLinkError, createCanonicalCustomerLinksRouter } from '../server/routes/canonicalCustomerLinksRoutes.ts';
import type { SqlClient } from '../../server/db/connection.ts';
import express from 'express';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

const customer = {id:'crm:customer-1',user_id:null};
const contact = {id:'cnt-1',source_system:'sanatpish',external_id:customer.id,portal_account_portal_user_id:null};
const input={websiteCustomerKey:customer.id,contactId:contact.id};
const actor={id:'staff-1',fullName:'CI Manager'};
const verified={contact_id:contact.id,website_customer_key:customer.id,link_status:'verified'};
const hasCode=(code:string)=>(e:unknown)=>e instanceof CanonicalLinkError && e.code===code;

test('only exact unique stable identity may link; no phone/name/raw ID guess',()=>{
  assert.doesNotThrow(()=>assertCanonicalLinkIdentity(customer,contact,1));
  assert.throws(()=>assertCanonicalLinkIdentity(customer,{...contact,external_id:'customer-1'},1),hasCode('CRM_CANONICAL_IDENTITY_UNVERIFIED'));
  assert.throws(()=>assertCanonicalLinkIdentity(customer,{...contact,source_system:'crm'},1),hasCode('CRM_CANONICAL_IDENTITY_UNVERIFIED'));
  assert.throws(()=>assertCanonicalLinkIdentity(customer,contact,2),hasCode('CRM_CANONICAL_IDENTITY_UNVERIFIED'));
  assert.throws(()=>assertCanonicalLinkIdentity(customer,{...contact,portal_account_portal_user_id:'another-user'},1),hasCode('CRM_CANONICAL_AUTH_MISMATCH'));
});
test('input and link states fail closed',()=>{
  assert.deepEqual(validateCanonicalLinkInput(input),input);
  for(const invalid of [null,[],{...input,approvedB2B:true},{...input,websiteCustomerKey:'profile:bad'},{...input,contactId:'a b'}])
    assert.throws(()=>validateCanonicalLinkInput(invalid),hasCode('CRM_CANONICAL_BAD_INPUT'));
  assert.equal(classifyExistingLink([],customer.id,contact.id),'new');
  assert.equal(classifyExistingLink([verified],customer.id,contact.id),'verified');
  for(const link of [{...verified,link_status:'suspended'},{...verified,contact_id:'other'},{...verified,website_customer_key:'crm:other'}])
    assert.throws(()=>classifyExistingLink([link],customer.id,contact.id),hasCode('CRM_CANONICAL_LINK_CONFLICT'));
});
function fixture(options:{links?:unknown[];candidates?:number;missing?:boolean}={}){
  const queries:{sql:string;values:unknown[]|undefined}[]=[];
  const client={query:async(sql:string,values?:unknown[])=>{
    queries.push({sql,values});
    if(sql.includes('schema_metadata')&&sql.startsWith('SELECT'))return {rows:[{id:1}],rowCount:1};
    if(sql.startsWith('SELECT id,user_id'))return {rows:options.missing?[]:[customer]};
    if(sql.startsWith('SELECT id,source_system'))return {rows:[contact]};
    if(sql.includes('count(*)::int AS n'))return {rows:[{n:options.candidates??1}]};
    if(sql.startsWith('SELECT contact_id'))return {rows:options.links??[]};
    return {rows:[],rowCount:1};
  }} as unknown as SqlClient;
  return {client,queries};
}
test('link uses transaction lock, writes link and audit only, repeated request writes nothing',async()=>{
  const f=fixture();
  const result=await verifyCanonicalCustomerLink(f.client,input,actor);
  assert.equal(result.created,true);
  assert.match(f.queries[0].sql,/SERIALIZABLE/);
  assert.match(f.queries[1].sql,/sanatpish:crm_runtime_write/);
  const writes=f.queries.filter(q=>/^(INSERT|UPDATE|DELETE)/.test(q.sql));
  assert.equal(writes.length,3);
  assert.match(writes[0].sql,/INSERT INTO crm.website_customer_links/);
  assert.deepEqual(writes[0].values,[contact.id,customer.id]);
  assert.match(writes[1].sql,/INSERT INTO crm.audit_logs/);
  assert.match(writes[2].sql,/UPDATE crm.schema_metadata/);
  const again=fixture({links:[verified]});
  assert.equal((await verifyCanonicalCustomerLink(again.client,input,actor)).created,false);
  assert.ok(!again.queries.some(q=>/^(INSERT|UPDATE|DELETE)/.test(q.sql)));
});
test('missing customer and duplicate candidate refuse before writes',async()=>{
  for(const [options,code] of [[{missing:true},'CRM_CANONICAL_CUSTOMER_NOT_FOUND'],[{candidates:2},'CRM_CANONICAL_IDENTITY_UNVERIFIED']] as const){
    const f=fixture(options);
    await assert.rejects(verifyCanonicalCustomerLink(f.client,input,actor),hasCode(code));
    assert.ok(!f.queries.some(q=>/^(INSERT|UPDATE|DELETE)/.test(q.sql)));
  }
});
test('non-manager cannot read reconciliation or create links',async()=>{
  const app=express();
  app.use(express.json());
  app.use(createCanonicalCustomerLinksRouter((req,_res,next)=>{
    req.staffAuth={isSuperAdmin:false} as any;next();
  }));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
    for(const [method,path] of [['GET','/api/crm/canonical-customers'],['GET','/api/crm/canonical-customers/reconciliation'],['POST','/api/crm/canonical-customers/links'],['POST','/api/crm/canonical-customers/dossiers']]){
      const res=await fetch(base+path,{method,headers:{'content-type':'application/json'},...(method==='POST'?{body:JSON.stringify(input)}:{})});
      assert.equal(res.status,403);
    }
  }finally{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
});
