import React from "react";
import { customerOrderFilters, type CustomerOrderFilter } from "../../utils/customerOrderFilters";
import { toPersianDigits } from "../../utils/formatters";

export function CustomerOrderFilters({ value, onChange, counts }: {
  value: CustomerOrderFilter;
  onChange: (value: CustomerOrderFilter) => void;
  counts: Record<CustomerOrderFilter, number>;
}) {
  const selected = value === "quote_approved" ? "payment" : value;
  const titles: Partial<Record<CustomerOrderFilter, string>> = { all:"همه سفارش‌ها", quote_ready:"در انتظار تأیید شما", payment:"در انتظار پرداخت" };
  const options = customerOrderFilters.filter(([key]) => key !== "quote_approved" && (key === "all" || key === selected || counts[key] > 0));
  if (options.length === 1) return <p className="text-sm font-bold text-slate-700">همه سفارش‌ها</p>;
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:max-w-xs">
      وضعیت
      <select aria-label="فیلتر وضعیت سفارش‌ها و پیش‌فاکتورها" value={selected}
        onChange={event => onChange(event.target.value as CustomerOrderFilter)}
        className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E56B1E]">
        {options.map(([key, title]) => (
          <option key={key} value={key}>{titles[key] || title}{counts[key] > 0 ? ' (' + toPersianDigits(counts[key]) + ')' : ''}</option>
        ))}
      </select>
    </label>
  );
}
