import React, { useState, type ReactNode } from 'react';
import { getProformaWorkspaceAccess } from '../../proformaWorkspaceAccess.ts';
import type { CrmBootstrapData } from '../types';

type WorkspaceAccess = ReturnType<typeof getProformaWorkspaceAccess>;
const statuses: Record<string, string> = {
  new: 'جدید',
  reviewing: 'در حال بررسی',
  technical_check: 'بررسی فنی',
  supply_check: 'بررسی تأمین',
  pricing: 'در انتظار سند سپیدار',
  proforma_ready: 'سند دریافت شده',
  converted: 'پیگیری در کاریز فروش',
  cancelled: 'لغوشده',
};

export default function WebsiteProformaWorkspace({
  inquiries, access, documents, onRefresh,
}: {
  inquiries: CrmBootstrapData['inquiries'];
  access: WorkspaceAccess;
  documents: ReactNode;
  onRefresh: () => Promise<void>;
}) {
  const [section, setSection] = useState<'requests' | 'documents'>('requests');
  const [notice, setNotice] = useState('');
  const [copyState, setCopyState] = useState<{ reference: string; ok: boolean } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  if (!access.requests) return <p role="status" className="p-6 text-sm" dir="rtl">دسترسی مشاهدهٔ پیش‌فاکتورها برای این حساب فعال نیست.</p>;

  const rows = (inquiries ?? []).filter((row) => row.sourceSystem === 'sanatpish' && typeof row.externalId === 'string' && row.externalId.trim());
  const selected = section === 'documents' && access.docs ? 'documents' : 'requests';
  const refresh = async () => {
    setRefreshing(true);
    setNotice('');
    try { await onRefresh(); }
    catch { setNotice('تازه‌سازی انجام نشد. دوباره تلاش کنید.'); }
    finally { setRefreshing(false); }
  };
  return <section className="mx-auto w-full max-w-[1400px] space-y-4 p-4 sm:p-6" dir="rtl" aria-label="کارتابل پیش‌فاکتورها">
    <header className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
      <h1 className="text-lg font-bold text-slate-900">پیش‌فاکتورها</h1>
      <p className="text-xs leading-6 text-slate-600">درخواست مشتری از سایت می‌رسد. سند رسمی در سپیدار صادر می‌شود و فقط پس از تأیید کارشناس مجاز به سایت می‌رود.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={selected === 'requests'} onClick={() => setSection('requests')} className="rounded-lg border px-3 py-2 text-sm aria-pressed:bg-slate-900 aria-pressed:text-white">درخواست‌های سایت</button>
        {access.docs && <button type="button" aria-pressed={selected === 'documents'} onClick={() => setSection('documents')} className="rounded-lg border px-3 py-2 text-sm aria-pressed:bg-slate-900 aria-pressed:text-white">اسناد سپیدار</button>}
      </div>
    </header>
    {selected === 'documents' ? documents : <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-800">درخواست‌های پیش‌فاکتور سایت</h2>
        <button type="button" disabled={refreshing} onClick={() => void refresh()} className="rounded-lg border bg-white px-3 py-1.5 text-xs disabled:opacity-50">{refreshing ? 'در حال تازه‌سازی…' : 'تازه‌سازی'}</button>
      </div>
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {!rows.length && <p className="rounded-lg border bg-white p-5 text-sm text-slate-500">درخواست پیش‌فاکتوری در محدودهٔ دسترسی شما ثبت نشده است.</p>}
      {rows.map((row) => <article key={row.id} className="space-y-2 rounded-lg border border-slate-200 bg-white p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-slate-900">{row.customerName || 'مشتری سایت'}{row.companyName ? ` · ${row.companyName}` : ''}</h3>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">{statuses[row.status] || 'وضعیت ثبت‌شده'}</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-2" dir="rtl">
          <div className="min-w-0 text-xs text-slate-600">مرجع ثبت در سپیدار: <code dir="ltr" className="select-all break-all font-semibold text-slate-800">{row.externalId}</code></div>
          <button type="button" className="min-h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700" onClick={async () => {
            try {
              await navigator.clipboard.writeText(row.externalId);
              setCopyState({ reference: row.externalId, ok: true });
            } catch {
              setCopyState({ reference: row.externalId, ok: false });
            }
          }}>کپی مرجع</button>
        </div>
        {copyState && copyState.reference === row.externalId && <p role="status" className="text-xs text-slate-700">{copyState.ok ? 'مرجع کپی شد.' : 'کپی خودکار انجام نشد؛ شماره را انتخاب و کپی کنید.'}</p>}
        {['new', 'reviewing', 'technical_check', 'supply_check', 'pricing'].includes(row.status) &&
          <p className="text-xs text-slate-700"><strong>قدم بعد:</strong> درخواست را بررسی و هنگام صدور سند در سپیدار همین مرجع را وارد کنید.</p>}
        {row.status === 'proforma_ready' && <p className="text-xs text-slate-700"><strong>قدم بعد:</strong> سند را در «اسناد سپیدار» بررسی کنید. انتشار فقط با مجوز تأیید انجام می‌شود.</p>}

        {row.assignedExpert && <p className="text-xs text-slate-600">کارشناس: {row.assignedExpert}</p>}
        {Array.isArray(row.items) && row.items.length > 0 && <details>
          <summary className="cursor-pointer text-xs font-semibold">اقلام درخواست</summary>
          <ul className="mt-2 space-y-1 text-xs">{row.items.map((item: { id?: string; title: string; sku?: string; quantity: number; unit?: string }, index: number) => <li key={item.id ?? index}>{item.title} {item.sku ? <bdi dir="ltr">({item.sku})</bdi> : null} · {item.quantity} {item.unit}</li>)}</ul>
        </details>}
        {row.notes && <p className="whitespace-pre-wrap text-xs text-slate-600">{row.notes}</p>}
      </article>)}
    </div>}
  </section>;
}
