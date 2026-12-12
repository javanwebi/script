import crypto from 'node:crypto';
import type {SqlClient} from './connection';
import {approvedQuoteCart} from '../../src/utils/approvedQuoteCart';
import {shippingUuid} from './shippingCatalog';

type Method='online'|'credit'|'check';
type Source='verified_gateway'|'verified_credit'|'verified_check';
export type VerifiedCheckoutEvidence={checkoutId:string;method:Method;source:Source;reference:string;amount:number;currency:'IRR'|'TOMAN';verifiedAt:string};
const invalid=(message:string,status=409)=>Object.assign(new Error(message),{status});
const sources:Record<Method,Source>={online:'verified_gateway',credit:'verified_credit',check:'verified_check'};

/** Trusted server adapters only. This shape alone is NOT proof of payment.
 * Never call this function with a request body, staff checkbox, or browser callback.
 * A provider adapter must independently verify a gateway settlement or the actual
 * credit/check authorization and reserve its capacity before invocation. */
export function assertVerifiedCheckoutEvidence(row:any,e:VerifiedCheckoutEvidence,now=Date.now()){
 if(!e||!shippingUuid(e.checkoutId)||e.checkoutId!==String(row.id)||!Object.hasOwn(sources,e.method)||e.method!==row.payment_method||e.source!==sources[e.method]||
 typeof e.reference!=='string'||e.reference.trim()!==e.reference||!e.reference||e.reference.length>160||
 !Number.isSafeInteger(e.amount)||e.amount<=0||e.amount!==Number(row.final_amount)||e.currency!==row.currency)throw invalid('تأیید پرداخت با درخواست مطابقت ندارد.');
 const verified=Date.parse(e.verifiedAt),created=Date.parse(String(row.created_at));
 if(!Number.isFinite(verified)||!Number.isFinite(created)||verified<created||verified>now+30000)throw invalid('زمان تأیید پرداخت معتبر نیست.');
}

/** Requires a caller-owned transaction and verified provider evidence.
 * No HTTP route or live provider adapter is installed in this stage. */
export async function promoteVerifiedQuoteCheckout(client:SqlClient,e:VerifiedCheckoutEvidence){
 if(!shippingUuid(e?.checkoutId))throw invalid('شناسه درخواست معتبر نیست.',400);
 const initial=(await client.query('SELECT inquiry_id FROM crm.quote_checkout_requests WHERE id=$1',[e.checkoutId])).rows[0];
 if(!initial)throw invalid('درخواست پیدا نشد.',404);
 // Match the checkout lock order; do not lock checkout before inquiry.
 await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['quote-checkout:'+initial.inquiry_id]);
 const row=(await client.query('SELECT * FROM crm.quote_checkout_requests WHERE id=$1 FOR UPDATE',[e.checkoutId])).rows[0];
 if(!row)throw invalid('درخواست پیدا نشد.',404);
 assertVerifiedCheckoutEvidence(row,e);
 const old=(await client.query('SELECT * FROM crm.quote_checkout_settlements WHERE checkout_id=$1',[e.checkoutId])).rows[0];
 if(old){
  if(old.source!==e.source||old.reference!==e.reference||Number(old.amount)!==e.amount||old.currency!==e.currency||old.method!==e.method)throw invalid('درخواست قبلاً با تأیید دیگری تبدیل شده است.');
  if(!(await client.query('SELECT id FROM public.orders WHERE id=$1 AND user_id=$2',[old.order_id,row.auth_user_id])).rowCount)throw invalid('سفارش ثبت‌شده نیازمند بررسی است.');
  return {orderId:String(old.order_id),duplicate:true};
 }
 const quoteRow=(await client.query('SELECT status,raw_payload FROM public.price_inquiries WHERE id::text=$1 FOR UPDATE',[row.inquiry_id])).rows[0];
 const q=quoteRow?.raw_payload;
 const verified=approvedQuoteCart({...q,status:quoteRow?.status},row.customer_id,Date.parse(e.verifiedAt));
 if(!verified||quoteRow.status!=='approved'||Number(q.revision)!==row.quote_revision||verified.document.id!==row.document_id||
 verified.document.currency!==row.currency||verified.document.totalAmount!==Number(row.document_total)||verified.document.subtotal!==Number(row.subtotal)||verified.document.taxAmount!==Number(row.tax_amount)||
 !verified.policy.methods.includes(e.method)||(e.method==='credit'&&verified.policy.creditDays!==row.payment_term_days)||(e.method==='check'&&verified.policy.checkDays!==row.payment_term_days))throw invalid('نسخه سند یا شرایط پرداخت تغییر کرده است؛ نیازمند تطبیق مالی.');
 const owner=(await client.query("SELECT full_name,company_name,phone FROM public.user_profiles WHERE id=$1 AND status='active'",[row.auth_user_id])).rows[0];
 if(!owner)throw invalid('حساب فعال نیست.');
 const lines=(await client.query('SELECT * FROM crm.quote_checkout_lines WHERE checkout_id=$1 ORDER BY position',[e.checkoutId])).rows;
 if(lines.length!==verified.document.lines.length||lines.some((l,i)=>{const d=verified.document.lines[i];return l.sku!==d.sku||l.title!==d.title||l.unit!==(d.unit||'عدد')||Number(l.quantity)!==d.quantity||Number(l.unit_price)!==d.unitPrice||Number(l.line_total)!==d.totalAmount||Number(l.quantity)>2147483647;}))throw invalid('اقلام درخواست با سند رسمی مطابقت ندارد.');
 const currency=row.currency==='IRR'?'IRR':'IRT';
 // Store exact source amounts in SQL. Existing site order DTO uses toman for presentation.
 const toToman=(v:number)=>currency==='IRR'?v/10:v;
 const items=lines.map(l=>({productCode:l.sku,productName:l.title,unit:l.unit,quantity:Number(l.quantity),unitPrice:toToman(Number(l.unit_price)),totalPrice:toToman(Number(l.line_total)),priceLayerUsed:'crm_quote',quoteId:row.inquiry_id}));
 const id=crypto.randomUUID(),orderNumber='SP-'+id.toUpperCase();
 const attemptId=e.method==='online'?crypto.randomUUID():null;
 const metadata={orderNumber,customerId:row.customer_id,quoteId:row.inquiry_id,quoteNumber:row.document_number,quoteCheckoutId:e.checkoutId,sourceDocumentId:row.document_id,sourceCurrency:row.currency,sourceTotal:row.document_total,sourceFinalAmount:row.final_amount,paymentAttemptId:attemptId,paymentVerifiedAt:e.verifiedAt,paymentAuthorizationSource:e.source,paymentAuthorizationReference:e.reference,paymentTermDays:row.payment_term_days,creditDecision:e.method==='credit'?'approved':undefined,checkDecision:e.method==='check'?'approved':undefined,shippingMethod:row.carrier_name+' / '+row.service_name,shippingFeeMode:row.shipping_mode,shippingServiceId:row.shipping_service_id,recipientName:row.recipient_name,recipientPhone:row.recipient_phone,stockReservation:'manual_confirmation_required',invoiceWorkflow:'awaiting_sepidar_invoice',timeline:[{status:'processing',label:'در انتظار ثبت فاکتور حسابداری',description:'تعیین تکلیف پرداخت انجام شد؛ کالا هنوز ارسال نشده است.',completed:false,current:true}]};
 await client.query(`INSERT INTO public.orders(id,user_id,customer_name,company,phone,total_amount,discount_amount,tax_amount,final_amount,shipping_amount,currency,payment_method,payment_status,status,shipping_address,items_json,metadata)
 VALUES($1,$2,$3,$4,$5,$6,0,$7,$8,$9,$10,$11,'pending_review','confirmed',$12,$13::jsonb,$14::jsonb)`,[id,row.auth_user_id,owner.full_name,owner.company_name,owner.phone||'',row.subtotal,row.tax_amount,row.final_amount,row.shipping_amount,currency,e.method,row.shipping_address,JSON.stringify(items),JSON.stringify(metadata)]);
 for(const l of lines)await client.query('INSERT INTO public.order_items(order_id,product_code,product_name,quantity,unit_price,total_price) VALUES($1,$2,$3,$4,$5,$6)',[id,l.sku,l.title,l.quantity,l.unit_price,l.line_total]);
 if(attemptId){
  await client.query("INSERT INTO public.payment_attempts(id,user_id,order_id,provider,amount,currency,request_key) VALUES($1,$2,$3,'verified_quote_gateway',$4,$5,$6)",[attemptId,row.auth_user_id,id,row.final_amount,currency,crypto.randomUUID()]);
  await client.query('select app_private.record_verified_payment($1,$2,$3,$4,$5::jsonb)',[attemptId,e.reference,e.amount,currency,JSON.stringify({source:e.source,verifiedAt:e.verifiedAt,checkoutId:e.checkoutId})]);
 }
 // Credit and check approval are authorizations, not paid cash; no accounting ledger writes here.
 await client.query('INSERT INTO crm.quote_checkout_settlements(checkout_id,order_id,method,source,reference,verified_at,amount,currency) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[e.checkoutId,id,e.method,e.source,e.reference,e.verifiedAt,e.amount,e.currency]);
 const patch={status:'converted_to_order',convertedOrderId:id,convertedAt:new Date().toISOString(),revision:row.quote_revision+1};
 await client.query("UPDATE public.price_inquiries SET status='converted_to_order',raw_payload=raw_payload || $2::jsonb,updated_at=now() WHERE id::text=$1",[row.inquiry_id,JSON.stringify(patch)]);
 await client.query("INSERT INTO public.order_status_events(order_id,to_status,note) VALUES($1,'confirmed','Verified quote checkout; awaiting accounting invoice')",[id]);
 await client.query("INSERT INTO app_private.document_versions(namespace,scope_id,version,value_kind) VALUES('atlas_admin_orders_v1','global',1,'array') ON CONFLICT(namespace,scope_id) DO UPDATE SET version=document_versions.version+1,updated_at=now()");
 await client.query("UPDATE app_private.document_versions SET version=version+1,updated_at=now() WHERE namespace='atlas_admin_inquiries_v1' AND scope_id='global'");
 await client.query('UPDATE app_private.portal_version SET revision=revision+1 WHERE singleton=true');
 return {orderId:id,duplicate:false};
}
