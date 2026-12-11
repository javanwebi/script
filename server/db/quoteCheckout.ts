import crypto from 'node:crypto';
import type {Request,Response} from 'express';
import {database,databaseEnabled,adoptedSchema,transaction,type SqlClient} from './connection';
import {getPortalIdentity} from '../../api/portal';
import {approvedQuoteCart} from '../../src/utils/approvedQuoteCart';
import {shippingUuid} from './shippingCatalog';
const invalid=(message:string,status=400)=>Object.assign(new Error(message),{status});
type Input={inquiryId:string;quoteRevision:number;addressId:string;serviceId:string;shippingRevision:number;carrierRevision:number;paymentMethod:'online'|'credit'|'check'};
export function parseQuoteCheckoutInput(v:unknown):Input|null{
 if(!v||typeof v!=='object'||Array.isArray(v))return null;
 const x=v as Record<string,unknown>;
 if(Object.keys(x).some(k=>!['inquiryId','quoteRevision','addressId','serviceId','shippingRevision','carrierRevision','paymentMethod'].includes(k)))return null;
 const revision=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0&&n<=2147483647;
 if(typeof x.inquiryId!=='string'||!x.inquiryId.trim()||x.inquiryId.length>120||typeof x.addressId!=='string'||!x.addressId.trim()||x.addressId.length>120||!shippingUuid(x.serviceId)||!revision(x.quoteRevision)||!revision(x.shippingRevision)||!revision(x.carrierRevision)||(typeof x.paymentMethod!=='string'||!['online','credit','check'].includes(x.paymentMethod)))return null;
 return x as Input;
}
export function checkoutAmounts(documentTotal:number,currency:'IRR'|'TOMAN',feeToman:number,feeMode:'fixed'|'collect'){
 if(!Number.isSafeInteger(documentTotal)||documentTotal<0||!Number.isSafeInteger(feeToman)||feeToman<0||feeToman>1000000000||!['IRR','TOMAN'].includes(currency)||!['fixed','collect'].includes(feeMode)||(feeMode==='collect'&&feeToman!==0))throw invalid('مبلغ سند یا تعرفه معتبر نیست.',409);
 const shipping=feeToman*(currency==='IRR'?10:1),total=documentTotal+shipping;
 if(!Number.isSafeInteger(total)||total<=0)throw invalid('مبلغ نهایی معتبر نیست.',409);
 return {shipping,total};
}
const fields='id,inquiry_id AS "inquiryId",document_number AS "documentNumber",currency,document_total::text AS "documentTotal",shipping_amount::text AS "shippingAmount",final_amount::text AS "finalAmount",carrier_name AS "carrierName",service_name AS "serviceName",shipping_mode AS "shippingMode",payment_method AS "paymentMethod",payment_term_days AS "paymentTermDays",payment_status AS "paymentStatus",created_at AS "createdAt"';
export async function createQuoteCheckout(client:SqlClient,user:{id:string;authUserId?:string},input:Input){
 if(!shippingUuid(user.authUserId))throw invalid('حساب کاربری معتبر نیست.',403);
 const authId=user.authUserId;
 await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['quote-checkout:'+input.inquiryId]);
 const active=(await client.query("SELECT id FROM public.user_profiles WHERE id=$1 AND status='active'",[authId])).rows[0];
 if(!active)throw invalid('حساب فعال نیست.',403);
 const q=(await client.query('SELECT status,raw_payload FROM public.price_inquiries WHERE id::text=$1 FOR UPDATE',[input.inquiryId])).rows[0];
 if(!q||String(q.raw_payload?.customerId||'')!==String(user.id))throw invalid('پیش‌فاکتور پیدا نشد.',404);
 const existing=(await client.query('SELECT '+fields+',customer_id,quote_revision,shipping_service_id,shipping_revision,carrier_revision FROM crm.quote_checkout_requests WHERE inquiry_id=$1 AND auth_user_id=$2',[input.inquiryId,authId])).rows[0];
 // One pending checkout per accepted quote. Retry returns the stored snapshot, never mutates it.
 if(existing){
  if(existing.customer_id!==user.id)throw invalid('مالک درخواست معتبر نیست.',403);
  const {customer_id,quote_revision,shipping_service_id,shipping_revision,carrier_revision,...checkout}=existing;
  if(quote_revision!==input.quoteRevision||shipping_service_id!==input.serviceId||shipping_revision!==input.shippingRevision||carrier_revision!==input.carrierRevision||checkout.paymentMethod!==input.paymentMethod)throw invalid('برای این پیش‌فاکتور قبلاً درخواست پرداخت ثبت شده است؛ تغییر شرایط نیازمند بررسی حسابداری است.',409);
  return {checkout,duplicate:true};
 }
 const quote=q.raw_payload;
 const verified=approvedQuoteCart({...quote,status:q.status},user.id);
 if(!verified||q.status!=='approved'||Number(quote.revision)!==input.quoteRevision)throw invalid('نسخه یا اعتبار پیش‌فاکتور تغییر کرده است.',409);
 if(!verified.policy.methods.includes(input.paymentMethod))throw invalid('این روش پرداخت برای پیش‌فاکتور مجاز نیست.',403);
 const address=(await client.query('SELECT id,province,city,full_address,recipient_name,recipient_phone FROM public.user_addresses WHERE user_id=$1 AND (legacy_id=$2 OR id::text=$2) AND active',[authId,input.addressId])).rows;
 if(address.length!==1)throw invalid('نشانی معتبر و متعلق به حساب انتخاب کنید.');
 const a=address[0];
 const service=(await client.query(`SELECT s.id,s.name,s.fee_mode,s.fee_toman::int,s.revision,c.name AS carrier_name,c.revision AS carrier_revision
 FROM crm.shipping_services s JOIN crm.shipping_carriers c ON c.id=s.carrier_id WHERE s.id=$1 AND s.active AND c.active FOR SHARE OF s,c`,[input.serviceId])).rows[0];
 if(!service||service.revision!==input.shippingRevision||service.carrier_revision!==input.carrierRevision)throw invalid('تعرفه حمل تغییر کرده است؛ روش ارسال را دوباره انتخاب کنید.',409);
 const d=verified.document,amount=checkoutAmounts(d.totalAmount,d.currency,service.fee_toman,service.fee_mode);
 const term=input.paymentMethod==='credit'?verified.policy.creditDays:input.paymentMethod==='check'?verified.policy.checkDays:null;
 const status=input.paymentMethod==='online'?'awaiting_gateway':input.paymentMethod==='credit'?'awaiting_credit_review':'awaiting_check_review';
 const id=crypto.randomUUID();
 const saved=(await client.query(`INSERT INTO crm.quote_checkout_requests(id,inquiry_id,quote_revision,customer_id,auth_user_id,document_id,document_number,currency,subtotal,tax_amount,document_total,shipping_service_id,shipping_revision,carrier_revision,carrier_name,service_name,shipping_mode,shipping_amount,final_amount,payment_method,payment_term_days,payment_status,address_id,shipping_address,recipient_name,recipient_phone)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26) RETURNING `+fields,
 [id,input.inquiryId,input.quoteRevision,user.id,authId,d.id,d.number,d.currency,d.subtotal,d.taxAmount,d.totalAmount,service.id,service.revision,service.carrier_revision,service.carrier_name,service.name,service.fee_mode,amount.shipping,amount.total,input.paymentMethod,term,status,a.id,[a.province,a.city,a.full_address].filter(Boolean).join('، '),a.recipient_name||'',a.recipient_phone||''])).rows[0];
 for(const [i,l] of d.lines.entries())await client.query('INSERT INTO crm.quote_checkout_lines(checkout_id,position,sku,title,unit,quantity,unit_price,line_total) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,i,l.sku,l.title,l.unit||'عدد',l.quantity,l.unitPrice,l.totalAmount]);
 return {checkout:saved,duplicate:false};
}
export async function quoteCheckoutApi(req:Request,res:Response){
 res.setHeader('Cache-Control','private, no-store');
 try{
  if(!databaseEnabled()||!adoptedSchema())throw invalid('زیرساخت ثبت درخواست پرداخت فعال نیست.',503);
  const identity=await getPortalIdentity(req);
  const user=identity.user;
  if(!user||identity.staff||typeof user.id!=='string'||!user.id.trim()||typeof user.authUserId!=='string'||!user.authUserId.trim())throw invalid('ابتدا وارد حساب مشتری شوید.',401);
  if(user.mustChangePassword===true)throw invalid('ابتدا رمز اولیه خود را تغییر دهید.',403);
  if(req.method==='GET'){
   const rows=(await database().query('SELECT '+fields+' FROM crm.quote_checkout_requests WHERE auth_user_id=$1 AND customer_id=$2 ORDER BY created_at DESC LIMIT 100',[user.authUserId,user.id])).rows;
   return res.json({success:true,checkouts:rows});
  }
  const origin=req.get('origin');
  if(!origin||new URL(origin).host!==req.get('host'))throw invalid('مبدأ درخواست معتبر نیست.',403);
  const input=parseQuoteCheckoutInput(req.body);
  if(!input)throw invalid('اطلاعات درخواست پرداخت معتبر نیست.');
  const checkoutUser={id:user.id,authUserId:user.authUserId};
  const result=await transaction(client=>createQuoteCheckout(client,checkoutUser,input));
  return res.status(result.duplicate?200:201).json({success:true,...result});
 }catch(e){const error=e as Error&{status?:number};return res.status(error.status||503).json({success:false,message:error.status?error.message:'ثبت یا دریافت درخواست پرداخت انجام نشد.'});}
}
