import { readDocumentPartyMap } from '../sepidarDocumentIdentity.ts';
import { createDocumentOriginResolver, normalizeDocumentSearch } from '../../shared/sepidarDocumentWorkspace.ts';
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
import { readSepidyarV1CustomerProfile } from '../sepidyarCustomerProfile.ts';
import { verifySepidyarV1Login, SepidyarV1ReadError } from '../sepidyarV1ReadClient.ts';
import { configureSepidyarV1Sync, runSepidyarV1SyncCycle, SepidyarV1SyncServiceError, resolveSepidyarV1ContactPartyRef, readSepidyarV1ReferencePage, readSepidyarV1SalesDocumentsPage } from '../sepidyarV1SyncService.ts';

// JSON exists only in the read-only projection; use an allowlist for item
// fields when the staff user's financial permission is absent.
export function redactHistoricalSepidarDocument(row:Record<string,any>,canReadFinancials:boolean):Record<string,any>{
  if(canReadFinancials)return row;
  const safeFields=['document_type','external_document_id','source_customer_id','accounting_code','document_number',
    'customer_name','document_date','expiration_date','quotation_ref','closed','item_count','read_at'];
  const itemFields=['external_id','item_ref','item_code','item_title','productName','title','name','itemName','sku','code',
    'stock_code','quantity','qty','unit_title'];
  const safe=Object.fromEntries(safeFields.filter(key=>Object.prototype.hasOwnProperty.call(row,key)).map(key=>[key,row[key]]));
  safe.items=Array.isArray(row.items)?row.items.filter(item=>item&&typeof item==='object'&&!Array.isArray(item))
    .map(item=>Object.fromEntries(itemFields.filter(key=>typeof item[key]==='string'||typeof item[key]==='number').map(key=>[key,item[key]]))):[];
  return safe;
}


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
  router.get('/api/crm/sepidyar-v1/catalog-mapping',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const auth=req.staffAuth;
    if(!auth||!(auth.isSuperAdmin||hasStaffPermission(auth,'price_lists','view')))
      return res.status(403).json({ok:false,code:'SEPIDYAR_CATALOG_MAPPING_FORBIDDEN'});
    try{
      const data=await transaction(async client=>{
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const config=await client.query('SELECT source_binding,resources,enabled,state,generation FROM crm.sepidyar_v1_sync_config WHERE id=1');
        if(!config.rows.length)return {status:'not_configured',syncEnabled:false,referenceProducts:0,sourceRowCount:null,priceListItems:0,skuMatches:{},sourceSkuMatches:{},uniquelyMapped:0,unmapped:0,ambiguous:0,readAt:null,lastSuccessAt:null,snapshotRowCount:null,officialPrices:'unverified'};
        const row=config.rows[0],binding=String(row.source_binding);
        if(!(row.resources as string[]).includes('products'))return {status:'not_selected',syncEnabled:row.enabled===true,referenceProducts:0,sourceRowCount:null,priceListItems:0,skuMatches:{},sourceSkuMatches:{},uniquelyMapped:0,unmapped:0,ambiguous:0,readAt:null,lastSuccessAt:null,snapshotRowCount:null,officialPrices:'unverified'};
        const [reference,priceItems,state,snapshot,sourceCodes]=await Promise.all([
          client.query('SELECT count(*)::int AS total,max(read_at)::text AS read_at FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND generation=$2',[binding,row.generation]),
          client.query(`SELECT count(*)::int AS total,
            COALESCE(jsonb_object_agg(sku,CASE WHEN matches=1 AND sellable IS TRUE THEN 1 WHEN matches=1 THEN 0 ELSE matches END),'{}'::jsonb) AS sku_matches,
            count(*) FILTER(WHERE matches=1 AND sellable IS TRUE)::int AS unique_mapped,
            count(*) FILTER(WHERE matches=0 OR (matches=1 AND sellable IS NOT TRUE))::int AS unmapped,
            count(*) FILTER(WHERE matches>1)::int AS ambiguous
            FROM (
              SELECT p.sku,count(s.external_id)::int AS matches,bool_and(s.is_active AND s.sellable) AS sellable
              FROM crm.price_list_items p
              LEFT JOIN crm.sepidyar_v1_products s ON s.source_binding=$1 AND s.generation=$2 AND s.code=p.sku
              WHERE p.is_active IS TRUE GROUP BY p.sku
            ) mapping`,[binding,row.generation]),
          client.query('SELECT state,last_success_at,last_row_count FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1 AND resource=\'products\' AND generation=$2',[binding,row.generation]),
          client.query('SELECT row_count,read_at FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1 AND resource=\'products\' AND generation=$2',[binding,row.generation]),
          client.query(`SELECT COALESCE(jsonb_object_agg(code,CASE WHEN matches=1 AND sellable IS TRUE THEN 1 WHEN matches=1 THEN 0 ELSE matches END),'{}'::jsonb) AS source_sku_matches FROM (SELECT code,count(*)::int AS matches,bool_and(is_active AND sellable) AS sellable FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND generation=$2 AND code IS NOT NULL AND btrim(code)<>'' GROUP BY code) source_codes`,[binding,row.generation])
        ]);
        const total=Number(reference.rows[0]?.total||0),sourceCount=state.rows[0]?.last_row_count==null?null:Number(state.rows[0].last_row_count),snapshotCount=snapshot.rows[0]?.row_count==null?null:Number(snapshot.rows[0].row_count);
        const lastSuccess=state.rows[0]?.last_success_at??null;
        const recent=Boolean(lastSuccess&&Date.parse(String(lastSuccess))<=Date.now()&&Date.now()-Date.parse(String(lastSuccess))<=10*60*1000);
        const complete=sourceCount!==null&&sourceCount===total&&snapshotCount!==null&&snapshotCount===total;
        const status=row.enabled!==true?'disabled':state.rows[0]?.state!=='ok'||!recent||!complete?'stale':'fresh';
        return {status,syncEnabled:row.enabled===true,referenceProducts:total,sourceRowCount:sourceCount,snapshotRowCount:snapshotCount,
          priceListItems:Number(priceItems.rows[0]?.total||0),skuMatches:priceItems.rows[0]?.sku_matches||{},sourceSkuMatches:sourceCodes.rows[0]?.source_sku_matches||{},uniquelyMapped:Number(priceItems.rows[0]?.unique_mapped||0),
          unmapped:Number(priceItems.rows[0]?.unmapped||0),ambiguous:Number(priceItems.rows[0]?.ambiguous||0),
          readAt:reference.rows[0]?.read_at??null,lastSuccessAt:lastSuccess,officialPrices:'unverified'};
      });
      return res.json({ok:true,data});
    }catch{return res.status(503).json({ok:false,code:'SEPIDYAR_CATALOG_MAPPING_UNAVAILABLE'});}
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
    const canReadFinancials=Boolean(auth&&(auth.isSuperAdmin||auth.commercialLimits?.canViewFinancials||hasStaffPermission(auth,'finance','view')||hasStaffPermission(auth,'finance','view_financials')));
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
        const config=await client.query('SELECT source_binding,resources,enabled,state,generation FROM crm.sepidyar_v1_sync_config WHERE id=1');
        if(!config.rows.length)return {status:'not_configured',syncEnabled:false,syncState:'missing',records:[],total:0,readAt:null,lastSuccessAt:null,errorCode:null,sourceRowCount:null,mirrorStatus:'not_comparable',page,pageSize,totalPages:0,hasMore:false};
        const row=config.rows[0];
        if(!(row.resources as string[]).includes(resource))return {status:'not_selected',syncEnabled:row.enabled===true,syncState:String(row.state||'unknown'),records:[],total:0,readAt:null,lastSuccessAt:null,errorCode:null,sourceRowCount:null,mirrorStatus:'not_comparable',page,pageSize,totalPages:0,hasMore:false};
        let partyRef:string|null=null;
        if(typeof contactId==='string'){
          partyRef=await resolveSepidyarV1ContactPartyRef(client,String(row.source_binding),contactId);
          if(partyRef===null)
            return {status:'not_linked',records:[],total:0,readAt:null,lastSuccessAt:null,errorCode:null,page,pageSize,totalPages:0,hasMore:false};
        }
        const state=await client.query(
          'SELECT state,last_success_at,last_error_code,last_row_count FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1 AND resource=$2 AND generation=$3',
          [row.source_binding,resource,row.generation]
        );
        let records:any[]=[];
        let total=0;
        let readAt:string|null=null;
        if(resource==='customers'){
          const result=await client.query(`
            SELECT id,external_id,name,type,company_name,phone,email,customer_code,accounting_code,
              city,address,CASE WHEN $5::boolean THEN payment_profile_credit_limit ELSE NULL END AS payment_profile_credit_limit,created_at_date
            FROM crm.contacts
            WHERE source_system='sepidyar_v1' AND external_id LIKE 'sepidyar:'||$1||':%'
              AND EXISTS (SELECT 1 FROM crm.sepidyar_v1_sync_snapshots s,
                LATERAL jsonb_array_elements(s.rows) p(value)
                WHERE s.source_binding=$1 AND s.resource='customers' AND s.generation=$2
                  AND 'sepidyar:'||$1||':'||(p.value->>'partyId')=crm.contacts.external_id)
            ORDER BY name,id LIMIT $3 OFFSET $4
          `,[row.source_binding,row.generation,pageSize,offset,canReadFinancials]);
          const count=await client.query(`
            SELECT count(*)::int AS total,max(last_external_sync_at) AS read_at
            FROM crm.contacts
            WHERE source_system='sepidyar_v1' AND external_id LIKE 'sepidyar:'||$1||':%'
              AND EXISTS (SELECT 1 FROM crm.sepidyar_v1_sync_snapshots s,
                LATERAL jsonb_array_elements(s.rows) p(value)
                WHERE s.source_binding=$1 AND s.resource='customers' AND s.generation=$2
                  AND 'sepidyar:'||$1||':'||(p.value->>'partyId')=crm.contacts.external_id)
          `,[row.source_binding,row.generation]);
          records=result.rows;total=Number(count.rows[0]?.total??0);readAt=count.rows[0]?.read_at??null;
        }else if(resource==='products'){
          const result=await client.query(`
            SELECT p.external_id,p.code,p.title,p.unit_title,p.unit_ref,p.sale_unit_ref,p.sellable,p.is_active,p.read_at,
              CASE WHEN jsonb_typeof(source_row.value->'priceNoteItem')='array'
                THEN jsonb_array_length(source_row.value->'priceNoteItem') ELSE 0 END AS price_note_count
            FROM crm.sepidyar_v1_products p
            LEFT JOIN LATERAL (
              SELECT item.value FROM crm.sepidyar_v1_sync_snapshots snapshot
              CROSS JOIN LATERAL jsonb_array_elements(snapshot.rows) AS item(value)
              WHERE snapshot.source_binding=p.source_binding AND snapshot.resource='products' AND snapshot.generation=p.generation AND item.value->>'itemID'=p.external_id::text
              LIMIT 1
            ) source_row ON TRUE
            WHERE p.source_binding=$1 AND p.generation=$4 ORDER BY p.code,p.external_id LIMIT $2 OFFSET $3 `,[row.source_binding,pageSize,offset,row.generation]);
          const count=await client.query('SELECT count(*)::int AS total,max(read_at) AS read_at FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND generation=$2',[row.source_binding,row.generation]);
          records=result.rows;total=Number(count.rows[0]?.total??0);readAt=count.rows[0]?.read_at??null;
        }else if(resource==='warehouses'){
          const result=await client.query(`
            SELECT external_id,code,title,phone,address,account_sl_ref,is_active,read_at
            FROM crm.sepidyar_v1_warehouses WHERE source_binding=$1 AND generation=$4 ORDER BY code,external_id LIMIT $2 OFFSET $3 `,[row.source_binding,pageSize,offset,row.generation]);
          const count=await client.query('SELECT count(*)::int AS total,max(read_at) AS read_at FROM crm.sepidyar_v1_warehouses WHERE source_binding=$1 AND generation=$2',[row.source_binding,row.generation]);
          records=result.rows;total=Number(count.rows[0]?.total??0);readAt=count.rows[0]?.read_at??null;
        }else if(resource==='stockSummary'){
          const result=await client.query(`
            SELECT external_id,item_ref,warehouse_ref,tracing_ref,unit_ref,fiscal_year_ref,
              input_quantity,output_quantity,quantity,sale_quantity,sale_with_reserve_quantity,
              item_code,item_title,stock_code,stock_title,unit_title,fiscal_year_title,read_at
            FROM crm.sepidyar_v1_stock_balances WHERE source_binding=$1 AND generation=$4 ORDER BY item_code,warehouse_ref,external_id LIMIT $2 OFFSET $3 `,[row.source_binding,pageSize,offset,row.generation]);
          const count=await client.query('SELECT count(*)::int AS total,max(read_at) AS read_at FROM crm.sepidyar_v1_stock_balances WHERE source_binding=$1 AND generation=$2',[row.source_binding,row.generation]);
          records=result.rows;total=Number(count.rows[0]?.total??0);readAt=count.rows[0]?.read_at??null;
        }else{
          const result=await readSepidyarV1ReferencePage(client,{sourceBinding:String(row.source_binding),generation:Number(row.generation),resource,pageSize,offset,partyRef});
          records=result.records;total=result.total;readAt=result.readAt;
        }
        const sourceRowCount=state.rows[0]?.last_row_count===null||state.rows[0]?.last_row_count===undefined?null:Number(state.rows[0].last_row_count);
        const hasSnapshot=['products','warehouses','stockSummary'].includes(resource);
        const snapshot=hasSnapshot?await client.query('SELECT row_count FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1 AND resource=$2 AND generation=$3',[row.source_binding,resource,row.generation]):{rows:[]};
        const snapshotRowCount=snapshot.rows[0]?.row_count===null||snapshot.rows[0]?.row_count===undefined?null:Number(snapshot.rows[0].row_count);
        const comparableMirror=['products','warehouses','stockSummary','partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'].includes(resource);
        const mirrorCount=hasSnapshot?snapshotRowCount:sourceRowCount;
        const mirrorStatus=comparableMirror&&mirrorCount!==null?(mirrorCount===total?'matched':'mismatch'):hasSnapshot?'mismatch':'not_comparable';
        return {status:row.enabled===true?(state.rows[0]?.state??'pending'):'disabled',syncEnabled:row.enabled===true,
          syncState:state.rows[0]?.state??row.state??'pending',generation:Number(row.generation||0),records,total,readAt,
          lastSuccessAt:state.rows[0]?.last_success_at??null,errorCode:state.rows[0]?.last_error_code??null,
          sourceRowCount,snapshotRowCount,snapshotTracked:hasSnapshot,mirrorStatus,
          page,pageSize,totalPages:Math.ceil(total/pageSize),hasMore:offset+records.length<total};
      });
      return res.json({ok:true,data});
    }catch{return res.status(503).json({ok:false,code:'SEPIDYAR_V1_RESOURCE_READ_FAILED'});}
  });
  // Compatibility with the live read-only historical ledger. Keep the existing
  // contact and document permissions, and never write to the source/view.
  router.get('/api/crm/contacts/:id/sepidar-documents',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const auth=req.staffAuth;
    if(!auth||!hasStaffPermission(auth,'contacts','view'))
      return res.status(403).json({ok:false,code:'SEPIDAR_DOCUMENT_READ_FORBIDDEN'});
    const allowedTypes=[
      ...(auth.isSuperAdmin||hasStaffPermission(auth,'proformas','view')?['quotations']:[]),
      ...(auth.isSuperAdmin||hasStaffPermission(auth,'invoices','view')?['invoices','returnedInvoices']:[]),
    ];
    if(!allowedTypes.length)return res.status(403).json({ok:false,code:'SEPIDAR_DOCUMENT_READ_FORBIDDEN'});
    const contactId=String(req.params.id||'').trim();
    if(!contactId||contactId.length>200)return res.status(400).json({ok:false,code:'SEPIDAR_DOCUMENT_CONTACT_INVALID'});
    const db=crmRepo.read();
    const contact=db.contacts.find(item=>String(item.id)===contactId);
    if(!contact||!filterRecordsByDataScope(auth,[contact],db).length)
      return res.status(404).json({ok:false,code:'SEPIDAR_DOCUMENT_CONTACT_NOT_FOUND'});
    const limitRaw=typeof req.query.limit==='string'?Number(req.query.limit):50;
    const offsetRaw=typeof req.query.offset==='string'?Number(req.query.offset):0;
    const limit=Number.isSafeInteger(limitRaw)&&limitRaw>0?Math.min(limitRaw,100):50;
    const offset=Number.isSafeInteger(offsetRaw)&&offsetRaw>=0?Math.min(offsetRaw,5000000):0;
    const canReadFinancials=Boolean(auth.isSuperAdmin||auth.commercialLimits?.canViewFinancials||hasStaffPermission(auth,'finance','view')||hasStaffPermission(auth,'finance','view_financials'));
    try{
      const data=await transaction(async client=>{
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        // This deployment-local projection is optional. Refuse persistent
        // JSON storage or any substitute relation with the same name.
        const view=await client.query("SELECT c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='crm' AND c.relname='customer_sepidar_document_ledger_v1'");
        if(view.rows[0]?.relkind!=='v')return null;
        const count=await client.query(
          'SELECT count(*)::int AS total FROM crm.customer_sepidar_document_ledger_v1 WHERE contact_id=$1 AND document_type=ANY($2::text[])',
          [contactId,allowedTypes]);
        const result=await client.query(`
          SELECT document_type,external_document_id,source_customer_id,accounting_code,document_number,customer_name,
            document_date,expiration_date,quotation_ref,note,price,net_price,discount,addition,tax,duty,closed,item_count,items,read_at
          FROM crm.customer_sepidar_document_ledger_v1
          WHERE contact_id=$1 AND document_type=ANY($2::text[])
          ORDER BY document_date DESC NULLS LAST,document_type,external_document_id DESC LIMIT $3 OFFSET $4
        `,[contactId,allowedTypes,limit,offset]);
        const total=Number(count.rows[0]?.total??0);
        const items=result.rows.map(row=>redactHistoricalSepidarDocument(row,canReadFinancials));
        return {ok:true,source:'sepidar-ledger',readOnly:true,contactId,total,limit,offset,
          nextOffset:offset+items.length<total?offset+items.length:null,items};
      });
      if(!data)return res.status(503).json({ok:false,code:'SEPIDAR_LEDGER_VIEW_UNAVAILABLE'});
      return res.json(data);
    }catch{return res.status(503).json({ok:false,code:'SEPIDAR_DOCUMENT_READ_FAILED'});}
  });
  router.get('/api/crm/contacts/:id/sepidyar-profile',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const auth=req.staffAuth;
    if(!auth||!hasStaffPermission(auth,'contacts','view'))
      return res.status(403).json({ok:false,code:'SEPIDYAR_V1_PROFILE_FORBIDDEN'});
    const db=crmRepo.read();
    const contact=db.contacts.find(item=>String(item.id)===String(req.params.id));
    if(!contact||filterRecordsByDataScope(auth,[contact],db).length===0)
      return res.status(404).json({ok:false,code:'SEPIDYAR_V1_PROFILE_NOT_FOUND'});
    try{
      const data=await transaction(async client=>{
        const config=await client.query('SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
        if(!config.rows.length)return {status:'not_configured',customer:null,phones:[],addresses:[],readAt:null,phonesReadAt:null,addressesReadAt:null};
        const binding=String(config.rows[0].source_binding);
        const partyRef=await resolveSepidyarV1ContactPartyRef(client,binding,String(req.params.id));
        if(partyRef===null)return {status:'not_linked',customer:null,phones:[],addresses:[],readAt:null,phonesReadAt:null,addressesReadAt:null};
        return readSepidyarV1CustomerProfile(client,binding,partyRef,Boolean(auth.isSuperAdmin||auth.commercialLimits.canViewFinancials));
      });
      return res.json({ok:true,data});
    }catch{return res.status(503).json({ok:false,code:'SEPIDYAR_V1_PROFILE_READ_FAILED'});}
  });
  router.get('/api/crm/contacts/:id/sepidyar-documents',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const auth=req.staffAuth;
    if(!auth||!hasStaffPermission(auth,'contacts','view'))
      return res.status(403).json({ok:false,code:'SEPIDYAR_V1_DOCUMENTS_FORBIDDEN'});
    const db=crmRepo.read();
    const contact=db.contacts.find(item=>String(item.id)===String(req.params.id));
    const resolveOrigin=createDocumentOriginResolver(
      hasStaffPermission(auth,'inquiries','view')?filterRecordsByDataScope(auth,db.inquiries,db):[],
      hasStaffPermission(auth,'inquiries','view')&&hasStaffPermission(auth,'proformas','view')?filterRecordsByDataScope(auth,db.proformas,db):[]
    );

    if(!contact||contact.isArchived||filterRecordsByDataScope(auth,[contact],db).length===0)
      return res.status(404).json({ok:false,code:'SEPIDYAR_V1_DOCUMENTS_NOT_FOUND'});
    const resource=typeof req.query.resource==='string'?req.query.resource:undefined;
    const documentId=typeof req.query.documentId==='string'?req.query.documentId:undefined;
    if((resource&&!['quotations','invoices','returnedInvoices'].includes(resource))||(documentId&&(!resource||!/^\d{1,15}$/.test(documentId))))return res.status(400).json({ok:false,code:'SEPIDYAR_V1_DOCUMENT_RESOURCE_INVALID'});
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
        if((resource&&!resources.includes(resource))||!['quotations','invoices','returnedInvoices'].some(kind=>resources.includes(kind)))
          return {status:'not_selected',records:[],total:0,readAt:null,page,pageSize,hasMore:false};
        const partyMap=await readDocumentPartyMap(client,String(row.source_binding),[String(req.params.id)]);
        const partyRef=[...partyMap.keys()][0];
        if(!partyRef || partyMap.size!==1){
          const claims=await client.query("SELECT 1 FROM crm.sepidar_customer_links WHERE source_binding=$1 AND contact_id=$2 LIMIT 1",[String(row.source_binding),String(req.params.id)]);
          const sourceContact=contact.sourceSystem==='sepidyar_v1';
          return {status:claims.rows.length||sourceContact?'identity_unverified':'not_linked',records:[],total:0,readAt:null,page,pageSize,hasMore:false};
        }
        const result=await readSepidyarV1SalesDocumentsPage(client,{sourceBinding:String(row.source_binding),partyRef,pageSize,offset,resource,documentId});
        // An invoice may inherit only the note of its exact quotation in the
        // same source/customer. Conflicting explicit markers stay unresolved.
        const refIds=[...new Set(result.records.filter((doc:any)=>doc.resource==='invoices' && /^\d{1,15}$/.test(String(doc.quotation_ref||''))).map((doc:any)=>String(doc.quotation_ref)))];
        const parents=refIds.length?await client.query(
          "SELECT external_id::text AS id,note FROM crm.sepidyar_v1_sales_documents WHERE source_binding=$1 AND resource='quotations' AND customer_party_ref=$2 AND external_id=ANY($3::bigint[]) AND removed_from_source_at IS NULL",
          [String(row.source_binding),partyRef,refIds]):{rows:[]};
        const parentNotes=new Map(parents.rows.map((doc:any)=>[String(doc.id),doc.note]));
        for(const doc of result.records) doc.origin=resolveOrigin(String(req.params.id),doc.note,doc.resource==='invoices'?parentNotes.get(String(doc.quotation_ref)):null);

        return {status:'ok',...result,page,pageSize,hasMore:offset+result.records.length<result.total};
      });
      const canReadFinancials=Boolean(auth.isSuperAdmin||auth.commercialLimits?.canViewFinancials||hasStaffPermission(auth,'finance','view')||hasStaffPermission(auth,'finance','view_financials'));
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
  // Cross-customer sales documents for the Sales Documents Center. Scoped to the
  // staff member's visible contacts; financial fields follow the per-customer rule.
  router.get('/api/crm/sepidyar-v1/sales-documents',requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const auth=req.staffAuth;
    if(!auth||!hasStaffPermission(auth,'contacts','view'))
      return res.status(403).json({ok:false,code:'SEPIDYAR_V1_DOCUMENTS_FORBIDDEN'});
    const resourceRaw=typeof req.query.resource==='string'?req.query.resource:'all';
    if(!['all','quotations','invoices','returnedInvoices'].includes(resourceRaw))
      return res.status(400).json({ok:false,code:'SEPIDYAR_V1_DOCUMENT_RESOURCE_INVALID'});
    const qRaw=normalizeDocumentSearch(req.query.q);
    const q=qRaw?`%${qRaw.replace(/[\\%_]/g,'\\$&')}%`:null;
    const pageRaw=typeof req.query.page==='string'?Number(req.query.page):1;
    const sizeRaw=typeof req.query.pageSize==='string'?Number(req.query.pageSize):25;
    const page=Number.isSafeInteger(pageRaw)&&pageRaw>0?Math.min(pageRaw,100000):1;
    const pageSize=Number.isSafeInteger(sizeRaw)&&sizeRaw>0?Math.min(sizeRaw,50):25;
    const offset=(page-1)*pageSize;
    const db=crmRepo.read();
    const contactIds=filterRecordsByDataScope(auth,db.contacts,db).filter(item=>!item.isArchived).map(item=>String(item.id));
    const resolveOrigin=createDocumentOriginResolver(
      hasStaffPermission(auth,'inquiries','view')?filterRecordsByDataScope(auth,db.inquiries,db):[],
      hasStaffPermission(auth,'inquiries','view')&&hasStaffPermission(auth,'proformas','view')?filterRecordsByDataScope(auth,db.proformas,db):[]
    );
    const canReadFinancials=Boolean(auth.isSuperAdmin||auth.commercialLimits?.canViewFinancials||hasStaffPermission(auth,'finance','view')||hasStaffPermission(auth,'finance','view_financials'));
    const financialKeys=new Set(['price','net_price','price_in_base_currency','discount','discount_in_base_currency','addition',
      'addition_in_base_currency','tax','tax_in_base_currency','duty','duty_in_base_currency','net_price_in_base_currency']);
    try{
      const data=await transaction(async client=>{
        const config=await client.query('SELECT source_binding,resources FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
        const empty={records:[],total:0,totalsByResource:{quotations:0,invoices:0,returnedInvoices:0},conversion:{known:false,linked:0,unlinked:0},readAt:null};
        if(!config.rows.length)return {status:'not_configured',...empty};
        const row=config.rows[0],binding=String(row.source_binding),resources=row.resources as string[];
        const selected=['quotations','invoices','returnedInvoices'].filter(resource=>resources.includes(resource));
        if(!selected.length)return {status:'not_selected',...empty};
        const resourceFilter=resourceRaw==='all'?selected:selected.filter(resource=>resource===resourceRaw);
        if(!resourceFilter.length)return {status:'not_selected',...empty};
        if(!contactIds.length)return {status:'ok',...empty,hasMore:false};
        const partyToContact=await readDocumentPartyMap(client,binding,contactIds);
        const partyRefs=[...partyToContact.keys()];
        if(!partyRefs.length)return {status:'ok',...empty,hasMore:false};
        const invoiceSnapshot=selected.includes('invoices')?await client.query("SELECT 1 FROM crm.sepidyar_v1_sync_snapshots WHERE source_binding=$1 AND resource='invoices' LIMIT 1",[binding]):{rows:[]};
        const conversionKnown=selected.includes('quotations')&&invoiceSnapshot.rows.length>0;
        const filterSql=`d.source_binding=$1 AND d.customer_party_ref::text=ANY($2::text[]) AND d.resource=ANY($3::text[])
          AND d.removed_from_source_at IS NULL AND ($4::text IS NULL OR d.document_number ILIKE $4 OR d.customer_name ILIKE $4 OR d.party_code ILIKE $4)`;
        const params=[binding,partyRefs,resourceFilter,q];
        const docs=await client.query(`
          WITH invoice_links AS (
            SELECT customer_party_ref,quotation_ref,count(*)::int AS linked_invoice_count
            FROM crm.sepidyar_v1_sales_documents WHERE source_binding=$1 AND resource='invoices'
              AND removed_from_source_at IS NULL AND quotation_ref IS NOT NULL AND customer_party_ref::text=ANY($2::text[])
            GROUP BY customer_party_ref,quotation_ref
          )
          SELECT d.resource,d.external_id,d.customer_party_ref::text AS customer_party_ref,d.customer_name,d.party_code,d.document_number,
            d.document_date,d.expiration_date,d.currency_ref,d.price,d.net_price,d.price_in_base_currency,d.discount,d.discount_in_base_currency,
            d.addition,d.addition_in_base_currency,d.tax,d.tax_in_base_currency,d.duty,d.duty_in_base_currency,d.net_price_in_base_currency,
            d.closed,d.read_at,d.quotation_ref,d.note AS source_note,parent.note AS quotation_note,cur.title AS currency_title,q.status AS delivery_status,
            q.customer_action_at,q.customer_note,q.contact_id AS delivery_contact_id,
            CASE WHEN d.resource='quotations' THEN COALESCE(il.linked_invoice_count,0) ELSE NULL END AS linked_invoice_count
          FROM crm.sepidyar_v1_sales_documents d
          LEFT JOIN invoice_links il ON d.resource='quotations' AND il.customer_party_ref=d.customer_party_ref AND il.quotation_ref=d.external_id
          LEFT JOIN crm.sepidyar_v1_proforma_delivery q ON d.resource='quotations' AND q.source_binding=d.source_binding AND q.external_document_id=d.external_id
            AND q.contact_id IS NOT NULL
          LEFT JOIN crm.sepidyar_v1_sales_documents parent ON d.resource='invoices' AND parent.source_binding=d.source_binding
            AND parent.resource='quotations' AND parent.external_id=d.quotation_ref AND parent.customer_party_ref=d.customer_party_ref
            AND parent.removed_from_source_at IS NULL
          LEFT JOIN crm.sepidyar_v1_reference_records cur ON cur.source_binding=d.source_binding AND cur.resource='currencies' AND cur.external_id=d.currency_ref
          WHERE ${filterSql}
          ORDER BY d.document_date DESC NULLS LAST,d.resource,d.external_id DESC LIMIT $5 OFFSET $6
        `,[...params,pageSize,offset]);
        const count=await client.query(`SELECT d.resource,count(*)::int AS total,max(d.read_at) AS read_at
          FROM crm.sepidyar_v1_sales_documents d WHERE ${filterSql} GROUP BY d.resource`,[binding,partyRefs,selected,q]);
        const totalsByResource={quotations:0,invoices:0,returnedInvoices:0};
        let readAt:string|null=null;
        for(const entry of count.rows){
          if(entry.resource in totalsByResource)totalsByResource[entry.resource as keyof typeof totalsByResource]=Number(entry.total||0);
          if(entry.read_at&&(!readAt||new Date(entry.read_at).getTime()>new Date(readAt).getTime()))readAt=new Date(entry.read_at).toISOString();
        }
        const total=resourceFilter.reduce((sum,key)=>sum+totalsByResource[key as keyof typeof totalsByResource],0);
        const conversion={known:conversionKnown,linked:0,unlinked:0};
        if(conversionKnown&&selected.includes('quotations')){
          const result=await client.query(`
            WITH invoice_links AS (
              SELECT DISTINCT customer_party_ref,quotation_ref FROM crm.sepidyar_v1_sales_documents
              WHERE source_binding=$1 AND resource='invoices' AND removed_from_source_at IS NULL AND quotation_ref IS NOT NULL
                AND customer_party_ref::text=ANY($2::text[])
            )
            SELECT count(*) FILTER(WHERE il.quotation_ref IS NOT NULL)::int AS linked,
                   count(*) FILTER(WHERE il.quotation_ref IS NULL)::int AS unlinked
            FROM crm.sepidyar_v1_sales_documents d
            LEFT JOIN invoice_links il ON il.customer_party_ref=d.customer_party_ref AND il.quotation_ref=d.external_id
            WHERE ${filterSql}
          `,[binding,partyRefs,['quotations'],q]);
          conversion.linked=Number(result.rows[0]?.linked||0);conversion.unlinked=Number(result.rows[0]?.unlinked||0);
        }
        const records=docs.rows.map((doc:any)=>{
          const out:Record<string,unknown>={...doc,invoice_resource_selected:conversionKnown,contactId:partyToContact.get(String(doc.customer_party_ref))??null};
          if(String(doc.delivery_contact_id||'')!==String(out.contactId||'')){delete out.delivery_status;delete out.customer_action_at;delete out.customer_note;}
          delete out.delivery_contact_id;
          out.origin=resolveOrigin(out.contactId,doc.source_note,doc.quotation_note);
          delete out.source_note;delete out.quotation_note;
          if(!canReadFinancials)for(const key of financialKeys)delete out[key];
          return out;
        });
        return {status:'ok',records,total,totalsByResource,conversion,readAt,hasMore:offset+records.length<total};
      });
      return res.json({ok:true,data:{...data,page,pageSize}});
    }catch{return res.status(503).json({ok:false,code:'SEPIDYAR_V1_DOCUMENTS_READ_FAILED'});}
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
