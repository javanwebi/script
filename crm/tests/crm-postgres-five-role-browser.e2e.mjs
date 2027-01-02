// Real browser/API role journey against the disposable PostgreSQL CRM database.
// No API route is mocked: staff login, queue, portal decisions, finance and warehouse
// mutations all pass through the production Express handlers and Postgres repository.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { chromium } from 'playwright';

const dbUrl=process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL||'';
assert.ok(dbUrl,'CRM_ROUNDTRIP_TEST_DATABASE_URL is required');
const parsed=new URL(dbUrl);
assert.ok(['127.0.0.1','localhost'].includes(parsed.hostname),'browser E2E is restricted to local disposable PostgreSQL');
assert.equal(parsed.pathname,'/sanatpish_crm','browser E2E must never target a production database');
Object.assign(process.env,{
 DATABASE_URL:dbUrl,DATA_BACKEND:'postgres',DATABASE_SCHEMA:'crm',DATABASE_ENV:'test',
 DATABASE_SSL:'disable',CRM_RUNTIME_BACKEND:'postgres',CRM_PREVIEW_MODE:'0',CRM_TEST_MODE:'true',
 NODE_ENV:'test',PORT:'0'
});
const now=new Date().toISOString(),suffix=String(Date.now()),binding='b'.repeat(64);
const password='CI-only-Role-Password-2027';
const staff=[
 {key:'sales',username:'ci-sales-'+suffix,name:'کارشناس فروش آزمون',role:'online_sales',viewport:{width:1440,height:960}},
 {key:'manager',username:'ci-manager-'+suffix,name:'مدیر فروش آزمون',role:'sales_manager',viewport:{width:1440,height:960}},
 {key:'finance',username:'ci-finance-'+suffix,name:'مالی آزمون',role:'finance',viewport:{width:1280,height:900}},
 {key:'warehouse',username:'ci-warehouse-'+suffix,name:'انبار آزمون',role:'warehouse',viewport:{width:390,height:844}}
];
const contactA='five-role-contact-a-'+suffix,contactB='five-role-contact-b-'+suffix;
const keyA='crm:'+contactA,keyB='crm:'+contactB;
const orderId='five-role-order-a-'+suffix,orderLineId='five-role-line-a-'+suffix;
const sku='FIVE-ROLE-SKU-'+suffix,locationId='five-role-location-'+suffix;
const docs={a:'780001'+suffix.slice(-2),b:'780002'+suffix.slice(-2),expired:'780003'+suffix.slice(-2)};
const apiKeyRecord=(await import('../server/security.ts')).generateApiKey('sp_live_ci');
const {PostgresCrmRepository}=await import('../server/postgresRepository.ts');
const {buildDefaultRoles}=await import('../server/schemaV3.ts');
const {hashPassword}=await import('../server/security.ts');
const {database,closeDatabase}=await import('../../server/db/connection.ts');
const {CRM_NATIVE_INVENTORY_BINDING}=await import('../server/inventoryReservationService.ts');
const repository=new PostgresCrmRepository();
const roles=buildDefaultRoles(now);
const roleByCode=new Map(roles.map(role=>[role.code,role]));
const users=staff.map((person,index)=>{
 const role=roleByCode.get(person.role);
 assert.ok(role,'required role fixture exists: '+person.role);
 return {id:'five-role-user-'+person.key+'-'+suffix,fullName:person.name,username:person.username,email:person.username+'@ci.invalid',
  mobile:'0912'+String((Number(suffix.slice(-7))+index)%10000000).padStart(7,'0'),jobTitle:person.name,departmentId:undefined,roleIds:[role.id],dataScope:role.defaultDataScope,
  commercialLimits:role.defaultCommercialLimits,passwordHash:hashPassword(password),isActive:true,isPrimaryAdmin:false,
  createdAt:now,updatedAt:now,revision:1};
});
const userByKey=new Map(staff.map((person,i)=>[person.key,users[i]]));
const gradeEPriceListId=(await database().query("SELECT id FROM crm.price_lists WHERE code='E' ORDER BY id LIMIT 1")).rows[0]?.id;
assert.ok(gradeEPriceListId,'isolated PostgreSQL fixture must use the actual seeded grade E price list');
const contact=(id,name,portalKey,partyRef)=>({
 id,sourceSystem:'crm',name,type:'company',companyName:name,owner:staff[0].name,gradeCode:'E',priceListId:gradeEPriceListId,
 paymentProfile:{allowedMethods:['cash'],defaultMethod:'cash',cashDiscountPercent:0,creditLimit:0,creditUsed:0,creditTermDays:0,checkLimit:0,checkMaxDays:0,activeChecksCount:0,activeChecksAmount:0},
 portalAccount:{enabled:true,siteUrl:'https://ci.invalid',username:portalKey,portalUserId:'crm:'+id,status:'active',activatedAt:now},
 createdAtDate:now,rawDate:now,updatedAt:now,externalId:undefined,customerCode:String(partyRef),accountingCode:String(partyRef),isArchived:false
});
const contactRecords=[contact(contactA,'مشتری آزمون A',keyA,1101),contact(contactB,'مشتری آزمون B',keyB,1102)];
const customerPassword='CI-only-Customer-Portal-2027!';
const customerAuth=[
 {key:'A',id:randomUUID(),username:'ci-customer-a-'+suffix,phone:'09120000011',phoneE164:'+989120000011',password:customerPassword,name:'مشتری آزمون A',company:'شرکت آزمون A',contactId:contactA},
 {key:'B',id:randomUUID(),username:'ci-customer-b-'+suffix,phone:'09120000012',phoneE164:'+989120000012',password:customerPassword,name:'مشتری آزمون B',company:'شرکت آزمون B',contactId:contactB}
];
const order={
 id:orderId,orderNumber:'FIVE-ROLE-ORDER-'+suffix,sourceSystem:'crm',channel:'website_sanatpish',contactId:contactA,customerName:'مشتری آزمون A',
 items:[{id:orderLineId,sku,title:'کالای آزمون مشترک',quantity:4,unit:'عدد',unitPrice:1000,totalPrice:4000,priceSource:'sanatpish_catalog',suppliedQuantity:0,shippedQuantity:0,returnedQuantity:0,supplyStatus:'available'}],
 currency:'TOMAN',subtotal:4000,discount:0,taxEnabled:false,taxPercent:0,taxAmount:0,shippingCost:0,payableAmount:4000,
 paymentTermsSummary:'نقد',paymentMethod:'cash',paymentLegs:[],financialStatus:'unpaid',supplyStatus:'ready',shippingStatus:'preparing',
 status:'confirmed',priceLocked:true,createdBy:staff[0].name,createdAt:now,updatedAt:now,revision:1,history:[]
};
const websiteInquiry={id:'five-role-web-inquiry-'+suffix,code:'WEB-FIVE-'+suffix,sourceSystem:'sanatpish',channel:'website_sanatpish',
 contactId:contactA,customerName:'مشتری آزمون A',assignedUserId:users[0].id,assignedExpert:staff[0].name,priority:'normal',status:'new',
 items:[{id:'five-web-item-'+suffix,sku,title:'کالای آزمون مشترک',quantity:1,unit:'عدد',unitPrice:1000,totalPrice:1000,priceSource:'sanatpish_catalog'}],
 notes:'استعلام وب fixture واقعی PostgreSQL',slaDeadlineAt:new Date(Date.now()-3600_000).toISOString(),createdBy:'درگاه سایت',createdAt:now,updatedAt:now,revision:1,history:[]};
const preservableContacts=await database().query(`
 SELECT c.id
 FROM crm.contacts c
 LEFT JOIN crm.price_lists p ON p.id=c.price_list_id
 WHERE NULLIF(BTRIM(c.name),'') IS NOT NULL
   AND (c.price_list_id IS NULL OR p.id IS NOT NULL)
`);
const preservableContactIds=new Set(preservableContacts.rows.map(row=>String(row.id)));
await repository.update(['roles','users','contacts','websiteIntegration','inquiries','orders','priceLists'],db=>{
 db.roles=roles;
 db.users=[...db.users.filter(x=>!String(x.username).startsWith('ci-sales-')&&!String(x.username).startsWith('ci-manager-')&&!String(x.username).startsWith('ci-finance-')&&!String(x.username).startsWith('ci-warehouse-')),...users];
 // This disposable browser journey owns its full contact fixture; never carry default placeholder contacts into PostgreSQL.
 // Keep valid pre-existing contacts referenced by historical proformas; exclude only invalid default placeholders.
 db.contacts=[...db.contacts.filter(x=>preservableContactIds.has(String(x.id))&&x.id!==contactA&&x.id!==contactB),...contactRecords];
 db.orders=[...db.orders.filter(x=>x.id!==orderId),order];
 db.inquiries=[...db.inquiries.filter(x=>x.id!==websiteInquiry.id),websiteInquiry];
 db.websiteIntegration.apiKeys=[...(db.websiteIntegration.apiKeys||[]).filter(x=>x.id!=='five-role-api-'+suffix),
  {id:'five-role-api-'+suffix,name:'CI five-role portal',preview:apiKeyRecord.preview,hash:apiKeyRecord.hash,scopes:['portal:read'],createdAt:now,isActive:true}];

});
const client=await database().connect();
try{
 await client.query(`INSERT INTO crm.sepidyar_v1_sync_config(id,source_binding,origin,resources,encrypted_credentials,enabled,generation,state)
  VALUES(1,$1,'https://ci.invalid',ARRAY['products','warehouses','stockSummary','quotations','invoices']::text[],'ci-fixture',true,1,'ok')
  ON CONFLICT(id) DO UPDATE SET source_binding=EXCLUDED.source_binding,origin=EXCLUDED.origin,resources=EXCLUDED.resources,encrypted_credentials='ci-fixture',enabled=true,generation=1,state='ok'`,[binding]);
 for(const resource of ['products','warehouses','stockSummary','quotations','invoices']){
  await client.query(`INSERT INTO crm.sepidyar_v1_sync_resource_state(source_binding,resource,generation,state,last_success_at,last_row_count)
   VALUES($1,$2,1,'ok',now(),1) ON CONFLICT(source_binding,resource) DO UPDATE SET generation=1,state='ok',last_success_at=now(),last_row_count=1`,[binding,resource]);
 }
 await client.query(`INSERT INTO crm.sepidyar_v1_products(source_binding,external_id,code,title,unit_title,unit_ref,sellable,is_active,generation,read_at)
  VALUES($1,9001,$2,'کالای آزمون مشترک','عدد',1,true,true,1,now())
  ON CONFLICT(source_binding,external_id) DO UPDATE SET code=EXCLUDED.code,title=EXCLUDED.title,unit_title='عدد',unit_ref=1,sellable=true,is_active=true,generation=1,read_at=now()`,[binding,sku]);
 await client.query(`INSERT INTO crm.sepidyar_v1_warehouses(source_binding,external_id,code,title,is_active,generation,read_at)
  VALUES($1,9002,'9002','انبار آزمون',true,1,now())
  ON CONFLICT(source_binding,external_id) DO UPDATE SET code='9002',title='انبار آزمون',is_active=true,generation=1,read_at=now()`,[binding]);
 for(const [contactId,party] of [[contactA,'1101'],[contactB,'1102']]){
  await client.query(`INSERT INTO crm.sepidar_customer_links(source_binding,contact_id,source_customer_id,accounting_code,generation,approved_by)
   VALUES($1,$2,$3,$3,1,'ci-five-role') ON CONFLICT(source_binding,contact_id) DO UPDATE SET source_customer_id=EXCLUDED.source_customer_id,accounting_code=EXCLUDED.accounting_code,generation=1,approved_by='ci-five-role'`,
   [binding,contactId,party]);
 }
 await client.query(`INSERT INTO crm.sepidyar_v1_reference_records(source_binding,resource,external_id,title,generation,read_at)
  VALUES($1,'currencies',1,'ریال',1,now()) ON CONFLICT(source_binding,resource,external_id) DO UPDATE SET title='ریال',generation=1,read_at=now()`,[binding]);
 for(const [kind,id,party,expiry,status,sentAt] of [
  ['a',docs.a,'1101','2099-12-31','needs_review',null],
  ['b',docs.b,'1102','2099-12-31','needs_review',null],
  ['expired',docs.expired,'1101','2020-01-01','sent',new Date(Date.now()-48*3600_000).toISOString()]
 ]){
  await client.query(`INSERT INTO crm.sepidyar_v1_sales_documents(source_binding,resource,external_id,customer_party_ref,customer_name,document_number,document_date,creation_date,expiration_date,currency_ref,price,net_price,closed,fiscal_year_ref,generation,read_at)
   VALUES($1,'quotations',$2,$3,$4,$5,'2027-01-02','2027-01-02T10:00:00Z',$6,1,4000,4000,false,1405,1,now())
   ON CONFLICT(source_binding,resource,external_id) DO UPDATE SET customer_party_ref=EXCLUDED.customer_party_ref,customer_name=EXCLUDED.customer_name,document_number=EXCLUDED.document_number,document_date=EXCLUDED.document_date,creation_date=EXCLUDED.creation_date,expiration_date=EXCLUDED.expiration_date,currency_ref=1,price=4000,net_price=4000,closed=false,generation=1,read_at=now()`,
   [binding,id,party,kind==='a'?'مشتری آزمون A':'مشتری آزمون B','PF-CI-'+kind+'-'+suffix,expiry]);
  await client.query(`INSERT INTO crm.sepidyar_v1_sales_document_items(source_binding,resource,document_external_id,external_id,item_ref,stock_ref,quantity,fee,net_price,unit_title,item_code,item_title,generation,read_at)
   VALUES($1,'quotations',$2,$3,9001,9002,4,1000,4000,'عدد',$4,'کالای آزمون مشترک',1,now())
   ON CONFLICT(source_binding,resource,document_external_id,external_id) DO UPDATE SET item_ref=9001,stock_ref=9002,quantity=4,fee=1000,net_price=4000,unit_title='عدد',item_code=$4,item_title='کالای آزمون مشترک',generation=1,read_at=now()`,
   [binding,id,Number(id)+1,sku]);
  await client.query(`INSERT INTO crm.sepidyar_v1_proforma_delivery(source_binding,external_document_id,contact_id,source_fingerprint,status,sent_at,created_at,updated_at)
   VALUES($1,$2,$3,$4,$5,$6,now(),now()) ON CONFLICT(source_binding,external_document_id) DO UPDATE SET contact_id=EXCLUDED.contact_id,source_fingerprint=EXCLUDED.source_fingerprint,status=EXCLUDED.status,sent_at=EXCLUDED.sent_at,updated_at=now()`,
   [binding,id,kind==='b'?contactB:contactA,'ci-fingerprint-'+kind,status,sentAt]);
 }
 await client.query(`INSERT INTO crm.sepidyar_v1_stock_balances(source_binding,external_id,item_ref,warehouse_ref,tracing_ref,unit_ref,fiscal_year_ref,input_quantity,output_quantity,quantity,sale_quantity,sale_with_reserve_quantity,feed_from_closing_operation,item_code,item_title,stock_code,stock_title,unit_title,fiscal_year_title,generation,read_at)
  VALUES($1,900001,9001,9002,NULL,1,1405,100,0,100,100,100,false,$2,'کالای آزمون مشترک',9002,'انبار آزمون','عدد','سال ۱۴۰۵',1,now())
  ON CONFLICT(source_binding,external_id) DO UPDATE SET quantity=100,generation=1,read_at=now()`,[binding,sku]);
 await client.query(`INSERT INTO crm.inventory_locations(id,source_binding,location_code,warehouse_name,is_active)
  VALUES($1,$2,$3,'انبار آزمون A',true) ON CONFLICT(id) DO NOTHING`,[locationId,CRM_NATIVE_INVENTORY_BINDING,'FIVE-LOC-'+suffix]);
 await client.query(`INSERT INTO crm.inventory_stock_ledger(source_binding,sku,location_id,warehouse_name,event_type,quantity_delta,quantity_after,reference_type,reference_id,reason,note)
  VALUES($1,$2,$3,'انبار آزمون A','receipt',4,4,'receipt',$4,'CI stock receipt',$5)`,
  [CRM_NATIVE_INVENTORY_BINDING,sku,locationId,'FIVE-RECEIPT-'+suffix,JSON.stringify({unit:'عدد',fixture:true})]);

 // Minimal isolated website identity projection. Password verification is exercised
 // through the public site's login form and Supabase Auth protocol, not an x-api-key.
 await client.query(`
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE SCHEMA IF NOT EXISTS app_private;
  CREATE TABLE IF NOT EXISTS auth.users(
   id uuid PRIMARY KEY,phone text,email text,raw_app_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
   raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,phone_confirmed_at timestamptz,
   created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS public.user_profiles(
   id uuid PRIMARY KEY,legacy_user_id text UNIQUE,phone text UNIQUE,email text UNIQUE,username text UNIQUE,
   full_name text NOT NULL DEFAULT '',company_name text,role text NOT NULL DEFAULT 'client',status text NOT NULL DEFAULT 'active',
   preferences jsonb NOT NULL DEFAULT '{}'::jsonb,approved_b2b boolean NOT NULL DEFAULT false,
   can_view_prices boolean NOT NULL DEFAULT false,can_view_stock boolean NOT NULL DEFAULT false,
   credit_limit numeric NOT NULL DEFAULT 0,credit_used numeric NOT NULL DEFAULT 0,wallet_balance numeric NOT NULL DEFAULT 0,
   club_points integer NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS public.user_addresses(
   id text PRIMARY KEY,legacy_id text,user_id uuid NOT NULL,active boolean NOT NULL DEFAULT true,title text,province text,city text,
   full_address text,postal_code text,recipient_name text,recipient_phone text
  );
  CREATE TABLE IF NOT EXISTS app_private.portal_users(
   id text PRIMARY KEY,auth_user_id uuid UNIQUE,payload jsonb NOT NULL,active boolean NOT NULL DEFAULT true
  );
  CREATE TABLE IF NOT EXISTS app_private.portal_version(
   singleton boolean PRIMARY KEY DEFAULT true,revision bigint NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS app_private.rate_limits(
   bucket text PRIMARY KEY,attempts integer NOT NULL DEFAULT 0,expires_at timestamptz NOT NULL
  );
  INSERT INTO app_private.portal_version(singleton,revision) VALUES(true,0) ON CONFLICT(singleton) DO NOTHING;
  CREATE TABLE IF NOT EXISTS app_private.document_versions(
   namespace text NOT NULL,scope_id text NOT NULL,version bigint NOT NULL DEFAULT 0,content_sha256 text,
   value_kind text NOT NULL DEFAULT 'object',updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(namespace,scope_id)
  );
  CREATE TABLE IF NOT EXISTS app_private.legacy_otp(id text PRIMARY KEY,payload jsonb NOT NULL);
  CREATE TABLE IF NOT EXISTS public.crm_customers(
   id text PRIMARY KEY,auth_user_id uuid UNIQUE,name text NOT NULL,phone text NOT NULL,approved_b2b boolean NOT NULL DEFAULT true
  );
  ALTER TABLE public.crm_customers ADD COLUMN IF NOT EXISTS auth_user_id uuid;
 `);
 for(const customer of customerAuth){
  const preferences={onboardingCompleted:true,favoriteBrands:[],businessType:'industrial',approvedB2B:true};
  const portalUser={id:customer.contactId,authUserId:customer.id,username:customer.username,phone:customer.phone,
   fullName:customer.name,companyName:customer.company,role:'wholesale',approvedB2B:true,active:true,...preferences};
  await client.query(`INSERT INTO auth.users(id,phone,raw_app_meta_data,raw_user_meta_data,phone_confirmed_at)
   VALUES($1,$2,'{"provider":"phone","providers":["phone"]}'::jsonb,'{}'::jsonb,now())
   ON CONFLICT(id) DO UPDATE SET phone=EXCLUDED.phone,phone_confirmed_at=now()`,[customer.id,customer.phoneE164]);
  await client.query(`INSERT INTO public.user_profiles(id,legacy_user_id,phone,username,full_name,company_name,role,status,preferences,approved_b2b,can_view_prices,can_view_stock)
   VALUES($1,$2,$3,$4,$5,$6,'club','active',$7::jsonb,true,true,true)
   ON CONFLICT(id) DO UPDATE SET phone=EXCLUDED.phone,username=EXCLUDED.username,full_name=EXCLUDED.full_name,
    company_name=EXCLUDED.company_name,role='club',status='active',preferences=EXCLUDED.preferences,approved_b2b=true,
    can_view_prices=true,can_view_stock=true`,
   [customer.id,customer.contactId,customer.phone,customer.username,customer.name,customer.company,JSON.stringify(preferences)]);
  await client.query(`INSERT INTO app_private.portal_users(id,auth_user_id,payload,active)
   VALUES($1,$2,$3::jsonb,true) ON CONFLICT(id) DO UPDATE SET auth_user_id=EXCLUDED.auth_user_id,payload=EXCLUDED.payload,active=true`,
   [customer.contactId,customer.id,JSON.stringify(portalUser)]);
  await client.query(`INSERT INTO public.crm_customers(id,auth_user_id,name,phone,approved_b2b)
   VALUES($1,$2,$3,$4,true) ON CONFLICT(id) DO UPDATE SET auth_user_id=EXCLUDED.auth_user_id,name=EXCLUDED.name,phone=EXCLUDED.phone,approved_b2b=true`,
   [customer.contactId,customer.id,customer.name,customer.phone]);
 }
}finally{client.release();}

const {app,createCrmHttpServer}=await import('../server.ts');
const {startRealtimeBroadcaster,stopRealtimeBroadcaster,getPortalRealtimeClientState}=await import('../server/realtimeEventService.ts');
app.use(express.static(resolve('crm/dist')));
app.get('*',(_req,res)=>res.sendFile(resolve('crm/dist/index.html')));
const server=createCrmHttpServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const address=server.address();assert.ok(address&&typeof address!=='string');
const base='http://127.0.0.1:'+address.port;

// A local Supabase Auth protocol fixture issues independent customer sessions for
// the real website login form. It is isolated to this CI process and never accepts
// staff/API credentials or any production account.
const authTokens=new Map(),refreshTokens=new Map();
const authServer=createServer(async(req,res)=>{
 const send=(status,value)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(value));};
 let body={};
 if(req.method==='POST'){
  let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>100_000)break;}
  try{body=JSON.parse(raw||'{}');}catch{return send(400,{message:'invalid json'});}
 }
 const url=new URL(req.url||'/', 'http://auth.local');
 if(req.method==='POST'&&url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password'){
  const customer=customerAuth.find(x=>x.phoneE164===body.phone);
  if(!customer||body.password!==customer.password)return send(400,{msg:'Invalid login credentials',message:'Invalid login credentials'});
  const user={id:customer.id,aud:'authenticated',role:'authenticated',email:null,phone:customer.phoneE164,
   app_metadata:{provider:'phone',providers:['phone']},user_metadata:{},created_at:now,updated_at:now,
   phone_confirmed_at:now,identities:[]};
  const access='ci-access-'+randomUUID(),refresh='ci-refresh-'+randomUUID();
  authTokens.set(access,user);refreshTokens.set(refresh,user);
  return send(200,{access_token:access,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:refresh,user});
 }
 if(req.method==='POST'&&url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='refresh_token'){
  const user=refreshTokens.get(String(body.refresh_token||''));if(!user)return send(400,{message:'invalid refresh token'});
  const access='ci-access-'+randomUUID(),refresh='ci-refresh-'+randomUUID();
  authTokens.set(access,user);refreshTokens.set(refresh,user);
  return send(200,{access_token:access,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:refresh,user});
 }
 if(req.method==='GET'&&url.pathname==='/auth/v1/user'){
  const access=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  const user=authTokens.get(access);return user?send(200,user):send(401,{message:'invalid token'});
 }
 if(req.method==='POST'&&url.pathname==='/auth/v1/logout'){res.statusCode=204;return res.end();}
 return send(404,{message:'auth endpoint not found'});
});
await new Promise((resolve,reject)=>{authServer.once('error',reject);authServer.listen(0,'127.0.0.1',resolve);});
const authAddress=authServer.address();assert.ok(authAddress&&typeof authAddress!=='string');
Object.assign(process.env,{
 SUPABASE_URL:'http://127.0.0.1:'+authAddress.port,SUPABASE_PUBLISHABLE_KEY:'ci-public-anon-key',
 CRM_PORTAL_API_BASE_URL:base,CRM_WEBSITE_API_KEY:apiKeyRecord.plaintext
});
const {default:portalHandler}=await import('../../api/portal.ts');
const siteApp=express();
siteApp.use(express.json({limit:'2mb'}));
siteApp.all('/api/portal',portalHandler);
siteApp.use(express.static(resolve('dist')));
siteApp.get('*',(_req,res)=>res.sendFile(resolve('dist/index.html')));
const siteServer=createServer(siteApp);
await new Promise((resolve,reject)=>{siteServer.once('error',reject);siteServer.listen(0,'127.0.0.1',resolve);});
const siteAddress=siteServer.address();assert.ok(siteAddress&&typeof siteAddress!=='string');
const siteBase='http://127.0.0.1:'+siteAddress.port;
const proxyWss=new WebSocketServer({noServer:true});
const portalProxyPairs=new Set();
const portalProxyDiagnostics=[];
siteServer.on('upgrade',(req,socket,head)=>{
 const requestUrl=new URL(req.url||'/',siteBase);
 if(requestUrl.pathname!=='/crm/api/crm/realtime'){socket.destroy();return;}
 const browserOrigin=String(req.headers.origin||'');
 if(!browserOrigin||new URL(browserOrigin).origin!==siteBase){
  socket.write('HTTP/1.1 403 Forbidden\\r\\nConnection: close\\r\\n\\r\\n');socket.destroy();return;
 }
 proxyWss.handleUpgrade(req,socket,head,client=>{
  const target=base.replace(/^http:/,'ws:')+requestUrl.pathname.slice('/crm'.length)+requestUrl.search;
  const upstream=new WebSocket(target,{origin:base});
  const diagnostics={browserOriginValid:true,upstreamOriginMatchesHost:true,upgradeStatus:null,upstreamCloseCode:null,clientCloseCode:null,upstreamMessageCount:0,clientMessageCount:0,upstreamBinary:null,clientBinary:null,lastUpstreamType:null};
  portalProxyDiagnostics.push(diagnostics);
  const pair={client,upstream,diagnostics};portalProxyPairs.add(pair);
  const pending=[];
  client.on('message',(data,isBinary)=>{diagnostics.clientBinary=isBinary;if(upstream.readyState===WebSocket.OPEN){upstream.send(data,{binary:isBinary});diagnostics.clientMessageCount++;}else pending.push({data,isBinary});});
  upstream.on('open',()=>{diagnostics.upgradeStatus=101;for(const item of pending.splice(0))upstream.send(item.data,{binary:item.isBinary});});
  upstream.on('unexpected-response',(_request,response)=>{diagnostics.upgradeStatus=response.statusCode??null;response.resume();});
  upstream.on('message',(data,isBinary)=>{diagnostics.upstreamMessageCount++;diagnostics.upstreamBinary=isBinary;try{const parsed=JSON.parse(data.toString());diagnostics.lastUpstreamType=typeof parsed?.type==='string'?parsed.type:null;}catch{}if(client.readyState===WebSocket.OPEN){client.send(data,{binary:isBinary});diagnostics.clientMessageCount++;}});
  const cleanup=()=>{portalProxyPairs.delete(pair);if(client.readyState===WebSocket.OPEN)client.close();if(upstream.readyState===WebSocket.OPEN)upstream.close();};
  client.on('close',code=>{diagnostics.clientCloseCode=code;cleanup();});
  upstream.on('close',code=>{diagnostics.upstreamCloseCode=code;cleanup();});
  upstream.on('error',()=>cleanup());
 });
});
const browser=await chromium.launch({headless:true});
startRealtimeBroadcaster();
const contexts=new Map(),tokens=new Map(),pages=new Map(),effectiveByKey=new Map();
async function login(person){
 const context=await browser.newContext({viewport:person.viewport,deviceScaleFactor:1,colorScheme:'light'});
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 const page=await context.newPage();pages.set(person.key,page);
 let documentRequests=0;page.on('request',req=>{if(req.resourceType()==='document')documentRequests++;});
 const runtimeDiagnostics={pageErrors:[],consoleErrors:[],apiResponses:[],failedRequests:[]};
 const safeDiagnostic=value=>String(value||'').replace(/Bearer\s+\S+/gi,'Bearer [redacted]')
  .replace(/((?:token|secret|password)\s*[:=]\s*)[^,;\s]+/gi,'$1[redacted]').slice(0,240);
 page.on('pageerror',error=>runtimeDiagnostics.pageErrors.push(safeDiagnostic(error?.message)));
 page.on('console',message=>{if(message.type()==='error')runtimeDiagnostics.consoleErrors.push(safeDiagnostic(message.text()));});
 page.on('requestfailed',request=>{
  const url=new URL(request.url());
  if(url.pathname.startsWith('/api/'))runtimeDiagnostics.failedRequests.push({method:request.method(),path:url.pathname,error:safeDiagnostic(request.failure()?.errorText)});
 });
 page.on('response',async response=>{
  const url=new URL(response.url());
  if(!url.pathname.startsWith('/api/'))return;
  const relevant=/^\/api\/(?:auth|crm|permissions|bootstrap|status)(?:\/|$)/i.test(url.pathname);
  if(!relevant)return;
  const record={method:response.request().method(),path:url.pathname,status:response.status()};
  if(response.status()>=400){
   try{const body=await response.json();record.code=safeDiagnostic(body?.code);record.error=safeDiagnostic(body?.error);}catch{}
  } else if(url.pathname==='/api/crm/bootstrap'&&url.searchParams.get('delta')==='1'){
   try{
    const body=await response.json();
    const dataKeys=Object.keys(body?.data||{}),hashKeys=Object.keys(body?.hashes||{});
    record.dataKeys=dataKeys;record.hashKeys=hashKeys;
    record.missingKeys=hashKeys.filter(key=>!Object.hasOwn(body?.data||{},key));
   }catch{record.body='unreadable';}
  }
  runtimeDiagnostics.apiResponses.push(record);
 });
 // Install diagnostics before the first navigation so they observe the actual React document.
 await page.addInitScript(() => {
  const trace=[];let nextNodeId=1;const ids=new WeakMap();
  const id=node=>{if(!ids.has(node))ids.set(node,nextNodeId++);return ids.get(node);};
  Object.defineProperty(window,'__crmLoginTrace',{value:trace,configurable:false});
  const isIdentifier=target=>target instanceof HTMLInputElement&&target.placeholder==='username or email';
  for(const type of ['keydown','beforeinput','input','change','focus','blur']){
   document.addEventListener(type,event=>{
    if(!isIdentifier(event.target))return;
    const target=event.target;
    trace.push({type,key:type==='keydown'?event.key:undefined,value:target.value,node:id(target),trusted:event.isTrusted,connected:target.isConnected});
   },true);
  }
  new MutationObserver(records=>{
   for(const record of records){
    for(const node of record.removedNodes)if(node instanceof HTMLElement){
     const inputs=node.matches?.('input[placeholder="username or email"]')?[node]:Array.from(node.querySelectorAll?.('input[placeholder="username or email"]')||[]);
     for(const input of inputs)trace.push({type:'removed',node:id(input),value:input.value});
    }
    for(const node of record.addedNodes)if(node instanceof HTMLElement){
     const inputs=node.matches?.('input[placeholder="username or email"]')?[node]:Array.from(node.querySelectorAll?.('input[placeholder="username or email"]')||[]);
     for(const input of inputs)trace.push({type:'added',node:id(input),value:input.value});
    }
   }
  }).observe(document,{subtree:true,childList:true});
 });
 await page.goto(base+'/',{waitUntil:'domcontentloaded'});
 // This heading is rendered only after authStatus settles and loadingStatus becomes false.
 await page.getByText('ورود کارکنان به سامانه',{exact:true}).waitFor({state:'visible'});
 const identifierInput=page.getByPlaceholder('username or email');
 const passwordInput=page.getByPlaceholder('••••••••');
 await identifierInput.waitFor({state:'visible'});
 await page.waitForFunction(()=>{
  const input=document.querySelector('input[placeholder="username or email"]');
  return input instanceof HTMLInputElement&&input.isConnected&&!input.disabled&&input.value==='';
 });
 const initialNode=await identifierInput.evaluate(input=>({focused:document.activeElement===input,value:input.value}));
 assert.equal(initialNode.value,'',person.key+' identifier must start empty');
 await identifierInput.focus();
 await page.waitForFunction(()=>document.activeElement===document.querySelector('input[placeholder="username or email"]'));
 // Regression 1: trusted keyboard typing must preserve the first character and every subsequent character.
 await identifierInput.pressSequentially(person.username,{delay:12});
 await identifierInput.blur();
 let diagnostics=await page.evaluate(()=>{
  const trace=window.__crmLoginTrace||[];
  const inputs=Array.from(document.querySelectorAll('input[placeholder="username or email"]'));
  return {tracePresent:Array.isArray(window.__crmLoginTrace),traceCount:trace.length,trace,
   value:inputs[0]?.value??null,count:inputs.length,nodeConnected:inputs[0]?.isConnected??false,
   activePlaceholder:document.activeElement instanceof HTMLInputElement?document.activeElement.placeholder:null};
 });
 assert.ok(diagnostics.tracePresent&&diagnostics.traceCount>0,person.key+' login trace must be installed before document navigation and nonempty');
 const firstInput=diagnostics.trace.find(event=>event.type==='input');
 assert.ok(firstInput,person.key+' trusted typing must emit an input event; diagnostics='+JSON.stringify(diagnostics));
 assert.equal(firstInput.value,person.username.slice(0,1),person.key+' first input event must contain the first typed character');
 assert.equal(diagnostics.value,person.username,person.key+' username must survive trusted typing and blur; diagnostics='+JSON.stringify(diagnostics));
 assert.equal(diagnostics.count,1,person.key+' login identifier must have one mounted input');
 assert.ok(diagnostics.nodeConnected,person.key+' login identifier must remain mounted');
 assert.ok(!diagnostics.trace.some(event=>event.type==='removed'),person.key+' login identifier must not remount during typing');
 // Regression 2: native form fill must preserve values across browser-managed updates.
 await identifierInput.fill('');
 await identifierInput.fill(person.username);
 assert.equal(await identifierInput.inputValue(),person.username,person.key+' username must survive fill');
 // Regression 3: actual clipboard paste must preserve native form values across focus changes.
 await identifierInput.fill('');
 await page.evaluate(async value=>{await navigator.clipboard.writeText(value);},person.username);
 await identifierInput.focus();
 await identifierInput.press('Control+V');
 await identifierInput.blur();
 assert.equal(await identifierInput.inputValue(),person.username,person.key+' username must survive clipboard paste and blur');
 await identifierInput.focus();
 await identifierInput.fill('');
 await identifierInput.pressSequentially(person.username,{delay:12});
 await identifierInput.blur();
 assert.equal(await identifierInput.inputValue(),person.username,person.key+' final username must survive a fresh trusted typing cycle');
 await passwordInput.focus();
 await passwordInput.pressSequentially(password,{delay:8});
 await passwordInput.blur();
 assert.equal(await identifierInput.inputValue(),person.username,person.key+' username must remain populated after password input');
 assert.equal((await passwordInput.inputValue()).length,password.length,person.key+' password fixture length must remain populated');
 const authRequests=[];page.on('request',request=>{if(request.url().includes('/auth/'))authRequests.push({url:request.url(),method:request.method()});});
 const failedRequests=[];page.on('requestfailed',request=>{if(request.url().includes('/auth/'))failedRequests.push({url:request.url(),failure:request.failure()?.errorText});});
 const formValues=await page.locator('input[placeholder="username or email"]').evaluate(input=>{
  const form=input.closest('form');return {form:Boolean(form),values:Array.from(form?.querySelectorAll('input')||[]).map(el=>({
   type:el.type,placeholder:el.placeholder,hasValue:el.value.length>0,valueLength:el.value.length,required:el.required
  }))};
 });
 assert.equal(formValues.values.find(x=>x.placeholder==='username or email')?.hasValue,true,
  person.key+' username must be present in submitted form');
 assert.equal(formValues.values.find(x=>x.placeholder==='••••••••')?.valueLength,password.length,
  person.key+' password fixture length must be present in submitted form');
 // Invalid credentials must be rejected by the real authentication endpoint; never log either field.
 const invalidResponsePromise=page.waitForResponse(r=>r.url().includes('/auth/login'),{timeout:20000});
 await passwordInput.fill('incorrect-ci-password');
 await page.getByRole('button',{name:'ورود امن به میزکار'}).click();
 const invalidResponse=await invalidResponsePromise;
 assert.equal(invalidResponse.status(),401,person.key+' invalid password must be rejected by real auth');
 const invalidBody=await invalidResponse.json();
 assert.equal(invalidBody.ok,false,person.key+' invalid credentials response must be an explicit failure');
 assert.equal(typeof invalidBody.error,'string',person.key+' invalid credentials must return a public error message');
 const adoptedGenericError=invalidBody.error==='نام کاربری یا رمز عبور معتبر نیست.';
 const legacyGenericError=invalidBody.error.startsWith('نام کاربری یا رمز عبور نادرست است (')&&invalidBody.error.endsWith(' تلاش باقی‌مانده).');
 const lockedGenericError=invalidBody.error==='حساب به دلیل ۵ تلاش ناموفق به مدت ۱۵ دقیقه محدود شد.';
 assert.ok(adoptedGenericError||legacyGenericError||lockedGenericError,
  person.key+' server response must use an approved generic authentication error');
 assert.equal(invalidBody.token,undefined,person.key+' invalid credentials must not issue an auth token');
 assert.equal(invalidBody.session,undefined,person.key+' invalid credentials must not issue a session');
 assert.equal(invalidResponse.headers()['set-cookie'],undefined,person.key+' invalid credentials must not issue auth cookies');
 const loginAlert=page.getByTestId('crm-login-error');
 await loginAlert.waitFor({state:'visible'});
 assert.equal(await loginAlert.getAttribute('role'),'alert',person.key+' login errors must be announced accessibly');
 assert.equal((await loginAlert.innerText()).trim(),invalidBody.error,person.key+' UI must display the exact public server error');
 assert.equal(await identifierInput.inputValue(),person.username,person.key+' identifier must remain after rejected login');
 assert.equal(await page.getByText('ورود کارکنان به سامانه',{exact:true}).isVisible(),true,person.key+' rejected login must keep the login form active');
 await passwordInput.fill(password);
 const responsePromise=page.waitForResponse(r=>r.url().includes('/auth/login'),{timeout:20000});
 await page.getByRole('button',{name:'ورود امن به میزکار'}).click();
 let response;
 try{response=await responsePromise;}catch(error){throw new Error('login response timeout; safeForm='+JSON.stringify(formValues)+' requests='+JSON.stringify(authRequests)+' failed='+JSON.stringify(failedRequests)+' body='+String(await page.locator('body').innerText()).slice(0,1200));}
 assert.equal(response.status(),200,person.key+' real login');
 const payload=await response.json();assert.ok(payload.token);effectiveByKey.set(person.key,payload.effective);
 try {
  await page.waitForFunction(()=>{
   const shell=document.querySelector('[data-testid="crm-app-shell"]');
   const bootError=document.querySelector('[data-testid="crm-boot-error"]');
   return Boolean(shell&&shell.getClientRects().length>0) ||
    Boolean(bootError&&bootError.getClientRects().length>0);
  });
 } catch(error) {
  const state=await page.evaluate(()=>({
   shell:Boolean(document.querySelector('[data-testid="crm-app-shell"]')),
   loading:Boolean(document.querySelector('[data-testid="crm-boot-loading"]')),
   bootError:document.querySelector('[data-testid="crm-boot-error"]')?.innerText||null,
   loginVisible:Boolean(Array.from(document.querySelectorAll('h1,h2')).some(node=>node.textContent?.trim()==='ورود کارکنان به سامانه')),
   body:(document.querySelector('#root')?.innerText||'').slice(0,1200)
  }));
  throw new Error('CRM workspace did not boot after HTTP 200 login; state='+JSON.stringify(state)+' diagnostics='+JSON.stringify(runtimeDiagnostics)+' cause='+safeDiagnostic(error?.message));
 }
 const bootState=await page.evaluate(()=>{
  const shell=document.querySelector('[data-testid="crm-app-shell"]');
  return {
  shell:Boolean(shell),
  shellVisible:Boolean(shell&&shell.getClientRects().length>0),
  bootError:document.querySelector('[data-testid="crm-boot-error"]')?.innerText||null,
  loginVisible:Boolean(Array.from(document.querySelectorAll('h1,h2')).some(node=>node.textContent?.trim()==='ورود کارکنان به سامانه')),
  navigation:Boolean(document.querySelector('nav[aria-label="بخش‌ها"]')),
  navButtons:document.querySelectorAll('nav[aria-label="بخش‌ها"] button').length,
  shellLabel:shell?.getAttribute('aria-label')||null,
  body:(document.querySelector('#root')?.innerText||'').slice(0,1200)
  };
 });
 if(!bootState.shell||!bootState.shellVisible||bootState.bootError||bootState.loginVisible||!bootState.navigation||bootState.navButtons<1){
  throw new Error('CRM login token accepted but authenticated workspace is not usable; state='+JSON.stringify({...bootState,shell:Boolean(bootState.shell)})+' diagnostics='+JSON.stringify(runtimeDiagnostics));
 }
 assert.ok(payload.effective?.roleCodes?.includes(person.role),person.key+' authenticated response must carry its assigned role');
 assert.ok(bootState.shellLabel?.includes(person.name),person.key+' accessible workspace identity must match the authenticated user');
 const layout=await page.evaluate(()=>({rtl:document.documentElement.dir==='rtl'||getComputedStyle(document.body).direction==='rtl',
  width:document.documentElement.scrollWidth,innerWidth:window.innerWidth,background:getComputedStyle(document.querySelector('.crm-app-shell')||document.body).backgroundColor}));
 assert.ok(layout.rtl,person.key+' page must be RTL');
 assert.ok(layout.width<=layout.innerWidth+2,person.key+' page must not overflow');
 assert.equal(documentRequests,1,person.key+' login must not reload the document');
 const workspace=await page.locator('[data-testid="crm-app-shell"]').innerText();
 assert.ok(await page.locator('nav[aria-label="بخش‌ها"] button').count()>0,
  person.key+' authenticated workspace must expose at least one permitted navigation action');
 assert.equal(await page.locator('[data-testid="crm-boot-error"]').count(),0,person.key+' boot error must be absent');
 assert.equal(await page.getByText('ورود کارکنان به سامانه',{exact:true}).count(),0,person.key+' login form must be absent after successful authentication');
 contexts.set(person.key,context);tokens.set(person.key,payload.token);
 return {context,page,token:payload.token,documentRequests:()=>documentRequests};
}
async function staffRequest(key,method,path,body){
 const context=contexts.get(key),token=tokens.get(key);assert.ok(context&&token);
 const response=await context.request.fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{data:body})});
 return {status:response.status(),body:await response.json().catch(()=>({}))};
}
async function portalRequest(context,method,path,body){
 const response=await context.request.fetch(base+path,{method,headers:{'x-api-key':apiKeyRecord.plaintext,'Content-Type':'application/json'},...(body===undefined?{}:{data:body})});
 return {status:response.status(),body:await response.json().catch(()=>({}))};
}
test('independent sales, manager, finance, warehouse and customer A/B browser contexts execute one shared PostgreSQL journey',async t=>{
 try{
  for(const person of staff)await login(person);
  for(const person of staff){
    const revisionPolls=await pages.get(person.key).evaluate(()=>
      performance.getEntriesByType('resource').filter(entry=>
        new URL(entry.name).pathname==='/api/crm/bootstrap/version'
      ).length
    );
    assert.equal(revisionPolls,0,person.key+' must not poll CRM revisions; live updates must use the authenticated WebSocket');
  }
  // Sales role creates a genuinely in-person inquiry from the CRM browser UI.
  const salesPage=pages.get('sales');
  await salesPage.locator('nav[aria-label="بخش‌ها"]').getByRole('button',{name:'درخواست‌های فروش',exact:true}).click();
  await salesPage.locator('nav[aria-label="بخش‌ها"]').getByRole('button',{name:'فروش حضوری و تلفنی',exact:true}).click();
  await salesPage.getByRole('button',{name:'ثبت استعلام جدید',exact:true}).click();
  const inquiryModal=salesPage.locator('div.fixed.inset-0').last();
  await inquiryModal.locator('select').nth(0).selectOption('in_person');
  await inquiryModal.locator('select').nth(2).selectOption(contactA);
  await inquiryModal.locator('input[placeholder^="عنوان کالا / قطعه"]').fill('کالای آزمون مشترک');
  await inquiryModal.locator('input[placeholder="کد فنی / SKU"]').fill(sku);
  await inquiryModal.locator('input[placeholder="تعداد"]').fill('1');
  await inquiryModal.locator('input[placeholder="قیمت واحد (تومان)"]').fill('1000');
  const manualOriginMarker='CI-PUBLIC-MANUAL-'+suffix;
  await inquiryModal.locator('textarea').fill(manualOriginMarker);
  await inquiryModal.getByRole('button',{name:'ثبت استعلام',exact:true}).click();
  await salesPage.getByText('استعلام جدید با اقلام انتخابی ثبت شد.',{exact:true}).waitFor();
  const manualInquiry=(await repository.read()).inquiries.find(x=>x.notes===manualOriginMarker);
  assert.ok(manualInquiry,'sales UI must persist the manual inquiry in shared PostgreSQL');
  assert.equal(manualInquiry.channel,'in_person');
  const manualInquiryId=manualInquiry.id;
  const salesInbox=await staffRequest('sales','GET','/api/crm/inquiries');
  assert.equal(salesInbox.status,200);assert.ok(salesInbox.body.data.some(x=>x.id===websiteInquiry.id));assert.ok(salesInbox.body.data.some(x=>x.id===manualInquiryId));
  const salesPayment=await staffRequest('sales','POST','/api/crm/finance/payments',{contactId:contactA,orderId,customerName:'مشتری آزمون A',method:'cash',amount:1000,currency:'TOMAN',referenceNumber:'CI-SALES-PENDING-'+suffix});
  assert.equal(salesPayment.status,201,'sales may register a payment claim but cannot approve it');
  assert.equal(salesPayment.body.data.verificationStatus,'pending');

  // Manager role: search, review and publish a real Sepidyar fixture with a fixed amount and source identity.
  const queue=await staffRequest('manager','GET','/api/crm/sepidar/proforma-queue?q=PF-CI-a-'+suffix);
  assert.equal(queue.status,200,'Sepidar proforma queue must load from PostgreSQL: '+JSON.stringify(queue.body));assert.ok(queue.body.data.some(x=>String(x.external_document_id)===docs.a));
  // Manager reviews and publishes through the actual role-specific queue screen.
  const managerPage=pages.get('manager');
  const managerEffective=effectiveByKey.get('manager');
  assert.ok(managerEffective?.permissions?.proformas?.includes('view'),
    'manager login must expose the existing proformas:view permission; effective='+JSON.stringify(managerEffective?.permissions||{}));
  const managerNavigation=managerPage.locator('nav[aria-label="بخش‌ها"]');
  const documentsGroup=managerNavigation.getByRole('button',{name:'اسناد و سفارش‌ها',exact:true});
  // Sidebar groups are toggles, not links. Clicking an already-open group closes it;
  // inspect its accessible expanded state and only open it when necessary.
  if(await documentsGroup.getAttribute('aria-expanded')!=='true'){
    await documentsGroup.click();
    await managerPage.waitForFunction(()=>{
      const group=Array.from(document.querySelectorAll('nav[aria-label="بخش‌ها"] button'))
        .find(node=>node.getAttribute('aria-label')==='اسناد و سفارش‌ها');
      return group?.getAttribute('aria-expanded')==='true';
    });
  }
  const sepidarQueueRoute=managerNavigation.getByRole('button',{name:'کارتابل پیش‌فاکتور سپیدار',exact:true});
  if(await sepidarQueueRoute.count()===0){
    const navigationSnapshot=await managerPage.evaluate(()=>{
      const nav=document.querySelector('nav[aria-label="بخش‌ها"]');
      return {
        groups:Array.from(nav?.querySelectorAll('button.crm-nav-group')||[]).map(node=>({
          label:node.getAttribute('aria-label'),expanded:node.getAttribute('aria-expanded'),text:node.innerText
        })),
        routes:Array.from(nav?.querySelectorAll('button.crm-nav-route')||[]).map(node=>node.innerText),
        text:nav?.innerText||''
      };
    });
    throw new Error('manager proformas:view is present but queue route is not rendered; permissions='+
      JSON.stringify(managerEffective?.permissions?.proformas)+' navigation='+JSON.stringify(navigationSnapshot));
  }
  await sepidarQueueRoute.waitFor({state:'visible'});
  await sepidarQueueRoute.click();
  const managerSearch=managerPage.getByRole('searchbox',{name:/جستجوی شماره سند/});
  await managerSearch.fill('PF-CI-a-'+suffix);
  const managerRowA=managerPage.locator('article').filter({hasText:'PF-CI-a-'});
  await managerRowA.waitFor({state:'visible'});
  await managerRowA.getByRole('button',{name:'بررسی و آماده‌سازی ارسال',exact:true}).click();
  await managerRowA.getByRole('button',{name:'ارسال به پنل مشتری',exact:false}).click();
  const publishResponsePromise=managerPage.waitForResponse(response=>{
    const url=new URL(response.url());
    return response.request().method()==='POST'&&url.pathname===`/api/crm/sepidar/proforma-queue/${encodeURIComponent(docs.a)}/send`;
  },{timeout:20000});
  await managerRowA.getByRole('button',{name:'تأیید و انتشار',exact:true}).click();
  const publishResponse=await publishResponsePromise;
  const publishPayload=await publishResponse.json();
  assert.equal(publishResponse.status(),200,'manager publish endpoint must succeed: '+JSON.stringify(publishPayload));
  const sentA=await database().query('SELECT status FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=$2',[binding,docs.a]);
  assert.equal(sentA.rows[0].status,'sent','manager UI publication must persist the official document state');
  // The default work queue intentionally excludes completed sends. Verify the
  // published row in its explicit Sent filter rather than expecting it in open work.
  await managerPage.getByRole('button',{name:/^ارسال‌شده/}).click();
  const sentRowA=managerPage.locator('article').filter({hasText:'PF-CI-a-'});
  await sentRowA.waitFor({state:'visible'});
  await sentRowA.getByText('ارسال‌شده به پنل',{exact:false}).waitFor();
  const managerCannotApprovePayment=await staffRequest('manager','POST','/api/crm/finance/payments/fake/verify',{decision:'approve'});
  assert.equal(managerCannotApprovePayment.status,403);
  const automationRule=await staffRequest('manager','POST','/api/crm/automations',{
   name:'پیگیری SLA آزمون',description:'ساخت فعالیت پیگیری برای استعلام معوق fixture',
   triggerEvent:'inquiry_sla_overdue',actionType:'create_activity',targetExpertName:staff[0].name,
   actionMessageTemplate:'پیگیری فوری استعلام {{code}}'
  });
  assert.equal(automationRule.status,201);
  const automationRun=await staffRequest('manager','POST','/api/crm/automations/run',{});
  assert.equal(automationRun.status,200);assert.ok(automationRun.body.executedCount>=1);
  const automationReplay=await staffRequest('manager','POST','/api/crm/automations/run',{});
  assert.equal(automationReplay.status,200);assert.equal(automationReplay.body.executedCount,0);
  assert.ok(automationReplay.body.skippedDuplicateCount>=1);

  await managerPage.getByRole('button',{name:'نیازمند بررسی',exact:true}).click();
  await managerSearch.fill('PF-CI-b-'+suffix);
  const managerRowB=managerPage.locator('article').filter({hasText:'PF-CI-b-'});
  await managerRowB.waitFor({state:'visible'});
  await managerRowB.getByRole('button',{name:'بررسی و آماده‌سازی ارسال',exact:true}).click();
  // Moving from needs_review to ready_to_send removes the row from the
  // needs-review filter; switch to the next explicit queue state before sending.
  const queueFilters=managerPage.locator('.crm-filter-chips');
  await queueFilters.getByRole('button',{name:'آماده ارسال',exact:true}).click();
  await managerRowB.waitFor({state:'visible'});
  await managerRowB.getByRole('button',{name:'ارسال به پنل مشتری',exact:false}).click();
  const publishResponseBPromise=managerPage.waitForResponse(response=>{
    const url=new URL(response.url());
    return response.request().method()==='POST'&&url.pathname===`/api/crm/sepidar/proforma-queue/${encodeURIComponent(docs.b)}/send`;
  },{timeout:20000});
  await managerRowB.getByRole('button',{name:'تأیید و انتشار',exact:true}).click();
  const publishResponseB=await publishResponseBPromise;
  const publishPayloadB=await publishResponseB.json();
  assert.equal(publishResponseB.status(),200,'manager publish B must succeed: '+JSON.stringify(publishPayloadB));
  const sentB=await database().query('SELECT status FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=$2',[binding,docs.b]);
  assert.equal(sentB.rows[0].status,'sent');
  await managerPage.getByRole('button',{name:/^ارسال‌شده/}).click();
  const sentRowB=managerPage.locator('article').filter({hasText:'PF-CI-b-'});
  await sentRowB.waitFor({state:'visible'});
  await sentRowB.getByText('ارسال‌شده به پنل',{exact:false}).waitFor();
  // Two independent customer sessions enter through the real public website login UI.
  const customerA=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1});
  const customerB=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1});
  contexts.set('customerA',customerA);contexts.set('customerB',customerB);
  const pageA=await customerA.newPage(),pageB=await customerB.newPage();
  const customerApiKeyLeaks={a:[],b:[]};
  const customerRealtimeDiagnostics={a:{pageErrors:[],consoleErrors:[],apiResponses:[]},b:{pageErrors:[],consoleErrors:[],apiResponses:[]}};
  const browserRealtimeUrls={a:[],b:[]};
  for(const [page,leaks,key] of [[pageA,customerApiKeyLeaks.a,'a'],[pageB,customerApiKeyLeaks.b,'b']]){
   const diagnostics=customerRealtimeDiagnostics[key];
   page.on('pageerror',error=>diagnostics.pageErrors.push(String(error?.message||'').slice(0,240)));
   page.on('console',message=>{if(message.type()==='error')diagnostics.consoleErrors.push(String(message.text()||'').slice(0,240));});
   page.on('response',async response=>{
    const url=new URL(response.url());if(url.pathname!=='/api/portal')return;
    const method=response.request().method();
    if(method==='POST'||url.searchParams.get('view')==='sepidar-proformas'){
     const item={method,view:url.searchParams.get('view')||null,status:response.status(),code:null,hasTicket:false};
     try{const body=await response.json();item.code=String(body?.code||'').slice(0,100);item.hasTicket=typeof body?.ticket==='string';}catch{}
     diagnostics.apiResponses.push(item);
    }
   });
   page.on('websocket',socket=>{
    const url=new URL(socket.url());
    browserRealtimeUrls[key].push({path:url.pathname,hasTicket:url.searchParams.has('ticket'),hasCursor:url.searchParams.has('lastEventId')});
   });
   page.on('request',request=>{if(request.headers()['x-api-key'])leaks.push(new URL(request.url()).pathname);});
  }
  async function loginPublicCustomer(page,customer,key){
   const authAttempts=[];
   page.on('response',async response=>{
    if(new URL(response.url()).pathname==='/api/portal'){
     let body={};try{body=await response.json();}catch{}
     authAttempts.push({status:response.status(),success:body.success,message:body.message,role:body.user?.role,approvedB2B:body.user?.approvedB2B});
    }
   });
   await page.goto(siteBase+'/login?returnTo='+encodeURIComponent('/account?tab=orders_pricelist'),{waitUntil:'domcontentloaded'});
   await page.locator('input[name="identifier"]').fill(customer.username);
   await page.locator('input[name="password"]').fill(customer.password);
   await page.getByRole('button',{name:'ورود به پنل',exact:true}).click();
   try{await page.waitForURL(url=>url.pathname==='/account',{timeout:10000});}
   catch{
    const alerts=await page.locator('[role="alert"]').allTextContents().catch(()=>[]);
    throw new Error('public customer login did not reach /account; url='+page.url()+
      ' auth='+JSON.stringify(authAttempts)+' alerts='+JSON.stringify(alerts)+
      ' body='+String(await page.locator('body').innerText()).slice(0,1200));
   }
   const section=page.locator('section[aria-label="پیش‌فاکتورهای رسمی صادرشده در سپیدار"]');
   await section.waitFor({state:'visible'});
   await section.getByText('پیش‌فاکتورهای رسمی حسابداری',{exact:true}).waitFor();
   try{await page.getByText('اتصال زنده برقرار است',{exact:true}).waitFor({timeout:10000});}
   catch{
    const ws={urls:browserRealtimeUrls[key],body:String(await page.locator('body').innerText()).slice(0,1000)};
    throw new Error('customer realtime handshake failed; api='+JSON.stringify(diagnostics.apiResponses)+' pageErrors='+JSON.stringify(diagnostics.pageErrors)+' consoleErrors='+JSON.stringify(diagnostics.consoleErrors)+' ws='+JSON.stringify(ws)+' proxy='+JSON.stringify(portalProxyDiagnostics));
   }
   return section;
  }
  const sectionA=await loginPublicCustomer(pageA,customerAuth[0],'a');
  const sectionB=await loginPublicCustomer(pageB,customerAuth[1],'b');
  assert.deepEqual(getPortalRealtimeClientState(keyA),{registered:1,open:1},'customer A hello must correspond to one live, correctly owned portal subscriber');
  assert.deepEqual(getPortalRealtimeClientState(keyB),{registered:1,open:1},'customer B hello must correspond to one live, correctly owned portal subscriber');
  assert.equal(new URL(pageA.url()).origin,siteBase,'customer A authenticates and operates on the public website origin');
  assert.equal(new URL(pageB.url()).origin,siteBase,'customer B authenticates and operates on the public website origin');
  const aText=await sectionA.innerText(),bText=await sectionB.innerText();
  assert.ok(aText.includes('PF-CI-a-')&&aText.includes('PF-CI-expired-'),
   'customer A public UI shows its own official proforma and the expired document');
  assert.ok(!aText.includes('PF-CI-b-'),'customer A UI must not disclose B documents');
  assert.ok(bText.includes('PF-CI-b-'),'customer B public UI must show its own official proforma');
  assert.ok(!bText.includes('PF-CI-a-'),'customer B UI must not disclose A documents');
  assert.equal(customerApiKeyLeaks.a.length,0,'customer A browser must never receive the private x-api-key');
  assert.equal(customerApiKeyLeaks.b.length,0,'customer B browser must never receive the private x-api-key');

  const articleA=sectionA.locator('article').filter({hasText:'PF-CI-a-'});
  const cursorBeforeA=await sectionA.getAttribute('data-realtime-cursor');
  const viewedResponsePromise=pageA.waitForResponse(response=>{
   if(response.request().method()!=='POST'||new URL(response.url()).pathname!=='/api/portal')return false;
   try{return response.request().postDataJSON()?.action==='sepidar_proforma_viewed';}catch{return false;}
  },{timeout:20000});
  await articleA.getByRole('button',{name:'مشاهده جزئیات'}).click();
  await articleA.getByText('مبلغ نهایی',{exact:true}).waitFor();
  const viewedResponse=await viewedResponsePromise;
  const viewedPayload=await viewedResponse.json();
  assert.equal(viewedResponse.status(),200,'customer viewed action must succeed through the public session: '+JSON.stringify(viewedPayload));
  assert.equal(viewedPayload.success,true,'customer viewed action must return a real successful response');
  const viewed=await database().query('SELECT status FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=$2',[binding,docs.a]);
  assert.equal(viewed.rows[0].status,'viewed','opening the public UI document records its viewed state in PostgreSQL');
  const viewOutbox=await database().query(`SELECT id,payload->>'customerKey' AS customer_key,processed_at FROM crm."event_outbox"
   WHERE aggregate_type='portal_customer' AND aggregate_id=$1 ORDER BY created_at DESC LIMIT 1`,[contactA]);
  assert.equal(viewOutbox.rows.length,1,'viewed transition must commit its customer-scoped outbox event');
  assert.equal(viewOutbox.rows[0].customer_key,keyA,'outbox event must bind to customer A exact identity');
  await pageA.waitForFunction(previous=>{
   const section=document.querySelector('section[aria-label="پیش‌فاکتورهای رسمی صادرشده در سپیدار"]');
   const cursor=section?.getAttribute('data-realtime-cursor');
   return Boolean(cursor&&cursor!==previous);
  },cursorBeforeA,{timeout:10000});
  const firstCustomerEventId=await sectionA.getAttribute('data-realtime-cursor');
  assert.ok(firstCustomerEventId&&firstCustomerEventId!==cursorBeforeA,'public customer UI must consume a real scoped push and advance its cursor');

  // Drop both upstream WebSockets and require the public UI to reconnect with its last event cursor.
  for(const pair of [...portalProxyPairs])pair.upstream.close(1012,'CI reconnect exercise');
  await Promise.all([pageA,pageB].map(page=>page.waitForFunction(()=> {
   const body=document.body.innerText;
   return body.includes('ارتباط زنده قطع است؛ برای بازیابی، صفحه را تازه‌سازی کنید.') ||
    body.includes('ارتباط قطع شده؛ تلاش برای اتصال مجدد');
  })));
  await pageA.getByText('اتصال زنده برقرار است',{exact:true}).waitFor();
  await pageB.getByText('اتصال زنده برقرار است',{exact:true}).waitFor();
  const reconnectUrls=browserRealtimeUrls.a;
  assert.ok(reconnectUrls.length>=2&&reconnectUrls.at(-1).hasCursor,
   'public customer reconnect must resume from the last delivered event id');

  await articleA.getByRole('button',{name:'تأیید پیش‌فاکتور',exact:true}).click();
  await articleA.getByText('تأییدشده توسط شما',{exact:true}).waitFor();
  const aPersisted=await database().query('SELECT status FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=$2',[binding,docs.a]);
  assert.equal(aPersisted.rows[0].status,'approved');

  const articleB=sectionB.locator('article').filter({hasText:'PF-CI-b-'});
  const cursorBeforeBView=await sectionB.getAttribute('data-realtime-cursor');
  const cursorABeforeBView=await sectionA.getAttribute('data-realtime-cursor');
  await articleB.getByRole('button',{name:'مشاهده جزئیات'}).click();
  await articleB.getByRole('button',{name:'رد پیش‌فاکتور',exact:true}).click();
  await articleB.getByLabel('علت رد پیش‌فاکتور').fill('عدم انطباق نیاز خرید');
  await pageB.waitForFunction(previous=>{
   const section=document.querySelector('section[aria-label="پیش‌فاکتورهای رسمی صادرشده در سپیدار"]');
   const cursor=section?.getAttribute('data-realtime-cursor');
   return Boolean(cursor&&cursor!==previous);
  },cursorBeforeBView,{timeout:10000});
  assert.equal(await sectionA.getAttribute('data-realtime-cursor'),cursorABeforeBView,
   'customer B view push must not advance customer A cursor');
  const cursorBeforeBReject=await sectionB.getAttribute('data-realtime-cursor');
  const cursorABeforeBReject=await sectionA.getAttribute('data-realtime-cursor');
  await articleB.getByRole('button',{name:'ثبت رد پیش‌فاکتور',exact:true}).click();
  await articleB.getByText('ردشده توسط شما',{exact:true}).waitFor();
  const bPersisted=await database().query('SELECT status FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=$2',[binding,docs.b]);
  assert.equal(bPersisted.rows[0].status,'rejected');
  await pageB.waitForFunction(previous=>{
   const section=document.querySelector('section[aria-label="پیش‌فاکتورهای رسمی صادرشده در سپیدار"]');
   const cursor=section?.getAttribute('data-realtime-cursor');
   return Boolean(cursor&&cursor!==previous);
  },cursorBeforeBReject,{timeout:10000});
  assert.equal(await sectionA.getAttribute('data-realtime-cursor'),cursorABeforeBReject,
   'customer B decision push must not advance customer A cursor');

  const expiredArticle=sectionA.locator('article').filter({hasText:'PF-CI-expired-'});
  if(await expiredArticle.count()){
   await expiredArticle.getByRole('button',{name:'مشاهده جزئیات'}).click();
   assert.equal(await expiredArticle.getByRole('button',{name:'تأیید پیش‌فاکتور',exact:true}).isDisabled(),true,
    'expired official proforma cannot be approved from the public site UI');
  }

  // Finance role verifies the sales-created payment from the real finance workspace.
  const paymentId=salesPayment.body.data.id;
  const paymentCode=salesPayment.body.data.code;
  assert.ok(paymentCode,'sales payment must receive a stable CRM payment code');
  const financePage=pages.get('finance');
  await financePage.locator('nav[aria-label="بخش‌ها"]').getByRole('button',{name:'مالی و حسابداری',exact:true}).click();
  await financePage.locator('nav[aria-label="بخش‌ها"]').getByRole('button',{name:'بررسی پرداخت‌ها',exact:true}).click();
  const paymentRow=financePage.locator('tr').filter({hasText:paymentCode});
  await paymentRow.waitFor({state:'visible'});
  const verifyResponsePromise=financePage.waitForResponse(response=>
   response.request().method()==='POST'&&new URL(response.url()).pathname===`/api/crm/finance/payments/${paymentId}/verify`);
  await paymentRow.getByRole('button',{name:'تایید',exact:true}).click();
  const verifyResponse=await verifyResponsePromise;
  const verifyBody=await verifyResponse.json();
  assert.equal(verifyResponse.status(),200,'finance approval API must succeed: '+JSON.stringify(verifyBody));
  assert.equal(verifyBody.data?.verificationStatus,'approved','finance API must return the committed approval');
  const verifiedPayment=(await repository.read()).payments.find(x=>x.id===paymentId);
  assert.equal(verifiedPayment?.verificationStatus,'approved','finance approval must persist in PostgreSQL before UI refresh');
  await paymentRow.getByText('تایید شده',{exact:true}).waitFor();
  const financeCannotReserve=await staffRequest('finance','POST','/api/crm/inventory/reservations',{order_id:orderId,sku,quantity_reserved:1,reservation_code:'DENIED-'+suffix,expires_at:new Date(Date.now()+3600_000).toISOString()});
  assert.equal(financeCannotReserve.status,403);

  // Warehouse role: reserve at a known physical location, create shipment, pass exit control,
  // dispatch once and record a partial proof-backed delivery through production handlers.
  const reservation=await staffRequest('warehouse','POST','/api/crm/inventory/reservations',{
   order_id:orderId,contact_id:contactA,sku,quantity_reserved:4,reservation_code:'FIVE-RSV-'+suffix,
   location_id:locationId,expires_at:new Date(Date.now()+24*3600_000).toISOString()
  });
  assert.equal(reservation.status,201);
  const fulfillment=await staffRequest('manager','POST','/api/crm/fulfillment/tasks',{
   task_code:'FIVE-TASK-'+suffix,order_id:orderId,contact_id:contactA,assigned_to_name:staff[3].name,priority:'normal'
  });
  assert.equal(fulfillment.status,201,'manager assigns a warehouse fulfillment task to the warehouse role');
  const shipment=await staffRequest('warehouse','POST','/api/crm/shipments',{
   orderId,method:'freight',carrierName:'حمل‌کننده آزمایشی',trackingCode:'CI-TRACK-'+suffix,
   recipientName:'گیرنده آزمون',recipientPhone:'09120000000',deliveryAddress:'نشانی آزمایشی',
   items:[{orderItemId:orderLineId,sku,title:'کالای آزمون مشترک',quantity:4}]
  });
  assert.equal(shipment.status,201);const shipmentId=shipment.body.data.id;
  // Warehouse staff advances the fulfillment task from the real warehouse screen.
  const warehousePage=pages.get('warehouse');
  await warehousePage.locator('nav[aria-label="بخش‌ها"]').getByRole('button',{name:'کالا و عملیات',exact:true}).click();
  await warehousePage.locator('nav[aria-label="بخش‌ها"]').getByRole('button',{name:'انبار، مغایرت و قرنطینه',exact:true}).click();
  const taskSnapshot=(await repository.read()).orderFulfillmentTasks.find(x=>x.id===fulfillment.body.data.id);
  assert.ok(taskSnapshot,'fulfillment task must be persisted in shared PostgreSQL and assigned to the warehouse user');
  await warehousePage.getByRole('button',{name:'→ واگذار شده',exact:true}).click();
  await warehousePage.getByRole('button',{name:'→ در حال جمع‌آوری',exact:true}).click();
  await warehousePage.getByRole('button',{name:'→ کنترل کیفی',exact:true}).click();
  await warehousePage.getByRole('button',{name:'→ آماده ارسال',exact:true}).click();
  const taskReady=(await repository.read()).orderFulfillmentTasks.find(x=>x.id===taskSnapshot.id);
  assert.equal(taskReady?.status,'ready_for_shipping','warehouse UI must persist each role-controlled transition');
  const exit=await staffRequest('warehouse','POST','/api/crm/warehouse/exit-checks',{
   check_code:'FIVE-EXIT-'+suffix,order_id:orderId,shipment_id:shipmentId,
   line_checks:[{order_item_id:orderLineId,result:'passed'}]
  });
  assert.equal(exit.status,201);
  const exitPassed=await staffRequest('warehouse','PATCH','/api/crm/warehouse/exit-checks/'+exit.body.data.id,{status:'passed'});
  assert.equal(exitPassed.status,200);
  const dispatch=await staffRequest('warehouse','POST','/api/crm/warehouse/shipments/'+shipmentId+'/dispatch',{});
  assert.equal(dispatch.status,200);assert.equal(dispatch.body.data.physicalDispatchCommitted,true);
  const dispatchReplay=await staffRequest('warehouse','POST','/api/crm/warehouse/shipments/'+shipmentId+'/dispatch',{});
  assert.equal(dispatchReplay.status,200);assert.equal(dispatchReplay.body.data.deduplicated,true);
  const deliveredAt=new Date().toISOString();
  const delivery=await staffRequest('warehouse','POST','/api/crm/warehouse/shipments/'+shipmentId+'/deliveries',{
   delivery_id:'FIVE-DELIVERY-'+suffix,proof_reference:'POD-FIVE-'+suffix,delivered_at:deliveredAt,items:[{sku,quantity:2}]
  });
  assert.equal(delivery.status,200);assert.equal(delivery.body.data.status,'in_transit');
  await warehousePage.getByRole('button',{name:'→ ارسال شده',exact:true}).click();
  await warehousePage.getByRole('button',{name:'→ تکمیل شده',exact:true}).click();
  const taskCompleted=(await repository.read()).orderFulfillmentTasks.find(x=>x.id===taskSnapshot.id);
  assert.equal(taskCompleted?.status,'completed','warehouse UI completes the shipment task only after physical dispatch and proof-backed delivery');
  const returnRequest=await staffRequest('sales','POST','/api/crm/returns',{
   type:'partial_return',orderId,contactId:contactA,items:[{sku,quantity:1}],reasonCategory:'defect',
   reasonDetails:'درخواست مرجوعی آزمایشی پس از تحویل مستند',refundAmount:0
  });
  assert.equal(returnRequest.status,201);const returnId=returnRequest.body.data.id;
  const warehouseCannotApproveReturn=await staffRequest('warehouse','PATCH','/api/crm/returns/'+returnId,{status:'approved',resolution:'refund_requested'});
  assert.equal(warehouseCannotApproveReturn.status,403,'warehouse can receive goods but cannot decide the commercial return');
  const managerCannotReceiveReturn=await staffRequest('manager','POST','/api/crm/returns/'+returnId+'/warehouse-receipt',{});
  assert.equal(managerCannotReceiveReturn.status,403,'manager approves the return but cannot attest physical warehouse receipt');
  const returnApproved=await staffRequest('manager','PATCH','/api/crm/returns/'+returnId,{status:'approved',resolution:'refund_requested'});
  assert.equal(returnApproved.status,200);
  const returnReceived=await staffRequest('warehouse','POST','/api/crm/returns/'+returnId+'/warehouse-receipt',{});
  assert.equal(returnReceived.status,200);
  const returnCompleted=await staffRequest('manager','PATCH','/api/crm/returns/'+returnId,{
   status:'completed',resolution:'refund_requested',technicalInspectionNote:'بازرسی آزمایشی؛ کالا در قرنطینه ثبت شد'
  });
  assert.equal(returnCompleted.status,200);assert.equal(returnCompleted.body.data.quantityApplied,true);
  const warehouseCannotReadFinance=await staffRequest('warehouse','GET','/api/crm/finance/overview');
  assert.equal(warehouseCannotReadFinance.status,403);

  // Shared report reads the same persisted business records; channel and financial evidence are not inferred.
  const report=await staffRequest('manager','GET','/api/crm/bootstrap');
  assert.equal(report.status,200);assert.ok(report.body.data.orders.some(x=>x.id===orderId));assert.ok(report.body.data.payments.some(x=>x.id===paymentId));assert.ok(report.body.data.returns.some(x=>x.id===returnId&&x.status==='completed'));
  const channelEvidence=await repository.read();
  const onlineOrigin=channelEvidence.inquiries.find(x=>x.id===websiteInquiry.id);
  const offlineOrigin=channelEvidence.inquiries.find(x=>x.id===manualInquiryId);
  assert.equal(onlineOrigin?.sourceSystem,'sanatpish');assert.equal(onlineOrigin?.channel,'website_sanatpish');
  assert.equal(offlineOrigin?.channel,'in_person','in-person sales intake remains a distinct channel');
  assert.ok(Date.parse(onlineOrigin?.slaDeadlineAt||'')<Date.now(),'online inquiry SLA deadline is overdue in the persisted fixture');
  const customerIndustry=await database().query("SELECT preferences->>'businessType' AS industry FROM public.user_profiles WHERE id=$1",[customerAuth[0].id]);
  assert.equal(customerIndustry.rows[0]?.industry,'industrial','public customer identity preserves industrial customer classification');
  const ledger=await database().query(`SELECT quantity_delta::text,location_id,warehouse_name,note FROM crm.inventory_stock_ledger
   WHERE source_binding=$1 AND sku=$2 AND reference_type='shipment' AND reference_id LIKE $3`,[CRM_NATIVE_INVENTORY_BINDING,sku,shipmentId+':'+sku+'%']);
  assert.equal(ledger.rows.length,1);assert.equal(ledger.rows[0].location_id,locationId);
  const origin=JSON.parse(ledger.rows[0].note);assert.equal(origin.unit,'عدد');assert.equal(origin.orderId,orderId);assert.equal(origin.contactId,contactA);
  const persisted=await database().query(`SELECT
   (SELECT status FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=$2) AS a_status,
   (SELECT status FROM crm.sepidyar_v1_proforma_delivery WHERE source_binding=$1 AND external_document_id=$3) AS b_status,
   (SELECT verification_status FROM crm.payments WHERE id=$4) AS payment_status,
   (SELECT status FROM crm.shipments WHERE id=$5) AS shipment_status`,[binding,docs.a,docs.b,paymentId,shipmentId]);
  assert.equal(persisted.rows[0].a_status,'approved');assert.equal(persisted.rows[0].b_status,'rejected');
  assert.equal(persisted.rows[0].payment_status,'approved');assert.equal(persisted.rows[0].shipment_status,'in_transit');

  // Real browser navigation and responsive checks for every staff role; no document reload after login.
  for(const person of staff){
   const page=pages.get(person.key);
   const route=person.key==='sales'?'inquiries-online':person.key==='manager'?'sepidar-proforma-queue':person.key==='finance'?'finance':'warehouse-ops';
   await page.evaluate(id=>{window.location.hash='#crm/'+id;},route);
   await page.waitForTimeout(500);
   const desktop=await page.evaluate(()=>({dir:getComputedStyle(document.body).direction,width:document.documentElement.scrollWidth,viewport:window.innerWidth,unavailable:document.body.innerText.includes('این مسیر در دسترس نیست')}));
   assert.equal(desktop.dir,'rtl',person.key+' route remains RTL');
   assert.ok(desktop.width<=desktop.viewport+2,person.key+' desktop route fits the viewport');
   assert.equal(desktop.unavailable,false,person.key+' route must resolve to a real page');
   await page.setViewportSize({width:390,height:844});
   await page.waitForTimeout(250);
   const mobile=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:window.innerWidth,dir:getComputedStyle(document.body).direction}));
   assert.equal(mobile.dir,'rtl',person.key+' mobile route remains RTL');
   assert.ok(mobile.width<=mobile.viewport+2,person.key+' mobile route fits the viewport');
  }
  assert.equal(await database().query('SELECT count(*)::int AS n FROM crm.inventory_stock_ledger WHERE source_binding=$1 AND sku=$2 AND event_type=\'ship\' AND reference_type=\'shipment\' AND reference_id LIKE $3',[CRM_NATIVE_INVENTORY_BINDING,sku,shipmentId+':'+sku+'%']).then(x=>x.rows[0].n),1);
 }finally{
  stopRealtimeBroadcaster();
  await browser.close();
  for(const context of contexts.values())await context.close().catch(()=>{});
  for(const pair of [...portalProxyPairs]){pair.client.terminate();pair.upstream.terminate();}
  proxyWss.close();
  await new Promise(resolve=>siteServer.close(()=>resolve()));
  await new Promise(resolve=>authServer.close(()=>resolve()));
  await new Promise(resolve=>server.close(()=>resolve()));
  await closeDatabase();
 }
});
