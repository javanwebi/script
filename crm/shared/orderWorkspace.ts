// Read model only: workflow authorization stays on the server.
export const ORDER_LABELS: Record<string,string> = {draft:'پیش‌نویس',confirmed:'تأیید مشتری',in_progress:'در حال پردازش',completed:'تکمیل‌شده',cancelled:'لغوشده',returned:'مرجوع‌شده'};
export const FIN_LABELS: Record<string,string> = {unpaid:'پرداخت‌نشده',pending_verification:'در انتظار تأیید مالی',partially_paid:'پرداخت جزئی',partial:'پرداخت جزئی',paid:'تسویه ثبت‌شده',credit_approved:'اعتبار تأییدشده'};
export const SUPPLY_LABELS: Record<string,string> = {pending_check:'در انتظار بررسی انبار',pending:'در انتظار بررسی انبار',checking:'بررسی موجودی',shortage:'کسری موجودی',procuring:'در حال تأمین',partial_ready:'بخشی رزرو شده',ready:'آماده‌سازی کامل'};
export const SHIP_LABELS: Record<string,string> = {not_shipped:'ارسال‌نشده',preparing:'آماده‌سازی مرسوله',ready_to_ship:'آماده کنترل خروج',partially_shipped:'ارسال جزئی',shipped:'ارسال‌شده',delivered:'تحویل کامل',delayed:'دارای تأخیر'};
export const displayStatus = (labels:Record<string,string>, value:unknown) => typeof value==='string' && labels[value] ? labels[value] : 'وضعیت نامشخص';
type OrderState = {status?:string;financialStatus?:string;supplyStatus?:string;shippingStatus?:string};
export function describeOrder(order:OrderState) {
 const active=['confirmed','in_progress'].includes(order.status||'');
 const financial=['paid','credit_approved'].includes(order.financialStatus||'');
 const ready=['partial_ready','ready'].includes(order.supplyStatus||'');
 if(['cancelled','returned'].includes(order.status||'')) return {owner:'خدمات پس از فروش',next:'مرور سوابق و مستندات',target:'history' as const};
 if(order.status==='completed') return {owner:'فروش',next:'بررسی سند فروش و سوابق تحویل',target:'history' as const};
 if(order.status==='draft'||!active) return {owner:'فروش',next:'بررسی وضعیت سفارش و تأیید مشتری',target:'overview' as const};
 if(!ready&&!financial) return {owner:'انبار و مالی',next:'بررسی موجودی و پیگیری تأیید مالی به‌صورت موازی',target:'supply' as const};
 if(!ready) return {owner:'انبار',next:'بررسی موجودی، رزرو و آماده‌سازی',target:'supply' as const};
 if(!financial) return {owner:'مالی',next:'بررسی پرداخت یا رزرو اعتبار؛ خروج کالا هنوز مجاز نیست',target:'payment' as const};
 if(order.shippingStatus==='delivered') return {owner:'فروش و مالی',next:'بررسی تکمیل سفارش',target:'overview' as const};
 return {owner:'انبار و ارسال',next:'بررسی اقلام، کنترل نهایی خروج و تحویل مرسوله',target:'shipment' as const};
}
type Line={id?:string;sku?:string;title?:string;quantity?:number;shippedQuantity?:number;returnedQuantity?:number;suppliedQuantity?:number};
type Related={status?:string;quantityApplied?:boolean;items?:{orderItemId?:string;sku?:string;quantity?:number}[]};
export function availableOrderLine(line:Line, shipments:Related[], returns:Related[]) {
 const reserved=shipments.filter(s=>!['cancelled','delivered'].includes(s.status||'')).flatMap(s=>s.items||[]).filter(i=>i.orderItemId ? i.orderItemId===line.id : !!line.sku&&i.sku===line.sku).reduce((sum,i)=>sum+Number(i.quantity||0),0);
 const pending=returns.filter(r=>r.quantityApplied===false&&['open','inspecting','approved'].includes(r.status||'')).flatMap(r=>r.items||[]).filter(i=>!!line.sku&&i.sku===line.sku).reduce((sum,i)=>sum+Number(i.quantity||0),0);
 return {ship:Math.max(0,Number(line.quantity||0)-Number(line.shippedQuantity||0)-reserved),return:Math.max(0,Number(line.shippedQuantity||0)-Number(line.returnedQuantity||0)-pending),supply:Math.max(0,Number(line.quantity||0)-Number(line.suppliedQuantity||0))};
}
