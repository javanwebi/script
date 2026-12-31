import React,{useEffect,useState} from 'react';
import {crmApi,type SepidarOperationalPage} from '../services/crmApi';

const statusLabels:Record<string,string>={
  disabled:'همگام‌سازی فعال نیست',not_selected:'این منبع انتخاب نشده است',
  pending:'در انتظار دریافت از سپیدار',recent:'آخرین دریافت موفق',stale:'دریافت نامطمئن یا قدیمی',
};
const cell=(value:unknown)=>typeof value==='number'?value.toLocaleString('fa-IR',{maximumFractionDigits:8}):typeof value==='string'&&value?value:'—';
export default function SepidarOperationalPanel({resource}:{resource:'prices'|'stock'}) {
  const [offset,setOffset]=useState(0);
  const [draft,setDraft]=useState('');
  const [itemId,setItemId]=useState('');
  const [page,setPage]=useState<SepidarOperationalPage|null>(null);
  const [error,setError]=useState(false);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    setPage(null);setError(false);
    const refresh=async()=>{
      try{
        const result=await crmApi.sepidarOperationalPage(resource,offset,itemId,controller.signal);
        if(!controller.signal.aborted){setPage(result.data);setError(false);}
      }catch{if(!controller.signal.aborted){setPage(null);setError(true);}}
      finally{if(!controller.signal.aborted)timer=setTimeout(()=>void refresh(),15000);}
    };
    void refresh();
    return()=>{controller.abort();clearTimeout(timer);};
  },[resource,offset,itemId,revision]);
  const stock=resource==='stock';
  const columns=stock?['کالا / شناسه','انبار / شناسه','شناسه رهگیری','مقدار گزارش‌شده']:
    ['کالا / شناسه','واحد','نوع فروش','گروه مشتری','شناسه رهگیری','نرخ ثبت‌شده'];
  return <section className="shrink-0 rounded-xl bg-white border border-crm-g200 p-4 space-y-3" dir="rtl">
    <div className="flex items-start justify-between gap-3 flex-wrap">
      <div>
        <h2 className="text-sm font-bold text-crm-g800">{stock?'موجودی گزارش‌شده سپیدار':'قیمت‌های ثبت‌شده سپیدار'}</h2>
        <p className="text-xs text-crm-g500 mt-1">فقط خواندنی · {stock?'مقدار انبار، نه موجودی قابل رزرو':'نرخ منبع، نه قیمت نهایی فروش'}</p>
      </div>
      <button type="button" className="text-xs border border-crm-g200 rounded-md px-3 py-2" onClick={()=>setRevision(n=>n+1)}>بازخوانی CRM</button>
    </div>
    <div role="status" className={'text-xs rounded-lg p-2 '+(page?.status==='recent'?'bg-crm-success-soft text-crm-success':'bg-crm-warning-soft text-crm-warning')}>
      {error?'دریافت داده ممکن نیست یا دسترسی ندارید.':page?(statusLabels[page.status]??'وضعیت نامشخص'):'در حال خواندن داده…'}
      {page?.readAt&&' · '+new Date(page.readAt).toLocaleString('fa-IR')}
      {page?.status==='stale'&&' · برای تصمیم فروش یا رزرو قابل اتکا نیست.'}
    </div>
    {page&&['recent','stale'].includes(page.status)&&<>
      <form className="flex flex-wrap gap-2 items-center" onSubmit={e=>{e.preventDefault();setOffset(0);setItemId(draft.replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))));}}>
        <input aria-label="شناسه کالا در سپیدار" placeholder="شناسه کالا در سپیدار" value={draft} maxLength={15} inputMode="numeric"
          onChange={e=>setDraft(e.target.value.replace(/[^0-9۰-۹٠-٩]/g,''))} className="min-w-0 flex-1 border border-crm-g200 rounded-md px-3 py-2 text-sm"/>
        <button className="px-3 py-2 text-xs bg-[#E56B1E] text-white rounded-md" type="submit">جستجو</button>
        {itemId&&<button type="button" className="text-xs text-crm-g600" onClick={()=>{setDraft('');setItemId('');setOffset(0);}}>پاک کردن فیلتر</button>}
      </form>
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs whitespace-nowrap">
          <thead className="bg-crm-g50 text-crm-g600"><tr>{columns.map(c=><th key={c} className="p-2 font-semibold">{c}</th>)}</tr></thead>
          <tbody>{page.sourceRecords.map((record,i)=><tr key={offset+i} className="border-b border-crm-g100">
            <td className="p-2">{cell(record.productLabel)} <span className="text-crm-g500">#{cell(record.itemId)}</span></td>
            {stock?<><td className="p-2">{cell(record.warehouseLabel)} #{cell(record.warehouseId)}</td><td className="p-2">{cell(record.tracingId)}</td><td className="p-2 font-semibold">{cell(record.quantity)}</td></>:
              <><td className="p-2">{cell(record.unitId)}</td><td className="p-2">{cell(record.saleTypeId)}</td><td className="p-2">{cell(record.customerGroupId)}</td><td className="p-2">{cell(record.tracingId)}</td><td className="p-2 font-semibold">{cell(record.fee)}</td></>}
          </tr>)}</tbody>
        </table>
        {!page.sourceRecords.length&&<p className="p-3 text-xs text-crm-g500">رکوردی برای این فیلتر یافت نشد.</p>}
      </div>
      <div className="flex justify-between items-center text-xs">
        <button type="button" disabled={!offset} onClick={()=>setOffset(n=>Math.max(0,n-20))} className="border rounded-md px-3 py-2 disabled:opacity-40">قبلی</button>
        <span>صفحه {(offset/20+1).toLocaleString('fa-IR')}</span>
        <button type="button" disabled={!page.hasMore||offset>=100000} onClick={()=>setOffset(n=>n+20)} className="border rounded-md px-3 py-2 disabled:opacity-40">بعدی</button>
      </div>
    </>}
  </section>;
}
