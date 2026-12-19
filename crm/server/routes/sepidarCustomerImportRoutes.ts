import {configureSepidarDurableSync,disableSepidarDurableSync,sepidarDurableSyncEnabled,sepidarDurableSyncStatus,readSepidarOperationalPage,readSepidarCustomerDossier} from '../sepidarDurableSync.ts';
import { createSepidarReadSessionStore, sepidarReadSessionBinding, fetchSepidarV101CustomerBatch, joinSepidarPreviewReferenceLabels, readSepidarV101DocumentPreview, previewSepidarV101Resource, verifySepidarV101Connection, isSepidarV101Resource, SEPIDAR_SELECTION_LIMIT, readSepidarV101Settings, readSepidarResourceEnv, SepidarV101Error } from '../sepidarV101Customer.ts';
import { Router } from 'express';
import { database, transaction } from '../../../server/db/connection.ts';
import { requireStaffAuth } from '../auth.ts';
import { applySepidarCustomerPlan, assertSepidarCustomerAction, collectSepidarCustomers, CustomerImportError, planSepidarCustomers, sepidarCustomerFeaturePolicy } from '../sepidarCustomerImport.ts';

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
    return res.json({ok:true,allowApply:policy.allowApply, v101:process.env.CRM_SEPIDAR_CUSTOMER_PROTOCOL==='v101', batchEnabled:process.env.CRM_SEPIDAR_CUSTOMER_PROTOCOL==='v101'&&process.env.CRM_SEPIDAR_V101_BATCH_READ==='1'});
  });
  const resourcesPath='/api/crm/sepidar/resource-preview';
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
      checks,origin:settings?.origin,gatewayKeyRequired:Boolean(settings?.keyHeader),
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
  if(statusOnly&&!allowProvisionedResources)return router;
  router.post(resourcesPath,requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const env=resourceEnv();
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
  if(statusOnly)return router;
  router.post('/api/crm/sepidar/customer-import', requireStaffAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.staffAuth?.isSuperAdmin) return res.status(403).json({ ok:false,code:'SEPIDAR_CUSTOMER_IMPORT_FORBIDDEN' });
    if (!req.is('application/json')) return res.status(415).json({ ok:false,code:'SEPIDAR_JSON_REQUIRED' });
    const mode = req.body?.mode;
    const digest = req.body?.digest;
    if (mode !== 'preview' && (mode !== 'apply' || typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest)))
      return res.status(400).json({ok:false,code:'SEPIDAR_PREVIEW_REQUIRED'});
    try { assertSepidarCustomerAction(sepidarCustomerFeaturePolicy(process.env), mode); }
    catch (error) {
      if (error instanceof CustomerImportError || error instanceof SepidarV101Error) return res.status(error.status).json({ok:false,code:error.code});
      throw error;
    }
    if (active || Date.now() < availableAt) return res.status(429).json({ok:false,code:'SEPIDAR_IMPORT_BUSY'});
    active = true;
    try {
      const customers = await collectSepidarCustomers(req.body, process.env);
      if (mode === 'preview') {
        const { digest, plan } = await planSepidarCustomers(database(), customers);

        const summary = {total:plan.length,create:0,existing:0,conflict:0,profileDrift:0};
        for(const row of plan){summary[row.action]++;if(row.profileDrift)summary.profileDrift++;}
        const allowApply = sepidarCustomerFeaturePolicy(process.env).allowApply && plan.length<=100 && summary.conflict===0;
        const sorted=[...plan].sort((a,b)=>Number(b.action==='conflict')-Number(a.action==='conflict')||Number(b.profileDrift)-Number(a.profileDrift));
        return res.json({ok:true,data:{...(allowApply ? {digest} : {}), summary,
          customers:sorted.slice(0,20).map(({name,accountingCode,action,reviewReason,profileDrift})=>({name,accountingCode,action,reviewReason,profileDrift}))}});
      }
      const result = await transaction(async client => {
        await client.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_runtime_write',0))");
        const ready = await client.query('SELECT id FROM crm.schema_metadata WHERE id=1 FOR UPDATE');
        if (ready.rowCount !== 1) throw new CustomerImportError(503, 'CRM_SCHEMA_NOT_READY');
        return applySepidarCustomerPlan(client, customers, digest, req.staffAuth!.user);
      });
      return res.json({ok:true,data:result});
    } catch (error) {
      if (error instanceof CustomerImportError) return res.status(error.status).json({ok:false,code:error.code});
      return res.status(503).json({ok:false,code:'SEPIDAR_CUSTOMER_IMPORT_UNAVAILABLE'});
    } finally { active = false; availableAt = Date.now() + 1500; }
  });
  return router;
}
