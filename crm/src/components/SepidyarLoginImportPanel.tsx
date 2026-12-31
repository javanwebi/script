import { useRef, useState, type FormEvent } from 'react';

type Preview = { total:number; create:number; update:number; conflicts:number; digest:string };
type Result = { created:number; updated:number; total:number; syncedAt:string };
const endpoint='/api/crm/sepidar/login-import';
const messages:Record<string,string>={
  SEPIDYAR_IMPORT_DISABLED:'ورود مشتریان در تنظیمات سرور هنوز فعال نشده است.',
  SEPIDYAR_IMPORT_CONFLICTS_REQUIRE_REVIEW:'تداخل کد مشتری وجود دارد؛ پیش از ثبت باید بررسی شود.',
  SEPIDYAR_IMPORT_PLAN_CHANGED:'داده‌ها پس از پیش‌نمایش تغییر کردند؛ دوباره بررسی کنید.',
  SEPIDYAR_IMPORT_UNKNOWN_PARTY_TYPE:'نوع برخی مشتریان سپیدیار مشخص نیست؛ برای جلوگیری از ثبت اشتباه، عملیات متوقف شد.',
  SEPIDYAR_IMPORT_BUSY:'همگام‌سازی دیگری در حال انجام است.',
  SEPIDYAR_IMPORT_UNAVAILABLE:'ارتباط با سپیدیار یا پایگاه داده برقرار نشد.',
};

export function SepidyarLoginImportPanel({request}:{request:(options:RequestInit,requestPath:string)=>Promise<Response>}) {
  const username=useRef<HTMLInputElement>(null);
  const password=useRef<HTMLInputElement>(null);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [result,setResult]=useState<Result|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function run(mode:'preview'|'apply',event?:FormEvent){
    event?.preventDefault();
    if(busy||!username.current?.value||!password.current?.value||mode==='apply'&&!preview)return;
    setBusy(true);setError('');setResult(null);
    try{
      const response=await request({method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({mode,username:username.current.value,password:password.current.value,
          ...(mode==='apply'?{digest:preview?.digest}:{})})},endpoint);
      const data=await response.json();
      if(!response.ok||!data.ok)throw new Error(typeof data.code==='string'?data.code:'SEPIDYAR_IMPORT_UNAVAILABLE');
      if(mode==='preview')setPreview({total:data.total,create:data.create,update:data.update,
        conflicts:data.conflicts,digest:data.digest});
      else {setResult({created:data.created,updated:data.updated,total:data.total,syncedAt:data.syncedAt});
        setPreview(null);if(password.current)password.current.value='';}
    }catch(cause){setError(messages[cause instanceof Error?cause.message:'SEPIDYAR_IMPORT_UNAVAILABLE']??'عملیات انجام نشد؛ وضعیت اتصال و اطلاعات ورود را بررسی کنید.');
      if(mode==='apply')setPreview(null);
    }finally{setBusy(false);}
  }
  return <section dir="rtl" className="rounded-2xl border border-crm-g200 bg-white p-4 shadow-sm md:p-6">
    <h3 className="font-semibold text-crm-g900">ورود مشتریان سپیدیار</h3>
    <p className="mt-1 text-sm text-crm-g600">ابتدا تعداد مشتریان و موارد تداخل را بررسی کنید؛ ثبت فقط با تأیید شما انجام می‌شود.</p>
    <form className="mt-4 grid gap-3 md:grid-cols-2" onSubmit={event=>void run('preview',event)}>
      <label className="text-sm">نام کاربری<input ref={username} required autoComplete="off" dir="ltr"
        onChange={()=>setPreview(null)} className="mt-1 block w-full rounded-lg border p-2" /></label>
      <label className="text-sm">رمز عبور<input ref={password} required type="password" autoComplete="off" dir="ltr"
        onChange={()=>setPreview(null)} className="mt-1 block w-full rounded-lg border p-2" /></label>
      <button disabled={busy} type="submit" className="min-h-11 rounded-xl bg-crm-g700 px-4 text-white disabled:opacity-50">بررسی مشتریان</button>
    </form>
    {preview&&<div className="mt-4 rounded-lg bg-crm-g50 p-3 text-sm" role="status">
      <p>دریافتی: {preview.total} · جدید: {preview.create} · به‌روزرسانی: {preview.update} · تداخل: {preview.conflicts}</p>
      <button type="button" disabled={busy||preview.conflicts>0} onClick={()=>void run('apply')}
        className="mt-3 min-h-11 rounded-xl bg-crm-brand-hover px-4 text-white disabled:opacity-50">ثبت مشتریان در CRM</button>
    </div>}
    {result&&<p role="status" className="mt-3 rounded-lg bg-crm-success-soft p-3 text-sm text-crm-success">
      ثبت شد: {result.created} جدید، {result.updated} به‌روزرسانی؛ جمع {result.total}.</p>}
    {error&&<p role="alert" className="mt-3 rounded-lg bg-crm-danger-soft p-3 text-sm text-crm-danger">خطا: {error}</p>}
  </section>;
}
