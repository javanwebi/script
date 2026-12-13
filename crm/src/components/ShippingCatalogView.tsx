import {useEffect,useState} from 'react';
type Carrier={id:string;name:string;active:boolean;revision:number};
type Service={id:string;carrierId:string;name:string;description:string;feeMode:'fixed'|'collect';feeToman:number;active:boolean;revision:number};
const root='/api/crm/shipping-catalog';
async function request(path='',options?:RequestInit){
 const r=await fetch(root+path,{...options,credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'}});
 const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||'عملیات انجام نشد');return d;
}
const blank={carrierId:'',name:'',description:'',feeMode:'fixed' as 'fixed'|'collect',feeToman:0,active:false};
export default function ShippingCatalogView(){
 const [carriers,setCarriers]=useState<Carrier[]>([]),[services,setServices]=useState<Service[]>([]);
 const [carrier,setCarrier]=useState<{name:string;active:boolean;id?:string;revision?:number}>({name:'',active:false});
 const [service,setService]=useState<typeof blank & {id?:string;revision?:number}>(blank);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[loaded,setLoaded]=useState(false);
 const reload=async()=>{try{const d=await request();setCarriers(d.carriers);setServices(d.services);setLoaded(true);setError('');}catch(e){setError((e as Error).message);setLoaded(false);}};
 useEffect(()=>{void reload();},[]);
 async function save(kind:'carriers'|'services'){
  if(busy||!loaded)return;setBusy(true);setError('');
  try{
   const source=kind==='carriers'?carrier:service;
   const {id,revision,...fields}=source;
   await request('/'+kind+(id?'/'+encodeURIComponent(id):''),{method:id?'PATCH':'POST',body:JSON.stringify({...fields,...(id?{expectedRevision:revision}:{})})});
   if(kind==='carriers')setCarrier({name:'',active:false});else setService(blank);
   await reload();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const field='w-full rounded-lg border border-slate-300 p-2 text-sm';
 return <section dir="rtl" className="rounded-xl border bg-white p-4 space-y-4">
 <header className="flex items-center justify-between"><div><h2 className="font-bold">شرکت‌ها و تعرفه‌های ارسال</h2><p className="text-xs text-slate-500">سایت فقط خدمات فعال را از CRM دریافت می‌کند. تعرفه‌ها به تومان هستند.</p></div><button type="button" onClick={()=>void reload()} className="text-xs underline">به‌روزرسانی</button></header>
 {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
 {loaded&&<div className="grid gap-4 md:grid-cols-2">
 <form onSubmit={e=>{e.preventDefault();void save('carriers');}} className="border rounded-xl p-3 space-y-2">
 <h3 className="text-sm font-bold">{carrier.id?'ویرایش شرکت':'افزودن شرکت حمل'}</h3>
 <label className="block text-xs">نام شرکت<input required maxLength={120} className={field} value={carrier.name} onChange={e=>setCarrier({...carrier,name:e.target.value})}/></label>
 <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={carrier.active} onChange={e=>setCarrier({...carrier,active:e.target.checked})}/>فعال در سایت</label>
 <button disabled={busy} className="rounded-lg bg-teal-700 text-white px-3 py-2 text-xs">ذخیره شرکت</button><button type="button" onClick={()=>setCarrier({name:'',active:false})} className="mr-2 text-xs underline">جدید</button>
 <div className="divide-y">{carriers.map(c=><div key={c.id} className="flex items-center justify-between py-2 text-xs"><span>{c.name} · {c.active?'فعال':'غیرفعال'}</span><button type="button" onClick={()=>setCarrier({id:c.id,revision:c.revision,name:c.name,active:c.active})} className="underline">ویرایش</button></div>)}</div>
 </form>
 <form onSubmit={e=>{e.preventDefault();void save('services');}} className="border rounded-xl p-3 space-y-2">
 <h3 className="text-sm font-bold">{service.id?'ویرایش خدمت':'افزودن خدمت و تعرفه'}</h3>
 <label className="block text-xs">شرکت حمل<select required className={field} value={service.carrierId} onChange={e=>setService({...service,carrierId:e.target.value})}><option value="">انتخاب شرکت</option>{carriers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
 <label className="block text-xs">نام خدمت<input required maxLength={120} className={field} value={service.name} onChange={e=>setService({...service,name:e.target.value})}/></label>
 <label className="block text-xs">توضیحات<input maxLength={500} className={field} value={service.description} onChange={e=>setService({...service,description:e.target.value})}/></label>
 <label className="block text-xs">نوع تعرفه<select className={field} value={service.feeMode} onChange={e=>setService({...service,feeMode:e.target.value as 'fixed'|'collect',feeToman:0})}><option value="fixed">مبلغ ثابت</option><option value="collect">پس‌کرایه</option></select></label>
 {service.feeMode==='fixed'&&<label className="block text-xs">هزینه به تومان<input type="number" min={0} max={1000000000} step={1} required className={field} value={service.feeToman} onChange={e=>setService({...service,feeToman:Number(e.target.value)})}/></label>}
 <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={service.active} onChange={e=>setService({...service,active:e.target.checked})}/>فعال در سایت</label>
 <button disabled={busy} className="rounded-lg bg-teal-700 text-white px-3 py-2 text-xs">ذخیره خدمت</button><button type="button" onClick={()=>setService(blank)} className="mr-2 text-xs underline">جدید</button>
 <div className="divide-y">{services.map(s=><div key={s.id} className="flex items-center justify-between gap-2 py-2 text-xs"><span>{carriers.find(c=>c.id===s.carrierId)?.name} / {s.name} · {s.feeMode==='collect'?'پس‌کرایه':s.feeToman.toLocaleString('fa-IR')+' تومان'} · {s.active?'فعال':'غیرفعال'}</span><button type="button" onClick={()=>setService({id:s.id,revision:s.revision,carrierId:s.carrierId,name:s.name,description:s.description,feeMode:s.feeMode,feeToman:s.feeToman,active:s.active})} className="underline">ویرایش</button></div>)}</div>
 </form></div>}
 </section>;
}
