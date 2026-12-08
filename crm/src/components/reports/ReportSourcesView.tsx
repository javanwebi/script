import { useState, useMemo } from 'react';
import {
  PieChart as PieIcon,
  BarChart3,
  Table as TableIcon,
  MessageSquare,
  Globe,
  PhoneCall,
  Share2,
  Users2,
  Building2,
  TrendingUp,
  Sparkles
} from 'lucide-react';
import { Deal } from '../../types';
import { toPersianDigits, formatIRR } from '../../utils/persian';

interface ReportSourcesViewProps {
  deals: Deal[];
  onSelectSourceForDrillDown: (sourceTitle: string, sourceDeals: Deal[]) => void;
}

export default function ReportSourcesView({
  deals,
  onSelectSourceForDrillDown,
}: ReportSourcesViewProps) {
  const [viewMode, setViewMode] = useState<'table' | 'bar' | 'donut'>('table');
  const [metricMode, setMetricMode] = useState<'amount' | 'count'>('amount');

  // Lead sources configuration
  const sourceConfigs = [
    { title: 'پیامک (ربات هوشمند)', icon: MessageSquare, color: '#0284c7' },
    { title: 'وب‌سایت دیدار', icon: Globe, color: '#0d9488' },
    { title: 'تماس ورودی تلفنی', icon: PhoneCall, color: '#16a34a' },
    { title: 'اینستاگرام و شبکه‌های اجتماعی', icon: Share2, color: '#db2777' },
    { title: 'معرفی مشتریان قبلی', icon: Users2, color: '#ca8a04' },
    { title: 'رویداد و همایش تخصصی', icon: Building2, color: '#9333ea' },
  ];

  const { sourceStats, totalRevenue, totalLeads, totalWon, bestSource } = useMemo(() => {
    const stats = sourceConfigs.map((cfg) => {
      const matching = deals.filter((d) => {
        if (d.leadSource) return d.leadSource === cfg.title || cfg.title.includes(d.leadSource);
        if (cfg.title.includes('پیامک') && d.pipelineId === 'pipeline-sms') return true;
        if (cfg.title.includes('سایت') && d.pipelineId === 'pipeline-site') return true;
        return false;
      });

      const total = matching.length;
      const wonDeals = matching.filter((d) => d.status === 'Won');
      const wonCount = wonDeals.length;
      const revenue = wonDeals.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
      const winRate = total > 0 ? Math.round((wonCount / total) * 100) : 0;

      return {
        ...cfg,
        total,
        wonCount,
        revenue,
        winRate,
        deals: matching,
      };
    });

    const sumRevenue = stats.reduce((sum, s) => sum + s.revenue, 0);
    const sumLeads = stats.reduce((sum, s) => sum + s.total, 0);
    const sumWon = stats.reduce((sum, s) => sum + s.wonCount, 0);

    const statsWithShare = stats.map((s) => ({
      ...s,
      revenueShare: sumRevenue > 0 ? Math.round((s.revenue / sumRevenue) * 100) : 0,
      leadShare: sumLeads > 0 ? Math.round((s.total / sumLeads) * 100) : 0,
    }));

    const sortedByRevenue = [...statsWithShare].sort((a, b) => b.revenue - a.revenue);

    return {
      sourceStats: statsWithShare,
      totalRevenue: sumRevenue,
      totalLeads: sumLeads,
      totalWon: sumWon,
      bestSource: sumRevenue > 0 ? sortedByRevenue[0]?.title : 'بدون داده ثبت‌شده',
    };
  }, [deals]);

  const maxVal = useMemo(() => {
    if (metricMode === 'amount') {
      return Math.max(...sourceStats.map((s) => s.revenue), 1);
    }
    return Math.max(...sourceStats.map((s) => s.total), 1);
  }, [sourceStats, metricMode]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 sm:p-6 space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-[#009688] flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                گزارش شیوه آشنایی و کانال‌های جذب ورودی (Lead Sources ROI)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                سنجش اثربخشی کانال‌های تبلیغاتی و محاسبه درآمد هر شیوه آشنایی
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
              درآمد (IRR)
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
              تعداد سرنخ
            </button>
          </div>

          {/* View Modes */}
          <div className="bg-slate-100 p-0.5 rounded-lg flex items-center text-xs text-slate-600">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'table' ? 'bg-white text-[#009688] shadow-2xs' : 'hover:text-slate-900'
              }`}
              title="جدول تحلیلی"
            >
              <TableIcon className="w-4 h-4" />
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
              onClick={() => setViewMode('donut')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'donut' ? 'bg-white text-[#009688] shadow-2xs' : 'hover:text-slate-900'
              }`}
              title="نمودار دونات"
            >
              <PieIcon className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-slate-500">کل سرنخ‌های ورودی</span>
          <div className="text-base font-black text-slate-900 font-mono">
            {toPersianDigits(totalLeads)} سرنخ
          </div>
        </div>
        <div className="bg-emerald-50/50 border border-emerald-200/70 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-slate-500">مجموع درآمد حاصله</span>
          <div className="text-base font-black text-emerald-700 font-mono">
            {toPersianDigits(formatIRR(totalRevenue))}
          </div>
        </div>
        <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-slate-500">معاملات موفق نهایی</span>
          <div className="text-base font-black text-slate-900 font-mono">
            {toPersianDigits(totalWon)} معامله
          </div>
        </div>
        <div className="bg-teal-50/50 border border-teal-200/70 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-slate-500">سودآورترین کانال ورودی</span>
          <div className="text-sm font-bold text-[#009688] truncate">
            {bestSource}
          </div>
        </div>
      </div>

      {/* 1. Table View */}
      {viewMode === 'table' && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-bold bg-slate-50/80">
                <th className="p-3">کانال ورودی (شیوه آشنایی)</th>
                <th className="p-3">تعداد سرنخ</th>
                <th className="p-3">معاملات موفق</th>
                <th className="p-3">نرخ تبدیل</th>
                <th className="p-3">مجموع درآمد (IRR)</th>
                <th className="p-3">سهم از درآمد کل</th>
                <th className="p-3">اقدام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sourceStats.map((src) => {
                const Icon = src.icon;
                return (
                  <tr key={src.title} className="hover:bg-slate-50 transition-colors">
                    <td className="p-3 font-bold text-slate-900 flex items-center gap-2.5">
                      <div
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-white"
                        style={{ backgroundColor: src.color }}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <span>{src.title}</span>
                    </td>
                    <td className="p-3 font-mono text-slate-800">{toPersianDigits(src.total)}</td>
                    <td className="p-3 font-mono font-bold text-emerald-700">
                      {toPersianDigits(src.wonCount)}
                    </td>
                    <td className="p-3 font-mono font-bold text-slate-800">
                      %{toPersianDigits(src.winRate)}
                    </td>
                    <td className="p-3 font-mono font-bold text-slate-900">
                      {toPersianDigits(formatIRR(src.revenue))}
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <div className="w-16 bg-slate-200 h-2 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(5, src.revenueShare)}%`,
                              backgroundColor: src.color,
                            }}
                          />
                        </div>
                        <span className="font-mono text-[11px] text-slate-600">
                          %{toPersianDigits(src.revenueShare)}
                        </span>
                      </div>
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() => onSelectSourceForDrillDown(src.title, src.deals)}
                        className="px-2.5 py-1 rounded bg-teal-50 hover:bg-[#009688] text-[#009688] hover:text-white border border-teal-200 text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        مشاهده سرنخ‌ها
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 2. Bar Chart View */}
      {viewMode === 'bar' && (
        <div className="space-y-4 py-2">
          {sourceStats.map((src) => {
            const Icon = src.icon;
            const currentVal = metricMode === 'amount' ? src.revenue : src.total;
            const barWidth = maxVal > 0 ? Math.max(6, Math.round((currentVal / maxVal) * 100)) : 10;

            return (
              <div
                key={src.title}
                onClick={() => onSelectSourceForDrillDown(src.title, src.deals)}
                className="space-y-1.5 p-2 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Icon className="w-3.5 h-3.5 text-slate-500" />
                    <span className="font-bold text-slate-800">{src.title}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono">
                    <span className="text-slate-500 text-[11px]">
                      {toPersianDigits(src.total)} سرنخ
                    </span>
                    <span className="font-bold text-slate-900">
                      {toPersianDigits(formatIRR(src.revenue))}
                    </span>
                    <span className="bg-teal-50 text-[#009688] font-bold px-1.5 py-0.5 rounded text-[10px]">
                      %{toPersianDigits(src.revenueShare)}
                    </span>
                  </div>
                </div>

                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden flex">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor: src.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3. Donut View */}
      {viewMode === 'donut' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center py-3">
          <div className="flex flex-col items-center justify-center p-4">
            <div className="relative w-48 h-48 rounded-full border-8 border-slate-100 flex items-center justify-center shadow-inner">
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  background: `conic-gradient(
                    ${sourceStats[0]?.color} 0% ${sourceStats[0]?.revenueShare}%,
                    ${sourceStats[1]?.color} ${sourceStats[0]?.revenueShare}% ${sourceStats[0]?.revenueShare + sourceStats[1]?.revenueShare}%,
                    ${sourceStats[2]?.color} ${sourceStats[0]?.revenueShare + sourceStats[1]?.revenueShare}% ${sourceStats[0]?.revenueShare + sourceStats[1]?.revenueShare + sourceStats[2]?.revenueShare}%,
                    ${sourceStats[3]?.color} ${sourceStats[0]?.revenueShare + sourceStats[1]?.revenueShare + sourceStats[2]?.revenueShare}% 100%
                  )`,
                  mask: 'radial-gradient(transparent 58%, black 60%)',
                  WebkitMask: 'radial-gradient(transparent 58%, black 60%)',
                }}
              />
              <div className="text-center z-10 space-y-0.5">
                <span className="text-[10px] text-slate-400 block">درآمد کل کانال‌ها</span>
                <span className="text-xs font-black text-slate-800 font-mono block">
                  {toPersianDigits(formatIRR(totalRevenue))}
                </span>
                <span className="text-[10px] text-slate-500 block">
                  {toPersianDigits(totalLeads)} سرنخ
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {sourceStats.map((item) => (
              <div
                key={item.title}
                onClick={() => onSelectSourceForDrillDown(item.title, item.deals)}
                className="p-3 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200/80 transition-all cursor-pointer flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-3.5 h-3.5 rounded-md shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <div>
                    <span className="font-bold text-slate-900 text-xs block">
                      {item.title}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {toPersianDigits(item.total)} سرنخ ({toPersianDigits(item.wonCount)} خرید)
                    </span>
                  </div>
                </div>

                <div className="text-left font-mono">
                  <span className="font-black text-slate-900 text-xs block">
                    {toPersianDigits(formatIRR(item.revenue))}
                  </span>
                  <span className="text-[10px] text-[#009688] font-bold">
                    %{toPersianDigits(metricMode === 'amount' ? item.revenueShare : item.leadShare)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
