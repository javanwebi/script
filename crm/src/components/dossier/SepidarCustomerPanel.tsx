import React,{useEffect,useRef,useState} from 'react';
import {crmApi,type SepidarCustomerDossier} from '../../services/crmApi';

const messages:Record<string,string>={
  disabled:'همگام‌سازی فعال نیست.',
  not_selected:'منبع مشتریان در تنظیمات سپیدیار انتخاب نشده است.',
  stale:'دریافت معتبر و تازه در دسترس نیست؛ اطلاعات مالی نمایش داده نمی‌شود.',
  missing_code:'کد حسابداری مشتری در CRM ثبت نشده است.',
  not_found:'مشتری با این کد در سپیدیار پیدا نشد.',
  conflict:'تطبیق هویت یکتا نیست یا اتصال قبلی مغایرت دارد؛ نیازمند بررسی مدیر.',
  confirmation_required:'اتصال هویت این مشتری نیازمند تأیید مدیر سیستم است.',
  confirmation_expired:'اطلاعات تطبیق تغییر کرده؛ دوباره بررسی کنید.',
};
const fmt=(v:unknown)=>typeof v==='number'?v.toLocaleString('fa-IR',{maximumFractionDigits:8}):typeof v==='string'&&v?v:'—';
const date=(v:string|null)=>v?new Date(v).toLocaleString('fa-IR'):'—';

export default function SepidarCustomerPanel({contactId}:{contactId:string}) {
  const [offset,setOffset]=useState(0);
  const [data,setData]=useState<SepidarCustomerDossier|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const action=useRef<AbortController|null>(null);
  useEffect(()=>()=>action.current?.abort(),[]);
  useEffect(()=>{
    if(busy)return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    const refresh=async()=>{
      try{
        const result=await crmApi.sepidarCustomerDossier(contactId,offset,controller.signal);
        if(!controller.signal.aborted){setData(result.data);setError('');}
      }catch{if(!controller.signal.aborted){setData(null);setError('دریافت اطلاعات ممکن نیست یا مجوز مالی ندارید.');}}
      finally{if(!controller.signal.aborted)timer=setTimeout(()=>void refresh(),15000);}
    };
    void refresh();
    return()=>{controller.abort();clearTimeout(timer);};
  },[contactId,offset,busy]);
  const approve=async()=>{
    if(!data?.candidate||busy)return;
    const controller=new AbortController();
    action.current=controller;setBusy(true);setError('');
    try{
      const result=await crmApi.approveSepidarCustomerLink(contactId,data.candidate.confirmation,controller.signal);
      if(!controller.signal.aborted){setOffset(0);setData(result.data);}
    }catch{if(!controller.signal.aborted){setData(null);setError('تأیید انجام نشد؛ تطبیق فعلی دوباره بررسی می‌شود.');}}
    finally{if(!controller.signal.aborted)setBusy(false);}
  };
  return <section className="bg-white border border-crm-g200 rounded-xl p-4 space-y-4" dir="rtl">
    <div><h2 className="text-sm font-bold text-crm-g900">پرونده مالی سپیدیار</h2>
      <p className="text-xs text-crm-g500 mt-1">فقط خواندنی؛ مستقل از ثبت پرداخت و اعتبار CRM</p></div>
    {error?<p role="status" className="text-xs bg-crm-warning-soft text-crm-warning rounded-lg p-3">{error}</p>:
      !data?<p className="text-xs text-crm-g500">در حال بررسی اتصال…</p>:
      data.status!=='recent'?<div className="space-y-3">
        <p role="status" className="text-xs bg-crm-warning-soft text-crm-warning rounded-lg p-3">{messages[data.status]??'اطلاعات در دسترس نیست.'}</p>
        {data.candidate&&<div className="border rounded-lg p-3 space-y-2 text-sm">
          <div className="font-semibold">{data.candidate.title}</div>
          <div className="text-xs text-crm-g600">کد حسابداری: {data.candidate.code} · شناسه سپیدیار: {data.candidate.customerId}</div>
          <p className="text-xs text-crm-g600">فقط در صورت یکسان بودن هویت این مشتری با پرونده فعلی، اتصال را تأیید کنید.</p>
          <button type="button" disabled={busy} onClick={()=>void approve()} className="rounded-md bg-[#E56B1E] text-white px-3 py-2 text-xs disabled:opacity-50">{busy?'در حال تأیید…':'تأیید اتصال این مشتری'}</button>
        </div>}
      </div>:<>
        <div className="bg-crm-success-soft text-crm-success p-3 rounded-lg text-xs">آخرین دریافت مشتری: {date(data.readAt)} · کد {fmt(data.customer?.code)}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="p-3 rounded-lg border"><div className="text-xs text-crm-g500">اعتبار باقیمانده (Remainder)</div><strong>{fmt(data.customer?.remainder)}</strong></div>
          <div className="p-3 rounded-lg border"><div className="text-xs text-crm-g500">اعتبار گزارش‌شده (CreditRemainder)</div><strong>{fmt(data.customer?.creditRemainder)}</strong></div>
        </div>
        <p className="text-xs text-crm-g500">این فیلدهای منبع به معنای بدهی قطعی یا تأیید اعتبار فروش نیستند.</p>
        {([[data.quotations,'پیش‌فاکتورهای سپیدیار'],[data.invoices,'فاکتورهای سپیدیار']] as const).map(([docs,title])=><div key={title} className="space-y-2">
          <h3 className="font-semibold text-sm">{title}</h3>
          {docs.status!=='recent'?<p className="text-xs text-crm-g500">{docs.status==='not_selected'?'منبع انتخاب نشده است.':'دریافت تازه در دسترس نیست.'}</p>:<>
            <p className="text-xs text-crm-g500">آخرین دریافت: {date(docs.readAt)}</p>
            <div className="overflow-x-auto"><table className="w-full text-right text-xs whitespace-nowrap">
              <thead className="bg-crm-g50"><tr>{['شماره','تاریخ سند','شناسه ارز','مبلغ','خالص'].map(c=><th key={c} className="p-2">{c}</th>)}</tr></thead>
              <tbody>{docs.sourceRecords.map((record,i)=><tr key={offset+i} className="border-b border-crm-g100">{['documentNumber','date','currencyId','amount','netAmount'].map(k=><td key={k} className="p-2">{fmt(record[k])}</td>)}</tr>)}</tbody>
            </table></div>
            {!docs.sourceRecords.length&&<p className="text-xs text-crm-g500">سندی در این صفحه یافت نشد.</p>}
          </>}
        </div>)}
        <div className="flex items-center justify-between text-xs">
          <button className="rounded border px-3 py-2 disabled:opacity-40" type="button" disabled={!offset} onClick={()=>{setData(null);setOffset(n=>Math.max(0,n-20));}}>قبلی</button>
          <span>صفحه {(offset/20+1).toLocaleString('fa-IR')}</span>
          <button className="rounded border px-3 py-2 disabled:opacity-40" type="button" disabled={!(data.invoices.hasMore||data.quotations.hasMore)||offset>=100000} onClick={()=>{setData(null);setOffset(n=>n+20);}}>بعدی</button>
        </div>
      </>}
  </section>;
}
