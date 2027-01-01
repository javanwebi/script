import {useEffect,useState} from 'react';
import {getStaffBearerToken} from '../services/crmApi';
import {Database,RefreshCw,AlertCircle,ChevronDown} from 'lucide-react';

export type Resource='customers'|'products'|'warehouses'|'stockSummary'|'partyPhones'|'partyAddresses'|'itemStocks'|'units'|'saleTypes'|'locations'|'currencies';
type Props={resource:Resource;contactId?:string};
type Result={status:string;syncEnabled?:boolean;syncState?:string;generation?:number;records:Record<string,unknown>[];total:number;readAt:string|null;lastSuccessAt:string|null;errorCode:string|null;sourceRowCount:number|null;snapshotRowCount?:number|null;snapshotTracked?:boolean;mirrorStatus:'matched'|'mismatch'|'not_comparable';page:number;pageSize:number;totalPages:number;hasMore:boolean};
const config:Record<Resource,{title:string;empty:string;columns:Array<[string,string]>}>={
 customers:{title:'مشتریان سپیدیار',empty:'مشتری‌ای از سپیدیار دریافت نشده است.',columns:[['external_id','شناسه منبع'],['name','نام مشتری'],['type','نوع'],['phone','تلفن'],['email','ایمیل'],['customer_code','کد مشتری'],['accounting_code','کد حسابداری'],['city','شهر'],['address','نشانی'],['payment_profile_credit_limit','سقف اعتبار']]},
 products:{title:'کالاهای مرجع سپیدیار',empty:'هنوز کالایی از سپیدیار دریافت نشده است.',columns:[
  ['external_id','شناسه سپیدار'],['code','کد کالا'],['title','عنوان کالا'],['unit_title','واحد'],['unit_ref','شناسه واحد'],['is_active','فعال']
 ]},
 warehouses:{title:'انبارهای سپیدیار',empty:'هنوز انباری از سپیدیار دریافت نشده است.',columns:[
  ['external_id','شناسه سپیدار'],['code','کد انبار'],['title','عنوان انبار'],['phone','تلفن'],['address','نشانی'],['is_active','فعال']
 ]},
 stockSummary:{title:'موجودی کالا در انبارهای سپیدیار',empty:'هنوز موجودی از سپیدیار دریافت نشده است.',columns:[
  ['item_ref','شناسه کالا'],['item_code','کد کالا'],['item_title','عنوان کالا'],['warehouse_ref','شناسه انبار'],['stock_title','انبار'],['quantity','موجودی'],['unit_title','واحد'],['fiscal_year_title','سال مالی']
 ]},
 partyPhones:{title:'شماره تماس اشخاص سپیدیار',empty:'شماره تماسی دریافت نشده است.',columns:[['external_id','شناسه'],['party_ref','شناسه مشتری'],['is_main','اصلی'],['type_code','نوع'],['phone','شماره تماس']]},
 partyAddresses:{title:'نشانی اشخاص سپیدیار',empty:'آدرسی دریافت نشده است.',columns:[['external_id','شناسه'],['party_ref','شناسه مشتری'],['address','نشانی'],['location_ref','منطقه'],['zip_code','کد پستی'],['city_title','شهر'],['province_title','استان']]},
 itemStocks:{title:'ارتباط کالا و انبار',empty:'جزئیات کالا و انبار دریافت نشده است.',columns:[['external_id','شناسه'],['item_ref','شناسه کالا'],['item_code','کد کالا'],['item_title','کالا'],['stock_ref','شناسه انبار'],['stock_code','کد انبار'],['stock_title','انبار']]},
 units:{title:'واحدهای اندازه‌گیری',empty:'واحدی دریافت نشده است.',columns:[['external_id','شناسه'],['title','عنوان واحد']]},
 saleTypes:{title:'انواع فروش',empty:'نوع فروشی دریافت نشده است.',columns:[['external_id','شناسه'],['number','شماره'],['title','عنوان']]},
 locations:{title:'مناطق جغرافیایی',empty:'منطقه‌ای دریافت نشده است.',columns:[['external_id','شناسه'],['title','عنوان'],['parent_ref','منطقه والد']]},
 currencies:{title:'ارزها',empty:'ارزی دریافت نشده است.',columns:[['external_id','شناسه'],['title','عنوان ارز']]}
};
const format=(value:unknown)=>typeof value==='boolean'?(value?'بله':'خیر'):value===null||value===undefined||value===''?'—':typeof value==='number'?value.toLocaleString('fa-IR'):typeof value==='object'?JSON.stringify(value):String(value);
const dateLabel=(value:unknown)=>{if(!value)return 'ثبت نشده';const parsed=new Date(String(value));return Number.isFinite(parsed.getTime())?parsed.toLocaleString('fa-IR',{timeZone:'Asia/Tehran'}):'تاریخ نامعتبر';};
const statusText:Record<string,string>={ok:'آخرین دریافت موفق',disabled:'همگام‌سازی سپیدیار غیرفعال است؛ داده زیر آخرین نسخه ذخیره‌شده و غیرزنده است',failed:'آخرین دریافت ناموفق؛ snapshot قبلی حفظ شده',pending:'هنوز snapshot موفقی ثبت نشده',not_configured:'اتصال V1 پیکربندی نشده',not_selected:'این منبع انتخاب نشده',not_linked:'این مشتری به منبع فعال سپیدیار متصل نیست',stale:'داده قدیمی',authorization_required:'نیازمند احراز هویت مجدد',mirror_incomplete:'تعداد snapshot و آینه CRM برابر نیست'};
export function SepidyarV1OperationalDataDisclosure({resource,contactId}:Props){
 const [open,setOpen]=useState(false);
 const meta=config[resource];
 return <section className="overflow-hidden rounded-xl border border-crm-g200 bg-white">
  <button type="button" aria-expanded={open} onClick={()=>setOpen(value=>!value)}
   className="flex w-full items-center justify-between gap-3 px-4 py-3 text-right hover:bg-crm-g50">
   <span className="text-sm font-semibold text-crm-g800">{meta.title}</span>
   <ChevronDown size={16} className={open?'rotate-180 transition-transform':'transition-transform'}/>
  </button>
  {open&&<div className="border-t border-crm-g100 p-3"><SepidyarV1OperationalDataPanel key={contactId??resource} resource={resource} contactId={contactId}/></div>}
 </section>;
}

export default function SepidyarV1OperationalDataPanel({resource,contactId}:Props){
 const [page,setPage]=useState(1);
 const [data,setData]=useState<Result|null>(null);
 const [error,setError]=useState('');
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  const onResourceUpdated=(event:Event)=>{
   const detail=(event as CustomEvent<{resource?:string}>).detail;
   if(detail?.resource===resource)setRefresh(value=>value+1);
  };
  const onFocus=()=>setRefresh(value=>value+1);
  window.addEventListener('crm:sepidyar-resource-updated',onResourceUpdated);
  window.addEventListener('focus',onFocus);
  return()=>{window.removeEventListener('crm:sepidyar-resource-updated',onResourceUpdated);window.removeEventListener('focus',onFocus);};
 },[resource]);
 useEffect(()=>{
  const controller=new AbortController();
  setError('');
  const headers=new Headers();
  const token=getStaffBearerToken();if(token)headers.set('Authorization',`Bearer ${token}`);
  const query=new URLSearchParams({page:String(page),pageSize:'50'});
  if(contactId)query.set('contactId',contactId);
  fetch(`/api/crm/sepidyar-v1/resources/${resource}?${query.toString()}`,{
   headers,credentials:'same-origin',cache:'no-store',signal:controller.signal
  }).then(async response=>{
   const body=await response.json().catch(()=>null);
   if(response.status===403)throw new Error('V1_RESOURCE_FORBIDDEN');
   if(!response.ok||!body?.ok)throw new Error('V1_RESOURCE_READ_FAILED');
   if(!controller.signal.aborted)setData(body.data as Result);
  }).catch((failure:unknown)=>{
   if(!controller.signal.aborted)setError(failure instanceof Error&&failure.message==='V1_RESOURCE_FORBIDDEN'?'شما مجوز مشاهده این اطلاعات مرجع را ندارید.':'دریافت اطلاعات منبع از CRM انجام نشد.');
  });
  return()=>controller.abort();
 },[resource,contactId,page,refresh]);
 const meta=config[resource];
 return <section className="rounded-xl border border-crm-g200 bg-white p-4 shadow-sm" dir="rtl">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div><h3 className="text-sm font-bold text-crm-g900">{meta.title}</h3>
    <p className="mt-1 text-xs text-crm-g500">منبع مرجع سپیدیار V1؛ فقط‌خواندنی. داده ناموجود یا قدیمی به قیمت صفر یا گرید دیگر تبدیل نمی‌شود.</p></div>
   <button type="button" onClick={()=>setRefresh(x=>x+1)} className="inline-flex items-center gap-1 rounded-lg border border-crm-g200 px-3 py-2 text-xs"><RefreshCw size={14}/>بازخوانی</button>
  </div>
  {!data&&!error&&<p role="status" className="mt-3 text-xs text-crm-g500">در حال دریافت اطلاعات…</p>}
  {error&&<p role="alert" className="mt-3 flex items-center gap-2 rounded-lg bg-crm-danger-soft p-3 text-xs text-crm-danger"><AlertCircle size={15}/>{error}</p>}
  {data&&<>
   {(()=>{const last=Date.parse(String(data.lastSuccessAt||''));const stale=!Number.isFinite(last)||Date.now()-last>5*60*1000;const mismatch=data.mirrorStatus==='mismatch';const status=data.status==='ok'&&mismatch?'mirror_incomplete':data.status==='ok'&&stale?'stale':data.status;return <div className={'mt-3 rounded-lg p-3 text-xs '+(status==='ok'?'bg-crm-success-soft text-crm-success':'bg-crm-warning-soft text-crm-warning')}>
    <div className="font-bold">{statusText[status]??status}</div>
    <div className="mt-1">ردیف‌های مرجع قابل نمایش: {data.total.toLocaleString('fa-IR')}{data.sourceRowCount!==null&&data.sourceRowCount!==undefined?' · تعداد آخرین دریافت ثبت‌شده: '+data.sourceRowCount.toLocaleString('fa-IR'):''}{data.snapshotTracked?(data.snapshotRowCount!==null&&data.snapshotRowCount!==undefined?' · ردیف‌های snapshot: '+data.snapshotRowCount.toLocaleString('fa-IR'):' · snapshot نسل فعال: ثبت نشده'):''}</div>
    <div className="mt-1">آخرین دریافت موفق: {dateLabel(data.lastSuccessAt)} · زمان ثبت داده: {dateLabel(data.readAt)}</div>
    {mismatch&&<p className="mt-2 font-semibold">هشدار: تعداد snapshot سپیدار با ردیف‌های قابل نمایش CRM تطبیق ندارد؛ از این داده برای قیمت‌گذاری یا رزرو استفاده نکنید.</p>}
    {data.status==='pending'&&<p className="mt-2">صفر بودن ردیف‌های محلی به معنی صفر بودن اطلاعات سپیدار نیست؛ تا ثبت snapshot موفق، داده منبع تأیید نشده است.</p>}
    {data.syncEnabled===false&&<p className="mt-2 font-semibold">این اطلاعات صرفاً آخرین داده باقی‌مانده در CRM است؛ تا فعال‌شدن Sync و ثبت دریافت موفق جدید، برای قیمت‌گذاری یا رزرو قطعی قابل اتکا نیست.</p>}{data.syncState&&<div className="mt-1">وضعیت آخرین چرخه: {data.syncState} · نسل همگام‌سازی: {Number(data.generation||0).toLocaleString('fa-IR')}</div>}{data.errorCode&&<div className="mt-1">کد خطا: {data.errorCode}</div>}
   </div>;})()}
   {data.records.length?<div className="mt-3 overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-xs"><thead className="bg-crm-g50"><tr>{meta.columns.map(([key,label])=><th key={key} className="p-2 font-semibold">{label}</th>)}</tr></thead><tbody>
    {data.records.map((row,index)=><tr key={String(row.external_id??index)} className="border-b border-crm-g100">{meta.columns.map(([key])=><td key={key} className="p-2">{format(row[key])}</td>)}</tr>)}
   </tbody></table></div>:<p className="mt-3 text-xs text-crm-g500">{meta.empty}</p>}
   <div className="mt-3 flex items-center justify-between text-xs text-crm-g500">
    <button type="button" disabled={page<=1} onClick={()=>setPage(x=>Math.max(1,x-1))} className="rounded border px-3 py-2 disabled:opacity-40">قبلی</button>
    <span>صفحه {page.toLocaleString('fa-IR')} از {Math.max(1,data.totalPages).toLocaleString('fa-IR')}</span>
    <button type="button" disabled={!data.hasMore} onClick={()=>setPage(x=>x+1)} className="rounded border px-3 py-2 disabled:opacity-40">بعدی</button>
   </div>
  </>}
 </section>;
}
