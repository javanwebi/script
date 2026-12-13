import { previewSepidarV101Resource, SepidarV101Error } from '../sepidarV101Customer.ts';
import { Router } from 'express';
import { database, transaction } from '../../../server/db/connection.ts';
import { requireStaffAuth } from '../auth.ts';
import { applySepidarCustomerPlan, assertSepidarCustomerAction, collectSepidarCustomers, CustomerImportError, planSepidarCustomers, sepidarCustomerFeaturePolicy } from '../sepidarCustomerImport.ts';

export function createSepidarCustomerImportRouter() {
  const router = Router();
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
  const canPreviewResources=()=>sepidarCustomerFeaturePolicy(process.env).allowPreview &&
    process.env.CRM_SEPIDAR_CUSTOMER_PROTOCOL==='v101' && process.env.CRM_SEPIDAR_V101_RESOURCES_PREVIEW==='1';
  router.get(resourcesPath,requireStaffAuth,(req,res)=>{
    res.set('Cache-Control','no-store');
    return res.json({ok:true,enabled:Boolean(req.staffAuth?.isSuperAdmin&&canPreviewResources())});
  });
  router.post(resourcesPath,requireStaffAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!req.staffAuth?.isSuperAdmin||!canPreviewResources())return res.status(403).json({ok:false,code:'SEPIDAR_RESOURCE_PREVIEW_DISABLED'});
    if(!req.is('application/json'))return res.status(415).json({ok:false,code:'SEPIDAR_JSON_REQUIRED'});
    if(active||Date.now()<availableAt)return res.status(429).json({ok:false,code:'SEPIDAR_IMPORT_BUSY'});
    active=true;
    try {
      const data=await previewSepidarV101Resource(process.env,req.body);
      return res.json({ok:true,data});
    } catch(error) {
      if(error instanceof SepidarV101Error)return res.status(error.status).json({ok:false,code:error.code});
      return res.status(502).json({ok:false,code:'SEPIDAR_RESOURCE_READ_FAILED'});
    } finally {active=false;availableAt=Date.now()+1500;}
  });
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

        const summary = {total:plan.length,create:0,existing:0,conflict:0};
        for(const row of plan) summary[row.action]++;
        const allowApply = sepidarCustomerFeaturePolicy(process.env).allowApply && plan.length<=100 && summary.conflict===0;
        const sorted=[...plan].sort((a,b)=>Number(b.action==='conflict')-Number(a.action==='conflict'));
        return res.json({ok:true,data:{...(allowApply ? {digest} : {}), summary,
          customers:sorted.slice(0,20).map(({name,accountingCode,action})=>({name,accountingCode,action}))}});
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
