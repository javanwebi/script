/**
 * Standalone diagnostics. Run on the trusted CRM server, using the existing
 * operator-approved credential file or the encrypted, live CRM sync configuration.
 * The database connection is forced read-only. No application or data writes.
 * Documents remain disabled unless the vendor has confirmed read-only semantics.
 * Usage: node probe-sepidyar-v1-remaining.mjs [--configured-db] [--confirm-document-reads]
 */
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import path from 'node:path';

const ORIGIN = 'http://78.39.83.109:8585';
const LIMIT = 2 * 1024 * 1024;
const CONFIRM = '--confirm-document-reads';
const names = ['Grouping','PriceNoteItem','Quotation','Invoice','ReturnedInvoice'];
const safePaths = new Set(['/swagger/v1/swagger.json','/api/auth/Authentication/Login',
  ...['Item','SaleType',...names].map(name=>'/api/v1/'+name+'/Get')]);
const kind = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
function shape(value, depth=0) {
  if (depth >= 7) return kind(value);
  if (Array.isArray(value)) return {count:value.length, sample:value.length?shape(value[0],depth+1):null};
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).filter(([k])=>/^[A-Za-z_][A-Za-z0-9_]{0,80}$/.test(k)).slice(0,100).map(([k,v])=>[k,shape(v,depth+1)]));
  return kind(value);
}
function getToken(value,depth=0) {
  if (!value || typeof value!=='object' || depth>5) return null;
  for (const k of ['token','accessToken','access_token','jwt','bearerToken'])
    if(typeof value[k]==='string'&&value[k].length>=20&&value[k].length<=8192) return value[k];
  for (const k of ['data','result','payload','authentication']) {
    const token=getToken(value[k],depth+1); if(token) return token;
  }
  return null;
}
async function boundedJson(response) {
  if(!response.body) return null;
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let length=0, text='';
  try {
    for(;;) {
      const part=await reader.read();
      if(part.done) break;
      length+=part.value.byteLength;
      if(length>LIMIT) throw Error('RESPONSE_TOO_LARGE');
      text+=decoder.decode(part.value,{stream:true});
    }
    text+=decoder.decode();
    try{return JSON.parse(text);}catch{return null;}
  } finally {await reader.cancel().catch(()=>{});}
}
function requestSchema(spec,name) {
  const operation=spec?.paths?.['/api/v1/'+name+'/Get']?.post;
  const root=operation?.requestBody?.content?.['application/json']?.schema;
  const properties={},required=new Set(),visited=new Set();
  function visit(schema,depth=0){
    if(!schema||typeof schema!=='object'||depth>12||visited.has(schema))return;
    visited.add(schema);
    if(typeof schema.$ref==='string'&&schema.$ref.startsWith('#/components/schemas/'))
      visit(spec?.components?.schemas?.[schema.$ref.split('/').pop()],depth+1);
    if(Array.isArray(schema.allOf))for(const parent of schema.allOf)visit(parent,depth+1);
    if(schema.properties&&typeof schema.properties==='object')Object.assign(properties,schema.properties);
    if(Array.isArray(schema.required))for(const key of schema.required)if(typeof key==='string')required.add(key);
  }
  visit(root);
  return {properties,required:[...required]};
}
function requestBody(schema,extra={}) {
  if(!Object.hasOwn(schema.properties,'take')||!Object.hasOwn(schema.properties,'skip')) return null;
  const body={take:1,skip:0};
  for(const [k,v] of Object.entries(extra))
    if(Object.hasOwn(schema.properties,k)&&Number.isSafeInteger(v)&&v>0) body[k]=v;
  if(schema.required.some(k=>!Object.hasOwn(body,k))) return null;
  return body;
}
async function inspect(credentials,request=fetch,allowDocuments=false,report=console.log) {
  if(credentials.origin?.replace(/\/$/,'')!==ORIGIN||
    typeof credentials.username!=='string'||!credentials.username||
    typeof credentials.password!=='string'||!credentials.password) throw Error('INVALID_CREDENTIAL_SOURCE');
  let token=null;
  const call=async(path,body)=>{
    if(!safePaths.has(path)) throw Error('PATH_NOT_ALLOWED');
    if(body&&Object.keys(body).some(k=>/autoCreate|save|delete|generate/i.test(k))) throw Error('SIDE_EFFECT_FIELD_FORBIDDEN');
    const headers=body?{'Content-Type':'application/json'}:{};
    if(token&&path!=='/api/auth/Authentication/Login') headers.Authorization='Bearer '+token;
    const resp=await request(ORIGIN+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(15000)});
    return {http:resp.status,body:await boundedJson(resp)};
  };
  const schemaResponse=await call('/swagger/v1/swagger.json');
  if(schemaResponse.http!==200||!schemaResponse.body) throw Error('SWAGGER_UNAVAILABLE');
  const spec=schemaResponse.body;
  const login=await call('/api/auth/Authentication/Login',{username:credentials.username,password:credentials.password});
  token=getToken(login.body);
  if(login.http!==200||login.body?.success===false||!token) throw Error('LOGIN_FAILED');
  const sample=async(name,array,id)=>{
    const schema=requestSchema(spec,name);
    const body=requestBody(schema);
    if(!body) return null;
    const r=await call('/api/v1/'+name+'/Get',body);
    const value=r.body?.data?.[array]?.[0]?.[id];
    return r.http===200&&r.body?.success===true&&Number.isSafeInteger(value)&&value>0?value:null;
  };
  let itemRef=null,saleTypeRef=null;
  try { itemRef=await sample('Item','items','itemID'); } catch {}
  try { saleTypeRef=await sample('SaleType','saletype','saleTypeId'); } catch {}
  for(const name of names) {
    const schema=requestSchema(spec,name);
    // Emit documented filter types and enums, never live row values or error messages.
    const filterContract=Object.fromEntries(Object.entries(schema.properties).slice(0,100).map(([field,definition])=>{
      let value=definition;
      if(value?.$ref?.startsWith('#/components/schemas/'))
        value=spec?.components?.schemas?.[value.$ref.split('/').pop()]??value;
      const info={type:typeof value?.type==='string'?value.type:null};
      if(Array.isArray(value?.enum))info.enum=value.enum.filter(v=>typeof v==='number'||typeof v==='boolean'||
        (typeof v==='string'&&/^[A-Za-z0-9_-]{1,60}$/.test(v))).slice(0,30);
      if(typeof value?.default==='number'||typeof value?.default==='boolean')info.default=value.default;
      return [field,info];
    }));
    const meta={resource:name,schemaFields:Object.keys(schema.properties),required:schema.required,filterContract};
    if(name==='PriceNoteItem')meta.filterAvailability={itemRef:Boolean(itemRef),saleTypeRef:Boolean(saleTypeRef)};
    if(['Quotation','Invoice','ReturnedInvoice'].includes(name)&&!allowDocuments){
      report({...meta,state:'vendor_read_confirmation_required'});continue;
    }
    const extra=name==='PriceNoteItem'?{itemRef,saleTypeRef}:{};
    if(name==='PriceNoteItem'&&(!itemRef||!saleTypeRef)){
      report({...meta,state:'verified_filter_ids_unavailable'});continue;
    }
    const body=requestBody(schema,extra);
    if(!body||(name==='PriceNoteItem'&&(!body.itemRef||!body.saleTypeRef))){report({...meta,state:'bounded_request_not_verified'});continue;}
    try {
      const result=await call('/api/v1/'+name+'/Get',body);
      const data=result.body;
      const code=typeof data?.statusCode==='number'?data.statusCode:null;
      const succeeded=data?.success===true;
      report({...meta,state:'probed',http:result.http,success:succeeded,statusCode:code,
        sqlError:/sql|transaction/i.test(typeof data?.message==='string'?data.message:''),
        shape:succeeded&&result.http===200?shape(data?.data):null});
    } catch {report({...meta,state:'probe_failed'});}
  }
}
function decryptConfiguredCredentials(row,rawKey){
  if(!row||row.origin!==ORIGIN||typeof row.encrypted_credentials!=='string'||
    typeof rawKey!=='string'||!rawKey)throw Error('CONFIGURATION_UNAVAILABLE');
  const key=Buffer.from(rawKey,/^[a-f0-9]{64}$/i.test(rawKey)?'hex':'base64');
  if(key.length!==32)throw Error('CONFIGURATION_KEY_INVALID');
  const fields=row.encrypted_credentials.split('.');
  if(fields.length!==4||fields[0]!=='v1')throw Error('CONFIGURATION_FORMAT_INVALID');
  const [,iv,tag,data]=fields;
  let plaintext;
  try {
    const decipher=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url'));
    decipher.setAuthTag(Buffer.from(tag,'base64url'));
    plaintext=Buffer.concat([decipher.update(Buffer.from(data,'base64url')),decipher.final()]);
    const credentials=JSON.parse(plaintext.toString('utf8'));
    if(typeof credentials.username!=='string'||!credentials.username||
      typeof credentials.password!=='string'||!credentials.password)throw Error('CONFIGURATION_INVALID');
    return {origin:row.origin,username:credentials.username,password:credentials.password};
  } finally {key.fill(0);plaintext?.fill(0);}
}
async function loadConfiguredCredentials(){
  const url=new URL(process.env.DATABASE_URL);
  for(const key of ['sslmode','sslrootcert','sslcert','sslkey','ssl','options'])
    url.searchParams.delete(key);
  const require=createRequire(path.join(process.cwd(),'package.json'));
  const {Client}=require('pg');
  const ca=process.env.DATABASE_CA_CERT||
    await fs.readFile(path.join(process.cwd(),'../certs/supabase-root-2021-ca.crt'),'utf8');
  const db=new Client({
    connectionString:url.toString(),
    ssl:{rejectUnauthorized:true,ca},
    options:'-c default_transaction_read_only=on',
    connectionTimeoutMillis:10000,
    statement_timeout:10000,
    query_timeout:12000
  });
  let row;
  await db.connect();
  try{
    await db.query('BEGIN READ ONLY');
    const result=await db.query('SELECT origin,encrypted_credentials FROM crm.sepidyar_v1_sync_config WHERE id=1');
    row=result.rows[0];
    await db.query('ROLLBACK');
  } finally {await db.end();}
  return decryptConfiguredCredentials(row,process.env.CRM_SEPIDYAR_V1_ENCRYPTION_KEY);
}
async function selfTest(){
  const reports=[],paths=[];
  const properties={take:{},skip:{},itemRef:{},saleTypeRef:{},autoCreateAccountingVoucher:{}};
  const spec={paths:Object.fromEntries(['Item','SaleType',...names].map(n=>['/api/v1/'+n+'/Get',{post:{requestBody:{content:{'application/json':{schema:{properties}}}}}}]))};
  const request=async(url,init)=>{
    const path=new URL(url).pathname;paths.push(path);
    if(path==='/swagger/v1/swagger.json')return Response.json(spec);
    if(path.includes('/Authentication/'))return Response.json({success:true,data:{token:'test.token.example.long.enough'}});
    if(path.endsWith('/Item/Get'))return Response.json({success:true,data:{items:[{itemID:42}]}});
    if(path.endsWith('/SaleType/Get'))return Response.json({success:true,data:{saletype:[{saleTypeId:12}]}});
    const body=JSON.parse(init.body);
    assert.ok(!('autoCreateAccountingVoucher' in body));
    if(path.endsWith('/PriceNoteItem/Get'))assert.deepEqual(body,{take:1,skip:0,itemRef:42,saleTypeRef:12});
    return Response.json({success:true,data:{records:[{customerName:'PRIVATE_VALUE',itemRef:42}]}});
  };
  await inspect({origin:ORIGIN,username:'test',password:'test'},request,false,r=>reports.push(r));
  assert.equal(reports.filter(r=>r.state==='probed').length,2);
  assert.equal(reports.filter(r=>r.state==='vendor_read_confirmation_required').length,3);
  assert.ok(!paths.some(p=>/Quotation|Invoice/.test(p)));
  assert.ok(!JSON.stringify(reports).includes('PRIVATE_VALUE'));
  assert.ok(!JSON.stringify(reports).includes('test.token'));
  assert.deepEqual(requestBody({properties:{take:{},skip:{}},required:['other']}),null);
  // Test encryption compatibility without using or exposing live credentials.
  const key=crypto.randomBytes(32),iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([cipher.update(JSON.stringify({username:'fixture',password:'fixture-secret'})),cipher.final()]);
  const row={origin:ORIGIN,encrypted_credentials:['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.')};
  assert.deepEqual(decryptConfiguredCredentials(row,key.toString('base64')),{origin:ORIGIN,username:'fixture',password:'fixture-secret'});
  assert.deepEqual(decryptConfiguredCredentials(row,key.toString('hex')),{origin:ORIGIN,username:'fixture',password:'fixture-secret'});
  assert.throws(()=>decryptConfiguredCredentials({...row,origin:'https://example.test'},key.toString('hex')));
  assert.throws(()=>decryptConfiguredCredentials(row,Buffer.alloc(32).toString('hex')));
  const inherited={paths:{'/api/v1/Grouping/Get':{post:{requestBody:{content:{'application/json':{schema:{$ref:'#/components/schemas/Grouping'}}}}}}},components:{schemas:{Paging:{properties:{take:{},skip:{}},required:['take']},Grouping:{allOf:[{$ref:'#/components/schemas/Paging'},{properties:{groupType:{enum:[1,2]}}}]}}}};
  assert.deepEqual(requestBody(requestSchema(inherited,'Grouping')),{take:1,skip:0});
  assert.deepEqual(Object.keys(requestSchema(inherited,'Grouping').properties),['take','skip','groupType']);
  console.log('SELF_TEST_OK');
}
if(process.argv.includes('--self-test')) await selfTest();
else {
  try {
    const creds=process.argv.includes('--configured-db')
      ?await loadConfiguredCredentials()
      :JSON.parse(await fs.readFile('/workspace/.sepidar-login-test.json','utf8'));
    await inspect(creds,fetch,process.argv.includes(CONFIRM),result=>console.log(JSON.stringify(result)));
  } catch {console.error('PROBE_FAILED: check the selected credential source, connection and Swagger availability.');process.exitCode=1;}
}
