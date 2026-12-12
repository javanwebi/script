import {useEffect,useState} from 'react';
type Row={id:string;orderNumber:string;status:'confirmed'|'packing'|'shipped'|'delivered';carrierName:string;serviceName:string;recipientName:string;recipientPhone:string;shippingAddress:string;trackingCode:string|null;invoiceWorkflow:string|null;invoiceId:string|null};
const labels={confirmed:'در انتظار آماده‌سازی',packing:'در حال بسته‌بندی',shipped:'ارسال شده',delivered:'تحویل شده'};
export default function QuoteFulfillmentView(){
 const [rows,setRows]=useState<Row[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(''),[version,setVersion]=useState(0),[tracking,setTracking]=useState<Record<string,string>>({});
 useEffect(()=>{const abort=new AbortController();setLoading(true);setError('');fetch('/api/crm/quote-fulfillment',{credentials:'same-origin',cache:'no-store',signal:abort.signal}).then(async r=>{const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'دریافت ناموفق');return d.data as Row[];}).then(d=>{if(!abort.signal.aborted)setRows(d);}).catch(e=>{if(!abort.signal.aborted)setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});return()=>abort.abort();},[version]);
 async function advance(r:Row,stage:'preparing'|'shipped'|'delivered'){
  if(busy)return;setBusy(r.id);setError('');
  try{const response=await fetch('/api/crm/quote-fulfillment/'+encodeURIComponent(r.id),{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({stage,expectedStage:r.status,...(stage==='shipped'?{trackingCode:tracking[r.id]||''}:{})})});const d=await response.json();if(!response.ok||!d.ok)throw Error(d.error||'ثبت ناموفق');setVersion(n=>n+1);}catch(e){setError((e as Error).message);}finally{setBusy('');}
 }
 return <section dir="rtl" className="rounded-xl border bg-white p-4 space-y-3">
 <header className="flex items-center justify-between"><div><h2 className="font-bold text-sm">مرسوله سفارش‌های سایت</h2><p className="text-xs text-slate-500">ارسال کامل سفارش، پس از تطبیق فاکتور رسمی سپیدار.</p></div><button type="button" className="underline text-xs" onClick={()=>setVersion(n=>n+1)}>به‌روزرسانی</button></header>
 {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
 {loading?<p className="text-xs">در حال دریافت…</p>:rows.length===0?<p className="text-xs text-slate-500">سفارش آماده ارسال وجود ندارد.</p>:rows.map(r=><details key={r.id} className="border rounded-lg p-3 text-xs space-y-2"><summary className="cursor-pointer font-bold">{r.orderNumber||r.id} — {r.recipientName} — {labels[r.status]}</summary><div className="grid gap-2 sm:grid-cols-2"><span>حمل: {r.carrierName} / {r.serviceName}</span><span>{r.recipientPhone}</span><span>{r.shippingAddress}</span><span>فاکتور: {r.invoiceWorkflow==='sepidar_invoice_verified'&&r.invoiceId?'تطبیق‌شده':'در انتظار تطبیق'}</span>{r.trackingCode&&<span>کد رهگیری: {r.trackingCode}</span>}</div>
 {r.status==='confirmed'&&<button disabled={!!busy} type="button" onClick={()=>void advance(r,'preparing')} className="bg-teal-700 text-white rounded-lg px-3 py-2">شروع آماده‌سازی</button>}
 {r.status==='packing'&&<div className="space-y-2"><label className="block">شماره بارنامه / کد رهگیری<input className="border rounded-lg p-2 block w-full" maxLength={120} value={tracking[r.id]||''} onChange={e=>setTracking({...tracking,[r.id]:e.target.value})}/></label><button disabled={!!busy||!tracking[r.id]?.trim()||r.invoiceWorkflow!=='sepidar_invoice_verified'||!r.invoiceId} type="button" onClick={()=>void advance(r,'shipped')} className="bg-teal-700 text-white rounded-lg px-3 py-2 disabled:opacity-40">ثبت ارسال</button></div>}
 {r.status==='shipped'&&<button disabled={!!busy} type="button" onClick={()=>void advance(r,'delivered')} className="bg-teal-700 text-white rounded-lg px-3 py-2">ثبت تحویل به مشتری</button>}
 </details>)}
 </section>;
}
