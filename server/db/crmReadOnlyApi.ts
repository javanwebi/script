import { getPublishedCustomerProforma, listPublishedCustomerProformas } from './customerPublishedProformas';
import type { Express, Request, Response } from 'express';
import { getPortalIdentity } from '../../api/portal';
import { database, databaseEnabled } from './connection';
import { crmReadOnlyClient } from './crmReadOnlyClient';

function sendError(res: Response,error: unknown) {
  const e=error as {status?:number;code?:string;message?:string};
  return res.status(e.status || 503).json({success:false,code:e.code || 'SEPIDAR_READ_FAILED',message:e.message || 'دریافت اطلاعات سپیدار انجام نشد.'});
}

async function publishedProformaCustomerId(req: Request): Promise<string> {
  const { user } = await getPortalIdentity(req);
  if (!user?.id) throw Object.assign(new Error('ابتدا وارد حساب مشتری شوید.'), { status: 401, code: 'PORTAL_LOGIN_REQUIRED' });
  if (user.mustChangePassword === true) throw Object.assign(new Error('ابتدا رمز اولیه حساب را تغییر دهید.'), { status: 403, code: 'PORTAL_PASSWORD_CHANGE_REQUIRED' });
  if (!databaseEnabled()) throw Object.assign(new Error('اتصال به پایگاه داده اصلی در دسترس نیست.'), { status: 503, code: 'PORTAL_DATABASE_UNAVAILABLE' });
  return String(user.id);
}

async function websiteCustomerKey(req: Request, capability: 'commerce' | 'prices' | 'stock' | 'documents' | 'both' = 'commerce'): Promise<string> {
  const identity=await getPortalIdentity(req);
  if(!identity.user)throw Object.assign(new Error('ابتدا وارد حساب مشتری شوید.'),{status:401,code:'PORTAL_LOGIN_REQUIRED'});
  if(identity.user.mustChangePassword===true)throw Object.assign(new Error('ابتدا رمز اولیه حساب را تغییر دهید.'),{status:403,code:'PORTAL_PASSWORD_CHANGE_REQUIRED'});
  if(!identity.canReadCommerce)throw Object.assign(new Error('دسترسی مشاهده اطلاعات تجاری برای این حساب فعال نیست.'),{status:403,code:'PORTAL_COMMERCE_ACCESS_REQUIRED'});
  if((capability==='prices'||capability==='both')&&identity.user.canViewPrices!==true)throw Object.assign(new Error('دسترسی مشاهده قیمت برای این حساب فعال نیست.'),{status:403,code:'PORTAL_PRICE_ACCESS_REQUIRED'});
  if((capability==='stock'||capability==='both')&&identity.user.canViewStock!==true)throw Object.assign(new Error('دسترسی مشاهده موجودی برای این حساب فعال نیست.'),{status:403,code:'PORTAL_STOCK_ACCESS_REQUIRED'});
  if(!databaseEnabled())throw Object.assign(new Error('اتصال به پایگاه داده اصلی در دسترس نیست.'),{status:503,code:'PORTAL_DATABASE_UNAVAILABLE'});
  const userId=String(identity.user.authUserId || identity.user.id || '');
  if(!userId)throw Object.assign(new Error('شناسه حساب مشتری معتبر نیست.'),{status:401,code:'PORTAL_IDENTITY_INVALID'});
  const result=await database().query('SELECT id FROM public.crm_customers WHERE auth_user_id=$1 LIMIT 1',[userId]);
  if(result.rows.length===1)return 'crm:'+String(result.rows[0].id);
  return 'profile:'+userId;
}

/** Browser-facing routes. CRM credentials remain server-only; prices and documents
 * are resolved against the signed-in customer's exact canonical CRM link. */
export function registerCrmReadOnlyApi(app: Express) {
  app.get('/api/portal/sepidar/products',async(req,res)=>{
    res.setHeader('Cache-Control','public, max-age=60, stale-while-revalidate=30');
    try{
      const data=await crmReadOnlyClient.listProducts(String(req.query.q||''),Math.min(100,Math.max(1,Number(req.query.limit)||50)),Math.max(0,Number(req.query.offset)||0));
      const items=data.items.map((item:any)=>{const {basePrice,price,prices,stockQuantity,availableQuantity,...publicItem}=item;return publicItem;});
      return res.json({success:true,source:'sepidar',readOnly:true,data:{...data,items}});
    }catch(error){return sendError(res,error);}
  });

  app.get('/api/portal/sepidar/prices',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    try{
      const key=await websiteCustomerKey(req,'prices');
      const data=await crmReadOnlyClient.listCustomerPrices(key,String(req.query.q||''),Math.min(100,Math.max(1,Number(req.query.limit)||50)),Math.max(0,Number(req.query.offset)||0));
      return res.json({success:true,source:'sepidar',readOnly:true,data});
    }catch(error){return sendError(res,error);}
  });

  app.get('/api/portal/sepidar/products/:sku/commercial',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    try{
      const key=await websiteCustomerKey(req,'both');
      const data=await crmReadOnlyClient.getCommercialProduct(String(req.params.sku),key);
      return res.json({success:true,source:'sepidar',readOnly:true,data});
    }catch(error){return sendError(res,error);}
  });

  app.get('/api/portal/sepidar/products/:sku/price',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    try{
      const key=await websiteCustomerKey(req,'prices');
      const data=await crmReadOnlyClient.getCustomerPrice(String(req.params.sku),key);
      return res.json({success:true,source:'sepidar',readOnly:true,data});
    }catch(error){return sendError(res,error);}
  });

  app.get('/api/portal/sepidar/products/:sku/stock',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    try{
      await websiteCustomerKey(req,'stock');
      const data=await crmReadOnlyClient.getStock(String(req.params.sku),req.query.warehouseCode?String(req.query.warehouseCode):undefined);
      return res.json({success:true,source:'sepidar',readOnly:true,data});
    }catch(error){return sendError(res,error);}
  });

  app.get('/api/portal/sepidar/proformas',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    try{
      const customerId=await publishedProformaCustomerId(req);
      const limit=Math.min(100,Math.max(1,Math.floor(Number(req.query.limit)||50)));
      const offset=Math.min(100000,Math.max(0,Math.floor(Number(req.query.offset)||0)));
      const data=await listPublishedCustomerProformas(database(),customerId,limit,offset);
      return res.json({success:true,source:'sepidar',readOnly:true,data});
    }catch(error){return sendError(res,error);}
  });

  app.get('/api/portal/sepidar/invoices',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    try{
      const key=await websiteCustomerKey(req,'documents');
      const data=await crmReadOnlyClient.listInvoices(key,Math.min(100,Math.max(1,Number(req.query.limit)||50)),Math.max(0,Number(req.query.offset)||0));
      return res.json({success:true,source:'sepidar',readOnly:true,data});
    }catch(error){return sendError(res,error);}
  });

  app.get('/api/portal/sepidar/proformas/:id',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    try{
      const customerId=await publishedProformaCustomerId(req);
      const documentId=String(req.params.id).trim();
      const data=documentId.length <= 160 ? await getPublishedCustomerProforma(database(),customerId,documentId) : null;
      if (!data) return res.status(404).json({ success:false,code:'PORTAL_PROFORMA_NOT_FOUND' });
      return res.json({success:true,source:'sepidar',readOnly:true,data});
    }catch(error){return sendError(res,error);}
  });

  app.get('/api/portal/sepidar/invoices/:id',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    try{
      const key=await websiteCustomerKey(req,'documents');
      const data=await crmReadOnlyClient.getInvoice(key,String(req.params.id));
      return res.json({success:true,source:'sepidar',readOnly:true,data});
    }catch(error){return sendError(res,error);}
  });
}
