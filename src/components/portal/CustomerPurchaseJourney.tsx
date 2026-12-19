import React from "react";
import { Check, Clock3, PackageCheck } from "lucide-react";
import { formatPrice, toPersianDigits } from "../../utils/formatters";
import { derivePurchaseJourney, type CustomerJourneyOrder, type CustomerJourneyQuote } from "../../utils/customerPurchaseJourney";
import "./CustomerPurchaseJourney.css";

const stages = ["ثبت درخواست", "پیش‌فاکتور", "پرداخت و دریافت", "آماده‌سازی و تحویل"] as const;
function faDate(value?: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(date)
    : undefined;
}

export function CustomerPurchaseJourney({ quote, order }: {
  quote?: CustomerJourneyQuote;
  order?: CustomerJourneyOrder;
}) {
  const state = derivePurchaseJourney({ quote, order });
  const deadline = faDate(state.deadline);
  const delivery = faDate(state.delivery);
  return (
    <section className="customer-purchase-journey" dir="rtl" aria-label="مراحل سفارش مشتری">
      <ol className="customer-purchase-steps">
        {stages.map((label, index) => {
          const complete = !state.closed && index < state.activeStep;
          const current = !state.closed && index === state.activeStep;
          return (
            <li key={label} className={complete ? "is-complete" : current ? "is-current" : "is-upcoming"} aria-current={current ? "step" : undefined}>
              <span className="customer-purchase-step-index" aria-hidden="true">{complete ? <Check size={14} /> : toPersianDigits(index + 1)}</span>
              <span>{label}</span>
            </li>
          );
        })}
      </ol>
      <div className="customer-purchase-next">
        <span className={`customer-purchase-status${state.closed ? " is-closed" : ""}`}>
          {state.closed ? <Clock3 size={15} /> : order?.status === "delivered" ? <PackageCheck size={15} /> : <Clock3 size={15} />}
          {state.statusText}
        </span>
        <p>{state.nextAction}</p>
        <div className="customer-purchase-meta">
          <span>مسئول مرحله: <b>{state.responsible}</b></span>
          {state.amount !== undefined && <span>مبلغ معتبر: <b>{formatPrice(state.amount)} تومان</b></span>}
          {deadline && <span>اعتبار تا: <b>{deadline}</b></span>}
          {delivery && <span>تاریخ درخواستی دریافت: <b>{delivery}</b></span>}
          {state.operationalStatus && <span>وضعیت انبار/ارسال: <b>{state.operationalStatus}</b></span>}
          {state.agreedDelivery && <span>تاریخ اعلامی انبار: <b>{state.agreedDelivery}</b></span>}
          {state.actualDelivery && <span>تاریخ تحویل واقعی: <b>{state.actualDelivery}</b></span>}
          {order?.paymentMethod && <span>روش پرداخت ثبت‌شده: <b>{order.paymentMethod}</b></span>}
          {order?.shippingMethod && <span>نحوه دریافت: <b>{order.shippingMethod === "pickup" ? "مراجعه حضوری پس از اعلام آمادگی" : order.shippingMethod}</b></span>}
          {state.trackingCode && <span>کد رهگیری: <bdi dir="ltr">{state.trackingCode}</bdi></span>}
        </div>
      </div>
    </section>
  );
}
