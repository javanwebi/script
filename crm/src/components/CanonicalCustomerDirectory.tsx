import { useEffect, useState } from 'react';
import { crmApi, type CanonicalCustomerRow, type CanonicalCustomerReconciliation } from '../services/crmApi';

export default function CanonicalCustomerDirectory({ onOpenDossier }: { onOpenDossier: (id:string)=>void }) {
  const [expanded,setExpanded]=useState(true);
  const [page,setPage]=useState(1);
  const [revision,setRevision]=useState(0);
  const [rows,setRows]=useState<CanonicalCustomerRow[]>([]);
  const [summary,setSummary]=useState<CanonicalCustomerReconciliation|null>(null);
  const [hasMore,setHasMore]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState<string|null>(null);
  useEffect(()=>{
    if(!expanded)return;
    let active=true;
    setLoading(true);
    setError('');
    Promise.all([crmApi.listCanonicalCustomers(page),crmApi.canonicalCustomerReconciliation()])
      .then(([list,stats])=>{
        if(!active)return;
        if(!list.ok||!Array.isArray(list.data)||!stats.ok||!stats.data)throw new Error('Invalid response');
        setRows(list.data);
        setHasMore(list.hasMore);
        setSummary(stats.data);
      })
      .catch(()=>{if(active){setRows([]);setSummary(null);setHasMore(false);setError('دریافت اطلاعات واقعی مشتریان انجام نشد. دوباره تلاش کنید.');}})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[expanded,page,revision]);
  async function link(row:CanonicalCustomerRow){
    if(busy||loading||!row.exact_candidate_id||row.exact_candidates!==1||row.link_status)return;
    setBusy(row.id);
    setError('');
    try{
      const result=await crmApi.verifyCanonicalCustomerLink(row.id,row.exact_candidate_id);
      if(!result.ok)throw new Error('Link refused');
      setRevision(n=>n+1);
    }catch{setError('اتصال تأیید نشد. شناسه‌ها و وضعیت پرونده را بررسی کنید.');}
    finally{setBusy(null);}
  }
  async function createDossier(row:CanonicalCustomerRow){
    if(busy||loading||row.link_status||row.exact_candidates!==0||row.has_login||row.approved_b2b||!row.assigned_price_list_id||!row.grade_code)return;
    setBusy(row.id);
    setError('');
    try{
      const result=await crmApi.createCanonicalCustomerDossier(row.id);
      if(!result.ok)throw new Error('Dossier refused');
      setRevision(n=>n+1);
    }catch(e:unknown){
      const code=(e as {code?:string})?.code;
      setError(code==='CRM_CANONICAL_PRICE_MAPPING_REQUIRED'?'قیمت‌نامه مشترک فعال و همسان نیست.':code==='CRM_CANONICAL_EXISTING_DOSSIER'?'پرونده مشابه وجود دارد؛ ابتدا تطبیق هویت انجام شود.':code==='CRM_CANONICAL_COMMERCIAL_REVIEW_REQUIRED'?'شرایط مالی مشتری باید بررسی شود.':'ساخت پرونده انجام نشد؛ وضعیت مشتری را بررسی کنید.');
    }finally{setBusy(null);}
  }
  return <section dir="rtl" aria-label="مشتریان واقعی وب‌سایت" className="mx-3 mt-3 rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-800">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="font-bold">مشتریان واقعی وب‌سایت</h2>
        <p className="mt-1 text-xs text-slate-500">نمای مستقیم اطلاعات سایت؛ بدون ساخت مشتری تکراری</p>
      </div>
      <button type="button" className="rounded-lg border border-slate-200 px-3 py-2" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'جمع کردن':'نمایش'}</button>
    </div>
    {expanded&&<div className="mt-3 space-y-3">
      {summary&&<div className="grid grid-cols-3 gap-2 text-center">
        {[[summary.canonical_customers,'مشتریان سایت'],[summary.verified_links,'پیوند تأییدشده'],[summary.unlinked_customers,'بدون پیوند']].map(([value,label])=><div key={String(label)} className="rounded-lg bg-slate-50 p-2"><strong className="block text-base">{Number(value).toLocaleString('fa-IR')}</strong><span className="text-xs text-slate-500">{label}</span></div>)}
      </div>}
      {summary&&(summary.stale_links>0||summary.nonverified_links>0||summary.unlinked_website_contacts>0)&&<p role="status" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">پرونده‌های نیازمند بازبینی یا پیوندهای نامعتبر وجود دارند؛ اتصال خودکار انجام نمی‌شود.</p>}
      {error&&<p role="alert" className="rounded-lg bg-red-50 p-2 text-red-700">{error}</p>}
      {loading?<p role="status" className="text-slate-500">در حال دریافت اطلاعات واقعی…</p>:!rows.length&&!error?<p className="text-slate-500">مشتری ثبت‌شده‌ای یافت نشد.</p>:null}
      {!loading&&rows.map(row=>{
        const linked=row.link_status==='verified'&&row.contact_id&&row.contact_id===row.exact_candidate_id;
        const eligible=!row.link_status&&row.exact_candidates===1&&row.exact_candidate_id;
        const canCreate=!row.link_status&&row.exact_candidates===0&&!row.has_login&&!row.approved_b2b&&row.assigned_price_list_id&&row.grade_code;
        return <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-3">
          <div className="min-w-0">
            <div className="break-words font-medium">{row.name||row.company||'بدون نام'}</div>
            {row.company&&row.company!==row.name&&<div className="text-xs text-slate-500">{row.company}</div>}
            <p className="mt-1 text-xs text-slate-500">{row.has_login?'دارای حساب سایت':'مخاطب بدون حساب'} · {row.approved_b2b?'همکاری تأییدشده':row.approval_status==='pending'?'در انتظار تأیید':'همکاری تأیید نشده'}</p>
            <p className="mt-1 text-xs text-slate-500">{linked?'پرونده متصل':row.link_status?'نیازمند بازبینی پیوند':eligible?'شناسه منطبق؛ آماده تأیید':row.exact_candidates>1?'چند پرونده منطبق؛ نیازمند رفع تکرار':canCreate?'آماده درخواست ساخت پرونده':!row.assigned_price_list_id||!row.grade_code?'نیازمند تعیین قیمت‌نامه و گرید':'نیازمند بررسی حساب یا شرایط تجاری'}</p>
          </div>
          {linked?<button type="button" className="rounded-lg border border-slate-200 px-3 py-2" onClick={()=>onOpenDossier(row.contact_id!)}>مشاهده پرونده</button>:eligible?<button type="button" disabled={Boolean(busy)} className="rounded-lg bg-slate-800 px-3 py-2 text-white disabled:opacity-50" onClick={()=>void link(row)}>{busy===row.id?'در حال ثبت…':'تأیید اتصال'}</button>:canCreate?<button type="button" disabled={Boolean(busy)} className="rounded-lg bg-slate-800 px-3 py-2 text-white disabled:opacity-50" onClick={()=>void createDossier(row)}>{busy===row.id?'در حال ثبت…':'ساخت پرونده'}</button>:null}
        </div>;
      })}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="rounded-lg border border-slate-200 px-3 py-2" disabled={loading||Boolean(busy)} onClick={()=>setRevision(n=>n+1)}>به‌روزرسانی</button>
        <div className="flex items-center gap-2">
          <button type="button" className="px-2 py-1 disabled:opacity-40" disabled={page===1||loading||Boolean(busy)} onClick={()=>setPage(n=>n-1)}>قبلی</button>
          <span>{page.toLocaleString('fa-IR')}</span>
          <button type="button" className="px-2 py-1 disabled:opacity-40" disabled={!hasMore||loading||Boolean(busy)} onClick={()=>setPage(n=>n+1)}>بعدی</button>
        </div>
      </div>
    </div>}
  </section>;
}
