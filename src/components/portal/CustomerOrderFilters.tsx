import React from "react";
import { customerOrderFilters, type CustomerOrderFilter } from "../../utils/customerOrderFilters";
import { toPersianDigits } from "../../utils/formatters";

export function CustomerOrderFilters({ value, onChange, counts }: {
  value: CustomerOrderFilter;
  onChange: (value: CustomerOrderFilter) => void;
  counts: Record<CustomerOrderFilter, number>;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="فیلتر سفارش‌ها و پیش‌فاکتورها">
      {customerOrderFilters.map(([key, title]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E56B1E] ${value === key ? "border-[#E56B1E] bg-orange-50 text-[#B84D10]" : "border-slate-200 bg-white text-slate-600 hover:border-orange-200"}`}>
          {title}<span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] tabular-nums">{toPersianDigits(counts[key])}</span>
        </button>
      ))}
    </div>
  );
}
