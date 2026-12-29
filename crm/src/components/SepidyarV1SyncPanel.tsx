import {SepidyarV1OperationalDataDisclosure} from './SepidyarV1OperationalDataPanel';
import { useCallback,useEffect,useRef,useState,type FormEvent } from 'react';
import { getStaffBearerToken } from '../services/crmApi';
import { CheckCircle2, CircleAlert, Database, RefreshCw, ShieldCheck, Wifi } from 'lucide-react';

type Resource='customers'|'products'|'stockSummary'|'warehouses'|'partyPhones'|'partyAddresses'|'itemStocks'|'units'|'saleTypes'|'locations'|'currencies';
type ResourceState={resource:Resource;state:string;lastAttemptAt:string|null;lastSuccessAt:string|null;errorCode:string|null;rowCount:number|null};
type SyncStatus={configured:boolean;origin?:string;resources:Resource[];enabled?:boolean;generation?:number;state?:string;lastAttemptAt?:string|null;lastSuccessAt?:string|null;items?:ResourceState[]};
const resourceLabels:Record<Resource,string>={customers:'مشتریان',products:'کالاها',stockSummary:'خلاصه موجودی',warehouses:'انبارها',partyPhones:'شماره تماس‌ها',partyAddresses:'آدرس‌ها',itemStocks:'ارتباط کالا و انبار',units:'واحدها',saleTypes:'انواع فروش',locations:'مناطق جغرافیایی',currencies:'ارزها'};
const errorLabels:Record<string,string>={
 SEPIDYAR_V1_ORIGIN_NOT_ALLOWED:'آدرس سپیدیار معتبر نیست. از آدرس ثبت‌شده سرور استفاده کنید.',
 SEPIDYAR_V1_AUTH_REJECTED:'نام کاربری یا رمز سپیدیار تأیید نشد.',
 SEPIDYAR_V1_LOGIN_REJECTED:'درخواست ورود توسط سپیدیار رد شد.',
 SEPIDYAR_V1_TOKEN_MISSING:'توکن JWT از پاسخ ورود دریافت نشد.',
 SEPIDYAR_V1_ENCRYPTION_KEY_REQUIRED:'کلید رمزنگاری سمت سرور تنظیم نشده است.',
 SEPIDYAR_V1_ENCRYPTION_KEY_INVALID:'کلید رمزنگاری سمت سرور باید ۳۲ بایت باشد.',
 SEPIDYAR_V1_SELECTION_INVALID:'منابع انتخاب‌شده معتبر نیستند.',
};
async function api(path:string,init:RequestInit={}){
 const headers=new Headers(init.headers);
 const token=getStaffBearerToken();
 if(token)headers.set('Authorization',`Bearer ${token}`);
 const response=await fetch(path,{...init,headers,credentials:'same-origin',cache:'no-store'});
 const body=await response.json().catch(()=>null);
 return {response,body};
}
function date(value?:string|null){if(!value)return '—';const parsed=new Date(value);return Number.isFinite(parsed.getTime())?parsed.toLocaleString('fa-IR'): '—';}
export default function SepidyarV1SyncPanel(){
 const [origin,setOrigin]=useState('http://78.39.83.109:8585');
 const [username,setUsername]=useState('');
 const [password,setPassword]=useState('');
 const [selected,setSelected]=useState<Resource[]>(['customers','products','stockSummary','warehouses','partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies']);
 const [status,setStatus]=useState<SyncStatus|null>(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [error,setError]=useState('');
 const hydrated=useRef(false);
 const originEdited=useRef(false);
 const resourcesEdited=useRef(false);
 const load=useCallback(async()=>{
  try{const {response,body}=await api('/api/crm/sepidyar-v1/status');
   if(response.ok&&body?.ok){
    setStatus(body.sync);
    if(!hydrated.current){
     hydrated.current=true;
     if(body.sync?.configured){
      if(!originEdited.current&&body.sync.origin)setOrigin(body.sync.origin);
      if(!resourcesEdited.current&&Array.isArray(body.sync.resources))setSelected(body.sync.resources.filter((x:unknown):x is Resource=>typeof x==='string'&&Object.hasOwn(resourceLabels,x)));
     }
    }
   }
   else if(response.status!==403)setError('وضعیت اتصال V1 از CRM دریافت نشد.');
  }catch{setError('ارتباط با CRM برقرار نشد.');}
 },[]);
 useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),20000);return()=>window.clearInterval(timer);},[load]);
 function toggle(resource:Resource){
  resourcesEdited.current=true;
  setSelected(old=>{
   if(resource==='stockSummary'||resource==='itemStocks'){
    return old.includes(resource)?old.filter(x=>x!==resource):Array.from(new Set<Resource>([...old,'products','warehouses',resource]));
   }
   if(old.includes(resource)){
    const next=old.filter(x=>x!==resource);
    if(resource==='products'||resource==='warehouses')return next.filter(x=>!(['stockSummary','itemStocks','quotations','invoices','returnedInvoices'] as Resource[]).includes(x));
    if(resource==='customers')return next.filter(x=>x!=='partyPhones'&&x!=='partyAddresses');
    return next;
   }
   if(resource==='partyPhones'||resource==='partyAddresses')return Array.from(new Set<Resource>([...old,'customers',resource]));
   return [...old,resource];
  });
 }
 async function configure(event:FormEvent){
  event.preventDefault();if(busy)return;setBusy(true);setError('');setMessage('');
  try{
   const {response,body}=await api('/api/crm/sepidyar-v1/configure',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({origin:origin.trim(),username:username.trim(),password,resources:selected})});
   if(!response.ok||!body?.ok){setError(errorLabels[body?.code]||'اتصال یا ذخیره تنظیمات انجام نشد.');return;}
   setPassword('');setUsername('');setMessage('ورود سپیدیار تأیید و تنظیمات با رمزنگاری سمت سرور ذخیره شد.');
   await load();
  }catch{setError('آزمون ورود یا ذخیره تنظیمات انجام نشد.');}
  finally{setBusy(false);}
 }
 async function syncNow(){if(busy)return;setBusy(true);setError('');setMessage('');
  try{const {response,body}=await api('/api/crm/sepidyar-v1/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
   if(!response.ok||!body?.ok){setError(errorLabels[body?.code]||'همگام‌سازی اجرا نشد.');return;}
   const ok=body.result?.resources?.filter((x:{state:string})=>x.state==='ok').length??0;
   const failed=body.result?.resources?.filter((x:{state:string})=>x.state!=='ok').length??0;
   setMessage(body.result?.claimed? `دریافت تمام شد؛ موفق: ${ok}، ناموفق: ${failed}.`:'یک همگام‌سازی دیگر در حال اجراست یا اتصال فعال نیست.');
   await load();
  }catch{setError('اجرای همگام‌سازی با خطا مواجه شد.');}
  finally{setBusy(false);}
 }
 return <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6" dir="rtl">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div><div className="flex items-center gap-2 text-slate-900"><Database size={19}/><h2 className="text-lg font-bold">اتصال مستقیم سپیدیار V1</h2></div>
    <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">موتور مستقل JWT؛ جدا از پروتکل Native V101. اطلاعات ورود فقط به‌صورت رمزنگاری‌شده در PostgreSQL ذخیره می‌شود. انتخاب موجودی، کالاها و انبارها را نیز انتخاب می‌کند؛ شماره‌ها و آدرس‌ها به مشتریان وابسته‌اند.</p></div>
  </div>
  <form onSubmit={configure} className="mt-5 grid gap-3 md:grid-cols-2">
   <label className="text-sm font-medium text-slate-700">آدرس سرور سپیدیار<input required type="url" value={origin} onChange={e=>{originEdited.current=true;setOrigin(e.target.value);}} placeholder="http://78.39.83.109:8585" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-left" dir="ltr"/></label>
   <label className="text-sm font-medium text-slate-700">نام کاربری سپیدیار<input required autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" dir="ltr"/></label>
   <label className="text-sm font-medium text-slate-700 md:col-span-2">رمز عبور سپیدیار<input required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" dir="ltr"/></label>
   <div className="md:col-span-2"><p className="mb-2 text-sm font-semibold text-slate-800">منابع تأییدشده برای دریافت</p>
    <div className="grid gap-2 sm:grid-cols-2">{(Object.keys(resourceLabels) as Resource[]).map(resource=><label key={resource} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm">
      <input type="checkbox" checked={selected.includes(resource)} onChange={()=>toggle(resource)} />{resourceLabels[resource]}
    </label>)}</div>
   </div>
   <div className="flex flex-wrap gap-2 md:col-span-2">
    <button disabled={busy||!selected.length} className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><ShieldCheck size={16}/>{busy?'در حال انجام…':'تأیید ورود و ذخیره امن'}</button>
    <button type="button" disabled={busy||!status?.configured} onClick={()=>void syncNow()} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50"><RefreshCw size={16}/>همگام‌سازی اکنون</button>
   </div>
  </form>
  <div className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-6 text-slate-600">
   گروه‌بندی مشتریان، قیمت‌ها، پیش‌فاکتورها، فاکتورها و برگشتی‌ها تا زمان تأیید پاسخ زنده و شناسه یکتای API فعال نمی‌شوند. منابع تأییدشده دیگر به‌صورت رکوردهای فقط‌خواندنی و با کلید یکتا ذخیره می‌شوند.
  </div>
  {message&&<p role="status" className="mt-3 flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 size={16}/>{message}</p>}
  {error&&<p role="alert" className="mt-3 flex items-center gap-2 text-sm text-rose-700"><CircleAlert size={16}/>{error}</p>}
  {status?.configured&&<div className="mt-5 grid gap-2 border-t border-slate-200 pt-4 md:grid-cols-2">{(['customers','products','warehouses','stockSummary','partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'] as const).map(resource=><SepidyarV1OperationalDataDisclosure key={resource} resource={resource}/>)}</div>}
  {status?.configured&&<div className="mt-5 border-t border-slate-200 pt-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-slate-900">وضعیت همگام‌سازی منابع</h3><span className="text-xs text-slate-500">نسل تنظیمات: {status.generation??'—'} · وضعیت کلی: {status.state??'—'}</span></div>
   <p className="mt-1 text-xs text-slate-500" dir="ltr">{status.origin}</p>
   <div className="mt-3 grid gap-2 sm:grid-cols-2">{(status.items??[]).map(item=><div key={item.resource} className="rounded-lg border border-slate-200 p-3">
    <div className="flex items-center justify-between gap-2"><span className="font-medium">{resourceLabels[item.resource]}</span><span className={item.state==='ok'?'text-emerald-700':'text-amber-700'}>{item.state}</span></div>
    <p className="mt-1 text-xs text-slate-500">رکورد: {item.rowCount??'—'} · آخرین دریافت: {date(item.lastSuccessAt)}</p>
    {item.errorCode&&<p className="mt-1 text-xs text-rose-700">{item.errorCode}</p>}
   </div>)}</div>
   <div className="mt-3 flex items-center gap-2 text-xs text-slate-500"><Wifi size={14}/>آخرین تلاش: {date(status.lastAttemptAt)} · آخرین موفقیت: {date(status.lastSuccessAt)}</div>
  </div>}
 </section>;
}
