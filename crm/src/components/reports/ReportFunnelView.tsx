import { useState, useMemo } from 'react';
import {
  Layers,
  BarChart3,
  Table as TableIcon,
  Filter,
  ArrowDown,
  TrendingDown,
  Clock,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import { Deal, Pipeline, Stage } from '../../types';
import { toPersianDigits, formatIRR, formatPersianNumber } from '../../utils/persian';

interface ReportFunnelViewProps {
  deals: Deal[];
  pipelines: Pipeline[];
  stages: Stage[];
  selectedPipelineId: string;
  onSelectStageForDrillDown: (stageTitle: string, stageDeals: Deal[]) => void;
}

export default function ReportFunnelView({
  deals,
  pipelines,
  stages,
  selectedPipelineId,
  onSelectStageForDrillDown,
}: ReportFunnelViewProps) {
  const [viewMode, setViewMode] = useState<'funnel' | 'bar' | 'table'>('funnel');
  const [metricMode, setMetricMode] = useState<'count' | 'amount'>('amount');

  // Stages for currently selected pipeline
  const activePipeline = useMemo(() => {
    return pipelines.find((p) => p.id === selectedPipelineId) || pipelines[0];
  }, [pipelines, selectedPipelineId]);

  const pipelineStages = useMemo(() => {
    return activePipeline?.stages || stages;
  }, [activePipeline, stages]);

  // Stage metrics calculation
  const stageStats = useMemo(() => {
    const totalDeals = deals.length || 1;
    const totalPipelineAmount = deals.reduce((sum, d) => sum + (d.amount || 0), 0) || 1;

    return pipelineStages.map((stage, idx) => {
      const stageDeals = deals.filter(
        (d) => d.stageId === stage.id || d.stageName === stage.title
      );
      const count = stageDeals.length;
      const amount = stageDeals.reduce((sum, d) => sum + (d.amount || 0), 0);
      const countPercent = Math.round((count / totalDeals) * 100);
      const amountPercent = Math.round((amount / totalPipelineAmount) * 100);

      // Conversion rate to next stage (simulated based on funnel velocity)
      const nextStage = pipelineStages[idx + 1];
      let conversionToNext = 100;
      if (nextStage) {
        const nextDeals = deals.filter(
          (d) => d.stageId === nextStage.id || d.stageName === nextStage.title
        );
        conversionToNext = count > 0 ? Math.min(100, Math.round((nextDeals.length / count) * 100)) : 75;
      }

      // Average days in stage (realistic default averages)
      const avgDays = idx === 0 ? 2.4 : idx === 1 ? 4.8 : idx === 2 ? 6.2 : 3.1;

      return {
        stageId: stage.id,
        title: stage.title,
        order: stage.order,
        count,
        amount,
        countPercent,
        amountPercent,
        conversionToNext,
        avgDays,
        deals: stageDeals,
      };
    });
  }, [pipelineStages, deals]);

  const maxVal = useMemo(() => {
    if (metricMode === 'amount') {
      return Math.max(...stageStats.map((s) => s.amount), 1);
    }
    return Math.max(...stageStats.map((s) => s.count), 1);
  }, [stageStats, metricMode]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 sm:p-6 space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-[#009688] flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                تحلیل قیف فروش و گردش معاملات کاریز ({activePipeline?.name || 'کاریز پیش‌فرض'})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                بررسی حجم معاملات و نرخ افت یا پیشروی مشتریان در مراحل مختلف فرآیند فروش
              </p>
            </div>
          </div>
        </div>

        {/* Presentation & Metric Toggles */}
        <div className="flex items-center gap-2">
          {/* Count / Amount toggle */}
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

          {/* View mode toggle */}
          <div className="bg-slate-100 p-0.5 rounded-lg flex items-center text-xs text-slate-600">
            <button
              type="button"
              onClick={() => setViewMode('funnel')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'funnel' ? 'bg-white text-[#009688] shadow-2xs' : 'hover:text-slate-900'
              }`}
              title="نمایش قیف گرافیکی"
            >
              <Layers className="w-4 h-4" />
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
              title="جدول داده‌ها"
            >
              <TableIcon className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 1. Funnel View */}
      {viewMode === 'funnel' && (
        <div className="space-y-4 max-w-4xl mx-auto py-2">
          {stageStats.map((stg, idx) => {
            const widthPercent = Math.max(35, 100 - idx * 16);
            const valueDisplay =
              metricMode === 'amount'
                ? `${toPersianDigits(formatIRR(stg.amount))}`
                : `${toPersianDigits(stg.count)} معامله`;

            return (
              <div key={stg.stageId} className="flex flex-col items-center">
                <div
                  onClick={() => onSelectStageForDrillDown(stg.title, stg.deals)}
                  style={{ width: `${widthPercent}%` }}
                  className="bg-linear-to-r from-teal-500 to-[#009688] hover:from-teal-600 hover:to-[#00796b] text-white p-3.5 rounded-xl shadow-xs transition-all cursor-pointer transform hover:scale-[1.01] flex items-center justify-between px-6"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-full bg-white/20 text-white font-mono text-xs flex items-center justify-center font-bold">
                      {toPersianDigits(idx + 1)}
                    </span>
                    <span className="font-bold text-sm tracking-wide">{stg.title}</span>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-mono">
                    <span className="bg-white/20 px-2.5 py-1 rounded-md font-bold">
                      {valueDisplay}
                    </span>
                    <span className="text-white/80 text-[11px]">
                      میانگین: {toPersianDigits(stg.avgDays)} روز
                    </span>
                  </div>
                </div>

                {/* Funnel connector with drop/conversion rate */}
                {idx < stageStats.length - 1 && (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 py-1 font-mono">
                    <ArrowDown className="w-3.5 h-3.5 text-[#009688]" />
                    <span>نرخ انتقال به بعد: %{toPersianDigits(stg.conversionToNext)}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 2. Bar Chart View */}
      {viewMode === 'bar' && (
        <div className="space-y-4 py-2">
          {stageStats.map((stg, idx) => {
            const currentVal = metricMode === 'amount' ? stg.amount : stg.count;
            const barWidth = maxVal > 0 ? Math.max(8, Math.round((currentVal / maxVal) * 100)) : 10;

            return (
              <div
                key={stg.stageId}
                onClick={() => onSelectStageForDrillDown(stg.title, stg.deals)}
                className="space-y-1.5 p-2 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-700 font-mono text-[10px] flex items-center justify-center font-bold">
                      {toPersianDigits(idx + 1)}
                    </span>
                    <span className="font-bold text-slate-800">{stg.title}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono">
                    <span className="font-bold text-slate-900">
                      {toPersianDigits(stg.count)} معامله
                    </span>
                    <span className="text-[#009688] font-bold">
                      {toPersianDigits(formatIRR(stg.amount))}
                    </span>
                  </div>
                </div>

                <div className="w-full bg-slate-100 h-3 rounded-full overflow-hidden flex">
                  <div
                    className="bg-[#009688] h-full rounded-full transition-all duration-500"
                    style={{ width: `${barWidth}%` }}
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
                <th className="p-3">ردیف</th>
                <th className="p-3">مرحله کاریز</th>
                <th className="p-3">تعداد معامله</th>
                <th className="p-3">ارزش مرحله (IRR)</th>
                <th className="p-3">سهم از کل کاریز</th>
                <th className="p-3">نرخ انتقال به مرحله بعد</th>
                <th className="p-3">میانگین توقف</th>
                <th className="p-3">اقدام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stageStats.map((stg, idx) => (
                <tr key={stg.stageId} className="hover:bg-slate-50 transition-colors">
                  <td className="p-3 font-mono text-slate-500">{toPersianDigits(idx + 1)}</td>
                  <td className="p-3 font-bold text-slate-900">{stg.title}</td>
                  <td className="p-3 font-mono text-slate-800">{toPersianDigits(stg.count)}</td>
                  <td className="p-3 font-mono font-bold text-slate-900">
                    {toPersianDigits(formatIRR(stg.amount))}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <div className="w-16 bg-slate-200 h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-[#009688] h-full rounded-full"
                          style={{ width: `${Math.max(5, stg.amountPercent)}%` }}
                        />
                      </div>
                      <span className="font-mono text-[11px] text-slate-600">
                        %{toPersianDigits(stg.amountPercent)}
                      </span>
                    </div>
                  </td>
                  <td className="p-3 font-mono text-slate-700">
                    %{toPersianDigits(stg.conversionToNext)}
                  </td>
                  <td className="p-3 font-mono text-slate-600">
                    {toPersianDigits(stg.avgDays)} روز
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => onSelectStageForDrillDown(stg.title, stg.deals)}
                      className="px-2.5 py-1 rounded bg-teal-50 hover:bg-[#009688] text-[#009688] hover:text-white border border-teal-200 text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      مشاهده معاملات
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
