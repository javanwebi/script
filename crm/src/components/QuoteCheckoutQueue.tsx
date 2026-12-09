import {useEffect,useState} from 'react';
type Row={id:string;inquiryId:string;documentNumber:string;recipientName:string;recipientPhone:string;shippingAddress:string;currency:'IRR'|'TOMAN';documentTotal:string;shippingAmount:string;finalAmount:string;carrierName:string;serviceName:string;shippingMode:string;paymentMethod:string;paymentTermDays:number|null;paymentStatus:string;createdAt:string;lineCount:number};
const labels:Record<string,string>={awaiting_gateway:'در انتظار اتصال درگاه',awaiting_credit_review:'در انتظار بررسی اعتبار',awaiting_check_review:'در انتظار بررسی چک'};
const methods:Record<string,string>={online:'نقدی آنلاین',credit:'اعتباری',check:'چکی'};
export default function QuoteCheckoutQueue(){
 const [rows,setRows]=useState<Row[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[version,setVersion]=useState(0);
 useEffect(()=>{const abort=new AbortController();setLoading(true);setError('');setRows([]);
 fetch('/api/crm/quote-checkouts',{credentials:'same-origin',cache:'no-store',signal:abort.signal})
 .then(async r=>{const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'دریافت ناموفق');return d.data as Row[];})
 .then(d=>{if(!abort.signal.aborted)setRows(d);}).catch(e=>{if(!abort.signal.aborted)setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
 return()=>abort.abort();},[version]);
 return <section dir="rtl" className="bg-white border rounded-xl p-4 space-y-3">
 <header className="flex items-center justify-between gap-2"><div><h2 className="font-bold text-sm">درخواست‌های پرداخت پیش‌فاکتور سایت</h2><p className="text-xs text-slate-500">این درخواست‌ها هنوز پرداخت تأییدشده یا سفارش قطعی نیستند.</p></div><button type="button" className="underline text-xs" onClick={()=>setVersion(n=>n+1)}>به‌روزرسانی</button></header>
 {loading?<p className="text-xs">در حال دریافت…</p>:error?<p role="alert" className="text-xs text-red-700">{error}</p>:rows.length===0?<p className="text-xs text-slate-500">درخواستی ثبت نشده است.</p>:<div className="space-y-2">{rows.map(r=><details key={r.id} className="border rounded-lg p-3 text-xs"><summary className="cursor-pointer font-bold">{r.recipientName} · پیش‌فاکتور {r.documentNumber} · {labels[r.paymentStatus]||r.paymentStatus}</summary><div className="grid gap-2 sm:grid-cols-2 mt-3"><span>شناسه درخواست: {r.inquiryId}</span><span>تعداد ردیف: {r.lineCount}</span><span>روش پرداخت: {methods[r.paymentMethod]} {r.paymentTermDays?('('+r.paymentTermDays+' روز)'):''}</span><span>حمل: {r.carrierName} / {r.serviceName}</span><span>مبلغ سند: {Number(r.documentTotal).toLocaleString('fa-IR')} {r.currency==='IRR'?'ریال':'تومان'}</span><span>هزینه حمل: {r.shippingMode==='collect'?'پس‌کرایه':Number(r.shippingAmount).toLocaleString('fa-IR')+' '+(r.currency==='IRR'?'ریال':'تومان')}</span><b>مبلغ درخواستی: {Number(r.finalAmount).toLocaleString('fa-IR')} {r.currency==='IRR'?'ریال':'تومان'}</b><span>تاریخ: {new Date(r.createdAt).toLocaleString('fa-IR')}</span><span>{r.recipientPhone}</span><span>{r.shippingAddress}</span></div></details>)}</div>}
 </section>;
}
