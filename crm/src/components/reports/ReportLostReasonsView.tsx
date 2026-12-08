import { useState, useMemo } from 'react';
import {
  AlertCircle,
  BarChart3,
  PieChart as PieIcon,
  Table as TableIcon,
  DollarSign,
  TrendingDown,
  XCircle,
  ArrowUpRight
} from 'lucide-react';
import { Deal } from '../../types';
import { toPersianDigits, formatIRR } from '../../utils/persian';

interface ReportLostReasonsViewProps {
  deals: Deal[];
  onSelectReasonForDrillDown: (reasonTitle: string, reasonDeals: Deal[]) => void;
}

export default function ReportLostReasonsView({
  deals,
  onSelectReasonForDrillDown,
}: ReportLostReasonsViewProps) {
  const [viewMode, setViewMode] = useState<'donut' | 'bar' | 'table'>('donut');
  const [metricMode, setMetricMode] = useState<'amount' | 'count'>('amount');

  // Defined Didar CRM lost reasons
  const reasonsList = [
    { title: 'قیمت بالا / عدم توافق مالی', color: '#f43f5e' },
    { title: 'خرید از رقیب', color: '#fb923c' },
    { title: 'عدم پاسخگویی و در دسترس نبودن', color: '#a855f7' },
    { title: 'عدم نیاز فعلی / تغییر اولویت', color: '#3b82f6' },
    { title: 'کمبود امکانات و ویژگی‌های فنی', color: '#14b8a6' },
    { title: 'سایر موارد', color: '#64748b' },
  ];

  // Calculate real lost deals stats
  const { lostStats, totalLostCount, totalLostAmount, maxVal } = useMemo(() => {
    const lostDeals = deals.filter((d) => d.status === 'Lost');

    const stats = reasonsList.map((r, index) => {
      const matching = lostDeals.filter((d) => {
        if (d.lostReason) return d.lostReason === r.title || r.title.includes(d.lostReason);
        return index === reasonsList.length - 1; // unassigned lost reason goes to 'سایر موارد'
      });

      const count = matching.length;
      const amount = matching.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);

      return {
        title: r.title,
        color: r.color,
        count,
        amount,
        deals: matching,
      };
    });

    const sumCount = stats.reduce((sum, s) => sum + s.count, 0);
    const sumAmount = stats.reduce((sum, s) => sum + s.amount, 0);

    const statsWithPercent = stats.map((s) => ({
      ...s,
      countPercent: sumCount > 0 ? Math.round((s.count / sumCount) * 100) : 0,
      amountPercent: sumAmount > 0 ? Math.round((s.amount / sumAmount) * 100) : 0,
    }));

    const max =
      metricMode === 'amount'
        ? Math.max(...statsWithPercent.map((s) => s.amount), 1)
        : Math.max(...statsWithPercent.map((s) => s.count), 1);

    return {
      lostStats: statsWithPercent,
      totalLostCount: sumCount,
      totalLostAmount: sumAmount,
      maxVal: max,
    };
  }, [deals, metricMode]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 sm:p-6 space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <XCircle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                گزارش علل ناموفق شدن معاملات (Lost Reasons)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                شناسایی نقاط ضعف چرخه فروش، ریزش مشتریان و دلایل عدم دستیابی به توافق
              </p>
            </div>
          </div>
        </div>

        {/* Toggles */}
        <div className="flex items-center gap-2">
          {/* Amount / Count */}
          <div className="bg-slate-100 p-0.5 rounded-lg flex items-center text-xs font-bold text-slate-600">
            <button
              type="button"
              onClick={() => setMetricMode('amount')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                metricMode === 'amount'
                  ? 'bg-white text-slate-900 shadow-2xs font-bold'
                  : 'hover:text-slate-900'
              }`}
            >
              مبلغ (IRR)
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('count')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                metricMode === 'count'
                  ? 'bg-white text-slate-900 shadow-2xs font-bold'
                  : 'hover:text-slate-900'
              }`}
            >
              تعداد
            </button>
          </div>

          {/* View Mode */}
          <div className="bg-slate-100 p-0.5 rounded-lg flex items-center text-xs text-slate-600">
            <button
              type="button"
              onClick={() => setViewMode('donut')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'donut' ? 'bg-white text-[#009688] shadow-2xs' : 'hover:text-slate-900'
              }`}
              title="نمودار دایره‌ای / دونات"
            >
              <PieIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('bar')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'bar' ? 'bg-white text-[#009688] shadow-2xs' : 'hover:text-slate-900'
              }`}
              title="نمودار ستونی"
            >
              <BarChart3 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'table' ? 'bg-white text-[#009688] shadow-2xs' : 'hover:text-slate-900'
              }`}
              title="جدول تفصیلی داده‌ها"
            >
              <TableIcon className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Quick Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-rose-50/50 border border-rose-200/70 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-slate-500">کل مبالغ از دست رفته</span>
          <div className="text-base font-black text-rose-700 font-mono">
            {toPersianDigits(formatIRR(totalLostAmount))}
          </div>
        </div>
        <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-slate-500">تعداد کل معاملات ناموفق</span>
          <div className="text-base font-black text-slate-900 font-mono">
            {toPersianDigits(totalLostCount)} معامله
          </div>
        </div>
        <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-slate-500">اصلی‌ترین علت باخت</span>
          <div className="text-sm font-bold text-slate-800 truncate">
            {lostStats[0]?.title || 'قیمت بالا'}
          </div>
        </div>
      </div>

      {/* 1. Donut / Segments Representation */}
      {viewMode === 'donut' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center py-3">
          {/* Visual Donut representation */}
          <div className="flex flex-col items-center justify-center p-4">
            <div className="relative w-48 h-48 rounded-full border-8 border-slate-100 flex items-center justify-center shadow-inner">
              {/* Stacked circular segments visual */}
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  background: `conic-gradient(
                    ${lostStats[0]?.color} 0% ${lostStats[0]?.amountPercent}%,
                    ${lostStats[1]?.color} ${lostStats[0]?.amountPercent}% ${lostStats[0]?.amountPercent + lostStats[1]?.amountPercent}%,
                    ${lostStats[2]?.color} ${lostStats[0]?.amountPercent + lostStats[1]?.amountPercent}% ${lostStats[0]?.amountPercent + lostStats[1]?.amountPercent + lostStats[2]?.amountPercent}%,
                    ${lostStats[3]?.color} ${lostStats[0]?.amountPercent + lostStats[1]?.amountPercent + lostStats[2]?.amountPercent}% 100%
                  )`,
                  mask: 'radial-gradient(transparent 58%, black 60%)',
                  WebkitMask: 'radial-gradient(transparent 58%, black 60%)',
                }}
              />
              <div className="text-center z-10 space-y-0.5">
                <span className="text-[10px] text-slate-400 block">مجموع از دست رفته</span>
                <span className="text-xs font-black text-slate-800 font-mono block">
                  {toPersianDigits(formatIRR(totalLostAmount))}
                </span>
                <span className="text-[10px] text-slate-500 block">
                  {toPersianDigits(totalLostCount)} مورد
                </span>
              </div>
            </div>
          </div>

          {/* Legend and interactive badges */}
          <div className="space-y-2.5">
            {lostStats.map((item) => (
              <div
                key={item.title}
                onClick={() => onSelectReasonForDrillDown(item.title, item.deals)}
                className="p-3 bg-slate-50 hover:bg-slate-100/90 rounded-xl border border-slate-200/80 transition-all cursor-pointer flex items-center justify-between group"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-3.5 h-3.5 rounded-md shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <div>
                    <span className="font-bold text-slate-900 text-xs block group-hover:text-[#009688] transition-colors">
                      {item.title}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {toPersianDigits(item.count)} معامله
                    </span>
                  </div>
                </div>

                <div className="text-left font-mono">
                  <span className="font-black text-slate-900 text-xs block">
                    {toPersianDigits(formatIRR(item.amount))}
                  </span>
                  <span className="text-[10px] text-slate-500 font-bold">
                    %{toPersianDigits(metricMode === 'amount' ? item.amountPercent : item.countPercent)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Bar Chart View */}
      {viewMode === 'bar' && (
        <div className="space-y-4 py-2">
          {lostStats.map((item) => {
            const currentVal = metricMode === 'amount' ? item.amount : item.count;
            const barWidth = maxVal > 0 ? Math.max(6, Math.round((currentVal / maxVal) * 100)) : 10;

            return (
              <div
                key={item.title}
                onClick={() => onSelectReasonForDrillDown(item.title, item.deals)}
                className="space-y-1.5 p-2 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-xs"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="font-bold text-slate-800">{item.title}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono">
                    <span className="text-slate-500 text-[11px]">
                      {toPersianDigits(item.count)} معامله
                    </span>
                    <span className="font-bold text-slate-900">
                      {toPersianDigits(formatIRR(item.amount))}
                    </span>
                    <span className="bg-rose-50 text-rose-700 font-bold px-1.5 py-0.5 rounded text-[10px]">
                      %{toPersianDigits(item.amountPercent)}
                    </span>
                  </div>
                </div>

                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden flex">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3. Detailed Data Table View */}
      {viewMode === 'table' && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-bold bg-slate-50/80">
                <th className="p-3">علت ناموفق شدن</th>
                <th className="p-3">تعداد معامله</th>
                <th className="p-3">درصد تعداد</th>
                <th className="p-3">ارزش مالی از دست رفته (IRR)</th>
                <th className="p-3">درصد ارزش ریالی</th>
                <th className="p-3">اقدام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lostStats.map((item) => (
                <tr key={item.title} className="hover:bg-slate-50 transition-colors">
                  <td className="p-3 font-bold text-slate-900 flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span>{item.title}</span>
                  </td>
                  <td className="p-3 font-mono text-slate-800">{toPersianDigits(item.count)}</td>
                  <td className="p-3 font-mono text-slate-600">%{toPersianDigits(item.countPercent)}</td>
                  <td className="p-3 font-mono font-bold text-rose-700">
                    {toPersianDigits(formatIRR(item.amount))}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <div className="w-16 bg-slate-200 h-2 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(5, item.amountPercent)}%`,
                            backgroundColor: item.color,
                          }}
                        />
                      </div>
                      <span className="font-mono text-[11px] text-slate-600">
                        %{toPersianDigits(item.amountPercent)}
                      </span>
                    </div>
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => onSelectReasonForDrillDown(item.title, item.deals)}
                      className="px-2.5 py-1 rounded bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      مشاهده موارد
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
