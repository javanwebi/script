/**
 * Standalone diagnostics. Run on the trusted CRM server, using the existing
 * operator-approved credential file. No database or application writes.
 * Documents remain disabled unless the vendor has confirmed read-only semantics.
 * Usage: node probe-sepidyar-v1-remaining.mjs [--confirm-document-reads]
 */
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';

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
  let schema=operation?.requestBody?.content?.['application/json']?.schema;
  if(schema?.$ref?.startsWith('#/components/schemas/'))
    schema=spec?.components?.schemas?.[schema.$ref.split('/').pop()];
  return {properties:schema?.properties??{}, required:schema?.required??[]};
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
    const meta={resource:name,schemaFields:Object.keys(schema.properties),required:schema.required};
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
  console.log('SELF_TEST_OK');
}
if(process.argv.includes('--self-test')) await selfTest();
else {
  try {
    const creds=JSON.parse(await fs.readFile('/workspace/.sepidar-login-test.json','utf8'));
    await inspect(creds,fetch,process.argv.includes(CONFIRM),result=>console.log(JSON.stringify(result)));
  } catch {console.error('PROBE_FAILED: check the approved credential file, connection and Swagger availability.');process.exitCode=1;}
}
