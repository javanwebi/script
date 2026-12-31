import { useEffect,useMemo,useRef,useState,type FormEvent } from 'react';
import { ArrowLeftRight, ShieldCheck, Database, Users, Package, Tags, Warehouse, Boxes, FileText, Receipt, CheckCircle2, RefreshCw, LockKeyhole, AlertCircle } from 'lucide-react';
import { getAuthToken, getStaffBearerToken } from '../services/crmApi';
const path='/api/crm/sepidar/resource-preview';
// CRM staff authentication is separate from the Sepidar Login Token.
// Every request, including status and background refresh, must carry the
// current in-memory CRM Bearer token; never persist or forward it to Sepidar.
async function sepidarRequest(options: RequestInit = {}, requestPath = path): Promise<Response> {
 const staffToken=getAuthToken();
 const headers=new Headers(options.headers);
 const bearer=getStaffBearerToken();
 if(bearer)headers.set('Authorization',`Bearer ${bearer}`);
 const response=await fetch(requestPath,{...options,headers,credentials:'same-origin',cache:'no-store'});
 if(staffToken!==getAuthToken())throw new DOMException('Request belongs to an obsolete CRM session.','AbortError');
 return response;
}
const labels={customers:'مشتریان',products:'کالاها',prices:'قیمت‌ها',warehouses:'انبارها',stock:'موجودی',proformas:'پیش‌فاکتورها',invoices:'فاکتورهای نهایی',units:'واحدهای سنجش',properties:'مشخصات کالا',customerGroups:'گروه‌های مشتری',saleTypes:'نوع فروش',currencies:'ارزها',administrativeDivisions:'مناطق جغرافیایی'};
const referenceKinds=['units','properties','customerGroups','saleTypes','currencies','administrativeDivisions'] as const;
const isReference=(kind:Kind)=>referenceKinds.some(key=>key===kind);
const selectionLimit=13;
type Kind=keyof typeof labels;
type Data={readAt?:string;total:number;sample:Record<string,string|number|boolean|null>[];truncated:boolean};
function sourceReadTime(value:unknown){
 if(typeof value!=='string')return null;
 const ms=Date.parse(value);
 return Number.isFinite(ms)?new Date(ms).toLocaleString('fa-IR',{dateStyle:'short',timeStyle:'short'}):null;
}
const fields:Record<string,string>={itemId:'شناسهٔ کالا',type:'نوع مشتری',code:'کد',title:'نام',unitId:'شناسهٔ واحد',active:'فعال',
 warehouseId:'شناسهٔ انبار',tracingId:'ردیابی',quantity:'موجودی',priceId:'شناسهٔ قیمت',saleTypeId:'نوع فروش',customerGroupId:'گروه مشتری',
 unitTitle:'نام واحد',itemTitle:'نام کالا',warehouseTitle:'نام انبار',saleTypeTitle:'نام نوع فروش',customerGroupTitle:'نام گروه مشتری',currencyTitle:'نام ارز',fee:'فی سپیدیار',documentId:'شناسهٔ سند',number:'شمارهٔ سند',date:'تاریخ',customerId:'شناسهٔ مشتری',currencyId:'شناسهٔ ارز',amount:'مبلغ سند',netAmount:'مبلغ خالص',remainder:'مانده اعتبار مشتری',creditRemainder:'اعتبار مشتری',propertyId:'شناسهٔ مشخصه',market:'بازار فروش',precision:'دقت اعشار',main:'ارز پایه',divisionId:'شناسهٔ منطقه',divisionType:'نوع منطقه',parentDivisionId:'منطقهٔ والد'};
type Detail = {header:{documentId:number;number:number;customerId:number};items:{lineId:number;itemId:number;quantity:number;fee:number;amount:number}[];readAt:string};
type PreviewResult={resource:Kind;ok:boolean;data?:Data;code?:string};
const setupMessage:Record<string,string>={
 loading:'در حال بررسی تنظیمات اتصال سپیدیار…',
 manager:'برای خواندن، باید با حساب مدیر اصلی CRM وارد شوید.',
 disabled:'خواندن سپیدیار در تنظیمات این سرور فعال نشده است.',
 device:'آدرس سرویس، شناسه و کلید عمومی دستگاه یا روش ارسال توکن در تنظیمات سرور ناقص است.',
 routing:'این نسخه یا مسیر CRM پاسخ وضعیت سپیدیار را برنمی‌گرداند. هنوز هیچ درخواستی به سپیدیار ارسال نشده است.',
 unavailable:'سرور CRM نتوانست وضعیت اتصال را بررسی کند. هنوز هیچ درخواستی به سپیدیار ارسال نشده است.',
};
const readErrors:Record<string,string>={
 SEPIDAR_V101_PREISSUED_TOKEN_REQUIRED:'Login Token معتبر وارد نشده است.',
 SEPIDAR_VERSION_UNAVAILABLE:'وب‌سرویس سپیدیار به بررسی نسخه پاسخ نداد. مسیر امن و وب‌سرویس را با مدیر شبکه بررسی کنید.',
 SEPIDAR_VERSION_RESPONSE_INVALID:'پاسخ بررسی نسخه با مستند سپیدیار هم‌خوان نیست؛ هیچ منبعی خوانده نشد.',
 SEPIDAR_VERSION_INCOMPATIBLE:'نسخهٔ اعلام‌شدهٔ سپیدیار با قرارداد نسخهٔ ۱۰۱ سازگار نیست؛ خواندن متوقف شد.',
 SEPIDAR_V101_TOKEN_OR_ACCESS_REJECTED:'سپیدیار توکن یا مجوز خواندن را نپذیرفت.',
 SEPIDAR_GATEWAY_KEY_REQUIRED:'کلید درگاه وارد نشده یا قالب آن نامعتبر است.',
 SEPIDAR_GATEWAY_KEY_UNSUPPORTED:'اتصال مستقیم نسخهٔ ۱۰۱ از API Key استفاده نمی‌کند.',
 SEPIDAR_V101_DEVICE_SETUP_REQUIRED:setupMessage.device,
 SEPIDAR_RESOURCE_PREVIEW_DISABLED:setupMessage.disabled,
 SEPIDAR_IMPORT_BUSY:'یک خواندن دیگر در جریان است. دوباره تلاش کنید.',
 SEPIDAR_CUSTOMER_BATCH_TOO_LARGE:'تعداد یا حجم پاسخ سپیدیار از حد مجاز این نمایش بیشتر بود.',
 SEPIDAR_RESOURCE_TOO_LARGE:'تعداد یا حجم پاسخ سپیدیار از حد مجاز این نمایش بیشتر بود.',
 SEPIDAR_READ_SESSION_EXPIRED:'نشست خواندن سپیدیار پایان یافته؛ آزمون اتصال را دوباره انجام دهید.',
 SEPIDAR_DOCUMENT_SELECTION_INVALID:'شناسهٔ سند یا مشتری معتبر نیست.',
 SEPIDAR_DOCUMENT_IDENTITY_MISMATCH:'شناسهٔ سند یا مشتری با نتیجهٔ سپیدیار تطبیق ندارد.',
 SEPIDAR_RESOURCE_MAPPING_INVALID:'ساختار داده‌ای که سپیدیار برگرداند با نسخهٔ مستند سازگار نیست.',
};
function readError(code:unknown,status?:number){
 if(typeof code==='string'&&Object.hasOwn(readErrors,code))return readErrors[code];
 if(status===401)return 'نشست CRM یا توکن سپیدیار معتبر نیست؛ دوباره وارد شوید و توکن را بررسی کنید.';
 if(status===403)return 'حساب فعلی مجوز خواندن این بخش را ندارد.';
 if(status===429)return readErrors.SEPIDAR_IMPORT_BUSY;
 if(status===413)return readErrors.SEPIDAR_RESOURCE_TOO_LARGE;
 return 'خواندن از سپیدیار موفق نبود. تنظیمات اتصال و مجوز خواندن را بررسی کنید.';
}
function ResourceRows({data,onDetail,disabled}:{data:Data;onDetail?:(id:number,customerId:number)=>void;disabled?:boolean}) {
 const [query,setQuery]=useState(''),[page,setPage]=useState(0);
 const filtered=useMemo(()=>{const q=query.trim().toLocaleLowerCase();return q?data.sample.filter(row=>Object.values(row).some(value=>String(value??'').toLocaleLowerCase().includes(q))):data.sample;},[data.sample,query]);
 const pageSize=50, lastPage=Math.max(0,Math.ceil(filtered.length/pageSize)-1), current=Math.min(page,lastPage);
 const columns=Object.keys(data.sample[0]??{});
 return <div className="space-y-2">
   <p className="text-xs text-crm-g600">زمان دریافت این منبع: {sourceReadTime(data.readAt)??'نامشخص'} <span className="text-crm-g500">(زمان آخرین تغییر داده نیست)</span></p>
   <p role="status">تعداد دریافتی: {data.total}؛ قابل جست‌وجو: {data.sample.length}{data.truncated?' (نمونه محدود)':''}</p>
   <label className="block text-sm">جست‌وجو در داده‌های دریافتی<input value={query} onChange={event=>{setQuery(event.target.value);setPage(0);}} className="block w-full rounded border p-2" placeholder="کد، نام یا شماره سند" /></label>
   {filtered.length>0?<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{columns.map(k=><th key={k} className="p-2 text-right whitespace-nowrap">{fields[k]||k}</th>)}{onDetail&&<th className="p-2 text-right">اقدام</th>}</tr></thead><tbody>{filtered.slice(current*pageSize,(current+1)*pageSize).map((row,i)=><tr key={i} className="border-t">{columns.map(k=><td key={k} className="p-2 whitespace-nowrap">{row[k]==null?'—':typeof row[k]==='boolean'?(row[k]?'بله':'خیر'):row[k]}</td>)}{onDetail&&typeof row.documentId==='number'&&typeof row.customerId==='number'&&<td className="p-2"><button type="button" disabled={disabled} onClick={()=>onDetail(Number(row.documentId),Number(row.customerId))} className="whitespace-nowrap rounded border border-crm-brand-line px-3 py-2 text-crm-brand-hover disabled:opacity-40">جزئیات سند</button></td>}</tr>)}</tbody></table></div>:<p>رکوردی برای نمایش وجود ندارد.</p>}
   <div className="flex items-center gap-3"><button type="button" disabled={current===0} onClick={()=>setPage(current-1)} className="rounded border px-3 py-2 disabled:opacity-40">قبلی</button><span>صفحه {current+1} از {lastPage+1}؛ {filtered.length} نتیجه</span><button type="button" disabled={current===lastPage} onClick={()=>setPage(current+1)} className="rounded border px-3 py-2 disabled:opacity-40">بعدی</button></div>
 </div>;
}
const allResourceKinds:Kind[]=['customers','products','prices','warehouses','stock','proformas','invoices','units','properties','customerGroups','saleTypes','currencies','administrativeDivisions'];
const refreshMs=90_000;
let liveRead: { handle:string;kinds:Kind[];expiresAt:number }|null=null;
let readGeneration=0;
// Keep only an opaque, temporary handle in this tab. The server requires the same CRM session.
function disconnectHandle(handle:string) {
 void sepidarRequest({method:'POST',credentials:'same-origin',cache:'no-store',keepalive:true,
   headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'disconnect',handle})}).catch(()=>undefined);
}
export function clearSepidarLiveRead(){
 const session=liveRead;liveRead=null;readGeneration++;
 if(session)disconnectHandle(session.handle);
}
export function SepidarResourcesPreviewPanel({kinds,central=false,liveOnly=false}:{kinds:readonly Kind[];central?:boolean;liveOnly?:boolean}) {
 const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[resource,setResource]=useState(kinds[0]),[error,setError]=useState(''),[data,setData]=useState<Data|null>(null);
 const [customersEnabled,setCustomersEnabled]=useState(false);
 const [selected,setSelected]=useState<Kind[]>([]);
 const [results,setResults]=useState<PreviewResult[]>([]);
 const [detail,setDetail]=useState<{kind:Kind;data:Detail}|null>(null);
 const [detailError,setDetailError]=useState('');
 const detailBox=useRef<HTMLElement>(null);
 const token=useRef<HTMLInputElement>(null);
 const key=useRef<HTMLInputElement>(null);
 const [gatewayKeyRequired,setGatewayKeyRequired]=useState(false);
 const [connectionStatus,setConnectionStatus]=useState('loading');
 const [lastRead,setLastRead]=useState<number|null>(null);
 const [verified,setVerified]=useState(false),[checking,setChecking]=useState(false);
 const [statusVersion,setStatusVersion]=useState(0);
 const [origin,setOrigin]=useState('');
 const [checks,setChecks]=useState<Record<string,boolean>>({});
 const [showToken,setShowToken]=useState(false);
 const [durableAvailable,setDurableAvailable]=useState(false);
 const [durable,setDurable]=useState<{enabled:boolean;state:string;selected?:Kind[];resources:{resource:string;read_at:string;row_count:number;current_generation:boolean}[]}|null>(null);
 const durableSelectionLoaded=useRef(false);
 const [durableBusy,setDurableBusy]=useState(false);
 const [durableError,setDurableError]=useState('');
 const [storedResource,setStoredResource]=useState<Kind|null>(null);
 const [storedData,setStoredData]=useState<Data|null>(null);
 const [storedBusy,setStoredBusy]=useState(false);
 const [storedError,setStoredError]=useState('');
 const [storedOffset,setStoredOffset]=useState(0);
 const [storedHasMore,setStoredHasMore]=useState(false);
 const kindsKey=kinds.join(',');
 useEffect(()=>{
   if(!central)return;
   const timer=window.setInterval(()=>{
     if(liveRead&&liveRead.expiresAt<=Date.now()){
       clearSepidarLiveRead();setVerified(false);setResults([]);setLastRead(null);setDetail(null);setDetailError('');
       setError('نشست خواندن پایان یافته است؛ دوباره توکن وارد کنید.');
     }
   },1000);
   return ()=>window.clearInterval(timer);
 },[central]);
 useEffect(()=>{
   const abort=new AbortController();
   sepidarRequest({credentials:'same-origin',cache:'no-store',signal:abort.signal})
   .then(async r=>{
     if(r.status===401||r.status===403){setConnectionStatus('manager');return;}
     if(r.status===404||(r.ok&&!/json/i.test(r.headers.get('content-type')||''))){setConnectionStatus('routing');return;}
     if(!r.ok){setConnectionStatus('unavailable');return;}
     const status=await r.json();
     setEnabled(status.enabled===true);setCustomersEnabled(status.customersEnabled===true);
     setGatewayKeyRequired(status.gatewayKeyRequired===true);
     setConnectionStatus(status.reason||'unavailable');
     if(status.enabled===true&&status.customersEnabled!==true)setSelected(prev=>prev.filter(k=>k!=='customers'));
     setOrigin(typeof status.origin==='string'?status.origin:'');
     setChecks(status.checks||{});
     setDurableAvailable(status.durableSyncAvailable===true);
   }).catch(()=>{if(!abort.signal.aborted)setConnectionStatus('unavailable');});
   return ()=>abort.abort();
 },[statusVersion]);
 useEffect(()=>{
   if(!enabled||central)return;
   const wanted=kindsKey.split(',') as Kind[];
   let abort:AbortController|null=null, disposed=false;
   async function refresh(){
     if(disposed||abort||document.visibilityState!=='visible')return;
     const session=liveRead;
     if(!session||session.expiresAt<=Date.now()){
       if(session)clearSepidarLiveRead();
       setResults([]);setLastRead(null);
       setError(liveOnly?'برای خواندن زنده، در بخش سپیدیار دوباره توکن وارد کنید.':'');
       return;
     }
     const resources=wanted.filter(k=>session.kinds.includes(k)&&(k!=='customers'||customersEnabled));
     if(!resources.length){setResults([]);setLastRead(null);setError('این بخش در تنظیمات سپیدیار انتخاب نشده است.');return;}
     const request=new AbortController();abort=request;
     try {
       const response=await sepidarRequest({method:'POST',credentials:'same-origin',cache:'no-store',
         headers:{'Content-Type':'application/json'},signal:request.signal,
         body:JSON.stringify({resources,handle:session.handle})});
       const body=await response.json();
       if(disposed||liveRead!==session)return;
       if(response.status===401||response.status===403){clearSepidarLiveRead();setResults([]);setLastRead(null);}
       if(!response.ok||!body.ok||!Array.isArray(body.items)){
         setResults([]);setLastRead(null);setError('به‌روزرسانی سپیدیار انجام نشد. داده را به‌روز فرض نکنید.');return;
       }
       setResults(body.items);
       const successful=body.items.every((item:PreviewResult)=>item.ok===true);
       setLastRead(successful?Date.now():null);
       setError(successful?'':'بعضی بخش‌ها به‌روز نشدند.');
     } catch {
       if(!disposed&&liveRead===session){setResults([]);setLastRead(null);setError('سپیدیار پاسخ نداد. داده را به‌روز فرض نکنید.');}
     } finally {abort=null;}
   }
   void refresh();
   const timer=window.setInterval(()=>void refresh(),refreshMs);
   const onVisibility=()=>{if(document.visibilityState==='visible')void refresh();};
   document.addEventListener('visibilitychange',onVisibility);
   return ()=>{disposed=true;abort?.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',onVisibility);};
 },[enabled,central,liveOnly,kindsKey,customersEnabled]);
 useEffect(()=>{
   if(!central||!durableAvailable)return;
   let disposed=false, pending=false;
   const ctrl=new AbortController();
   async function loadStatus(){
     if(disposed||pending)return;
     pending=true;
     try {
       const r=await sepidarRequest({method:'POST',credentials:'same-origin',cache:'no-store',signal:ctrl.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'sync-status'})});
       const data=await r.json();
       if(!disposed){if(r.ok&&data.ok){setDurable(data.sync);if(!durableSelectionLoaded.current&&Array.isArray(data.sync?.selected)){setSelected(data.sync.selected.filter((item:unknown):item is Kind=>typeof item==='string'&&allResourceKinds.includes(item as Kind)));durableSelectionLoaded.current=true;}setDurableError('');}else {setDurable(null);setDurableError('وضعیت همگام‌سازی در دسترس نیست.');}}
     } catch {if(!disposed){setDurable(null);setDurableError('وضعیت همگام‌سازی در دسترس نیست.');}}
     finally {pending=false;}
   }
   void loadStatus();
   const timer=window.setInterval(()=>void loadStatus(),15000);
   return ()=>{disposed=true;ctrl.abort();window.clearInterval(timer);};
 },[central,durableAvailable]);
 async function updateDurable(enable:boolean){
   if(durableBusy||busy||checking)return;
   if(enable&&(!liveRead||liveRead.expiresAt<=Date.now()||!selected.length)){setDurableError('ابتدا اتصال را تأیید و منابع را انتخاب کنید.');return;}
   setDurableBusy(true);setDurableError('');
   try {
     const r=await sepidarRequest({method:'POST',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(25000),headers:{'Content-Type':'application/json'},
       body:JSON.stringify(enable?{mode:'sync-enable',handle:liveRead?.handle,resources:selected}:{mode:'sync-disable'})});
     const data=await r.json();
     if(!r.ok||!data.ok){setDurableError('ذخیره تنظیمات همگام‌سازی انجام نشد.');return;}
     setDurable(data.sync);
   }catch{setDurableError('ارتباط با CRM کامل نشد.');}finally{setDurableBusy(false);}
 }
 async function loadStoredResource(resource:Kind,offset=0){
   if(storedBusy)return;
   setStoredBusy(true);setStoredError('');setStoredResource(resource);setStoredOffset(offset);setStoredData(null);setStoredHasMore(false);
   try{
     const response=await sepidarRequest({method:'GET',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)},
       `/api/crm/sepidar/resources/${encodeURIComponent(resource)}?offset=${offset}`);
     const body=await response.json().catch(()=>null);
     if(!response.ok||!body?.ok||!body.data||!Array.isArray(body.data.records)){
       setStoredError(body?.code==='SEPIDAR_RESOURCE_ACCESS_FORBIDDEN'?'دسترسی مدیر اصلی لازم است.':'داده ذخیره‌شده در CRM قابل دریافت نیست.');return;
     }
     setStoredData({readAt:body.data.readAt||undefined,total:Number(body.data.total)||0,
       sample:body.data.records,truncated:body.data.hasMore===true});
     setStoredHasMore(body.data.hasMore===true);
     if(body.data.status!=='recent')setStoredError('این Snapshot تازه نیست؛ برای تصمیم عملیاتی به آن اتکا نکنید.');
   }catch{setStoredError('خواندن Snapshot از پایگاه داده CRM انجام نشد.');}
   finally{setStoredBusy(false);}
 }
 function resetVerification(){
   setVerified(false);setError('');setResults([]);setDetail(null);setDetailError('');setLastRead(null);clearSepidarLiveRead();
 }
 async function testConnection(){
   if(busy||checking)return;
   if(!enabled){setError(setupMessage[connectionStatus]||setupMessage.unavailable);return;}
   const loginToken=token.current?.value.trim();
   const apiKey=gatewayKeyRequired?key.current?.value.trim():undefined;
   resetVerification();
   const generation=readGeneration;
   if(!loginToken){setError('Login Token را وارد کنید.');token.current?.focus();return;}
   if(gatewayKeyRequired&&!apiKey){setError('API Key درگاه را وارد کنید.');key.current?.focus();return;}
   setChecking(true);
   try {
     const response=await sepidarRequest({method:'POST',credentials:'same-origin',cache:'no-store',
       headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000),
       body:JSON.stringify({mode:'test',loginToken,apiKey})});
     const result=await response.json().catch(()=>null);
     if(!response.ok||result?.verified!==true||typeof result.handle!=='string'||!Number.isFinite(result.expiresAt)){setError(readError(result?.code,response.status));return;}
     // Respect the existing server-side cooldown before enabling the next read.
     await new Promise(resolve=>window.setTimeout(resolve,1600));
     if(generation!==readGeneration){disconnectHandle(result.handle);return;}
     liveRead={handle:result.handle,kinds:[],expiresAt:result.expiresAt};
     setVerified(true);
     if(token.current)token.current.value='';
     if(key.current)key.current.value='';
     setShowToken(false);
   }catch{setError('آزمون ارتباط با سپیدیار کامل نشد. دوباره تلاش کنید.');}
   finally{setChecking(false);}
 }
 async function openDocument(kind:Kind,documentId:number,customerId:number){
   const session=liveRead;
   if(!central||busy||checking||!session||session.expiresAt<=Date.now()||!session.kinds.includes(kind))return;
   setDetail(null);setDetailError('');setBusy(true);
   try {
     const response=await sepidarRequest({method:'POST',credentials:'same-origin',cache:'no-store',
       headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(24000),
       body:JSON.stringify({mode:'document',resource:kind,documentId,customerId,handle:session.handle})});
     const result=await response.json().catch(()=>null);
     if(liveRead!==session||session.expiresAt<=Date.now())return;
     if(!response.ok||!result?.ok){setDetailError(readError(result?.code,response.status));return;}
     if(result.data?.header?.documentId!==documentId||result.data?.header?.customerId!==customerId||!Array.isArray(result.data?.items)){
       setDetailError(readErrors.SEPIDAR_DOCUMENT_IDENTITY_MISMATCH);return;
     }
     setDetail({kind,data:result.data});
     window.requestAnimationFrame(()=>detailBox.current?.focus());
   } catch { if(liveRead===session)setDetailError('خواندن جزئیات سند کامل نشد. دوباره تلاش کنید.'); }
   finally {setBusy(false);}
 }
 async function submit(event:FormEvent<HTMLFormElement>) {
   event.preventDefault();
   if(busy||checking)return;
   if(central&&!(liveRead&&liveRead.expiresAt>Date.now())){setVerified(false);setError('ابتدا اتصال را آزمایش کنید.');return;}
   setError('');
   if(!enabled){setError(setupMessage[connectionStatus]||setupMessage.unavailable);return;}
   if(central&&selected.includes('customers')&&!customersEnabled){setError('خواندن مشتریان هنوز مجاز نیست.');return;}
   if(central&&selected.length>selectionLimit){setError('در هر نوبت می‌توانید هر ۱۳ منبع را انتخاب کنید.');return;}
   if(central&&!selected.length){setError('حداقل یک بخش، مثلاً کالاها، انتخاب کنید.');return;}
   if(!central&&!resource){setError('بخش موردنظر را انتخاب کنید.');return;}
   const session=liveRead&&liveRead.expiresAt>Date.now()?liveRead:null;
   const loginToken=token.current?.value.trim();
   const apiKey=gatewayKeyRequired?key.current?.value.trim():undefined;
   if(!central&&!loginToken){setError('Login Token را وارد کنید.');token.current?.focus();return;}
   if(!central&&gatewayKeyRequired&&!apiKey){setError('API Key درگاه را وارد کنید.');key.current?.focus();return;}
   const generation=readGeneration;
   setBusy(true);setResults([]);setLastRead(null);setDetail(null);setDetailError('');
   // Preserve previous valid data until new data arrives — prevents flicker to empty state.
   try {
     const r=await sepidarRequest({method:'POST',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(90_000),
       headers:{'Content-Type':'application/json'},
       body:JSON.stringify(central?{resources:selected,handle:session?.handle}:{resource,loginToken,apiKey})});
     const result=await r.json().catch(()=>null);
     if(central&&generation!==readGeneration)return;
     if(!r.ok||!result?.ok){if(r.status===401||r.status===403){setVerified(false);clearSepidarLiveRead();}setError(readError(result?.code,r.status));return;}
     if(central){
       const items:PreviewResult[]=Array.isArray(result.items)?result.items:[];
       if(!items.length){setError('CRM برای بخش‌های انتخاب‌شده نتیجه‌ای برنگرداند.');return;}
       setResults(items);
       if(session)liveRead={...session,kinds:items.filter(item=>item.ok).map(item=>item.resource)};
       if(items.every(item=>item.ok))setLastRead(Date.now());
       else setError('خواندن همهٔ بخش‌ها موفق نشد. نتیجهٔ هر بخش را پایین ببینید.');
       if(!items.some(item=>item.ok))return;
     }else{
       if(!result.data){setError('پاسخ CRM فاقد نتیجه است.');return;}
       setData(result.data);setLastRead(Date.now());
     }
     if(token.current)token.current.value='';
     if(key.current)key.current.value='';
     if(!central)setVerified(false);
     setShowToken(false);
   } catch(cause){
     setError(cause instanceof Error && cause.name==='TimeoutError'
       ?'زمان انتظار تمام شد؛ برای تلاش دوباره بخش‌های کمتری انتخاب کنید.'
       :'ارتباط با CRM برقرار نشد. دوباره تلاش کنید.');
   } finally{setBusy(false);}
 }
 if(central&&!liveOnly){
   const all:Kind[]=['customers','products','prices','warehouses','stock','proformas','invoices',...referenceKinds];
   const descriptions:Record<Kind,string>={customers:'مشخصات و اعتبار مشتریان',products:'نام، کد و واحد کالا',prices:'اعلامیه‌های قیمت فروش',warehouses:'مشخصات انبارها',stock:'تعداد موجودی در هر انبار',proformas:'اسناد پیش‌فاکتور',invoices:'اسناد نهایی فروش',units:'واحد رسمی کالا',properties:'شناسه و عنوان مشخصه',customerGroups:'گروه رسمی قیمت مشتری',saleTypes:'نوع و بازار فروش',currencies:'ارز پایه و دقت',administrativeDivisions:'منطقه و سلسله‌مراتب'};
   const icons={customers:Users,products:Package,prices:Tags,warehouses:Warehouse,stock:Boxes,proformas:FileText,invoices:Receipt,units:Database,properties:Tags,customerGroups:Users,saleTypes:Tags,currencies:Database,administrativeDivisions:Database};
   const available=all.filter(k=>k!=='customers'||customersEnabled);
   const disabled=busy||checking;
   const editable=!disabled&&!['manager','routing','loading','unavailable'].includes(connectionStatus);
   const checkNames:Record<string,string>={preview:'مجوز خواندن',protocol:'پروتکل ۱۰۱',resources:'منابع تجاری',device:'هویت دستگاه',customers:'مشتریان'};
   const connected=Boolean(liveRead&&liveRead.expiresAt>Date.now());
   const canRead=enabled&&connected&&!disabled;
   const success=results.filter(x=>x.ok).length;
   const inputClass='mt-2 block w-full min-w-0 rounded-xl border border-crm-g300 bg-white px-3 py-3 text-sm text-crm-g900 placeholder:text-crm-g400 focus:border-crm-brand-hover focus:outline-none focus:ring-2 focus:ring-crm-brand-soft disabled:bg-crm-g100 disabled:text-crm-g500';
   const disconnect=()=>{resetVerification();if(token.current)token.current.value='';if(key.current)key.current.value='';setShowToken(false);setSelected([]);};
   const sourceCards=(items:Kind[]) => <fieldset disabled={!editable} className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
     <legend className="sr-only">انتخاب منابع سپیدیار</legend>
           {items.map(k=>{const allowed=available.includes(k),checked=selected.includes(k),result=results.find(x=>x.resource===k),Icon=icons[k];return <label key={k} className={'relative flex min-h-24 items-start gap-3 rounded-xl border p-3 transition-colors '+(checked?'border-crm-brand-hover bg-crm-brand-soft/60':'border-crm-g200 bg-white hover:bg-crm-g50')+(!allowed&&enabled?' opacity-60':' cursor-pointer')}>
             <span className={'grid h-9 w-9 shrink-0 place-items-center rounded-lg '+(checked?'bg-crm-brand-soft text-crm-brand-hover':'bg-crm-g100 text-crm-g600')}><Icon size={18}/></span><span className="min-w-0 flex-1"><span className="block font-bold text-crm-g900">{labels[k]}</span><span className="mt-1 block text-xs text-crm-g500">{descriptions[k]}</span><span className={'mt-2 block text-xs font-medium '+(result?.ok?'text-crm-brand-hover':result?'text-crm-danger':'text-crm-g500')}>{!allowed&&enabled?'نیازمند مجوز':result?.ok?result.data?.total.toLocaleString('fa-IR')+' رکورد':result?'خطا در خواندن':'—'}</span></span><input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-crm-brand-hover" disabled={(!allowed&&enabled)||(!checked&&selected.length>=selectionLimit)} checked={checked} onChange={e=>setSelected(prev=>e.target.checked?[...new Set([...prev,k])]:prev.filter(x=>x!==k))}/></label>})}
   </fieldset>;
   return <section dir="rtl" aria-busy={disabled} className="mx-auto w-full max-w-6xl space-y-4 pb-6">
     <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
       <section className="space-y-2.5 rounded-lg border border-crm-g200 bg-white p-4">
         <h3 className="flex items-center gap-2 font-bold text-crm-g900"><ArrowLeftRight size={17} className="text-crm-brand-hover"/> ورودی‌ها از سپیدیار به CRM</h3>
         <ul className="list-inside list-disc space-y-1.5 text-xs leading-6 text-crm-g600">
           <li>مشتریان و کدهای تفصیلی، کالاها و واحدها</li>
           <li>قیمت‌ها، انواع فروش، انبارها و موجودی</li>
           <li>پیش‌فاکتورها و فاکتورهای نهایی برای پرونده مشتری</li>
           <li>داده‌های مرجع موردنیاز برای تطبیق شناسه‌ها</li>
         </ul>
         <p className="rounded-md border border-crm-success-soft bg-crm-success-soft p-3 text-xs leading-6 text-crm-success">اتصال منبع فقط‌خواندنی است؛ CRM هیچ سند یا تغییری به سپیدیار ارسال نمی‌کند.</p>
       </section>
       <section className="space-y-2.5 rounded-lg border border-crm-g200 bg-white p-4">
         <h3 className="flex items-center gap-2 font-bold text-crm-g900"><Database size={17} className="text-crm-brand-hover"/> استفاده از داده در CRM</h3>
         <ul className="list-inside list-disc space-y-1.5 text-xs leading-6 text-crm-g600">
           <li>Snapshotهای انتخاب‌شده با زمان دریافت و وضعیت اعتبار نگهداری می‌شوند.</li>
           <li>قیمت و موجودی در مسیرهای عملیاتی فقط با داده تازه قابل اتکا هستند.</li>
           <li>اطلاعات مالی مشتری پس از تطبیق و تأیید هویت در پرونده CRM نمایش داده می‌شود.</li>
           <li>قطع ارتباط، داده قبلی را به‌عنوان داده تازه معرفی نمی‌کند.</li>
         </ul>
         <p className="rounded-md border border-crm-g200 bg-crm-g50 p-3 text-xs leading-6 text-crm-g600">همگام‌سازی خودکار پس از فعال‌سازی روی سرور ادامه پیدا می‌کند و به باز بودن این صفحه وابسته نیست.</p>
       </section>
     </div>
     <header className="overflow-hidden rounded-2xl border border-crm-g200 bg-white shadow-sm">
       <div className="flex flex-wrap items-center justify-between gap-4 border-b border-crm-g100 px-5 py-5 sm:px-7">
         <div className="flex min-w-0 items-center gap-3"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-crm-brand-hover text-white"><ArrowLeftRight size={24}/></span><div><p className="text-xs font-medium text-crm-g500">مرکز اتصال حسابداری</p><h2 className="mt-1 text-xl font-bold text-crm-g900">سپیدیار</h2><p className="mt-1 text-xs text-crm-g500">دسترسی امن به داده‌های مالی و تجاری</p></div></div>
         <div role="status" className={'flex items-center gap-2 rounded-full px-3 py-2 text-xs font-bold '+(connected?'bg-crm-brand-soft text-crm-brand-hover':enabled?'bg-crm-g100 text-crm-g700':'bg-crm-warning-soft text-crm-warning')}><span className={'h-2 w-2 rounded-full '+(connected?'bg-crm-brand-hover':enabled?'bg-crm-g400':'bg-crm-warning')}/>{connected?'اتصال تأیید شده':enabled?'آماده اتصال':'اتصال برقرار نیست'}</div>
       </div>
       <div className="grid grid-cols-3 divide-x divide-x-reverse divide-crm-g100">
         <div className="px-3 py-4 sm:px-7"><p className="text-xs text-crm-g500">منابع موفق</p><p className="mt-1 text-lg font-bold tabular-nums text-crm-g900">{success}<span className="text-xs font-normal text-crm-g500"> / {selected.length.toLocaleString('fa-IR')}</span></p></div>
         <div className="px-3 py-4 sm:px-7"><p className="text-xs text-crm-g500">آخرین دریافت</p><p className="mt-1 text-sm font-bold text-crm-g900">{lastRead?new Date(lastRead).toLocaleTimeString('fa-IR'):'—'}</p></div>
         <div className="px-3 py-4 sm:px-7"><p className="text-xs text-crm-g500">سطح دسترسی</p><p className="mt-1 flex items-center gap-1 text-xs font-bold text-crm-brand-hover"><ShieldCheck size={16}/> فقط خواندنی</p></div>
       </div>
     </header>
     <form onSubmit={submit} noValidate autoComplete="off" className="space-y-4">
       <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
         <section className="rounded-2xl border border-crm-g200 bg-white p-5 shadow-sm sm:p-6">
           <div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-crm-brand-soft text-sm font-bold text-crm-brand-hover">۱</span><h3 className="text-base font-bold text-crm-g900">اطلاعات اتصال</h3></div>
           <p className="mt-2 text-xs leading-6 text-crm-g500">توکن و کلید را از وب‌سرویس سپیدیار دریافت و در این بخش وارد کنید.</p>
           <div className="mt-4"><span className="text-xs font-semibold text-crm-g700">آدرس وب‌سرویس تأییدشده</span><p dir="ltr" className="mt-2 break-all rounded-xl border border-crm-g200 bg-crm-g50 p-3 text-left text-xs text-crm-g700">{origin||'هنوز روی سرور ثبت نشده است'}</p></div>
           <label className="mt-4 block text-sm font-semibold text-crm-g700">Login Token<div className="flex items-end gap-2"><input ref={token} type={showToken?'text':'password'} dir="ltr" autoComplete="off" maxLength={4096} disabled={!editable} onChange={resetVerification} className={inputClass} placeholder={connected?'Active session':'JWT token'}/><button type="button" disabled={!editable} onClick={()=>setShowToken(x=>!x)} className="h-11 shrink-0 rounded-xl border border-crm-g200 px-3 text-xs font-medium disabled:opacity-50">{showToken?'پنهان':'نمایش'}</button></div></label>
           <label className="mt-4 block text-sm font-semibold text-crm-g700">API Key <span className="text-xs font-normal text-crm-g500">— فقط درگاه دارای کلید</span><input ref={key} type="password" dir="ltr" autoComplete="off" maxLength={1024} disabled={!editable||(enabled&&!gatewayKeyRequired)} onChange={resetVerification} className={inputClass} placeholder={enabled&&!gatewayKeyRequired?'Not required':'API key'}/></label>
           {enabled&&!gatewayKeyRequired&&<p className="mt-2 text-xs leading-5 text-crm-g500">در اتصال مستقیم نسخه ۱۰۱، API Key ارسال نمی‌شود؛ امضای دستگاه و JWT استفاده می‌شوند.</p>}
           {error&&<p role="alert" className="mt-4 rounded-xl border border-crm-danger-soft bg-crm-danger-soft p-3 text-xs leading-6 text-crm-danger">{error}</p>}
           <button type="button" disabled={!editable} onClick={()=>void testConnection()} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-crm-brand-hover px-4 font-bold text-white transition-colors hover:bg-crm-brand-hover disabled:cursor-not-allowed disabled:opacity-50">{checking?<RefreshCw className="animate-spin" size={17}/>:<ShieldCheck size={18}/>} {checking?'در حال بررسی ارتباط…':'آزمون اتصال'}</button>
           {connected&&<p role="status" className="mt-3 flex items-center gap-2 text-sm font-semibold text-crm-brand-hover"><CheckCircle2 size={17}/> نسخهٔ ۱۰۱ و توکن سپیدیار تأیید شدند</p>}
         </section>
         <aside className="rounded-2xl border border-crm-g200 bg-white p-5 shadow-sm sm:p-6">
           <div className="flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-sm font-bold text-crm-g900"><Database size={18} className="text-crm-brand-hover"/> سلامت اتصال</h3><button type="button" disabled={disabled} onClick={()=>{resetVerification();setEnabled(false);setConnectionStatus('loading');setStatusVersion(v=>v+1);}} className="rounded-lg p-2 text-crm-g600 hover:bg-crm-g100 disabled:opacity-40" aria-label="بررسی مجدد تنظیمات"><RefreshCw size={17}/></button></div>
           {!enabled&&<div role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-crm-warning-soft bg-crm-warning-soft p-3 text-xs leading-6 text-crm-warning"><AlertCircle size={17} className="mt-1 shrink-0"/><div><strong>پیکربندی اولیه لازم است</strong><p>{setupMessage[connectionStatus]||setupMessage.unavailable}</p><p>مدیر سرور باید مقصد HTTPS و هویت دستگاه ثبت‌شده را تأیید کند. هیچ درخواستی پیش از آن ارسال نمی‌شود.</p></div></div>}
           <div className="mt-3 divide-y divide-crm-g100">{Object.entries(checkNames).map(([id,label])=><div key={id} className="flex items-center justify-between gap-2 py-2.5 text-xs"><span className="text-crm-g600">{label}</span><span className={'flex items-center gap-1 font-semibold '+(checks[id]?'text-crm-brand-hover':'text-crm-g500')}>{checks[id]?<CheckCircle2 size={14}/>:<LockKeyhole size={13}/>} {checks[id]?'آماده':'در انتظار تنظیم'}</span></div>)}</div>
           <div className="mt-3 rounded-xl bg-crm-g50 p-3 text-xs leading-6 text-crm-g600"><ShieldCheck size={16} className="mb-1 text-crm-brand-hover"/>تمام ارتباط با سپیدیار از نوع GET است. اطلاعات محرمانه به‌صورت دائمی ذخیره نمی‌شوند.</div>
         </aside>
       </div>
       <section className="rounded-2xl border border-crm-g200 bg-white p-5 shadow-sm sm:p-6">
         <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-crm-brand-soft text-sm font-bold text-crm-brand-hover">۲</span><div><h3 className="text-base font-bold text-crm-g900">منابع اطلاعاتی</h3><p className="mt-1 text-xs text-crm-g500">{selected.length} منبع انتخاب شده</p></div></div><div className="flex gap-2"><button type="button" disabled={!editable} onClick={()=>setSelected((enabled?available:all).filter(k=>!isReference(k)))} className="rounded-lg border border-crm-g200 px-3 py-2 text-xs font-semibold disabled:opacity-40">انتخاب همه منابع</button><button type="button" disabled={!editable} onClick={()=>setSelected([])} className="rounded-lg px-3 py-2 text-xs text-crm-g600 disabled:opacity-40">لغو انتخاب</button></div></div>
         {sourceCards(all.filter(k=>!isReference(k)))}
         <details className="mt-4 border-t border-crm-g100 pt-4">
           <summary className="cursor-pointer text-sm font-semibold text-crm-g800">داده‌های مرجع سپیدیار</summary>
           <p className="mt-2 text-xs leading-6 text-crm-g600">برای بررسی واحد، نوع فروش و ارز، منابع مرجع را انتخاب کنید. در نتایج تا ۵۰۰۰ ردیف، نام مرجع فقط در صورت تطبیق دقیق نمایش داده می‌شود. سقف دریافت برداشته شده است؛ امکان انتخاب هر ۱۳ منبع وجود دارد.</p>
           {sourceCards(all.filter(isReference))}
         </details>
         {durableAvailable&&<div className="mt-4 rounded-xl border border-crm-g200 bg-crm-g50 p-4">
           <h3 className="font-bold text-sm text-crm-g900">همگام‌سازی دائمی سرور</h3>
           <p className="mt-2 text-xs leading-6 text-crm-g600">کلیدها به صورت رمزنگاری‌شده ذخیره می‌شوند. داده‌های انتخابی مستقل از باز بودن این صفحه خوانده و در CRM ذخیره می‌شوند.</p>
           <p className="mt-2 text-sm" role="status">{durable?.enabled?'فعال — '+(({pending:'در انتظار دریافت',running:'در حال دریافت',ok:'دریافت موفق',partial:'دریافت ناقص',failed:'خطا',authorization_required:'نیازمند توکن جدید'} as Record<string,string>)[durable.state]||'وضعیت نامشخص'):'غیرفعال یا وضعیت نامشخص'}</p>
           {durable?.resources?.map(item=><div key={item.resource} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-crm-g200 bg-white px-3 py-2 text-xs"><span className="font-semibold text-crm-g800">{labels[item.resource as Kind]||item.resource}</span><span className="text-crm-g500">{item.row_count.toLocaleString('fa-IR')} رکورد · {new Date(item.read_at).toLocaleString('fa-IR')}{item.current_generation?'':' · دریافت قبلی'}</span><button type="button" disabled={storedBusy} onClick={()=>void loadStoredResource(item.resource as Kind)} className="rounded-md border border-crm-g300 px-3 py-2 font-semibold text-crm-g700 disabled:opacity-40">{storedBusy&&storedResource===item.resource?'در حال دریافت…':'نمایش داده ذخیره‌شده'}</button></div>)}
           {durableError&&<p role="alert" className="mt-2 text-xs text-crm-danger">{durableError}</p>}
           {storedResource&&<div className="mt-3 rounded-xl border border-crm-g200 bg-white p-3"><div className="flex items-center justify-between gap-2"><h4 className="font-bold text-sm text-crm-g900">داده ذخیره‌شده: {labels[storedResource]}</h4><button type="button" onClick={()=>{setStoredResource(null);setStoredData(null);setStoredError('');}} className="rounded border px-2 py-1 text-xs">بستن</button></div>{storedError&&<p role="status" className="mt-2 text-xs text-crm-warning">{storedError}</p>}{storedData&&<><p className="mt-2 text-xs text-crm-g500">{storedData.total.toLocaleString('fa-IR')} رکورد · ردیف‌های {(storedOffset+1).toLocaleString('fa-IR')} تا {Math.min(storedOffset+storedData.sample.length,storedData.total).toLocaleString('fa-IR')} · {sourceReadTime(storedData.readAt)||'زمان نامشخص'}</p><div className="mt-2"><ResourceRows data={storedData}/></div><div className="mt-3 flex items-center justify-between gap-2"><button type="button" disabled={storedBusy||storedOffset===0} onClick={()=>void loadStoredResource(storedResource!,Math.max(0,storedOffset-50))} className="rounded-md border px-3 py-2 text-xs disabled:opacity-40">۵۰ رکورد قبلی</button><button type="button" disabled={storedBusy||!storedHasMore} onClick={()=>void loadStoredResource(storedResource!,storedOffset+50)} className="rounded-md border px-3 py-2 text-xs disabled:opacity-40">۵۰ رکورد بعدی</button></div></>}</div>}
           <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={!canRead||!selected.length||durableBusy} onClick={()=>void updateDurable(true)} className="rounded-lg bg-crm-brand-hover px-4 py-2 text-xs font-bold text-white disabled:opacity-40">ذخیره و فعال‌سازی خودکار</button>
           <button type="button" disabled={!durable?.enabled||durableBusy} onClick={()=>void updateDurable(false)} className="rounded-lg border border-crm-g300 px-4 py-2 text-xs disabled:opacity-40">توقف همگام‌سازی</button></div>
         </div>}
         <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-crm-g100 pt-4"><p className="text-xs leading-6 text-crm-g500">{connected?'اطلاعات به صورت زنده خوانده می‌شوند.':'برای دریافت، ابتدا اتصال را تأیید کنید.'}</p><div className="flex flex-wrap gap-2">{connected&&<button type="button" disabled={disabled} onClick={disconnect} className="rounded-xl border border-crm-g200 px-3 py-3 text-xs text-crm-g700">قطع اتصال</button>}<button type="submit" disabled={!canRead||!selected.length||selected.some(k=>!available.includes(k))} className="min-h-11 rounded-xl bg-crm-brand-hover px-5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">{busy?'در حال دریافت…':'دریافت منابع انتخابی'}</button></div></div>
       </section>
     </form>
     {results.length>0&&<section className="space-y-3 rounded-2xl border border-crm-g200 bg-white p-5 shadow-sm"><h3 className="font-bold text-crm-g900">۳. نتایج دریافت از سپیدیار</h3>
       {detailError&&<p role="alert" className="text-sm text-crm-danger">{detailError}</p>}
       {detail&&<section ref={detailBox} tabIndex={-1} aria-label="جزئیات سند سپیدیار" className="space-y-3 rounded-xl border border-crm-brand-line bg-crm-brand-soft/40 p-4">
         <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold">{labels[detail.kind]}، شمارهٔ {detail.data.header.number}</h4>
         <button type="button" className="rounded border px-3 py-2 text-sm" onClick={()=>setDetail(null)}>بستن جزئیات</button></div>
         <p className="text-xs text-crm-g600">شناسهٔ مشتری: {detail.data.header.customerId} · خواندن: {sourceReadTime(detail.data.readAt)??'نامشخص'} · پرداخت از این پاسخ تأیید نمی‌شود.</p>
         {detail.data.items.length>0?<div className="overflow-x-auto"><table className="min-w-full text-right text-sm"><thead><tr>{['شناسهٔ کالا','تعداد','فی','مبلغ ناخالص'].map(title=><th key={title} className="whitespace-nowrap p-2">{title}</th>)}</tr></thead>
          <tbody>{detail.data.items.map(line=><tr key={line.lineId} className="border-t">{[line.itemId,line.quantity,line.fee,line.amount].map((value,index)=><td key={index} className="p-2">{value.toLocaleString('fa-IR')}</td>)}</tr>)}</tbody></table></div>:<p className="text-sm">سپیدیار برای این سند قلمی برنگرداند.</p>}
       </section>}
{results.map(item=><div key={item.resource} className="rounded-xl border border-crm-g200 p-4"><h4 className="mb-3 font-semibold">{labels[item.resource]}</h4>{item.ok&&item.data?<ResourceRows data={item.data} disabled={disabled} onDetail={item.resource==='proformas'||item.resource==='invoices'?(id,customerId)=>void openDocument(item.resource,id,customerId):undefined}/>:<p className="text-sm text-crm-danger">{readError(item.code)}</p>}{item.ok&&item.resource==='invoices'&&<p className="mt-2 text-xs text-crm-g500">روش پرداخت و تسویه در این پاسخ تأیید نشده است.</p>}</div>)}</section>}
   </section>;
 }
 if(!enabled&&!central)return null;
 const available=Array.from(new Set<Kind>(customersEnabled?['customers',...kinds]:kinds.filter(k=>k!=='customers')));
 return <section className={central?'space-y-4 rounded-2xl border border-crm-g200 bg-white p-4 shadow-sm md:p-6':'space-y-2 rounded-lg border border-crm-g200 bg-white p-3'} dir="rtl" aria-busy={busy}>
   <h3 className="font-bold">{central?'انتخاب داده‌های سپیدیار':`خواندن زنده از سپیدیار: ${kinds.map(k=>labels[k]).join('، ')}`}</h3>
   <p className="text-sm leading-6 text-crm-g600">خواندن از دادهٔ واقعی سپیدیار، بدون تغییر در سپیدیار یا ذخیرهٔ کپی در CRM.</p>
   {central&&<p role="status" className={enabled?'rounded-xl bg-crm-success-soft p-3 text-sm text-crm-success':'rounded-xl bg-crm-warning-soft p-3 text-sm text-crm-warning'}>{enabled?'تنظیمات CRM آماده است. با خواندن داده، اتصال به سپیدیار بررسی می‌شود.':setupMessage[connectionStatus]||setupMessage.unavailable}</p>}
   {central&&<p>خواندن خودکارِ بخش‌های انتخاب‌شده تا ۳۰ دقیقه با نشست موقت CRM فعال است. پس از خروج یا بازخوانی مرورگر دوباره توکن وارد کنید.</p>}
   {central&&results.length>0&&<button type="button" onClick={()=>{clearSepidarLiveRead();setResults([]);setLastRead(null);}}>قطع خواندن خودکار</button>}
   {lastRead!==null&&<p>آخرین خواندن موفق: {new Date(lastRead).toLocaleTimeString('fa-IR')}</p>}
   {central&&!liveOnly&&<form onSubmit={submit} noValidate autoComplete="off" className="grid gap-3 rounded-xl bg-crm-g50 p-3 md:grid-cols-2 md:p-4">
     {central&&<fieldset className="flex flex-wrap gap-2 md:col-span-2" disabled={busy||!enabled}>
       <legend>بخش‌هایی که خوانده شوند (حداکثر ۷ منبع در هر چرخه)</legend>
       <button type="button" className="rounded border px-3" onClick={()=>setSelected([...available].slice(0,selectionLimit))}>انتخاب منابع اصلی</button><button type="button" className="rounded border px-3" onClick={()=>setSelected([])}>لغو انتخاب</button>
       {available.map(k=><label key={k} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-crm-g200 bg-white px-3 text-sm">
         <input type="checkbox" checked={selected.includes(k)} onChange={event=>{
           const checked=event.target.checked;
           setSelected(previous=>checked?(previous.includes(k)||previous.length>=selectionLimit?previous:[...previous,k]):previous.filter(x=>x!==k));
         }} />{labels[k]}
       </label>)}
     </fieldset>}
     {gatewayKeyRequired&&<label>API Key<input ref={key} type="password" autoComplete="off" dir="ltr" maxLength={1024} required={gatewayKeyRequired}
       placeholder={gatewayKeyRequired?'کلید درگاه تأییدشده':'فقط برای درگاهی که کلید آن روی سرور تنظیم شده'} className="block rounded border p-2" /></label>}
     {central&&enabled&&!gatewayKeyRequired&&<small>در اتصال مستقیم API ۱۰۱، توکن و امضای دستگاه تنظیم‌شده روی سرور استفاده می‌شوند؛ API Key ارسال نمی‌شود.</small>}
     {!central&&kinds.length>1&&<label>بخش<select value={resource} disabled={busy} onChange={event=>{setResource(event.target.value as Kind);setData(null);setError('');}} className="block rounded border p-2">{kinds.map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label>}
     <label>Login Token<input ref={token} type="password" dir="ltr" maxLength={4096} required className="block rounded border p-2" /></label>
     <button type="submit" className="min-h-11 rounded-xl bg-crm-brand-hover px-4 font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-crm-brand-hover disabled:opacity-60 md:col-span-2" disabled={busy}>{busy?'در حال خواندن از سپیدیار…':'خواندن داده‌های انتخاب‌شده'}</button>
   </form>}
   {busy&&<p role="status" className="rounded-lg bg-crm-brand-soft p-3 text-sm text-crm-brand-hover">درخواست ارسال شد؛ منتظر پاسخ سپیدیار هستیم.</p>}
   {error&&<p role="alert" className="rounded-lg border border-crm-danger-soft bg-crm-danger-soft p-3 text-sm text-crm-danger">{error}</p>}
   {results.map(item=><div key={item.resource} className="rounded border p-2">
     <strong>{labels[item.resource]}</strong>
     {item.ok&&item.data?<><ResourceRows data={item.data} />
       {item.resource==='invoices'&&<p>روش پرداخت و تسویه در این پاسخ تأیید نشده است.</p>}</>:
       <p className="text-sm text-crm-danger">{readError(item.code)}</p>}
   </div>)}
   {data&&<div className="space-y-2">
     <p className="text-xs text-crm-g600">زمان دریافت این منبع: {sourceReadTime(data.readAt)??'نامشخص'}</p>
     <p role="status">تعداد دریافتی: {data.total}؛ نمایش: {data.sample.length}</p>
     {data.sample.length>0&&<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{Object.keys(data.sample[0]).map(k=><th key={k} className="p-2 text-right">{fields[k]||k}</th>)}</tr></thead>
     <tbody>{data.sample.map((row,i)=><tr key={i} className="border-t">{Object.keys(data.sample[0]).map(k=><td key={k} className="p-2">{row[k]===null?'—':typeof row[k]==='boolean'?(row[k]?'بله':'خیر'):row[k]}</td>)}</tr>)}</tbody></table></div>}
     {resource==='invoices'&&<p>روش پرداخت و تسویه در این پاسخ تأیید نشده است.</p>}
   </div>}
 </section>;
}
