import { useState, useMemo } from 'react';
import {
  ChevronRight,
  ChevronLeft,
  ChevronsRight,
  ChevronsLeft,
  RefreshCw,
  Plus,
  HelpCircle,
  AlertTriangle,
  X,
  ChevronUp,
  Calendar,
  CheckCircle2,
  Scale,
  Sparkles,
  ArrowRight,
  Check,
} from 'lucide-react';
import { Deal, Stage, Pipeline } from '../types';
import { toPersianDigits, formatIRR } from '../utils/persian';

interface ForecastViewProps {
  deals: Deal[];
  stages: Stage[];
  pipelines?: Pipeline[];
  onDealClick?: (deal: Deal) => void;
  onOpenAddDeal?: () => void;
  onRefresh?: () => void;
  selectedPipelineId?: string;
  onSelectPipelineId?: (id: string) => void;
}

interface MonthColumn {
  id: string;
  name: string;
  year: string;
}

export default function ForecastView({
  deals,
  stages,
  pipelines = [],
  onDealClick,
  onOpenAddDeal,
  onRefresh,
  selectedPipelineId = 'pipeline-sms',
  onSelectPipelineId,
}: ForecastViewProps) {
  const [isDrawerOpen, setIsDrawerOpen] = useState(true);
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const [localPipelineFilter, setLocalPipelineFilter] = useState<string>(selectedPipelineId || 'pipeline-sms');
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Month columns (Images 2 & 3)
  const [months, setMonths] = useState<MonthColumn[]>([
    { id: '1405-06', name: 'شهریور', year: '۱۴۰۵' },
    { id: '1405-07', name: 'مهر', year: '۱۴۰۵' },
    { id: '1405-08', name: 'آبان', year: '۱۴۰۵' },
    { id: '1405-09', name: 'آذر', year: '۱۴۰۵' },
    { id: '1405-10', name: 'دی', year: '۱۴۰۵' },
  ]);

  // Deal assignment to months (in memory for interactive drag/assign)
  const [dealMonthMap, setDealMonthMap] = useState<Record<string, string>>({
    '1d6738b4-2c75-42dd-b668-a76a7117665c': '1405-06', // معامله سید حسین طلبه (محصولات) -> شهریور ۱۴۰۵
  });

  // Filter deals for current pipeline
  const pipelineDeals = useMemo(() => {
    if (!localPipelineFilter || localPipelineFilter === 'all') return deals;
    return deals.filter(
      (d) =>
        d.pipelineId === localPipelineFilter ||
        (localPipelineFilter === 'pipeline-sms' && (d.title.includes('پیامک') || d.title.includes('حسین'))) ||
        (localPipelineFilter === 'pipeline-site' && d.title.includes('سایت'))
    );
  }, [deals, localPipelineFilter]);

  // Open deals without estimated close date
  const unassignedDeals = useMemo(() => {
    return pipelineDeals.filter((d) => !dealMonthMap[d.id] && d.status !== 'Won' && d.amount === 0);
  }, [pipelineDeals, dealMonthMap]);

  const handleAssignMonth = (dealId: string, monthId: string) => {
    setDealMonthMap((prev) => ({
      ...prev,
      [dealId]: monthId,
    }));
  };

  const handleAssignAllToNextMonth = () => {
    const nextMonth = '1405-07'; // مهر ۱۴۰۵
    const newMap = { ...dealMonthMap };
    unassignedDeals.forEach((d) => {
      newMap[d.id] = nextMonth;
    });
    setDealMonthMap(newMap);
  };

  const handleQuickRefresh = () => {
    setIsRefreshing(true);
    if (onRefresh) onRefresh();
    setTimeout(() => setIsRefreshing(false), 600);
  };

  return (
    <div className="flex-1 bg-[#f0f2f5] min-h-screen flex flex-col font-sans select-none text-right" dir="rtl">
      {/* Top Forecast Toolbar (Images 2 & 3) */}
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        {/* Right Controls: Pipeline Selector, Refresh, Date Navigation */}
        <div className="flex items-center flex-wrap gap-2.5">
          {/* Pipeline Selector */}
          <div className="relative">
            <select
              value={localPipelineFilter}
              onChange={(e) => {
                setLocalPipelineFilter(e.target.value);
                if (onSelectPipelineId) onSelectPipelineId(e.target.value);
              }}
              className="appearance-none bg-white border border-slate-300 hover:border-slate-400 rounded-md py-1.5 pr-3 pl-8 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-none focus:ring-1 focus:ring-teal-500"
            >
              <option value="pipeline-sms">کاریز پیامکی</option>
              <option value="pipeline-site">کاریز سایت</option>
              <option value="all">همه کاریزها</option>
            </select>
            <ChevronUp className="w-3.5 h-3.5 rotate-180 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
          </div>

          {/* Quick Refresh Button */}
          <button
            onClick={handleQuickRefresh}
            className="flex items-center gap-1.5 bg-white border border-slate-300 hover:border-slate-400 text-slate-700 hover:text-teal-700 rounded-md py-1.5 px-3 text-xs font-medium transition-colors cursor-pointer shadow-2xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRefreshing ? 'animate-spin text-teal-600' : ''}`} />
            <span>بروزرسانی سریع صفحه</span>
          </button>

          {/* Timeline Navigation: >> > امروز < << */}
          <div className="flex items-center bg-white border border-slate-300 rounded-md text-xs text-slate-700 overflow-hidden shadow-2xs">
            <button
              title="ماه‌های بعدی"
              className="px-2 py-1.5 hover:bg-slate-100 border-l border-slate-200 transition-colors"
            >
              <ChevronsRight className="w-3.5 h-3.5 text-slate-600" />
            </button>
            <button
              title="ماه بعدی"
              className="px-2 py-1.5 hover:bg-slate-100 border-l border-slate-200 transition-colors"
            >
              <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
            </button>
            <button className="px-3 py-1.5 font-bold hover:bg-slate-100 border-l border-slate-200 text-slate-800 transition-colors">
              امروز
            </button>
            <button
              title="ماه قبلی"
              className="px-2 py-1.5 hover:bg-slate-100 border-l border-slate-200 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5 text-slate-600" />
            </button>
            <button
              title="ماه‌های قبلی"
              className="px-2 py-1.5 hover:bg-slate-100 transition-colors"
            >
              <ChevronsLeft className="w-3.5 h-3.5 text-slate-600" />
            </button>
          </div>
        </div>

        {/* Left Action Buttons: [راهنمای استفاده از پیش بینی], [افزودن معامله] */}
        <div className="flex items-center gap-2">
          {/* Blue Guide Button */}
          <button
            onClick={() => setIsGuideModalOpen(true)}
            className="flex items-center gap-1.5 bg-[#2563eb] hover:bg-[#1d4ed8] text-white px-3.5 py-1.5 rounded-md text-xs font-bold transition-colors shadow-xs cursor-pointer"
          >
            <HelpCircle className="w-4 h-4" />
            <span>راهنمای استفاده از پیش بینی</span>
          </button>

          {/* Green Add Deal Button */}
          <button
            onClick={onOpenAddDeal}
            className="flex items-center gap-1.5 bg-[#0da574] hover:bg-[#0b8a61] text-white px-3.5 py-1.5 rounded-md text-xs font-bold transition-colors shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>افزودن معامله</span>
          </button>
        </div>
      </div>

      {/* Main Board Container */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Month Columns Container (Images 2 & 3) */}
        <div className="flex-1 overflow-x-auto p-4 flex gap-3.5 items-start">
          {months.map((month) => {
            const monthDeals = pipelineDeals.filter((d) => dealMonthMap[d.id] === month.id);
            const totalMonthAmount = monthDeals.reduce((sum, d) => sum + (d.amount || 0), 0);

            return (
              <div
                key={month.id}
                className="w-72 shrink-0 bg-white rounded-lg border border-slate-200/90 shadow-2xs flex flex-col max-h-[calc(100vh-140px)]"
              >
                {/* Column Header */}
                <div className="p-3 border-b border-slate-100 bg-[#f8fafc] rounded-t-lg">
                  <div className="flex items-center justify-between">
                    <h2 className="font-bold text-slate-800 text-sm">
                      {month.name} {month.year}
                    </h2>
                    <span className="font-mono text-xs font-bold text-slate-900">
                      {toPersianDigits(formatIRR(totalMonthAmount))}
                    </span>
                  </div>

                  {/* Sub-header details: + 0 IRR, Balance scale icon */}
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                    <span>+ ۰ IRR</span>
                    <div className="flex items-center gap-1">
                      <Scale className="w-3 h-3 text-slate-400" />
                      <span>۰</span>
                    </div>
                  </div>
                </div>

                {/* Cards Container */}
                <div className="p-3 flex-1 overflow-y-auto space-y-3 min-h-[300px]">
                  {monthDeals.length === 0 ? (
                    <div className="h-40 border-2 border-dashed border-slate-200 rounded-lg flex flex-col items-center justify-center text-slate-400 text-xs gap-1">
                      <span>بدون معامله</span>
                      <span className="text-[10px] text-slate-400">می‌توانید معامله را به این ماه انتقال دهید</span>
                    </div>
                  ) : (
                    monthDeals.map((deal) => {
                      const isWon = deal.status === 'Won';

                      return (
                        <div
                          key={deal.id}
                          onClick={() => onDealClick && onDealClick(deal)}
                          className="bg-white border border-slate-200 hover:border-teal-500 rounded-lg p-3 shadow-2xs transition-all hover:shadow-xs cursor-pointer space-y-2.5 relative group"
                        >
                          {/* Card Header: (موفق شد) Badge + Title */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1 flex-1">
                              {isWon && (
                                <div className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  <span>(موفق شد)</span>
                                </div>
                              )}
                              <h3 className="font-bold text-xs text-slate-900 group-hover:text-teal-700 transition-colors">
                                {deal.title}
                              </h3>
                            </div>

                            {/* Warning triangle icon (Image 2 & 3) */}
                            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                          </div>

                          {/* Customer line: با ... */}
                          <div className="text-[11px] text-slate-500">
                            <span>با</span>{' '}
                            <span className="text-slate-800 font-medium">
                              {deal.customerName || 'مشتری دیدار'}
                            </span>
                          </div>

                          {/* Amount */}
                          <div className="flex items-center justify-between text-xs pt-0.5">
                            <span className="text-slate-400 text-[10px]">مبلغ:</span>
                            <span className="font-bold font-mono text-slate-800">
                              {deal.amount > 0 ? 'IRR ' + formatIRR(deal.amount) : 'در انتظار پیش‌فاکتور سپیدار'}
                            </span>
                          </div>

                          {/* Segmented stage progress indicator bar (Image 2 & 3) */}
                          <div className="flex items-center gap-1 pt-1">
                            {Array.from({ length: 8 }).map((_, idx) => (
                              <div
                                key={idx}
                                className={`flex-1 h-1.5 rounded-xs transition-colors ${
                                  isWon
                                    ? 'bg-emerald-500' // All filled green for won
                                    : idx < 4
                                    ? 'bg-emerald-500'
                                    : 'bg-slate-200'
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Side Drawer for Open Deals without close date (Image 2) */}
        {isDrawerOpen ? (
          <aside className="w-80 sm:w-96 bg-white border-r border-slate-200 shadow-xl flex flex-col shrink-0 z-30 animate-in slide-in-from-right-8 duration-200">
            {/* Drawer Header */}
            <div className="p-4 border-b border-slate-200 flex items-start justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  معامله باز بدون تاریخ احتمالی بستن
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">
                  {toPersianDigits(unassignedDeals.length)} معامله , ۰ IRR
                </p>
              </div>

              {/* Close Button */}
              <button
                onClick={() => setIsDrawerOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                title="بستن پنل"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sub-action: تعیین تاریخ برای تمام معاملات باز */}
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <button
                onClick={handleAssignAllToNextMonth}
                className="text-teal-700 hover:text-teal-800 font-bold hover:underline cursor-pointer flex items-center gap-1"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>تعیین تاریخ برای تمام معاملات باز</span>
              </button>
            </div>

            {/* Deal Cards in Drawer */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {unassignedDeals.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  تمام معاملات باز دارای تاریخ پیش‌بینی هستند.
                </div>
              ) : (
                unassignedDeals.map((deal, index) => {
                  // Segment count (1 for lead, 4 for deal 2)
                  const filledSegments = index === 0 ? 1 : 4;

                  return (
                    <div
                      key={deal.id}
                      onClick={() => onDealClick && onDealClick(deal)}
                      className="bg-white border border-slate-200 hover:border-teal-500 rounded-lg p-3.5 shadow-2xs hover:shadow-xs transition-all cursor-pointer space-y-2.5 relative group"
                    >
                      {/* Title + Warning Icon */}
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-bold text-xs text-slate-900 group-hover:text-teal-700 transition-colors">
                          {deal.title}
                        </h4>
                        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                      </div>

                      {/* با ... */}
                      <div className="text-[11px] text-slate-500">
                        <span>با</span>{' '}
                        <span className="text-slate-700 font-medium">
                          {deal.customerName || 'مشتری'}
                        </span>
                      </div>

                      {/* ۰ IRR */}
                      <div className="text-xs font-mono font-bold text-slate-800">
                        {toPersianDigits(0)} IRR
                      </div>

                      {/* Segmented Stage Indicator (1 or 4 filled green) */}
                      <div className="flex items-center gap-1 pt-1">
                        {Array.from({ length: 8 }).map((_, idx) => (
                          <div
                            key={idx}
                            className={`flex-1 h-1.5 rounded-xs ${
                              idx < filledSegments ? 'bg-emerald-500' : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>

                      {/* Quick Month Assignment Dropdown */}
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">تخصیص به ماه:</span>
                        <select
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => handleAssignMonth(deal.id, e.target.value)}
                          defaultValue=""
                          className="bg-slate-50 border border-slate-200 rounded px-2 py-0.5 text-[11px] text-teal-800 font-medium cursor-pointer hover:bg-slate-100 focus:outline-none"
                        >
                          <option value="" disabled>
                            انتخاب ماه...
                          </option>
                          {months.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} {m.year}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        ) : (
          /* Docked Accordion Trigger at Bottom (Image 3) */
          <div className="absolute bottom-4 right-4 z-20">
            <button
              onClick={() => setIsDrawerOpen(true)}
              className="flex items-center gap-2 bg-white border border-slate-300 hover:border-teal-600 text-slate-800 px-4 py-2 rounded-lg shadow-lg hover:shadow-xl transition-all font-bold text-xs cursor-pointer group"
            >
              <ChevronUp className="w-4 h-4 text-slate-600 group-hover:text-teal-700 transition-colors" />
              <span>معامله باز بدون تاریخ احتمالی بستن</span>
              {unassignedDeals.length > 0 && (
                <span className="bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full text-[10px] font-mono">
                  {toPersianDigits(unassignedDeals.length)}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Guide Modal: راهنمای استفاده از پیش‌بینی */}
      {isGuideModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <HelpCircle className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm">
                  راهنمای استفاده از پیش‌بینی فروش دیدار
                </h3>
              </div>
              <button
                onClick={() => setIsGuideModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
              <p>
                بخش پیش‌بینی به شما این امکان را می‌دهد که حجم درآمد و معاملات خود را در ماه‌های آینده شبیه‌سازی کرده و تحقق فروش را ارزیابی نمایید:
              </p>

              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-2 text-slate-700">
                <div className="flex items-start gap-2">
                  <div className="w-2 h-2 rounded-full bg-teal-500 mt-1.5 shrink-0" />
                  <p>
                    <strong>معاملات باز:</strong> معاملاتی که هنوز تاریخ احتمالی بستن برای آن‌ها مشخص نشده در پنل کناری قرار می‌گیرند.
                  </p>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-2 h-2 rounded-full bg-teal-500 mt-1.5 shrink-0" />
                  <p>
                    <strong>شاخص مراحل (نوار سبز):</strong> نشان‌دهنده میزان پیشرفت معامله در مراحل کاریز انتخابی است.
                  </p>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-2 h-2 rounded-full bg-teal-500 mt-1.5 shrink-0" />
                  <p>
                    <strong>تراز و تعادل:</strong> آیکون ترازو (⚖️) نسبت هدف‌گذاری ماه به پیش‌بینی واقعی را محاسبه می‌کند.
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setIsGuideModalOpen(false)}
                className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-4 py-2 rounded-md transition-colors cursor-pointer"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
