import { useState, useMemo } from 'react';
import {
  PhoneCall,
  Calendar,
  FileText,
  MessageSquare,
  CheckSquare,
  Mail,
  BarChart3,
  PieChart as PieIcon,
  Table as TableIcon,
  Activity,
  CheckCircle2,
  Clock,
  AlertTriangle
} from 'lucide-react';
import { Deal } from '../../types';
import { toPersianDigits, formatPersianNumber } from '../../utils/persian';

interface ReportActivitiesViewProps {
  deals: Deal[];
  activities?: any[];
  onSelectActivityGroup?: (title: string) => void;
}

export default function ReportActivitiesView({
  deals,
  activities = [],
  onSelectActivityGroup,
}: ReportActivitiesViewProps) {
  const [viewMode, setViewMode] = useState<'bar' | 'table' | 'donut'>('bar');

  // Compute real activity counts by category from database records
  const activityCategories = useMemo(() => {
    const buildCat = (title: string, icon: any, color: string, matcher: (a: any) => boolean) => {
      const matched = activities.filter(matcher);
      const count = matched.length;
      const completed = matched.filter((a) => a.isDone).length;
      const overdue = matched.filter((a) => !a.isDone && a.isOverdue).length;
      const planned = Math.max(0, count - completed - overdue);
      return { title, icon, color, count, completed, overdue, planned };
    };

    return [
      buildCat('تماس تلفنی ورودی و خروجی', PhoneCall, '#E56B1E', (a) =>
        String(a.type || a.title || '').includes('تماس')
      ),
      buildCat('پیامک هوشمند و سیستمی', MessageSquare, '#0284c7', (a) =>
        String(a.type || a.title || '').includes('پیامک')
      ),
      buildCat('یادداشت و مذاکرات ثبت‌شده', FileText, '#8b5cf6', (a) =>
        String(a.type || a.title || '').includes('یادداشت')
      ),
      buildCat('جلسات کاری حضوری و آنلاین', Calendar, '#f59e0b', (a) =>
        String(a.type || a.title || '').includes('جلسه')
      ),
      buildCat('وظایف، پیگیری و تسک‌ها', CheckSquare, '#2F7D57', (a) => {
        const t = String(a.type || a.title || '');
        return (
          !t.includes('تماس') &&
          !t.includes('پیامک') &&
          !t.includes('یادداشت') &&
          !t.includes('جلسه') &&
          !t.includes('ایمیل')
        );
      }),
      buildCat('ایمیل‌های سازمانی ارسالی', Mail, '#ec4899', (a) =>
        String(a.type || a.title || '').includes('ایمیل')
      ),
    ];
  }, [activities]);

  const { totalActivities, totalCompleted, totalOverdue, totalPlanned } = useMemo(() => {
    const total = activityCategories.reduce((sum, a) => sum + a.count, 0);
    const comp = activityCategories.reduce((sum, a) => sum + a.completed, 0);
    const over = activityCategories.reduce((sum, a) => sum + a.overdue, 0);
    const plan = activityCategories.reduce((sum, a) => sum + a.planned, 0);

    return {
      totalActivities: total,
      totalCompleted: comp,
      totalOverdue: over,
      totalPlanned: plan,
    };
  }, [activityCategories]);

  const maxCount = Math.max(...activityCategories.map((a) => a.count), 1);

  return (
    <div className="bg-white rounded-2xl border border-crm-g200 shadow-2xs p-5 sm:p-6 space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-crm-g100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-crm-brand-soft text-[#E56B1E] flex items-center justify-center">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-crm-g900 text-sm">
                گزارش فعالیت‌ها و تعاملات فروش (Activities & Engagements)
              </h3>
              <p className="text-xs text-crm-g500 mt-0.5">
                بررسی حجم تماس‌ها، پیامک‌ها، جلسات و نرخ انجام وظایف تیم پیگیری دیدار
              </p>
            </div>
          </div>
        </div>

        {/* View Mode Toggles */}
        <div className="bg-crm-g100 p-0.5 rounded-lg flex items-center text-xs text-crm-g600">
          <button
            type="button"
            onClick={() => setViewMode('bar')}
            className={`p-1.5 rounded-md transition-all cursor-pointer ${
              viewMode === 'bar' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
            }`}
            title="نمودار ستونی"
          >
            <BarChart3 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('donut')}
            className={`p-1.5 rounded-md transition-all cursor-pointer ${
              viewMode === 'donut' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
            }`}
            title="نمودار سهمی"
          >
            <PieIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`p-1.5 rounded-md transition-all cursor-pointer ${
              viewMode === 'table' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
            }`}
            title="جدول داده‌ها"
          >
            <TableIcon className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="bg-crm-g50 border border-crm-g200 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-crm-g500">کل فعالیت‌های ثبت‌شده</span>
          <div className="text-base font-black text-crm-g900 font-mono">
            {toPersianDigits(formatPersianNumber(totalActivities))}
          </div>
        </div>
        <div className="bg-crm-success-soft/50 border border-crm-success-soft/70 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-crm-g500">انجام شده موفق</span>
          <div className="text-base font-black text-crm-success font-mono">
            {toPersianDigits(formatPersianNumber(totalCompleted))}
          </div>
        </div>
        <div className="bg-crm-danger-soft/50 border border-crm-danger-soft/70 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-crm-g500">معوقه و به تعویق افتاده</span>
          <div className="text-base font-black text-crm-danger font-mono">
            {toPersianDigits(formatPersianNumber(totalOverdue))}
          </div>
        </div>
        <div className="bg-crm-info-soft/50 border border-crm-info-soft/70 p-3.5 rounded-xl space-y-1">
          <span className="text-[11px] text-crm-g500">برنامه‌ریزی شده آینده</span>
          <div className="text-base font-black text-crm-info font-mono">
            {toPersianDigits(formatPersianNumber(totalPlanned))}
          </div>
        </div>
      </div>

      {/* 1. Bar Chart View */}
      {viewMode === 'bar' && (
        <div className="space-y-4 py-2">
          {activityCategories.map((act) => {
            const Icon = act.icon;
            const barWidth = maxCount > 0 ? Math.max(8, Math.round((act.count / maxCount) * 100)) : 10;
            const completionRate = Math.round((act.completed / act.count) * 100);

            return (
              <div key={act.title} className="space-y-1.5 p-2 rounded-xl hover:bg-crm-g50 transition-colors">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Icon className="w-3.5 h-3.5 text-crm-g500" />
                    <span className="font-bold text-crm-g800">{act.title}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono">
                    <span className="font-bold text-crm-g900">
                      {toPersianDigits(act.count)} عدد
                    </span>
                    <span className="bg-crm-brand-soft text-[#E56B1E] font-bold px-2 py-0.5 rounded text-[10px]">
                      %{toPersianDigits(completionRate)} تحقق
                    </span>
                  </div>
                </div>

                <div className="w-full bg-crm-g100 h-3 rounded-full overflow-hidden flex">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor: act.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 2. Donut View */}
      {viewMode === 'donut' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center py-3">
          <div className="flex flex-col items-center justify-center p-4">
            <div className="relative w-48 h-48 rounded-full border-8 border-crm-g100 flex items-center justify-center shadow-inner">
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  background: `conic-gradient(
                    ${activityCategories[0]?.color} 0% 36%,
                    ${activityCategories[1]?.color} 36% 75%,
                    ${activityCategories[2]?.color} 75% 85%,
                    ${activityCategories[3]?.color} 85% 91%,
                    ${activityCategories[4]?.color} 91% 100%
                  )`,
                  mask: 'radial-gradient(transparent 58%, black 60%)',
                  WebkitMask: 'radial-gradient(transparent 58%, black 60%)',
                }}
              />
              <div className="text-center z-10 space-y-0.5">
                <span className="text-[10px] text-crm-g400 block">کل تعاملات</span>
                <span className="text-sm font-black text-crm-g800 font-mono block">
                  {toPersianDigits(totalActivities)}
                </span>
                <span className="text-[10px] text-crm-success font-bold block">
                  %{toPersianDigits(Math.round((totalCompleted / totalActivities) * 100))} انجام شده
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {activityCategories.map((item) => (
              <div
                key={item.title}
                className="p-3 bg-crm-g50 hover:bg-crm-g100 rounded-xl border border-crm-g200/80 transition-all flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-3.5 h-3.5 rounded-md shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <div>
                    <span className="font-bold text-crm-g900 text-xs block">
                      {item.title}
                    </span>
                    <span className="text-[10px] text-crm-g400 font-mono">
                      {toPersianDigits(item.completed)} انجام شده / {toPersianDigits(item.overdue)} معوقه
                    </span>
                  </div>
                </div>

                <div className="text-left font-mono">
                  <span className="font-black text-crm-g900 text-xs block">
                    {toPersianDigits(item.count)}
                  </span>
                  <span className="text-[10px] text-crm-g500 font-bold">
                    %{toPersianDigits(Math.round((item.count / totalActivities) * 100))}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Table View */}
      {viewMode === 'table' && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-crm-g200 text-crm-g500 font-bold bg-crm-g50/80">
                <th className="p-3">نوع فعالیت</th>
                <th className="p-3">کل ثبت شده</th>
                <th className="p-3">انجام شده</th>
                <th className="p-3">معوقه (عقب افتاده)</th>
                <th className="p-3">برنامه‌ریزی شده</th>
                <th className="p-3">نرخ موفقیت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-crm-g100">
              {activityCategories.map((act) => {
                const completionRate = Math.round((act.completed / act.count) * 100);
                const Icon = act.icon;

                return (
                  <tr key={act.title} className="hover:bg-crm-g50 transition-colors">
                    <td className="p-3 font-bold text-crm-g900 flex items-center gap-2">
                      <Icon className="w-4 h-4 text-crm-g500" />
                      <span>{act.title}</span>
                    </td>
                    <td className="p-3 font-mono text-crm-g800">{toPersianDigits(act.count)}</td>
                    <td className="p-3 font-mono font-bold text-crm-success">{toPersianDigits(act.completed)}</td>
                    <td className="p-3 font-mono font-bold text-crm-danger">{toPersianDigits(act.overdue)}</td>
                    <td className="p-3 font-mono text-crm-info">{toPersianDigits(act.planned)}</td>
                    <td className="p-3">
                      <span className="bg-crm-brand-soft text-[#E56B1E] font-bold px-2.5 py-1 rounded text-xs font-mono">
                        %{toPersianDigits(completionRate)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
