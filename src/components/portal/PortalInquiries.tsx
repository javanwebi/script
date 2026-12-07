import React from "react";
import { Link } from "react-router-dom";
import { ArrowUpLeft, FileText } from "lucide-react";
import { useCart } from "../../context/CartContext";
import { useAuth } from "../../context/AuthContext";
import { memberPath } from "../storefront/MemberAccess";
import { toPersianDigits, formatPrice } from "../../utils/formatters";

export function PortalInquiries({
  labels,
}: {
  labels: Record<string, string>;
}) {
  const { inquiries } = useCart();
  const { currentUser } = useAuth();
  const text = (s: string) => labels[s] || s;
  if (!inquiries.length) return null;

  const statusLabel = (status: string) => {
    if (status === "pending") return "در حال پردازش پیش‌فاکتور";
    if (status === "approved") return "پیش‌فاکتور تأیید شده";
    if (status === "rejected") return "درخواست رد شده";
    if (status === "expired") return "اعتبار پیش‌فاکتور پایان یافته";
    return "پیش‌فاکتور آماده بررسی";
  };

  return (
    <section className="portal-inquiries">
      <div>
        <span>
          <FileText size={19} />
          {text("درخواست‌های پیش‌فاکتور من")}
        </span>
        <small>{text("وضعیت درخواست‌ها و قیمت‌های اعلام‌شده توسط کارشناسان فروش")}</small>
      </div>
      {inquiries.slice(0, 10).map((item) => {
        const lines = item.items?.length ? item.items : [{
          productCode: item.product.code,
          productName: item.product.name,
          quantity: item.quantity,
        }];
        const totalQuantity = lines.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
        return (
          <article key={item.id}>
            <div>
              <strong>{lines[0]?.productName || item.product.name}</strong>
              <span dir="ltr">{item.requestNumber || item.id}</span>
              <small>
                {toPersianDigits(lines.length)} قلم کالا · {toPersianDigits(totalQuantity)} عدد · {item.date}
              </small>
              {lines.length > 1 && (
                <ul className="mt-2 space-y-1 text-[11px] text-slate-500">
                  {lines.slice(0, 3).map((line) => (
                    <li key={line.productCode} className="flex flex-wrap gap-2">
                      <bdi dir="ltr">{line.productCode}</bdi>
                      <span>{line.productName}</span>
                      <span>× {toPersianDigits(line.quantity)}</span>
                    </li>
                  ))}
                  {lines.length > 3 && <li>و {toPersianDigits(lines.length - 3)} قلم دیگر</li>}
                </ul>
              )}
            </div>
            <div>
              <b>{statusLabel(item.status)}</b>
              {item.answeredPrice !== undefined && (
                <span>{formatPrice(item.answeredPrice)} تومان</span>
              )}
              {item.priceValidityDate && (
                <small>اعتبار تا {new Date(item.priceValidityDate).toLocaleDateString("fa-IR")}</small>
              )}
              <Link to={memberPath(currentUser, item.product.code)}>
                مشاهده قطعه
                <ArrowUpLeft size={16} />
              </Link>
            </div>
          </article>
        );
      })}
    </section>
  );
}
