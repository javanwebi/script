import React, { useEffect, useState } from "react";
import { parseQuotePaymentPolicy } from '../../../crm/server/quotePaymentPolicy';
import { Link, useNavigate } from "react-router-dom";
import { ArrowUpLeft, CheckCircle2, Clock3, FileText, LoaderCircle, XCircle } from "lucide-react";
import { useCart } from "../../context/CartContext";
import { useAuth } from "../../context/AuthContext";
import { memberPath } from "../storefront/MemberAccess";
import { toPersianDigits, formatPrice } from "../../utils/formatters";
import "./PortalInquiries.css";
import { resolveCustomerProforma } from "../../utils/customerProformaPresentation";
import { matchesQuoteFilter, type CustomerOrderFilter } from "../../utils/customerOrderFilters";

type Decision = "accept" | "reject";
const isQuoteAwaitingReview = (status: string) => status === "pending" || status === "reviewing";

export function PortalInquiries({ labels, filter, hideHeader = false }: { labels: Record<string, string>; filter?: CustomerOrderFilter; hideHeader?: boolean }) {
  const { inquiries, decideInquiry, addAcceptedQuoteToCart } = useCart();
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [visibleCount, setVisibleCount] = useState(20);
  const text = (value: string) => labels[value] || value;

  useEffect(() => setVisibleCount(20), [filter]);
  const visibleInquiries = filter ? inquiries.filter((item) => {
    const presentation = resolveCustomerProforma(item, currentUser?.id);
    const status = presentation.status === "awaiting_validity" ||
      (!presentation.document && ["answered", "approved"].includes(presentation.status))
      ? "pending" : presentation.status;
    return matchesQuoteFilter({ status }, filter);
  }) : inquiries;
  if (!visibleInquiries.length) return null;

  const handleDecision = async (inquiryId: string, decision: Decision) => {
    if (busyId) return;
    setBusyId(inquiryId);
    setErrors((previous) => ({ ...previous, [inquiryId]: "" }));
    try {
      await decideInquiry(inquiryId, decision);
    } catch (error) {
      setErrors((previous) => ({
        ...previous,
        [inquiryId]: error instanceof Error ? error.message : "ثبت پاسخ شما انجام نشد. دوباره تلاش کنید.",
      }));
    } finally {
      setBusyId(null);
    }
  };

  const statusLabel = (status: string, hasSepidarDocument: boolean) => {
    if (isQuoteAwaitingReview(status)) return "در حال پردازش پیش‌فاکتور";
    if (status === "answered" && hasSepidarDocument) return "پیش‌فاکتور سپیدار آماده بررسی";
    if (status === "answered" || status === "awaiting_validity") return "در انتظار تکمیل پیش‌فاکتور";
    if (status === "approved") return "تأیید شما ثبت شد";
    if (status === "rejected") return "درخواست رد شده";
    if (status === "expired") return "اعتبار سند پایان یافته";
    if (status === "converted_to_order") return "درخواست خرید برای پیگیری ارسال شد";
    return "در انتظار بررسی";
  };

  const statusClass = (status: string) => {
    if (isQuoteAwaitingReview(status)) return "portal-quote-status portal-quote-status-pending";
    if (status === "answered") return "portal-quote-status portal-quote-status-ready";
    if (status === "approved" || status === "converted_to_order") return "portal-quote-status portal-quote-status-approved";
    if (status === "rejected" || status === "expired") return "portal-quote-status portal-quote-status-rejected";
    return "portal-quote-status";
  };

  return (
    <section className="portal-inquiries space-y-4" aria-label="درخواست‌های قیمت و اسناد سپیدار">
      {!hideHeader && <header className="flex flex-col gap-1">
        <div className="flex items-center gap-2 text-sm font-black text-[#55565A]">
          <FileText size={19} className="text-[#E56B1E]" />
          {text("درخواست‌های من")}
        </div>
        <p className="text-xs leading-6 text-slate-500">
          وضعیت درخواست و سند رسمی را اینجا دنبال کنید.
        </p>
      </header>}

      <div className="space-y-3">
        {visibleInquiries.slice(0, visibleCount).map((item) => {
          const { document, status: displayStatus, actionable } = resolveCustomerProforma(item, currentUser?.id);
          const sourceLines = document?.lines?.length
            ? document.lines.map((line) => ({
                productCode: line.sku,
                productName: line.title,
                quantity: line.quantity,
                unit: line.unit,
                suggestedPrice: line.unitPrice,
                lineTotal: line.totalAmount,
              }))
            : (item.items?.length ? item.items : [{
                productCode: item.product.code,
                productName: item.product.name,
                quantity: item.quantity,
              }]);
          const totalQuantity = sourceLines.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
          const paymentPolicy = parseQuotePaymentPolicy(item.crmPaymentPolicy);
          const isReady = actionable && displayStatus === "answered";
          const isAccepted = actionable && displayStatus === "approved";
          const isBusy = busyId === item.id;
          const currencyLabel = document?.currency === "TOMAN" ? "تومان" : "ریال";

          return (
            <article key={item.id} className="portal-proforma-card rounded-2xl border border-[#eee6dc] bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="break-all text-sm font-black text-[#55565A]">{item.requestNumber || item.id}</strong>
                    <span className={statusClass(displayStatus)}>{statusLabel(displayStatus, Boolean(document))}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    ثبت {item.date} · {toPersianDigits(sourceLines.length)} قلم کالا · {toPersianDigits(totalQuantity)} عدد
                  </p>
                </div>
                {document?.pdfUrl && document.pdfUrl.startsWith("https://") && (
                  <a href={document.pdfUrl} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-bold text-slate-600 transition hover:border-[#E56B1E] hover:text-[#E56B1E]">
                    <FileText size={15} /> مشاهده PDF سپیدار
                  </a>
                )}
              </div>

              {(!document && ["pending", "reviewing", "answered", "approved"].includes(displayStatus)) && (
                <div className="portal-proforma-next mt-3 rounded-xl border border-orange-100 bg-[#fff9f3] p-3 text-xs leading-6 text-slate-700">
                  <Clock3 size={17} className="shrink-0 text-[#b74a14]" aria-hidden="true" />
                  <div>
                    <strong className="text-slate-900">درخواست شما ثبت شده</strong>
                    <p>فعلاً کاری لازم نیست. پیش‌فاکتور رسمی پس از بررسی و تأیید فروش، همین‌جا نمایش داده می‌شود.</p>
                  </div>
                </div>
              )}

              <details className="mt-4 rounded-xl border border-[#eee6dc]" open={sourceLines.length === 1}>
                <summary className="cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#b74a14]">اقلام درخواست</summary>
                <div className="divide-y divide-slate-100 border-t border-[#eee6dc]">
                {sourceLines.map((line) => (
                  <div key={line.productCode} className="flex flex-wrap items-center justify-between gap-2 px-3 py-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-700">{line.productName}</p>
                      <p className="mt-1 text-[10px] text-slate-500" dir="ltr">
                        {line.productCode} · {toPersianDigits(line.quantity)} {(line as any).unit || "عدد"}
                      </p>
                    </div>
                    {document && (
                      <div className="text-left">
                        <p className="text-xs font-black text-[#55565A]">{formatPrice(Number((line as any).suggestedPrice || 0))} {currencyLabel}</p>
                        <p className="text-[10px] text-slate-400">قیمت خوانده‌شده از سپیدار</p>
                      </div>
                    )}
                  </div>
                ))}
                </div>
              </details>

              {document && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
                  <div>
                    <p className="text-[10px] text-slate-500">پیش‌فاکتور رسمی سپیدار · شماره {document.number}</p>
                    <p className="mt-0.5 text-lg font-black tabular-nums text-[#E56B1B]">
                      {formatPrice(document.totalAmount)} <span className="text-xs">{currencyLabel}</span>
                    </p>
                    <p className="mt-1 text-[10px] text-slate-500">تاریخ: {document.issueDate}{document.dueDate ? " · معتبر تا: " + new Date(document.dueDate).toLocaleDateString("fa-IR") : ""}</p>
                  </div>
                  <div className="text-left text-[10px] leading-5 text-slate-500">
                    <p>وضعیت سند: {document.status || "ثبت‌شده در سپیدار"}</p>
                    {document.paymentStatus && <p>وضعیت پرداخت: {document.paymentStatus}</p>}
                    <p>منبع مبلغ رسمی: سپیدار</p>
                  </div>
                </div>
              )}

              {document && <div className="mt-3 rounded-xl border border-slate-200 p-3 text-xs leading-6">
                <strong>شرایط پرداخت تعیین‌شده توسط CRM</strong>
                {paymentPolicy ? <div className="mt-1 space-y-1 text-slate-700">
                  <p>نقدی — درگاه پرداخت آنلاین</p>
                  {paymentPolicy.methods.includes('credit') && <p>اعتباری — مهلت تسویه {toPersianDigits(paymentPolicy.creditDays || 0)} روز</p>}
                  {paymentPolicy.methods.includes('check') && <p>چکی — مهلت {toPersianDigits(paymentPolicy.checkDays || 0)} روز</p>}
                  <p className="text-[10px] text-slate-500">انتخاب روش پرداخت در مرحله تکمیل سفارش و پس از کنترل اعتبار انجام می‌شود.</p>
                </div> : <p className="text-amber-800">در انتظار تعیین شرایط پرداخت از سوی واحد فروش</p>}
              </div>}
              {displayStatus === "awaiting_validity" && <p className="mt-3 rounded-lg bg-orange-50 p-3 text-xs text-slate-700">مهلت اعتبار سند هنوز تأیید نشده است. فعلاً اقدامی لازم نیست.</p>}
              {isReady && (
                <div className="mt-4 flex flex-col gap-3 rounded-xl border border-orange-100 bg-orange-50/40 p-3">
                  <div className="flex items-start gap-2 text-xs leading-6 text-slate-700">
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-[#E56B1E]" />
                    <p>سند رسمی سپیدار آماده بررسی است. تأیید یا رد شما در پرونده CRM ثبت می‌شود و سند حسابداری تغییر نمی‌کند.</p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button type="button" disabled={isBusy || !paymentPolicy} onClick={() => void handleDecision(item.id, "accept")} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#E56B1E] px-4 py-2 text-xs font-black text-white transition hover:bg-[#c85612] disabled:opacity-50">
                      {isBusy ? <LoaderCircle size={15} className="animate-spin" /> : <CheckCircle2 size={15} />} تأیید پیش‌فاکتور
                    </button>
                    <button type="button" disabled={isBusy} onClick={() => void handleDecision(item.id, "reject")} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 transition hover:border-red-200 hover:text-red-600 disabled:opacity-50">
                      <XCircle size={15} /> رد پیش‌فاکتور
                    </button>
                  </div>
                </div>
              )}

              {isAccepted && (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3 text-xs leading-6 text-emerald-900">
                  <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <p>تأیید شما در پرونده CRM ثبت شد. قدم بعدی: پیش‌فاکتور تأییدشده را برای تکمیل خرید به سبد ببرید.</p>
                    <button type="button" className="rounded-lg bg-[#E56B1E] px-4 py-2 text-white font-bold" onClick={()=>{if(addAcceptedQuoteToCart(item.id)) navigate("/cart");}}>افزودن به سبد خرید</button>
                  </div>
                </div>
              )}

              {item.status === "converted_to_order" && (
                <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-xs text-emerald-800">
                  درخواست خرید برای پیگیری واحد فروش ارسال شده است. وضعیت سفارش رسمی پس از ثبت در سپیدار به‌روزرسانی می‌شود.
                </div>
              )}

              {errors[item.id] && <p role="alert" className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs leading-6 text-red-700">{errors[item.id]}</p>}

              <div className="mt-3 flex justify-end">
                <Link to={memberPath(currentUser, item.product.code)} className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 transition hover:text-[#E56B1E]">
                  مشاهده قطعه <ArrowUpLeft size={14} />
                </Link>
              </div>
            </article>
          );
        })}
      </div>
      {visibleCount < visibleInquiries.length && <button type="button" className="w-full rounded-xl border border-slate-200 p-3 text-sm font-bold text-slate-700" onClick={() => setVisibleCount((n) => n + 20)}>نمایش درخواست‌های بیشتر</button>}
    </section>
  );
}
