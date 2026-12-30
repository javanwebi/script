import React from 'react';
import { ArrowDownLeft, ChevronDown, ChevronLeft, ChevronRight, FileText, ReceiptText, RefreshCw, Loader2, AlertCircle, Package } from 'lucide-react';
import { toPersianDigits } from '../../utils/persian';

type Row = Record<string, any>;
type Props = {
  documents: Row[]; total: number; counts: {quotations:number;invoices:number;returnedInvoices:number};
  countsAvailable:boolean; status:string; page:number; hasMore:boolean;
  onPage:(page:number)=>void; onRefresh:()=>void;
};
const types = {
  quotations: { label:'پیش‌فاکتور', icon:FileText, tone:'bg-orange-50 text-orange-800' },
  invoices: { label:'فاکتور فروش', icon:ReceiptText, tone:'bg-emerald-50 text-emerald-800' },
  returnedInvoices: { label:'برگشت از فروش', icon:ArrowDownLeft, tone:'bg-rose-50 text-rose-800' },
};
const hasNumber=(v:unknown)=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));
const money=(v:unknown)=>hasNumber(v)?new Intl.NumberFormat('fa-IR',{maximumFractionDigits:4}).format(Number(v)):'—';
const date=(v:unknown)=>{
  if(!v)return '—';
  const raw=String(v);
  // Sepidyar may already supply a Jalali date; do not reinterpret it as Gregorian.
  if(/^(13|14)\d{2}[-/]\d{1,2}[-/]\d{1,2}/.test(raw))return toPersianDigits(raw);
  const parsed=new Date(raw);
  return Number.isNaN(parsed.getTime())?toPersianDigits(raw):parsed.toLocaleDateString('fa-IR');
};
const currency=(d:Row)=>d.currency_title||d.currencyTitle||(d.currency_ref!=null?'ارز '+toPersianDigits(d.currency_ref):'واحد پول ثبت نشده');
const kindOf=(resource:string)=>resource==='quotations'||resource==='quotation'?types.quotations:resource==='invoices'||resource==='invoice'?types.invoices:resource==='returnedInvoices'||resource==='returnedInvoice'?types.returnedInvoices:{label:'سند حسابداری',icon:FileText,tone:'bg-slate-100 text-slate-700'};
const itemAmount=(i:Row)=>i.net_price??i.netPrice??i.totalPrice??i.price??i.amount;

function StockDetails({item}:{item:Row}){
  if(!Array.isArray(item.stocks)||!item.stocks.length)return null;
  return <details className="mt-2 text-xs text-slate-600">
    <summary className="cursor-pointer font-medium">موجودی گزارش‌شده انبارها ({toPersianDigits(item.stocks.length)})</summary>
    <div className="mt-2 space-y-1 rounded-lg bg-slate-50 p-2">{item.stocks.map((stock:Row,index:number)=><div key={String(stock.position??index)} className="flex flex-wrap justify-between gap-2">
      <span>{stock.stock_title||stock.stock_code||(stock.stock_ref?'انبار '+toPersianDigits(stock.stock_ref):'انبار نامشخص')}</span>
      <span>{money(stock.quantity)} {stock.unit_title||item.unit_title||''}</span>
    </div>)}</div>
  </details>;
}
function DocumentRow({doc}:{doc:Row}){
  const kind=kindOf(doc.resource), Icon=kind.icon;
  const items:Row[]=Array.isArray(doc.items)?doc.items:[];
  const total=doc.net_price??doc.price;
  const currencyLabel=currency(doc);
  const fields=[['price','مبلغ ناخالص'],['discount','تخفیف'],['addition','افزوده‌ها'],['tax','مالیات'],['duty','عوارض']] as const;
  const financials=fields.filter(([key])=>hasNumber(doc[key]));
  return <details className="group rounded-xl border border-slate-200 bg-white transition-colors open:border-orange-200">
    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-4 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-orange-500 [&::-webkit-details-marker]:hidden sm:flex-nowrap">
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${kind.tone}`}><Icon className="h-5 w-5" aria-hidden="true"/></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-bold text-slate-900">{kind.label} <bdi>{toPersianDigits(doc.document_number??doc.external_id)}</bdi></h4>
          {doc.closed===true&&<span className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">بسته‌شده</span>}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500"><span>{date(doc.document_date)}</span><span>{toPersianDigits(doc.item_count??items.length)} قلم</span></div>
      </div>
      <div className="min-w-0 max-w-full text-left sm:shrink-0">
        <div className="break-all text-sm font-bold text-slate-900 tabular-nums sm:text-base">{hasNumber(total)?money(total):'مبلغ در دسترس نیست'}</div>
        {hasNumber(total)&&<div className="mt-0.5 text-xs text-slate-500">{currencyLabel}</div>}
      </div>
      <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true"/>
    </summary>
    <div className="border-t border-slate-200 p-4 sm:p-5">
      <div className="mb-5 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
        {[['شماره سند',toPersianDigits(doc.document_number??doc.external_id)],['تاریخ صدور',date(doc.document_date)],['اعتبار تا',date(doc.expiration_date)],['مشتری',doc.customer_name||'—'],['تعداد اقلام',toPersianDigits(doc.item_count??items.length)],['مرجع پیش‌فاکتور',doc.quotation_ref!=null?toPersianDigits(doc.quotation_ref):'—']].map(([label,value])=><div key={label} className="min-w-0"><span className="text-xs text-slate-500">{label}</span><div className="mt-1 break-words text-sm font-semibold text-slate-800">{value}</div></div>)}
      </div>
      <div className="mb-3 flex items-center gap-2"><Package className="h-4 w-4 text-slate-500"/><h5 className="text-sm font-bold text-slate-900">ریز اقلام سند</h5></div>
      {items.length===0?<p className="rounded-lg border border-slate-200 p-4 text-sm text-slate-500">ریز اقلام برای این سند در دسترس نیست.</p>:
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[560px] text-right text-xs">
          <thead className="bg-slate-50 text-slate-600"><tr>{['کالا / کد کالا','تعداد / واحد','قیمت واحد','تخفیف','مبلغ ردیف'].map(label=><th key={label} scope="col" className="whitespace-nowrap px-3 py-3 font-semibold">{label}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-200">{items.map((item,index)=><tr key={String(item.external_id??index)} className="align-top even:bg-slate-50/50">
            <td className="min-w-[155px] px-3 py-3"><div className="font-semibold leading-6 text-slate-800">{item.item_title||item.productName||item.title||item.name||item.itemName||item.item_code||'کالای سپیدار'}</div><bdi className="text-xs text-slate-500">{item.item_code||item.sku||item.code||'—'}</bdi><StockDetails item={item}/></td>
            <td className="whitespace-nowrap px-3 py-3 tabular-nums">{money(item.quantity??item.qty)} {item.unit_title||item.unit||''}</td>
            <td className="whitespace-nowrap px-3 py-3 tabular-nums">{money(item.fee??item.unitPrice)}</td>
            <td className="whitespace-nowrap px-3 py-3 tabular-nums">{money(item.discount)}</td>
            <td className="whitespace-nowrap px-3 py-3 font-semibold tabular-nums text-slate-900">{money(itemAmount(item))}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {doc.note&&<div className="mt-4 rounded-lg border border-slate-200 p-3"><h5 className="mb-1 text-xs font-semibold text-slate-700">توضیحات سند</h5><p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{doc.note}</p></div>}
      {(financials.length>0||hasNumber(total))&&<div className="mt-5 flex justify-end"><div className="w-full max-w-sm rounded-xl border border-slate-200 p-4">
        <h5 className="mb-3 text-xs font-bold text-slate-500">خلاصه مالی · {currencyLabel}</h5>
        <dl className="space-y-2">{financials.map(([key,label])=><div key={key} className="flex justify-between gap-3 text-sm"><dt className="text-slate-600">{label}</dt><dd className="font-medium tabular-nums">{money(doc[key])}</dd></div>)}</dl>
        {hasNumber(total)&&<div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-orange-50 p-3 text-orange-900"><span className="text-sm font-bold">{hasNumber(doc.net_price)?'مبلغ نهایی':'مبلغ ثبت‌شده'}</span><strong className="text-lg tabular-nums">{money(total)}</strong></div>}
      </div></div>}
      <div className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-500"><FileText className="mt-0.5 h-4 w-4 shrink-0"/>فایل PDF اصلی سپیدیار هنوز از اتصال حسابداری در دسترس نیست.</div>
    </div>
  </details>;
}
export default function SepidarDocumentsPanel({documents,total,counts,countsAvailable,status,page,hasMore,onPage,onRefresh}:Props){
  return <section dir="rtl" aria-label="اسناد سپیدار" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
      <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-orange-50 text-[#B94E0E]"><FileText className="h-5 w-5"/></span><div><h3 className="text-base font-bold text-slate-900">اسناد سپیدار</h3><div className="mt-1 text-xs text-slate-500">سوابق حسابداری این مشتری{status==='ok'?' · '+toPersianDigits(total)+' سند':''}</div></div></div>
      <button type="button" onClick={onRefresh} disabled={status==='loading'} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className="h-4 w-4"/>بروزرسانی</button>
    </header>
    <div className="space-y-4 p-4 sm:p-5">
      {status==='ok'&&countsAvailable&&<div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-3">{(Object.keys(types) as Array<keyof typeof types>).map(key=>{const t=types[key],Icon=t.icon;return <div key={key} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3"><span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${t.tone}`}><Icon className="h-4 w-4"/></span><div><div className="text-xs text-slate-600">{t.label}</div><div className="mt-1 text-lg font-bold tabular-nums text-slate-900">{toPersianDigits(counts[key])}</div></div></div>})}</div>}
      {status==='loading'?<div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin"/>در حال دریافت اسناد…</div>:status!=='ok'?<div role="status" className="flex items-start gap-2 rounded-lg bg-slate-50 p-4 text-sm leading-6 text-slate-600"><AlertCircle className="mt-1 h-4 w-4 shrink-0"/>{status==='not_configured'||status==='not_selected'?'همگام‌سازی اسناد برای این اتصال فعال نیست.':status==='not_linked'?'این پرونده هنوز به شناسه مشتری سپیدار متصل نشده است.':'دریافت اسناد موقتاً در دسترس نیست؛ دوباره تلاش کنید.'}</div>:documents.length===0?<p className="py-8 text-center text-sm text-slate-500">سندی برای نمایش وجود ندارد.</p>:<div className="space-y-2">{documents.map(doc=><DocumentRow key={doc.resource+':'+doc.external_id} doc={doc}/>)}</div>}
      {status==='ok'&&(total>25||page>1)&&<nav aria-label="صفحه‌بندی اسناد" className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4"><button type="button" disabled={page<=1} onClick={()=>onPage(page-1)} className="inline-flex min-h-10 items-center gap-1 rounded-lg border px-3 text-xs font-semibold disabled:opacity-40"><ChevronRight className="h-4 w-4"/>قبلی</button><span className="text-xs text-slate-500">صفحه {toPersianDigits(page)} از {toPersianDigits(Math.max(1,Math.ceil(total/25)))}</span><button type="button" disabled={!hasMore} onClick={()=>onPage(page+1)} className="inline-flex min-h-10 items-center gap-1 rounded-lg border px-3 text-xs font-semibold disabled:opacity-40">بعدی<ChevronLeft className="h-4 w-4"/></button></nav>}
    </div>
  </section>;
}
