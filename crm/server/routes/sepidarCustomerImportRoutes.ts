import { approvedSepidyarGatewayProvisioning, readSepidyarGatewayProvisioning } from '../sepidyarGatewayProvisioning.ts';
import { probeSepidyarGateway, SepidyarGatewayError } from '../sepidyarGateway.ts';
import {configureSepidarDurableSync,disableSepidarDurableSync,sepidarDurableSyncEnabled,sepidarDurableSyncStatus,readSepidarOperationalPage,readSepidarResourceSnapshotPage,readSepidarCustomerDossier} from '../sepidarDurableSync.ts';
import { createSepidarReadSessionStore, sepidarReadSessionBinding, fetchSepidarV101CustomerBatch, joinSepidarPreviewReferenceLabels, readSepidarV101DocumentPreview, previewSepidarV101Resource, verifySepidarV101Connection, isSepidarV101Resource, SEPIDAR_SELECTION_LIMIT, readSepidarV101Settings, readSepidarResourceEnv, SepidarV101Error } from '../sepidarV101Customer.ts';
import { Router } from 'express';
import { transaction } from '../../../server/db/connection.ts';
import { fetchAllSepidyarCustomers, SepidyarLoginError } from '../sepidyarLoginClient.ts';
import { applySepidyarContactSync, planSepidyarContactSync } from '../sepidyarContactSync.ts';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { filterRecordsByDataScope, hasStaffPermission, requireStaffAuth } from '../auth.ts';
import { crmRepo } from '../db.ts';
import { sepidarCustomerFeaturePolicy } from '../sepidarCustomerImport.ts';
import { verifySepidyarV1Login, SepidyarV1ReadError } from '../sepidyarV1ReadClient.ts';
import { configureSepidyarV1Sync, runSepidyarV1SyncCycle, SepidyarV1SyncServiceError, resolveSepidyarV1ContactPartyRef, readSepidyarV1ReferencePage, readSepidyarV1SalesDocumentsPage } from '../sepidyarV1SyncService.ts';

function isPublicIpv4(address:string):boolean {
  const parts=address.split('.').map(Number);
  if(parts.length!==4||parts.some(n=>!Number.isInteger(n)||n<0||n>255))return false;
  const [a,b]=parts;
  return !(a===0||a===10||a===127||a>=224||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127));
}
async function approvedGatewayTarget(origin:unknown,apiKeyHeader:unknown,env:NodeJS.ProcessEnv) {
  if(typeof origin!=='string'||origin.length>255||apiKeyHeader!=='x-api-key'&&apiKeyHeader!=='api-key')return null;
  let url:URL;
  try{url=new URL(origin);}catch{return null;}
  const insecureSepidarTarget=url.origin==='http://78.39.83.109:8585' && url.protocol==='http:' &&
    url.hostname==='78.39.83.109' && url.port==='8585';
  if(url.username||url.password||url.pathname!=='/'||url.search||url.hash)return null;
  if(insecureSepidarTarget){
    // Temporary, explicit allowlist: this one known Sepidar gateway only.
    // Never generalize HTTP access to browser-supplied hosts or private IPs.
  }else{
    if(url.protocol!=='https:'||url.port&&url.port!=='443')return null;
    const host=url.hostname.toLowerCase();
    if(host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||isIP(host))return null;
    let addresses:{address:string;family:number}[];
    try{addresses=await lookup(host,{all:true,verbatim:true});}catch{return null;}
    if(!addresses.length||addresses.some(item=>item.family===4?!isPublicIpv4(item.address):!item.address.toLowerCase().startsWith('2')&&!item.address.toLowerCase().startsWith('3')))return null;
  }
  return approvedSepidyarGatewayProvisioning(env,{version:1,enabled:true,origin:url.origin,apiKeyHeader});
}

export function createSepidarCustomerImportRouter({statusOnly=false,allowProvisionedResources=false}:{statusOnly?:boolean;allowProvisionedResources?:boolean}={}) {
  const router = Router();
  const readSessions=createSepidarReadSessionStore();
  let active = false;
  let availableAt = 0;
  router.get('/api/crm/sepidar/customer-import', requireStaffAuth, (req,res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.staffAuth?.isSuperAdmin) return res.status(403).json({ok:false});
    const policy = sepidarCustomerFeaturePolicy(process.env);
    if (!policy.allowPreview) return res.status(403).json({ok:false});
    return res.json({ok:true,allowApply:false, v101:process.env.CRM_SEPIDAR_CUSTOMER_PROTOCOL==='v101', batchEnabled:process.env.CRM_SEPIDAR_CUSTOMER_PROTOCOL==='v101'&&process.env.CRM_SEPIDAR_V101_BATCH_READ==='1'});
  });
  const resourcesPath='/api/crm/sepidar/resource-preview';
  const gatewayProvisioning=()=>allowProvisionedResources?readSepidyarGatewayProvisioning(process.env):null;
  const resourceEnv=()=>allowProvisionedResources?readSepidarResourceEnv(process.env):process.env;
  const canPreviewResources=(env:NodeJS.ProcessEnv)=>sepidarCustomerFeaturePolicy(env).allowPreview &&
    env.CRM_SEPIDAR_CUSTOMER_PROTOCOL==='v101' && env.CRM_SEPIDAR_V101_RESOURCES_PREVIEW==='1';
  const batchCustomersEnabled=(env:NodeJS.ProcessEnv)=>env.CRM_SEPIDAR_V101_BATCH_READ==='1';
  router.get(resourcesPath,requireStaffAuth,(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!req.staffAuth?.isSuperAdmin)return res.json({ok:true,enabled:false,reason:'manager'});
    const env=resourceEnv();
    const checks={
      preview:sepidarCustomerFeaturePolicy(env).allowPreview,
      protocol:env.CRM_SEPIDAR_CUSTOMER_PROTOCOL==='v101',
      resources:env.CRM_SEPIDAR_V101_RESOURCES_PREVIEW==='1',
      customers:batchCustomersEnabled(env),
      device:false
    };
    let settings:ReturnType<typeof readSepidarV101Settings>=null;
    try { settings=readSepidarV101Settings(env);checks.device=Boolean(settings); } catch {}
    const enabled=canPreviewResources(env)&&Boolean(settings);
    return res.json({ok:true,enabled,reason:enabled?'ready':!canPreviewResources(env)?'disabled':'device',
      checks,gatewayV1:gatewayProvisioning()?.status??{enabled:false,reason:'runtime-disabled'},origin:settings?.origin,gatewayKeyRequired:Boolean(settings?.keyHeader),
      customersEnabled:enabled&&batchCustomersEnabled(env),durableSyncAvailable:enabled&&sepidarDurableSyncEnabled(env)});
  });
  // Staff authorization inventory checks separate price and supply permissions before this router.
  if(allowProvisionedResources) {
    const readOperational=(resource:'prices'|'stock'):import('express').RequestHandler=>async(req,res)=>{
      res.set('Cache-Control','no-store');
      const offset=req.query.offset===undefined?0:Number(req.query.offset);
      const itemId=req.query.itemId;
      if(!Number.isSafeInteger(offset)||offset<0||offset>100000||
         (itemId!==undefined&&(typeof itemId!=='string'||!/^\d{1,15}$/.test(itemId)))) {
        res.status(400).json({ok:false,code:'SEPIDAR_PAGE_INVALID'});return;
      }
      try {
        res.json({ok:true,data:await readSepidarOperationalPage(resourceEnv(),resource,offset,itemId as string|undefined)});
      } catch {
        res.status(503).json({ok:false,code:'SEPIDAR_OPERATIONAL_READ_UNAVAILABLE'});
      }
    };
    router.get('/api/crm/sepidar/resources/:resource',requireStaffAuth,async(req,res)=>{
      res.set('Cache-Control','no-store');
      if(!req.staffAuth?.isSuperAdmin){res.status(403).json({ok:false,code:'SEPIDAR_RESOURCE_ACCESS_FORBIDDEN'});return;}
      const resource=req.params.resource;
      if(!isSepidarV101Resource(resource)){res.status(400).json({ok:false,code:'SEPIDAR_RESOURCE_UNKNOWN'});return;}
      const offset=req.query.offset===undefined?0:Number(req.query.offset);
      if(!Number.isSafeInteger(offset)||offset<0||offset>100000){res.status(400).json({ok:false,code:'SEPIDAR_PAGE_INVALID'});return;}
      try {res.json({ok:true,data:await readSepidarResourceSnapshotPage(resourceEnv(),resource,offset)});}
      catch {res.status(503).json({ok:false,code:'SEPIDAR_RESOURCE_SNAPSHOT_UNAVAILABLE'});}
    });
    router.get('/api/crm/sepidar/products',requireStaffAuth,async(req,res)=>{
      res.set('Cache-Control','no-store');
      const offset=req.query.offset===undefined?0:Number(req.query.offset);
      if(!Number.isSafeInteger(offset)||offset<0||offset>100000){res.status(400).json({ok:false,code:'SEPIDAR_PAGE_INVALID'});return;}
      try {res.json({ok:true,data:await readSepidarResourceSnapshotPage(resourceEnv(),'products',offset)});}
      catch {res.status(503).json({ok:false,code:'SEPIDAR_RESOURCE_SNAPSHOT_UNAVAILABLE'});}
    });
    router.get('/api/crm/sepidar/prices',requireStaffAuth,readOperational('prices'));
    router.get('/api/crm/sepidar/stock',requireStaffAuth,readOperational('stock'));
    router.get('/api/crm/contacts/:id/sepidar',requireStaffAuth,async(req,res)=>{
      res.set('Cache-Control','no-store');
      const offset=req.query.offset===undefined?0:Number(req.query.offset);
      if(!Number.isSafeInteger(offset)||offset<0||offset>100000){res.status(400).json({ok:false,code:'SEPIDAR_PAGE_INVALID'});return;}
      try {res.json({ok:true,data:await readSepidarCustomerDossier(resourceEnv(),String(req.params.id),offset,req.staffAuth?.isSuperAdmin===true)});}
      catch {res.status(503).json({ok:false,code:'SEPIDAR_CUSTOMER_READ_UNAVAILABLE'});}
    });
    // This writes only a CRM-local identity approval, never to Sepidar.
    router.post('/api/crm/contacts/:id/sepidar/link',requireStaffAuth,async(req,res)=>{
      res.set('Cache-Control','no-store');
      if(!req.staffAuth?.isSuperAdmin){res.status(403).json({ok:false,code:'SEPIDAR_APPROVAL_FORBIDDEN'});return;}
      if(!req.is('application/json')||typeof req.body?.confirmation!=='string'||!/^([a-f0-9]{64})$/.test(req.body.confirmation)){
        res.status(400).json({ok:false,code:'SEPIDAR_APPROVAL_INVALID'});return;
      }
      try {
        const data=await readSepidarCustomerDossier(resourceEnv(),String(req.params.id),0,true,
          {confirmation:req.body.confirmation,actorId:req.staffAuth.user.id});
        if(data.status!=='recent'){res.status(409).json({ok:false,code:'SEPIDAR_APPROVAL_RECHECK',data});return;}
        res.json({ok:true,data});
      } catch {res.status(503).json({ok:false,code:'SEPIDAR_APPROVAL_UNAVAILABLE'});}
    });
  }
  // Super-admin initiates a one-shot import. Credentials stay in this request only.
  let loginImportActive=false;
  router.post('/api/crm/sepidar/login-import',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!req.staffAuth?.isSuperAdmin)return res.status(403).json({ok:false,code:'SEPIDYAR_IMPORT_FORBIDDEN'});
    if(process.env.CRM_SEPIDYAR_LOGIN_IMPORT_ENABLED!=='1')
      return res.status(403).json({ok:false,code:'SEPIDYAR_IMPORT_DISABLED'});
    if(!req.is('application/json'))return res.status(415).json({ok:false,code:'SEPIDYAR_JSON_REQUIRED'});
    if(!req.body||typeof req.body!=='object'||Array.isArray(req.body))
      return res.status(400).json({ok:false,code:'SEPIDYAR_IMPORT_INPUT_INVALID'});
    const {mode,username,password,digest}=req.body;
    if((mode!=='preview'&&mode!=='apply')||typeof username!=='string'||!username.trim()||username.length>200||
      typeof password!=='string'||!password||password.length>4096||
      (mode==='apply'&&(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)))||
      Object.keys(req.body).some(key=>!['mode','username','password','digest'].includes(key)))
      return res.status(400).json({ok:false,code:'SEPIDYAR_IMPORT_INPUT_INVALID'});
    if(loginImportActive)return res.status(429).json({ok:false,code:'SEPIDYAR_IMPORT_BUSY'});
    loginImportActive=true;
    try{
      const origin=process.env.SEPIDYAR_GATEWAY_ORIGIN||'http://78.39.83.109:8585';
      const rows=await fetchAllSepidyarCustomers({origin,username,password,
        allowInsecureHttpForTesting:process.env.CRM_SEPIDYAR_ALLOW_INSECURE_HTTP_TEST==='1'});
      const plan=await transaction(client=>planSepidyarContactSync(client,rows,origin,username));
      if(mode==='preview')return res.json({ok:true,total:rows.length,create:plan.create,update:plan.update,
        conflicts:plan.conflict,digest:plan.digest});
      if(plan.digest!==digest)return res.status(409).json({ok:false,code:'SEPIDYAR_IMPORT_PLAN_CHANGED'});
      if(plan.conflict)return res.status(409).json({ok:false,code:'SEPIDYAR_IMPORT_CONFLICTS_REQUIRE_REVIEW'});
      const result=await transaction(client=>applySepidyarContactSync(client,rows,origin,username,digest));
      return res.json({ok:true,...result});
    }catch(error){
      const code=error instanceof SepidyarLoginError?error.code:
        error instanceof Error&&/^SEPIDYAR_[A-Z0-9_]+$/.test(error.message)?error.message:'SEPIDYAR_IMPORT_UNAVAILABLE';
      return res.status(code==='SEPIDYAR_IMPORT_PLAN_CHANGED'||code==='SEPIDYAR_IMPORT_CONFLICTS_REQUIRE_REVIEW'?409:502).json({ok:false,code});
    }finally{loginImportActive=false;}
  });
  if(statusOnly&&!allowProvisionedResources)return router;
  // Dedicated Gateway V1 routes. These are deliberately independent from the
  // native V101 feature flags and never expose credentials or source payloads.
  router.get('/api/crm/sepidyar-v1/status',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!req.staffAuth?.isSuperAdmin)return res.status(403).json({ok:false,code:'SEPIDYAR_V1_FORBIDDEN'});
    try{
      const data=await transaction(async client=>{
        const config=await client.query(`
          SELECT source_binding,origin,resources,enabled,generation,state,last_attempt_at,last_success_at,lease_until
          FROM crm.sepidyar_v1_sync_config WHERE id=1
        `);
        if(!config.rows.length)return {configured:false,resources:[]};
        const row=config.rows[0];
        const states=await client.query(`
          SELECT resource,state,last_attempt_at,last_success_at,last_error_code,last_row_count
          FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1 AND resource=ANY($2::text[]) ORDER BY resource
        `,[row.source_binding,row.resources]);
        return {configured:true,origin:row.origin,resources:row.resources,enabled:row.enabled,
          generation:Number(row.generation),state:row.state,lastAttemptAt:row.last_attempt_at,
          lastSuccessAt:row.last_success_at,leaseUntil:row.lease_until,items:states.rows.map(x=>({
            resource:x.resource,state:x.state,lastAttemptAt:x.last_attempt_at,lastSuccessAt:x.last_success_at,
            errorCode:x.last_error_code,rowCount:x.last_row_count
          }))};
      });
      return res.json({ok:true,sync:data});
    }catch{return res.status(503).json({ok:false,code:'SEPIDYAR_V1_STATUS_UNAVAILABLE'});}
  });
  router.get('/api/crm/sepidyar-v1/resources/:resource',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const resource=String(req.params.resource||'');
    if(!['customers','products','warehouses','stockSummary','partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'].includes(resource))
      return res.status(404).json({ok:false,code:'SEPIDYAR_V1_RESOURCE_NOT_FOUND'});
    const auth=req.staffAuth;
    const contactResources=['customers','partyPhones','partyAddresses'];
    const canRead=Boolean(auth&&(auth.isSuperAdmin||
      (['products','units','saleTypes','currencies'].includes(resource)&&hasStaffPermission(auth,'price_lists','view'))||
      (contactResources.includes(resource)&&auth.dataScope==='all'&&hasStaffPermission(auth,'contacts','view'))||
      (!contactResources.includes(resource)&&resource!=='products'&&hasStaffPermission(auth,'supply','view'))));
    if(!canRead)return res.status(403).json({ok:false,code:'SEPIDYAR_V1_FORBIDDEN'});
    const canReadFinancials=Boolean(auth&&(auth.isSuperAdmin||auth.commercialLimits.canViewFinancials));
    const contactId=req.query.contactId;
    if(contactId!==undefined&&(typeof contactId!=='string'||!contactId.trim()||contactId.length>200||
      !['partyPhones','partyAddresses'].includes(resource)))
      return res.status(400).json({ok:false,code:'SEPIDYAR_V1_CONTACT_FILTER_INVALID'});

    const pageRaw=typeof req.query.page==='string'?Number(req.query.page):1;
    const sizeRaw=typeof req.query.pageSize==='string'?Number(req.query.pageSize):50;
    const page=Number.isSafeInteger(pageRaw)&&pageRaw>0?Math.min(pageRaw,1000000):1;
    const pageSize=Number.isSafeInteger(sizeRaw)&&sizeRaw>0?Math.min(sizeRaw,100):50;
    const offset=(page-1)*pageSize;
    try{
      const data=await transaction(async client=>{
        const config=await client.query('SELECT source_binding,resources FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
        if(!config.rows.length)return {status:'not_configured',records:[],total:0,readAt:null,lastSuccessAt:null,errorCode:null,page,pageSize,totalPages:0,hasMore:false};
        const row=config.rows[0];
        if(!(row.resources as string[]).includes(resource))return {status:'not_selected',records:[],total:0,readAt:null,lastSuccessAt:null,errorCode:null,page,pageSize,totalPages:0,hasMore:false};
        let partyRef:string|null=null;
        if(typeof contactId==='string'){
          partyRef=await resolveSepidyarV1ContactPartyRef(client,String(row.source_binding),contactId);
          if(partyRef===null)
            return {status:'not_linked',records:[],total:0,readAt:null,lastSuccessAt:null,errorCode:null,page,pageSize,totalPages:0,hasMore:false};
        }
        const state=await client.query(
          'SELECT state,last_success_at,last_error_code,last_row_count FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1 AND resource=$2',
          [row.source_binding,resource]
        );
        let records:any[]=[];
        let total=0;
        let readAt:string|null=null;
        if(resource==='customers'){
          const result=await client.query(`
            SELECT id,external_id,name,type,company_name,phone,email,customer_code,accounting_code,
              city,address,CASE WHEN $4::boolean THEN payment_profile_credit_limit ELSE NULL END AS payment_profile_credit_limit,created_at_date
            FROM crm.contacts
            WHERE source_system='sepidyar_v1' AND external_id LIKE 'sepidyar:'||$1||':%'
            ORDER BY name,id LIMIT $2 OFFSET $3
          `,[row.source_binding,pageSize,offset,canReadFinancials]);
          const count=await client.query(`
            SELECT count(*)::int AS total,max(last_external_sync_at) AS read_at
            FROM crm.contacts
            WHERE source_system='sepidyar_v1' AND external_id LIKE 'sepidyar:'||$1||':%'
          `,[row.source_binding]);
          records=result.rows;total=Number(count.rows[0]?.total??0);readAt=count.rows[0]?.read_at??null;
        }else if(resource==='products'){
          const result=await client.query(`
            SELECT external_id,code,title,unit_title,unit_ref,sale_unit_ref,sellable,is_active,read_at
            FROM crm.sepidyar_v1_products WHERE source_binding=$1 ORDER BY code,external_id
            LIMIT $2 OFFSET $3
          `,[row.source_binding,pageSize,offset]);
          const count=await client.query('SELECT count(*)::int AS total,max(read_at) AS read_at FROM crm.sepidyar_v1_products WHERE source_binding=$1',[row.source_binding]);
          records=result.rows;total=Number(count.rows[0]?.total??0);readAt=count.rows[0]?.read_at??null;
        }else if(resource==='warehouses'){
          const result=await client.query(`
            SELECT external_id,code,title,phone,address,account_sl_ref,is_active,read_at
            FROM crm.sepidyar_v1_warehouses WHERE source_binding=$1 ORDER BY code,external_id
            LIMIT $2 OFFSET $3
          `,[row.source_binding,pageSize,offset]);
          const count=await client.query('SELECT count(*)::int AS total,max(read_at) AS read_at FROM crm.sepidyar_v1_warehouses WHERE source_binding=$1',[row.source_binding]);
          records=result.rows;total=Number(count.rows[0]?.total??0);readAt=count.rows[0]?.read_at??null;
        }else if(resource==='stockSummary'){
          const result=await client.query(`
            SELECT external_id,item_ref,warehouse_ref,tracing_ref,unit_ref,fiscal_year_ref,
              input_quantity,output_quantity,quantity,sale_quantity,sale_with_reserve_quantity,
              item_code,item_title,stock_code,stock_title,unit_title,fiscal_year_title,read_at
            FROM crm.sepidyar_v1_stock_balances WHERE source_binding=$1
            ORDER BY item_code,warehouse_ref,external_id LIMIT $2 OFFSET $3
          `,[row.source_binding,pageSize,offset]);
          const count=await client.query('SELECT count(*)::int AS total,max(read_at) AS read_at FROM crm.sepidyar_v1_stock_balances WHERE source_binding=$1',[row.source_binding]);
          records=result.rows;total=Number(count.rows[0]?.total??0);readAt=count.rows[0]?.read_at??null;
        }else{
          const result=await readSepidyarV1ReferencePage(client,{sourceBinding:String(row.source_binding),resource,pageSize,offset,partyRef});
          records=result.records;total=result.total;readAt=result.readAt;
        }
        return {status:state.rows[0]?.state??'pending',records,total,readAt,
          lastSuccessAt:state.rows[0]?.last_success_at??null,errorCode:state.rows[0]?.last_error_code??null,
          page,pageSize,totalPages:Math.ceil(total/pageSize),hasMore:offset+records.length<total};
      });
      return res.json({ok:true,data});
    }catch{return res.status(503).json({ok:false,code:'SEPIDYAR_V1_RESOURCE_READ_FAILED'});}
  });
  router.get('/api/crm/sepidyar-v1/sales-documents',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const auth=req.staffAuth;
    if(!auth||!hasStaffPermission(auth,'contacts','view'))
      return res.status(403).json({ok:false,code:'SEPIDYAR_V1_DOCUMENTS_FORBIDDEN'});
    const db=crmRepo.read();
    const scopedContacts=filterRecordsByDataScope(auth,db.contacts.filter(x=>x.source_system==='sepidyar_v1'),db);
    const allowedPartyRefs=scopedContacts.map(x=>String(x.external_id||'').split(':').pop()).filter(x=>/^\\d+$/.test(x));
    if(!allowedPartyRefs.length&&!auth.isSuperAdmin)
      return res.json({ok:true,data:{status:'ok',records:[],total:0,readAt:null,page:1,pageSize:25,hasMore:false}});
    const resource=typeof req.query.resource==='string'?req.query.resource:'all';
    if(!['all','quotations','invoices','returnedInvoices'].includes(resource))
      return res.status(400).json({ok:false,code:'SEPIDYAR_V1_DOCUMENT_RESOURCE_INVALID'});
    const pageRaw=typeof req.query.page==='string'?Number(req.query.page):1;
    const sizeRaw=typeof req.query.pageSize==='string'?Number(req.query.pageSize):25;
    const page=Number.isSafeInteger(pageRaw)&&pageRaw>0?Math.min(pageRaw,100000):1;
    const pageSize=Number.isSafeInteger(sizeRaw)&&sizeRaw>0?Math.min(sizeRaw,100):25;
    const offset=(page-1)*pageSize;
    try{
      const data=await transaction(async client=>{
        const config=await client.query('SELECT source_binding,resources FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
        if(!config.rows.length)return {status:'not_configured',records:[],total:0,readAt:null};
        const sourceBinding=String(config.rows[0].source_binding),selected=config.rows[0].resources as string[];
        const allowed=resource==='all'?['quotations','invoices','returnedInvoices'].filter(x=>selected.includes(x)):
          selected.includes(resource)?[resource]:[];
        if(!allowed.length)return {status:'not_selected',records:[],total:0,readAt:null};
        const docs=await client.query(`
          SELECT resource,external_id,customer_party_ref,quotation_ref,customer_name,customer_name_en,party_code,document_number,note,
            sale_type_ref,party_address_ref,document_date,expiration_date,currency_ref,delivery_location_ref,
            price,net_price,price_in_base_currency,discount,discount_in_base_currency,addition,addition_in_base_currency,
            tax,tax_in_base_currency,duty,duty_in_base_currency,net_price_in_base_currency,rate,version,creator,
            creation_date,last_modifier,last_modification_date,closed,fiscal_year_ref,receipt_ref,payment_ref,source_payload,read_at
          FROM crm.sepidyar_v1_sales_documents
          WHERE source_binding=$1 AND resource=ANY($2::text[]) AND ($3::bigint[] IS NULL OR customer_party_ref=ANY($3::bigint[]))
          ORDER BY document_date DESC NULLS LAST,resource,external_id DESC LIMIT $4 OFFSET $5
        `,[sourceBinding,allowed,auth.isSuperAdmin?null:allowedPartyRefs.map(Number),pageSize,offset]);
        const count=await client.query(`
          SELECT count(*)::int AS total,max(read_at) AS read_at FROM crm.sepidyar_v1_sales_documents
          WHERE source_binding=$1 AND resource=ANY($2::text[]) AND ($3::bigint[] IS NULL OR customer_party_ref=ANY($3::bigint[]))
        `,[sourceBinding,allowed,auth.isSuperAdmin?null:allowedPartyRefs.map(Number)]);
        const ids=docs.rows.map((x:any)=>Number(x.external_id));
        let items:any[]=[];
        if(ids.length){
          const result=await client.query(`
            SELECT resource,document_external_id,external_id,row_id,item_ref,tracing_ref,stock_ref,quantity,secondary_quantity,
              fee,price,price_in_base_currency,discount,discount_in_base_currency,price_info_discount_rate,price_info_price_discount,
              price_info_percent_discount,aggregate_amount_discount_rate,aggregate_amount_price_discount,aggregate_amount_percent_discount,
              customer_discount,customer_discount_rate,addition,addition_in_base_currency,addition_factor_vat_effective,
              addition_factor_in_base_currency_vat_effective,addition_factor_vat_ineffective,addition_factor_in_base_currency_vat_ineffective,
              tax,tax_in_base_currency,duty,duty_in_base_currency,net_price,net_price_in_base_currency,rate,used_quantity,tax_rate,
              quotation_item_ref,discount_quotation_item_ref,product_pack_ref,product_pack_quantity,is_aggregate_discount_invoice_item,
              is_ready_for_product_order,stock_code,stock_title,default_stock_ref,default_stock_code,default_stock_title,unit_title,
              item_code,item_title,item_type,description,description_en,source_payload,read_at
            FROM crm.sepidyar_v1_sales_document_items
            WHERE source_binding=$1 AND document_external_id=ANY($2::bigint[])
            ORDER BY resource,document_external_id,row_id NULLS LAST,external_id
          `,[sourceBinding,ids]);items=result.rows;
        }
        const grouped=new Map<string,any[]>();
        for(const item of items){const key=item.resource+':'+item.document_external_id;const list=grouped.get(key)||[];list.push(item);grouped.set(key,list);}
        const contactByParty=new Map<string,any>();
        const contacts=await client.query(`
          SELECT id,external_id,name,company_name,customer_code,accounting_code
          FROM crm.contacts WHERE source_system='sepidyar_v1' AND external_id LIKE 'sepidyar:'||$1||':%'
        `,[sourceBinding]);
        for(const contact of contacts.rows){
          const party=String(contact.external_id).split(':').pop();
          if(party)contactByParty.set(party,contact);
        }
        return {status:'ok',records:docs.rows.map((doc:any)=>({...doc,
          contact:contactByParty.get(String(doc.customer_party_ref))||null,
          items:grouped.get(doc.resource+':'+doc.external_id)||[]})),
          total:Number(count.rows[0]?.total??0),readAt:count.rows[0]?.read_at??null};
      });
      const canReadFinancials=Boolean(auth.isSuperAdmin||auth.commercialLimits.canViewFinancials);
      if(!canReadFinancials)for(const document of data.records){
        for(const key of ['price','net_price','price_in_base_currency','discount','discount_in_base_currency','addition',
          'addition_in_base_currency','tax','tax_in_base_currency','duty','duty_in_base_currency','net_price_in_base_currency','rate','source_payload'])delete document[key];
        for(const item of document.items||[])for(const key of ['fee','price','price_in_base_currency','discount','discount_in_base_currency',
          'customer_discount','customer_discount_rate','addition','tax','tax_in_base_currency','duty','duty_in_base_currency','net_price','net_price_in_base_currency','rate','source_payload'])delete item[key];
      }
      return res.json({ok:true,data:{...data,page,pageSize,hasMore:offset+data.records.length<data.total}});
    }catch{return res.status(503).json({ok:false,code:'SEPIDYAR_V1_SALES_DOCUMENTS_READ_FAILED'});}
  });
  router.get('/api/crm/contacts/:id/sepidyar-documents',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const auth=req.staffAuth;
    if(!auth||!hasStaffPermission(auth,'contacts','view'))
      return res.status(403).json({ok:false,code:'SEPIDYAR_V1_DOCUMENTS_FORBIDDEN'});
    const db=crmRepo.read();
    const contact=db.contacts.find(item=>String(item.id)===String(req.params.id));
    if(!contact||filterRecordsByDataScope(auth,[contact],db).length===0)
      return res.status(404).json({ok:false,code:'SEPIDYAR_V1_DOCUMENTS_NOT_FOUND'});
    const resource=typeof req.query.resource==='string'?req.query.resource:'all';
    if(!['all','quotations','invoices','returnedInvoices'].includes(resource))
      return res.status(400).json({ok:false,code:'SEPIDYAR_V1_DOCUMENT_RESOURCE_INVALID'});
    const pageRaw=typeof req.query.page==='string'?Number(req.query.page):1;
    const sizeRaw=typeof req.query.pageSize==='string'?Number(req.query.pageSize):25;
    const page=Number.isSafeInteger(pageRaw)&&pageRaw>0?Math.min(pageRaw,100000):1;
    const pageSize=Number.isSafeInteger(sizeRaw)&&sizeRaw>0?Math.min(sizeRaw,50):25;
    const offset=(page-1)*pageSize;
    try{
      const data=await transaction(async client=>{
        const config=await client.query('SELECT source_binding,resources FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
        if(!config.rows.length)return {status:'not_configured',records:[],total:0,readAt:null,page,pageSize,hasMore:false};
        const row=config.rows[0],resources=row.resources as string[];
        const requestedResources=resource==='all'?['quotations','invoices','returnedInvoices']: [resource];
        if(!requestedResources.some(selected=>resources.includes(selected)))
          return {status:'not_selected',records:[],total:0,readAt:null,page,pageSize,hasMore:false};
        const partyRef=await resolveSepidyarV1ContactPartyRef(client,String(row.source_binding),String(req.params.id));
        if(partyRef===null)return {status:'not_linked',records:[],total:0,readAt:null,page,pageSize,hasMore:false};
        const result=await readSepidyarV1SalesDocumentsPage(client,{sourceBinding:String(row.source_binding),partyRef,pageSize,offset,resource:resource as any});
        return {status:'ok',...result,page,pageSize,hasMore:offset+result.records.length<result.total};
      });
      const canReadFinancials=Boolean(auth.isSuperAdmin||auth.commercialLimits.canViewFinancials);
      if(!canReadFinancials)for(const document of data.records){
        for(const key of ['price','net_price','price_in_base_currency','discount','discount_in_base_currency','addition',
          'addition_in_base_currency','addition_factor_vat_effective','addition_factor_in_base_currency_vat_effective',
          'addition_factor_vat_ineffective','addition_factor_in_base_currency_vat_ineffective','tax','tax_in_base_currency','duty','duty_in_base_currency','net_price_in_base_currency','rate'])delete document[key];
        for(const item of document.items||[])for(const key of ['fee','price','price_in_base_currency','discount','discount_in_base_currency',
          'price_info_discount_rate','price_info_price_discount','price_info_percent_discount','aggregate_amount_discount_rate',
          'aggregate_amount_price_discount','aggregate_amount_percent_discount','customer_discount','customer_discount_rate',
          'addition','addition_in_base_currency','addition_factor_vat_effective','addition_factor_in_base_currency_vat_effective',
          'addition_factor_vat_ineffective','addition_factor_in_base_currency_vat_ineffective','tax','tax_in_base_currency','duty','duty_in_base_currency','net_price',
          'net_price_in_base_currency','rate'])delete item[key];
      }
      return res.json({ok:true,data});
    }catch{return res.status(503).json({ok:false,code:'SEPIDYAR_V1_DOCUMENTS_READ_FAILED'});}
  });
  router.get('/api/crm/contacts/:id/sepidyar-document-links',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const auth=req.staffAuth,db=crmRepo.read();
    if(!auth||!hasStaffPermission(auth,'contacts','view'))
      return res.status(403).json({ok:false,code:'SEPIDYAR_DOCUMENT_LINKS_FORBIDDEN'});
    const contact=db.contacts.find(item=>String(item.id)===String(req.params.id));
    if(!contact||filterRecordsByDataScope(auth,[contact],db).length===0)
      return res.status(404).json({ok:false,code:'SEPIDYAR_DOCUMENT_LINKS_NOT_FOUND'});
    try{
      const data=await transaction(async client=>{
        const cfg=await client.query('SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
        if(!cfg.rows.length)return {status:'not_configured',records:[]};
        const result=await client.query(`
          SELECT l.resource,l.document_external_id,l.inquiry_external_id,l.contact_id,l.customer_party_ref,
            l.link_state,l.match_method,l.match_evidence,l.confirmed_by,l.confirmed_at,l.updated_at,
            d.document_number,d.customer_name,d.document_date,d.net_price,d.price,d.currency_ref
          FROM crm.sepidyar_v1_inquiry_document_links l
          JOIN crm.sepidyar_v1_sales_documents d
            ON d.source_binding=l.source_binding AND d.resource=l.resource AND d.external_id=l.document_external_id
          WHERE l.source_binding=$1 AND l.contact_id=$2
          ORDER BY l.updated_at DESC LIMIT 200
        `,[cfg.rows[0].source_binding,String(contact.id)]);
        return {status:'ok',records:result.rows};
      });
      return res.json({ok:true,data:{...data,inquiries:db.inquiries.filter(item=>String(item.contactId||'')===String(contact.id)).map(item=>({id:item.id,code:item.code,status:item.status,customerName:item.customerName}))}});
    }catch{return res.status(503).json({ok:false,code:'SEPIDYAR_DOCUMENT_LINKS_READ_FAILED'});}
  });
  router.post('/api/crm/contacts/:id/sepidyar-document-links',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const auth=req.staffAuth,db=crmRepo.read();
    if(!auth||!hasStaffPermission(auth,'integrations','edit'))
      return res.status(403).json({ok:false,code:'SEPIDYAR_DOCUMENT_LINKS_FORBIDDEN'});
    const contact=db.contacts.find(item=>String(item.id)===String(req.params.id));
    if(!contact||filterRecordsByDataScope(auth,[contact],db).length===0)
      return res.status(404).json({ok:false,code:'SEPIDYAR_DOCUMENT_LINKS_NOT_FOUND'});
    if(!req.is('application/json')||!req.body||typeof req.body!=='object'||Array.isArray(req.body)||
      Object.keys(req.body).some(key=>!['action','resource','documentExternalId','inquiryExternalId'].includes(key)))
      return res.status(400).json({ok:false,code:'SEPIDYAR_DOCUMENT_LINK_INPUT_INVALID'});
    const {action,resource,documentExternalId,inquiryExternalId}=req.body;
    if(!['review','confirm'].includes(action)||!['quotations','invoices','returnedInvoices'].includes(resource)||
      !Number.isSafeInteger(Number(documentExternalId))||Number(documentExternalId)<=0||
      typeof inquiryExternalId!=='string'||inquiryExternalId.trim().length<1||inquiryExternalId.length>200)
      return res.status(400).json({ok:false,code:'SEPIDYAR_DOCUMENT_LINK_INPUT_INVALID'});
    const inquiry=db.inquiries.find(item=>String(item.id)===inquiryExternalId.trim()||String(item.externalId||'')===inquiryExternalId.trim());
    if(!inquiry||String(inquiry.contactId||'')!==String(contact.id))
      return res.status(409).json({ok:false,code:'SEPIDYAR_INQUIRY_CUSTOMER_MISMATCH'});
    try{
      const result=await transaction(async client=>{
        const cfg=await client.query('SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
        if(!cfg.rows.length)throw new Error('NOT_CONFIGURED');
        const sourceBinding=String(cfg.rows[0].source_binding);
        const partyRef=await resolveSepidyarV1ContactPartyRef(client,sourceBinding,String(contact.id));
        if(partyRef===null)throw new Error('CUSTOMER_NOT_LINKED');
        const document=await client.query(`
          SELECT external_id FROM crm.sepidyar_v1_sales_documents
          WHERE source_binding=$1 AND resource=$2 AND external_id=$3 AND customer_party_ref=$4
          FOR UPDATE
        `,[sourceBinding,resource,Number(documentExternalId),partyRef]);
        if(document.rowCount!==1)throw new Error('DOCUMENT_CUSTOMER_MISMATCH');
        if(action==='review'){
          const saved=await client.query(`
            INSERT INTO crm.sepidyar_v1_inquiry_document_links
              (source_binding,resource,document_external_id,inquiry_external_id,contact_id,customer_party_ref,
               link_state,match_method,match_evidence)
            VALUES($1,$2,$3,$4,$5,$6,'pending_review','manual',
              jsonb_build_object('inquiryId',$4,'customerPartyRef',$6,'reviewRequired',true))
            ON CONFLICT(source_binding,resource,document_external_id) DO UPDATE SET
              inquiry_external_id=EXCLUDED.inquiry_external_id,contact_id=EXCLUDED.contact_id,
              customer_party_ref=EXCLUDED.customer_party_ref,link_state='pending_review',
              match_method='manual',match_evidence=EXCLUDED.match_evidence,
              confirmed_by=NULL,confirmed_at=NULL,updated_at=now()
            WHERE crm.sepidyar_v1_inquiry_document_links.link_state<>'confirmed'
            RETURNING link_state,inquiry_external_id,contact_id
          `,[sourceBinding,resource,Number(documentExternalId),String(inquiry.id),String(contact.id),partyRef]);
          if(saved.rowCount!==1)throw new Error('LINK_ALREADY_CONFIRMED');
          return saved.rows[0];
        }
        const confirmed=await client.query(`
          UPDATE crm.sepidyar_v1_inquiry_document_links
          SET link_state='confirmed',confirmed_by=$5,confirmed_at=now(),updated_at=now()
          WHERE source_binding=$1 AND resource=$2 AND document_external_id=$3
            AND inquiry_external_id=$4 AND contact_id=$6 AND customer_party_ref=$7
            AND link_state='pending_review'
          RETURNING link_state,inquiry_external_id,contact_id,confirmed_by,confirmed_at
        `,[sourceBinding,resource,Number(documentExternalId),String(inquiry.id),String(auth.user?.id||'staff'),String(contact.id),partyRef]);
        if(confirmed.rowCount!==1)throw new Error('LINK_REVIEW_REQUIRED');
        return confirmed.rows[0];
      });
      return res.json({ok:true,data:result});
    }catch(error){
      const code=error instanceof Error?error.message:'SEPIDYAR_DOCUMENT_LINK_FAILED';
      const status=code==='NOT_CONFIGURED'?503:code==='CUSTOMER_NOT_LINKED'||code==='DOCUMENT_CUSTOMER_MISMATCH'||
        code==='SEPIDYAR_INQUIRY_CUSTOMER_MISMATCH'||code==='LINK_ALREADY_CONFIRMED'?409:400;
      return res.status(status).json({ok:false,code});
    }
  });
  router.post('/api/crm/sepidyar-v1/configure',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!req.staffAuth?.isSuperAdmin)return res.status(403).json({ok:false,code:'SEPIDYAR_V1_FORBIDDEN'});
    if(!req.is('application/json'))return res.status(415).json({ok:false,code:'SEPIDYAR_V1_JSON_REQUIRED'});
    if(!req.body||typeof req.body!=='object'||Array.isArray(req.body)||
      Object.keys(req.body).some(k=>!['origin','username','password','resources'].includes(k)))
      return res.status(400).json({ok:false,code:'SEPIDYAR_V1_INPUT_INVALID'});
    try{
      const input={origin:req.body.origin,username:req.body.username,password:req.body.password};
      await verifySepidyarV1Login(input);
      const configured=await transaction(client=>configureSepidyarV1Sync(client,{
        ...input,resources:req.body.resources
      }));
      return res.json({ok:true,configured:{generation:configured.generation,resources:configured.resources}});
    }catch(error){
      const code=error instanceof SepidyarV1ReadError||error instanceof SepidyarV1SyncServiceError
        ?error.code:'SEPIDYAR_V1_CONFIGURATION_FAILED';
      const status=code==='SEPIDYAR_V1_ORIGIN_NOT_ALLOWED'||code==='SEPIDYAR_V1_SELECTION_INVALID'||
        code==='SEPIDYAR_V1_CREDENTIALS_INVALID'?400:
        code==='SEPIDYAR_V1_AUTH_REJECTED'||code==='SEPIDYAR_V1_LOGIN_REJECTED'||code==='SEPIDYAR_V1_TOKEN_MISSING'?401:503;
      return res.status(status).json({ok:false,code});
    }
  });
  router.post('/api/crm/sepidyar-v1/sync',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!req.staffAuth?.isSuperAdmin)return res.status(403).json({ok:false,code:'SEPIDYAR_V1_FORBIDDEN'});
    if(!req.is('application/json')||!req.body||typeof req.body!=='object'||Array.isArray(req.body)||Object.keys(req.body).length!==0)
      return res.status(400).json({ok:false,code:'SEPIDYAR_V1_SYNC_INPUT_INVALID'});
    try{return res.json({ok:true,result:await runSepidyarV1SyncCycle()});}
    catch(error){
      const code=error instanceof SepidyarV1SyncServiceError?error.code:'SEPIDYAR_V1_SYNC_FAILED';
      return res.status(503).json({ok:false,code});
    }
  });
  router.post(resourcesPath,requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const env=resourceEnv();
    if(req.body?.mode==='gateway-v1-probe'){
      if(!req.staffAuth?.isSuperAdmin)return res.status(403).json({ok:false,code:'SEPIDAR_RESOURCE_PREVIEW_DISABLED'});
      if(!req.is('application/json'))return res.status(415).json({ok:false,code:'SEPIDAR_JSON_REQUIRED'});
      if(Object.keys(req.body).some(k=>!['mode','resource','origin','apiKeyHeader','loginToken','apiKey'].includes(k)))
        return res.status(400).json({ok:false,code:'SEPIDYAR_GATEWAY_RESOURCE_NOT_ALLOWED'});
      const provision=await approvedGatewayTarget(req.body.origin,req.body.apiKeyHeader,process.env);
      const effectiveProvision=provision?.env?provision:gatewayProvisioning();
      if(!effectiveProvision?.env)return res.status(400).json({ok:false,code:'SEPIDYAR_GATEWAY_ENDPOINT_INVALID_OR_RUNTIME_DISABLED'});
      if(active||Date.now()<availableAt)return res.status(429).json({ok:false,code:'SEPIDAR_IMPORT_BUSY'});
      active=true;
      try{
        const result=await probeSepidyarGateway(effectiveProvision.env,req.body.resource,{loginToken:req.body.loginToken,apiKey:req.body.apiKey});
        return res.json({ok:true,probe:result});
      }catch(error){
        const code=error instanceof SepidyarGatewayError?error.code:'SEPIDYAR_GATEWAY_TRANSPORT_OR_FORMAT_FAILED';
        const status=code==='SEPIDYAR_GATEWAY_ACCESS_REJECTED'?401:
          code==='SEPIDYAR_GATEWAY_CREDENTIALS_INVALID'||code==='SEPIDYAR_GATEWAY_RESOURCE_NOT_ALLOWED'?400:502;
        return res.status(status).json({ok:false,code});
      }finally{active=false;availableAt=Date.now()+1500;}
    }
    if(!req.staffAuth?.isSuperAdmin||!canPreviewResources(env))return res.status(403).json({ok:false,code:'SEPIDAR_RESOURCE_PREVIEW_DISABLED'});
    if(!req.is('application/json'))return res.status(415).json({ok:false,code:'SEPIDAR_JSON_REQUIRED'});
    const owner=JSON.stringify([req.staffAuth.user.id,req.staffAuth.sessionId]);
    if(['sync-status','sync-disable'].includes(req.body?.mode)) {
      if(!sepidarDurableSyncEnabled(env))return res.status(403).json({ok:false,code:'SEPIDAR_SYNC_DISABLED'});
      try {
        if(req.body.mode==='sync-disable')await disableSepidarDurableSync(env);
        return res.json({ok:true,sync:await sepidarDurableSyncStatus(env)});
      } catch {return res.status(503).json({ok:false,code:'SEPIDAR_SYNC_UNAVAILABLE'});}
    }
    if(req.body?.mode==='disconnect'){
      readSessions.revoke(req.body.handle,owner);return res.json({ok:true});
    }
    if(active||Date.now()<availableAt)return res.status(429).json({ok:false,code:'SEPIDAR_IMPORT_BUSY'});
    active=true;
    try {
      if(req.body?.mode==='test'){
        if(req.body.resources!==undefined||req.body.resource!==undefined)
          return res.status(400).json({ok:false,code:'SEPIDAR_SELECTION_INVALID'});
        const version=await verifySepidarV101Connection(env,{loginToken:req.body.loginToken,apiKey:req.body.apiKey});
        const readSession=readSessions.issue(owner,sepidarReadSessionBinding(env),{loginToken:req.body.loginToken,apiKey:req.body.apiKey});
        return res.json({ok:true,verified:true,...version,...readSession});
      }
      const credentials=req.body?.handle===undefined
        ? {loginToken:req.body?.loginToken,apiKey:req.body?.apiKey}
        : readSessions.read(req.body.handle,owner,sepidarReadSessionBinding(env));
      if(req.body?.mode==='sync-enable'){
        if(!sepidarDurableSyncEnabled(env)||typeof req.body.handle!=='string')
          return res.status(403).json({ok:false,code:'SEPIDAR_SYNC_DISABLED'});
        await configureSepidarDurableSync(env,{loginToken:credentials.loginToken,apiKey:credentials.apiKey},req.body.resources);
        return res.json({ok:true,sync:await sepidarDurableSyncStatus(env)});
      }
      if(req.body?.mode==='document'){
        if(req.body.resources!==undefined)return res.status(400).json({ok:false,code:'SEPIDAR_DOCUMENT_SELECTION_INVALID'});
        const data=await readSepidarV101DocumentPreview(env,{...req.body,...credentials});
        return res.json({ok:true,data});
      }
      if (req.body?.resources !== undefined) {
        const input:unknown=req.body.resources;
        const {loginToken,apiKey}=credentials;
        if(apiKey!==undefined&&(typeof apiKey!=='string'||apiKey.length>1024))
          return res.status(400).json({ok:false,code:'SEPIDAR_GATEWAY_KEY_INVALID'});
        if(!Array.isArray(input)||input.length<1||input.length>SEPIDAR_SELECTION_LIMIT||
          input.some(key=>!isSepidarV101Resource(key))||
          new Set(input).size!==input.length||typeof loginToken!=='string'||
          !loginToken.trim()||loginToken.length>4096)
          return res.status(400).json({ok:false,code:'SEPIDAR_SELECTION_INVALID'});
        if(input.includes('customers')&&!batchCustomersEnabled(env))
          return res.status(403).json({ok:false,code:'SEPIDAR_V101_BATCH_DISABLED'});
        // A successful HTTP response is not enough: the documented authorization probe must return true.
        await verifySepidarV101Connection(env,{loginToken,apiKey});
        const read=async(resource:string)=>{
          try {
            const data=await previewSepidarV101Resource(env,{resource,loginToken,apiKey,full:true});
            return {resource,ok:true as const,data};
          } catch(error) {
            return {resource,ok:false as const,code:error instanceof SepidarV101Error?error.code:'SEPIDAR_RESOURCE_READ_FAILED'};
          }
        };
        const items=[];
        // Bound fan-out and share the existing authenticated route lock/cooldown.
        for(let i=0;i<input.length;i+=2)items.push(...await Promise.all(input.slice(i,i+2).map(read)));
        return res.json({ok:true,items:joinSepidarPreviewReferenceLabels(items)});
      }
      await verifySepidarV101Connection(env,credentials);
      const data=await previewSepidarV101Resource(env,{...req.body,...credentials,full:false});
      return res.json({ok:true,data});
    } catch(error) {
      if(error instanceof SepidarV101Error)return res.status(error.status).json({ok:false,code:error.code});
      return res.status(502).json({ok:false,code:'SEPIDAR_RESOURCE_READ_FAILED'});
    } finally {active=false;availableAt=Date.now()+1500;}
  });
  // Direct customer import is never exposed over HTTP. The GET-only resource
  // previews and explicit local customer mapping remain available.
  return router;
}
