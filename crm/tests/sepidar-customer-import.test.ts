import { approvedSepidarResourceEnv, createSepidarReadSessionStore, sepidarReadSessionBinding, joinSepidarPreviewReferenceLabels, readSepidarV101DocumentPreview, previewSepidarV101Resource, verifySepidarV101Connection, verifySepidarV101Token } from '../server/sepidarV101Customer.ts';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSepidarCustomerAction, collectSepidarCustomers, sepidarCustomerFeaturePolicy } from '../server/sepidarCustomerImport.ts';
const env = { CRM_SEPIDAR_GET_TEST:'1', CRM_SEPIDAR_GET_TEST_URL:'https://example.test/health', CRM_SEPIDAR_API_KEY_HEADER:'X-API-Key',
 CRM_SEPIDAR_LOGIN_TOKEN_HEADER:'Authorization', CRM_SEPIDAR_LOGIN_TOKEN_SCHEME:'bearer',
 CRM_SEPIDAR_SAMPLE_READS_JSON:'{"customers":{"path":"/fixture-customers?limit=2","listPath":"items","identityField":"id"}}',
 CRM_SEPIDAR_TENANT:'industry-pish-test', CRM_SEPIDAR_CUSTOMER_CODE_FIELD:'code', CRM_SEPIDAR_CUSTOMER_NAME_FIELD:'label',
 CRM_SEPIDAR_CUSTOMER_TYPE_FIELD:'kind', CRM_SEPIDAR_CUSTOMER_PERSON_VALUE:'1', CRM_SEPIDAR_CUSTOMER_COMPANY_VALUE:'2' };
test('sandbox collection uses GET, maps exact fixture fields, and rejects duplicates without touching CRM',async()=>{
 const creds={apiKey:'mock-key',loginToken:'mock-token'};
 const collect=(items: object[])=>collectSepidarCustomers(creds,env,async(url,init)=>{
   assert.equal(url,'https://example.test/fixture-customers?limit=2');assert.equal(init?.method,'GET');
   assert.equal(init?.body,undefined);assert.equal(new Headers(init?.headers).get('authorization'),'Bearer mock-token');
   return Response.json({items});
 });
 const rows=await collect([{id:1,code:'0007',label:'Fixture Co.',kind:2}]);
 assert.deepEqual(rows,[{externalId:'sepidar:industry-pish-test:1',accountingCode:'0007',name:'Fixture Co.',type:'company'}]);
 await assert.rejects(collect([{id:1,code:'0007',label:'Fixture Co.',kind:2},{id:2,code:'0007',label:'Other Co.',kind:2}]),/MAPPING_INVALID/);
 await assert.rejects(collect([{id:1,code:'0007',label:'Fixture Co.',kind:2},{id:1,code:'0008',label:'Other Co.',kind:2}]),/SEPIDAR_CUSTOMER_READ_FAILED/);
});

test('the single live CRM can enable read-only preview, but never persistence',()=>{
 const prod={CRM_RUNTIME_BACKEND:'postgres',DATA_BACKEND:'postgres',DATABASE_SCHEMA:'crm',DATABASE_ENV:'production',NODE_ENV:'production'};
 assert.deepEqual(sepidarCustomerFeaturePolicy(prod),{allowPreview:false,allowApply:false});
 const policy=sepidarCustomerFeaturePolicy({...prod,CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',CRM_SEPIDAR_CUSTOMER_IMPORT:'1'});
 assert.deepEqual(policy,{allowPreview:true,allowApply:false});
 assert.doesNotThrow(()=>assertSepidarCustomerAction(policy,'preview'));
 assert.throws(()=>assertSepidarCustomerAction(policy,'apply'),/SEPIDAR_CUSTOMER_READ_ONLY/);
 assert.equal(sepidarCustomerFeaturePolicy({...prod,CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',CRM_PREVIEW_MODE:'1'}).allowPreview,false);
 assert.equal(sepidarCustomerFeaturePolicy({...prod,CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',DATA_BACKEND:'json'}).allowPreview,false);
 assert.equal(sepidarCustomerFeaturePolicy({...prod,DATABASE_SCHEMA:'adopted',CRM_SEPIDAR_CUSTOMER_PREVIEW:'1'}).allowPreview,false);
 assert.deepEqual(sepidarCustomerFeaturePolicy({...prod,DATABASE_SCHEMA:'adopted',CRM_SHARED_DATABASE_APPROVED:'1',CRM_SEPIDAR_CUSTOMER_PREVIEW:'1',CRM_SEPIDAR_CUSTOMER_IMPORT:'1',NODE_ENV:'test',DATABASE_ENV:'test'}),{allowPreview:true,allowApply:false});
 assert.deepEqual(sepidarCustomerFeaturePolicy({...prod,DATABASE_ENV:'test',NODE_ENV:'test',CRM_SEPIDAR_CUSTOMER_IMPORT:'1'}),{allowPreview:true,allowApply:true});
});

test('v101 one-customer request uses registered device GET contract and never refreshes an invalid token',async()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const cfg={CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://example.test',CRM_SEPIDAR_V101_INTEGRATION_ID:'7',
  CRM_SEPIDAR_V101_AUTH_SCHEME:'raw',CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),CRM_SEPIDAR_TENANT:'device-a'};
 const nonces=new Set<string>(); let calls=0;
 const mock:typeof fetch=async(url,init)=>{
   calls++; assert.equal(String(url),'https://example.test/api/Customers/123');
   assert.equal(init?.method,'GET');assert.equal(init?.body,undefined);assert.equal(init?.redirect,'manual');
   const h=new Headers(init?.headers);assert.equal(h.get('GenerationVersion'),'101');assert.equal(h.get('IntegrationID'),'7');
   assert.equal(h.get('Authorization'),'abc.def.ghi');assert.equal(h.get('X-API-Key'),null);
   const nonce=h.get('ArbitraryCode')!;assert.match(nonce,/^[a-f0-9-]{36}$/);assert.ok(!nonces.has(nonce));nonces.add(nonce);
   assert.equal(Buffer.from(h.get('EncArbitraryCode')!,'base64').length,256);
   return calls===1?Response.json({CustomerID:123,Code:'0012',Title:'Fixture Co.',CustomerType:2,NationalID:'not returned'}):new Response(null,{status:401});
 };
 const input={customerId:'123',loginToken:'abc.def.ghi'};
 assert.deepEqual(await collectSepidarCustomers(input,cfg,mock),[{externalId:'sepidar:device-a:123',accountingCode:'0012',name:'Fixture Co.',type:'company'}]);
 await assert.rejects(collectSepidarCustomers(input,cfg,mock),/TOKEN_OR_ACCESS_REJECTED/);
 await assert.rejects(collectSepidarCustomers({...input,customerId:'../login'},cfg,mock),/CUSTOMER_ID_REQUIRED/);
 assert.equal(calls,2);
});

test('v101 list is opt-in, uses the documented GET collection, rejects duplicate IDs/codes and strips personal fields',async()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const cfg={CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://example.test',CRM_SEPIDAR_V101_INTEGRATION_ID:'7',
  CRM_SEPIDAR_V101_AUTH_SCHEME:'raw',CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),CRM_SEPIDAR_TENANT:'device-a'};
 const input={batch:true,loginToken:'abc.def.ghi'};
 let calls=0;
 const read=(rows:object[]):typeof fetch=>async(url,init)=>{
   calls++;assert.equal(String(url),'https://example.test/api/Customers');assert.equal(init?.method,'GET');
   assert.equal(init?.body,undefined);assert.equal(init?.redirect,'manual');return Response.json(rows);
 };
 const rows=[{CustomerID:22,Code:'0002',Title:'Fixture B',CustomerType:2,NationalID:'not copied'},
  {CustomerID:11,Code:'0001',Title:'Fixture A',CustomerType:1,Addresses:['not copied']}];
 await assert.rejects(collectSepidarCustomers(input,cfg,read(rows)),/BATCH_DISABLED/);assert.equal(calls,0);
 const on={...cfg,CRM_SEPIDAR_V101_BATCH_READ:'1'};
 assert.deepEqual(await collectSepidarCustomers(input,on,read(rows)),[
   {externalId:'sepidar:device-a:11',accountingCode:'0001',name:'Fixture A',type:'person'},
   {externalId:'sepidar:device-a:22',accountingCode:'0002',name:'Fixture B',type:'company'}]);
 await assert.rejects(collectSepidarCustomers(input,on,read([...rows,{...rows[0],CustomerID:33}])),/MAPPING_INVALID/);
 await assert.rejects(collectSepidarCustomers(input,on,read(Array.from({length:1001},(_,i)=>({...rows[0],CustomerID:i+1,Code:String(i+1)})))),/BATCH_TOO_LARGE/);
 assert.equal(calls,3);
});

test('v101 product, price, warehouse, stock and sales resources use exact documented GET paths and safe projections',async()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const cfg={CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://example.test',CRM_SEPIDAR_V101_INTEGRATION_ID:'7',
  CRM_SEPIDAR_V101_AUTH_SCHEME:'raw',CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),
  CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1'};
 const scenarios=[
   ['products','/api/Items',{ItemID:1,Code:'P1',Title:'Belt',UnitID:1,IsActive:true,Thumbnail:'private'}],
   ['prices','/api/PriceNoteItems',{PriceNoteItemID:1,ItemRef:1,UnitRef:1,SaleTypeRef:1,Fee:125,CustomerGroupingRef:null}],
   ['warehouses','/api/Stocks',{StockID:1,Code:41,Title:'Warehouse',IsActive:true}],
   ['stock','/api/Items/Inventories/',{ItemRef:1,StockeRef:1,TracingRef:null,Quantity:12.5}],
   ['proformas','/api/Quotations',{ID:1,Number:18,Date:'2026-12-01',CustomerRef:4,CurrencyRef:1,Price:100}],
   ['invoices','/api/invoices/',{InvoiceID:1,Number:19,Date:'2026-12-01',CustomerRef:4,CurrencyRef:1,Price:125,NetPrice:120,PaymentStatus:'not imported'}],
 ] as const;
 let calls=0;
 for(const [resource,path,row] of scenarios) {
   const result=await previewSepidarV101Resource(cfg,{resource,loginToken:'abc.def.ghi'},async(url,init)=>{
     calls++;assert.equal(String(url),'https://example.test'+path);assert.equal(init?.method,'GET');
     assert.equal(init?.body,undefined);assert.equal(init?.redirect,'manual');
     return Response.json(Array.from({length:21},()=>row));
   });
   assert.equal(result.total,21);assert.equal(result.sample.length,20);assert.equal(result.truncated,true);
   assert.ok(!JSON.stringify(result).includes('not imported'));assert.ok(!JSON.stringify(result).includes('private'));
 }
 await assert.rejects(previewSepidarV101Resource(cfg,{resource:'/api/Receipts/BasedOnInvoice/',loginToken:'abc.def.ghi'},async()=>{calls++;throw Error();}),/RESOURCE_UNKNOWN/);
 await assert.rejects(previewSepidarV101Resource(cfg,{resource:'stock',loginToken:'abc.def.ghi'},async()=>Response.json([{ItemRef:1,Quantity:22}])),/RESOURCE_MAPPING_INVALID/);
 assert.equal(calls,6);
});

test('v101 gateway key is sent only when configured, on the fixed HTTPS GET', async()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const direct={CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://example.test',
   CRM_SEPIDAR_V101_INTEGRATION_ID:'7',CRM_SEPIDAR_V101_AUTH_SCHEME:'bearer',
   CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),
   CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1'};
 const input={resource:'products',loginToken:'abc.def.ghi',apiKey:'fixture-gateway-key'};
 let calls=0;
 const fixture:typeof fetch=async(url,init)=>{
   calls++;
   assert.equal(String(url),'https://example.test/api/Items');
   assert.equal(init?.method,'GET');
   assert.equal(init?.redirect,'manual');
   assert.equal(init?.body,undefined);
   assert.equal(new Headers(init?.headers).get('X-API-Key'),'fixture-gateway-key');
   assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer abc.def.ghi');
   return Response.json([]);
 };
 await assert.rejects(previewSepidarV101Resource(direct,input,fixture),/GATEWAY_KEY_UNSUPPORTED/);
 await assert.rejects(previewSepidarV101Resource({...direct,CRM_SEPIDAR_V101_GATEWAY_KEY_HEADER:'Authorization'},input,fixture),/DEVICE_SETUP_REQUIRED/);
 const gateway={...direct,CRM_SEPIDAR_V101_GATEWAY_KEY_HEADER:'X-API-Key'};
 await assert.rejects(previewSepidarV101Resource(gateway,{...input,apiKey:undefined},fixture),/GATEWAY_KEY_REQUIRED/);
 assert.equal(calls,0);
 const {readAt,...empty}=await previewSepidarV101Resource(gateway,input,fixture); assert.ok(Number.isFinite(Date.parse(readAt)));
 assert.deepEqual(empty,{resource:'products',total:0,sample:[],truncated:false});
 assert.equal(calls,1);
});

test('selected live reads validate token via GET and return every projected row, not just twenty',async()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const cfg={CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://example.test',CRM_SEPIDAR_V101_INTEGRATION_ID:'7',
  CRM_SEPIDAR_V101_AUTH_SCHEME:'raw',CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),
  CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1',CRM_SEPIDAR_V101_BATCH_READ:'1'};
 const creds={loginToken:'abc.def.ghi'};
 const calls:string[]=[];
 const fixture:typeof fetch=async(url,init)=>{
   const path=new URL(String(url)).pathname;calls.push(path);
   assert.equal(init?.method,'GET');assert.equal(init?.body,undefined);assert.equal(init?.redirect,'manual');
   if(path==='/api/IsAuthorized')return Response.json(true);
   assert.equal(path,'/api/Customers');
   return Response.json(Array.from({length:51},(_,i)=>({CustomerID:i+1,Code:String(i+1),Title:'Customer '+i,CustomerType:2,Remainder:10,CreditRemainder:null,NationalID:'private'})));
 };
 await verifySepidarV101Token(cfg,creds,fixture);
 const result=await previewSepidarV101Resource(cfg,{...creds,resource:'customers',full:true},fixture);
 assert.deepEqual(calls,['/api/IsAuthorized','/api/Customers']);
 assert.equal(result.total,51);assert.equal(result.sample.length,51);assert.equal(result.truncated,false);
 assert.equal(result.sample[50].customerId,'51');assert.ok(!JSON.stringify(result).includes('private'));
 await assert.rejects(verifySepidarV101Token(cfg,creds,async()=>Response.json(false)),/TOKEN_OR_ACCESS_REJECTED/);
 await assert.rejects(previewSepidarV101Resource({...cfg,CRM_SEPIDAR_V101_BATCH_READ:'0'},{...creds,resource:'customers',full:true},fixture),/BATCH_DISABLED/);
 assert.equal(calls.length,2);
});
test('full selected catalog reads include more than 10,000 rows and validate malformed late rows',async()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const cfg={CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://example.test',CRM_SEPIDAR_V101_INTEGRATION_ID:'7',
  CRM_SEPIDAR_V101_AUTH_SCHEME:'raw',CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1'};
 const input={resource:'products',loginToken:'abc.def.ghi',full:true};
 const rows=Array.from({length:10438},(_,i)=>({ItemID:i+1,Code:String(i+1),Title:'Part',UnitID:1,IsActive:true}));
 const result=await previewSepidarV101Resource(cfg,input,async()=>Response.json(rows));
 assert.equal(result.sample.length,10438);assert.equal(result.truncated,false);
 await assert.rejects(previewSepidarV101Resource(cfg,input,async()=>Response.json([...rows,{ItemID:0}])),/RESOURCE_MAPPING_INVALID/);
});
test('root approved read-only runtime config requires production PostgreSQL and a real registered device; ignores extra credential keys',async()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const prod={NODE_ENV:'production',CRM_RUNTIME_BACKEND:'postgres',DATA_BACKEND:'postgres',DATABASE_SCHEMA:'crm',DATABASE_ENV:'production'};
 const config={version:1,enabled:true,origin:'https://example.test',integrationId:'7',authorization:'raw',publicKeyPem:publicKey.export({type:'spki',format:'pem'}).toString()};
 const cfg=approvedSepidarResourceEnv(prod,config);
 assert.ok(cfg);
 assert.equal(sepidarCustomerFeaturePolicy(cfg).allowPreview,true);
 assert.equal(sepidarCustomerFeaturePolicy(cfg).allowApply,false);
 assert.equal(approvedSepidarResourceEnv({...prod,CRM_PREVIEW_MODE:'1'},config),null);
 assert.equal(approvedSepidarResourceEnv(prod,{...config,origin:'http://example.test'}),null);
 assert.equal(approvedSepidarResourceEnv(prod,{...config,origin:'https://example.test/path'}),null);
 assert.equal(approvedSepidarResourceEnv(prod,{...config,loginToken:'abc.def.ghi'}),null);
 assert.equal(approvedSepidarResourceEnv(prod,{...config,enabled:false}),null);
 const calls:string[]=[];
 await verifySepidarV101Token(cfg,{loginToken:'abc.def.ghi'},async(url,init)=>{
   calls.push(String(url));assert.equal(init?.method,'GET');assert.equal(init?.redirect,'manual');return Response.json(true);
 });
 assert.deepEqual(calls,['https://example.test/api/IsAuthorized']);
});


const preflightEnv=()=>{
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 return {CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://example.test',
   CRM_SEPIDAR_V101_INTEGRATION_ID:'7',CRM_SEPIDAR_V101_AUTH_SCHEME:'raw',
   CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString()};
};

test('preflight reads official API version before signed auth without sending secrets on version GET',async()=>{
 const cfg=preflightEnv(),calls:string[]=[];
 const got=await verifySepidarV101Connection(cfg,{loginToken:'abc.def.ghi'},async(url,init)=>{
   const path=new URL(String(url)).pathname;
   calls.push(path);
   assert.equal(init?.method,'GET');
   assert.equal(init?.body,undefined);
   const headers=new Headers(init?.headers);
   if(path==='/api/General/GenerationVersion'){
     assert.equal(headers.get('Authorization'),null);
     assert.equal(headers.get('IntegrationID'),null);
     assert.equal(headers.get('X-API-Key'),null);
     assert.equal(init?.redirect,'error');
     return Response.json({GenerationVersion:'101',LockNumber:'must-not-return'});
   }
   assert.equal(headers.get('Authorization'),'abc.def.ghi');
   return Response.json(true);
 });
 assert.deepEqual(calls,['/api/General/GenerationVersion','/api/IsAuthorized']);
 assert.deepEqual(got,{generationVersion:'101'});
});

test('wrong version, malformed version and invalid input all stop before the signed request',async()=>{
 const cfg=preflightEnv();let n=0;
 const fail=(payload:unknown)=>async()=>{n++;return Response.json(payload);};
 await assert.rejects(verifySepidarV101Connection(cfg,{loginToken:'abc.def.ghi'},fail({GenerationVersion:'109',LockNumber:'test'})),/SEPIDAR_VERSION_INCOMPATIBLE/);
 assert.equal(n,1);
 await assert.rejects(verifySepidarV101Connection(cfg,{loginToken:'abc.def.ghi'},fail({GenerationVersion:'101'})),/SEPIDAR_VERSION_RESPONSE_INVALID/);
 assert.equal(n,2);
 await assert.rejects(verifySepidarV101Connection(cfg,{loginToken:'bad'},fail({})),/PREISSUED_TOKEN_REQUIRED/);
 assert.equal(n,2);
});

test('oversized response is bounded and no call falls back to login',async()=>{
 const cfg=preflightEnv();let n=0;
 await assert.rejects(verifySepidarV101Connection(cfg,{loginToken:'abc.def.ghi'},async(url,init)=>{
   n++;assert.equal(new URL(String(url)).pathname,'/api/General/GenerationVersion');assert.equal(init?.method,'GET');
   return Response.json({GenerationVersion:'101',LockNumber:'x'.repeat(9000)});
 }),/SEPIDAR_VERSION_RESPONSE_INVALID/);
 assert.equal(n,1);
});

test('official reference data paths are GET-only, typed and strip undocumented fields',async()=>{
 const cfg={...preflightEnv(),CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1'};
 const fixtures=[
  ['units','/api/Units',{UnitID:1,Title:'عدد'},{unitId:1,title:'عدد'}],
  ['properties','/api/properties',{PropertyID:2,Title:'گام'},{propertyId:2,title:'گام'}],
  ['customerGroups','/api/CustomerGroupings',{CustomerGroupingID:3,Code:11,Title:'صنعتی'},{customerGroupId:3,code:11,title:'صنعتی'}],
  ['saleTypes','/api/SaleTypes',{SaleTypeID:4,Title:'داخلی',Market:1},{saleTypeId:4,title:'داخلی',market:1}],
  ['currencies','/api/Currencies',{CurrencyID:5,Title:'ریال',PrecisionCount:0,IsMain:true},{currencyId:5,title:'ریال',precision:0,main:true}],
  ['administrativeDivisions','/api/AdministrativeDivisions',{DivisionID:6,Title:'استان',Type:2,ParentDivisionRef:1},{divisionId:6,title:'استان',divisionType:2,parentDivisionId:1}],
 ] as const;
 let called=0;
 for(const [resource,path,row,projected] of fixtures){
  const started=Date.now();
  const found=await previewSepidarV101Resource(cfg,{resource,loginToken:'abc.def.ghi',full:true},async(url,init)=>{
   called++;
   assert.equal(String(url),'https://example.test'+path);
   assert.equal(init?.method,'GET');
   assert.equal(init?.body,undefined);
   return Response.json([{...row,SecretRawField:'not exposed'}]);
  });
  const {readAt,...data}=found;
  assert.match(readAt,/^\d{4}-\d{2}-\d{2}T/);
  assert.ok(Date.parse(readAt)>=started && Date.parse(readAt)<=Date.now());
  assert.deepEqual(data,{resource,total:1,sample:[projected],truncated:false});
 }
 assert.equal(called,6);
 await assert.rejects(previewSepidarV101Resource(cfg,{resource:'currencies',loginToken:'abc.def.ghi'},async()=>Response.json([
  {CurrencyID:7,Title:'نامعتبر',PrecisionCount:-1,IsMain:true}
 ])),/MAPPING_INVALID/);
 await assert.rejects(previewSepidarV101Resource(cfg,{resource:'bankAccounts',loginToken:'abc.def.ghi'},async()=>{throw Error('must not fetch');}),/RESOURCE_UNKNOWN/);
});

test('same-batch reference labels require exact unique IDs and never change commercial values',()=>{
 const results=joinSepidarPreviewReferenceLabels([
   {resource:'prices',ok:true,data:{readAt:'2026-01-02T03:04:05.000Z',sample:[{itemId:3,unitId:4,saleTypeId:5,customerGroupId:99,fee:100}]}},
   {resource:'stock',ok:true,data:{sample:[{itemId:3,warehouseId:6,quantity:0},{itemId:99,warehouseId:6,quantity:-1}]}},
   {resource:'units',ok:true,data:{sample:[{unitId:4,title:'عدد'},{unitId:4,title:'عدد'}]}},
   {resource:'products',ok:true,data:{sample:[{itemId:3,code:'003',title:'تسمه',unitId:4}]}},
   {resource:'warehouses',ok:false},
   {resource:'saleTypes',ok:true,data:{sample:[{saleTypeId:5,title:'داخلی'}]}},
   {resource:'customerGroups',ok:true,data:{sample:[]}},
   {resource:'invoices',ok:true,data:{sample:[{documentId:7,currencyId:8,amount:90}]}},
   {resource:'currencies',ok:true,data:{sample:[{currencyId:8,title:'ریال'}]}}
 ]);
 assert.deepEqual(results[0],{resource:'prices',ok:true,data:{readAt:'2026-01-02T03:04:05.000Z',sample:[{
  itemId:3,unitId:4,saleTypeId:5,customerGroupId:99,fee:100,
  itemTitle:'تسمه',unitTitle:null,saleTypeTitle:'داخلی',customerGroupTitle:null
 }]}});
 assert.deepEqual(results[1],{resource:'stock',ok:true,data:{sample:[
  {itemId:3,warehouseId:6,quantity:0,itemTitle:'تسمه'},
  {itemId:99,warehouseId:6,quantity:-1,itemTitle:null}
 ]}});
 assert.deepEqual(results[4],{resource:'warehouses',ok:false});
 assert.deepEqual(results[7],{resource:'invoices',ok:true,data:{sample:[{documentId:7,currencyId:8,amount:90,currencyTitle:'ریال'}]}});
});

test('official document detail reads are signed GET and expose selected fields for the exact document and customer',async()=>{
 const cfg={...preflightEnv(),CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1'};
 const common={Number:11,Date:'2026-01-02T03:04:05',CustomerRef:8,CurrencyRef:3,Price:125,NetPrice:120,PaymentStatus:'paid'};
 const line={ItemRef:4,Quantity:1,Fee:125,Price:125,Description:'private'};
 for (const [resource,suffix,payload] of [
   ['proformas','/api/Quotations/7',{...common,ID:7,Items:[{...line,QuotationItemID:5}]}],
   ['invoices','/api/invoices/7',{...common,InvoiceID:7,InvoiceItems:[{...line,InvoiceItemID:5}]}],
 ] as const){
   const paths:string[]=[];
   const read=await readSepidarV101DocumentPreview(cfg,{resource,documentId:7,customerId:8,loginToken:'abc.def.ghi'},async(url,init)=>{
     const path=new URL(String(url)).pathname;
     paths.push(path);
     assert.equal(init?.method,'GET');
     assert.equal(init?.body,undefined);
     if(path==='/api/General/GenerationVersion')return Response.json({GenerationVersion:'101',LockNumber:'fixture'});
     assert.equal(new Headers(init?.headers).get('Authorization'),'abc.def.ghi');
     return Response.json(path==='/api/IsAuthorized'?true:payload);
   });
   assert.deepEqual(paths,['/api/General/GenerationVersion','/api/IsAuthorized',suffix]);
   assert.deepEqual(read.header,{documentId:7,number:11,date:common.Date,customerId:8,currencyId:3,amount:125,netAmount:120});
   assert.deepEqual(read.items,[{lineId:5,itemId:4,quantity:1,fee:125,amount:125}]);
 }
});

test('official document detail rejects bad selection or mismatch before returning any data',async()=>{
 const cfg={...preflightEnv(),CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1'};
 const input={resource:'invoices',documentId:7,customerId:8,loginToken:'abc.def.ghi'};
 let calls=0;
 const fixture:typeof fetch=async(url)=>{
   calls++;
   const path=new URL(String(url)).pathname;
   if(path==='/api/General/GenerationVersion')return Response.json({GenerationVersion:'101',LockNumber:'fixture'});
   if(path==='/api/IsAuthorized')return Response.json(true);
   return Response.json({InvoiceID:7,Number:11,Date:'2026-01-02',CustomerRef:9,CurrencyRef:3,Price:1,InvoiceItems:[]});
 };
 await assert.rejects(readSepidarV101DocumentPreview(cfg,{...input,documentId:'../orders'},fixture),/DOCUMENT_SELECTION_INVALID/);
 await assert.rejects(readSepidarV101DocumentPreview({...cfg,CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'0'},input,fixture),/RESOURCE_PREVIEW_DISABLED/);
 assert.equal(calls,0);
 await assert.rejects(readSepidarV101DocumentPreview(cfg,input,fixture),/DOCUMENT_IDENTITY_MISMATCH/);
 assert.equal(calls,3);
});

test('temporary Sepidar handle is isolated by authenticated session and configuration, and expires without sliding',()=>{
 let now=100;
 const store=createSepidarReadSessionStore(()=>now);
 const env=preflightEnv();
 const original=sepidarReadSessionBinding(env);
 assert.equal(sepidarReadSessionBinding({...env}),original);
 assert.notEqual(sepidarReadSessionBinding({...env,CRM_SEPIDAR_V101_ORIGIN:'https://other.example.test'}),original);
 const credentials={loginToken:'test-token',apiKey:'test-key'};
 const first=store.issue('staff-one:session-one',original,credentials);
 assert.notEqual(first.handle,credentials.loginToken);
 assert.deepEqual(Object.keys(first).sort(),['expiresAt','handle']);
 assert.deepEqual(store.read(first.handle,'staff-one:session-one',original),credentials);
 assert.throws(()=>store.read(first.handle,'staff-one:session-two',original),/READ_SESSION_EXPIRED/);
 assert.throws(()=>store.read(first.handle,'staff-one:session-one','changed'),/READ_SESSION_EXPIRED/);
 store.revoke(first.handle,'staff-one:session-two');
 assert.deepEqual(store.read(first.handle,'staff-one:session-one',original),credentials);
 const second=store.issue('staff-one:session-one',original,credentials);
 assert.throws(()=>store.read(first.handle,'staff-one:session-one',original),/READ_SESSION_EXPIRED/);
 now=second.expiresAt-1;
 assert.deepEqual(store.read(second.handle,'staff-one:session-one',original),credentials);
 now++;
 assert.throws(()=>store.read(second.handle,'staff-one:session-one',original),/READ_SESSION_EXPIRED/);
 const third=store.issue('staff-one:session-one',original,credentials);
 store.revoke(third.handle,'staff-one:session-one');
 assert.throws(()=>store.read(third.handle,'staff-one:session-one',original),/READ_SESSION_EXPIRED/);
});
