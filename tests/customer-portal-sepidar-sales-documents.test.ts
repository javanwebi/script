import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCustomerPortalSepidarSalesDocuments } from '../server/db/customerPortalSepidarSalesDocumentsApi';

const authId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const identity={admin:false,staff:false,user:{authUserId:authId,dbRole:'client',active:true}} as any;
const sql={query:async(_sql:string,values?:unknown[])=>{assert.deepEqual(values,[authId]);return {rows:[{id:'cust-a'}]};}};
const env={CRM_PORTAL_API_BASE_URL:'https://crm.example.test',CRM_WEBSITE_API_KEY:'server-secret-never-in-browser'} as NodeJS.ProcessEnv;
const record={id:'sepidyar-v1:binding:invoices:123',externalDocumentId:'123',resource:'invoices',resourceLabel:'فاکتور رسمی',documentNumber:'F-123',documentDate:'2026-12-30',amount:1200,closed:true,items:[{id:'1',title:'تسمه B132',quantity:2}]};
const returnRecord={id:'sepidyar-v1:binding:returnedInvoices:124',externalDocumentId:'124',resource:'returnedInvoices',resourceLabel:'فاکتور برگشتی',documentNumber:'R-124',documentDate:'2026-12-31',amount:-300,closed:true,items:[{id:'2',title:'تسمه مرجوعی',quantity:-1}]};
const historicalQuote={id:'sepidyar-v1:binding:quotations:125',externalDocumentId:'125',resource:'quotations',resourceLabel:'پیش‌فاکتور تاریخی سپیدار',documentNumber:'P-125',documentDate:'2026-12-29',amount:450,closed:true,items:[{id:'3',title:'تسمه A80',quantity:1}]};

test('customer portal reads paginated Sepidar invoices and returns for the resolved CRM identity',async()=>{
  let called='';
  const result=await loadCustomerPortalSepidarSalesDocuments(identity,{page:2,pageSize:25},{sql,env,fetch:async(url,init)=>{
    called=String(url);
    assert.equal(init?.method,'GET');
    assert.equal(new Headers(init?.headers).get('x-api-key'),env.CRM_WEBSITE_API_KEY);
    return Response.json({ok:true,data:{customerKey:'crm:cust-a',status:'ok',records:[record,returnRecord,historicalQuote],total:77,page:2,pageSize:25,hasMore:true}});
  }});
  assert.equal(result.status,200);
  assert.deepEqual(result.body.records,[record,returnRecord,historicalQuote]);
  assert.equal(result.body.hasMore,true);
  assert.match(called,/crm%3Acust-a\/sepidar-sales-documents\?page=2&pageSize=25$/);
});

test('portal invoice proxy rejects mismatched identity and invalid warehouse sessions',async()=>{
  const mismatch=await loadCustomerPortalSepidarSalesDocuments(identity,{}, {sql,env,fetch:async()=>Response.json({ok:true,data:{customerKey:'crm:other',records:[record],total:1,page:1,pageSize:50,hasMore:false}})});
  assert.equal(mismatch.status,502);
  assert.equal(mismatch.body.code,'CUSTOMER_SEPIDAR_DOCUMENTS_RESPONSE_INVALID');
  let calls=0;
  const invalid=await loadCustomerPortalSepidarSalesDocuments({...identity,user:{...identity.user,dbRole:'warehouse_operator'}},{},{sql,env,fetch:async()=>{calls++;return Response.json({});}});
  assert.equal(invalid.status,403);
  assert.equal(calls,0);
});

test('missing or ambiguous Sepidar party links are returned as explicit safe states',async()=>{
  const missing=await loadCustomerPortalSepidarSalesDocuments(identity,{}, {sql,env,fetch:async()=>new Response(null,{status:404})});
  assert.equal(missing.status,200);
  assert.equal(missing.body.status,'not_linked');
  assert.deepEqual(missing.body.records,[]);
  const ambiguous=await loadCustomerPortalSepidarSalesDocuments(identity,{}, {sql,env,fetch:async()=>Response.json({ok:true,data:{customerKey:'crm:cust-a',status:'identity_unverified',records:[],total:0,page:1,pageSize:50,hasMore:false}})});
  assert.equal(ambiguous.status,200);
  assert.equal(ambiguous.body.status,'identity_unverified');
  assert.deepEqual(ambiguous.body.records,[]);
});

test('invalid page configuration is normalized and missing CRM configuration fails closed',async()=>{
  let called='';
  const result=await loadCustomerPortalSepidarSalesDocuments(identity,{page:-1,pageSize:999},{sql,env,fetch:async url=>{
    called=String(url);
    return Response.json({ok:true,data:{customerKey:'crm:cust-a',status:'ok',records:[record],total:1,page:1,pageSize:50,hasMore:false}});
  }});
  assert.equal(result.status,200);
  assert.match(called,/page=1&pageSize=50$/);
  let calls=0;
  const missing=await loadCustomerPortalSepidarSalesDocuments(identity,{}, {sql,env:{} as NodeJS.ProcessEnv,fetch:async()=>{calls++;return Response.json({});}});
  assert.equal(missing.status,503);
  assert.equal(calls,0);
});
