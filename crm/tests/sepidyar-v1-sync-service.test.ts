import test from 'node:test';
import assert from 'node:assert/strict';
import {configureSepidyarV1Sync,SepidyarV1SyncServiceError} from '../server/sepidyarV1SyncService.ts';

const env={CRM_SEPIDYAR_V1_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64')} as NodeJS.ProcessEnv;

test('stores only AES-GCM ciphertext and the selected V1 resource allowlist',async()=>{
 let captured:unknown[]|undefined;
 const client={query:async(_sql:string,values:unknown[]=[])=>(captured=values,{rows:[{generation:'1'}],rowCount:1})};
 const result=await configureSepidyarV1Sync(client,{
  origin:'https://10.8.0.2:8443',username:'operator-login',password:'private-password',
  resources:['customers','products','stockSummary','warehouses']
 },env);
 assert.equal(result.generation,1);
 assert.equal(result.resources.length,4);
 const ciphertext=String(captured?.[3]);
 assert.ok(ciphertext.startsWith('v1.'));
 assert.ok(!ciphertext.includes('operator-login'));
 assert.ok(!ciphertext.includes('private-password'));
 assert.equal(captured?.[2] instanceof Array,true);
});

test('rejects plaintext gateway origins before writing configuration',async()=>{
 let calls=0;
 const client={query:async()=>{calls++;return {rows:[]};}};
 await assert.rejects(configureSepidyarV1Sync(client,{
  origin:'http://78.39.83.109:8585',username:'operator',password:'secret',resources:['customers']
 },env),(error:unknown)=>error instanceof SepidyarV1SyncServiceError&&error.code==='SEPIDYAR_V1_ORIGIN_NOT_ALLOWED');
 assert.equal(calls,0);
});

test('rejects unverified or duplicate resource selections',async()=>{
 let calls=0;
 const client={query:async()=>{calls++;return {rows:[]};}};
 const invalidSelections=[
  [[], 'SEPIDYAR_V1_SELECTION_INVALID'],
  [['prices'], 'SEPIDYAR_V1_SELECTION_INVALID'],
  [['customers','customers'], 'SEPIDYAR_V1_SELECTION_INVALID'],
  [['stockSummary'], 'SEPIDYAR_V1_DEPENDENCY_REQUIRED'],
  [['products','stockSummary'], 'SEPIDYAR_V1_DEPENDENCY_REQUIRED'],
  [['customers','products','stockSummary','warehouses','extra'], 'SEPIDYAR_V1_SELECTION_INVALID']
 ] as const;
 for(const [resources,code] of invalidSelections){
  await assert.rejects(configureSepidyarV1Sync(client,{
   origin:'https://gateway.example.test',username:'operator',password:'secret',resources:[...resources]
  },env),{code});
 }
 assert.equal(calls,0);
});

test('requires a 32-byte server-side encryption key',async()=>{
 const client={query:async()=>({rows:[]})};
 await assert.rejects(configureSepidyarV1Sync(client,{
  origin:'https://gateway.example.test',username:'operator',password:'secret',resources:['customers']
 },{} as NodeJS.ProcessEnv),{code:'SEPIDYAR_V1_ENCRYPTION_KEY_REQUIRED'});
});


test('normalizes a trailing slash on the secure gateway origin before storage',async()=>{
 let captured:unknown[]|undefined;
 const client={query:async(_sql:string,values:unknown[]=[])=>(captured=values,{rows:[{generation:'2'}],rowCount:1})};
 await configureSepidyarV1Sync(client,{
  origin:'https://gateway.example.test/',username:'operator',password:'secret',resources:['customers']
 },env);
 assert.equal(captured?.[1],'https://gateway.example.test');
});
