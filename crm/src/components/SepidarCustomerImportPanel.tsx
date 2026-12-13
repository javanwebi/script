import { useEffect, useRef, useState, type FormEvent } from 'react';
const endpoint = '/api/crm/sepidar/customer-import';
type Preview = {digest?:string;customers:{name:string;accountingCode:string;action:'create'|'existing'|'conflict'}[]};
const labels = {create:'آمادهٔ ثبت',existing:'قبلاً ثبت شده',conflict:'نیاز به بررسی'};
export function SepidarCustomerImportPanel() {
  const [enabled,setEnabled] = useState(false);
  const [allowApply,setAllowApply] = useState(false);
  const [preview,setPreview] = useState<Preview|null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const key = useRef<HTMLInputElement>(null), token = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint,{cache:'no-store',signal:controller.signal,credentials:'same-origin'})
      .then(async r=>{if(r.ok && /json/i.test(r.headers.get('content-type')||'')) {const data=await r.json();setEnabled(data.ok===true);setAllowApply(data.allowApply===true);}})
      .catch(()=>{});
    return ()=>controller.abort();
  },[]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const apply = Boolean(allowApply && preview?.digest);
    const apiKey = key.current?.value, loginToken = token.current?.value;
    if (key.current) key.current.value = '';
    if (token.current) token.current.value = '';
    setBusy(true); setMessage('');
    try {
      const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({apiKey,loginToken,mode:apply?'apply':'preview',digest:preview?.digest})});
      const result=await r.json();
      if(!r.ok||!result.ok) {
        if(r.status===409)setPreview(null);
        setMessage(r.status===409?'داده یا پرونده‌ها تغییر کرده‌اند؛ دوباره پیش‌نمایش بگیرید.':'عملیات انجام نشد. تنظیمات، کلیدها و مسیر رسمی GET را بررسی کنید.');
        return;
      }
      if(apply) {setPreview(null);setMessage(`ثبت شد: ${result.data.created} کارپوشهٔ جدید و ${result.data.existing} کارپوشهٔ قبلی.`);}
      else setPreview(result.data);
    } catch {setMessage('ارتباط با CRM برقرار نشد.');}
    finally {setBusy(false);}
  }
  if(!enabled)return null;
  return <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
    <h2 className="font-bold">سپیدار: خواندن نمونهٔ مشتریان</h2>
    <p>{allowApply?'با GET بخوانید و فقط در محیط تست ثبت کنید.':'نمونه فقط با GET خوانده می‌شود؛ هیچ کارپوشه‌ای ساخته یا تغییر داده نمی‌شود.'} کلیدها ذخیره نمی‌شوند.</p>
    {preview && <ul aria-label="نتیجهٔ پیش‌نمایش">{preview.customers.map(row=><li key={row.accountingCode}>{row.name} · {row.accountingCode} · {labels[row.action]}</li>)}</ul>}
    <form onSubmit={submit} autoComplete="off" className="space-y-2">
      <label className="block">API Key <input ref={key} type="password" dir="ltr" maxLength={2048} className="block rounded border p-2" /></label>
      <label className="block">Login Token <input ref={token} type="password" dir="ltr" maxLength={2048} className="block rounded border p-2" /></label>
      <button type="submit" className="rounded bg-teal-700 p-2 text-white" disabled={busy||Boolean(allowApply&&preview&&(!preview.customers.length||preview.customers.some(x=>x.action==='conflict')))}>
        {busy?'در حال بررسی…':allowApply&&preview?.digest?'ثبت در محیط تست':'خواندن نمونهٔ مشتریان'}
      </button>
      {allowApply && preview && <button type="button" className="px-3" disabled={busy} onClick={()=>setPreview(null)}>پیش‌نمایش تازه</button>}
    </form>
    {message && <p role="status">{message}</p>}
  </section>;
}
