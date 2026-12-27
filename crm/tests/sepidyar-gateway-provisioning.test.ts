import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedSepidyarGatewayProvisioning } from '../server/sepidyarGatewayProvisioning.ts';
import { probeSepidyarGateway } from '../server/sepidyarGateway.ts';

const runtime={NODE_ENV:'production',CRM_RUNTIME_BACKEND:'postgres',DATA_BACKEND:'postgres',DATABASE_SCHEMA:'crm',DATABASE_ENV:'production'};
const config={version:1,enabled:true,origin:'https://gateway.example:8585',apiKeyHeader:'x-api-key'};
test('only explicit production-safe config provisions Gateway v1, separately from v101',()=>{
 const provision=approvedSepidyarGatewayProvisioning(runtime,config);
 assert.deepEqual(provision.status,{enabled:true,reason:'ready',origin:config.origin});
 assert.equal(provision.env?.CRM_SEPIDYAR_GATEWAY_PROTOCOL,'gateway-v1');
 assert.equal(provision.env?.CRM_SEPIDAR_CUSTOMER_PROTOCOL,undefined);
 assert.equal(approvedSepidyarGatewayProvisioning({...runtime,CRM_PREVIEW_MODE:'1'},config).status.reason,'runtime-disabled');
 assert.equal(approvedSepidyarGatewayProvisioning({...runtime,DATABASE_SCHEMA:'other'},config).env,null);
 assert.equal(approvedSepidyarGatewayProvisioning(runtime,undefined).status.reason,'not-configured');
});
test('only the exact temporary Sepidar HTTP origin is allowed; other HTTP targets remain blocked',()=>{
 for(const bad of [{origin:'http://78.39.83.110:8585'},{origin:'http://gateway.example:8585'},{origin:'https://gateway.example/path'},{apiKeyHeader:'Authorization'},{loginToken:'test'},{enabled:false}]){
   const provision=approvedSepidyarGatewayProvisioning(runtime,{...config,...bad});
   assert.equal(provision.status.enabled,false);
   assert.equal(provision.env,null);
 }
 const temporary=approvedSepidyarGatewayProvisioning(runtime,{...config,origin:'http://78.39.83.109:8585'});
 assert.equal(temporary.status.enabled,true);
 assert.equal(temporary.env?.CRM_SEPIDYAR_GATEWAY_ORIGIN,'http://78.39.83.109:8585');
});
test('approved credentials travel only to the configured HTTPS path and no row data is returned',async()=>{
 const provision=approvedSepidyarGatewayProvisioning(runtime,config);
 const result=await probeSepidyarGateway(provision.env!,'customers',{loginToken:'test.jwt.token',apiKey:'example'},async(url,init)=>{
   assert.equal(String(url),config.origin+'/api/v1/Party/Get');
   assert.equal(init?.method,'POST');
   assert.equal(init?.redirect,'manual');
   return Response.json({object:[{name:'not returned'}]});
 });
 assert.deepEqual(result,{resource:'customers',responseShape:'object',itemCount:1});
});

test('temporary HTTP is restricted to the exact Sepidar endpoint',async()=>{
 const origin='http://78.39.83.109:8585';
 const provision=approvedSepidyarGatewayProvisioning(runtime,{...config,origin});
 const result=await probeSepidyarGateway(provision.env!,'customers',{loginToken:'test.jwt.token',apiKey:'example'},async(url,init)=>{
   assert.equal(String(url),origin+'/api/v1/Party/Get');
   assert.equal(init?.redirect,'manual');
   return Response.json({object:[]});
 });
 assert.equal(result.itemCount,0);
});
