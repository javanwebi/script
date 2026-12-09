import {Router} from 'express';
import {database} from '../../../server/db/connection.ts';
import {requireStaffAuth,requirePermission} from '../auth.ts';
export function createQuoteCheckoutRouter(){
 const router=Router();
 router.get('/api/crm/quote-checkouts',requireStaffAuth,requirePermission('finance','view'),requirePermission('finance','view_financials'),async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  // Until a canonical owner/department mapping for checkout rows is established,
  // permit global access only to the administrator; never leak other staff dossiers.
  if(!req.staffAuth?.isSuperAdmin)return res.status(403).json({ok:false,error:'دسترسی کارتابل جدید فعلاً برای مدیر ارشد فعال است.'});
  try{
   const result=await database().query(`SELECT q.id,q.inquiry_id AS "inquiryId",q.document_number AS "documentNumber",q.customer_id AS "customerId",
    q.recipient_name AS "recipientName",q.recipient_phone AS "recipientPhone",q.shipping_address AS "shippingAddress",
    q.currency,q.document_total::text AS "documentTotal",q.shipping_amount::text AS "shippingAmount",q.final_amount::text AS "finalAmount",
    q.carrier_name AS "carrierName",q.service_name AS "serviceName",q.shipping_mode AS "shippingMode",
    q.payment_method AS "paymentMethod",q.payment_term_days AS "paymentTermDays",CASE WHEN s.checkout_id IS NULL THEN q.payment_status WHEN o.id IS NULL THEN 'settlement_review_required' WHEN o.payment_status='refunded' THEN 'refunded' WHEN s.method='online' THEN CASE WHEN o.payment_status='paid' THEN 'paid' ELSE 'settlement_review_required' END WHEN s.method='credit' THEN 'credit_approved' ELSE 'check_approved' END AS "paymentStatus",q.created_at AS "createdAt",
    s.order_id AS "orderId",o.metadata->>'orderNumber' AS "orderNumber",o.metadata->>'invoiceWorkflow' AS "invoiceWorkflow",
    (SELECT count(*)::int FROM crm.quote_checkout_lines l WHERE l.checkout_id=q.id) AS "lineCount"
    FROM crm.quote_checkout_requests q LEFT JOIN crm.quote_checkout_settlements s ON s.checkout_id=q.id LEFT JOIN public.orders o ON o.id=s.order_id ORDER BY q.created_at DESC LIMIT 100`);
   res.json({ok:true,data:result.rows});
  }catch{res.status(503).json({ok:false,error:'کارتابل پرداخت در دسترس نیست یا مهاجرت دیتابیس هنوز اجرا نشده است.'});}
 });
 return router;
}
