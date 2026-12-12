import React, { useEffect, useState } from 'react';
import type { ContactItem } from '../../types';
import type { WebsitePriceGrade, WebsiteGradeCode } from '../../../server/websitePricePolicy';

type Grade = WebsitePriceGrade & { revision: number };
type Configuration = { effectiveMode: 'quote_only'|'display_price'; revision: number; grades: Grade[] };
type Assignment = { contactId: string; gradeCode: WebsiteGradeCode|null; revision: number };
const codes: WebsiteGradeCode[] = ['A','B','C','D','E'];
const root = '/api/crm/website-price-policy';
const field = 'rounded-lg border border-slate-300 p-2 text-sm';
const button = 'rounded-lg bg-[#E56B1E] px-3 py-2 text-sm font-bold text-white disabled:opacity-50';

async function request<T>(path = '',body?:unknown,signal?:AbortSignal):Promise<T> {
  const options=body===undefined ? {} : {method:'PUT',body:JSON.stringify(body),headers:{'Content-Type':'application/json'}};
  const res=await fetch(root+path,{...options,signal,credentials:'same-origin',cache:'no-store'});
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.ok)throw new Error(data.error||'عملیات انجام نشد.');
  return data.data as T;
}

export default function WebsitePriceSettings({contacts}:{contacts: ContactItem[]}) {
  const [config,setConfig]=useState<Configuration|null>(null);
  const [drafts,setDrafts]=useState<Partial<Record<WebsiteGradeCode,{ percent:string;active:boolean }>>>({});
  const [chosen,setChosen]=useState('');
  const [assignment,setAssignment]=useState<Assignment|null>(null);
  const [chosenGrade,setChosenGrade]=useState<WebsiteGradeCode|''>('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const refresh=async(signal?:AbortSignal)=>{
    const data=await request<Configuration>('',undefined,signal);
    setConfig(data);
    setDrafts(Object.fromEntries(data.grades.map(row=>[row.code,{percent:String(row.adjustmentBasisPoints/100),active:row.active}])));
  };
  useEffect(()=>{
    const abort=new AbortController();
    void refresh(abort.signal).catch(e=>{if(!abort.signal.aborted)setError(e.message);});
    return ()=>abort.abort();
  },[]);
  useEffect(()=>{
    setAssignment(null);
    setChosenGrade('');
    if(!chosen)return;
    const abort=new AbortController();
    void request<Assignment>('/customers/'+encodeURIComponent(chosen),undefined,abort.signal)
      .then(data=>{setAssignment(data);setChosenGrade(data.gradeCode||'');})
      .catch(e=>{if(!abort.signal.aborted)setError(e.message);});
    return ()=>abort.abort();
  },[chosen]);
  const run=async(save:()=>Promise<unknown>)=>{
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{await save();setNotice('ذخیره شد.');}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  };
  const saveGrade=(code:WebsiteGradeCode)=>run(async()=>{
    const draft=drafts[code]||{percent:'0',active:false};
    if(!/^-?\d+(?:\.\d{1,2})?$/.test(draft.percent))throw new Error('درصد را با حداکثر دو رقم اعشار وارد کنید.');
    const revision=config?.grades.find(row=>row.code===code)?.revision||0;
    const grade=await request<Grade>('/grades/'+code,{adjustmentBasisPoints:Math.round(Number(draft.percent)*100),active:draft.active,expectedRevision:revision});
    setConfig(previous=>previous&&({...previous,grades:[...previous.grades.filter(row=>row.code!==grade.code),grade]}));
  });
  const saveAssignment=()=>run(async()=>{
    if(!assignment||assignment.contactId!==chosen)throw new Error('ابتدا پروندهٔ مشتری را انتخاب کنید.');
    const saved=await request<Assignment>('/customers/'+encodeURIComponent(chosen),{gradeCode:chosenGrade||null,expectedRevision:assignment.revision});
    setAssignment(saved);
  });
  return <section aria-label="قیمت‌گذاری سایت" className="space-y-4 p-4" dir="rtl">
    <header className="rounded-xl border bg-white p-4">
      <h2 className="font-bold">قیمت‌گذاری سایت</h2>
      <p className="mt-1 text-sm text-slate-600">قیمت پایه از سپیدار خوانده می‌شود. تغییر گرید فقط روی قیمت نمایش‌داده‌شده در سایت اثر می‌گذارد و به سپیدار ارسال نمی‌شود.</p>
    </header>
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice&&<p role="status" className="text-sm text-teal-700">{notice}</p>}
    {!config&&!error&&<p role="status">در حال دریافت تنظیمات…</p>}
    {config&&<>
      <section className="rounded-xl border bg-white p-4">
        <h3 className="text-sm font-bold">حالت فروش</h3>
        <p className="mt-2 text-sm">فعال: {config.effectiveMode==='quote_only'?'درخواست پیش‌فاکتور':'نمایش قیمت'}</p>
        <button type="button" disabled title="تا تأیید منبع قیمت سپیدار در دسترس نیست" className="mt-3 rounded-lg border px-3 py-2 text-sm text-slate-500">نمایش قیمت · در انتظار تأیید سپیدار</button>
      </section>
      <section className="space-y-3 rounded-xl border bg-white p-4">
        <h3 className="text-sm font-bold">گریدهای قیمت</h3>
        <p className="text-xs text-slate-600">مثال: ‎۵- درصد قیمت پایه را کاهش می‌دهد؛ ‎۵ درصد آن را افزایش می‌دهد.</p>
        {codes.map(code=>{
          const draft=drafts[code]||{percent:'0',active:false};
          const update=(patch:Partial<typeof draft>)=>setDrafts(previous=>({...previous,[code]:{...draft,...patch}}));
          return <form key={code} onSubmit={e=>{e.preventDefault();void saveGrade(code);}} className="flex flex-wrap items-end gap-3 border-b pb-3 last:border-0">
            <label className="text-sm">تغییر گرید {code} (٪)<input aria-label={'درصد تغییر گرید '+code} className={field+' mr-2 w-24'} dir="ltr" inputMode="decimal" value={draft.percent} onChange={e=>update({percent:e.target.value})}/></label>
            <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" checked={draft.active} onChange={e=>update({active:e.target.checked})}/> فعال</label>
            <button type="submit" className={button} disabled={busy}>ذخیرهٔ {code}</button>
          </form>;
        })}
      </section>
      <section className="space-y-3 rounded-xl border bg-white p-4">
        <h3 className="text-sm font-bold">گرید مشتری</h3>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm">پروندهٔ مشتری<select aria-label="پروندهٔ مشتری" className={field} value={chosen} disabled={busy} onChange={e=>setChosen(e.target.value)}>
            <option value="">انتخاب مشتری</option>
            {contacts.map(contact=><option key={contact.id} value={contact.id}>{contact.name}</option>)}
          </select></label>
          <label className="grid gap-1 text-sm">گرید<select aria-label="گرید انتخابی" className={field} value={chosenGrade} disabled={!assignment||busy} onChange={e=>setChosenGrade(e.target.value as WebsiteGradeCode|'')}>
            <option value="">بدون گرید</option>
            {config.grades.filter(row=>row.active||row.code===chosenGrade).map(row=><option key={row.code} value={row.code} disabled={!row.active}>{row.code}{row.active?'':' (غیرفعال)'}</option>)}
          </select></label>
          <button type="button" className={button} disabled={busy||!assignment} onClick={()=>void saveAssignment()}>ذخیرهٔ گرید مشتری</button>
        </div>
      </section>
    </>}
  </section>;
}
