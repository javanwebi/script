import { SepidarResourcesPreviewPanel } from './SepidarResourcesPreviewPanel';
import React, { useEffect, useState } from 'react';
import { parseQuotePaymentPolicy } from '../../server/quotePaymentPolicy';
import type { ContactItem, FinalInvoiceItem, PriceList, PriceListItem, ProformaItem, SanatpishClientConfig, SanatpishSyncState, SellerProfile, SepidarAuthorityStatus, SepidarCommercialDocument } from '../types';
import { crmApi } from '../services/crmApi';

interface ProformasViewProps {
  mayPublish: boolean;
  mayViewInvoices: boolean;
  proformas: ProformaItem[];
  finalInvoices?: FinalInvoiceItem[];
  sellerProfile: SellerProfile;
  sanatpishConfig: SanatpishClientConfig;
  syncState?: SanatpishSyncState;
  contacts: ContactItem[];
  priceLists: PriceList[];
  priceListItems: PriceListItem[];
  salesReps?: string[];
  sepidarAuthority: SepidarAuthorityStatus;
  onRefreshBootstrap: () => Promise<void>;
  onOpenProformaDossier?: (proformaId: string) => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

function OfficialDocumentDetails({ doc }: { doc: SepidarCommercialDocument }) {
  const number = (value: number) => value.toLocaleString('fa-IR');
  const currency = doc.currency === 'TOMAN' ? 'تومان' : 'ریال';
  return <details className="space-y-2 text-xs">
    <summary className="cursor-pointer font-semibold text-slate-700">جزئیات سند</summary>
    <dl className="mt-2 space-y-1">
      <div><dt className="inline">کد مشتری: </dt><dd className="inline"><bdi>{doc.customerCode}</bdi></dd></div>
      {doc.relatedInquiryReference && <div><dt className="inline">مرجع درخواست: </dt><dd className="inline"><bdi>{doc.relatedInquiryReference}</bdi></dd></div>}
      {doc.dueDate && <div><dt className="inline">تاریخ اعتبار: </dt><dd className="inline"><bdi>{doc.dueDate}</bdi></dd></div>}
      <div><dt className="inline">جمع اقلام: </dt><dd className="inline">{number(doc.subtotal)} {currency}</dd></div>
      {typeof doc.taxAmount === 'number' && <div><dt className="inline">مالیات: </dt><dd className="inline">{number(doc.taxAmount)} {currency}</dd></div>}
    </dl>
    <ul className="mt-2 space-y-2">
      {doc.lines.map((line, index) => <li key={index} className="rounded border border-slate-100 p-2">
        <p>{line.title} <bdi dir="ltr">{line.sku}</bdi></p>
        <p>{number(line.quantity)} {line.unit} · واحد {number(line.unitPrice)} · جمع {number(line.totalAmount)} {currency}</p>
        {typeof line.discountAmount === 'number' && <p>تخفیف سند: {number(line.discountAmount)} {currency}</p>}
      </li>)}
    </ul>
  </details>;
}

export default function ProformasView({sepidarAuthority, mayPublish, mayViewInvoices}: ProformasViewProps) {
  const [listSubTab, setListSubTab] = useState<'proformas' | 'final_invoices'>('proformas');
  const currentTab = mayViewInvoices ? listSubTab : 'proformas';
  const [offset, setOffset] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [offsetHistory, setOffsetHistory] = useState<number[]>([]);
  const [documents, setDocuments] = useState<SepidarCommercialDocument[]>([]);
  const [sepidarLoading, setSepidarLoading] = useState(false);
  const [sepidarError, setSepidarError] = useState('');
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishMessage, setPublishMessage] = useState('');
  const [offer, setOffer] = useState<{document: SepidarCommercialDocument; credit: boolean; check: boolean; creditDays: string; checkDays: string} | null>(null);
  const [offerError, setOfferError] = useState('');

  useEffect(() => {
    if (!sepidarAuthority.connected) {
      setDocuments([]);
      setNextOffset(null);
      setSepidarError('');
      return;
    }
    let active = true;
    setSepidarLoading(true);
    setSepidarError('');
    setDocuments([]);
    setNextOffset(null);
    const fetchPage = currentTab === 'proformas' ? crmApi.getSepidarProformas : crmApi.getSepidarInvoices;
    fetchPage(undefined, offset)
      .then(({ data }) => {
        if (!active) return;
        setDocuments(data?.items || []);
        const next = data?.nextOffset;
        setNextOffset(typeof next === 'number' && Number.isSafeInteger(next) && next > offset ? next : null);
      })
      .catch((error: unknown) => {
        if (active) setSepidarError(error instanceof Error ? error.message : 'دریافت اسناد سپیدار ناموفق بود.');
      })
      .finally(() => { if (active) setSepidarLoading(false); });
    return () => { active = false; };
  }, [sepidarAuthority.connected, currentTab, offset]);

  const changeTab = (next: typeof listSubTab) => {
    if (next === currentTab || publishingId) return;
    setOffer(null);
    setDocuments([]);
    setNextOffset(null);
    setOffsetHistory([]);
    setOffset(0);
    setListSubTab(next);
  };

  const publishSepidarDocument = async (document: SepidarCommercialDocument) => {
    if (!mayPublish || !document.relatedInquiryReference || publishingId || !offer || offer.document.id !== document.id) return;
    const paymentPolicy = parseQuotePaymentPolicy({methods:['online', ...(offer.credit ? ['credit'] : []), ...(offer.check ? ['check'] : [])], creditDays:offer.credit ? Number(offer.creditDays) : null, checkDays:offer.check ? Number(offer.checkDays) : null});
    if (!paymentPolicy) { setOfferError('مهلت تسویه هر روش غیرنقدی را بین ۱ تا ۳۶۵ روز تعیین کنید.'); return; }
    setOfferError('');
    setPublishingId(document.id);
    setPublishMessage('');
    setSepidarError('');
    try {
      const result = await crmApi.publishSepidarProformaToWebsite(document.id, paymentPolicy);
      setOffer(null);
      setPublishMessage(result.duplicate ? 'این سند قبلاً با موفقیت به پنل سایت متصل شده است.' : 'پیش‌فاکتور سپیدار به درخواست مشتری در سایت متصل شد.');
    } catch (error: any) {
      setOfferError(error?.message || 'ارسال مرجع سند به سایت ناموفق بود.');
    } finally {
      setPublishingId(null);
    }
  };

  // Official commercial documents are projections from Sepidar only.
  // This view intentionally contains no create/edit/delete/issue actions.
  return (
    <div className="flex-1 bg-slate-50 p-4 md:p-6 overflow-y-auto" dir="rtl">
      <div className="max-w-[1400px] mx-auto space-y-4">
        <SepidarResourcesPreviewPanel kinds={['proformas']} />
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-bold text-base text-slate-900">پیش‌فاکتورها و فاکتورهای سپیدار</h1>
            <p className="text-xs text-slate-500 mt-1">اسناد رسمی فقط در سپیدار صادر می‌شوند؛ CRM آن‌ها را می‌خواند و به پرونده مشتری و سایت متصل می‌کند.</p>
          </div>
          <span className={sepidarAuthority.connected ? 'rounded-full px-3 py-1.5 bg-emerald-50 text-emerald-700 text-xs' : 'rounded-full px-3 py-1.5 bg-amber-50 text-amber-800 text-xs'}>
            {sepidarAuthority.connected ? 'اتصال سپیدار فعال · فقط خواندنی' : 'در انتظار API سپیدار'}
          </span>
        </div>
        {mayPublish && offer && <div role="dialog" aria-modal="true" aria-label="تعیین شرایط پرداخت پیش‌فاکتور" className="rounded-xl bg-white border border-teal-200 p-4 space-y-3">
          <h2 className="font-bold text-slate-900">شرایط پرداخت پیش‌فاکتور {offer.document.number}</h2>
          <p className="text-xs text-slate-600">{offer.document.customerName} · مبلغ رسمی سند تغییر نمی‌کند.</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked disabled/> نقدی آنلاین (همیشه مجاز)</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={offer.credit} disabled={Boolean(publishingId)} onChange={e=>setOffer({...offer,credit:e.target.checked})}/> اعتباری</label>
          {offer.credit && <label className="block text-xs">مهلت تسویه (روز)<input type="number" min="1" max="365" value={offer.creditDays} disabled={Boolean(publishingId)} onChange={e=>setOffer({...offer,creditDays:e.target.value})} className="block mt-1 border rounded-lg p-2"/></label>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={offer.check} disabled={Boolean(publishingId)} onChange={e=>setOffer({...offer,check:e.target.checked})}/> چکی</label>
          {offer.check && <label className="block text-xs">مهلت چک (روز)<input type="number" min="1" max="365" value={offer.checkDays} disabled={Boolean(publishingId)} onChange={e=>setOffer({...offer,checkDays:e.target.value})} className="block mt-1 border rounded-lg p-2"/></label>}
          {offerError && <p role="alert" className="text-xs text-rose-700">{offerError}</p>}
          <p className="text-xs text-slate-500">شرایط در سایت و CRM ثبت می‌شود، نه در سپیدار. ثبت و تأیید پرداخت مرحله جداگانه است.</p>
          <div className="flex gap-2"><button type="button" disabled={Boolean(publishingId)} onClick={()=>void publishSepidarDocument(offer.document)} className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm disabled:opacity-50">{publishingId?'در حال ارسال…':'تأیید شرایط و ارسال به مشتری'}</button><button type="button" disabled={Boolean(publishingId)} onClick={()=>setOffer(null)} className="px-3 py-2 border rounded-lg text-sm">انصراف</button></div>
        </div>}
        {!sepidarAuthority.connected ? (
          <div className="bg-white border border-amber-200 rounded-xl p-5 space-y-2">
            <h2 className="font-bold text-slate-800">اسناد آزمایشی یا محلی نمایش داده نمی‌شوند</h2>
            <p className="text-sm text-slate-600 leading-7">{sepidarAuthority.message}</p>
            <p className="text-xs text-slate-500">پس از دریافت API، فهرست پیش‌فاکتورها و فاکتورهای واقعی مشتریان از سپیدار دریافت می‌شود.</p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-3 border-b border-slate-200 flex items-center gap-2">
              <button type="button" onClick={()=>changeTab('proformas')} className={currentTab==='proformas'?'px-3 py-2 rounded-lg bg-slate-900 text-white text-xs':'px-3 py-2 rounded-lg border border-slate-200 text-xs'}>پیش‌فاکتورها</button>
              {mayViewInvoices && <button type="button" onClick={()=>changeTab('final_invoices')} className={currentTab==='final_invoices'?'px-3 py-2 rounded-lg bg-slate-900 text-white text-xs':'px-3 py-2 rounded-lg border border-slate-200 text-xs'}>فاکتورها</button>}
              <span className="mr-auto text-[11px] text-slate-500">منبع قطعی: سپیدار</span>
            </div>
            {publishMessage && <div role="status" className="m-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{publishMessage}</div>}
            {sepidarLoading ? <div className="p-8 text-center text-sm text-slate-500">در حال دریافت اسناد از سپیدار…</div>
            : sepidarError ? <div role="alert" className="p-5 text-sm text-rose-700">{sepidarError}</div>
            : documents.length===0 ? <div className="p-8 text-center text-sm text-slate-500">سندی از سپیدار دریافت نشد.</div>
            : <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-600"><tr><th className="text-right p-3">شماره سند</th><th className="text-right p-3">مشتری</th><th className="text-right p-3">تاریخ</th><th className="text-right p-3">مبلغ</th><th className="text-right p-3">وضعیت</th><th className="text-right p-3">سند</th><th className="text-right p-3">ارسال به سایت</th></tr></thead>
                <tbody>{documents.map((doc)=><tr key={doc.id} className="border-t border-slate-100">
                  <td className="p-3 font-mono">{doc.number}</td><td className="p-3">{doc.customerName}</td><td className="p-3">{doc.issueDate}</td><td className="p-3 tabular-nums">{Number(doc.totalAmount||0).toLocaleString('fa-IR')} {doc.currency==='TOMAN'?'تومان':'ریال'}</td><td className="p-3">{doc.paymentStatus || doc.status}</td><td className="p-3">{doc.pdfUrl && doc.pdfUrl.startsWith('https://') ? <a href={doc.pdfUrl} target="_blank" rel="noreferrer" className="text-teal-700 underline">مشاهده PDF</a> : '—'}<OfficialDocumentDetails doc={doc} /></td><td className="p-3">{mayPublish && currentTab==='proformas' && doc.relatedInquiryReference ? <button type="button" disabled={Boolean(publishingId)} onClick={()=>{setOfferError('');setOffer({document:doc,credit:false,check:false,creditDays:'',checkDays:''});}} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] disabled:opacity-50">{publishingId===doc.id?'در حال ارسال…':'شرایط پرداخت و ارسال'}</button> : '—'}</td>
                </tr>)}</tbody>
              </table></div>}
            {(offsetHistory.length > 0 || nextOffset !== null) && <div className="flex gap-2 p-3">
              <button type="button" className="rounded-lg border px-3 py-1.5 text-xs disabled:opacity-50" disabled={sepidarLoading || Boolean(publishingId) || !offsetHistory.length} onClick={() => {
                const previous = offsetHistory.at(-1);
                if (previous !== undefined) { setDocuments([]); setOffsetHistory(offsetHistory.slice(0, -1)); setOffset(previous); }
              }}>صفحه قبل</button>
              <button type="button" className="rounded-lg border px-3 py-1.5 text-xs disabled:opacity-50" disabled={sepidarLoading || Boolean(publishingId) || nextOffset === null} onClick={() => {
                if (nextOffset !== null) { setDocuments([]); setOffsetHistory([...offsetHistory, offset]); setOffset(nextOffset); }
              }}>صفحه بعد</button>
            </div>}
            <div className="p-3 border-t border-slate-200 text-xs text-slate-500">قیمت، مبلغ، مالیات، وضعیت پرداخت و شماره سند در CRM قابل تغییر نیست.</div>
          </div>
        )}
      </div>
    </div>
  );

}
