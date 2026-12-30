import React,{useCallback,useEffect,useState} from 'react';
import {CheckCircle2,Clock3,Eye,FileText,LoaderCircle,RefreshCw} from 'lucide-react';
import {portalRequest} from '../../services/portalRepository';
import {toPersianDigits} from '../../utils/formatters';

type PublishedDocument={
  id:string;externalDocumentId:string;documentNumber:string;issueDate?:string|null;expirationDate?:string|null;
  status:string;amount?:number|null;baseAmount?:number|null;discount?:number|null;addition?:number|null;tax?:number|null;duty?:number|null;currencyRef?:number|string|null;currencyTitle?:string|null;note?:string|null;
  items:Array<{id:string;code?:string;title:string;quantity:number;unit?:string;unitPrice?:number|null;amount?:number|null}>;
};
const statusLabels:Record<string,string>={
  sent:'ارسال‌شده برای بررسی شما',viewed:'مشاهده‌شده',approved:'تأییدشده توسط شما',
  rejected:'ردشده توسط شما',revision_requested:'درخواست اصلاح ثبت شده',
};
const dateLabel=(value?:string|null)=>{
  if(!value)return 'ثبت نشده';
  const date=new Date(value);
  return Number.isNaN(date.getTime())?value:date.toLocaleDateString('fa-IR');
};
const money=(value?:number|null)=>value===null||value===undefined?'—':new Intl.NumberFormat('fa-IR').format(value);

export function SepidarPublishedProformas(){
  const [records,setRecords]=useState<PublishedDocument[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [busyId,setBusyId]=useState<string|null>(null);
  const [expandedId,setExpandedId]=useState<string|null>(null);
  const [revisionId,setRevisionId]=useState<string|null>(null);
  const [note,setNote]=useState('');

  const load=useCallback(async()=>{
    try{
      const response=await fetch('/api/portal?view=sepidar-proformas',{method:'GET',credentials:'same-origin',cache:'no-store'});
      const data=await response.json().catch(()=>null);
      if(!response.ok||!data?.success)throw new Error(data?.code||'دریافت پیش‌فاکتورهای رسمی موقتاً در دسترس نیست.');
      setRecords(Array.isArray(data.records)?data.records:[]);
      setError('');
    }catch(err:any){
      setError(err?.message||'دریافت پیش‌فاکتورهای رسمی انجام نشد.');
    }finally{setLoading(false);}
  },[]);

  useEffect(()=>{
    void load();
    const timer=setInterval(()=>void load(),30000);
    return()=>clearInterval(timer);
  },[load]);

  const openDocument=async(doc:PublishedDocument)=>{
    if(expandedId===doc.externalDocumentId){setExpandedId(null);return;}
    setExpandedId(doc.externalDocumentId);
    if(doc.status==='sent'){
      try{
        await portalRequest({action:'sepidar_proforma_viewed',externalDocumentId:doc.externalDocumentId});
        await load();
      }catch(err:any){
        setError(err?.message||'ثبت مشاهده پیش‌فاکتور انجام نشد.');
      }
    }
  };

  const decide=async(doc:PublishedDocument,decision:'approve'|'reject'|'revise')=>{
    if(busyId)return;
    if(decision==='revise'&&!note.trim())return;
    setBusyId(doc.externalDocumentId);
    try{
      await portalRequest({action:'sepidar_proforma_action',externalDocumentId:doc.externalDocumentId,decision,note:decision==='revise'?note.trim():''});
      setRevisionId(null);setNote('');
      await load();
    }catch(err:any){
      setError(err?.message||'ثبت پاسخ شما انجام نشد. دوباره تلاش کنید.');
    }finally{setBusyId(null);}
  };

  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" dir="rtl" aria-label="پیش‌فاکتورهای رسمی صادرشده در سپیدار">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-[#B94E0E]"/><h3 className="text-base font-bold text-slate-900">پیش‌فاکتورهای رسمی حسابداری</h3></div>
        <p className="mt-1 text-xs leading-6 text-slate-500">این اسناد مستقیماً از سپیدار صادر شده‌اند و با درخواست پیش‌فاکتور ثبت‌شده در سایت متفاوت هستند.</p>
      </div>
      <button type="button" onClick={()=>void load()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-50"><RefreshCw className="h-3.5 w-3.5"/>بروزرسانی</button>
    </div>
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
    {loading?<div className="py-6 text-center text-xs text-slate-500"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin"/>در حال دریافت اسناد…</div>:
      records.length===0?<div className="rounded-xl bg-slate-50 p-5 text-center text-xs text-slate-500"><Clock3 className="mx-auto mb-2 h-5 w-5 text-slate-400"/>هنوز پیش‌فاکتور رسمی از طرف حسابداری برای پنل شما ارسال نشده است.</div>:
      <div className="space-y-3">
        {records.map(doc=><article key={doc.id} className="overflow-hidden rounded-xl border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 sm:p-5">
            <div className="space-y-1">
              <bdi dir="auto" className="block text-base font-bold text-slate-900">پیش‌فاکتور شماره {toPersianDigits(doc.documentNumber)}</bdi>
              <div className="text-xs text-slate-500">تاریخ صدور: {dateLabel(doc.issueDate)} · اعتبار تا: {dateLabel(doc.expirationDate)}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-left"><div className="text-base font-bold text-slate-900 tabular-nums">{money(doc.amount)}</div><div className="text-xs text-slate-500">{doc.currencyTitle||'واحد پول سپیدار'}</div></div>
              <span className={`rounded-full border px-3 py-1.5 text-xs font-bold ${doc.status==='approved'?'border-emerald-200 bg-emerald-50 text-emerald-800':doc.status==='rejected'?'border-rose-200 bg-rose-50 text-rose-800':['sent','viewed','revision_requested'].includes(doc.status)?'border-orange-200 bg-orange-50 text-orange-800':'border-slate-200 bg-slate-50 text-slate-700'}`}>{statusLabels[doc.status]||'وضعیت ثبت‌شده'}</span>
              <button type="button" onClick={()=>void openDocument(doc)} className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2.5 text-xs font-bold text-orange-800 hover:bg-orange-100">
                <Eye className="h-3.5 w-3.5"/>{expandedId===doc.externalDocumentId?'بستن':'مشاهده جزئیات'}
              </button>
            </div>
          </div>
          {expandedId===doc.externalDocumentId&&<div className="space-y-4 border-t border-slate-200 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">مبلغ نهایی</span>
              <strong className="text-base font-black text-slate-900 tabular-nums">{money(doc.amount)} <small className="text-[10px] font-medium text-slate-500">{doc.currencyTitle||'واحد پول سپیدار'}</small></strong>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3">
              {[
                {label:'مبلغ پایه',value:doc.baseAmount},
                {label:'تخفیف',value:doc.discount},
                {label:'اضافه',value:doc.addition},
                {label:'مالیات',value:doc.tax},
                {label:'عوارض',value:doc.duty},
              ].filter(item=>item.value!==null&&item.value!==undefined).map(item=><div key={item.label} className="space-y-1">
                <div className="text-[10px] text-slate-500">{item.label}</div>
                <div className="text-xs font-bold text-slate-700 tabular-nums">{money(item.value)}</div>
              </div>)}
            </div>
            {doc.note&&<p className="text-xs leading-6 text-slate-600">{doc.note}</p>}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-[420px] w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-600"><tr>{['کالا / کد','تعداد','قیمت واحد','مبلغ ردیف'].map(label=><th key={label} scope="col" className="px-3 py-3 whitespace-nowrap">{label}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">{doc.items.map(item=><tr key={item.id}>
                  <td className="px-3 py-3"><div className="font-semibold text-slate-800">{item.title}</div><bdi className="text-slate-500">{item.code||'—'}</bdi></td>
                  <td className="px-3 py-3 whitespace-nowrap">{toPersianDigits(item.quantity)} {item.unit||''}</td>
                  <td className="px-3 py-3 whitespace-nowrap tabular-nums">{money(item.unitPrice)}</td>
                  <td className="px-3 py-3 whitespace-nowrap font-bold tabular-nums">{money(item.amount)}</td>
                </tr>)}</tbody>
              </table>
              {doc.items.length===0&&<p className="p-3 text-xs text-slate-500">ریز اقلام در دسترس نیست.</p>}
            </div>
            <p className="text-xs text-slate-500">فایل PDF اصلی سپیدار هنوز در دسترس نیست.</p>
            {['sent','viewed'].includes(doc.status)&&<div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <button type="button" disabled={busyId===doc.externalDocumentId} onClick={()=>void decide(doc,'approve')} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50"><CheckCircle2 className="h-3.5 w-3.5"/>تأیید پیش‌فاکتور</button>
              <button type="button" disabled={busyId===doc.externalDocumentId} onClick={()=>{setRevisionId(revisionId===doc.externalDocumentId?null:doc.externalDocumentId);setNote('');}} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-800">درخواست اصلاح</button>
              <button type="button" disabled={busyId===doc.externalDocumentId} onClick={()=>void decide(doc,'reject')} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700">رد پیش‌فاکتور</button>
              {busyId===doc.externalDocumentId&&<span className="inline-flex items-center gap-1 text-[10px] text-slate-500"><LoaderCircle className="h-3.5 w-3.5 animate-spin"/>در حال ثبت…</span>}
            </div>}
            {revisionId===doc.externalDocumentId&&<div className="space-y-2 rounded-lg bg-amber-50 p-3">
              <label className="block text-xs font-bold text-amber-900" htmlFor={`sepidar-revision-${doc.externalDocumentId}`}>شرح اصلاح موردنیاز</label>
              <textarea id={`sepidar-revision-${doc.externalDocumentId}`} value={note} onChange={event=>setNote(event.target.value)} rows={3} maxLength={1000} className="w-full rounded-lg border border-amber-200 bg-white p-2 text-xs outline-none focus:border-amber-400" placeholder="مواردی که نیاز به اصلاح دارد…"/>
              <button type="button" disabled={!note.trim()||busyId===doc.externalDocumentId} onClick={()=>void decide(doc,'revise')} className="rounded-lg bg-amber-700 px-4 py-2 text-[11px] font-bold text-white disabled:opacity-50">ثبت درخواست اصلاح</button>
            </div>}
          </div>}
        </article>)}
      </div>}
  </section>;
}
