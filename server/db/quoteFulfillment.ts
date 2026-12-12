import crypto from 'node:crypto';
import type {SqlClient} from './connection';

type Stage='preparing'|'shipped'|'delivered';
export type FulfillmentInput={stage:Stage;expectedStage:'confirmed'|'packing'|'shipped';trackingCode?:string};
const bad=(message:string,status=409)=>Object.assign(new Error(message),{status});
export function parseFulfillmentInput(value:unknown):FulfillmentInput|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const x=value as Record<string,unknown>;
 if(Object.keys(x).some(k=>!['stage','expectedStage','trackingCode'].includes(k)))return null;
 if(x.stage==='preparing'&&x.expectedStage==='confirmed'&&x.trackingCode===undefined)return {stage:'preparing',expectedStage:'confirmed'};
 if(x.stage==='delivered'&&x.expectedStage==='shipped'&&x.trackingCode===undefined)return {stage:'delivered',expectedStage:'shipped'};
 if(x.stage==='shipped'&&x.expectedStage==='packing'&&typeof x.trackingCode==='string'&&x.trackingCode.trim().length>0&&x.trackingCode.trim().length<=120&&!/[\x00-\x1f]/.test(x.trackingCode))return {stage:'shipped',expectedStage:'packing',trackingCode:x.trackingCode.trim()};
 return null;
}
export function assertFulfillmentAllowed(order:any,settlement:any,input:FulfillmentInput){
 if(!settlement||!order||order.status!==input.expectedStage||order.metadata?.quoteCheckoutId!==String(settlement.checkout_id)||order.payment_method!==settlement.method)throw bad('وضعیت سفارش تغییر کرده یا تأیید مالی معتبر وجود ندارد.');
 if(order.payment_status==='refunded'||(settlement.method==='online'&&order.payment_status!=='paid')||
 (settlement.method==='credit'&&order.metadata?.creditDecision!=='approved')||
 (settlement.method==='check'&&order.metadata?.checkDecision!=='approved'))throw bad('تأیید پرداخت یا شرایط غیرنقدی معتبر نیست.');
 if(input.stage==='shipped'&&(order.metadata?.invoiceWorkflow!=='sepidar_invoice_verified'||!order.metadata?.sepidarInvoiceId))throw bad('ابتدا فاکتور رسمی همین سفارش باید از سپیدار دریافت و تطبیق داده شود.');
}
/** Single full-order shipment using the existing canonical website shipment table.
 * Caller owns transaction; no stock movement, accounting document or external call. */
export async function advanceQuoteFulfillment(client:SqlClient,orderId:string,input:FulfillmentInput,actor:string){
 await client.query('SELECT revision FROM app_private.portal_version WHERE singleton=true FOR UPDATE');
 const order=(await client.query('SELECT * FROM public.orders WHERE id=$1 FOR UPDATE',[orderId])).rows[0];
 if(!order)throw bad('سفارش پیدا نشد.',404);
 const settlement=(await client.query(`SELECT s.*,q.carrier_name,q.service_name,q.shipping_mode FROM crm.quote_checkout_settlements s JOIN crm.quote_checkout_requests q ON q.id=s.checkout_id WHERE s.order_id=$1`,[orderId])).rows[0];
 assertFulfillmentAllowed(order,settlement,input);
 const shipments=(await client.query('SELECT * FROM public.order_shipments WHERE order_id=$1 FOR UPDATE',[orderId])).rows;
 if(shipments.length>1)throw bad('سفارش چندمرسوله‌ای است و نیاز به بررسی جداگانه دارد.');
 const current=shipments[0];
 let shipmentId=current?.id;
 if(input.stage==='preparing'){
  if(current)throw bad('مرسوله قبلاً ثبت شده است.');
  shipmentId=crypto.randomUUID();
  await client.query("INSERT INTO public.order_shipments(id,order_id,carrier,state,payload) VALUES($1,$2,$3,'pending',$4::jsonb)",[shipmentId,orderId,settlement.carrier_name,JSON.stringify({serviceName:settlement.service_name,feeMode:settlement.shipping_mode,preparedAt:new Date().toISOString(),preparedBy:actor})]);
 }else{
  if(!current||current.state!==(input.stage==='shipped'?'pending':'shipped'))throw bad('وضعیت مرسوله معتبر نیست.');
  if(input.stage==='delivered'&&!current.tracking_code)throw bad('کد رهگیری مرسوله ثبت نشده است.');
  await client.query('UPDATE public.order_shipments SET state=$2,tracking_code=COALESCE($3,tracking_code),payload=payload || $4::jsonb WHERE id=$1',[shipmentId,input.stage,input.trackingCode||null,JSON.stringify(input.stage==='shipped'?{shippedAt:new Date().toISOString(),shippedBy:actor}:{deliveredAt:new Date().toISOString(),deliveredBy:actor})]);
 }
 const next=input.stage==='preparing'?'packing':input.stage;
 const tracking=input.trackingCode||current?.tracking_code||null;
 const timeline=[{status:input.stage==='preparing'?'processing':input.stage,label:input.stage==='preparing'?'آماده‌سازی و بسته‌بندی':input.stage==='shipped'?'ارسال شد':'تحویل شد',description:input.stage==='shipped'?'کد رهگیری: '+tracking:'وضعیت ثبت‌شده توسط واحد ارسال',completed:input.stage!=='preparing',current:true}];
 await client.query('UPDATE public.orders SET status=$2,carrier=$3,tracking_number=$4,metadata=metadata || $5::jsonb,updated_at=now() WHERE id=$1',[orderId,next,settlement.carrier_name,tracking,JSON.stringify({fulfillmentStage:input.stage,shipmentId,carrier:settlement.carrier_name,trackingCode:tracking,trackingNumber:tracking,timeline})]);
 await client.query('INSERT INTO public.order_status_events(order_id,from_status,to_status,note) VALUES($1,$2,$3,$4)',[orderId,order.status,next,'CRM logistics '+input.stage+' by '+actor]);
 await client.query("INSERT INTO app_private.document_versions(namespace,scope_id,version,value_kind) VALUES('atlas_admin_orders_v1','global',1,'array') ON CONFLICT(namespace,scope_id) DO UPDATE SET version=document_versions.version+1,updated_at=now()");
 await client.query('UPDATE app_private.portal_version SET revision=revision+1 WHERE singleton=true');
 return {orderId,shipmentId,stage:input.stage,trackingCode:tracking};
}
