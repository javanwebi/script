import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchSepidyarV1Resources,SepidyarV1ReadError} from '../server/sepidyarV1ReadClient.ts';

const credentials={origin:'https://sepidyar.example.test',username:'operator',password:'secret'};
const token='header.payload.signature-long-enough';

test('authenticates once and reads verified resource envelopes with bounded pagination',async()=>{
 const calls:Array<{url:string;init:RequestInit}>=[];
 const request:typeof fetch=async(input,init:RequestInit={})=>{
  const url=String(input);calls.push({url,init});
  if(url.endsWith('/api/auth/Authentication/Login'))
   return Response.json({success:true,data:{token}});
  const body=JSON.parse(String(init.body));
  assert.equal(new Headers(init.headers).get('authorization'),'Bearer '+token);
  if(url.endsWith('/Party/Get'))return Response.json({success:true,data:{party:[
   {partyId:1,isCustomer:true,name:'Customer'},{partyId:2,isCustomer:false,name:'Vendor'}]}});
  if(url.endsWith('/Item/Get')) {
   assert.deepEqual(body,{query:'ItemStockPrice',take:100,skip:0});
   return Response.json({success:true,data:{items:[{itemID:42617,code:'53398',title:'Item'}]}});
  }
  if(url.endsWith('/ItemStockSummary/Get'))return Response.json({success:true,data:{itemstocksummary:[
   {itemStockSummaryID:9,itemRef:42617,quantity:12}]}});
  if(url.endsWith('/Stock/Get'))return Response.json({success:true,data:{stocks:[
   {stockID:1,code:1,title:'Main warehouse'}]}});
  throw new Error('unexpected endpoint');
 };
 const result=await fetchSepidyarV1Resources(credentials,['customers','products','stockSummary','warehouses'],request);
 assert.equal(calls.length,5);
 assert.deepEqual(result.map(x=>[x.resource,x.rows.length]),[
  ['customers',1],['products',1],['stockSummary',1],['warehouses',1]
 ]);
 assert.equal(result[1].rows[0].itemID,42617);
});

test('classifies expired or revoked bearer tokens as authentication failures',async()=>{
 const request:typeof fetch=async(input)=>{
  if(String(input).endsWith('/Login'))return Response.json({success:true,data:{token}});
  return Response.json({success:false,statusCode:401,message:'token expired'});
 };
 await assert.rejects(fetchSepidyarV1Resources(credentials,['products'],request),
  (error:unknown)=>error instanceof SepidyarV1ReadError&&error.code==='SEPIDYAR_V1_AUTH_REJECTED');
});

test('rejects a failed source resource and does not report an empty successful snapshot',async()=>{
 const request:typeof fetch=async(input)=>{
  if(String(input).endsWith('/Login'))return Response.json({success:true,data:{token}});
  return Response.json({success:false,statusCode:500,message:'upstream SQL transaction failed'});
 };
 await assert.rejects(fetchSepidyarV1Resources(credentials,['products'],request),
  (error:unknown)=>error instanceof SepidyarV1ReadError&&error.code==='SEPIDYAR_V1_RESOURCE_REJECTED');
});

test('rejects malformed or duplicate conflicting source identities',async()=>{
 const request:typeof fetch=async(input)=>{
  if(String(input).endsWith('/Login'))return Response.json({success:true,data:{token}});
  return Response.json({success:true,data:{items:[{itemID:7,title:'A'},{itemID:7,title:'B'}]}});
 };
 await assert.rejects(fetchSepidyarV1Resources(credentials,['products'],request),
  {code:'SEPIDYAR_V1_DUPLICATE_ID_CONFLICT'});
});

test('refuses arbitrary plaintext HTTP and unsupported resources before network access',async()=>{
 let calls=0;
 const request:typeof fetch=async()=>{calls++;return Response.json({});};
 await assert.rejects(fetchSepidyarV1Resources({...credentials,origin:'http://example.test'},['products'],request),
  {code:'SEPIDYAR_V1_ORIGIN_NOT_ALLOWED'});
 await assert.rejects(fetchSepidyarV1Resources(credentials,['prices' as never],request),
  {code:'SEPIDYAR_V1_SELECTION_INVALID'});
 assert.equal(calls,0);
});

test('allows login and reads on the exact operator-approved HTTP host without a test flag',async()=>{
 const request:typeof fetch=async(input)=>{
  if(String(input).endsWith('/Login'))return Response.json({success:true,data:{token}});
  return Response.json({success:true,data:{stocks:[{stockID:1,title:'A'}]}});
 };
 const [result]=await fetchSepidyarV1Resources({
  origin:'http://78.39.83.109:8585/',username:'operator',password:'secret'
 },['warehouses'],request);
 assert.equal(result.rows.length,1);
});


test('reads every page when a source returns a full page and preserves stable identity order',async()=>{
 const offsets:number[]=[];
 const request:typeof fetch=async(input,init:RequestInit={})=>{
  const url=String(input);
  if(url.endsWith('/Login'))return Response.json({success:true,data:{token}});
  const body=JSON.parse(String(init.body));
  offsets.push(body.skip);
  const rows=body.skip===0
   ?Array.from({length:100},(_,i)=>({stockID:i+1,title:'Warehouse '+(i+1)}))
   :[{stockID:101,title:'Warehouse 101'}];
  return Response.json({success:true,data:{stocks:rows}});
 };
 const [snapshot]=await fetchSepidyarV1Resources(credentials,['warehouses'],request);
 assert.deepEqual(offsets,[0,100]);
 assert.equal(snapshot.rows.length,101);
 assert.equal(snapshot.rows[0].stockID,1);
 assert.equal(snapshot.rows[100].stockID,101);
});


test('accepts a pinned HTTPS origin on a non-default tunnel port',async()=>{
 const request:typeof fetch=async(input)=>{
  if(String(input).endsWith('/Login'))return Response.json({success:true,data:{token}});
  return Response.json({success:true,data:{stocks:[{stockID:1,title:'Tunnel warehouse'}]}});
 };
 const [snapshot]=await fetchSepidyarV1Resources({
  origin:'https://10.8.0.2:8443',username:'operator',password:'secret'
 },['warehouses'],request);
 assert.equal(snapshot.rows[0].stockID,1);
});

test('rejects HTTPS URLs containing paths, credentials, query strings or fragments',async()=>{
 let calls=0;
 const request:typeof fetch=async()=>{calls++;return Response.json({});};
 for(const origin of [
  'https://gateway.example.test/api',
  'https://user:pass@gateway.example.test',
  'https://gateway.example.test?debug=1',
  'https://gateway.example.test#fragment',
  'http://78.39.83.109:8586',
  'http://78.39.83.109:8585/api',
  'http://78.39.83.109:8585?x=1',
  'http://user:pass@78.39.83.109:8585'
 ]) {
  await assert.rejects(fetchSepidyarV1Resources({...credentials,origin},['warehouses'],request),
   {code:'SEPIDYAR_V1_ORIGIN_NOT_ALLOWED'});
 }
 assert.equal(calls,0);
});


test('verifies V1 login without returning or exposing the JWT',async()=>{
 const request:typeof fetch=async(input)=>{
  assert.ok(String(input).endsWith('/api/auth/Authentication/Login'));
  return Response.json({success:true,data:{token}});
 };
 const {verifySepidyarV1Login}=await import('../server/sepidyarV1ReadClient.ts');
 await assert.doesNotReject(verifySepidyarV1Login(credentials,request));
});


test('reads all seven additional verified reference resources using their observed envelope and ID keys',async()=>{
 const expected:Record<string,{key:string;id:string;row:Record<string,unknown>}>={
  '/PartyPhone/Get':{key:'partyPhones',id:'partyPhoneId',row:{partyPhoneId:11,partyRef:1,isMain:1,type:1,phone:'02100000000'}},
  '/PartyAddress/Get':{key:'partyAddresss',id:'partyAddressId',row:{partyAddressId:12,partyRef:1,isMain:1,type:1,address:'Main street',locationRef:3,cityTitle:'Yazd',provinceTitle:'Yazd'}},
  '/ItemStock/Get':{key:'itemStocks',id:'itemStockID',row:{itemStockID:13,itemRef:42617,stockRef:1,stockCode:'1',stockTitle:'Main',itemTitle:'Item',itemCode:'53398'}},
  '/Unit/Get':{key:'units',id:'unitID',row:{unitID:14,title:'عدد'}},
  '/SaleType/Get':{key:'saletype',id:'saleTypeId',row:{saleTypeId:15,number:'1',title:'Cash'}},
  '/Location/Get':{key:'locations',id:'locationId',row:{locationId:16,title:'Yazd',parent:0}},
  '/Currency/Get':{key:'currencys',id:'currencyID',row:{currencyID:17,title:'IRR'}}
 };
 const resources=['partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'] as const;
 const paths=Object.keys(expected);
 const request:typeof fetch=async(input)=>{
  const url=String(input);
  if(url.endsWith('/Login'))return Response.json({success:true,data:{token}});
  const path=paths.find(x=>url.endsWith(x));
  assert.ok(path,'unexpected V1 resource endpoint');
  const spec=expected[path];
  return Response.json({success:true,data:{[spec.key]:[spec.row]}});
 };
 const result=await fetchSepidyarV1Resources(credentials,resources,request);
 assert.equal(result.length,7);
 for(let i=0;i<resources.length;i++){
  const path=paths[i],spec=expected[path];
  assert.equal(result[i].resource,resources[i]);
  assert.equal(result[i].rows.length,1);
  assert.equal(result[i].rows[0][spec.id],spec.row[spec.id]);
 }
});

test('reads direct sales-document envelopes across multiple live-contract pages',async()=>{
 const expected=[
  {resource:'quotations',path:'/Quotation/Get',key:'quotations',id:'quotationID',line:'quotationItem'},
  {resource:'invoices',path:'/Invoice/Get',key:'invoices',id:'invoiceID',line:'invoiceItem'},
  {resource:'returnedInvoices',path:'/ReturnedInvoice/Get',key:'returninvoices',id:'returnedInvoiceID',line:'returnedInvoiceItem'}
 ] as const;
 const calls:Record<string,number[]>={};
 const request:typeof fetch=async(input,init:RequestInit={})=>{
  const url=String(input);
  if(url.endsWith('/Login'))return Response.json({success:true,data:{token}});
  const spec=expected.find(x=>url.endsWith(x.path));
  assert.ok(spec,'unexpected sales document endpoint');
  const body=JSON.parse(String(init.body));
  assert.equal(body.take,100);
  assert.deepEqual(Object.keys(body).sort(),['skip','take']);
  (calls[spec.resource]??=[]).push(body.skip);
  const base=spec.id==='quotationID'?1000:spec.id==='invoiceID'?2000:3000;
  const lineKey=spec.line==='quotationItem'?'quotationItemID':spec.line==='invoiceItem'?'invoiceItemID':'returnedInvoiceItemID';
  const count=body.skip===200?1:100;
  const rows=Array.from({length:count},(_,i)=>({
   [spec.id]:base+body.skip+i+1,customerPartyRef:501,
   [spec.line]:[{[lineKey]:base+body.skip+i+1,itemRef:601}]
  }));
  return Response.json({success:true,statusCode:200,data:{[spec.key]:rows}});
 };
 const results=await fetchSepidyarV1Resources(credentials,['quotations','invoices','returnedInvoices'],request);
 assert.deepEqual(results.map(x=>[x.resource,x.rows.length]),[['quotations',201],['invoices',201],['returnedInvoices',201]]);
 assert.deepEqual(results.map(x=>x.rows[200][expected.find(y=>y.resource===x.resource)!.id]),[1201,2201,3201]);
 assert.deepEqual(calls,{quotations:[0,100,200],invoices:[0,100,200],returnedInvoices:[0,100,200]});
});

test('rejects a missing direct sales-document array rather than treating it as empty',async()=>{
 const request:typeof fetch=async(input)=>String(input).endsWith('/Login')
  ?Response.json({success:true,data:{token}})
  :Response.json({success:true,statusCode:200,data:{data:{quotations:[]}}});
 await assert.rejects(fetchSepidyarV1Resources(credentials,['quotations'],request),{code:'SEPIDYAR_V1_RESOURCE_SHAPE_INVALID'});
});

test('rejects repeated identical IDs across source pages before removal reconciliation',async()=>{
 const request:typeof fetch=async(input,init)=>{
  if(String(input).endsWith('/Login'))return Response.json({success:true,data:{token}});
  const body=JSON.parse(String(init?.body));
  const rows=body.skip===0?Array.from({length:100},(_,i)=>({stockID:i+1,title:'Warehouse '+(i+1)})):
   [{stockID:100,title:'Warehouse 100'}];
  return Response.json({success:true,data:{stocks:rows}});
 };
 await assert.rejects(fetchSepidyarV1Resources(credentials,['warehouses'],request),
  {code:'SEPIDYAR_V1_DUPLICATE_ID_CONFLICT'});
});
