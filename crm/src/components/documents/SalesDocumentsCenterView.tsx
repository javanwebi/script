import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, Loader2, RefreshCw, Search, Settings } from 'lucide-react';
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

  useEffect(() => {
    const t = window.setTimeout(() => { setDebounced(query.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => { setPage(1); }, [resource]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    crmApi.salesDocumentsCenter({ resource, q: debounced, page, pageSize }, controller.signal)
      .then((res) => {
        const d = res.data;
        setStatus(d.status);
        setRows(d.records || []);
        setTotal(d.total || 0);
        setTotals(d.totalsByResource || { quotations: 0, invoices: 0, returnedInvoices: 0 });
        setHasMore(Boolean(d.hasMore));
        setReadAt(d.readAt || null);
      })
      .catch((err: any) => {
        if (err?.name === 'AbortError') return;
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
            {readAt ? ` · آخرین همگام‌سازی ${dayText(readAt)}` : ''}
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

      <section className="crm-section">
        <div className="p-3 md:p-4 border-b border-crm-line flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="crm-tabs md:border-b-0" role="tablist" aria-label="نوع سند">
            {RESOURCE_TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={resource === t.id} onClick={() => setResource(t.id)}>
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
                          <td className="px-3.5 py-3 tabular-nums font-semibold">{moneyText(r.net_price)}</td>
                          <td className="px-3.5 py-3">
                            <span className={`text-[12px] font-semibold ${r.closed ? 'text-crm-success' : 'text-crm-ink-muted'}`}>{r.closed ? 'بسته' : 'باز'}</span>
                          </td>
                          <td className="px-3.5 py-3 text-left">
                            {r.contactId ? (
                              <button type="button" className="btn-secondary h-9 px-3 text-[13px]" onClick={() => onOpenContact(String(r.contactId))}>پرونده مشتری</button>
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
                          <div className="font-bold tabular-nums">{moneyText(r.net_price)}</div>
                          <div className={`text-[12px] font-semibold ${r.closed ? 'text-crm-success' : 'text-crm-ink-muted'}`}>{r.closed ? 'بسته' : 'باز'}</div>
                        </div>
                      </div>
                      {r.contactId && (
                        <button type="button" className="btn-secondary w-full min-h-[44px]" onClick={() => onOpenContact(String(r.contactId))}>باز کردن پرونده مشتری</button>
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
