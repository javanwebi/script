import React from "react";
import { customerOrderFilters, orderGuide, type CustomerOrderFilter } from "../../utils/customerOrderFilters";
import { toPersianDigits } from "../../utils/formatters";
import "./OrderJourney.css";

export function useQuoteClock(quotes: readonly { priceValidityDate?: string | null }[]) {
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const update = () => setNow(Date.now());
    const next = quotes.reduce((min, q) => {
      const t = Date.parse(q.priceValidityDate || "");
      return t > now ? Math.min(t, min) : min;
    }, Infinity);
    const timer = Number.isFinite(next) ? window.setTimeout(update, Math.min(2147483647, Math.max(10, next - Date.now() + 5))) : undefined;
    window.addEventListener("focus", update);
    return () => { window.clearTimeout(timer); window.removeEventListener("focus", update); };
  }, [quotes, now]);
  return now;
}

export function CustomerOrderFilters({value, onChange, counts, query, onQuery}: {
  value: CustomerOrderFilter;
  onChange: (value: CustomerOrderFilter) => void;
  counts: Record<CustomerOrderFilter, number>;
  query: string;
  onQuery: (value: string) => void;
}) {
  const stages = [["quote_pending","بررسی فروش"],["quote_ready","تأیید شما"],["quote_approved","تکمیل خرید"],
    ["payment","پرداخت و مالی"],["processing","آماده‌سازی"],["shipped","در راه"]] as const;
  if (!counts.all && value === "all" && !query) {
    return <section className="sp-start" aria-label="همه سفارش‌ها">
      <h3>همه سفارش‌ها</h3>
      <p role="status">در حال حاضر سفارشی برای نمایش نیست. اگر قبلاً درخواست داده‌اید، وضعیت اتصال را بررسی کنید.</p>
      <ol>
        <li><b>انتخاب کالا</b><span>تعداد را مشخص کنید و درخواست پیش‌فاکتور بدهید.</span></li>
        <li><b>بررسی پیشنهاد فروش</b><span>با شماره پیگیری، قیمت و مهلت تأیید را همین‌جا ببینید.</span></li>
        <li><b>تکمیل و پیگیری خرید</b><span>بعد از تأیید، خرید را تکمیل و مرسوله را تا تحویل پیگیری کنید.</span></li>
      </ol>
    </section>;
  }
  return <section className="sp-control" aria-label="پیگیری خرید">
    <div className="sp-stages">
      {stages.map(([id,label]) => <button key={id} type="button" aria-pressed={value === id}
        onClick={() => onChange(value === id ? "all" : id)}>
        <span>{label}</span><b>{toPersianDigits(counts[id])}</b>
      </button>)}
    </div>
    <div className="sp-find">
      <input type="search" value={query} onChange={event => onQuery(event.target.value)}
        aria-label="جست‌وجوی سفارش یا درخواست" placeholder="شماره پیگیری، سفارش، نام یا کد کالا" />
      <select aria-label="فیلتر وضعیت سفارش‌ها و پیش‌فاکتورها" value={value}
        onChange={event => onChange(event.target.value as CustomerOrderFilter)}>
        {customerOrderFilters.map(([id,label]) => <option key={id} value={id}>{label} ({toPersianDigits(counts[id])})</option>)}
      </select>
    </div>
    <div className="sp-results"><span role="status">{counts[value] ? toPersianDigits(counts[value]) + " نتیجه" : "موردی در این نما پیدا نشد."}</span>
      {(value !== "all" || query) && <button type="button" onClick={() => {onQuery(""); onChange("all");}}>پاک کردن فیلترها</button>}
    </div>
  </section>;
}

export function OrderJourney({order}: {order: Parameters<typeof orderGuide>[0]}) {
  const {step,title,next} = orderGuide(order);
  return <div className="sp-journey">
    <div><strong>{title}</strong>{step === 2 && order.trackingCode && <span>رهگیری <bdi dir="ltr">{order.trackingCode}</bdi></span>}</div>
    {step >= 0 && <ol aria-label="مسیر سفارش">{["مالی","آماده‌سازی","ارسال","تحویل"].map((stage,index) =>
      <li key={stage} aria-current={index === step ? "step" : undefined} data-done={index < step}>{stage}</li>)}</ol>}
    <p>{next}</p>
  </div>;
}
