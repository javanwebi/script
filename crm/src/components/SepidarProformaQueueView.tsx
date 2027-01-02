import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AlertCircle,CalendarClock,CheckCircle2,Clock3,Eye,FileText,Loader2,RefreshCw,Send,UserRound} from 'lucide-react';
import {crmApi} from '../services/crmApi';
import {documentOriginLabel} from '../../shared/sepidarDocumentWorkspace';
import {toPersianDigits} from '../utils/persian';
import {formatStructuredValue} from '../../shared/structuredValue';

type QueueRow=Record<string,any>;
const stockLabels:Record<string,string>={reserved:'موجودی رزرو شده',shortage:'کسری موجودی؛ ارسال ممنوع',expired:'اعتبار تمام شده',converted:'تبدیل به فاکتور',closed:'بسته شده در سپیدار',unverified:'موجودی یا اعتبار نیازمند بررسی'};
const canSendStock=(row:QueueRow)=>row.stock?.status==='reserved'&&Date.parse(row.stock.expiresAt)>Date.now();
const canSendDocument=(row:QueueRow)=>row.amount_valid===true;
const canSendGrade=(row:QueueRow)=>row.customer_grade_valid===true;
const canPublish=(row:QueueRow)=>canSendStock(row)&&canSendDocument(row)&&canSendGrade(row);
const displayStructured=formatStructuredValue;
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
  unmatched:'bg-crm-danger-soft text-crm-danger border-crm-danger-soft',
  closed_in_sepidar:'bg-crm-g100 text-crm-g600 border-crm-g200',
  needs_review:'bg-crm-warning-soft text-crm-warning border-crm-warning-soft',
  ready_to_send:'bg-crm-info-soft text-crm-info border-crm-info-soft',
  sent:'bg-crm-info-soft text-crm-info border-crm-info-soft',
  viewed:'bg-crm-info-soft text-crm-info border-crm-info-soft',
  approved:'bg-crm-success-soft text-crm-success border-crm-success-soft',
  rejected:'bg-crm-danger-soft text-crm-danger border-crm-danger-soft',
  revision_requested:'bg-crm-brand-soft text-crm-brand-hover border-crm-brand-line',
};
const dateFa=(value:unknown)=>{if(!value)return '—';const raw=String(value);const dateOnly=raw.match(/^(1[34]\d{2})-(\d{2})-(\d{2})$/);if(dateOnly)return toPersianDigits(raw);const parsed=new Date(raw);return Number.isFinite(parsed.getTime())?new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(parsed):'—';};

export default function SepidarProformaQueueView({onShowToast,onOpenDossier,canReview,canViewContacts=false,initialStatus=''}:{initialStatus?:string;canViewContacts?:boolean;canReview:boolean;onShowToast:(message:string,type?:'success'|'error')=>void;onOpenDossier:(contactId:string)=>void}){
  const [rows,setRows]=useState<QueueRow[]>([]);
  const [stats,setStats]=useState({needsReview:0,readyToSend:0,unmatched:0,revisionRequested:0,sent:0,viewed:0,approved:0,rejected:0});
  const [status,setStatus]=useState(initialStatus);
  const [page,setPage]=useState(1);
  const [total,setTotal]=useState(0);
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [busyId,setBusyId]=useState<string|null>(null);
  const [error,setError]=useState('');
  const [configured,setConfigured]=useState(true);
  const [query,setQuery]=useState('');
  const [search,setSearch]=useState('');
  const [confirmId,setConfirmId]=useState<string|null>(null);
  const [detailTarget,setDetailTarget]=useState<{id:string;contactId:string}|null>(null);
  const [detail,setDetail]=useState<QueueRow|null>(null);
  const [detailError,setDetailError]=useState('');
  useEffect(()=>{
    setDetail(null);setDetailError('');
    if(!detailTarget||!canViewContacts)return;
    const ctl=new AbortController();
    crmApi.sepidyarV1CustomerDocuments(detailTarget.contactId,1,1,ctl.signal,{resource:'quotations',documentId:detailTarget.id})
      .then(result=>{if(ctl.signal.aborted)return;const doc=result.data.status==='ok'?result.data.records[0]:null;if(doc)setDetail(doc);else setDetailError('سند در دسترس نیست یا تطبیق مشتری تغییر کرده است.');})
      .catch(()=>{if(!ctl.signal.aborted)setDetailError('دریافت اقلام سند ممکن نشد.');});
    return ()=>ctl.abort();
  },[detailTarget,canViewContacts]);
  useEffect(()=>{setDetailTarget(null);},[page,status,search]);
  const requestRef=useRef<AbortController|null>(null);
  useEffect(()=>{const timer=setTimeout(()=>{setSearch(query.trim());setPage(1);},300);return ()=>clearTimeout(timer);},[query]);

  const load=useCallback(async(silent=false)=>{
    requestRef.current?.abort();
    const controller=new AbortController();requestRef.current=controller;
    if(silent)setRefreshing(true);else setLoading(true);
    try{
      const result=await crmApi.sepidarProformaQueue(page,status,search,controller.signal);
      if(controller.signal.aborted)return;
      setConfigured(result.configured!==false);
      setRows(result.data||[]);
      setTotal(result.total||0);
      setStats(result.stats||{needsReview:0,readyToSend:0,unmatched:0,revisionRequested:0,sent:0,viewed:0,approved:0,rejected:0});
      setError('');
    }catch(err:any){
      if(!controller.signal.aborted)setError(err?.message||'دریافت صف پیش‌فاکتورها ناموفق بود.');
    }finally{
      if(!controller.signal.aborted){setLoading(false);setRefreshing(false);}
    }
  },[page,status,search]);

  useEffect(()=>{
    void load();
    const refresh=()=>void load(true);
    window.addEventListener('crm:sepidyar-resource-updated',refresh);
    window.addEventListener('focus',refresh);
    return()=>{requestRef.current?.abort();window.removeEventListener('crm:sepidyar-resource-updated',refresh);window.removeEventListener('focus',refresh);};
  },[load]);

  const act=async(row:QueueRow,action:'ready'|'send')=>{
    const id=String(row.external_document_id||'');
    if(!canReview||!id||busyId||!row.identity_verified||row.source_missing||row.closed===true||!canPublish(row))return;
    setConfirmId(null);
    setBusyId(id);
    try{
      if(action==='ready')await crmApi.markSepidarProformaReady(id);
      else await crmApi.sendSepidarProformaToPortal(id);
      onShowToast(action==='ready'?'پیش‌فاکتور بررسی و برای ارسال آماده شد.':'پیش‌فاکتور در پنل مشتری منتشر شد.');
      await load(true);
      window.dispatchEvent(new Event('crm:sepidar-queue-updated'));
    }catch(err:any){
      onShowToast(err?.message||'عملیات انجام نشد. وضعیت سند را دوباره بررسی کنید.','error');
    }finally{setBusyId(null);}
  };

  return <div className="crm-workspace-v2 mx-auto" dir="rtl">
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
      <div>
        <h1 className="crm-page-title">صف ارسال پیش‌فاکتورهای سپیدار</h1>
        <p className="text-sm text-crm-g600 mt-1">اسناد رسمی حسابداری برای بررسی و ارسال به مشتری</p>
      </div>
      <button type="button" onClick={()=>void load(true)} disabled={refreshing} className="inline-flex items-center justify-center gap-2 rounded-lg border border-crm-g200 bg-white px-3 py-2 text-xs font-bold text-crm-g700 hover:bg-crm-g100 disabled:opacity-50">
        <RefreshCw className={`w-4 h-4 ${refreshing?'animate-spin':''}`}/> بروزرسانی صف
      </button>
    </div>

    <div className="crm-queue-metrics">
      {[
        { id:'needs_review', label:'نیازمند بررسی', count:stats.needsReview, tone:'text-crm-warning' },
        { id:'ready_to_send', label:'آماده ارسال', count:stats.readyToSend, tone:'text-crm-info' },
        { id:'unmatched', label:'بدون تطبیق مشتری', count:stats.unmatched, tone:'text-crm-danger' },
        { id:'revision_requested', label:'درخواست اصلاح', count:stats.revisionRequested, tone:'text-crm-brand-hover' },
      ].map(item => <button key={item.id} type="button" aria-pressed={status === item.id} onClick={() => {setStatus(item.id);setPage(1);setConfirmId(null);}} className={`crm-queue-kpi ${status === item.id ? 'is-active' : ''}`}>
        <div className="text-[12px] text-crm-g600 font-semibold">{item.label}</div><div className={`text-2xl font-extrabold mt-2 tabular-nums ${item.tone}`}>{loading && !rows.length ? '—' : toPersianDigits(item.count)}</div>
      </button>)}
    </div>

    <div className="crm-filter-chips">
      {[
        {value:'',label:'موارد نیازمند اقدام'},
        {value:'needs_review',label:'نیازمند بررسی'},
        {value:'ready_to_send',label:'آماده ارسال'},
        {value:'sent',label:'ارسال‌شده · '+toPersianDigits(stats.sent)},
        {value:'viewed',label:'مشاهده‌شده · '+toPersianDigits(stats.viewed)},
        {value:'approved',label:'تأییدشده · '+toPersianDigits(stats.approved)},
        {value:'rejected',label:'ردشده · '+toPersianDigits(stats.rejected)},
        {value:'revision_requested',label:'درخواست اصلاح · '+toPersianDigits(stats.revisionRequested)},
        {value:'unmatched',label:'بدون تطبیق'},
        {value:'closed_in_sepidar',label:'بسته‌شده در سپیدار'},
        {value:'all',label:'همه سوابق'},
      ].map(option=><button key={option.value} type="button" aria-pressed={status===option.value} onClick={()=>{setStatus(option.value);setPage(1);setConfirmId(null);}} className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${status===option.value?'border-[#E56B1E] bg-crm-brand-soft text-[#B94E0E]':'border-crm-g200 bg-white text-crm-g600 hover:bg-crm-g100'}`}>{option.label}</button>)}
    </div>

    <label className="block text-sm font-medium">جستجوی شماره سند، شماره پیگیری، مشتری، کد یا عنوان کالا<input type="search" value={query} onChange={event=>setQuery(event.target.value)} className="mt-1 block w-full md:max-w-sm rounded-lg border border-crm-g200 bg-white px-3 py-2" /></label>
    {!configured&&!loading&&<p role="status" className="rounded-lg border border-crm-g200 bg-white p-4 text-sm">همگام‌سازی سپیدیار فعال نیست. ابتدا اتصال را از تنظیمات بررسی کنید.</p>}
    {error&&<div role="alert" className="rounded-lg border border-crm-danger-soft bg-crm-danger-soft p-3 text-xs text-crm-danger flex items-center gap-2"><AlertCircle className="w-4 h-4 shrink-0"/>{error}</div>}
    {loading?<div className="rounded-xl border bg-white p-10 text-center text-xs text-crm-g500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2"/>در حال دریافت صف اسناد…</div>:
      !configured?null:rows.length===0?<div className="rounded-xl border border-crm-g200 bg-white p-10 text-center"><CheckCircle2 className="w-8 h-8 text-crm-success mx-auto mb-2"/><div className="text-sm font-bold text-crm-g700">موردی در این فیلتر وجود ندارد</div><div className="text-xs text-crm-g400 mt-1">با دریافت پیش‌فاکتور جدید از سپیدار، موارد قابل اقدام در این صف نمایش داده می‌شوند.</div></div>:
      <div className="crm-document-queue">
        {rows.map(row=>{
          const id=String(row.external_document_id);
          const customer=String(row.crm_company_name||row.crm_customer_name||row.customer_name||'مشتری تطبیق‌نشده');
          const currentBusy=busyId===id;
          return <article key={id} className="crm-document-queue-row">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <FileText className="w-4 h-4 text-crm-ink-muted"/>
                  <h2 className="text-sm font-black text-crm-g800">پیش‌فاکتور سپیدار #{toPersianDigits(row.document_number||('…'+id.slice(-8)))}</h2>
                  <span className={`rounded-full border px-2 py-1 text-[10px] font-bold ${statusStyles[row.status]||'bg-crm-g50 text-crm-g600 border-crm-g200'}`}>{row.source_missing?'در منبع یافت نشد':statusLabels[row.status]||row.status}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-crm-g500">
                  <span className="inline-flex items-center gap-1"><UserRound className="w-3.5 h-3.5"/>{customer}</span>
                  <span className="inline-flex items-center gap-1"><CalendarClock className="w-3.5 h-3.5"/>{dateFa(row.document_date)}</span>
                  <span>{toPersianDigits(row.item_count||0)} قلم کالا</span>
                  {row.invoice_resource_selected&&<span className={Number(row.linked_invoice_count)>0?'text-crm-success':'text-crm-g500'}>{Number(row.linked_invoice_count)>0?'فاکتور مرتبط: '+toPersianDigits(row.linked_invoice_count):'هنوز فاکتور مرتبط ثبت نشده'}</span>}
                  <span className={row.origin ? 'text-crm-info' : 'text-crm-ink-muted'}>{documentOriginLabel(row.origin)}</span>
                  {['sent','viewed'].includes(row.status)&&<span className={row.decision_expired?'font-bold text-crm-danger':'text-crm-g500'}>{row.decision_expired?'مهلت پاسخ پایان یافته':'مهلت پاسخ تا '+dateFa(row.expires_at)}</span>}
                </div>
              </div>
              <div className="text-left shrink-0">
                <div className="text-sm font-black text-crm-g800 tabular-nums">{row.net_price != null && Number(row.net_price)>0 ? new Intl.NumberFormat('fa-IR').format(Number(row.net_price)) : row.amount_valid===true ? 'مبلغ معتبر' : 'مبلغ نامعتبر'}</div>
                <div className="text-[10px] text-crm-g400">{row.currency_title||'واحد پول نامشخص'}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs items-center">
              <strong className={canPublish(row)?'text-crm-success':'text-crm-warning'}>{stockLabels[row.stock?.status]||stockLabels.unverified}</strong>
              <span className="text-crm-ink-muted">اعتبار: {row.stock?.expiresAt?dateFa(row.stock.expiresAt):'نامشخص'}</span>
              {!canSendGrade(row)&&<span className="font-semibold text-crm-danger">ارسال متوقف: مشتری گرید فعال A تا E ندارد.</span>}{!canSendDocument(row)&&<span className="font-semibold text-crm-danger">ارسال متوقف: {row.amount_integrity_issue==='AMOUNT_MISSING_OR_ZERO'?'مبلغ خالص صفر یا ناموجود است':row.amount_integrity_issue==='CURRENCY_UNVERIFIED'?'ارز سند تأیید نشده است':row.amount_integrity_issue==='LINES_MISSING_OR_INVALID'?'اقلام سند ناقص یا نامعتبر است':row.amount_integrity_issue==='LINE_TOTAL_MISMATCH'?'جمع اقلام با مبلغ رسمی سند برابر نیست':'مبلغ رسمی قابل راستی‌آزمایی نیست'}</span>}
              {canSendDocument(row)&&<span className="text-crm-success">مبلغ خالص و ارز سند تأیید شده است.</span>}
            </div>
            {Array.isArray(row.stock?.items)&&row.stock.items.length>0&&!canSendStock(row)&&<div className="crm-document-preview text-xs">{row.stock.items.map((item:any,index:number)=><div key={index} className="flex flex-wrap justify-between gap-2"><span>{item.code}</span><span>نیاز: {toPersianDigits(item.required)} · قابل تخصیص: {toPersianDigits(item.available)} · رزرو: {toPersianDigits(item.reserved)}</span></div>)}</div>}
            {canViewContacts&&row.contact_id&&row.identity_verified&&<div className="flex flex-wrap gap-4 items-center">
              <button type="button" className="crm-reference-copy" aria-expanded={detailTarget?.id===id} onClick={()=>setDetailTarget(current=>current?.id===id?null:{id,contactId:String(row.contact_id)})}><FileText size={14}/>{detailTarget?.id===id?'بستن جزئیات':'مشاهده ریز اقلام سند'}</button>
              <button type="button" onClick={()=>onOpenDossier(String(row.contact_id))} className="text-xs font-semibold text-crm-info hover:underline">کارپوشه مشتری</button>
            </div>}
            {detailTarget?.id===id&&<div className="crm-document-preview">
              {detailError?<p role="alert" className="text-crm-warning">{detailError}</p>:!detail?<p role="status">در حال دریافت اطلاعات سند…</p>:<>
                <div className="flex flex-wrap justify-between gap-2"><b>ریز اقلام پیش‌فاکتور</b><span>{documentOriginLabel(detail.origin)}</span></div>
                {detail.note&&<p className="text-xs text-crm-ink-muted whitespace-pre-wrap break-words">{displayStructured(detail.note)}</p>}
                {Array.isArray(detail.items)&&detail.items.length>0?<div className="divide-y divide-crm-line">{detail.items.map((item:QueueRow)=><div key={String(item.external_id)} className="flex flex-wrap justify-between gap-2 py-2"><span>{displayStructured(item.item_title||item.item_code||'—')}</span><span>{toPersianDigits(item.quantity??'—')} {displayStructured(item.unit_title||'')}</span>{item.net_price!=null&&<span dir="ltr">{new Intl.NumberFormat('fa-IR').format(Number(item.net_price))}</span>}{(item.technicalSpecs||item.specs)&&<span className="w-full text-xs text-crm-ink-muted">{displayStructured(item.technicalSpecs||item.specs)}</span>}</div>)}</div>:<p className="text-crm-ink-muted">اقلامی برای این سند دریافت نشده است.</p>}
              </>}
            </div>}
            {row.customer_note&&<div className="rounded-lg border border-crm-brand-soft bg-crm-brand-soft p-3 text-xs leading-6 text-crm-brand-hover"><b>توضیح مشتری:</b> {String(row.customer_note)}</div>}
            {Array.isArray(row.delivery_events)&&row.delivery_events.length>0&&<div className="rounded-lg border border-crm-g200 bg-white p-3 space-y-2">
              <div className="text-[11px] font-bold text-crm-g700">تاریخچه ارسال و پاسخ مشتری</div>
              <div className="flex flex-wrap gap-2">
                {row.delivery_events.slice(-5).map((event:QueueRow,index:number)=><div key={String(event.eventType)+'-'+String(event.createdAt)+'-'+index} className="rounded-lg bg-crm-g50 px-2.5 py-2 text-[10px] text-crm-g600">
                  <b>{({detected:'شناسایی سند',historical_imported:'ثبت سابقه',reviewed:'بررسی',ready_to_send:'آماده ارسال',sent:'ارسال',viewed:'مشاهده مشتری',approved:'تأیید مشتری',rejected:'رد مشتری',revision_requested:'درخواست اصلاح',source_updated:'به‌روزرسانی منبع',source_closed:'بسته‌شدن در سپیدار'} as Record<string,string>)[String(event.eventType)]||String(event.eventType)}</b>
                  <span className="mx-1">·</span>{dateFa(event.createdAt)}
                  {event.actorName&&<span className="mx-1">· {String(event.actorName)}</span>}
                  {event.note&&<div className="mt-1 whitespace-pre-wrap">{String(event.note)}</div>}
                </div>)}
              </div>
            </div>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-crm-g100 pt-3">
              <span className="text-[10px] text-crm-g400 inline-flex items-center gap-1">
                {row.status==='sent'?<Send className="w-3.5 h-3.5"/>:row.status==='viewed'?<Eye className="w-3.5 h-3.5"/>:<Clock3 className="w-3.5 h-3.5"/>}
                {row.sent_at?('ارسال: '+dateFa(row.sent_at)):row.reviewed_at?('بررسی: '+dateFa(row.reviewed_at)):['historical','historical_unmatched'].includes(row.status)?'سابقه تاریخی؛ بدون ارسال خودکار':'در انتظار اقدام کارشناس فروش'}
              </span>
              {canReview&&row.status==='needs_review'&&row.identity_verified&&!row.source_missing&&row.closed!==true&&canPublish(row)&&<button type="button" disabled={Boolean(busyId)} onClick={()=>void act(row,'ready')} className="crm-primary-action disabled:opacity-50">{currentBusy?'در حال ثبت…':'بررسی و آماده‌سازی ارسال'}</button>}
              {canReview&&row.status==='ready_to_send'&&row.identity_verified&&!row.source_missing&&row.closed!==true&&canPublish(row)&&<button type="button" disabled={currentBusy} onClick={()=>setConfirmId(id)} className="rounded-lg bg-crm-success px-4 py-2 text-xs font-bold text-white hover:bg-crm-success disabled:opacity-50 inline-flex items-center gap-2">{currentBusy?'در حال ارسال…':<><Send className="w-3.5 h-3.5"/> ارسال به پنل مشتری</>}</button>}
              {confirmId===id&&canPublish(row)&&<div className="w-full p-3 border rounded-lg bg-crm-g50 text-sm space-y-2"><p>ارسال پیش‌فاکتور {toPersianDigits(row.document_number||id)} به پنل {customer} را تأیید می‌کنید؟</p><div className="flex flex-wrap gap-2"><button type="button" className="btn-primary" disabled={Boolean(busyId)} onClick={()=>void act(row,'send')}>تأیید و انتشار</button><button type="button" className="btn-secondary" onClick={()=>setConfirmId(null)}>انصراف</button></div></div>}
              {!row.identity_verified&&<span className="text-xs text-crm-danger font-semibold">ابتدا شناسه مشتری باید به‌صورت قطعی تطبیق داده شود.</span>}
              {row.source_missing&&<span className="text-xs text-crm-warning font-semibold">سند در آخرین دریافت کامل سپیدیار یافت نشد؛ ارسال متوقف است.</span>}
              {row.closed===true&&!row.source_missing&&<span className="text-xs text-crm-g600 font-semibold">این سند در سپیدار بسته شده و قابل ارسال به مشتری نیست.</span>}
            </div>
          </article>;
        })}
      </div>}
    {!loading&&total>50&&<div className="flex items-center justify-between gap-3 rounded-xl border border-crm-g200 bg-white p-3">
      <button type="button" disabled={page<=1} onClick={()=>setPage(value=>Math.max(1,value-1))} className="rounded-lg border border-crm-g200 px-3 py-2 text-xs font-semibold text-crm-g600 disabled:opacity-40">صفحه قبل</button>
      <span className="text-[11px] text-crm-g500">صفحه {toPersianDigits(page)} · {toPersianDigits(total)} سند</span>
      <button type="button" disabled={page*50>=total} onClick={()=>setPage(value=>value+1)} className="rounded-lg border border-crm-g200 px-3 py-2 text-xs font-semibold text-crm-g600 disabled:opacity-40">صفحه بعد</button>
    </div>}
  </div>;
}
