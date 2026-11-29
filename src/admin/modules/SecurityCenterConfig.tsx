import React,{useEffect,useState} from 'react';
import {CreditCard,MessageSquare,Truck,Globe2,Save,LoaderCircle,ShieldCheck,Database,AlertCircle,LockKeyhole,Lock,Unlock} from 'lucide-react';
import {field,panel,primary,secondary,SectionTitle,securityApi,SecuritySettings,SecurityTab} from './SecurityCenterShared';

type Editable='payments'|'messaging'|'shipping'|'website';
type Props={tab:Editable;settings:SecuritySettings|null;onSaved:(v:SecuritySettings)=>void;notify:(message:string,failed?:boolean)=>void};
type SiteAccessSettings={enabled:boolean;hasPassword:boolean;version:number;updatedAt:string|null};
export const SecurityCenterConfig:React.FC<Props>=({tab,settings,onSaved,notify})=>{
 const [draft,setDraft]=useState<SecuritySettings|null>(settings);
 const [saving,setSaving]=useState(false);
 const [siteAccess,setSiteAccess]=useState<SiteAccessSettings|null>(null);
 const [sitePassword,setSitePassword]=useState('');
 const [siteAccessLoading,setSiteAccessLoading]=useState(false);
 const [siteAccessSaving,setSiteAccessSaving]=useState(false);
 const [siteAccessError,setSiteAccessError]=useState('');
 useEffect(()=>{setDraft(settings);},[settings?.updatedAt,settings?.id]);
 useEffect(()=>{
  if(tab!=='website')return;
  let mounted=true;
  setSiteAccessLoading(true);setSiteAccessError('');
  void securityApi<{settings:SiteAccessSettings}>('/api/admin/security/site-access')
   .then(result=>{if(mounted)setSiteAccess(result.settings);})
   .catch(error=>{if(mounted)setSiteAccessError(error instanceof Error?error.message:'دریافت تنظیمات دسترسی سایت ناموفق بود.');})
   .finally(()=>{if(mounted)setSiteAccessLoading(false);});
  return ()=>{mounted=false;};
 },[tab]);
 async function saveSiteAccess(){
  if(!siteAccess||siteAccessSaving)return;
  if(sitePassword && sitePassword.trim().length<10){setSiteAccessError('رمز جدید باید حداقل ۱۰ نویسه داشته باشد.');return;}
  setSiteAccessSaving(true);setSiteAccessError('');
  try{
   const result=await securityApi<{settings:SiteAccessSettings}>('/api/admin/security/site-access','PUT',{
    enabled:siteAccess.enabled,password:sitePassword,expectedVersion:siteAccess.version
   });
   setSiteAccess(result.settings);setSitePassword('');
   notify('دسترسی سایت در دیتابیس ذخیره شد؛ نشست‌های قبلی با تنظیم جدید هماهنگ شدند.');
  }catch(error){setSiteAccessError(error instanceof Error?error.message:'ذخیره دسترسی سایت انجام نشد.');}
  finally{setSiteAccessSaving(false);}
 }
 async function createBase(){
  setSaving(true);
  try{const v=await securityApi<{settings:SecuritySettings}>('/api/admin/security/settings/initialize','POST');
   onSaved(v.settings);notify('سند تنظیمات پایه در دیتابیس بررسی و آماده شد.');}
  catch(e){notify(e instanceof Error?e.message:'خطا در ایجاد سند تنظیمات',true);}
  finally{setSaving(false);}
 }
 async function save(section:string,payload:unknown){
  if(!draft||saving)return;
  setSaving(true);
  try{
   const v=await securityApi<{settings:SecuritySettings}>('/api/admin/security/settings','PUT',{
    section,data:payload,expectedUpdatedAt:draft.updatedAt
   });
   onSaved(v.settings);notify('تنظیمات در PostgreSQL ذخیره شد.');
  }catch(e){notify(e instanceof Error?e.message:'ذخیره انجام نشد',true);}
  finally{setSaving(false);}
 }
 const changed=(update:(v:SecuritySettings)=>SecuritySettings)=>setDraft(prev=>prev?update(prev):prev);
 if(!draft)return <section className={panel}><SectionTitle icon={Database} title="سند تنظیمات عمومی موجود نیست" subtitle="برای جلوگیری از ساخت داده نمایشی، فقط یک سند پایه بدون اطلاعات محرمانه ایجاد می‌شود."/>
  <button className={primary} disabled={saving} onClick={()=>void createBase()}>{saving?'در حال بررسی...':'ایجاد امن سند تنظیمات پایه'}</button></section>;
 const payment=draft.paymentGateway,shipping=draft.shippingMethods,seo=draft.seo;
 return <div className="space-y-5">
 {tab==='payments'&&<section className={panel}>
  <SectionTitle icon={CreditCard} title="درگاه‌های پرداخت" subtitle="پیکربندی ثبت‌شده در دیتابیس؛ اتصال واقعی هر بانک نیازمند API همان درگاه است."/>
  <div className="grid gap-4 md:grid-cols-2">
   <label className="text-xs font-bold text-slate-600">درگاه پیش‌فرض
    <select className={'mt-2 '+field} value={payment.provider} onChange={e=>changed(v=>({...v,paymentGateway:{...v.paymentGateway,provider:e.target.value as typeof payment.provider}}))}>
     <option value="mellat">به‌پرداخت ملت</option><option value="saman">سامان (SEP)</option><option value="zarinpal">زرین‌پال</option>
    </select></label>
   <label className="text-xs font-bold text-slate-600">شناسه پذیرنده
    <input dir="ltr" className={'mt-2 '+field} maxLength={120} value={payment.merchantId} onChange={e=>changed(v=>({...v,paymentGateway:{...v.paymentGateway,merchantId:e.target.value}}))}/></label>
   <label className="text-xs font-bold text-slate-600">شماره ترمینال
    <input dir="ltr" className={'mt-2 '+field} maxLength={120} value={payment.terminalId} onChange={e=>changed(v=>({...v,paymentGateway:{...v.paymentGateway,terminalId:e.target.value}}))}/></label>
   <label className="flex items-center gap-3 rounded-xl border border-slate-100 bg-[#FAFBFC] p-4 text-xs font-bold text-slate-600">
    <input type="checkbox" className="h-5 w-5 accent-[#E56B1E]" checked={payment.sandbox} onChange={e=>changed(v=>({...v,paymentGateway:{...v.paymentGateway,sandbox:e.target.checked}}))}/> حالت آزمایشی
   </label>
  </div>
  <button className={'mt-5 '+primary} disabled={saving} onClick={()=>void save('payment',payment)}><Save size={16}/> ذخیره تغییرات پرداخت</button>
 </section>}
 {tab==='messaging'&&<section className={panel}>
  <SectionTitle icon={MessageSquare} title="پیامک و سرویس OTP" subtitle="وضعیت ارائه‌دهنده واقعی؛ کلید API از سرور به مرورگر منتقل نمی‌شود."/>
  <div className="grid gap-3 sm:grid-cols-2">
   <div className="rounded-2xl bg-[#F8F9FA] p-4 text-xs"><p className="text-slate-400">ارائه‌دهنده</p><strong className="mt-2 block text-sm text-slate-700">{draft.smsProvider.provider==='smsir'?'SMS.ir':'کاوه‌نگار'}</strong></div>
   <div className="rounded-2xl bg-[#F8F9FA] p-4 text-xs"><p className="text-slate-400">وضعیت سرور</p><strong className={'mt-2 block text-sm '+(draft.smsProvider.ready?'text-emerald-700':'text-amber-700')}>{draft.smsProvider.ready?'پیکربندی آماده است':'نیاز به تنظیمات سرور دارد'}</strong></div>
  </div>
  <label className="mt-5 block text-xs font-bold text-slate-600">سرشماره ثبت‌شده
   <input dir="ltr" className={'mt-2 '+field} maxLength={32} value={draft.smsProvider.senderNumber} onChange={e=>changed(v=>({...v,smsProvider:{...v.smsProvider,senderNumber:e.target.value}}))}/></label>
  <p className="mt-3 text-xs leading-6 text-slate-500">ارسال تست نمایشی حذف شده است. تست واقعی OTP باید از مسیر احراز هویت و سرویس پیامک انجام شود.</p>
  <button className={'mt-5 '+primary} disabled={saving} onClick={()=>void save('sms',{senderNumber:draft.smsProvider.senderNumber})}><Save size={16}/> ذخیره سرشماره</button>
 </section>}
 {tab==='shipping'&&<section className={panel}>
  <SectionTitle icon={Truck} title="ارسال و لجستیک" subtitle="روش‌های ثبت‌شده در تنظیمات مرکزی فروشگاه"/>
  <div className="grid gap-3 sm:grid-cols-2">
   {([['barbari','باربری'],['tipax','تیپاکس'],['expressPost','پست پیشتاز'],['dedicatedFleet','ناوگان اختصاصی']] as const).map(([id,label])=>
    <label key={id} className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 p-4 text-sm font-bold text-slate-600">{label}
     <input type="checkbox" className="h-5 w-5 accent-[#E56B1E]" checked={shipping[id]} onChange={e=>changed(v=>({...v,shippingMethods:{...v.shippingMethods,[id]:e.target.checked}}))}/>
    </label>)}
  </div>
  <button className={'mt-5 '+primary} disabled={saving} onClick={()=>void save('shipping',shipping)}><Save size={16}/> ذخیره روش‌های ارسال</button>
 </section>}
 {tab==='website'&&<><section className={panel}>
  <SectionTitle icon={Globe2} title="هویت، سئو و تنظیمات عمومی" subtitle="تنظیمات ذخیره‌شده در جدول system_settings"/>
  <div className="grid gap-4 lg:grid-cols-2">
   {([['metaTitle','عنوان صفحه'],['metaDescription','توضیحات سئو'],['keywords','کلیدواژه‌ها'],['canonicalBase','آدرس کانونیکال HTTPS']] as const).map(([id,label])=>
    <label key={id} className="text-xs font-bold text-slate-600">{label}
     <textarea rows={2} maxLength={id==='metaTitle'?160:500} className={'mt-2 '+field} dir={id==='canonicalBase'?'ltr':'rtl'} value={seo[id]} onChange={e=>changed(v=>({...v,seo:{...v.seo,[id]:e.target.value}}))}/>
    </label>)}
  </div>
  <div className="mt-5 flex flex-wrap items-center gap-3">
   <button className={primary} disabled={saving} onClick={()=>void save('seo',seo)}><Save size={16}/> ذخیره سئو</button>
   <label className="text-xs font-bold text-slate-600">واحد پول
    <select className={'mt-2 '+field} value={draft.currency} onChange={e=>changed(v=>({...v,currency:e.target.value as SecuritySettings['currency']}))}>
     <option value="toman">تومان</option><option value="rial">ریال</option>
    </select></label>
   <button className={secondary} disabled={saving} onClick={()=>void save('currency',{currency:draft.currency})}>ذخیره واحد پول</button>
  </div>
  <p className="mt-4 text-xs leading-6 text-slate-400">ذخیره این تنظیمات به‌تنهایی مسیر پرداخت، روش محاسبه حمل و متاتگ‌های فعلی سایت را تغییر نمی‌دهد؛ اتصال مصرف‌کننده باید جداگانه آزموده شود.</p>
 </section>
 <section className={panel}>
  <SectionTitle icon={LockKeyhole} title="قفل دسترسی عمومی سایت" subtitle="بازدیدکنندگان برای ورود به نسخه آزمایشی از یک رمز مشترک استفاده می‌کنند؛ پنل مدیریت مستقل می‌ماند."/>
  {siteAccessLoading&&<div className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500">در حال دریافت وضعیت قفل سایت…</div>}
  {siteAccessError&&<div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700">{siteAccessError}</div>}
  {siteAccess&&<>
   <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-[#FAFBFC] p-4">
    <label className="flex cursor-pointer items-center gap-3 text-sm font-black text-slate-700">
     <input type="checkbox" className="h-5 w-5 accent-[#E56B1E]" checked={siteAccess.enabled}
      onChange={e=>setSiteAccess(current=>current?{...current,enabled:e.target.checked}:current)}/>
     فعال‌بودن رمز ورود به سایت
    </label>
    <span className={'inline-flex items-center gap-2 rounded-full px-3 py-2 text-[11px] font-black '+(siteAccess.enabled?'bg-orange-50 text-orange-700':'bg-emerald-50 text-emerald-700')}>
     {siteAccess.enabled?<Lock size={14}/>:<Unlock size={14}/>}
     {siteAccess.enabled?'سایت قفل است':'دسترسی عمومی باز است'}
    </span>
   </div>
   <label className="mt-5 block text-xs font-bold text-slate-600">رمز مشترک دسترسی به سایت
    <input type="password" autoComplete="new-password" minLength={10} maxLength={128}
     className={'mt-2 '+field} dir="ltr" value={sitePassword}
     placeholder={siteAccess.hasPassword?'برای حفظ رمز فعلی، این کادر را خالی بگذارید':'یک رمز حداقل ۱۰ نویسه‌ای تعیین کنید'}
     onChange={e=>setSitePassword(e.target.value)}/>
   </label>
   <div className="mt-3 space-y-1 text-[11px] leading-6 text-slate-500">
    <p>{siteAccess.hasPassword?'رمز فعلی به مدیر یا مرورگر نمایش داده نمی‌شود. برای تغییر آن، رمز جدید وارد کنید.':'هنوز رمزی ثبت نشده؛ تا زمان ثبت رمز، سایت برای عموم بسته می‌ماند.'}</p>
    <p>هر بازدیدکننده‌ای که این رمز را داشته باشد می‌تواند وارد شود. رمز به‌صورت هش‌شده در دیتابیس نگهداری می‌شود.</p>
    {siteAccess.updatedAt&&<p>آخرین تغییر: {new Date(siteAccess.updatedAt).toLocaleString('fa-IR')}</p>}
   </div>
   <button className={'mt-5 '+primary} disabled={siteAccessSaving||siteAccessLoading||(siteAccess.enabled&&!siteAccess.hasPassword&&sitePassword.trim().length<10)}
    onClick={()=>void saveSiteAccess()}>
    {siteAccessSaving?<LoaderCircle size={16} className="animate-spin"/>:<Save size={16}/>}
    ذخیره و اعمال دسترسی سایت
   </button>
  </>}
 </section></>}
 </div>;
};
