import { useState, useMemo } from 'react';
import {
  Layers,
  BarChart3,
  PieChart as PieIcon,
  TrendingUp,
  Table as TableIcon,
  Calendar,
  User,
  Sparkles,
  Trash2
} from 'lucide-react';
import { CustomReportConfig } from './ReportCustomBuilderModal';
import { Deal } from '../../types';
import { toPersianDigits, formatIRR } from '../../utils/persian';

interface ReportCustomViewProps {
  config: CustomReportConfig;
  deals: Deal[];
  onDeleteReport: (id: string) => void;
  onSelectSegmentForDrillDown: (segmentTitle: string, segmentDeals: Deal[]) => void;
}

export default function ReportCustomView({
  config,
  deals,
  onDeleteReport,
  onSelectSegmentForDrillDown,
}: ReportCustomViewProps) {
  const [chartType, setChartType] = useState(config.chartType);

  // Group deals dynamically according to config.groupBy
  const groupedData = useMemo(() => {
    const groups: Record<string, Deal[]> = {};

    deals.forEach((d) => {
      let key = 'نامشخص';
      if (config.groupBy === 'stage') key = d.stageName || 'مرحله جاری';
      else if (config.groupBy === 'owner') key = d.owner || 'مدیر سیستم';
      else if (config.groupBy === 'source') key = d.leadSource || (d.pipelineId === 'pipeline-sms' ? 'پیامک هوشمند' : 'وب‌سایت دیدار');
      else if (config.groupBy === 'lostReason') key = d.lostReason || 'قیمت بالا / عدم توافق مالی';
      else if (config.groupBy === 'month') key = d.createdAt ? d.createdAt.slice(0, 7) : 'شهریور ۱۴۰۵';

      if (!groups[key]) groups[key] = [];
      groups[key].push(d);
    });

    const entries = Object.entries(groups).map(([name, groupDeals], index) => {
      const count = groupDeals.length;
      const sumAmount = groupDeals.reduce((sum, d) => sum + (d.amount || 0), 0);
      const avgAmount = count > 0 ? Math.round(sumAmount / count) : 0;

      const colors = ['#E56B1E', '#0284c7', '#8b5cf6', '#f59e0b', '#ec4899', '#2F7D57'];
      const color = colors[index % colors.length];

      return {
        name,
        count,
        sumAmount,
        avgAmount,
        color,
        deals: groupDeals,
      };
    });

    const totalVal = entries.reduce(
      (sum, e) =>
        sum +
        (config.metric === 'amount'
          ? e.sumAmount
          : config.metric === 'count'
          ? e.count
          : e.avgAmount),
      0
    ) || 1;

    return entries.map((e) => {
      const val =
        config.metric === 'amount'
          ? e.sumAmount
          : config.metric === 'count'
          ? e.count
          : e.avgAmount;
      return {
        ...e,
        val,
        percent: Math.round((val / totalVal) * 100),
      };
    });
  }, [deals, config]);

  const maxVal = Math.max(...groupedData.map((g) => g.val), 1);

  return (
    <div className="bg-white rounded-2xl border border-crm-g200 shadow-2xs p-5 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-crm-g100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-crm-brand-soft text-[#E56B1E] flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-crm-g900 text-sm">{config.title}</h3>
                <span className="bg-crm-brand-soft text-[#E56B1E] text-[10px] font-bold px-2 py-0.5 rounded-full">
                  گزارش سفارشی
                </span>
              </div>
              <p className="text-xs text-crm-g500 mt-0.5">
                ایجاد شده در تاریخ {toPersianDigits(config.createdAt)}
              </p>
            </div>
          </div>
        </div>

        {/* Toggles & Delete */}
        <div className="flex items-center gap-2">
          <div className="bg-crm-g100 p-0.5 rounded-lg flex items-center text-xs text-crm-g600">
            <button
              type="button"
              onClick={() => setChartType('bar')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                chartType === 'bar' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setChartType('donut')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                chartType === 'donut' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
              }`}
            >
              <PieIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setChartType('table')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                chartType === 'table' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
              }`}
            >
              <TableIcon className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onDeleteReport(config.id)}
            className="p-1.5 rounded-lg text-crm-g400 hover:text-crm-danger hover:bg-crm-danger-soft transition-colors cursor-pointer"
            title="حذف این گزارش سفارشی"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bar Chart */}
      {chartType === 'bar' && (
        <div className="space-y-4 py-2">
          {groupedData.map((item) => {
            const barWidth = Math.max(8, Math.round((item.val / maxVal) * 100));

            return (
              <div
                key={item.name}
                onClick={() => onSelectSegmentForDrillDown(item.name, item.deals)}
                className="space-y-1.5 p-2 rounded-xl hover:bg-crm-g50 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-xs"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="font-bold text-crm-g800">{item.name}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono">
                    <span className="text-crm-g500 text-[11px]">
                      {toPersianDigits(item.count)} مورد
                    </span>
                    <span className="font-bold text-crm-g900">
                      {config.metric === 'amount'
                        ? toPersianDigits(formatIRR(item.sumAmount))
                        : config.metric === 'avg'
                        ? toPersianDigits(formatIRR(item.avgAmount))
                        : `${toPersianDigits(item.count)} عدد`}
                    </span>
                    <span className="bg-crm-brand-soft text-[#E56B1E] font-bold px-1.5 py-0.5 rounded text-[10px]">
                      %{toPersianDigits(item.percent)}
                    </span>
                  </div>
                </div>

                <div className="w-full bg-crm-g100 h-2.5 rounded-full overflow-hidden flex">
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

      {/* Donut Chart */}
      {chartType === 'donut' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center py-3">
          <div className="flex flex-col items-center justify-center p-4">
            <div className="relative w-44 h-44 rounded-full border-8 border-crm-g100 flex items-center justify-center shadow-inner">
              <div className="text-center z-10 space-y-0.5">
                <span className="text-[10px] text-crm-g400 block">تعداد دسته‌ها</span>
                <span className="text-sm font-black text-crm-g800 font-mono block">
                  {toPersianDigits(groupedData.length)} دسته
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            {groupedData.map((item) => (
              <div
                key={item.name}
                onClick={() => onSelectSegmentForDrillDown(item.name, item.deals)}
                className="p-2.5 bg-crm-g50 hover:bg-crm-g100 rounded-xl border border-crm-g200/80 transition-all cursor-pointer flex items-center justify-between"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-xs"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="font-bold text-crm-g800 text-xs">{item.name}</span>
                </div>
                <div className="text-left font-mono">
                  <span className="font-bold text-crm-g900 text-xs block">
                    {config.metric === 'count'
                      ? `${toPersianDigits(item.count)} عدد`
                      : toPersianDigits(formatIRR(item.sumAmount))}
                  </span>
                  <span className="text-[10px] text-crm-g500 font-bold">
                    %{toPersianDigits(item.percent)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Table View */}
      {chartType === 'table' && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-crm-g200 text-crm-g500 font-bold bg-crm-g50/80">
                <th className="p-3">دسته</th>
                <th className="p-3">تعداد موارد</th>
                <th className="p-3">مجموع ارزش (IRR)</th>
                <th className="p-3">میانگین ارزش</th>
                <th className="p-3">سهم درصدی</th>
                <th className="p-3">اقدام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-crm-g100">
              {groupedData.map((item) => (
                <tr key={item.name} className="hover:bg-crm-g50 transition-colors">
                  <td className="p-3 font-bold text-crm-g900 flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span>{item.name}</span>
                  </td>
                  <td className="p-3 font-mono text-crm-g800">{toPersianDigits(item.count)}</td>
                  <td className="p-3 font-mono font-bold text-crm-g900">{toPersianDigits(formatIRR(item.sumAmount))}</td>
                  <td className="p-3 font-mono text-crm-g700">{toPersianDigits(formatIRR(item.avgAmount))}</td>
                  <td className="p-3 font-mono font-bold text-[#E56B1E]">%{toPersianDigits(item.percent)}</td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => onSelectSegmentForDrillDown(item.name, item.deals)}
                      className="px-2 py-1 rounded bg-crm-brand-soft hover:bg-[#E56B1E] text-[#E56B1E] hover:text-white border border-crm-brand-line text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      مشاهده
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
