import React, { useEffect, useState } from 'react';
import { crmApi } from '../../services/crmApi';

type Summary = {
  status:'available'|'not_linked'|'disabled'|'consent_required';
  consultations: { id:string;title:string;summary:string;productCodes:string[] }[];
  imageIdentifications: { id:string;status:string;partType:string|null;summary:string|null;selectedProductCode:string|null;matchedProductCodes:string[] }[];
};

export default function DossierForzaSummary({contactId}:{contactId:string}) {
  const [open,setOpen]=useState(false);
  const [data,setData]=useState<Summary|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!open)return;
    const abort=new AbortController();
    setData(null);
    setError('');
    crmApi.dossierForzaSummary(contactId,abort.signal)
      .then(payload=>{
        if(!abort.signal.aborted)setData(payload.data);
      })
      .catch(e=>{if(!abort.signal.aborted)setError(e.message);});
    return ()=>abort.abort();
  },[open,contactId]);
  const codes=(values:string[])=>values.length>0&&<bdi dir="ltr" className="block text-xs text-crm-g600">{values.join(' · ')}</bdi>;
  return <details onToggle={e=>setOpen(e.currentTarget.open)} className="rounded-xl border bg-white p-3" dir="rtl">
    <summary className="cursor-pointer text-sm font-bold">سابقهٔ فورزا</summary>
    {open&&<div className="mt-3 space-y-3 text-sm">
      {error&&<p role="alert">{error}</p>}
      {!data&&!error&&<p role="status">در حال دریافت سابقه…</p>}
      {data?.status==='disabled'&&<p>نمایش سابقهٔ فورزا در این محیط فعال نیست.</p>}
      {data?.status==='not_linked'&&<p>این پرونده هنوز به حساب تأییدشدهٔ سایت متصل نیست.</p>}
      {data?.status==='consent_required'&&<p role="status">برای نمایش هرگونه خلاصهٔ FORZA در CRM، رضایت صریح و قابل‌اثبات مشتری لازم است. تا آن زمان متن گفتگو، خلاصه، تصویر و نتایج شناسایی نمایش داده نمی‌شوند.</p>}
      {data?.status==='available'&&<>
        {!data.consultations.length&&!data.imageIdentifications.length&&<p>هنوز سابقه‌ای برای این مشتری ثبت نشده.</p>}
        {data.consultations.map(item=><article key={'consultation-'+item.id} className="space-y-1 rounded-lg bg-crm-g50 p-2">
          <h3 className="font-semibold">{item.title || 'مشاورهٔ فنی'}</h3>
          {item.summary&&<p className="whitespace-pre-wrap">{item.summary}</p>}
          {codes(item.productCodes)}
        </article>)}
        {data.imageIdentifications.map(item=><article key={'image-'+item.id} className="space-y-1 rounded-lg bg-crm-g50 p-2">
          <h3 className="font-semibold">{item.partType || 'شناسایی تصویری'}</h3>
          {item.summary&&<p className="whitespace-pre-wrap">{item.summary}</p>}
          {codes(item.selectedProductCode?[item.selectedProductCode]:item.matchedProductCodes)}
        </article>)}
        <p className="text-xs text-crm-g600">فقط خلاصه و کد قطعه نمایش داده می‌شود؛ عکس اصلی در مخزن محلی مشتری می‌ماند.</p>
      </>}
    </div>}
  </details>;
}
