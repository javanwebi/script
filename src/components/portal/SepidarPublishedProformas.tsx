import React,{useCallback,useEffect,useRef,useState} from 'react';
import {CheckCircle2,Clock3,Eye,FileText,LoaderCircle,RefreshCw} from 'lucide-react';
import {portalRequest} from '../../services/portalRepository';
import {toPersianDigits} from '../../utils/formatters';

type PublishedDocument={
  id:string;externalDocumentId:string;documentNumber:string;issueDate?:string|null;expirationDate?:string|null;
  status:string;amount?:number|null;baseAmount?:number|null;discount?:number|null;addition?:number|null;tax?:number|null;duty?:number|null;currencyRef?:number|string|null;currencyTitle?:string|null;note?:string|null;
  sentAt?:string|null;viewedAt?:string|null;customerActionAt?:string|null;customerNote?:string|null;expiresAt?:string|null;expired?:boolean;
  pdfAvailable?:boolean;pdfUnavailableReason?:string|null;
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
  const [decisionId,setDecisionId]=useState<string|null>(null);
  const [decisionMode,setDecisionMode]=useState<'reject'|'revise'>('revise');
  const [note,setNote]=useState('');
  const [liveState,setLiveState]=useState<'connecting'|'connected'|'disconnected'|'reconnecting'>('connecting');
  const [lastRealtimeEventId,setLastRealtimeEventId]=useState<string|null>(null);
  const lastEventIdRef=useRef<string|null>(null);
  const socketRef=useRef<WebSocket|null>(null);
  const reconnectTimerRef=useRef<number|undefined>(undefined);
  const reconnectAttemptRef=useRef(0);
  const loadRef=useRef<(()=>Promise<void>)|null>(null);
  const loadInFlightRef=useRef<Promise<void>|null>(null);
  const loadQueuedRef=useRef(false);

  const load=useCallback(async()=>{
    if(loadInFlightRef.current){loadQueuedRef.current=true;return loadInFlightRef.current;}
    const task=(async()=>{
      try{
        const response=await fetch('/api/portal?view=sepidar-proformas',{method:'GET',credentials:'same-origin',cache:'no-store'});
        const data=await response.json().catch(()=>null);
        if(!response.ok||!data?.success)throw new Error(data?.code||'دریافت پیش‌فاکتورهای رسمی موقتاً در دسترس نیست.');
        setRecords(Array.isArray(data.records)?data.records:[]);
        setError('');
      }catch(err:any){
        setError(err?.message||'دریافت پیش‌فاکتورهای رسمی انجام نشد.');
      }finally{setLoading(false);}
    })();
    loadInFlightRef.current=task;
    try{await task;}finally{
      loadInFlightRef.current=null;
      if(loadQueuedRef.current){loadQueuedRef.current=false;queueMicrotask(()=>void loadRef.current?.());}
    }
  },[]);
  useEffect(()=>{loadRef.current=load;},[load]);

  useEffect(()=>{
    let disposed=false;let ticketBusy=false;let heartbeat:number|undefined;let handshakeTimeout:number|undefined;
    const connect=async()=>{
      if(disposed||ticketBusy)return;
      ticketBusy=true;setLiveState(reconnectAttemptRef.current?'reconnecting':'connecting');
      try{
        const response=await fetch('/api/portal',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'customer_realtime_ticket'})});
        const data=await response.json().catch(()=>null);
        if(!response.ok||!data?.success||typeof data.ticket!=='string')throw new Error('ticket unavailable');
        if(disposed)return;
        const params=new URLSearchParams({ticket:data.ticket});
        if(lastEventIdRef.current)params.set('lastEventId',lastEventIdRef.current);
        const protocol=window.location.protocol==='https:'?'wss:':'ws:';
        const ws=new WebSocket(`${protocol}//${window.location.host}/crm/api/crm/realtime?${params.toString()}`);
        let authenticated=false;
        socketRef.current=ws;
        ws.onopen=()=>{
          if(disposed)return;
          handshakeTimeout=window.setTimeout(()=>{if(ws.readyState===WebSocket.OPEN&&!authenticated)ws.close(4000,'CRM hello timeout');},8000);
        };
        ws.onmessage=async(message)=>{
          if(disposed||ws!==socketRef.current)return;
          try{
            const raw=typeof message.data==='string'?message.data:message.data instanceof Blob?await message.data.text():message.data instanceof ArrayBuffer?new TextDecoder().decode(message.data):'';
            if(!raw)return;
            const event=JSON.parse(raw);
            if(event.type==='hello'){
              if(ws.readyState!==WebSocket.OPEN)return;
              authenticated=true;
              if(handshakeTimeout!==undefined)window.clearTimeout(handshakeTimeout);
              handshakeTimeout=undefined;
              reconnectAttemptRef.current=0;setLiveState('connected');void loadRef.current?.();
              if(heartbeat!==undefined)window.clearInterval(heartbeat);
              heartbeat=window.setInterval(()=>{if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:'ping'}));},25000);
              return;
            }
            if(event.type!=='customer_workspace_changed'||typeof event.id!=='string'||event.id===lastEventIdRef.current)return;
            lastEventIdRef.current=event.id;setLastRealtimeEventId(event.id);void loadRef.current?.();
          }catch{/* malformed push ignored */}
        };
        ws.onerror=()=>{if(!disposed)setLiveState('disconnected');};
        ws.onclose=()=>{
          if(handshakeTimeout!==undefined)window.clearTimeout(handshakeTimeout);
          handshakeTimeout=undefined;
          if(heartbeat!==undefined)window.clearInterval(heartbeat);
          socketRef.current=null;if(disposed)return;setLiveState('disconnected');reconnectAttemptRef.current+=1;
          const delay=Math.min(30000,1000*Math.pow(2,Math.min(5,reconnectAttemptRef.current-1)))+Math.floor(Math.random()*500);
          reconnectTimerRef.current=window.setTimeout(()=>void connect(),delay);
        };
      }catch{
        if(!disposed){setLiveState('disconnected');reconnectAttemptRef.current+=1;
          const delay=Math.min(30000,1000*Math.pow(2,Math.min(5,reconnectAttemptRef.current-1)));
          reconnectTimerRef.current=window.setTimeout(()=>void connect(),delay);}
      }finally{ticketBusy=false;}
    };
    void loadRef.current?.();
    void connect();
    const online=()=>{if(!disposed){void loadRef.current?.();if(!socketRef.current)void connect();}};
    const focus=()=>{if(!disposed){void loadRef.current?.();if(!socketRef.current)void connect();}};
    window.addEventListener('online',online);
    window.addEventListener('focus',focus);
    return()=>{disposed=true;window.removeEventListener('online',online);window.removeEventListener('focus',focus);if(reconnectTimerRef.current!==undefined)window.clearTimeout(reconnectTimerRef.current);if(handshakeTimeout!==undefined)window.clearTimeout(handshakeTimeout);if(heartbeat!==undefined)window.clearInterval(heartbeat);socketRef.current?.close();socketRef.current=null;};
  },[]);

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
    if(decision==='approve'&&doc.expired)return;
    if((decision==='revise'||decision==='reject')&&!note.trim())return;
    setBusyId(doc.externalDocumentId);
    try{
      await portalRequest({action:'sepidar_proforma_action',externalDocumentId:doc.externalDocumentId,decision,note:decision==='approve'?'':note.trim()});
      setDecisionId(null);setNote('');
      await load();
    }catch(err:any){
      setError(err?.message||'ثبت پاسخ شما انجام نشد. دوباره تلاش کنید.');
    }finally{setBusyId(null);}
  };

  return <section className="space-y-4 rounded-2xl border border-sky-200 bg-white p-4 sm:p-5" dir="rtl" aria-label="پیش‌فاکتورهای رسمی صادرشده در سپیدار" data-realtime-cursor={lastRealtimeEventId||undefined}>
    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] text-slate-600" aria-live="polite">
      <span>{liveState==='connected'?'اتصال زنده برقرار است':liveState==='connecting'?'در حال برقراری اتصال زنده':liveState==='reconnecting'?'ارتباط قطع شده؛ تلاش برای اتصال مجدد':'ارتباط زنده قطع است؛ برای بازیابی، صفحه را تازه‌سازی کنید.'}</span>
      <span className={liveState==='connected'?'text-emerald-700':'text-amber-700'}>{liveState==='connected'?'●':'○'}</span>
    </div>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-sky-700"/><h3 className="text-sm font-black text-slate-900">پیش‌فاکتورهای رسمی حسابداری</h3></div>
        <p className="mt-1 text-[11px] leading-5 text-slate-500">این اسناد مستقیماً از سپیدار صادر شده‌اند و با درخواست پیش‌فاکتور ثبت‌شده در سایت متفاوت هستند.</p>
      </div>
      <button type="button" onClick={()=>void load()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-50"><RefreshCw className="h-3.5 w-3.5"/>بروزرسانی</button>
    </div>
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
    {loading?<div className="py-6 text-center text-xs text-slate-500"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin"/>در حال دریافت اسناد…</div>:
      records.length===0?<div className="rounded-xl bg-slate-50 p-5 text-center text-xs text-slate-500"><Clock3 className="mx-auto mb-2 h-5 w-5 text-slate-400"/>هنوز پیش‌فاکتور رسمی از طرف حسابداری برای پنل شما ارسال نشده است.</div>:
      <div className="space-y-3">
        {records.map(doc=><article key={doc.id} className="overflow-hidden rounded-xl border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 sm:p-4">
            <div className="space-y-1">
              <bdi dir="auto" className="block text-sm font-black text-slate-900">پیش‌فاکتور شماره {toPersianDigits(doc.documentNumber)}</bdi>
              <div className="text-[10px] text-slate-500">تاریخ صدور: {dateLabel(doc.issueDate)} · اعتبار پاسخ: {dateLabel(doc.expiresAt||doc.expirationDate)}</div>
              <div className="text-[10px] text-slate-500">ارسال: {dateLabel(doc.sentAt)} · مشاهده: {dateLabel(doc.viewedAt)} · پاسخ مشتری: {dateLabel(doc.customerActionAt)}</div>
              {doc.expired&&<div className="text-[10px] font-bold text-rose-700">مهلت ۲۴ ساعته یا اعتبار رسمی سپیدار پایان یافته است.</div>}
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[10px] font-bold text-slate-700">{statusLabels[doc.status]||'وضعیت ثبت‌شده'}</span>
              <button type="button" onClick={()=>void openDocument(doc)} className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-3 py-2 text-[10px] font-bold text-sky-800 hover:bg-sky-50">
                <Eye className="h-3.5 w-3.5"/>{expandedId===doc.externalDocumentId?'بستن':'مشاهده جزئیات'}
              </button>
            </div>
          </div>
          {expandedId===doc.externalDocumentId&&<div className="space-y-3 p-3 sm:p-4">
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
            {doc.customerNote&&<p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-900"><b>توضیح ثبت‌شده شما:</b> {doc.customerNote}</p>}
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-100">
              {doc.items.map(item=><div key={item.id} className="flex items-start justify-between gap-3 p-3 text-xs">
                <div className="min-w-0"><div className="font-bold text-slate-800">{item.title}</div><div className="mt-1 text-[10px] text-slate-500">{item.code||'—'} · {toPersianDigits(item.quantity)} {item.unit||'عدد'}</div></div>
                <div className="shrink-0 text-left font-semibold text-slate-700">{money(item.amount)}</div>
              </div>)}
            </div>
            {['sent','viewed'].includes(doc.status)&&<div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <button type="button" disabled={busyId===doc.externalDocumentId||doc.expired===true} onClick={()=>void decide(doc,'approve')} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50"><CheckCircle2 className="h-3.5 w-3.5"/>تأیید پیش‌فاکتور</button>
              <button type="button" disabled={busyId===doc.externalDocumentId} onClick={()=>{setDecisionId(decisionId===doc.externalDocumentId?null:doc.externalDocumentId);setDecisionMode('revise');setNote('');}} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-800">درخواست اصلاح</button>
              <button type="button" disabled={busyId===doc.externalDocumentId} onClick={()=>{setDecisionId(decisionId===doc.externalDocumentId?null:doc.externalDocumentId);setDecisionMode('reject');setNote('');}} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700">رد پیش‌فاکتور</button>
              {busyId===doc.externalDocumentId&&<span className="inline-flex items-center gap-1 text-[10px] text-slate-500"><LoaderCircle className="h-3.5 w-3.5 animate-spin"/>در حال ثبت…</span>}
              {doc.expired&&<span className="w-full text-[11px] font-semibold text-rose-700">تأیید به علت پایان مهلت متوقف است؛ برای پیش‌فاکتور معتبر با فروش تماس بگیرید.</span>}
            </div>}
            {decisionId===doc.externalDocumentId&&<div className="space-y-2 rounded-lg bg-amber-50 p-3">
              <label className="block text-xs font-bold text-amber-900" htmlFor={`sepidar-decision-${doc.externalDocumentId}`}>{decisionMode==='reject'?'علت رد پیش‌فاکتور':'شرح اصلاح موردنیاز'}</label>
              <textarea id={`sepidar-decision-${doc.externalDocumentId}`} value={note} onChange={event=>setNote(event.target.value)} rows={3} maxLength={1000} className="w-full rounded-lg border border-amber-200 bg-white p-2 text-xs outline-none focus:border-amber-400" placeholder={decisionMode==='reject'?'علت عدم تأیید را بنویسید…':'مواردی که نیاز به اصلاح دارد…'}/>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!note.trim()||busyId===doc.externalDocumentId} onClick={()=>void decide(doc,decisionMode)} className="rounded-lg bg-amber-700 px-4 py-2 text-[11px] font-bold text-white disabled:opacity-50">{decisionMode==='reject'?'ثبت رد پیش‌فاکتور':'ثبت درخواست اصلاح'}</button>
                <button type="button" disabled={busyId===doc.externalDocumentId} onClick={()=>{setDecisionId(null);setNote('');}} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-[11px] font-bold text-slate-600">انصراف</button>
              </div>
            </div>}
            {doc.pdfAvailable!==true&&<p className="rounded-lg bg-slate-50 p-3 text-[10px] leading-5 text-slate-500">فایل PDF رسمی سپیدار در اتصال فعلی ارائه نشده است؛ این صفحه فقط اطلاعات سند خوانده‌شده از سپیدار را نمایش می‌دهد و PDF جایگزین تولید نمی‌کند.</p>}
          </div>}
        </article>)}
      </div>}
  </section>;
}
