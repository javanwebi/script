import { useRef, useState, type FormEvent } from 'react';
import { ShieldCheck, RefreshCw, LockKeyhole } from 'lucide-react';

export type GatewayStatus = {enabled:boolean;reason:string;origin?:string};
const names={customers:'مشتریان',products:'کالاها',prices:'قیمت‌ها',warehouses:'انبارها',stock:'موجودی'} as const;
type Resource=keyof typeof names;
const reasonMessages:Record<string,string>={
 'not-configured':'پیکربندی Gateway v1 روی سرور هنوز ثبت نشده است.',
 'secure-transport-required':'فقط HTTPS عمومی یا آدرس موقت مجاز سپیدیار پذیرفته می‌شود.',
 'invalid-config':'آدرس امن یا نام هدر API Key در تنظیمات سرور نامعتبر است.',
 'runtime-disabled':'این محیط برای اتصال عملیاتی سپیدیار فعال نیست.',
 'manager':'آزمون اتصال فقط برای مدیر اصلی CRM مجاز است.',
 'loading':'در حال بررسی تنظیمات سرور…',
 'unavailable':'وضعیت اتصال دریافت نشد؛ بررسی مجدد را بزنید.',
};
const errors:Record<string,string>={
 SEPIDYAR_GATEWAY_DISABLED:'پیکربندی امن هنوز روی سرور فعال نیست.',
 SEPIDYAR_GATEWAY_ENDPOINT_INVALID_OR_RUNTIME_DISABLED:'آدرس مجاز نیست یا محیط CRM عملیاتی نیست.',
 SEPIDYAR_GATEWAY_ACCESS_REJECTED:'درگاه توکن یا مجوز دسترسی را نپذیرفت.',
 SEPIDYAR_GATEWAY_CREDENTIALS_INVALID:'توکن JWT یا کلید API از نظر قالب معتبر نیست.',
 SEPIDYAR_GATEWAY_TIMEOUT:'زمان انتظار برای پاسخ درگاه تمام شد.',
 SEPIDYAR_GATEWAY_HTTP_FAILED:'درگاه پاسخ HTTP ناموفق برگرداند.',
 SEPIDYAR_GATEWAY_RESPONSE_REJECTED:'درگاه در پاسخ، خواندن اطلاعات را رد کرد.',
 SEPIDYAR_GATEWAY_RESPONSE_INVALID:'قالب پاسخ با API سازگار نیست.',
 SEPIDYAR_GATEWAY_RESPONSE_TOO_LARGE:'پاسخ بیش از حد مجاز آزمون بود.',
 SEPIDAR_IMPORT_BUSY:'خواندن دیگری در جریان است؛ دوباره تلاش کنید.',
};
export function SepidyarGatewayProbePanel({status,request,onRefresh}:{status:GatewayStatus;request:(options:RequestInit)=>Promise<Response>;onRefresh:()=>void}){
 const token=useRef<HTMLInputElement>(null),key=useRef<HTMLInputElement>(null),origin=useRef<HTMLInputElement>(null);
 const [resource,setResource]=useState<Resource>('customers'),[apiKeyHeader,setApiKeyHeader]=useState<'x-api-key'|'api-key'>('api-key'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [result,setResult]=useState<{resource:Resource;itemCount:number|null;customers?:Array<{partyId:number;code:string|null;name:string;lastName:string;phone:string|null;email:string|null;address:string|null}>}|null>(null);
 async function submit(event:FormEvent){
   event.preventDefault();
   if(busy)return;
   setError('');setResult(null);
   const loginToken=token.current?.value.trim(),apiKey=key.current?.value.trim(),gatewayOrigin=origin.current?.value.trim();
   if(!gatewayOrigin||!loginToken){setError('آدرس وب‌سرویس، Login Token و API Key را وارد کنید.');return;}
   setBusy(true);
   try{
     const response=await request({method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000),
       body:JSON.stringify({mode:'gateway-v1-probe',resource,origin:gatewayOrigin,apiKeyHeader,loginToken,apiKey})});
     const data=await response.json().catch(()=>null);
     if(!response.ok||data?.ok!==true||data?.probe?.resource!==resource){
       setError(errors[data?.code]||'آزمون کامل نشد. تنظیمات امن و مجوز دسترسی را بررسی کنید.');return;
     }
     setResult({resource,itemCount:Number.isSafeInteger(data.probe.itemCount)?data.probe.itemCount:null,customers:Array.isArray(data.probe.customers)?data.probe.customers:undefined});
   }catch{setError('آزمون ارتباط کامل نشد.');}
   finally{setBusy(false);if(token.current)token.current.value='';if(key.current)key.current.value='';}
 }
 const input='mt-2 block w-full rounded-xl border border-crm-g300 bg-white px-3 py-3 text-sm disabled:bg-crm-g100 disabled:opacity-60';
 return <section dir="rtl" aria-busy={busy} className="space-y-4 rounded-2xl border border-crm-g200 bg-white p-5 shadow-sm sm:p-6">
   <header className="flex flex-wrap items-center justify-between gap-3">
     <div><h2 className="text-xl font-bold text-crm-g900">سپیدیار Gateway v1</h2><p className="mt-1 text-sm text-crm-g500">آزمون خواندن اطلاعات حسابداری</p></div>
     <button type="button" disabled={busy} onClick={()=>{setResult(null);setError('');onRefresh();}} className="flex gap-2 rounded-lg border px-3 py-2 text-sm"><RefreshCw size={16}/> بررسی مجدد تنظیمات</button>
   </header>
   <div role="status" className={'rounded-xl p-3 text-sm leading-6 '+(status.enabled?'bg-crm-brand-soft text-crm-brand-hover':'bg-crm-warning-soft text-crm-warning')}>
     {status.enabled?'مقصد امن تنظیم شده است؛ هنوز اتصال احراز نشده.':reasonMessages[status.reason]||reasonMessages.unavailable}
   </div>
   <label className="block text-sm font-semibold">آدرس وب‌سرویس سپیدیار<input ref={origin} type="url" dir="ltr" placeholder="http://78.39.83.109:8585" autoComplete="url" required className={input}/></label>
   <form onSubmit={submit} autoComplete="off" className="space-y-4">
     <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
       <label className="text-sm font-semibold">Login Token<input ref={token} type="password" dir="ltr" maxLength={4096} autoComplete="off" required className={input}/></label>
       <label className="text-sm font-semibold">API Key (در صورت نیاز درگاه)<input ref={key} type="password" dir="ltr" maxLength={1024} autoComplete="off" className={input}/></label>
       <label className="text-sm font-semibold">نام هدر API Key<select value={apiKeyHeader} onChange={e=>setApiKeyHeader(e.target.value as 'x-api-key'|'api-key')} className={input}><option value="x-api-key">x-api-key</option><option value="api-key">api-key</option></select></label>
       <label className="text-sm font-semibold sm:col-span-2">منبع آزمون<select value={resource} onChange={e=>{setResource(e.target.value as Resource);setResult(null);setError('');}} className={input}>{Object.entries(names).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
       <button type="submit" className="min-h-12 rounded-xl bg-crm-brand-hover font-bold text-white disabled:opacity-50 sm:col-span-2">{busy?'در حال آزمون…':'آزمون اتصال و خواندن نمونه'}</button>
     </fieldset>
   </form>
   {error&&<p role="alert" className="rounded-xl bg-crm-danger-soft p-3 text-sm text-crm-danger">{error}</p>}
   {result&&<div role="status" className="rounded-xl bg-crm-brand-soft p-3 text-sm leading-6 text-crm-brand-hover">
     <strong>درگاه برای {names[result.resource]} پاسخ JSON برگرداند.</strong>
     <p>{result.itemCount===null?'ساختار رکوردها هنوز تأیید نشده است.':`رکوردهای دریافت‌شده: ${result.itemCount.toLocaleString('fa-IR')}`}{' '}این نتیجه تأیید نهایی همگام‌سازی نیست.</p>
     {result.customers&&<div className="mt-3 overflow-x-auto"><table className="min-w-full text-right text-xs"><thead><tr><th className="p-2">شناسه</th><th className="p-2">کد</th><th className="p-2">نام</th><th className="p-2">تلفن</th><th className="p-2">ایمیل</th><th className="p-2">نشانی</th></tr></thead><tbody>{result.customers.map(c=><tr key={c.partyId} className="border-t"><td className="p-2">{c.partyId}</td><td className="p-2">{c.code||'—'}</td><td className="p-2">{c.name} {c.lastName}</td><td className="p-2">{c.phone||'—'}</td><td className="p-2">{c.email||'—'}</td><td className="p-2">{c.address||'—'}</td></tr>)}</tbody></table></div>}
   </div>}
   <p className="flex items-start gap-2 text-xs leading-6 text-crm-g600"><ShieldCheck size={18} className="shrink-0 text-crm-brand-hover"/> دریافت مشتریان از مسیر مستند GetPartyPartyPhonePartyAddress با POST فقط‌خواندنی؛ هیچ اطلاعاتی ثبت یا حذف نمی‌شود. این مرحله داده‌ای وارد CRM نمی‌کند.</p>
   <p className="flex items-start gap-2 text-xs leading-6 text-crm-warning"><LockKeyhole size={16} className="shrink-0"/> اتصال موقت HTTP فقط برای 78.39.83.109:8585 مجاز است؛ اطلاعات ورود در این مسیر رمزنگاری نمی‌شوند. از شبکه عمومی استفاده نکنید. اعتبارنامه فقط برای آزمون استفاده می‌شود و در CRM ذخیره نمی‌شود.</p>
 </section>;
}
