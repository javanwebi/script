import React, { useEffect, useState } from 'react';
import { parseQuotePaymentPolicy } from '../../server/quotePaymentPolicy';
import type { ContactItem, FinalInvoiceItem, PriceList, PriceListItem, ProformaItem, SanatpishClientConfig, SanatpishSyncState, SellerProfile, SepidarAuthorityStatus, SepidarCommercialDocument } from '../types';
import { crmApi } from '../services/crmApi';

interface ProformasViewProps {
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

export default function ProformasView({sepidarAuthority}: ProformasViewProps) {
  const [listSubTab, setListSubTab] = useState<'proformas' | 'final_invoices'>('proformas');
  const [sepidarProformas, setSepidarProformas] = useState<SepidarCommercialDocument[]>([]);
  const [sepidarInvoices, setSepidarInvoices] = useState<SepidarCommercialDocument[]>([]);
  const [sepidarLoading, setSepidarLoading] = useState(false);
  const [sepidarError, setSepidarError] = useState('');
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishMessage, setPublishMessage] = useState('');
  const [offer, setOffer] = useState<{document: SepidarCommercialDocument; credit: boolean; check: boolean; creditDays: string; checkDays: string} | null>(null);
  const [offerError, setOfferError] = useState('');

  useEffect(() => {
    if (!sepidarAuthority.connected) {
      setSepidarProformas([]);
      setSepidarInvoices([]);
      setSepidarError('');
      return;
    }
    let active = true;
    setSepidarLoading(true);
    setSepidarError('');
    Promise.all([crmApi.getSepidarProformas(), crmApi.getSepidarInvoices()])
      .then(([proformasResponse, invoicesResponse]) => {
        if (!active) return;
        setSepidarProformas(proformasResponse.data?.items || []);
        setSepidarInvoices(invoicesResponse.data?.items || []);
      })
      .catch((error: any) => {
        if (active) {
          setSepidarProformas([]);
          setSepidarInvoices([]);
          setSepidarError(error?.message || 'دریافت اسناد سپیدار ناموفق بود.');
        }
      })
      .finally(() => { if (active) setSepidarLoading(false); });
    return () => { active = false; };
  }, [sepidarAuthority.connected]);


  const publishSepidarDocument = async (document: SepidarCommercialDocument) => {
    if (!document.relatedInquiryReference || publishingId || !offer || offer.document.id !== document.id) return;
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
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-bold text-base text-slate-900">پیش‌فاکتورها و فاکتورهای سپیدار</h1>
            <p className="text-xs text-slate-500 mt-1">اسناد رسمی فقط در سپیدار صادر می‌شوند؛ CRM آن‌ها را می‌خواند و به پرونده مشتری و سایت متصل می‌کند.</p>
          </div>
          <span className={sepidarAuthority.connected ? 'rounded-full px-3 py-1.5 bg-emerald-50 text-emerald-700 text-xs' : 'rounded-full px-3 py-1.5 bg-amber-50 text-amber-800 text-xs'}>
            {sepidarAuthority.connected ? 'اتصال سپیدار فعال · فقط خواندنی' : 'در انتظار API سپیدار'}
          </span>
        </div>
        {offer && <div role="dialog" aria-modal="true" aria-label="تعیین شرایط پرداخت پیش‌فاکتور" className="rounded-xl bg-white border border-teal-200 p-4 space-y-3">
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
              <button type="button" onClick={()=>setListSubTab('proformas')} className={listSubTab==='proformas'?'px-3 py-2 rounded-lg bg-slate-900 text-white text-xs':'px-3 py-2 rounded-lg border border-slate-200 text-xs'}>پیش‌فاکتورها ({sepidarProformas.length.toLocaleString('fa-IR')})</button>
              <button type="button" onClick={()=>setListSubTab('final_invoices')} className={listSubTab==='final_invoices'?'px-3 py-2 rounded-lg bg-slate-900 text-white text-xs':'px-3 py-2 rounded-lg border border-slate-200 text-xs'}>فاکتورها ({sepidarInvoices.length.toLocaleString('fa-IR')})</button>
              <span className="mr-auto text-[11px] text-slate-500">منبع قطعی: سپیدار</span>
            </div>
            {publishMessage && <div role="status" className="m-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{publishMessage}</div>}
            {sepidarLoading ? <div className="p-8 text-center text-sm text-slate-500">در حال دریافت اسناد از سپیدار…</div>
            : sepidarError ? <div role="alert" className="p-5 text-sm text-rose-700">{sepidarError}</div>
            : (listSubTab==='proformas'?sepidarProformas:sepidarInvoices).length===0 ? <div className="p-8 text-center text-sm text-slate-500">سندی از سپیدار دریافت نشد.</div>
            : <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-600"><tr><th className="text-right p-3">شماره سند</th><th className="text-right p-3">مشتری</th><th className="text-right p-3">تاریخ</th><th className="text-right p-3">مبلغ</th><th className="text-right p-3">وضعیت</th><th className="text-right p-3">سند</th><th className="text-right p-3">ارسال به سایت</th></tr></thead>
                <tbody>{(listSubTab==='proformas'?sepidarProformas:sepidarInvoices).map((doc)=><tr key={doc.id} className="border-t border-slate-100">
                  <td className="p-3 font-mono">{doc.number}</td><td className="p-3">{doc.customerName}</td><td className="p-3">{doc.issueDate}</td><td className="p-3 tabular-nums">{Number(doc.totalAmount||0).toLocaleString('fa-IR')} {doc.currency==='TOMAN'?'تومان':'ریال'}</td><td className="p-3">{doc.paymentStatus || doc.status}</td><td className="p-3">{doc.pdfUrl && doc.pdfUrl.startsWith('https://') ? <a href={doc.pdfUrl} target="_blank" rel="noreferrer" className="text-teal-700 underline">مشاهده PDF</a> : '—'}</td><td className="p-3">{listSubTab==='proformas' && doc.relatedInquiryReference ? <button type="button" disabled={Boolean(publishingId)} onClick={()=>{setOfferError('');setOffer({document:doc,credit:false,check:false,creditDays:'',checkDays:''});}} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] disabled:opacity-50">{publishingId===doc.id?'در حال ارسال…':'شرایط پرداخت و ارسال'}</button> : '—'}</td>
                </tr>)}</tbody>
              </table></div>}
            <div className="p-3 border-t border-slate-200 text-xs text-slate-500">قیمت، مبلغ، مالیات، وضعیت پرداخت و شماره سند در CRM قابل تغییر نیست.</div>
          </div>
        )}
      </div>
    </div>
  );

}
