import React,{useCallback,useEffect,useState} from 'react';
import {AlertCircle,CalendarClock,CheckCircle2,Clock3,Eye,FileText,Loader2,RefreshCw,Send,UserRound} from 'lucide-react';
import {crmApi} from '../services/crmApi';
import {toPersianDigits} from '../utils/persian';

type QueueRow=Record<string,any>;
const statusLabels:Record<string,string>={
  unmatched:'مشتری تطبیق نشده',
  closed_in_sepidar:'بسته‌شده در سپیدار',
  needs_review:'جدید؛ نیازمند بررسی',
  ready_to_send:'آماده ارسال به پنل',
  sent:'ارسال‌شده به پنل',
  viewed:'مشاهده‌شده توسط مشتری',
  approved:'تأییدشده توسط مشتری',
  rejected:'ردشده توسط مشتری',
  revision_requested:'درخواست اصلاح',
  historical:'سابقه تاریخی',
  historical_unmatched:'سابقه تاریخی؛ بدون تطبیق',
};
const statusStyles:Record<string,string>={
  unmatched:'bg-rose-50 text-rose-700 border-rose-200',
  closed_in_sepidar:'bg-slate-100 text-slate-600 border-slate-200',
  needs_review:'bg-amber-50 text-amber-800 border-amber-200',
  ready_to_send:'bg-sky-50 text-sky-700 border-sky-200',
  sent:'bg-violet-50 text-violet-700 border-violet-200',
  viewed:'bg-indigo-50 text-indigo-700 border-indigo-200',
  approved:'bg-emerald-50 text-emerald-700 border-emerald-200',
  rejected:'bg-rose-50 text-rose-700 border-rose-200',
  revision_requested:'bg-orange-50 text-orange-800 border-orange-200',
};
const dateFa=(value:unknown)=>{
  if(!value)return '—';
  const raw=String(value);
  if(/^(13|14)\d{2}[-/]\d{1,2}[-/]\d{1,2}/.test(raw))return toPersianDigits(raw);
  const date=new Date(raw);
  return Number.isNaN(date.getTime())?toPersianDigits(raw):date.toLocaleDateString('fa-IR');
};

export default function SepidarProformaQueueView({onShowToast,onOpenDossier}:{onShowToast:(message:string,type?:'success'|'error')=>void;onOpenDossier:(contactId:string)=>void}){
  const [rows,setRows]=useState<QueueRow[]>([]);
  const [stats,setStats]=useState({needsReview:0,readyToSend:0,unmatched:0,revisionRequested:0});
  const [status,setStatus]=useState('');
  const [page,setPage]=useState(1);
  const [total,setTotal]=useState(0);
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [busyId,setBusyId]=useState<string|null>(null);
  const [error,setError]=useState('');

  const load=useCallback(async(silent=false)=>{
    if(silent)setRefreshing(true);else setLoading(true);
    try{
      const result=await crmApi.sepidarProformaQueue(page,status);
      setRows(result.data||[]);
      setTotal(result.total||0);
      setStats(result.stats||{needsReview:0,readyToSend:0,unmatched:0,revisionRequested:0});
      setError('');
    }catch(err:any){
      setError(err?.message||'دریافت صف پیش‌فاکتورها ناموفق بود.');
    }finally{
      setLoading(false);setRefreshing(false);
    }
  },[page,status]);

  useEffect(()=>{
    void load();
    const timer=setInterval(()=>void load(true),15000);
    return()=>clearInterval(timer);
  },[load]);

  const act=async(row:QueueRow,action:'ready'|'send')=>{
    const id=String(row.external_document_id||'');
    if(!id||busyId)return;
    setBusyId(id);
    try{
      if(action==='ready')await crmApi.markSepidarProformaReady(id);
      else await crmApi.sendSepidarProformaToPortal(id);
      onShowToast(action==='ready'?'پیش‌فاکتور بررسی و برای ارسال آماده شد.':'پیش‌فاکتور در پنل مشتری منتشر شد.');
      await load(true);
    }catch(err:any){
      onShowToast(err?.message||'عملیات انجام نشد. وضعیت سند را دوباره بررسی کنید.','error');
    }finally{setBusyId(null);}
  };

  return <div className="flex-1 bg-slate-50 p-4 md:p-6 space-y-5" dir="rtl">
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold text-slate-900">صف ارسال پیش‌فاکتورهای سپیدار</h1>
        <p className="text-xs text-slate-500 mt-1">اسناد صادرشده توسط حسابداری؛ جدا از درخواست‌های پیش‌فاکتور مشتریان سایت</p>
      </div>
      <button type="button" onClick={()=>void load(true)} disabled={refreshing} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
        <RefreshCw className={`w-4 h-4 ${refreshing?'animate-spin':''}`}/> بروزرسانی صف
      </button>
    </div>

    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
      {[
        {value:'needs_review',label:'نیازمند بررسی',count:stats.needsReview,Icon:CalendarClock,tone:'text-amber-800 bg-amber-50'},
        {value:'ready_to_send',label:'آماده ارسال',count:stats.readyToSend,Icon:Send,tone:'text-emerald-800 bg-emerald-50'},
        {value:'unmatched',label:'مشتری نیازمند تطبیق',count:stats.unmatched,Icon:UserRound,tone:'text-rose-800 bg-rose-50'},
        {value:'revision_requested',label:'درخواست اصلاح',count:stats.revisionRequested,Icon:AlertCircle,tone:'text-orange-800 bg-orange-50'},
      ].map(({value,label,count,Icon,tone})=><button type="button" key={value} aria-pressed={status===value} onClick={()=>{setStatus(value);setPage(1);}}
        className={`rounded-xl border bg-white p-3 sm:p-4 text-right transition-colors hover:border-orange-300 ${status===value?'border-[#E56B1E] ring-1 ring-orange-200':'border-slate-200'}`}>
        <span className={`mb-3 inline-flex h-9 w-9 items-center justify-center rounded-lg ${tone}`}><Icon className="w-5 h-5"/></span>
        <div className="text-sm font-medium text-slate-600">{label}</div><div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{toPersianDigits(count)}</div>
      </button>)}
    </div>

    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-center gap-2"><label className="text-sm font-semibold text-slate-700" htmlFor="sepidar-queue-status">وضعیت</label>
      <select id="sepidar-queue-status" value={status} onChange={event=>{setStatus(event.target.value);setPage(1);}} className="min-h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800">
        {[
          {value:'',label:'موارد نیازمند اقدام'},{value:'all',label:'همه سوابق'},
          ...Object.entries(statusLabels).map(([value,label])=>({value,label})),
        ].map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
      </select></div>
      <div className="text-sm text-slate-500 tabular-nums">{toPersianDigits(total)} سند</div>
    </div>

    {error&&<div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 flex items-center gap-2"><AlertCircle className="w-4 h-4 shrink-0"/>{error}</div>}
    {loading?<div className="rounded-xl border bg-white p-10 text-center text-xs text-slate-500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2"/>در حال دریافت صف اسناد…</div>:
      rows.length===0?<div className="rounded-xl border border-slate-200 bg-white p-10 text-center"><CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2"/><div className="text-sm font-bold text-slate-700">موردی در این فیلتر وجود ندارد</div><div className="text-xs text-slate-400 mt-1">با دریافت پیش‌فاکتور جدید از سپیدار، موارد قابل اقدام در این صف نمایش داده می‌شوند.</div></div>:
      <div className="space-y-3">
        {rows.map(row=>{
          const id=String(row.external_document_id);
          const customer=String(row.crm_company_name||row.crm_customer_name||row.customer_name||'مشتری تطبیق‌نشده');
          const currentBusy=busyId===id;
          return <article key={id} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <FileText className="w-4 h-4 text-[#E56B1E]"/>
                  <h2 className="text-base font-bold text-slate-900">پیش‌فاکتور سپیدار #{toPersianDigits(row.document_number||id)}</h2>
                  <span className={`rounded-full border px-2 py-1 text-[10px] font-bold ${statusStyles[row.status]||'bg-slate-50 text-slate-600 border-slate-200'}`}>{statusLabels[row.status]||row.status}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1"><UserRound className="w-3.5 h-3.5"/>{customer}</span>
                  <span className="inline-flex items-center gap-1"><CalendarClock className="w-3.5 h-3.5"/>{dateFa(row.document_date)}</span>
                  <span>{toPersianDigits(row.item_count||0)} قلم کالا</span>
                </div>
              </div>
              <div className="text-left shrink-0">
                <div className="text-lg font-bold text-slate-900 tabular-nums">{(row.net_price ?? row.price) != null ? new Intl.NumberFormat('fa-IR').format(Number(row.net_price ?? row.price)) : '—'}</div>
                <div className="text-xs text-slate-500">{row.currency_title||'واحد پول سپیدار'}</div>
              </div>
            </div>
            {row.contact_id&&<button type="button" onClick={()=>onOpenDossier(String(row.contact_id))} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Eye className="h-4 w-4"/>مشاهده اسناد پرونده مشتری</button>}
            {row.customer_note&&<div className="rounded-lg border border-orange-100 bg-orange-50 p-3 text-xs leading-6 text-orange-900"><b>توضیح مشتری:</b> {String(row.customer_note)}</div>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <span className="text-[10px] text-slate-400 inline-flex items-center gap-1">
                {row.status==='sent'?<Send className="w-3.5 h-3.5"/>:row.status==='viewed'?<Eye className="w-3.5 h-3.5"/>:<Clock3 className="w-3.5 h-3.5"/>}
                {row.sent_at?('ارسال: '+dateFa(row.sent_at)):row.reviewed_at?('بررسی: '+dateFa(row.reviewed_at)):(['needs_review','ready_to_send','unmatched','revision_requested'].includes(row.status)?'در انتظار اقدام کارشناس فروش':'زمان اقدام ثبت نشده')}
              </span>
              {row.status==='needs_review'&&row.closed!==true&&<button type="button" disabled={Boolean(busyId)} onClick={()=>void act(row,'ready')} className="rounded-lg bg-[#E56B1E] px-4 py-2 text-xs font-bold text-white hover:bg-orange-700 disabled:opacity-50">{currentBusy?'در حال ثبت…':'بررسی و آماده‌سازی ارسال'}</button>}
              {row.status==='ready_to_send'&&row.closed!==true&&<button type="button" disabled={Boolean(busyId)} onClick={()=>void act(row,'send')} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-2">{currentBusy?'در حال ارسال…':<><Send className="w-3.5 h-3.5"/> ارسال به پنل مشتری</>}</button>}
              {row.status==='unmatched'&&<span className="text-xs text-rose-700 font-semibold">ابتدا شناسه مشتری باید به‌صورت قطعی تطبیق داده شود.</span>}
              {row.closed===true&&<span className="text-xs text-slate-600 font-semibold">این سند در سپیدار بسته شده و قابل ارسال به مشتری نیست.</span>}
            </div>
          </article>;
        })}
      </div>}
    {!loading&&total>50&&<div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <button type="button" disabled={page<=1} onClick={()=>setPage(value=>Math.max(1,value-1))} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40">صفحه قبل</button>
      <span className="text-[11px] text-slate-500">صفحه {toPersianDigits(page)} · {toPersianDigits(total)} سند</span>
      <button type="button" disabled={page*50>=total} onClick={()=>setPage(value=>value+1)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40">صفحه بعد</button>
    </div>}
  </div>;
}
