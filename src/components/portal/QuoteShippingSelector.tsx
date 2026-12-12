import {useEffect,useState,useRef} from 'react';
import {useAuth} from '../../context/AuthContext';
import type {QuotePaymentPolicy,QuotePaymentMethod} from '../../../crm/server/quotePaymentPolicy';
type ShippingService={id:string;carrierName:string;name:string;description:string;feeMode:'fixed'|'collect';feeToman:number;revision:number;carrierRevision:number};
type SavedCheckout={id:string;inquiryId:string;documentNumber:string;finalAmount:string;currency:'IRR'|'TOMAN';paymentStatus:string;paymentMethod:string;carrierName:string;serviceName:string};
export function QuoteShippingSelector({quoteTotal,currency,inquiryId,quoteRevision,policy}:{quoteTotal:number;currency:'IRR'|'TOMAN';inquiryId:string;quoteRevision:number;policy:QuotePaymentPolicy}){
 const {getUserAddresses,currentUser}=useAuth();
 const addresses=getUserAddresses();
 const [addressId,setAddressId]=useState(''),[paymentMethod,setPaymentMethod]=useState<QuotePaymentMethod>('online');
 const [saved,setSaved]=useState<SavedCheckout|null>(null),[submitting,setSubmitting]=useState(false),[requestError,setRequestError]=useState(''),[checking,setChecking]=useState(true);
 const submitLock=useRef(false);
 useEffect(()=>{const abort=new AbortController();setChecking(true);setSaved(null);setRequestError('');fetch('/api/quote-checkouts',{credentials:'same-origin',cache:'no-store',signal:abort.signal}).then(async r=>{const d=await r.json();if(!r.ok||!d.success||!Array.isArray(d.checkouts))throw Error('وضعیت درخواست پرداخت قابل دریافت نیست.');return d.checkouts.find((x:SavedCheckout)=>x.inquiryId===inquiryId)||null;}).then(d=>{if(!abort.signal.aborted)setSaved(d);}).catch(e=>{if(!abort.signal.aborted)setRequestError(e.message);}).finally(()=>{if(!abort.signal.aborted)setChecking(false);});return()=>abort.abort();},[inquiryId,currentUser?.id]);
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
 const address=addresses.find(a=>a.id===addressId);
 const submit=async()=>{if(submitLock.current||!service||!address||!policy.methods.includes(paymentMethod)||!Number.isSafeInteger(quoteRevision)||quoteRevision<1)return;submitLock.current=true;setSubmitting(true);setRequestError('');try{const r=await fetch('/api/quote-checkouts',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({inquiryId,quoteRevision,addressId:address.id,serviceId:service.id,shippingRevision:service.revision,carrierRevision:service.carrierRevision,paymentMethod})});const d=await r.json();if(!r.ok||!d.success||!d.checkout)throw Error(d.message||'ثبت درخواست انجام نشد.');setSaved(d.checkout);}catch(e){setRequestError((e as Error).message);}finally{submitLock.current=false;setSubmitting(false);}};
 const statusLabels:Record<string,string>={awaiting_gateway:'در انتظار اتصال درگاه پرداخت',awaiting_credit_review:'در انتظار بررسی اعتبار توسط حسابداری',awaiting_check_review:'در انتظار بررسی چک توسط حسابداری'};
 if(saved)return <div role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm space-y-2"><strong>درخواست پرداخت ثبت شد</strong><p>شناسه پیگیری: {saved.id}</p><p>{statusLabels[saved.paymentStatus]||'در انتظار بررسی'}</p><p>حمل: {saved.carrierName} / {saved.serviceName}</p><p>مبلغ ثبت‌شده: {Number(saved.finalAmount).toLocaleString('fa-IR')} {saved.currency==='IRR'?'ریال':'تومان'}</p><p className="text-xs">هنوز مبلغی پرداخت یا سفارش قطعی ثبت نشده است.</p></div>;
 return <section className="space-y-2 border-t pt-3">
 <div className="flex items-center justify-between"><h3 className="font-bold text-sm">روش ارسال</h3><button type="button" className="text-xs underline" onClick={()=>setGeneration(n=>n+1)}>دریافت مجدد تعرفه‌ها</button></div>
 {loading?<p className="text-xs text-slate-500">دریافت خدمات فعال از CRM…</p>:error?<p role="alert" className="text-xs text-red-700">{error}</p>:services.length===0?<p className="text-xs text-amber-800">هنوز روش ارسال فعالی در CRM تعریف نشده است.</p>:<div className="space-y-2">{services.map(s=><label key={s.id} className="flex items-center gap-2 rounded-lg border p-3 text-xs"><input type="radio" name="quote-shipping-service" value={s.id} checked={selected===s.id} onChange={()=>setSelected(s.id)}/><span className="flex-1"><strong>{s.carrierName} — {s.name}</strong>{s.description&&<span className="block text-slate-500">{s.description}</span>}</span><b>{s.feeMode==='collect'?'پس‌کرایه':money(s.feeToman*(currency==='IRR'?10:1))}</b></label>)}</div>}
 {service&&total!==null&&Number.isSafeInteger(total)&&<div className="bg-slate-50 rounded-lg p-3 text-xs space-y-1"><p>هزینه ارسال قابل پرداخت به سایت: {money(shipping!)}</p><p className="font-bold">مبلغ برآوردی سفارش با ارسال: {money(total)}</p>{service.feeMode==='collect'&&<p>هزینه باربری جداگانه هنگام تحویل پرداخت می‌شود.</p>}<p className="text-slate-500">انتخاب و مبلغ نهایی در زمان ثبت سفارش مجدداً توسط سرور اعتبارسنجی می‌شود؛ فعلاً این انتخاب صرفاً برآورد است.</p></div>}
 <div className="space-y-3 border-t pt-3">
 <label className="block text-xs font-bold">نشانی تحویل<select value={addressId} onChange={e=>setAddressId(e.target.value)} className="mt-1 w-full border rounded-lg p-2 text-sm"><option value="">انتخاب نشانی</option>{addresses.map(a=><option key={a.id} value={a.id}>{a.title} — {a.city}، {a.fullAddress}</option>)}</select></label>
 {!addresses.length&&<p className="text-xs text-amber-800">ابتدا نشانی را در پنل کاربری ثبت کنید.</p>}
 <fieldset className="space-y-2"><legend className="font-bold text-sm">روش پرداخت</legend>{policy.methods.map(m=><label key={m} className="flex gap-2 items-center text-xs"><input type="radio" name="quote-payment-method" checked={paymentMethod===m} onChange={()=>setPaymentMethod(m)}/>{m==='online'?'نقدی آنلاین (فعلاً در انتظار درگاه)':m==='credit'?'اعتباری، '+policy.creditDays+' روز':'چکی، '+policy.checkDays+' روز'}</label>)}</fieldset>
 {requestError&&<p role="alert" className="text-xs text-red-700">{requestError}</p>}
 <button type="button" disabled={checking||submitting||!service||!address||total===null||!Number.isSafeInteger(total)||total<=0} onClick={()=>void submit()} className="w-full bg-[#E56B1E] text-white rounded-xl p-3 font-bold text-sm disabled:opacity-40">{checking?'بررسی درخواست قبلی…':submitting?'در حال ثبت…':'ثبت درخواست پرداخت'}</button>
 <p className="text-xs text-slate-500">ثبت درخواست به معنی پرداخت یا تأیید اعتبار نیست. حسابداری پس از بررسی، فرایند را ادامه می‌دهد.</p>
 </div>
 </section>;
}
