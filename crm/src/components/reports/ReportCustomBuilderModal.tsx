import { useState, FormEvent } from 'react';
import { X, BarChart3, PieChart, TrendingUp, Table, PlusCircle, Check } from 'lucide-react';

export interface CustomReportConfig {
  id: string;
  title: string;
  entity: 'deals' | 'activities' | 'sources' | 'products';
  groupBy: 'stage' | 'owner' | 'source' | 'lostReason' | 'month';
  metric: 'amount' | 'count' | 'avg';
  chartType: 'bar' | 'donut' | 'line' | 'table';
  createdAt: string;
}

interface ReportCustomBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (config: CustomReportConfig) => void;
}

export default function ReportCustomBuilderModal({
  isOpen,
  onClose,
  onSave,
}: ReportCustomBuilderModalProps) {
  const [title, setTitle] = useState('');
  const [entity, setEntity] = useState<'deals' | 'activities' | 'sources' | 'products'>('deals');
  const [groupBy, setGroupBy] = useState<'stage' | 'owner' | 'source' | 'lostReason' | 'month'>('stage');
  const [metric, setMetric] = useState<'amount' | 'count' | 'avg'>('amount');
  const [chartType, setChartType] = useState<'bar' | 'donut' | 'line' | 'table'>('bar');

  if (!isOpen) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const newConfig: CustomReportConfig = {
      id: `custom-${Date.now()}`,
      title: title.trim(),
      entity,
      groupBy,
      metric,
      chartType,
      createdAt: new Date().toLocaleDateString('fa-IR'),
    };

    onSave(newConfig);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs font-sans text-right" dir="rtl">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-[#009688] flex items-center justify-center">
              <PlusCircle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-sm">ایجاد گزارش سفارشی جدید</h3>
              <p className="text-[11px] text-slate-500">طراحی و ساخت گزارش اختصاصی مطابق فیلدها و سنجه‌های دیدار</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          {/* 1. نام گزارش */}
          <div>
            <label className="block text-slate-700 font-bold mb-1">
              عنوان گزارش <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: گزارش فروش به تفکیک شیوه آشنایی و مرحله"
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:border-[#009688] focus:bg-white transition-all text-xs"
            />
          </div>

          {/* 2. موضوع گزارش */}
          <div>
            <label className="block text-slate-700 font-bold mb-1">موضوع اصلی داده‌ها</label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'deals', label: 'معاملات و فروش' },
                { id: 'activities', label: 'فعالیت‌ها و پیگیری‌ها' },
                { id: 'sources', label: 'کانال‌ها و منابع جذب' },
                { id: 'products', label: 'محصولات و اقلام' },
              ].map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => setEntity(item.id as any)}
                  className={`p-2.5 rounded-lg border text-right font-medium transition-all cursor-pointer ${
                    entity === item.id
                      ? 'bg-teal-50 border-[#009688] text-[#009688] font-bold shadow-2xs'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. دسته‌بندی بر اساس */}
          <div>
            <label className="block text-slate-700 font-bold mb-1">دسته‌بندی و گروه‌بندی بر اساس</label>
            <select
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as any)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-800 font-medium focus:outline-none focus:border-[#009688]"
            >
              <option value="stage">مراحل کاریز فروش</option>
              <option value="owner">کارشناس و مسئول فروش</option>
              <option value="source">شیوه آشنایی (کانال ورودی)</option>
              <option value="lostReason">دلیل ناموفق شدن معامله</option>
              <option value="month">ماه ثبت</option>
            </select>
          </div>

          {/* 4. سنجه محاسباتی */}
          <div>
            <label className="block text-slate-700 font-bold mb-1">سنجه و شاخص محاسبه</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'amount', label: 'مجموع ارزش ریالی' },
                { id: 'count', label: 'تعداد موارد' },
                { id: 'avg', label: 'میانگین مبالغ' },
              ].map((m) => (
                <button
                  type="button"
                  key={m.id}
                  onClick={() => setMetric(m.id as any)}
                  className={`py-2 px-2 rounded-lg border text-center transition-all cursor-pointer font-medium ${
                    metric === m.id
                      ? 'bg-teal-50 border-[#009688] text-[#009688] font-bold'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* 5. نوع نمودار پیش‌فرض */}
          <div>
            <label className="block text-slate-700 font-bold mb-1">نوع نمایش بصری پیش‌فرض</label>
            <div className="grid grid-cols-4 gap-2">
              {[
                { id: 'bar', label: 'ستونی', icon: BarChart3 },
                { id: 'donut', label: 'دایره‌ای', icon: PieChart },
                { id: 'line', label: 'خطی', icon: TrendingUp },
                { id: 'table', label: 'جدول', icon: Table },
              ].map((c) => {
                const Icon = c.icon;
                return (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => setChartType(c.id as any)}
                    className={`py-2 px-2 rounded-lg border flex flex-col items-center gap-1.5 transition-all cursor-pointer ${
                      chartType === c.id
                        ? 'bg-teal-50 border-[#009688] text-[#009688] font-bold'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-[#009688] hover:bg-[#00796b] text-white font-bold transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>ایجاد و مشاهده گزارش</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
