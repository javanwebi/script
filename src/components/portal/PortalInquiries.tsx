import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import {
  ArrowUpLeft,
  CheckCircle2,
  Clock3,
  FileText,
  LoaderCircle,
  Printer,
  XCircle,
} from "lucide-react";
import { useCart } from "../../context/CartContext";
import { useAuth } from "../../context/AuthContext";
import { memberPath } from "../storefront/MemberAccess";
import { toPersianDigits, formatPrice } from "../../utils/formatters";
import "./PortalInquiries.css";
import { portalQuoteState, quoteMatches, matchesQuoteFilter, quoteDisplayStatus, type CustomerOrderFilter } from "../../utils/customerOrderFilters";

type Decision = "accept" | "reject";

export function PortalInquiries({ labels, filter, hideHeader = false, query = "", now }: { labels: Record<string, string>; filter?: CustomerOrderFilter; hideHeader?: boolean; query?: string; now?: number }) {
  const {
    inquiries,
    decideInquiry,
    addAcceptedQuoteToCart,
    quoteCheckoutId,
  } = useCart();
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const text = (value: string) => labels[value] || value;

  const [visibleCount, setVisibleCount] = useState(20);
  React.useEffect(() => setVisibleCount(20), [filter, query]);
  const [confirmReject, setConfirmReject] = useState<string | null>(null);
  React.useEffect(() => setConfirmReject(null), [filter, query, currentUser?.id]);
  const visibleInquiries = inquiries.filter((item) => Boolean(currentUser?.id && item.customerId === currentUser.id) && quoteMatches(query,item) && (!filter || matchesQuoteFilter(portalQuoteState(item), filter, now)));
  const priority = (status: string) => status === "answered" ? 0 : status === "approved" ? 1 : status === "pending" ? 2 : 3;
  visibleInquiries.sort((a,b) => priority(quoteDisplayStatus(portalQuoteState(a),now)) - priority(quoteDisplayStatus(portalQuoteState(b),now)));
  if (!visibleInquiries.length) return null;

  const statusLabel = (status: string) => {
    switch (status) {
      case "needs_review": return "نیاز به بررسی فروش";
      case "pending": return "در حال پردازش پیش‌فاکتور";
      case "answered": return "در انتظار تأیید شما";
      case "approved": return "تأیید شما ثبت شد";
      case "rejected": return "پیش‌فاکتور رد شده";
      case "expired": return "اعتبار پیش‌فاکتور پایان یافته";
      case "converted_to_order": return "تبدیل‌شده به سفارش";
      default: return "در انتظار بررسی";
    }
  };

  const statusClass = (status: string) => {
    if (status === "pending" || status === "needs_review") return "portal-quote-status portal-quote-status-pending";
    if (status === "answered") return "portal-quote-status portal-quote-status-ready";
    if (status === "approved" || status === "converted_to_order") return "portal-quote-status portal-quote-status-approved";
    if (status === "rejected" || status === "expired") return "portal-quote-status portal-quote-status-rejected";
    return "portal-quote-status";
  };

  const handleDecision = async (inquiryId: string, decision: Decision) => {
    if (busyId) return;
    const target = visibleInquiries.find(item => item.id === inquiryId);
    if (!target || quoteDisplayStatus(portalQuoteState(target)) !== "answered") {
      setErrors(previous => ({...previous,[inquiryId]:"اعتبار پیشنهاد را دوباره بررسی کنید."}));
      return;
    }
    setConfirmReject(null);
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

  const handleAddToCart = (inquiryId: string) => {
    const target = visibleInquiries.find(item => item.id === inquiryId);
    if (target && quoteDisplayStatus(portalQuoteState(target)) === "approved" && addAcceptedQuoteToCart(inquiryId)) navigate("/cart");
    else setErrors(previous => ({...previous,[inquiryId]:"انتقال به سبد انجام نشد. اعتبار پیشنهاد و وضعیت سبد را بررسی کنید."}));
  };

  const handlePrint = (inquiryId: string) => {
    const node = document.getElementById(`portal-quote-print-${inquiryId}`);
    if (!node) return;
    node.setAttribute("data-print-active", "true");
    document.body.classList.add("portal-printing-quote");
    window.print();
    window.setTimeout(() => {
      node.removeAttribute("data-print-active");
      document.body.classList.remove("portal-printing-quote");
    }, 500);
  };

  return (
    <section className="portal-inquiries space-y-4" aria-label="درخواست‌های پیش‌فاکتور">
      {!hideHeader && <header className="flex flex-col gap-1">
        <div className="flex items-center gap-2 text-sm font-black text-[#55565A]">
          <FileText size={19} className="text-[#E56B1E]" />
          {text("درخواست‌های پیش‌فاکتور من")}
        </div>
        <p className="text-xs leading-6 text-slate-500">
          درخواست‌ها، قیمت‌های اعلام‌شده و پیش‌فاکتورهای آماده خرید را از همین بخش پیگیری کنید.
        </p>
      </header>}

      <div className="space-y-3">
        {visibleInquiries.slice(0, visibleCount).map((item) => {
          const displayStatus = quoteDisplayStatus(portalQuoteState(item), now);
          const lines = item.items?.length ? item.items : [{
            productCode: item.product.code,
            productName: item.product.name,
            quantity: item.quantity,
          }];

          const isReady = displayStatus === "answered";
          const isAccepted = displayStatus === "approved" && item.customerDecision === "accepted" && Boolean(item.items?.length);
          const isConverted = item.status === "converted_to_order";
          const canPrint = item.answeredPrice !== undefined && item.answeredPrice !== null;
          const isBusy = busyId === item.id;
          const taxAmount = Number(item.taxAmount || 0);
          const subtotal = Number(item.subtotalAmount ?? Math.max(0, Number(item.answeredPrice || 0) - taxAmount));
          const seller = item.sellerInfo || {};

          return (
            <article key={item.id} className="sp-quote rounded-2xl border border-slate-200 bg-white p-4" data-action={isReady || isAccepted}>
              <h3 className="mb-3 text-base font-black">{lines[0]?.productName || "درخواست پیش‌فاکتور"}{lines.length > 1 && <small> و {toPersianDigits(lines.length-1)} قلم دیگر</small>}</h3>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-600">شماره پیگیری</span>
                    <bdi dir="ltr" className="break-all text-base font-black text-slate-900">
                      {item.requestNumber || item.id}
                    </bdi>
                    <span className={statusClass(displayStatus)}>{statusLabel(displayStatus)}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    ثبت {item.date} · {toPersianDigits(lines.length)} قلم کالا
                  </p>
                </div>
                {canPrint && (
                  <button
                    type="button"
                    onClick={() => handlePrint(item.id)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-bold text-slate-600 transition hover:border-[#E56B1E] hover:text-[#E56B1E]"
                  >
                    <Printer size={15} />
                    چاپ / ذخیره PDF
                  </button>
                )}
              </div>

              <details key={displayStatus} open={isReady || undefined}>
              <summary>مشاهده اقلام و تعداد</summary>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                {lines.map((line,index) => {
                  const priced = line as typeof line & { suggestedPrice?: number; unitPriceToman?: number; discountPercent?: number; unit?: string };
                  return (
                    <div key={line.productCode + "-" + index} className="flex flex-wrap items-center justify-between gap-2 px-3 py-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-700">{line.productName}</p>
                        <p className="mt-1 text-[10px] text-slate-500" dir="ltr">
                          {line.productCode} · {toPersianDigits(line.quantity)} {priced.unit || "عدد"}
                        </p>
                      </div>
                      {priced.suggestedPrice !== undefined && (
                        <div className="text-left">
                          <p className="text-xs font-black text-[#55565A]">{formatPrice(priced.suggestedPrice)} تومان</p>
                          <p className="text-[10px] text-slate-400">قیمت واحد اعلام‌شده</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              </details>
              {displayStatus === "rejected" && <p className="py-2 text-sm">پیشنهاد رد شده است. برای شرایط جدید از صفحه قطعه دوباره استعلام بگیرید.</p>}
              {item.status === "pending" && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-orange-100 bg-orange-50/70 p-3 text-xs leading-6 text-orange-900">
                  <Clock3 size={17} className="mt-0.5 shrink-0 text-[#E56B1E]" />
                  <div>
                    <strong>درخواست شما ثبت شده و در حال بررسی است.</strong>
                    <p>کارشناسان فروش در حال بررسی قیمت و شرایط تأمین هستند. نیازی به ثبت مجدد درخواست نیست؛ نتیجه در همین بخش نمایش داده می‌شود.</p>
                  </div>
                </div>
              )}

              {(displayStatus === "needs_review" || (displayStatus === "approved" && !isAccepted)) && <p role="status" className="mt-3 rounded-xl bg-orange-50 p-3 text-sm leading-7 text-orange-950">تأیید، اقلام یا مهلت این پیشنهاد کامل نیست. شماره پیگیری را برای بررسی به واحد فروش بدهید.</p>}
              {displayStatus === "expired" && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">اعتبار این پیش‌فاکتور پایان یافته است. برای خرید، درخواست قیمت جدید ثبت کنید.</p>}
              {canPrint && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
                  <div>
                    <p className="text-[10px] text-slate-500">مبلغ پیش‌فاکتور {item.taxEnabled ? "با مالیات" : "بدون مالیات"}</p>
                    <p className="mt-0.5 text-lg font-black tabular-nums text-[#E56B1E]">
                      {formatPrice(item.answeredPrice || 0)} <span className="text-xs">تومان</span>
                    </p>
                    {item.priceValidityDate && Number.isFinite(Date.parse(item.priceValidityDate)) && (
                      <p className="mt-1 text-[10px] text-slate-500">
                        معتبر تا {new Date(item.priceValidityDate).toLocaleString("fa-IR", {dateStyle:"short", timeStyle:"short", timeZone:"Asia/Tehran"})}
                      </p>
                    )}
                  </div>
                  <div className="text-left text-[10px] leading-5 text-slate-500">
                    <p>جمع اقلام: {formatPrice(subtotal)} تومان</p>
                    <p>{item.taxEnabled ? `مالیات ${toPersianDigits(item.taxPercent ?? 10)}٪: ${formatPrice(taxAmount)} تومان` : "مالیات محاسبه نشده است"}</p>
                  </div>
                </div>
              )}

              {item.paymentTerms && (
                <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-6 text-slate-600">
                  <strong>شرایط پرداخت:</strong> {item.paymentTerms}
                </p>
              )}

              {isReady && (
                <div className="mt-4 flex flex-col gap-3 rounded-xl border border-orange-100 bg-orange-50/40 p-3">
                  <div className="flex items-start gap-2 text-xs leading-6 text-slate-700">
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-[#E56B1E]" />
                    <p>قیمت‌گذاری انجام شده است. پیش‌فاکتور را بررسی کنید و در صورت تأیید، آن را به سبد خرید منتقل کنید.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handleDecision(item.id, "accept")}
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#E56B1E] px-4 py-2 text-xs font-black text-white transition hover:bg-[#c85612] disabled:opacity-50"
                    >
                      {isBusy ? <LoaderCircle size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                      تأیید پیش‌فاکتور
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => confirmReject === item.id ? void handleDecision(item.id, "reject") : setConfirmReject(item.id)}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 transition hover:border-red-200 hover:text-red-600 disabled:opacity-50"
                    >
                      <XCircle size={15} />
                      {confirmReject === item.id ? "تأیید رد پیش‌فاکتور" : "رد پیش‌فاکتور"}
                    </button>
                    {confirmReject === item.id && <button type="button" className="min-h-11 px-3 text-sm" onClick={() => setConfirmReject(null)}>انصراف از رد</button>}
                  </div>
                </div>
              )}

              {isAccepted && (
                <div className="mt-4 flex flex-col gap-3 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3">
                  <div className="flex items-start gap-2 text-xs leading-6 text-emerald-900">
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
                    <p>پیش‌فاکتور شما تأیید شده است. قیمت و تعداد اقلام قفل شده‌اند و هنگام ثبت سفارش از همین نسخه استفاده می‌شود.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddToCart(item.id)}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#E56B1E] px-4 py-2.5 text-xs font-black text-white transition hover:bg-[#c85612]"
                  >
                    <FileText size={16} />
                    {quoteCheckoutId === item.id ? "ادامه پرداخت پیش‌فاکتور" : "ثبت سفارش با این پیش‌فاکتور"}
                  </button>
                </div>
              )}

              {isConverted && (
                <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-xs text-emerald-800">
                  این پیش‌فاکتور به سفارش تبدیل شده است. شماره سفارش: <bdi dir="ltr">{item.convertedOrderId || "در سفارش‌های من"}</bdi>
                </div>
              )}

              {errors[item.id] && (
                <p role="alert" className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs leading-6 text-red-700">
                  {errors[item.id]}
                </p>
              )}

              <div className="mt-3 flex justify-end">
                <Link
                  to={memberPath(currentUser, item.product.code)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 transition hover:text-[#E56B1E]"
                >
                  مشاهده قطعه
                  <ArrowUpLeft size={14} />
                </Link>
              </div>

              {canPrint && (
                <div id={`portal-quote-print-${item.id}`} className="portal-quote-print" dir="rtl">
                  <div className="border-b-2 border-[#E56B1E] pb-5">
                    <div className="flex items-start justify-between gap-6">
                      <div>
                        <h1 className="text-2xl font-black text-slate-900">پیش‌فاکتور</h1>
                        <p className="mt-1 text-sm text-slate-500">نسخه جهت بررسی و تأیید مشتری · فاقد مهر</p>
                      </div>
                      <div className="text-left text-xs leading-6">
                        <p>شماره: {item.quoteExternalReference || item.requestNumber || item.id}</p>
                        <p>تاریخ: {item.date}</p>
                        {item.priceValidityDate && Number.isFinite(Date.parse(item.priceValidityDate)) && <p>اعتبار تا: {new Date(item.priceValidityDate).toLocaleString("fa-IR", {dateStyle:"short", timeStyle:"short", timeZone:"Asia/Tehran"})}</p>}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-6 py-5 text-xs leading-6">
                    <div>
                      <h2 className="mb-2 font-black">مشخصات فروشنده</h2>
                      <p>{seller.legalName || seller.companyName || "مشخصات فروشنده در CRM ثبت نشده است"}</p>
                      {seller.nationalId && <p>شناسه ملی: {seller.nationalId}</p>}
                      {seller.economicCode && <p>کد اقتصادی: {seller.economicCode}</p>}
                      {seller.registrationNumber && <p>شماره ثبت: {seller.registrationNumber}</p>}
                      {seller.address && <p>{seller.address}</p>}
                      {seller.phone && <p>تلفن: {seller.phone}</p>}
                    </div>
                    <div>
                      <h2 className="mb-2 font-black">مشخصات خریدار</h2>
                      <p>{currentUser?.fullName || item.product.name}</p>
                      {currentUser?.companyName && <p>{currentUser.companyName}</p>}
                      {currentUser?.phone && <p>تلفن: {currentUser.phone}</p>}
                    </div>
                  </div>
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-300 p-2">ردیف</th>
                        <th className="border border-slate-300 p-2 text-right">شرح کالا / کد</th>
                        <th className="border border-slate-300 p-2">تعداد</th>
                        <th className="border border-slate-300 p-2">قیمت واحد (تومان)</th>
                        <th className="border border-slate-300 p-2">مبلغ (تومان)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((line, index) => {
                        const priced = line as typeof line & { suggestedPrice?: number; unitPriceToman?: number };
                        const price = Number(priced.suggestedPrice ?? priced.unitPriceToman ?? 0);
                        return (
                          <tr key={line.productCode + "-" + index}>
                            <td className="border border-slate-300 p-2 text-center">{toPersianDigits(index + 1)}</td>
                            <td className="border border-slate-300 p-2">{line.productName}<br/><bdi dir="ltr">{line.productCode}</bdi></td>
                            <td className="border border-slate-300 p-2 text-center">{toPersianDigits(line.quantity)}</td>
                            <td className="border border-slate-300 p-2 text-center">{formatPrice(price)}</td>
                            <td className="border border-slate-300 p-2 text-center">{formatPrice(price * Number(line.quantity))}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <div className="ml-auto mt-5 w-full max-w-xs space-y-2 text-xs">
                    <div className="flex justify-between"><span>جمع اقلام</span><b>{formatPrice(subtotal)}</b></div>
                    <div className="flex justify-between"><span>{item.taxEnabled ? `مالیات ${item.taxPercent ?? 10}٪` : "مالیات"}</span><b>{formatPrice(taxAmount)}</b></div>
                    <div className="flex justify-between border-t border-slate-300 pt-3 text-base"><strong>مبلغ نهایی</strong><strong>{formatPrice(item.answeredPrice || 0)} تومان</strong></div>
                  </div>
                  {item.paymentTerms && <p className="mt-5 text-xs leading-6"><b>شرایط پرداخت:</b> {item.paymentTerms}</p>}
                  <p className="mt-8 border-t border-slate-200 pt-4 text-center text-[10px] text-slate-500">این سند پیش‌فاکتور است و فاکتور نهایی محسوب نمی‌شود. این نسخه فاقد مهر و امضا است.</p>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {visibleCount < visibleInquiries.length && <button type="button" className="w-full rounded-xl border border-slate-200 p-3 text-sm font-bold text-slate-700" onClick={() => setVisibleCount((n) => n + 20)}>نمایش درخواست‌های بیشتر</button>}
    </section>
  );
}
