import test from 'node:test';
import assert from 'node:assert/strict';
import {probeSepidyarGateway, readSepidyarGatewayConfig} from '../server/sepidyarGateway.ts';

const env = {CRM_SEPIDYAR_GATEWAY_PROBE:'1',CRM_SEPIDYAR_GATEWAY_ORIGIN:'https://gateway.example:8585',
  CRM_SEPIDYAR_GATEWAY_PROTOCOL:'gateway-v1',CRM_SEPIDYAR_GATEWAY_KEY_HEADER:'x-api-key'};
const credentials = {loginToken:'test.jwt.token',apiKey:'test-key'};
const mock = (fn:(url:URL,init:RequestInit)=>Response|Promise<Response>) =>
  ((url:URL,init:RequestInit)=>Promise.resolve(fn(url,init))) as typeof fetch;
test('exact v1 POST read allowlist, fixed origin, preissued token and bounded body',async()=>{
  for (const [resource,path] of Object.entries({customers:'Party',products:'Item',prices:'PriceNoteItem',stock:'ItemStockSummary',warehouses:'Stock'})) {
    const out=await probeSepidyarGateway(env,resource,credentials,mock((url,init)=>{
      assert.equal(url.href,'https://gateway.example:8585/api/v1/'+path+'/Get');
      assert.equal(init.method,'POST');
      assert.equal(init.redirect,'manual');
      const headers=new Headers(init.headers);
      assert.equal(headers.get('Authorization'),'Bearer test.jwt.token');
      assert.equal(headers.get('x-api-key'),'test-key');
      assert.equal(JSON.parse(String(init.body)).take,10);
      return Response.json({object:[{secret:'must-not-return'}]});
    }));
    assert.deepEqual(out,{resource,responseShape:'object',itemCount:1});
  }
});
test('legacy uses only paginated documented customer read and body token',async()=>{
  const legacy={...env,CRM_SEPIDYAR_GATEWAY_PROTOCOL:'legacy'};
  const out=await probeSepidyarGateway(legacy,'customers',{...credentials,loginToken:'opaque+/='},mock((url,init)=>{
    assert.equal(url.pathname,'/api/GetPartyPartyPhonePartyAddress');
    assert.equal(new Headers(init.headers).has('Authorization'),false);
    assert.deepEqual(JSON.parse(String(init.body)),{entites:'',search:'',token:'opaque+/='});
    return Response.json({isOk:true,object:[]});
  }));
  assert.equal(out.itemCount,0);
  await assert.rejects(probeSepidyarGateway(legacy,'products',credentials),/NOT_ALLOWED/);
});
test('disabled, malformed origin and unapproved header fail closed',async()=>{
  assert.equal(readSepidyarGatewayConfig({}),null);
  for (const origin of ['http://gateway.example','http://78.39.83.110:8585','https://gateway.example/path','https://u:p@gateway.example','https://gateway.example/?x=1'])
    assert.throws(()=>readSepidyarGatewayConfig({...env,CRM_SEPIDYAR_GATEWAY_ORIGIN:origin}),/CONFIG_INVALID/);
  assert.throws(()=>readSepidyarGatewayConfig({...env,CRM_SEPIDYAR_GATEWAY_KEY_HEADER:'Authorization'}),/CONFIG_INVALID/);
});
test('no arbitrary resource, write, prototype or URL; no network call',async()=>{
  for (const resource of ['__proto__','constructor','https://other.example','/api/v1/Party/Save','proformas','invoices']) {
    await assert.rejects(probeSepidyarGateway(env,resource,credentials,mock(()=>{throw Error('unexpected network')})),/NOT_ALLOWED/);
  }
});
test('rejects header injection without assuming a specific token serialization',async()=>{
  for (const bad of [{loginToken:'abc\r\nInjected: yes'}, {apiKey:'a\r\nb'}])
    await assert.rejects(probeSepidyarGateway(env,'customers',{...credentials,...bad}),/CREDENTIALS_INVALID/);
});
test('HTTP rejection, redirect, application failure, malformed JSON and bounded response',async()=>{
  const cases:[Response,RegExp][]=[
    [new Response('',{status:401}),/ACCESS_REJECTED/],
    [new Response('',{status:302,headers:{Location:'https://other.example'}}),/HTTP_FAILED/],
    [Response.json({isOk:false,errorMessage:'sensitive'}),/RESPONSE_REJECTED/],
    [new Response('<html>bad</html>'),/TRANSPORT_OR_FORMAT_FAILED/],
    [new Response('x'.repeat(1024*1024+1)),/RESPONSE_TOO_LARGE/],
  ];
  for (const [response,expected] of cases)
    await assert.rejects(probeSepidyarGateway(env,'customers',credentials,mock(()=>response)),expected);
});
test('legacy requires explicit positive envelope and array',async()=>{
  const legacy={...env,CRM_SEPIDYAR_GATEWAY_PROTOCOL:'legacy'};
  await assert.rejects(probeSepidyarGateway(legacy,'customers',credentials,mock(()=>Response.json({}))),/RESPONSE_INVALID/);
});

test('only the exact temporary Sepidar HTTP origin is accepted',async()=>{
 const temporary={...env,CRM_SEPIDYAR_GATEWAY_ORIGIN:'http://78.39.83.109:8585'};
 const cfg=readSepidyarGatewayConfig(temporary);
 assert.equal(cfg?.origin,'http://78.39.83.109:8585');
 const out=await probeSepidyarGateway(temporary,'customers',credentials,mock((url,init)=>{
   assert.equal(url.href,'http://78.39.83.109:8585/api/v1/Party/Get');
   assert.equal(init.redirect,'manual');
   return Response.json({object:[]});
 }));
 assert.equal(out.itemCount,0);
});
