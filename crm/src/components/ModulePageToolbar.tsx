import { ChevronLeft, ChevronRight, LoaderCircle, Search } from 'lucide-react';
import type { ModulePageConfig, ModulePageQuery } from '../hooks/useModuleDataPage';
import { formatPersianNumber, toPersianDigits } from '../utils/persian';

export type AdditionalModuleFilter = { field: string; label: string; options: { value: string; label: string }[] };

type Props = {
  additionalFilters?: AdditionalModuleFilter[];
  primaryFilter?: AdditionalModuleFilter;
  config: ModulePageConfig;
  query: ModulePageQuery;
  total: number;
  totalPages: number;
  loading: boolean;
  error: string;
  onChange: (patch: Partial<ModulePageQuery>) => void;
};

export default function ModulePageToolbar({ config, query, total, totalPages, loading, error, onChange, additionalFilters = [], primaryFilter }: Props) {
  const from = total ? (query.page - 1) * query.pageSize + 1 : 0;
  const to = Math.min(query.page * query.pageSize, total);
  const inputClass = 'min-h-10 w-full rounded-md border border-crm-g200 bg-white px-3 text-[13px] text-crm-g800 outline-none focus:border-[#E56B1E] focus:ring-2 focus:ring-crm-brand-soft';
  return <section data-crm-filter dir="rtl" aria-label={`جست‌وجو و صفحه‌بندی ${config.title}`} className="crm-module-toolbar mx-4 mt-3 bg-white py-3 sm:mx-6">
    {primaryFilter && <nav aria-label={primaryFilter.label} className="crm-source-tabs mb-4">
      {[{ value: '', label: 'همه' }, ...primaryFilter.options].map(option => <button key={option.value} type="button"
        aria-pressed={(query.extraFilters?.[primaryFilter.field] || '') === option.value}
        onClick={() => onChange({ extraFilters: { ...query.extraFilters, [primaryFilter.field]: option.value } })}>{option.label}</button>)}
    </nav>}
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.5fr)_minmax(150px,1fr)_minmax(150px,1fr)_auto] sm:items-end">
      <label className="relative block">
        <span className="mb-1 block text-xs font-semibold text-crm-g700">جست‌وجو در {config.title}</span>
        <Search size={15} aria-hidden="true" className="absolute right-3 top-[2.15rem] text-crm-g400" />
        <input value={query.q} maxLength={120} onChange={(event) => onChange({ q: event.target.value })} placeholder={config.module === "orders" ? "شماره سفارش، شماره پیگیری، کد کالا یا مشتری…" : "نام، شماره، شناسه…"} className={`${inputClass} pr-9`} />
      </label>
      {config.filterField && <label className="block">
        <span className="mb-1 block text-xs font-semibold text-crm-g700">{config.filterLabel || 'فیلتر'}</span>
        <select aria-label={config.filterLabel || 'فیلتر'} value={query.filterValue} onChange={(event) => onChange({ filterValue: event.target.value })} className={inputClass}>
          <option value="">همه موارد</option>
          {(config.filterOptions || []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>}
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-crm-g700">مرتب‌سازی</span>
        <select aria-label="مرتب‌سازی" value={query.sort || config.sorts[0]?.value} onChange={(event) => onChange({ sort: event.target.value })} className={inputClass}>
          {config.sorts.map((sort) => <option key={sort.value} value={sort.value}>{sort.label}</option>)}
        </select>
      </label>
      <button type="button" aria-label={query.direction === 'desc' ? 'نزولی؛ تغییر به صعودی' : 'صعودی؛ تغییر به نزولی'} onClick={() => onChange({ direction: query.direction === 'desc' ? 'asc' : 'desc' })} className="min-h-10 rounded-xl border border-crm-g200 px-3 text-xs font-bold text-[#55565A] hover:border-[#E56B1E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E56B1E]">
        {query.direction === 'desc' ? 'نزولی ↓' : 'صعودی ↑'}
      </button>
    </div>
    {additionalFilters.length > 0 && <details className="mt-3 border-t border-crm-line pt-3" open={Object.values(query.extraFilters || {}).some(Boolean) || undefined}>
      <summary className="text-[13px] font-semibold text-crm-g700 cursor-pointer">فیلترهای تکمیلی</summary>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 pt-3">
        {additionalFilters.map(filter => <label key={filter.field} className="block"><span className="mb-1 block text-xs font-semibold text-crm-g700">{filter.label}</span><select className={inputClass} value={query.extraFilters?.[filter.field] || ''} onChange={event => onChange({ extraFilters: { ...query.extraFilters, [filter.field]: event.target.value } })}><option value="">همه موارد</option>{filter.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>)}
      </div>
    </details>}
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-crm-g100 pt-3 text-[11px] text-[#55565A]">
      <div className="flex min-h-8 items-center gap-2" role="status" aria-live="polite">
        {loading && <LoaderCircle size={14} className="animate-spin text-[#E56B1E]" />}
        {error ? <span className="font-semibold text-crm-danger">{error}</span> : <span>{toPersianDigits(formatPersianNumber(from))}–{toPersianDigits(formatPersianNumber(to))} از {toPersianDigits(formatPersianNumber(total))} مورد</span>}
      </div>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1">تعداد در صفحه
          <select aria-label="تعداد در صفحه" value={query.pageSize} onChange={(event) => onChange({ pageSize: Number(event.target.value) })} className="min-h-9 rounded-lg border border-crm-g200 bg-white px-2">
            {[25, 50, 100].map((size) => <option key={size} value={size}>{toPersianDigits(size)}</option>)}
          </select>
        </label>
        <button type="button" disabled={loading || query.page <= 1} onClick={() => onChange({ page: query.page - 1 })} aria-label="صفحه قبلی" className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-crm-g200 px-3 font-bold disabled:opacity-40"><ChevronRight size={15} />قبلی</button>
        <span className="whitespace-nowrap">{toPersianDigits(query.page)} / {toPersianDigits(totalPages)}</span>
        <button type="button" disabled={loading || query.page >= totalPages} onClick={() => onChange({ page: query.page + 1 })} aria-label="صفحه بعدی" className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-crm-g200 px-3 font-bold disabled:opacity-40">بعدی<ChevronLeft size={15} /></button>
      </div>
    </div>
  </section>;
}
