import {useCallback,useEffect,useState} from 'react';
import {FileText,LoaderCircle,RefreshCw,ChevronDown,ChevronUp,Package} from 'lucide-react';
import {toPersianDigits} from '../../utils/formatters';

type SalesDocument={
  id:string;externalDocumentId:string;resource:'quotations'|'invoices'|'returnedInvoices';resourceLabel:string;deliveryStatus?:string|null;
  documentNumber:string;documentDate:string;customerName?:string|null;
  amount?:number|null;baseAmount?:number|null;discount?:number|null;addition?:number|null;tax?:number|null;duty?:number|null;
  currencyTitle?:string|null;closed:boolean;
  items:Array<{id:string;code?:string;title:string;quantity:number;unit?:string;unitPrice?:number|null;amount?:number|null}>;
};
const money=(value?:number|null)=>value===null||value===undefined?'—':new Intl.NumberFormat('fa-IR').format(value);
const dateLabel=(value?:string|null)=>{
  if(!value)return 'ثبت نشده';
  const date=new Date(value);
  return Number.isNaN(date.getTime())?value:date.toLocaleDateString('fa-IR');
};

export function SepidarSalesDocuments(){
  const [records,setRecords]=useState<SalesDocument[]>([]);
  const [total,setTotal]=useState(0);
  const [page,setPage]=useState(1);
  const [hasMore,setHasMore]=useState(false);
  const [sourceStatus,setSourceStatus]=useState<'ok'|'not_configured'|'not_linked'|'identity_unverified'|'unknown'>('unknown');
  const [loading,setLoading]=useState(true);
  const [loadingMore,setLoadingMore]=useState(false);
  const [error,setError]=useState('');
  const [expanded,setExpanded]=useState<string|null>(null);

  const load=useCallback(async()=>{
    setLoading(true);
    try{
      const response=await fetch('/api/portal?view=sepidar-sales-documents&page=1&pageSize=50',{method:'GET',credentials:'same-origin',cache:'no-store'});
      const data=await response.json().catch(()=>null);
      if(!response.ok||!data?.success)throw new Error(data?.code||'دریافت فاکتورها و برگشتی‌های رسمی موقتاً در دسترس نیست.');
      setRecords(Array.isArray(data.records)?data.records:[]);
      setTotal(Number(data.total||0));setPage(1);setHasMore(data.hasMore===true);setSourceStatus(data.status||'unknown');setError('');
    }catch(err:any){setError(err?.message||'دریافت اسناد رسمی انجام نشد.');}
    finally{setLoading(false);}
  },[]);

  const loadMore=async()=>{
    if(loadingMore||!hasMore)return;
    const next=page+1;setLoadingMore(true);
    try{
      const response=await fetch('/api/portal?view=sepidar-sales-documents&page='+next+'&pageSize=50',{method:'GET',credentials:'same-origin',cache:'no-store'});
      const data=await response.json().catch(()=>null);
      if(!response.ok||!data?.success)throw new Error(data?.code||'دریافت ادامه اسناد انجام نشد.');
      const incoming=Array.isArray(data.records)?data.records:[];
      setRecords(current=>{
        const seen=new Set(current.map(row=>row.id));
        return [...current,...incoming.filter((row:SalesDocument)=>!seen.has(row.id))];
      });
      setTotal(Number(data.total||0));setPage(next);setHasMore(data.hasMore===true);setError('');
    }catch(err:any){setError(err?.message||'دریافت ادامه اسناد انجام نشد.');}
    finally{setLoadingMore(false);}
  };

  useEffect(()=>{void load();},[load]);

  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5" dir="rtl" aria-label="سوابق اسناد حسابداری سپیدار">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-slate-700"/><h3 className="text-sm font-black text-slate-900">سوابق اسناد حسابداری سپیدار</h3></div>
        <p className="mt-1 text-[11px] leading-5 text-slate-500">پیش‌فاکتورهای تاریخیِ منتشرنشده، فاکتورها و برگشتی‌ها؛ فقط‌خواندنی و متصل به شناسه یکتای مشتری. پیش‌فاکتورهای منتشرشده برای تصمیم مشتری در بخش جداگانه نمایش داده می‌شوند. PDF رسمی از اتصال فعلی قابل دریافت نیست.</p>
      </div>
      <button type="button" onClick={()=>void load()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5"/>بروزرسانی</button>
    </div>
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
    {loading?<div className="py-6 text-center text-xs text-slate-500"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin"/>در حال دریافت اسناد رسمی…</div>:
      !error&&sourceStatus!=='ok'?<div className="rounded-xl bg-amber-50 p-5 text-center text-xs leading-6 text-amber-800"><Package className="mx-auto mb-2 h-5 w-5 text-amber-600"/>{sourceStatus==='not_linked'?'پرونده مشتری هنوز به حساب یکتای سپیدار متصل نشده است.':sourceStatus==='identity_unverified'?'پیوند مشتری سپیدار مبهم است؛ تا بررسی و رفع مغایرت، اسناد نمایش داده نمی‌شوند.':sourceStatus==='not_configured'?'اتصال اسناد سپیدار برای این حساب هنوز پیکربندی نشده است.':'وضعیت اتصال اسناد سپیدار مشخص نیست.'}</div>:
      records.length===0?<div className="rounded-xl bg-slate-50 p-5 text-center text-xs text-slate-500"><Package className="mx-auto mb-2 h-5 w-5 text-slate-400"/>هنوز فاکتور یا فاکتور برگشتی رسمی برای این حساب در سپیدار ثبت نشده است.</div>:
      <div className="space-y-3">
        <div className="text-[11px] text-slate-500">نمایش {toPersianDigits(records.length)} از {toPersianDigits(total)} سند رسمی</div>
        {records.map(doc=><article key={doc.id} className="overflow-hidden rounded-xl border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 sm:p-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <bdi dir="auto" className="text-sm font-black text-slate-900">{doc.resourceLabel} شماره {toPersianDigits(doc.documentNumber)}</bdi>
                {doc.closed&&<span className="rounded-full bg-slate-200 px-2 py-1 text-[10px] font-bold text-slate-600">بسته در سپیدار</span>}
                {doc.resource==='quotations'&&<span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600">سابقه تاریخی؛ بدون امکان تأیید</span>}
              </div>
              <div className="text-[10px] text-slate-500">تاریخ سند: {dateLabel(doc.documentDate)} · {toPersianDigits(doc.items.length)} قلم</div>
            </div>
            <div className="flex items-center gap-2">
              <strong className="text-sm font-black text-slate-900 tabular-nums">{money(doc.amount)} <small className="text-[10px] font-medium text-slate-500">{doc.currencyTitle||'واحد پول سپیدار'}</small></strong>
              <button type="button" onClick={()=>setExpanded(expanded===doc.id?null:doc.id)} aria-expanded={expanded===doc.id} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-bold text-slate-700 hover:bg-slate-50">{expanded===doc.id?'بستن':'جزئیات'}{expanded===doc.id?<ChevronUp className="h-3.5 w-3.5"/>:<ChevronDown className="h-3.5 w-3.5"/>}</button>
            </div>
          </div>
          {expanded===doc.id&&<div className="space-y-3 p-3 sm:p-4">
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
              {[{label:'مبلغ پایه',value:doc.baseAmount},{label:'تخفیف',value:doc.discount},{label:'اضافه',value:doc.addition},{label:'مالیات',value:doc.tax},{label:'عوارض',value:doc.duty}].filter(item=>item.value!==null&&item.value!==undefined).map(item=><div key={item.label}><div className="text-[10px] text-slate-500">{item.label}</div><div className="text-xs font-bold text-slate-700 tabular-nums">{money(item.value)}</div></div>)}
            </div>
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-100">
              {doc.items.map(item=><div key={item.id} className="flex items-start justify-between gap-3 p-3 text-xs">
                <div className="min-w-0"><div className="font-bold text-slate-800">{item.title}</div><div className="mt-1 text-[10px] text-slate-500">{item.code||'—'} · {toPersianDigits(item.quantity)} {item.unit||'عدد'}</div></div>
                <div className="shrink-0 text-left font-semibold text-slate-700 tabular-nums">{money(item.amount)}</div>
              </div>)}
            </div>
          </div>}
        </article>)}
        {hasMore&&<button type="button" onClick={()=>void loadMore()} disabled={loadingMore} className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{loadingMore?<LoaderCircle className="h-4 w-4 animate-spin"/>:'نمایش اسناد بیشتر'}</button>}
      </div>}
  </section>;
}
