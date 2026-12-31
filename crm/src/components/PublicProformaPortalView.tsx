import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Printer,
  FileText,
  Loader2,
  MessageSquareWarning,
  ShieldCheck,
} from 'lucide-react';
import { ProformaItem, SellerProfile } from '../types';
import { crmApi } from '../services/crmApi';
import OfficialProformaDocument from './OfficialProformaDocument';
import { formatIRR, toPersianDigits } from '../utils/persian';

interface PublicProformaPortalViewProps {
  shareToken: string;
}

export default function PublicProformaPortalView({ shareToken }: PublicProformaPortalViewProps) {
  const [proforma, setProforma] = useState<ProformaItem | null>(null);
  const [seller, setSeller] = useState<SellerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [customerNote, setCustomerNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [decisionMessage, setDecisionMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    crmApi
      .fetchPublicProformaByToken(shareToken)
      .then((res) => {
        if (!active) return;
        setProforma(res.data.proforma);
        setSeller(res.data.sellerProfile);
        setError(null);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.message || 'پیش‌فاکتور مورد نظر یافت نشد یا لینک منقضی شده است.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [shareToken]);

  const handleDecision = async (decision: 'approve' | 'request_revision') => {
    if (decision === 'request_revision' && !customerNote.trim()) {
      setDecisionMessage('لطفاً علت درخواست اصلاح یا تغییرات مد نظر خود را در کادر توضیحات بنویسید.');
      return;
    }
    setIsSubmitting(true);
    setDecisionMessage(null);
    try {
      const res = await crmApi.submitPublicProformaDecision(shareToken, {
        decision,
        note: customerNote.trim() || undefined,
      });
      setProforma(res.data);
      setDecisionMessage(
        decision === 'approve'
          ? 'تایید شما با موفقیت در سامانه بازرگانی ثبت شد. کارشناس مربوطه جهت نهایی‌سازی سفارش با شما هماهنگ خواهد کرد.'
          : 'درخواست اصلاح شما ثبت شد و به کارشناس فروش ارجاع گردید.'
      );
    } catch (err: any) {
      setDecisionMessage(err?.message || 'خطا در ثبت نظر شما');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div
        className="min-h-screen bg-[#F6F6F7] flex flex-col items-center justify-center gap-3 text-crm-g700 font-sans"
        dir="rtl"
      >
        <Loader2 className="w-8 h-8 animate-spin text-[#E56B1E]" />
        <p className="text-sm font-medium">در حال بارگذاری پیش‌فاکتور رسمی...</p>
      </div>
    );
  }

  if (error || !proforma || !seller) {
    return (
      <div
        className="min-h-screen bg-[#F6F6F7] flex flex-col items-center justify-center p-6 text-center font-sans"
        dir="rtl"
      >
        <div className="bg-white border border-crm-g200 rounded-xl p-8 max-w-md w-full space-y-3 shadow-sm">
          <AlertCircle className="w-10 h-10 text-crm-danger mx-auto" />
          <h1 className="text-base font-bold text-crm-g900">عدم دسترسی به پیش‌فاکتور</h1>
          <p className="text-xs text-crm-g600 leading-relaxed">{error}</p>
        </div>
      </div>
    );
  }

  const currencyLabel = proforma.currency === 'TOMAN' ? 'تومان' : 'ریال';
  const isApproved =
    proforma.status === 'customer_approved' ||
    proforma.status === 'payment_completed' ||
    proforma.status === 'final_invoice_issued';
  const isRevisionRequested = proforma.status === 'revision_requested';

  return (
    <div className="min-h-screen bg-[#F6F6F7] text-crm-g900 font-sans pb-12" dir="rtl">
      {/* Top Action Header (hidden on print) */}
      <header className="bg-[#2E2F33] text-white px-4 sm:px-8 py-4 shadow-md print:hidden">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {seller.logoImageDataUrl ? (
              <div className="w-11 h-11 rounded-lg bg-white p-1 flex items-center justify-center shrink-0">
                <img
                  src={seller.logoImageDataUrl}
                  alt={seller.name}
                  referrerPolicy="no-referrer"
                  className="max-h-9 max-w-9 object-contain"
                />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-lg bg-[#E56B1E] flex items-center justify-center text-white shrink-0">
                <FileText className="w-5 h-5" />
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold">
                  پورتال مشاهده و تایید آنلاین پیش‌فاکتور — {seller.name || 'صنعت‌پیش (قطعه سرام)'}
                </h1>
                <span className="text-[11px] px-2 py-0.5 rounded bg-crm-brand/20 text-crm-brand-line border border-crm-brand/30 font-mono">
                  #{toPersianDigits(proforma.proformaSerial)}
                </span>
              </div>
              <p className="text-xs text-crm-g300 mt-0.5">
                خریدار: {proforma.buyer?.name || '-'} | مبلغ قابل پرداخت:{' '}
                <span className="font-bold text-white tabular-nums">
                  {toPersianDigits(formatIRR(proforma.payableAmount))} {currencyLabel}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ / دانلود PDF</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Customer Online Decision Panel (hidden on print) */}
        <section className="bg-white border border-crm-g200 rounded-xl p-5 shadow-xs space-y-4 print:hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-crm-g100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-[#E56B1E]" />
              <div>
                <h2 className="text-sm font-bold text-crm-g900">
                  تایید آنلاین یا ثبت درخواست اصلاح پیش‌فاکتور
                </h2>
                <p className="text-xs text-crm-g500 mt-0.5">
                  بدون نیاز به نام کاربری می‌توانید این پیش‌فاکتور را تایید کنید یا موارد اصلاحی را برای کارشناس فروش ارسال نمایید.
                </p>
              </div>
            </div>

            <div>
              {isApproved ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-crm-success-soft text-crm-success border border-crm-success-soft text-xs font-bold">
                  <CheckCircle2 className="w-4 h-4 text-crm-success" />
                  <span>تاییدشده توسط مشتری</span>
                </span>
              ) : isRevisionRequested ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-crm-warning-soft text-crm-warning border border-crm-warning-soft text-xs font-bold">
                  <MessageSquareWarning className="w-4 h-4 text-crm-warning" />
                  <span>درخواست اصلاح ثبت شده است</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-crm-info-soft text-crm-info border border-crm-info-soft text-xs font-bold">
                  <span>در انتظار بررسی و تایید شما</span>
                </span>
              )}
            </div>
          </div>

          {decisionMessage && (
            <div className="p-3.5 rounded-lg bg-crm-brand-soft border border-crm-brand-line text-crm-brand-hover text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-crm-brand-hover shrink-0" />
              <span>{decisionMessage}</span>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-crm-g700 mb-1.5">
                توضیحات مشتری (اختیاری برای تایید / الزامی برای درخواست اصلاح):
              </label>
              <textarea
                rows={2}
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="مثال: لطفاً تعداد ردیف ۲ را به ۲۰ عدد تغییر دهید یا شرایط ارسال را مشخص فرمایید..."
                className="w-full border border-crm-g300 rounded-lg px-3 py-2 text-xs text-crm-g800 focus:outline-none focus:border-[#E56B1E]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isSubmitting || isApproved}
                onClick={() => void handleDecision('approve')}
                className="px-4 py-2.5 rounded-lg bg-[#E56B1E] hover:bg-[#CC5C15] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isApproved ? 'این پیش‌فاکتور تایید شده است' : 'تایید نهایی پیش‌فاکتور'}
                </span>
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleDecision('request_revision')}
                className="px-4 py-2.5 rounded-lg bg-crm-warning-soft hover:bg-crm-warning-soft text-crm-warning border border-crm-warning text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <MessageSquareWarning className="w-4 h-4 text-crm-warning" />
                <span>درخواست اصلاح پیش‌فاکتور</span>
              </button>
            </div>
          </div>
        </section>

        {/* Official Proforma Document */}
        <section className="bg-white rounded-xl shadow-sm border border-crm-g200 p-2 sm:p-4">
          <OfficialProformaDocument
            proforma={proforma}
            seller={seller}
            mode="proforma"
            includeStamp={false}
            printable={true}
          />
        </section>
      </main>
    </div>
  );
}
