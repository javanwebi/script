import {useEffect,useMemo,useState} from 'react';
import {crmApi} from '../services/crmApi';

const labels:Record<string,string>={itemId:'شناسه سپیدار',code:'کد کالا',title:'نام کالا',unitId:'شناسه واحد',active:'فعال'};
const cell=(value:unknown)=>typeof value==='boolean'?(value?'بله':'خیر'):typeof value==='number'?value.toLocaleString('fa-IR',{maximumFractionDigits:8}):typeof value==='string'&&value?value:'—';

export default function SepidarProductsPanel(){
  const [offset,setOffset]=useState(0);
  const [data,setData]=useState<{status:string;readAt:string|null;total:number;records:Record<string,unknown>[];hasMore:boolean;offset:number}|null>(null);
  const [error,setError]=useState('');
  const [revision,setRevision]=useState(0);
  const [query,setQuery]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setData(null);setError('');
    crmApi.sepidarProductsPage(offset,controller.signal).then(result=>{
      if(!controller.signal.aborted)setData(result.data);
    }).catch(()=>{
      if(!controller.signal.aborted)setError('خواندن اطلاعات کالاهای سپیدار از CRM ممکن نشد یا مجوز لازم وجود ندارد.');
    });
    return()=>controller.abort();
  },[offset,revision]);
  const filtered=useMemo(()=>{
    const q=query.trim().toLocaleLowerCase();
    return !q?(data?.records??[]):(data?.records??[]).filter(row=>Object.values(row).some(value=>String(value??'').toLocaleLowerCase().includes(q)));
  },[data,query]);
  const columns=Object.keys(data?.records[0]??{itemId:'',code:'',title:'',unitId:'',active:''});
  return <section className="rounded-xl border border-crm-g200 bg-white p-4 space-y-3" dir="rtl">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-sm font-bold text-crm-g900">کالاهای خوانده‌شده از سپیدیار</h2>
        <p className="mt-1 text-xs text-crm-g500">نمایش فقط‌خواندنی از Snapshot انتخاب‌شده؛ بدون تغییر اطلاعات محلی CRM یا ارسال به سپیدیار</p></div>
      <button type="button" onClick={()=>setRevision(n=>n+1)} className="rounded-md border border-crm-g200 px-3 py-2 text-xs">بازخوانی</button>
    </div>
    {!data&&!error&&<p role="status" className="text-xs text-crm-g500">در حال خواندن Snapshot کالاها…</p>}
    {error&&<p role="status" className="rounded-lg bg-crm-warning-soft p-3 text-xs text-crm-warning">{error}</p>}
    {data&&<>
      <div role="status" className={'rounded-lg p-3 text-xs '+(data.status==='recent'?'bg-crm-success-soft text-crm-success':'bg-crm-warning-soft text-crm-warning')}>
        {data.status==='recent'?'داده تازه و ذخیره‌شده در CRM':data.status==='not_selected'?'منبع کالاها در تنظیمات سپیدیار انتخاب نشده است.':data.status==='pending'?'در انتظار اولین دریافت خودکار از سپیدیار':data.status==='disabled'?'همگام‌سازی سپیدیار فعال نیست.':'Snapshot قدیمی یا غیرقابل اتکا است.'}
        {data.readAt&&' · '+new Date(data.readAt).toLocaleString('fa-IR')}
        {' · '+data.total.toLocaleString('fa-IR')+' رکورد'}
      </div>
      {data.status!=='not_selected'&&data.status!=='disabled'&&data.status!=='pending'&&<>
        <input aria-label="جست‌وجو در کالاهای سپیدار" value={query} onChange={e=>setQuery(e.target.value)} placeholder="جست‌وجو در کد یا نام کالا" className="w-full rounded-md border border-crm-g200 px-3 py-2 text-sm"/>
        <div className="overflow-x-auto"><table className="w-full text-right text-xs whitespace-nowrap"><thead className="bg-crm-g50"><tr>{columns.map(key=><th key={key} className="p-2 font-semibold">{labels[key]??key}</th>)}</tr></thead><tbody>
          {filtered.map((row,index)=><tr key={String(row.itemId??offset+index)} className="border-b border-crm-g100">{columns.map(key=><td key={key} className="p-2">{cell(row[key])}</td>)}</tr>)}
        </tbody></table>{!filtered.length&&<p className="p-3 text-xs text-crm-g500">رکوردی در این صفحه پیدا نشد.</p>}</div>
        <div className="flex items-center justify-between text-xs"><button type="button" disabled={!offset} onClick={()=>setOffset(n=>Math.max(0,n-50))} className="rounded border px-3 py-2 disabled:opacity-40">۵۰ رکورد قبلی</button><span>صفحه {Math.floor(offset/50+1).toLocaleString('fa-IR')}</span><button type="button" disabled={!data.hasMore} onClick={()=>setOffset(n=>n+50)} className="rounded border px-3 py-2 disabled:opacity-40">۵۰ رکورد بعدی</button></div>
      </>}
    </>}
  </section>;
}
