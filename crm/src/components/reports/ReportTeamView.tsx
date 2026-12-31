import { useState, useMemo } from 'react';
import {
  Users,
  Award,
  BarChart3,
  Table as TableIcon,
  PhoneCall,
  Calendar,
  DollarSign,
  TrendingUp,
  CheckCircle2,
  Medal,
  ArrowUpDown
} from 'lucide-react';
import { Deal } from '../../types';
import { toPersianDigits, formatIRR } from '../../utils/persian';

interface ReportTeamViewProps {
  deals: Deal[];
  staffUsers?: any[];
  activities?: any[];
  onSelectRepForDrillDown: (repName: string, repDeals: Deal[]) => void;
}

const AVATAR_COLORS = ['#E56B1E', '#0284c7', '#9333ea', '#ca8a04', '#e11d48', '#2F7D57'];

export default function ReportTeamView({
  deals,
  staffUsers = [],
  activities = [],
  onSelectRepForDrillDown,
}: ReportTeamViewProps) {
  const [viewMode, setViewMode] = useState<'cards' | 'table' | 'bar'>('cards');
  const [sortBy, setSortBy] = useState<'revenue' | 'winRate' | 'deals' | 'activities'>('revenue');

  // Dynamic team members from registered staffUsers + any deal owners in database
  const teamMembers = useMemo(() => {
    const map = new Map<string, { name: string; role: string; avatar: string; color: string }>();
    staffUsers.forEach((u: any, idx: number) => {
      if (u.fullName) {
        map.set(u.fullName, {
          name: u.fullName,
          role: u.jobTitle || (u.isPrimaryAdmin ? 'مدیر اصلی سیستم' : 'کارشناس سازمان'),
          avatar: u.fullName.trim().charAt(0) || 'ک',
          color: AVATAR_COLORS[idx % AVATAR_COLORS.length],
        });
      }
    });
    deals.forEach((d) => {
      if (d.owner && !map.has(d.owner)) {
        const idx = map.size;
        map.set(d.owner, {
          name: d.owner,
          role: 'کارشناس فروش',
          avatar: d.owner.trim().charAt(0) || 'ک',
          color: AVATAR_COLORS[idx % AVATAR_COLORS.length],
        });
      }
    });
    return Array.from(map.values());
  }, [staffUsers, deals]);

  const repStats = useMemo(() => {
    return teamMembers.map((member) => {
      const repDeals = deals.filter((d) => d.owner === member.name);
      const totalDeals = repDeals.length;
      const wonDeals = repDeals.filter((d) => d.status === 'Won');
      const wonCount = wonDeals.length;
      const revenue = wonDeals.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
      const winRate = totalDeals > 0 ? Math.round((wonCount / totalDeals) * 100) : 0;
      const activitiesCount = activities.filter(
        (a: any) => a.owner === member.name || a.performer === member.name
      ).length;
      const avgDeal = wonCount > 0 ? Math.round(revenue / wonCount) : 0;

      return {
        ...member,
        totalDeals,
        wonCount,
        revenue,
        winRate,
        activitiesCount,
        avgDeal,
        deals: repDeals,
      };
    });
  }, [teamMembers, deals, activities]);

  const sortedReps = useMemo(() => {
    return [...repStats].sort((a, b) => {
      if (sortBy === 'revenue') return b.revenue - a.revenue;
      if (sortBy === 'winRate') return b.winRate - a.winRate;
      if (sortBy === 'deals') return b.totalDeals - a.totalDeals;
      return b.activitiesCount - a.activitiesCount;
    });
  }, [repStats, sortBy]);

  const maxRevenue = useMemo(() => {
    return Math.max(...repStats.map((r) => r.revenue), 1);
  }, [repStats]);

  return (
    <div className="bg-white rounded-2xl border border-crm-g200 shadow-2xs p-5 sm:p-6 space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-crm-g100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-crm-brand-soft text-[#E56B1E] flex items-center justify-center">
              <Award className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-crm-g900 text-sm">
                گزارش عملکرد و رتبه‌بندی کارشناسان فروش (Sales Reps Performance)
              </h3>
              <p className="text-xs text-crm-g500 mt-0.5">
                مقایسه میزان پیگیری، نرخ تبدیل و تحقق اهداف درآمدی اعضای تیم
              </p>
            </div>
          </div>
        </div>

        {/* View Mode & Sort */}
        <div className="flex items-center gap-2">
          {/* Sort Selector */}
          <div className="flex items-center gap-1.5 text-xs text-crm-g500 bg-crm-g50 px-2 py-1 rounded-lg border border-crm-g200">
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>مرتب‌سازی:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="bg-transparent font-bold text-crm-g800 focus:outline-none cursor-pointer"
            >
              <option value="revenue">بیشترین فروش</option>
              <option value="winRate">بالاترین نرخ برد</option>
              <option value="deals">بیشترین معامله</option>
              <option value="activities">بیشترین فعالیت</option>
            </select>
          </div>

          {/* View Mode Toggles */}
          <div className="bg-crm-g100 p-0.5 rounded-lg flex items-center text-xs text-crm-g600">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'cards' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
              }`}
              title="نمایش کارت‌های پرسنلی"
            >
              <Users className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('bar')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'bar' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
              }`}
              title="نمودار ستونی مقایسه‌ای"
            >
              <BarChart3 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-md transition-all cursor-pointer ${
                viewMode === 'table' ? 'bg-white text-[#E56B1E] shadow-2xs' : 'hover:text-crm-g900'
              }`}
              title="جدول تفصیلی"
            >
              <TableIcon className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 1. Cards View */}
      {viewMode === 'cards' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sortedReps.map((rep, idx) => (
            <div
              key={rep.name}
              className="bg-white border border-crm-g200 hover:border-[#E56B1E] rounded-2xl p-5 shadow-2xs transition-all space-y-4 relative overflow-hidden group"
            >
              {/* Ranking medal for top performer */}
              {idx === 0 && (
                <div className="absolute top-0 left-0 bg-linear-to-r from-crm-warning to-crm-warning text-white text-[10px] font-bold px-3 py-1 rounded-br-xl shadow-xs flex items-center gap-1">
                  <Medal className="w-3 h-3" />
                  <span>برترین فروشنده دوره</span>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-3">
                  <div
                    className="w-11 h-11 rounded-xl flex items-center justify-center text-white font-bold text-base shadow-xs"
                    style={{ backgroundColor: rep.color }}
                  >
                    {rep.avatar}
                  </div>
                  <div>
                    <h4 className="font-bold text-crm-g900 text-sm">{rep.name}</h4>
                    <span className="text-[11px] text-crm-g500">{rep.role}</span>
                  </div>
                </div>

                <div className="text-left font-mono">
                  <span className="text-[11px] text-crm-g400 block">نرخ موفقیت</span>
                  <span className="bg-crm-success-soft text-crm-success border border-crm-success-soft px-2.5 py-0.5 rounded-full text-xs font-bold inline-block">
                    %{toPersianDigits(rep.winRate)}
                  </span>
                </div>
              </div>

              {/* Rep KPIs */}
              <div className="grid grid-cols-3 gap-2 text-center text-xs pt-1 border-t border-crm-g100">
                <div className="bg-crm-g50 p-2.5 rounded-xl">
                  <span className="text-[10px] text-crm-g400 block">کل معاملات</span>
                  <span className="font-black font-mono text-crm-g800 text-sm">
                    {toPersianDigits(rep.totalDeals)}
                  </span>
                </div>
                <div className="bg-crm-g50 p-2.5 rounded-xl">
                  <span className="text-[10px] text-crm-g400 block">معاملات موفق</span>
                  <span className="font-black font-mono text-crm-success text-sm">
                    {toPersianDigits(rep.wonCount)}
                  </span>
                </div>
                <div className="bg-crm-g50 p-2.5 rounded-xl">
                  <span className="text-[10px] text-crm-g400 block">فعالیت‌های ثبت‌شده</span>
                  <span className="font-black font-mono text-crm-info text-sm">
                    {toPersianDigits(rep.activitiesCount)}
                  </span>
                </div>
              </div>

              {/* Bottom sales total and action */}
              <div className="flex items-center justify-between pt-1 border-t border-crm-g100">
                <div>
                  <span className="text-[11px] text-crm-g400 block">مجموع ارزش محقق شده</span>
                  <span className="font-mono font-black text-[#E56B1E] text-sm">
                    {toPersianDigits(formatIRR(rep.revenue))}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectRepForDrillDown(rep.name, rep.deals)}
                  className="px-3 py-1.5 rounded-lg bg-crm-brand-soft hover:bg-[#E56B1E] text-[#E56B1E] hover:text-white border border-crm-brand-line text-xs font-bold transition-colors cursor-pointer"
                >
                  مشاهده پرونده‌ها
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 2. Bar Chart View */}
      {viewMode === 'bar' && (
        <div className="space-y-4 py-2">
          {sortedReps.map((rep) => {
            const barWidth = maxRevenue > 0 ? Math.max(8, Math.round((rep.revenue / maxRevenue) * 100)) : 10;

            return (
              <div
                key={rep.name}
                onClick={() => onSelectRepForDrillDown(rep.name, rep.deals)}
                className="space-y-1.5 p-2.5 rounded-xl hover:bg-crm-g50 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: rep.color }}
                    />
                    <span className="font-bold text-crm-g900">{rep.name}</span>
                    <span className="text-[11px] text-crm-g400">({rep.role})</span>
                  </div>
                  <div className="flex items-center gap-4 font-mono">
                    <span className="text-crm-g500 text-[11px]">
                      {toPersianDigits(rep.totalDeals)} معامله ({toPersianDigits(rep.wonCount)} برنده)
                    </span>
                    <span className="font-bold text-crm-g900">
                      {toPersianDigits(formatIRR(rep.revenue))}
                    </span>
                  </div>
                </div>

                <div className="w-full bg-crm-g100 h-3 rounded-full overflow-hidden flex">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${barWidth}%`,
                      backgroundColor: rep.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3. Table View */}
      {viewMode === 'table' && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead>
              <tr className="border-b border-crm-g200 text-crm-g500 font-bold bg-crm-g50/80">
                <th className="p-3">کارشناس فروش</th>
                <th className="p-3">نقش سازمانی</th>
                <th className="p-3">کل سرنخ‌ها</th>
                <th className="p-3">معاملات موفق</th>
                <th className="p-3">نرخ تبدیل</th>
                <th className="p-3">کل فروش محقق شده (IRR)</th>
                <th className="p-3">فعالیت‌های ثبت‌شده</th>
                <th className="p-3">اقدام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-crm-g100">
              {sortedReps.map((rep) => (
                <tr key={rep.name} className="hover:bg-crm-g50 transition-colors">
                  <td className="p-3 font-bold text-crm-g900 flex items-center gap-2">
                    <div
                      className="w-6 h-6 rounded-full flex items-center justify-center text-white text-[11px] font-bold"
                      style={{ backgroundColor: rep.color }}
                    >
                      {rep.avatar}
                    </div>
                    <span>{rep.name}</span>
                  </td>
                  <td className="p-3 text-crm-g500">{rep.role}</td>
                  <td className="p-3 font-mono text-crm-g800">{toPersianDigits(rep.totalDeals)}</td>
                  <td className="p-3 font-mono font-bold text-crm-success">{toPersianDigits(rep.wonCount)}</td>
                  <td className="p-3 font-mono font-bold text-crm-g800">%{toPersianDigits(rep.winRate)}</td>
                  <td className="p-3 font-mono font-bold text-crm-g900">
                    {toPersianDigits(formatIRR(rep.revenue))}
                  </td>
                  <td className="p-3 font-mono text-crm-info font-bold">
                    {toPersianDigits(rep.activitiesCount)}
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => onSelectRepForDrillDown(rep.name, rep.deals)}
                      className="px-2.5 py-1 rounded bg-crm-brand-soft hover:bg-[#E56B1E] text-[#E56B1E] hover:text-white border border-crm-brand-line text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      پرونده‌ها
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
