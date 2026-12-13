import { useEffect,useRef,useState,type FormEvent } from 'react';
const path='/api/crm/sepidar/resource-preview';
const labels={products:'کالاها',prices:'قیمت‌ها',warehouses:'انبارها',stock:'موجودی',proformas:'پیش‌فاکتورها',invoices:'فاکتورهای نهایی'};
type Kind=keyof typeof labels;
type Data={total:number;sample:Record<string,string|number|boolean|null>[];truncated:boolean};
const fields:Record<string,string>={itemId:'شناسهٔ کالا',code:'کد',title:'نام',unitId:'شناسهٔ واحد',active:'فعال',
 warehouseId:'شناسهٔ انبار',tracingId:'ردیابی',quantity:'موجودی',priceId:'شناسهٔ قیمت',saleTypeId:'نوع فروش',customerGroupId:'گروه مشتری',
 fee:'فی سپیدار',documentId:'شناسهٔ سند',number:'شمارهٔ سند',date:'تاریخ',customerId:'شناسهٔ مشتری',currencyId:'شناسهٔ ارز',amount:'مبلغ سند',netAmount:'مبلغ خالص'};
export function SepidarResourcesPreviewPanel({kinds}:{kinds:readonly Kind[]}) {
 const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[resource,setResource]=useState(kinds[0]),[error,setError]=useState(''),[data,setData]=useState<Data|null>(null);
 const token=useRef<HTMLInputElement>(null);
 useEffect(()=>{
   const abort=new AbortController();
   fetch(path,{credentials:'same-origin',cache:'no-store',signal:abort.signal})
   .then(async r=>{if(r.ok && /json/i.test(r.headers.get('content-type')||''))setEnabled((await r.json()).enabled===true);}).catch(()=>{});
   return ()=>abort.abort();
 },[]);
 async function submit(event:FormEvent<HTMLFormElement>) {
   event.preventDefault();if(busy)return;
   const loginToken=token.current?.value;if(token.current)token.current.value='';
   setBusy(true);setError('');setData(null);
   try {
     const r=await fetch(path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({resource,loginToken})});
     const result=await r.json();
     if(!r.ok||!result.ok){setError(r.status===413?'پاسخ سپیدار از حد امن پیش‌نمایش بیشتر بود.':'سپیدار پاسخ معتبر نداد. تنظیمات، توکن یا مجوز خواندن را بررسی کنید.');return;}
     setData(result.data);
   }catch{setError('ارتباط با CRM برقرار نشد.');}finally{setBusy(false);}
 }
 if(!enabled)return null;
 return <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-3" dir="rtl">
   <h3 className="font-bold">خواندن نمونه از سپیدار: {kinds.map(k=>labels[k]).join('، ')}</h3>
   <p>نمونه فقط نمایش داده می‌شود. هیچ داده‌ای در سپیدار یا CRM تغییر نمی‌کند.</p>
   <form onSubmit={submit} autoComplete="off" className="flex flex-wrap gap-2 items-end">
     {kinds.length>1&&<label>بخش<select value={resource} disabled={busy} onChange={event=>{setResource(event.target.value as Kind);setData(null);setError('');}} className="block rounded border p-2">{kinds.map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label>}
     <label>Login Token<input ref={token} type="password" dir="ltr" maxLength={4096} required className="block rounded border p-2" /></label>
     <button type="submit" className="rounded bg-teal-700 p-2 text-white" disabled={busy||!resource}>{busy?'در حال خواندن…':'خواندن نمونه'}</button>
   </form>
   {error&&<p role="status">{error}</p>}
   {data&&<div className="space-y-2">
     <p role="status">تعداد دریافتی: {data.total}؛ نمایش: {data.sample.length}</p>
     {data.sample.length>0&&<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{Object.keys(data.sample[0]).map(k=><th key={k} className="p-2 text-right">{fields[k]||k}</th>)}</tr></thead>
     <tbody>{data.sample.map((row,i)=><tr key={i} className="border-t">{Object.keys(data.sample[0]).map(k=><td key={k} className="p-2">{row[k]===null?'—':typeof row[k]==='boolean'?(row[k]?'بله':'خیر'):row[k]}</td>)}</tr>)}</tbody></table></div>}
     {resource==='invoices'&&<p>روش پرداخت و تسویه در این پاسخ تأیید نشده است.</p>}
   </div>}
 </section>;
}
