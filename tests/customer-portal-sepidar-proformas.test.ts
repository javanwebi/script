import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCustomerPortalSepidarProformas, markCustomerPortalSepidarProformaViewed, submitCustomerPortalSepidarProformaAction, issueCustomerPortalRealtimeTicket } from '../server/db/customerPortalSepidarProformasApi';

const authId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const identity={admin:false,staff:false,user:{authUserId:authId,dbRole:'client',active:true}} as any;
const sql={query:async(_sql:string,values?:unknown[])=>{assert.deepEqual(values,[authId]);return {rows:[{id:'cust-a'}]};}};
const env={CRM_PORTAL_API_BASE_URL:'https://crm.example.test',CRM_WEBSITE_API_KEY:'server-secret-never-in-browser'} as NodeJS.ProcessEnv;
const record={id:'sepidyar-v1:binding:123',externalDocumentId:'123',documentNumber:'P-123',status:'sent',items:[{id:'1',title:'تسمه B132',quantity:2}]};

test('customer portal reads only published Sepidyar quotations for the resolved CRM identity',async()=>{
  let called='';
  const result=await loadCustomerPortalSepidarProformas(identity,{sql,env,fetch:async(url,init)=>{
    called=String(url);
    assert.equal(init?.method,'GET');
    assert.equal(new Headers(init?.headers).get('x-api-key'),env.CRM_WEBSITE_API_KEY);
    return Response.json({ok:true,data:{customerKey:'crm:cust-a',records:[record],total:1}});
  }});
  assert.equal(result.status,200);
  assert.deepEqual(result.body.records,[record]);
  assert.match(called,/crm%3Acust-a\/sepidar-proformas$/);
});

test('portal quotation proxy rejects identity mismatches and invalid customer sessions',async()=>{
  const mismatch=await loadCustomerPortalSepidarProformas(identity,{sql,env,fetch:async()=>Response.json({ok:true,data:{customerKey:'crm:other',records:[record],total:1}})});
  assert.equal(mismatch.status,502);
  assert.equal(mismatch.body.code,'CUSTOMER_SEPIDAR_PROFORMAS_RESPONSE_INVALID');
  let calls=0;
  const invalid=await loadCustomerPortalSepidarProformas({...identity,user:{...identity.user,dbRole:'warehouse_operator'}},{sql,env,fetch:async()=>{calls++;return Response.json({});}});
  assert.equal(invalid.status,403);
  assert.equal(calls,0);
});

test('opening one quotation records a view receipt for that document only',async()=>{
  let called='';
  const result=await markCustomerPortalSepidarProformaViewed(identity,{externalDocumentId:'123'},{
    sql,env,fetch:async(url,init)=>{
      called=String(url);
      assert.equal(init?.method,'POST');
      assert.equal(String(init?.body),'{}');
      return Response.json({ok:true,data:{status:'viewed',deduplicated:false}});
    }
  });
  assert.equal(result.status,200);
  assert.equal(result.body.status,'viewed');
  assert.match(called,/crm%3Acust-a\/sepidar-proformas\/123\/viewed$/);
});

test('customer decision is proxied with the signed-in customer identity and bounded note',async()=>{
  let payload:any;let called='';
  const result=await submitCustomerPortalSepidarProformaAction(identity,{externalDocumentId:'123',decision:'revise',note:'لطفاً تعداد اصلاح شود.'},{
    sql,env,fetch:async(url,init)=>{
      called=String(url);payload=JSON.parse(String(init?.body||'{}'));
      assert.equal(init?.method,'POST');
      assert.equal(new Headers(init?.headers).get('x-api-key'),env.CRM_WEBSITE_API_KEY);
      return Response.json({ok:true,data:{status:'revision_requested'}});
    }
  });
  assert.equal(result.status,200);
  assert.equal(result.body.success,true);
  assert.deepEqual(payload,{action:'revise',note:'لطفاً تعداد اصلاح شود.'});
  assert.match(called,/crm%3Acust-a\/sepidar-proformas\/123\/action$/);
});

test('reject and revision decisions require an auditable reason before proxying',async()=>{
  let calls=0;
  for(const decision of ['reject','revise']){
    const invalid=await submitCustomerPortalSepidarProformaAction(identity,{externalDocumentId:'123',decision,note:'   '},{sql,env,fetch:async()=>{calls++;return Response.json({});}});
    assert.equal(invalid.status,400);
    assert.equal(invalid.body.code,'SEPIDAR_PROFORMA_ACTION_INVALID');
  }
  assert.equal(calls,0);
});

test('invalid document identifiers and missing CRM configuration fail closed',async()=>{
  let calls=0;
  const invalid=await submitCustomerPortalSepidarProformaAction(identity,{externalDocumentId:'../123',decision:'approve'},{sql,env,fetch:async()=>{calls++;return Response.json({});}});
  assert.equal(invalid.status,400);
  const missing=await loadCustomerPortalSepidarProformas(identity,{sql,env:{} as NodeJS.ProcessEnv,fetch:async()=>{calls++;return Response.json({});}});
  assert.equal(missing.status,503);
  assert.equal(calls,0);
});

test('customer realtime ticket is issued only for the authenticated portal identity and never exposes the API key',async()=>{
  let called='';let sentHeaders:Headers|undefined;
  const result=await issueCustomerPortalRealtimeTicket(identity,{sql,env,fetch:async(url,init)=>{
    called=String(url);sentHeaders=new Headers(init?.headers);assert.equal(init?.method,'POST');
    return Response.json({ok:true,ticket:'wsp-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',expiresInMs:300000});
  }});
  assert.equal(result.status,200);assert.equal(result.body.success,true);
  assert.equal(sentHeaders?.get('x-api-key'),env.CRM_WEBSITE_API_KEY);
  assert.match(called,/crm%3Acust-a\/realtime-ticket$/);
  assert.equal(JSON.stringify(result.body).includes(String(env.CRM_WEBSITE_API_KEY)),false);
});
test('customer realtime ticket proxy fails closed on invalid portal role and malformed CRM ticket',async()=>{
  let calls=0;
  const invalid=await issueCustomerPortalRealtimeTicket({...identity,user:{...identity.user,dbRole:'warehouse_operator'}},{sql,env,fetch:async()=>{calls++;return Response.json({});}});
  assert.equal(invalid.status,403);
  const malformed=await issueCustomerPortalRealtimeTicket(identity,{sql,env,fetch:async()=>Response.json({ok:true,ticket:'staff-session-token',expiresInMs:300000})});
  assert.equal(malformed.status,502);assert.equal(calls,0);
});
