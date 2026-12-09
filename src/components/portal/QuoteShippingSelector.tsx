import {useEffect,useState} from 'react';
type ShippingService={id:string;carrierName:string;name:string;description:string;feeMode:'fixed'|'collect';feeToman:number;revision:number;carrierRevision:number};
export function QuoteShippingSelector({quoteTotal,currency}:{quoteTotal:number;currency:'IRR'|'TOMAN'}){
 const [services,setServices]=useState<ShippingService[]>([]),[selected,setSelected]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const [generation,setGeneration]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setError('');setServices([]);setSelected('');
  fetch('/api/shipping-catalog',{credentials:'same-origin',cache:'no-store',signal:controller.signal})
   .then(async r=>{const d=await r.json();if(!r.ok||!d.success||!Array.isArray(d.services))throw Error('تعرفه‌های ارسال از CRM در دسترس نیستند.');return d.services as ShippingService[];})
   .then(rows=>{if(!controller.signal.aborted)setServices(rows);})
   .catch(e=>{if(!controller.signal.aborted)setError(e.message||'دریافت روش ارسال ناموفق بود.');})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[generation]);
 const service=services.find(s=>s.id===selected);
 const shipping=service?service.feeToman*(currency==='IRR'?10:1):null;
 const total=shipping===null?null:quoteTotal+shipping;
 const money=(v:number)=>v.toLocaleString('fa-IR')+' '+(currency==='IRR'?'ریال':'تومان');
 return <section className="space-y-2 border-t pt-3">
 <div className="flex items-center justify-between"><h3 className="font-bold text-sm">روش ارسال</h3><button type="button" className="text-xs underline" onClick={()=>setGeneration(n=>n+1)}>دریافت مجدد تعرفه‌ها</button></div>
 {loading?<p className="text-xs text-slate-500">دریافت خدمات فعال از CRM…</p>:error?<p role="alert" className="text-xs text-red-700">{error}</p>:services.length===0?<p className="text-xs text-amber-800">هنوز روش ارسال فعالی در CRM تعریف نشده است.</p>:<div className="space-y-2">{services.map(s=><label key={s.id} className="flex items-center gap-2 rounded-lg border p-3 text-xs"><input type="radio" name="quote-shipping-service" value={s.id} checked={selected===s.id} onChange={()=>setSelected(s.id)}/><span className="flex-1"><strong>{s.carrierName} — {s.name}</strong>{s.description&&<span className="block text-slate-500">{s.description}</span>}</span><b>{s.feeMode==='collect'?'پس‌کرایه':money(s.feeToman*(currency==='IRR'?10:1))}</b></label>)}</div>}
 {service&&total!==null&&Number.isSafeInteger(total)&&<div className="bg-slate-50 rounded-lg p-3 text-xs space-y-1"><p>هزینه ارسال قابل پرداخت به سایت: {money(shipping!)}</p><p className="font-bold">مبلغ برآوردی سفارش با ارسال: {money(total)}</p>{service.feeMode==='collect'&&<p>هزینه باربری جداگانه هنگام تحویل پرداخت می‌شود.</p>}<p className="text-slate-500">انتخاب و مبلغ نهایی در زمان ثبت سفارش مجدداً توسط سرور اعتبارسنجی می‌شود؛ فعلاً این انتخاب صرفاً برآورد است.</p></div>}
 </section>;
}
