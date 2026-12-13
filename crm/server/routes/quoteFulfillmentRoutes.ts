import {Router} from 'express';
import {database,transaction} from '../../../server/db/connection.ts';
import {parseFulfillmentInput,advanceQuoteFulfillment} from '../../../server/db/quoteFulfillment.ts';
import {requireStaffAuth,requirePermission} from '../auth.ts';
export function createQuoteFulfillmentRouter(){
 const router=Router(),root='/api/crm/quote-fulfillment';
 router.get(root,requireStaffAuth,requirePermission('shipping','view'),async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  if(!req.staffAuth?.isSuperAdmin&&req.staffAuth?.dataScope!=='all')return res.status(403).json({ok:false,error:'دسترسی به سفارش‌های سراسری مجاز نیست.'});
  try{
   const {rows}=await database().query(`SELECT o.id,o.metadata->>'orderNumber' AS "orderNumber",o.status::text AS status,
    q.carrier_name AS "carrierName",q.service_name AS "serviceName",q.recipient_name AS "recipientName",q.recipient_phone AS "recipientPhone",q.shipping_address AS "shippingAddress",
    o.tracking_number AS "trackingCode",o.metadata->>'invoiceWorkflow' AS "invoiceWorkflow",o.metadata->>'sepidarInvoiceId' AS "invoiceId"
    FROM crm.quote_checkout_settlements s JOIN crm.quote_checkout_requests q ON q.id=s.checkout_id JOIN public.orders o ON o.id=s.order_id
    WHERE o.status::text IN ('confirmed','packing','shipped','delivered') ORDER BY o.created_at DESC LIMIT 100`);
   res.json({ok:true,data:rows});
  }catch{res.status(503).json({ok:false,error:'کارتابل ارسال در دسترس نیست.'});}
 });
 router.patch(root+'/:id',requireStaffAuth,requirePermission('shipping','edit'),async(req,res)=>{
  if(!req.staffAuth?.isSuperAdmin&&req.staffAuth?.dataScope!=='all')return res.status(403).json({ok:false,error:'دسترسی به سفارش‌های سراسری مجاز نیست.'});
  const input=parseFulfillmentInput(req.body),id=String(req.params.id||'');
  if(!input||!id||id.length>120)return res.status(400).json({ok:false,error:'اطلاعات مرسوله معتبر نیست.'});
  try{const data=await transaction(client=>advanceQuoteFulfillment(client,id,input,req.staffAuth!.user.id));res.json({ok:true,data});}
  catch(e){const error=e as Error&{status?:number};res.status(error.status||503).json({ok:false,error:error.status?error.message:'ثبت وضعیت ارسال انجام نشد.'});}
 });
 return router;
}
