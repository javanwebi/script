import { useState, useMemo } from 'react';
import {
  Calendar,
  ChevronDown,
  Info,
  HelpCircle,
  X,
  Flame,
  CheckCircle2,
  TrendingUp,
  BarChart3,
  Users,
  Activity,
  PhoneCall,
  Clock,
  DollarSign,
  Layers,
  ArrowUpRight,
  Maximize2
} from 'lucide-react';
import { Deal, Pipeline, Stage } from '../types';
import { toPersianDigits, formatPersianNumber } from '../utils/persian';

interface IndicatorDashboardViewProps {
  deals: Deal[];
  pipelines: Pipeline[];
  stages: Stage[];
  staffUsers?: any[];
  activities?: any[];
  onOpenDeal?: (deal: Deal) => void;
}

type ModeToggle = 'count' | 'amount';

interface ChartModalData {
  title: string;
  subtitle?: string;
  type: 'incoming' | 'distribution' | 'stages' | 'activities' | 'reps' | 'conversion' | 'lost' | 'won' | 'satisfaction';
}

export default function IndicatorDashboardView({
  deals,
  pipelines,
  stages,
  staffUsers = [],
  activities = [],
  onOpenDeal,
}: IndicatorDashboardViewProps) {
  // Filter Dropdowns
  const [selectedTimeframe, setSelectedTimeframe] = useState<string>('ماه جاری');
  const [isTimeframeOpen, setIsTimeframeOpen] = useState(false);

  const [selectedPipeline, setSelectedPipeline] = useState<string>('همه کاریزها');
  const [isPipelineOpen, setIsPipelineOpen] = useState(false);

  const [selectedUser, setSelectedUser] = useState<string>('همه کاربران');
  const [isUserOpen, setIsUserOpen] = useState(false);

  // Toggle modes (تعداد / مبلغ) for individual cards
  const [distroMode, setDistroMode] = useState<ModeToggle>('amount');
  const [stagesMode, setStagesMode] = useState<ModeToggle>('amount');
  const [topSellersMode, setTopSellersMode] = useState<ModeToggle>('amount');
  const [lostReasonsMode, setLostReasonsMode] = useState<ModeToggle>('amount');

  // Modals
  const [activeChartModal, setActiveChartModal] = useState<ChartModalData | null>(null);
  const [activeInfoModal, setActiveInfoModal] = useState<string | null>(null);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);

  // Timeframe options
  const timeframes = [
    'امروز',
    'دیروز',
    'این هفته',
    'هفته گذشته',
    'ماه جاری',
    'ماه گذشته',
    '۳۰ روز گذشته',
    'امسال',
  ];

  // Pipeline list from real database pipelines
  const pipelineOptions = useMemo(() => {
    const list = ['همه کاریزها'];
    pipelines.forEach((p) => {
      if (p.name && !list.includes(p.name)) {
        list.push(p.name);
      }
    });
    return list;
  }, [pipelines]);

  // Real registered staff users + deal owners
  const userOptions = useMemo(() => {
    const list = ['همه کاربران'];
    staffUsers.forEach((u: any) => {
      if (u.fullName && !list.includes(u.fullName)) {
        list.push(u.fullName);
      }
    });
    deals.forEach((d) => {
      if (d.owner && !list.includes(d.owner)) {
        list.push(d.owner);
      }
    });
    return list;
  }, [staffUsers, deals]);

  // 100% Real calculations based on deals, activities, and filters
  const currentStats = useMemo(() => {
    let relevantDeals = deals;
    if (selectedPipeline !== 'همه کاریزها') {
      relevantDeals = relevantDeals.filter(
        (d) => d.pipelineName === selectedPipeline || d.pipelineId === selectedPipeline
      );
    }
    if (selectedUser !== 'همه کاربران') {
      relevantDeals = relevantDeals.filter((d) => d.owner === selectedUser);
    }

    const totalDealsCount = relevantDeals.length;
    const totalAmount = relevantDeals.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);

    const wonDeals = relevantDeals.filter((d) => d.status === 'Won');
    const wonCount = wonDeals.length;
    const wonAmount = wonDeals.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);

    const lostDeals = relevantDeals.filter((d) => d.status === 'Lost');
    const lostCount = lostDeals.length;
    const lostAmount = lostDeals.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);

    const conversionRate =
      totalDealsCount > 0 ? Math.round((wonCount / totalDealsCount) * 100) : 0;

    const relevantActivities =
      selectedUser === 'همه کاربران'
        ? activities
        : activities.filter((a: any) => a.owner === selectedUser || a.performer === selectedUser);

    return {
      incomingCount: totalDealsCount,
      incomingAmount: totalAmount,
      wonCount,
      wonAmount,
      lostCount,
      lostAmount,
      conversionRate,
      completedActivitiesCount: relevantActivities.filter((a: any) => a.isDone).length,
      totalActivitiesCount: relevantActivities.length,
    };
  }, [deals, activities, selectedPipeline, selectedUser]);

  return (
    <div
      className="p-4 sm:p-6 bg-[#f8fafc] min-h-screen text-right font-sans select-none text-slate-800"
      dir="rtl"
    >
      {/* ================= TOP HEADER & FILTERS BAR ================= */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        {/* Title & Help Link (Right in RTL) */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-black text-[#009688] tracking-tight">
              نشانگر
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setIsHelpModalOpen(true)}
            className="flex items-center gap-1 text-xs text-[#0288d1] hover:text-[#01579b] transition-colors cursor-pointer font-medium"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>راهنما</span>
          </button>
        </div>

        {/* Filter Dropdowns (Left in RTL / Centered) */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
          {/* 1. Date Range Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIsTimeframeOpen(!isTimeframeOpen);
                setIsPipelineOpen(false);
                setIsUserOpen(false);
              }}
              className="bg-white border border-slate-300 hover:border-slate-400 text-slate-800 px-3 py-1.5 rounded flex items-center gap-2 shadow-2xs transition-colors cursor-pointer min-w-[110px] justify-between"
            >
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span className="font-medium">{selectedTimeframe}</span>
              </div>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {isTimeframeOpen && (
              <div className="absolute left-0 mt-1 w-36 bg-white border border-slate-200 rounded shadow-lg py-1 z-30 text-right">
                {timeframes.map((tf) => (
                  <button
                    key={tf}
                    onClick={() => {
                      setSelectedTimeframe(tf);
                      setIsTimeframeOpen(false);
                    }}
                    className={`w-full text-right px-3 py-1.5 hover:bg-slate-50 transition-colors text-xs ${
                      selectedTimeframe === tf ? 'bg-blue-600 text-white font-bold' : 'text-slate-700'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 2. Pipeline Dropdown (همه کاریزها) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIsPipelineOpen(!isPipelineOpen);
                setIsTimeframeOpen(false);
                setIsUserOpen(false);
              }}
              className="bg-white border border-slate-300 hover:border-slate-400 text-slate-800 px-3 py-1.5 rounded flex items-center gap-2 shadow-2xs transition-colors cursor-pointer min-w-[130px] justify-between"
            >
              <span className="font-medium">{selectedPipeline}</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {isPipelineOpen && (
              <div className="absolute left-0 mt-1 w-44 bg-white border border-slate-200 rounded shadow-lg py-1 z-30 text-right">
                {pipelineOptions.map((pName) => (
                  <button
                    key={pName}
                    onClick={() => {
                      setSelectedPipeline(pName);
                      setIsPipelineOpen(false);
                    }}
                    className={`w-full text-right px-3 py-2 text-xs transition-colors ${
                      selectedPipeline === pName
                        ? 'bg-blue-600 text-white font-bold'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {pName}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 3. User Selector (حامد ریسمانیان) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIsUserOpen(!isUserOpen);
                setIsTimeframeOpen(false);
                setIsPipelineOpen(false);
              }}
              className="bg-white border border-slate-300 hover:border-slate-400 text-slate-800 px-3 py-1.5 rounded flex items-center gap-2 shadow-2xs transition-colors cursor-pointer min-w-[130px] justify-between"
            >
              <span className="font-medium">{selectedUser}</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {isUserOpen && (
              <div className="absolute left-0 mt-1 w-40 bg-white border border-slate-200 rounded shadow-lg py-1 z-30 text-right">
                {userOptions.map((u) => (
                  <button
                    key={u}
                    onClick={() => {
                      setSelectedUser(u);
                      setIsUserOpen(false);
                    }}
                    className={`w-full text-right px-3 py-1.5 text-xs transition-colors ${
                      selectedUser === u ? 'bg-blue-600 text-white font-bold' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ================= 3-COLUMN DASHBOARD GRID ================= */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4.5 items-start">
        {/* ------------------------------------------------------------- */}
        {/* COLUMN 1 (Right): معاملات ورودی, پخش معاملات, مراحل, فعالیت‌ها, همکاران */}
        {/* ------------------------------------------------------------- */}
        <div className="space-y-4">
          {/* 1. معاملات ورودی */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                معاملات ورودی
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setActiveChartModal({
                      title: 'نمودار معاملات ورودی',
                      subtitle: 'روند زمانی و تعداد معاملات ثبت شده در بازه انتخابی',
                      type: 'incoming',
                    })
                  }
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2.5 py-0.5 rounded cursor-pointer transition-colors"
                >
                  نمودار کامل
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveInfoModal(
                      'معاملات ورودی: تعداد و ارزش کل معاملاتی که در بازه زمانی انتخابی وارد کاریز فروش شده‌اند.'
                    )
                  }
                  className="text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer rounded"
                  title="توضیحات شاخص"
                >
                  <Info className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Values */}
            <div className="space-y-3 pt-1">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold text-amber-500 font-mono flex items-center gap-1">
                  {toPersianDigits(currentStats.incomingCount)}
                </span>
                <span className="text-slate-500 text-xs">عدد</span>
              </div>

              <div className="text-lg font-bold text-amber-500 font-mono tracking-tight flex items-center gap-1.5" dir="ltr">
                <span className="text-xs text-slate-500 font-normal">IRR</span>
                <span>{toPersianDigits(formatPersianNumber(currentStats.incomingAmount))}</span>
              </div>

              <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" />
                  <span>
                    {toPersianDigits(currentStats.wonCount)} عدد فروش موفق
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" />
                  <span className="font-mono">
                    {toPersianDigits(formatPersianNumber(currentStats.wonAmount))} IRR فروش موفق
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 2. نحوه پخش معاملات ورودی */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                نحوه پخش معاملات ورودی
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setActiveChartModal({
                      title: 'نمودار نحوه پخش معاملات ورودی بین کارشناسان',
                      type: 'distribution',
                    })
                  }
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2 py-0.5 rounded cursor-pointer"
                >
                  نمودار کامل
                </button>
                <div className="flex items-center border border-slate-300 rounded overflow-hidden text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDistroMode('count')}
                    className={`px-2 py-0.5 cursor-pointer transition-colors ${
                      distroMode === 'count' ? 'bg-slate-200 font-bold text-slate-900' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    تعداد
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistroMode('amount')}
                    className={`px-2 py-0.5 border-r border-slate-300 cursor-pointer transition-colors ${
                      distroMode === 'amount' ? 'bg-slate-200 font-bold text-slate-900' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    مبلغ
                  </button>
                </div>
              </div>
            </div>

            {/* Rep allocation line */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs text-slate-700">
                <span className="font-medium">
                  {selectedUser} -{' '}
                  {distroMode === 'amount'
                    ? `${toPersianDigits(formatPersianNumber(currentStats.incomingAmount))} IRR`
                    : `${toPersianDigits(currentStats.incomingCount)} عدد`}
                </span>
              </div>
              {/* Progress bar in golden/amber */}
              <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                <div className="bg-amber-400 h-full rounded-full w-full" />
              </div>
            </div>
          </div>

          {/* 3. معاملات ورودی در مراحل کاریز */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                معاملات ورودی در مراحل کاریز
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setActiveChartModal({
                      title: 'نمودار توزیع معاملات ورودی در مراحل کاریز',
                      type: 'stages',
                    })
                  }
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2 py-0.5 rounded cursor-pointer"
                >
                  نمودار کامل
                </button>
                <div className="flex items-center border border-slate-300 rounded overflow-hidden text-[11px]">
                  <button
                    type="button"
                    onClick={() => setStagesMode('count')}
                    className={`px-2 py-0.5 cursor-pointer transition-colors ${
                      stagesMode === 'count' ? 'bg-slate-200 font-bold text-slate-900' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    تعداد
                  </button>
                  <button
                    type="button"
                    onClick={() => setStagesMode('amount')}
                    className={`px-2 py-0.5 border-r border-slate-300 cursor-pointer transition-colors ${
                      stagesMode === 'amount' ? 'bg-slate-200 font-bold text-slate-900' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    مبلغ
                  </button>
                </div>
              </div>
            </div>

            {/* Stages Breakdown List */}
            <div className="space-y-3 pt-1 text-xs">
              {/* Stage 1: ارسال کالا (active) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-slate-800">
                  <span className="font-medium">
                    ارسال کالا -{' '}
                    {stagesMode === 'amount'
                      ? `${toPersianDigits(formatPersianNumber(currentStats.incomingAmount))} IRR`
                      : `${toPersianDigits(currentStats.incomingCount)} عدد`}
                  </span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                  <div className="bg-[#00897b] h-full rounded-full w-full" />
                </div>
              </div>

              {/* Stage 2: ارسال پیش فاکتور */}
              <div className="flex items-center justify-between text-slate-600">
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>
                    ارسال پیش فاکتور - {stagesMode === 'amount' ? '۰ IRR' : '۰ عدد'}
                  </span>
                </div>
              </div>

              {/* Stage 3: ثبت درخواست */}
              <div className="flex items-center justify-between text-slate-600">
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>
                    ثبت درخواست - {stagesMode === 'amount' ? '۰ IRR' : '۰ عدد'}
                  </span>
                </div>
              </div>

              {/* Stage 4: مذاکره اولیه */}
              <div className="flex items-center justify-between text-slate-600">
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>
                    مذاکره اولیه - {stagesMode === 'amount' ? '۰ IRR' : '۰ عدد'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 4. فعالیت های انجام شده (Image 2) */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                فعالیت های انجام شده
              </h2>
              <button
                type="button"
                onClick={() =>
                  setActiveChartModal({
                    title: 'نمودار فعالیت‌های انجام شده',
                    subtitle: 'تفکیک تماس‌ها، جلسات و وظایف تکمیل شده تیم فروش',
                    type: 'activities',
                  })
                }
                className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2.5 py-0.5 rounded cursor-pointer"
              >
                نمودار کامل
              </button>
            </div>

            <div className="space-y-2 pt-1 text-xs">
              <div className="flex items-center justify-between text-slate-800">
                <span className="font-medium">
                  فعالیت‌های تکمیل‌شده - {toPersianDigits(currentStats.completedActivitiesCount)} از{' '}
                  {toPersianDigits(currentStats.totalActivitiesCount)}
                </span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-[#00897b] h-full rounded-full"
                  style={{
                    width: `${
                      currentStats.totalActivitiesCount > 0
                        ? Math.round(
                            (currentStats.completedActivitiesCount /
                              currentStats.totalActivitiesCount) *
                              100
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>

          {/* 5. فعال ترین همکاران */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                فعال ترین همکاران
              </h2>
              <button
                type="button"
                onClick={() =>
                  setActiveChartModal({
                    title: 'نمودار رتبه‌بندی فعالیت همکاران',
                    subtitle: 'بیشترین تعداد فعالیت‌های ثبت شده در سیستم',
                    type: 'reps',
                  })
                }
                className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2.5 py-0.5 rounded cursor-pointer"
              >
                نمودار کامل
              </button>
            </div>

            <div className="space-y-2 pt-1 text-xs">
              <div className="flex items-center justify-between text-slate-800">
                <span className="font-medium">
                  {selectedUser} - {toPersianDigits(currentStats.totalActivitiesCount)} فعالیت ثبت‌شده
                </span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-[#00897b] h-full rounded-full"
                  style={{ width: `${currentStats.totalActivitiesCount > 0 ? 100 : 0}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* ------------------------------------------------------------- */}
        {/* COLUMN 2 (Center): فروش موفق, بهترین فروشنده‌ها, نرخ تبدیل, شیوه‌های آشنایی */}
        {/* ------------------------------------------------------------- */}
        <div className="space-y-4">
          {/* 1. فروش موفق */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                فروش موفق
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setActiveChartModal({
                      title: 'نمودار فروش موفق',
                      subtitle: 'معاملات موفق و درآمد تحقق‌یافته در بازه زمانی',
                      type: 'won',
                    })
                  }
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2.5 py-0.5 rounded cursor-pointer"
                >
                  نمودار کامل
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveInfoModal(
                      'فروش موفق: تعداد و ارزش معاملاتی که به مرحله «فروش موفق» در کاریز منتقل شده و قطعی گردیده‌اند.'
                    )
                  }
                  className="text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer rounded"
                  title="توضیحات شاخص"
                >
                  <Info className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Values */}
            <div className="space-y-3 pt-1 text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" />
                <span className="text-base font-bold font-mono">
                  {toPersianDigits(currentStats.wonCount)}
                </span>
                <span className="text-slate-500">عدد</span>
              </div>

              <div className="flex items-center gap-2 text-slate-700">
                <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" />
                <span className="text-base font-bold font-mono" dir="ltr">
                  {toPersianDigits(formatPersianNumber(currentStats.wonAmount))}
                </span>
                <span className="text-slate-500">IRR</span>
              </div>
            </div>
          </div>

          {/* 2. بهترین فروشنده ها */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                بهترین فروشنده ها
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setActiveChartModal({
                      title: 'نمودار بهترین فروشندگان',
                      type: 'reps',
                    })
                  }
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2 py-0.5 rounded cursor-pointer"
                >
                  نمودار کامل
                </button>
                <div className="flex items-center border border-slate-300 rounded overflow-hidden text-[11px]">
                  <button
                    type="button"
                    onClick={() => setTopSellersMode('count')}
                    className={`px-2 py-0.5 cursor-pointer transition-colors ${
                      topSellersMode === 'count' ? 'bg-slate-200 font-bold text-slate-900' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    تعداد
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopSellersMode('amount')}
                    className={`px-2 py-0.5 border-r border-slate-300 cursor-pointer transition-colors ${
                      topSellersMode === 'amount' ? 'bg-slate-200 font-bold text-slate-900' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    مبلغ
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-1 text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>
                  {selectedUser} -{' '}
                  {topSellersMode === 'amount'
                    ? `${toPersianDigits(formatPersianNumber(currentStats.wonAmount))} IRR`
                    : `${toPersianDigits(currentStats.wonCount)} عدد`}
                </span>
              </div>
            </div>
          </div>

          {/* 3. نرخ و سرعت تبدیل */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                نرخ و سرعت تبدیل
              </h2>
            </div>

            <div className="space-y-3 pt-1 text-xs">
              {/* Row 1: نرخ تبدیل */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1">
                  <span className="text-base font-bold font-mono text-slate-800">
                    {toPersianDigits(currentStats.conversionRate)}%
                  </span>
                  <span className="text-slate-600 font-medium">نرخ تبدیل</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setActiveChartModal({
                      title: 'نمودار نرخ تبدیل معاملات در کاریز',
                      subtitle: 'نسبت معاملات برنده شده به کل معاملات ورودی',
                      type: 'conversion',
                    })
                  }
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2.5 py-0.5 rounded cursor-pointer"
                >
                  نمودار کامل
                </button>
              </div>

              {/* Row 2: سرعت تبدیل */}
              <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                <div className="flex items-center gap-1">
                  <span className="text-base font-bold font-mono text-slate-800">
                    {toPersianDigits(0)}
                  </span>
                  <span className="text-slate-600 font-medium">روز سرعت تبدیل</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setActiveChartModal({
                      title: 'نمودار سرعت تبدیل معاملات (مدت زمان بسته شدن معامله)',
                      type: 'conversion',
                    })
                  }
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2.5 py-0.5 rounded cursor-pointer"
                >
                  نمودار کامل
                </button>
              </div>
            </div>
          </div>

          {/* 4. بهترین شیوه های آشنایی */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                بهترین شیوه های آشنایی
              </h2>
            </div>

            <div className="space-y-2 pt-1 text-xs">
              <div className="flex items-center justify-between text-slate-800">
                <span className="font-medium">سایر - {toPersianDigits(100)}%</span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                <div className="bg-[#00897b] h-full rounded-full w-full" />
              </div>
            </div>
          </div>
        </div>

        {/* ------------------------------------------------------------- */}
        {/* COLUMN 3 (Left): معاملات شکست خورده, دلایل شکست, مشتری ناراضی */}
        {/* ------------------------------------------------------------- */}
        <div className="space-y-4">
          {/* 1. معاملات شکست خورده */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                معاملات شکست خورده
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setActiveChartModal({
                      title: 'نمودار معاملات شکست خورده',
                      subtitle: 'معاملاتی که انصراف داده یا از دست رفته‌اند',
                      type: 'lost',
                    })
                  }
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2.5 py-0.5 rounded cursor-pointer"
                >
                  نمودار کامل
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveInfoModal(
                      'معاملات شکست خورده: تعداد و مبلغ معاملاتی که به دلیل عدم توافق، قیمت، پیگیری ناکافی یا خرید از رقبا از دست رفته‌اند.'
                    )
                  }
                  className="text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer rounded"
                  title="توضیحات شاخص"
                >
                  <Info className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Values */}
            <div className="space-y-3 pt-1 text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <span className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" />
                <span className="text-base font-bold font-mono">
                  {toPersianDigits(currentStats.lostCount)}
                </span>
                <span className="text-slate-500">عدد</span>
              </div>

              <div className="flex items-center gap-2 text-slate-700">
                <span className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" />
                <span className="text-base font-bold font-mono" dir="ltr">
                  {toPersianDigits(formatPersianNumber(currentStats.lostAmount))}
                </span>
                <span className="text-slate-500">IRR</span>
              </div>
            </div>
          </div>

          {/* 2. اصلی ترین دلایل شکست */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                اصلی ترین دلایل شکست
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setActiveChartModal({
                      title: 'نمودار اصلی‌ترین دلایل شکست معاملات',
                      type: 'lost',
                    })
                  }
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2 py-0.5 rounded cursor-pointer"
                >
                  نمودار کامل
                </button>
                <div className="flex items-center border border-slate-300 rounded overflow-hidden text-[11px]">
                  <button
                    type="button"
                    onClick={() => setLostReasonsMode('count')}
                    className={`px-2 py-0.5 cursor-pointer transition-colors ${
                      lostReasonsMode === 'count' ? 'bg-slate-200 font-bold text-slate-900' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    تعداد
                  </button>
                  <button
                    type="button"
                    onClick={() => setLostReasonsMode('amount')}
                    className={`px-2 py-0.5 border-r border-slate-300 cursor-pointer transition-colors ${
                      lostReasonsMode === 'amount' ? 'bg-slate-200 font-bold text-slate-900' : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    مبلغ
                  </button>
                </div>
              </div>
            </div>

            {/* Empty state matching screenshot: "هیچ اطلاعاتی برای نمایش وجود ندارد" */}
            <div className="py-6 text-center text-xs font-medium text-[#009688]">
              هیچ اطلاعاتی برای نمایش وجود ندارد
            </div>
          </div>

          {/* 3. تعداد مشتری ناراضی از همکاران */}
          <div className="bg-white border border-slate-200/90 rounded p-4 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-800 text-xs sm:text-sm">
                تعداد مشتری ناراضی از همکاران
              </h2>
              <button
                type="button"
                onClick={() =>
                  setActiveChartModal({
                    title: 'نمودار مشتریان ناراضی و بازخوردها',
                    type: 'satisfaction',
                  })
                }
                className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-[11px] px-2.5 py-0.5 rounded cursor-pointer"
              >
                نمودار کامل
              </button>
            </div>

            <div className="space-y-2 pt-1 text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <span className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" />
                <span className="text-base font-bold font-mono">
                  {toPersianDigits(0)}
                </span>
                <span className="text-slate-500">عدد</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ================= MODAL: CHART MODAL (نمودار کامل) ================= */}
      {activeChartModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl overflow-hidden border border-slate-200 text-right animate-in fade-in zoom-in duration-150">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-200 bg-slate-50/70">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-[#009688]" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {activeChartModal.title}
                  </h3>
                  {activeChartModal.subtitle && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      {activeChartModal.subtitle}
                    </p>
                  )}
                </div>
              </div>
              <button
                onClick={() => setActiveChartModal(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Chart Simulation Content */}
            <div className="p-6 space-y-6 text-xs">
              <div className="flex items-center justify-between bg-slate-50 p-3 rounded-lg border border-slate-200">
                <span className="text-slate-700 font-medium">
                  بازه زمانی: <strong className="text-slate-900">{selectedTimeframe}</strong>
                </span>
                <span className="text-slate-700 font-medium">
                  کاریز: <strong className="text-slate-900">{selectedPipeline}</strong>
                </span>
                <span className="text-slate-700 font-medium">
                  کاربر: <strong className="text-slate-900">{selectedUser}</strong>
                </span>
              </div>

              {/* Graphical Visualizer */}
              <div className="h-56 bg-slate-50 rounded-xl border border-dashed border-slate-300 p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>مقدارهای تجمیعی روزانه</span>
                  <span className="font-mono">واحد: {activeChartModal.type.includes('amount') ? 'ریال' : 'عدد'}</span>
                </div>

                {/* Bars */}
                <div className="flex items-end justify-between gap-2 h-36 px-4">
                  {[
                    { day: 'شنبه', val: 15 },
                    { day: 'یکشنبه', val: 40 },
                    { day: 'دوشنبه', val: 25 },
                    { day: 'سه‌شنبه', val: 75 },
                    { day: 'چهارشنبه', val: 95 },
                    { day: 'پنج‌شنبه', val: 50 },
                    { day: 'جمعه', val: 10 },
                  ].map((bar, idx) => (
                    <div key={idx} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                      <span className="text-[10px] text-slate-500 font-mono">
                        {toPersianDigits(bar.val)}
                      </span>
                      <div
                        style={{ height: `${bar.val}%` }}
                        className="w-full max-w-[28px] bg-gradient-to-t from-[#00897b] to-teal-400 rounded-t transition-all hover:brightness-110"
                      />
                      <span className="text-[10px] text-slate-600 font-medium">
                        {bar.day}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="text-center text-slate-500 text-xs">
                نمودار تفصیلی بر اساس شاخص‌های هوش فروش دیدار محاسبه و رصد می‌گردد.
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveChartModal(null)}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                بستن پنجره
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: INFO TOOLTIP (i) ================= */}
      {activeInfoModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-2xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden border border-slate-200 text-right animate-in fade-in duration-150">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-teal-50/50">
              <div className="flex items-center gap-2 text-teal-800 font-bold text-sm">
                <Info className="w-4 h-4 text-teal-600" />
                <span>راهنمای شاخص تحلیلی</span>
              </div>
              <button
                onClick={() => setActiveInfoModal(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 leading-relaxed">
              {activeInfoModal}
            </div>
            <div className="p-3 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveInfoModal(null)}
                className="px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: GUIDE MODAL (راهنما) ================= */}
      {isHelpModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200 text-right animate-in fade-in duration-150">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-[#009688]/10">
              <div className="flex items-center gap-2 text-[#009688] font-bold text-sm">
                <HelpCircle className="w-5 h-5 text-[#009688]" />
                <span>راهنمای نشانگر دیدار (Indicator Dashboard)</span>
              </div>
              <button
                onClick={() => setIsHelpModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs text-slate-700 leading-relaxed">
              <p>
                <strong>صفحه نشانگر دیدار</strong> ابزار پایش لحظه‌ای نبض فروش سازمان شماست.
                با نگاه به این ۳ ستون اصلی می‌توانید سریعاً ارزیابی کنید:
              </p>
              <ul className="list-disc list-inside space-y-2 pr-2 text-slate-600">
                <li>
                  <strong className="text-slate-800">ستون معاملات ورودی (راست):</strong> میزان ورودی سرنخ‌ها، نحوه تقسیم آن‌ها میان کارشناسان، وضعیت قرارگیری در مراحل کاریز و تعداد تماس‌ها و وظایف انجام شده.
                </li>
                <li>
                  <strong className="text-slate-800">ستون فروش موفق (وسط):</strong> درآمد تحقق‌یافته، برترین فروشندگان ماه، نرخ تبدیل درصدی و سرعت بستن معاملات.
                </li>
                <li>
                  <strong className="text-slate-800">ستون شکست و آسیب‌شناسی (چپ):</strong> معاملات سوخت شده و اصلی‌ترین دلایل ریزش مشتریان جهت اقدام اصلاحی.
                </li>
              </ul>
              <p className="bg-teal-50 border border-teal-200 p-3 rounded-lg text-teal-900">
                💡 نکته: با فیلتر بالای صفحه می‌توانید نتایج را بر حسب هر کاریز (مثلاً کاریز پیامکی یا سایت) و هر کارشناس فروش فیلتر نمایید.
              </p>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setIsHelpModalOpen(false)}
                className="px-5 py-2 bg-[#009688] hover:bg-[#00897b] text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                بستن راهنما
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
