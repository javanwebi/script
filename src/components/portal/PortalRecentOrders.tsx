import React, { useEffect, useState } from "react";
import { ArrowUpLeft, FileText, LoaderCircle, ReceiptText } from "lucide-react";
import { toPersianDigits } from "../../utils/formatters";

type SepidarInvoice = {
  id: string;
  number: string;
  issueDate: string;
  currency: "IRR" | "TOMAN";
  totalAmount: number;
  status?: string;
  paymentStatus?: string | null;
  pdfUrl?: string | null;
};

export function PortalRecentOrders({
  title,
  onOrders,
  labels,
  limit = 4,
}: {
  title: string;
  onOrders: () => void;
  labels: Record<string, string>;
  limit?: number;
}) {
  const [invoices, setInvoices] = useState<SepidarInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const label = (value: string) => labels[value] ?? value;
  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/portal/sepidar/invoices?limit=" + Math.min(100, Math.max(1, limit)) + "&offset=0", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.success) {
          throw new Error(payload.message || "فاکتورهای سپیدار هنوز در دسترس نیستند.");
        }
        if (active) setInvoices(Array.isArray(payload.data?.items) ? payload.data.items : []);
      } catch (cause) {
        if (active) {
          setInvoices([]);
          setError(cause instanceof Error ? cause.message : "دریافت فاکتورهای سپیدار ناموفق بود.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [limit]);

  const formatPrice = (amount: number) => new Intl.NumberFormat("fa-IR").format(amount || 0);
  return (
    <section className="portal-recent-orders portal-glass">
      <div className="portal-recent-heading">
        <div>
          <span className="store-eyebrow">{label("اسناد رسمی دریافت‌شده از سپیدار")}</span>
          <h2>{title}</h2>
        </div>
        <button type="button" onClick={onOrders}>
          {label("همه درخواست‌ها و اسناد")}
          <ArrowUpLeft size={16} />
        </button>
      </div>
      {loading && (
        <div className="portal-orders-empty" role="status">
          <LoaderCircle size={24} className="animate-spin" />
          <p>در حال دریافت فاکتورها از سپیدار…</p>
        </div>
      )}
      {!loading && error && (
        <div className="portal-orders-empty" role="status">
          <ReceiptText size={28} />
          <p>{error}</p>
          <small>پس از اتصال حساب مشتری به سپیدار، اسناد رسمی در این بخش نمایش داده می‌شوند.</small>
        </div>
      )}
      {!loading && !error && invoices.length === 0 && (
        <div className="portal-orders-empty">
          <ReceiptText size={28} />
          <div>
            <h3>{label("هنوز فاکتور رسمی در سپیدار ثبت نشده است")}</h3>
            <p>{label("پیش‌فاکتورها و درخواست‌های شما در بخش درخواست‌های من قابل پیگیری هستند.")}</p>
          </div>
        </div>
      )}
      {!loading && !error && invoices.length > 0 && (
        <div className="portal-order-rows">
          {invoices.map((invoice) => (
            <div key={invoice.id} className="flex min-w-0 items-center gap-2">
              <button type="button" onClick={onOrders} className="min-w-0 flex-1">
                <span className="portal-order-icon"><ReceiptText size={22} /></span>
                <span>
                  <strong>{invoice.number}</strong>
                  <small>{toPersianDigits(invoice.issueDate)} · {invoice.paymentStatus || invoice.status || "ثبت‌شده در سپیدار"}</small>
                </span>
                <strong className="portal-order-amount">
                  {formatPrice(Number(invoice.totalAmount || 0))} {invoice.currency === "TOMAN" ? "تومان" : "ریال"}
                </strong>
              </button>
              {invoice.pdfUrl && invoice.pdfUrl.startsWith("https://") && (
                <a href={invoice.pdfUrl} target="_blank" rel="noopener noreferrer"
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[10px] font-bold text-[#E56B1E]">
                  <FileText size={14} /> PDF
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
