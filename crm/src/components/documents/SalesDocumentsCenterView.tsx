import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, Loader2, RefreshCw, Search, Settings } from 'lucide-react';
import {documentConversionLabel} from '../../../shared/sepidarDocumentWorkspace';
import { crmApi } from '../../services/crmApi';
import { toPersianDigits } from '../../utils/persian';

type Resource = 'all' | 'quotations' | 'invoices' | 'returnedInvoices';
type Row = Record<string, any>;

const RESOURCE_TABS: { id: Resource; label: string }[] = [
  { id: 'all', label: 'همه اسناد' },
  { id: 'quotations', label: 'پیش‌فاکتور' },
  { id: 'invoices', label: 'فاکتور فروش' },
  { id: 'returnedInvoices', label: 'برگشت از فروش' },
];

const RESOURCE_LABEL: Record<string, string> = {
  quotations: 'پیش‌فاکتور',
  invoices: 'فاکتور فروش',
  returnedInvoices: 'برگشت از فروش',
};

const DELIVERY_LABEL:Record<string,string>={unmatched:'مشتری تطبیق نشده',needs_review:'نیازمند بررسی',ready_to_send:'آماده ارسال',sent:'ارسال‌شده',viewed:'مشاهده‌شده',approved:'تأیید مشتری',rejected:'رد مشتری',revision_requested:'درخواست اصلاح',historical:'سابقه تاریخی',historical_unmatched:'سابقه تاریخی؛ بدون تطبیق',closed_in_sepidar:'بسته در سپیدیار'};
const STATUS_MESSAGE: Record<string, { title: string; body: string }> = {
  not_configured: { title: 'اتصال سپیدار فعال نیست', body: 'برای نمایش اسناد فروش، ابتدا همگام‌سازی سپیدار را از بخش تنظیمات پیکربندی کنید.' },
  not_selected: { title: 'نوع سند برای همگام‌سازی انتخاب نشده', body: 'در تنظیمات سپیدار، حداقل یکی از پیش‌فاکتور، فاکتور فروش یا برگشت از فروش را انتخاب کنید.' },
};

const dayText = (v: unknown) => (v ? toPersianDigits(String(v).slice(0, 10)) : '—');
const moneyText = (v: unknown) => (v === undefined || v === null || v === '' ? 'محدود' : toPersianDigits(Number(v).toLocaleString('en-US')));

function TypePill({ resource }: { resource: string }) {
  const tone = resource === 'quotations' ? 'bg-crm-info-soft text-crm-info' : resource === 'invoices' ? 'bg-crm-success-soft text-crm-success' : 'bg-crm-danger-soft text-crm-danger';
  return <span className={`inline-flex h-6 items-center px-2.5 rounded-full text-[12px] font-semibold whitespace-nowrap ${tone}`}>{RESOURCE_LABEL[resource] || resource}</span>;
}

export default function SalesDocumentsCenterView({ onOpenContact }: { onOpenContact: (contactId: string) => void }) {
  const [resource, setResource] = useState<Resource>('all');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('ok');
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [totals, setTotals] = useState({ quotations: 0, invoices: 0, returnedInvoices: 0 });
  const [hasMore, setHasMore] = useState(false);
  const [readAt, setReadAt] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [conversion,setConversion]=useState<{known:boolean;linked:number;unlinked:number}>({known:false,linked:0,unlinked:0});
  const [selected,setSelected]=useState<Row|null>(null);
  const [detail,setDetail]=useState<Row|null>(null);
  const [detailError,setDetailError]=useState('');
  const detailPanel=React.useRef<HTMLElement|null>(null);
  useEffect(()=>{if(selected)detailPanel.current?.scrollIntoView({block:'start'});},[selected]);
  useEffect(()=>{
    const reload=()=>setReloadKey(key=>key+1);
    window.addEventListener('crm:sepidyar-resource-updated',reload);
    return ()=>window.removeEventListener('crm:sepidyar-resource-updated',reload);
  },[]);
  useEffect(()=>{
    setDetail(null);setDetailError('');
    if(!selected)return;
    const controller=new AbortController();
    crmApi.sepidyarV1CustomerDocuments(String(selected.contactId),1,1,controller.signal,{resource:String(selected.resource),documentId:String(selected.external_id)})
      .then(result=>{if(controller.signal.aborted)return;if(result.data.status==='ok'&&result.data.records[0])setDetail(result.data.records[0]);else setDetailError('سند دیگر در دسترس نیست یا تطبیق مشتری تأیید نشده است.');})
      .catch(()=>{if(!controller.signal.aborted)setDetailError('دریافت جزئیات سند ناموفق بود.');});
    return ()=>controller.abort();
  },[selected,reloadKey]);

  useEffect(() => {
    const t = window.setTimeout(() => { setDebounced(query.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [query]);



  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    crmApi.salesDocumentsCenter({ resource, q: debounced, page, pageSize }, controller.signal)
      .then((res) => {
        if(controller.signal.aborted)return;
        const d = res.data;
        setConversion(d.conversion||{known:false,linked:0,unlinked:0});
        setStatus(d.status);
        setRows(d.records || []);
        setTotal(d.total || 0);
        setTotals(d.totalsByResource || { quotations: 0, invoices: 0, returnedInvoices: 0 });
        setHasMore(Boolean(d.hasMore));
        setReadAt(d.readAt || null);
      })
      .catch((err: any) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        setError(err?.message || 'خطا در دریافت اسناد فروش');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [resource, debounced, page, reloadKey]);

  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const emptyStatus = STATUS_MESSAGE[status];
  const grandTotal = totals.quotations + totals.invoices + totals.returnedInvoices;

  return (
    <div className="crm-page">
      <header className="crm-page-header">
        <div className="min-w-0">
          <h1 className="crm-page-title">مرکز اسناد فروش</h1>
          <p className="crm-page-sub">
            پیش‌فاکتور، فاکتور و برگشت از فروش همه مشتریان قابل مشاهده شما
            {readAt ? ` · آخرین دریافت سند ${dayText(readAt)}` : ''}
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          <span>به‌روزرسانی</span>
        </button>
      </header>

      <div className="crm-grid-kpi">
        <div className="kpi-card"><span className="label">کل اسناد</span><span className="value">{toPersianDigits(grandTotal)}</span></div>
        <div className="kpi-card"><span className="label">پیش‌فاکتور</span><span className="value">{toPersianDigits(totals.quotations)}</span></div>
        <div className="kpi-card"><span className="label">فاکتور فروش</span><span className="value">{toPersianDigits(totals.invoices)}</span></div>
        <div className="kpi-card"><span className="label">برگشت از فروش</span><span className="value">{toPersianDigits(totals.returnedInvoices)}</span></div>
      </div>

      <section className="crm-section p-4">
        <h2 className="font-bold text-crm-ink-strong">تبدیل پیش‌فاکتور به فاکتور</h2>
        {conversion.known?<div className="mt-2 grid grid-cols-2 gap-3 text-sm"><div>دارای فاکتور مرتبط <b>{toPersianDigits(conversion.linked)}</b></div><div>بدون فاکتور مرتبط در داده دریافتی <b>{toPersianDigits(conversion.unlinked)}</b></div></div>:<p className="mt-2 text-sm text-crm-ink-muted">داده فاکتورها برای محاسبه ارتباط اسناد در دسترس نیست.</p>}
        <p className="mt-2 text-xs text-crm-ink-muted">ارتباط بر اساس شناسه پیش‌فاکتور در فاکتورهای دریافتی است؛ نبود ارتباط به معنای رد مشتری نیست.</p>
      </section>
      {selected&&<section ref={detailPanel} className="crm-section p-4 space-y-3" aria-label="جزئیات سند">
        <div className="flex flex-wrap gap-2 items-center justify-between"><h2 className="font-bold">{RESOURCE_LABEL[selected.resource]} {selected.document_number||selected.external_id}</h2><button className="btn-secondary" onClick={()=>setSelected(null)}>بستن جزئیات</button></div>
        <div className="text-sm space-y-1"><p>منشأ درخواست: ارتباط با درخواست سایت یا فروش مستقیم هنوز احراز نشده است.</p>{selected.delivery_status&&<p>وضعیت ارسال: {DELIVERY_LABEL[selected.delivery_status]||'—'}</p>}{selected.customer_note&&<p className="break-words">توضیح ثبت‌شده مشتری: {selected.customer_note}</p>}</div>
        {detailError?<p role="alert" className="text-crm-danger">{detailError}</p>:!detail?<p role="status">در حال دریافت اقلام سند…</p>:<>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm"><div>مشتری: {detail.customer_name||'—'}</div><div>تاریخ: {dayText(detail.document_date)}</div><div>اعتبار تا: {dayText(detail.expiration_date)}</div><div>مبلغ: {moneyText(detail.net_price)} {selected.currency_title||''}</div></div>
          {detail.note&&<p className="text-sm break-words">{detail.note}</p>}
          <div className="divide-y divide-crm-line">{(detail.items||[]).map((item:Row)=><div key={item.external_id} className="py-2 grid grid-cols-1 sm:grid-cols-3 gap-1 text-sm"><b>{item.item_title||item.item_code||'—'}</b><span>{item.quantity??'—'} {item.unit_title||''}</span><span>{moneyText(item.net_price)}</span></div>)}</div>
          <p className="text-xs text-crm-ink-muted">فایل PDF رسمی: اتصال دریافت فایل از سپیدیار هنوز تأیید نشده است.</p>
          <button type="button" className="btn-secondary" onClick={()=>onOpenContact(String(selected.contactId))}>باز کردن کارپوشه مشتری</button>
        </>}
      </section>}
      <section className="crm-section">
        <div className="p-3 md:p-4 border-b border-crm-line flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="crm-tabs md:border-b-0" role="tablist" aria-label="نوع سند">
            {RESOURCE_TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={resource === t.id} onClick={() => {setResource(t.id);setPage(1);setSelected(null);}}>
                {t.label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 h-10 px-3 rounded-lg bg-crm-canvas w-full md:w-80 focus-within:bg-crm-surface focus-within:ring-2 focus-within:ring-crm-brand/20 border border-transparent focus-within:border-crm-brand">
            <Search className="w-4 h-4 text-crm-ink-muted shrink-0" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جستجوی شماره سند یا نام مشتری"
              className="bg-transparent w-full text-[14px] focus:outline-none"
              aria-label="جستجوی اسناد"
            />
          </label>
        </div>

        {error && <div className="m-4 rounded-lg px-3.5 py-2.5 text-[13px] font-semibold bg-crm-danger-soft text-crm-danger" role="alert">{error}</div>}

        {!error && emptyStatus && (
          <div className="empty-state py-14">
            <Settings className="w-8 h-8" />
            <div className="font-bold text-crm-ink-strong">{emptyStatus.title}</div>
            <div className="text-[13px] text-crm-ink-muted max-w-md text-center mt-1">{emptyStatus.body}</div>
          </div>
        )}

        {!error && !emptyStatus && status === 'not_linked' && (
          <div className="empty-state py-14">
            <FileText className="w-8 h-8" />
            <div className="font-bold text-crm-ink-strong">مشتری‌ای به سپیدار وصل نیست</div>
            <div className="text-[13px] text-crm-ink-muted">برای دیدن اسناد، ابتدا مشتری را از پرونده مشتری به سپیدار وصل کنید.</div>
          </div>
        )}

        {!error && !emptyStatus && status === 'ok' && (
          <>
            {loading && rows.length === 0 ? (
              <div className="p-10 flex justify-center text-crm-ink-muted"><Loader2 className="w-5 h-5 animate-spin" /></div>
            ) : rows.length === 0 ? (
              <div className="empty-state py-14">
                <FileText className="w-8 h-8" />
                <div className="font-bold text-crm-ink-strong">سندی یافت نشد</div>
                <div className="text-[13px] text-crm-ink-muted">فیلترها را تغییر دهید یا عبارت جستجو را پاک کنید.</div>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="crm-table">
                    <thead>
                      <tr>
                        <th className="text-right px-3.5 py-2.5 font-semibold">نوع</th>
                        <th className="text-right px-3.5 py-2.5 font-semibold">شماره سند</th>
                        <th className="text-right px-3.5 py-2.5 font-semibold">مشتری</th>
                        <th className="text-right px-3.5 py-2.5 font-semibold">تاریخ</th>
                        <th className="text-right px-3.5 py-2.5 font-semibold">اعتبار تا</th>
                        <th className="text-right px-3.5 py-2.5 font-semibold">مبلغ خالص</th>
                        <th className="text-right px-3.5 py-2.5 font-semibold">وضعیت</th>
                        <th className="px-3.5 py-2.5" />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={`${r.resource}-${r.external_id}`}>
                          <td className="px-3.5 py-3"><TypePill resource={r.resource} /></td>
                          <td className="px-3.5 py-3 font-semibold tabular-nums" dir="ltr">{r.document_number || r.external_id}</td>
                          <td className="px-3.5 py-3">
                            <div className="font-semibold text-crm-ink-strong">{r.customer_name || '—'}</div>
                            {r.party_code && <div className="text-[12px] text-crm-ink-muted" dir="ltr">{r.party_code}</div>}
                          </td>
                          <td className="px-3.5 py-3 tabular-nums">{dayText(r.document_date)}</td>
                          <td className="px-3.5 py-3 tabular-nums">{dayText(r.expiration_date)}</td>
                          <td className="px-3.5 py-3 tabular-nums font-semibold">{moneyText(r.net_price)} {r.currency_title||''}</td>
                          <td className="px-3.5 py-3">
                            <span className={`text-[12px] font-semibold ${r.closed ? 'text-crm-success' : 'text-crm-ink-muted'}`}>{r.closed ? 'بسته' : 'باز'}</span><div className="text-[12px] text-crm-ink-muted">{documentConversionLabel({resource:String(r.resource),linked_invoice_count:r.linked_invoice_count,invoice_resource_selected:r.invoice_resource_selected})}</div>
                          </td>
                          <td className="px-3.5 py-3 text-left">
                            {r.contactId ? (
                              <button type="button" className="btn-secondary h-9 px-3 text-[13px]" onClick={() => setSelected(r)}>جزئیات سند</button>
                            ) : (
                              <span className="text-[12px] text-crm-ink-muted">بدون پرونده</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="md:hidden divide-y divide-crm-line">
                  {rows.map((r) => (
                    <li key={`${r.resource}-${r.external_id}`} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <TypePill resource={r.resource} />
                        <span className="text-[12px] text-crm-ink-muted tabular-nums">{dayText(r.document_date)}</span>
                      </div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-bold text-crm-ink-strong truncate">{r.customer_name || '—'}</div>
                          <div className="text-[13px] text-crm-ink-muted tabular-nums" dir="ltr">{r.document_number || r.external_id}</div>
                        </div>
                        <div className="text-left shrink-0">
                          <div className="font-bold tabular-nums">{moneyText(r.net_price)} {r.currency_title||''}</div>
                          <div className={`text-[12px] font-semibold ${r.closed ? 'text-crm-success' : 'text-crm-ink-muted'}`}>{r.closed ? 'بسته' : 'باز'}</div>
                        </div>
                      </div>
                      {r.contactId && (
                        <button type="button" className="btn-secondary w-full min-h-[44px]" onClick={() => setSelected(r)}>جزئیات سند</button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}

            {rows.length > 0 && (
              <div className="px-4 py-3 border-t border-crm-line flex items-center justify-between gap-3 text-[13px]">
                <span className="text-crm-ink-muted tabular-nums">
                  صفحه {toPersianDigits(page)} از {toPersianDigits(lastPage)} · {toPersianDigits(total)} سند
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" className="btn-secondary h-9 px-3" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="صفحه قبل">
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button type="button" className="btn-secondary h-9 px-3" disabled={!hasMore || loading} onClick={() => setPage((p) => p + 1)} aria-label="صفحه بعد">
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
