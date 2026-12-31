import React, { useState, useMemo } from 'react';
import {
  List,
  Calendar as CalendarIcon,
  Filter,
  Plus,
  RotateCw,
  MoreHorizontal,
  ChevronRight,
  ChevronLeft,
  Clock,
  PhoneIncoming,
  Phone,
  Coffee,
  MessageSquare,
  FileCheck,
  Truck,
  DollarSign,
  FileText,
  Check,
  User,
  ExternalLink,
  MessageCircle,
  ArrowUpDown,
  PhoneMissed,
} from 'lucide-react';
import { ActivityItem, ActivityType, Deal } from '../types';
import { toPersianDigits } from '../utils/persian';
import ActivityFilterPopover from './ActivityFilterPopover';
import AddActivityModal from './AddActivityModal';
import PersianDatePickerPopup from './PersianDatePickerPopup';

import { crmApi } from '../services/crmApi';

interface ActivitiesViewProps {
  deals: Deal[];
  initialActivities?: ActivityItem[];
  onRefreshBootstrap?: () => Promise<void>;
  onOpenDeal?: (deal: Deal) => void;
  onBackToDeals?: () => void;
}

const INITIAL_ACTIVITIES: ActivityItem[] = [];

// Activity type bar items (Image 1 & 2)
const TYPE_FILTERS: {
  key: ActivityType | 'all';
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
}[] = [
  { key: 'all', label: 'همه فعالیت‌ها' },
  { key: 'note', label: 'یادداشت ساده', icon: FileText },
  { key: 'incoming_call', label: 'تماس ورودی', icon: PhoneIncoming },
  { key: 'call', label: 'تماس', icon: Phone },
  { key: 'meeting', label: 'جلسه', icon: Coffee },
  { key: 'message', label: 'ارسال پیام', icon: MessageSquare },
  { key: 'invoice', label: 'ارسال پیش فاکتور', icon: FileCheck },
  { key: 'shipping', label: 'ارسال کالا', icon: Truck },
  { key: 'financial', label: 'پیگیری مالی', icon: DollarSign },
];

const PERSIAN_WEEKDAY_NAMES = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنج‌شنبه',
  'جمعه',
];

function formatJalaliParts(d: Date) {
  try {
    const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value || '۱۴۰۴';
    const m = parts.find((p) => p.type === 'month')?.value || '۰۱';
    const day = parts.find((p) => p.type === 'day')?.value || '۰۱';
    const monthLong = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      month: 'long',
    }).format(d);
    const dayInt = parseInt(
      day.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)),
      10
    ) || 1;
    const weekdayIdx = (d.getDay() + 1) % 7; // Saturday = 0 ... Friday = 6
    const weekdayName = PERSIAN_WEEKDAY_NAMES[weekdayIdx];
    return {
      year: y,
      month: m,
      day,
      dayInt,
      monthLong,
      weekdayName,
      slashFull: `${y}/${m}/${day}`,
      slashShort: `${m}/${day}`,
      fullTitle: `${weekdayName} ${day} ${monthLong} ${y}`,
      isoDate: d.toISOString().slice(0, 10),
    };
  } catch {
    return {
      year: '۱۴۰۴',
      month: '۰۱',
      day: '۰۱',
      dayInt: 1,
      monthLong: 'فروردین',
      weekdayName: 'شنبه',
      slashFull: '۱۴۰۴/۰۱/۰۱',
      slashShort: '۰۱/۰۱',
      fullTitle: 'شنبه ۰۱ فروردین ۱۴۰۴',
      isoDate: d.toISOString().slice(0, 10),
    };
  }
}

function buildJalaliWeekDays(weekOffset: number) {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  // Saturday of current week
  const offsetToSaturday = (now.getDay() + 1) % 7;
  const saturday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offsetToSaturday + weekOffset * 7);

  return Array.from({ length: 7 }, (_, idx) => {
    const dt = new Date(saturday.getFullYear(), saturday.getMonth(), saturday.getDate() + idx);
    const jp = formatJalaliParts(dt);
    return {
      name: jp.weekdayName,
      dateNum: jp.dayInt,
      dayStr: jp.day,
      slashFull: jp.slashFull,
      slashShort: jp.slashShort,
      fullDate: jp.fullTitle,
      isoDate: jp.isoDate,
      isToday: jp.isoDate === todayIso,
    };
  });
}

const CALENDAR_HOURS = [
  '۰۶:۰۰',
  '۰۷:۰۰',
  '۰۸:۰۰',
  '۰۹:۰۰',
  '۱۰:۰۰',
  '۱۱:۰۰',
  '۱۲:۰۰',
  '۱۳:۰۰',
  '۱۴:۰۰',
  '۱۵:۰۰',
  '۱۶:۰۰',
  '۱۷:۰۰',
  '۱۸:۰۰',
  '۱۹:۰۰',
  '۲۰:۰۰',
];

export default function ActivitiesView({
  deals,
  initialActivities = INITIAL_ACTIVITIES,
  onRefreshBootstrap,
  onOpenDeal,
}: ActivitiesViewProps) {
  const [activities, setActivities] = useState<ActivityItem[]>(initialActivities);
  React.useEffect(() => {
    setActivities(initialActivities);
  }, [initialActivities]);
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<ActivityType | 'all'>('all');
  const [datePresetFilter, setDatePresetFilter] = useState<string>('همه زمان‌ها');
  const [weekOffset, setWeekOffset] = useState<number>(0);

  const todayJalali = useMemo(() => formatJalaliParts(new Date()), []);
  const tomorrowJalali = useMemo(() => {
    const t = new Date();
    t.setDate(t.getDate() + 1);
    return formatJalaliParts(t);
  }, []);
  const weekDays = useMemo(() => buildJalaliWeekDays(weekOffset), [weekOffset]);

  // Filter Popover state
  const [isFilterPopoverOpen, setIsFilterPopoverOpen] = useState(false);
  const [filterOwner, setFilterOwner] = useState('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'done' | 'not_done'>('all');
  const [filterAssignment, setFilterAssignment] = useState<'all' | 'my' | 'my_to_others'>('all');

  // Date picker popup state
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [selectedCalendarDay, setSelectedCalendarDay] = useState(todayJalali.dayInt);

  // Add Activity Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [modalInitialDate, setModalInitialDate] = useState(todayJalali.slashFull);
  const [modalInitialTime, setModalInitialTime] = useState('ساعت مشخص نیست');

  // Refresh animation state
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefreshBootstrap?.();
    } finally {
      setTimeout(() => {
        setIsRefreshing(false);
      }, 300);
    }
  };

  const handleResetFilters = () => {
    setFilterOwner('all');
    setFilterStatus('all');
    setFilterAssignment('all');
    setSelectedTypeFilter('all');
    setDatePresetFilter('همه زمان‌ها');
  };

  const handleToggleDone = async (id: string) => {
    const target = activities.find((a) => a.id === id);
    if (!target) return;
    const nextDone = !target.isDone;
    setActivities((prev) =>
      prev.map((act) => (act.id === id ? { ...act, isDone: nextDone } : act))
    );
    try {
      await crmApi.updateActivity(id, { isDone: nextDone });
      await onRefreshBootstrap?.();
    } catch {
      await onRefreshBootstrap?.();
    }
  };

  const handleSaveActivity = async (newActivity: Omit<ActivityItem, 'id'>) => {
    try {
      const res = await crmApi.createActivity(newActivity as any);
      if (res.data) {
        setActivities((prev) => [res.data, ...prev]);
      }
      await onRefreshBootstrap?.();
    } catch {
      const item: ActivityItem = {
        ...newActivity,
        id: `act-${Date.now()}`,
      };
      setActivities((prev) => [item, ...prev]);
    }
  };

  const isActivityOnDay = (act: ActivityItem, dayInfo: { name: string; dayStr: string; slashFull: string; slashShort: string; fullDate: string; isoDate: string }) => {
    const d = String(act.date || '');
    const raw = String((act as any).rawDate || '');
    if (raw && raw === dayInfo.isoDate) return true;
    if (d.includes(dayInfo.slashFull) || d.includes(dayInfo.slashShort) || d === dayInfo.fullDate) return true;
    if (d.includes(dayInfo.name) && d.includes(dayInfo.dayStr)) return true;
    return false;
  };

  const isActivityToday = (act: ActivityItem) => {
    const d = String(act.date || '');
    const raw = String((act as any).rawDate || '');
    return (
      raw === todayJalali.isoDate ||
      d.includes(todayJalali.slashFull) ||
      d.includes(todayJalali.slashShort) ||
      d.includes('امروز')
    );
  };

  const isActivityOverdue = (act: ActivityItem) => {
    if (act.isDone) return false;
    const raw = String((act as any).rawDate || '');
    if (raw && raw < todayJalali.isoDate) return true;
    const d = String(act.date || '');
    if (!isActivityToday(act) && d && d < todayJalali.slashFull && /^[\d۰-۹]{4}\//.test(d)) {
      return true;
    }
    return false;
  };

  const todayCount = useMemo(
    () => activities.filter((a) => isActivityToday(a)).length,
    [activities, todayJalali]
  );

  const overdueCount = useMemo(
    () => activities.filter((a) => isActivityOverdue(a)).length,
    [activities, todayJalali]
  );

  // Filter activities
  const filteredActivities = useMemo(() => {
    return activities.filter((act) => {
      // Type filter
      if (selectedTypeFilter !== 'all' && act.type !== selectedTypeFilter) {
        return false;
      }

      // Owner filter
      if (filterOwner !== 'all' && act.owner !== filterOwner) {
        return false;
      }

      // Status filter
      if (filterStatus === 'done' && !act.isDone) return false;
      if (filterStatus === 'not_done' && act.isDone) return false;

      // Assignment filter
      if (filterAssignment === 'my' && !act.isOwnerMe) return false;
      if (filterAssignment === 'my_to_others' && !act.assignedToOthers) return false;

      // Date preset filter in list mode
      if (datePresetFilter === 'تاریخ گذشته') {
        if (!isActivityOverdue(act)) return false;
      } else if (datePresetFilter === 'امروز') {
        if (!isActivityToday(act)) return false;
      } else if (datePresetFilter === 'فردا') {
        const d = String(act.date || '');
        const raw = String((act as any).rawDate || '');
        if (
          raw !== tomorrowJalali.isoDate &&
          !d.includes(tomorrowJalali.slashFull) &&
          !d.includes(tomorrowJalali.slashShort)
        ) {
          return false;
        }
      } else if (datePresetFilter === 'گذشته تا امروز') {
        if (!isActivityOverdue(act) && !isActivityToday(act)) return false;
      }

      return true;
    });
  }, [activities, selectedTypeFilter, filterOwner, filterStatus, filterAssignment, datePresetFilter, todayJalali, tomorrowJalali]);

  return (
    <div className="flex-1 flex flex-col bg-[#F6F6F7] text-[#2E2F33] font-sans select-none" dir="rtl">
      {/* Subheader: Buttons & Controls (Images 1 & 2) */}
      <div className="bg-white border-b border-crm-g200 px-6 py-2.5 flex items-center justify-between gap-4 flex-wrap">
        {/* Right Section in RTL: View Mode Switcher + Date presets / range + Refresh button */}
        <div className="flex items-center gap-3 flex-wrap">
          {/* View Mode Switcher: [لیست] [تقویم] (Image 1 & 2) */}
          <div className="flex items-center bg-crm-g100 p-0.5 rounded-md border border-crm-g200 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white text-crm-g900 shadow-2xs font-bold'
                  : 'text-crm-g600 hover:text-crm-g900'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>لیست</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded transition-all cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-white text-crm-g900 shadow-2xs font-bold'
                  : 'text-crm-g600 hover:text-crm-g900'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              <span>تقویم</span>
            </button>
          </div>

          {/* If List Mode: Date presets */}
          {viewMode === 'list' ? (
            <div className="flex items-center gap-1 text-xs flex-wrap">
              <button
                type="button"
                onClick={() => setDatePresetFilter('همه زمان‌ها')}
                className={`px-2.5 py-1.5 rounded transition-colors cursor-pointer ${
                  datePresetFilter === 'همه زمان‌ها'
                    ? 'bg-crm-g200 text-crm-g900 font-bold'
                    : 'text-crm-g600 hover:bg-crm-g100'
                }`}
              >
                همه زمان‌ها
              </button>

              <button
                type="button"
                onClick={() => setDatePresetFilter('گذشته تا امروز')}
                className={`px-2.5 py-1.5 rounded transition-colors cursor-pointer ${
                  datePresetFilter === 'گذشته تا امروز'
                    ? 'bg-crm-g200 text-crm-g900 font-bold'
                    : 'text-crm-g600 hover:bg-crm-g100'
                }`}
              >
                گذشته تا امروز
              </button>

              <button
                type="button"
                onClick={() => setDatePresetFilter('تاریخ گذشته')}
                className={`px-2.5 py-1.5 rounded transition-colors cursor-pointer ${
                  datePresetFilter === 'تاریخ گذشته'
                    ? 'bg-crm-g200 text-crm-g900 font-bold'
                    : 'text-crm-g600 hover:bg-crm-g100'
                }`}
              >
                تاریخ گذشته ({toPersianDigits(overdueCount)})
              </button>

              <button
                type="button"
                onClick={() => setDatePresetFilter('امروز')}
                className={`px-2.5 py-1.5 rounded transition-colors cursor-pointer ${
                  datePresetFilter === 'امروز'
                    ? 'bg-crm-g200 text-crm-g900 font-bold'
                    : 'text-crm-g600 hover:bg-crm-g100'
                }`}
              >
                امروز ({toPersianDigits(todayCount)})
              </button>

              <button
                type="button"
                onClick={() => setDatePresetFilter('فردا')}
                className={`px-2.5 py-1.5 rounded transition-colors cursor-pointer ${
                  datePresetFilter === 'فردا'
                    ? 'bg-crm-g200 text-crm-g900 font-bold'
                    : 'text-crm-g600 hover:bg-crm-g100'
                }`}
              >
                فردا
              </button>

              <button
                type="button"
                onClick={() => setDatePresetFilter('تا آخر هفته')}
                className={`px-2.5 py-1.5 rounded transition-colors cursor-pointer ${
                  datePresetFilter === 'تا آخر هفته'
                    ? 'bg-crm-g200 text-crm-g900 font-bold'
                    : 'text-crm-g600 hover:bg-crm-g100'
                }`}
              >
                تا آخر هفته
              </button>
            </div>
          ) : (
            /* If Calendar Mode: Live Jalali Week Navigation & Persian Date Range */
            <div className="flex items-center gap-1.5 text-xs relative">
              <button
                type="button"
                onClick={() => {
                  setWeekOffset(0);
                  setSelectedCalendarDay(todayJalali.dayInt);
                }}
                className={`border rounded px-3 py-1 text-xs font-medium cursor-pointer ${
                  weekOffset === 0
                    ? 'border-crm-brand-hover bg-crm-brand-soft text-crm-brand-hover font-bold'
                    : 'border-crm-g300 text-crm-g700 hover:bg-crm-g50'
                }`}
              >
                امروز ({todayJalali.slashFull})
              </button>

              <button
                type="button"
                onClick={() => setWeekOffset((w) => w + 1)}
                className="p-1 text-crm-g600 hover:text-crm-g900 border border-crm-g200 rounded hover:bg-crm-g50 cursor-pointer"
                title="هفته بعد"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              {/* Date Range Button that triggers Persian Date Picker Popup */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsDatePickerOpen(!isDatePickerOpen)}
                  className="flex items-center gap-1.5 border border-crm-g300 rounded px-2.5 py-1 text-xs text-crm-g700 hover:bg-crm-g50 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5 text-crm-g400" />
                  <span>
                    از {weekDays[0]?.fullDate}، ساعت ۰۰:۰۰ تا {weekDays[6]?.fullDate}، ساعت ۲۳:۵۹
                  </span>
                </button>

                <PersianDatePickerPopup
                  isOpen={isDatePickerOpen}
                  onClose={() => setIsDatePickerOpen(false)}
                  selectedDay={selectedCalendarDay}
                  onSelectDay={(d) => setSelectedCalendarDay(d)}
                  onGoToToday={() => {
                    setWeekOffset(0);
                    setSelectedCalendarDay(todayJalali.dayInt);
                  }}
                />
              </div>

              <button
                type="button"
                onClick={() => setWeekOffset((w) => w - 1)}
                className="p-1 text-crm-g600 hover:text-crm-g900 border border-crm-g200 rounded hover:bg-crm-g50 cursor-pointer"
                title="هفته قبل"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Quick Refresh Page Button */}
          <button
            type="button"
            onClick={handleRefresh}
            className="flex items-center gap-1.5 bg-white border border-[#2F7D57]/70 hover:border-[#2F7D57] text-[#2F7D57] px-3 py-1.5 rounded text-xs font-bold transition-all hover:bg-crm-success-soft/50 cursor-pointer shadow-2xs"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#2F7D57]' : ''}`} />
            <span>بروزرسانی سریع صفحه</span>
          </button>
        </div>

        {/* Left Section in RTL: افزودن فعالیت & فیلتر فعالیت */}
        <div className="flex items-center gap-2 relative">
          <button
            type="button"
            onClick={() => {
              setModalInitialDate(todayJalali.slashFull);
              setModalInitialTime('ساعت مشخص نیست');
              setIsAddModalOpen(true);
            }}
            className="flex items-center gap-1.5 bg-[#2F7D57] hover:bg-[#00965e] text-white px-4 py-1.5 rounded-md text-xs font-bold transition-all shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>افزودن فعالیت</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFilterPopoverOpen(!isFilterPopoverOpen)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all border cursor-pointer ${
              isFilterPopoverOpen || filterOwner !== 'all' || filterStatus !== 'all' || filterAssignment !== 'all'
                ? 'bg-crm-brand-soft border-crm-brand-hover text-crm-brand-hover'
                : 'bg-white border-crm-g300 hover:border-crm-g400 text-crm-g700'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>فیلتر فعالیت</span>
          </button>

          {/* Activity Filter Popover (Image 6) */}
          <ActivityFilterPopover
            isOpen={isFilterPopoverOpen}
            onClose={() => setIsFilterPopoverOpen(false)}
            selectedOwner={filterOwner}
            onChangeOwner={setFilterOwner}
            statusFilter={filterStatus}
            onChangeStatusFilter={setFilterStatus}
            assignmentFilter={filterAssignment}
            onChangeAssignmentFilter={setFilterAssignment}
            onResetFilters={handleResetFilters}
          />
        </div>
      </div>

      {/* Activity Types Filter Bar (Image 1 & 2) */}
      <div className="bg-white border-b border-crm-g200 px-6 py-2 flex items-center gap-5 overflow-x-auto text-xs text-crm-g600">
        {TYPE_FILTERS.map((item) => {
          const Icon = item.icon;
          const isSelected = selectedTypeFilter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setSelectedTypeFilter(item.key)}
              className={`flex items-center gap-1.5 pb-1 border-b-2 transition-all cursor-pointer whitespace-nowrap ${
                isSelected
                  ? 'border-crm-g800 text-crm-g900 font-bold'
                  : 'border-transparent hover:text-crm-g900'
              }`}
            >
              {Icon && <Icon className="w-3.5 h-3.5" />}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main View Area */}
      <div className="flex-1 overflow-auto">
        {/* ================= LIST VIEW (Image 1) ================= */}
        {viewMode === 'list' && (
          <div className="p-6">
            {/* Pagination & Count row (Image 1: < ۱ از ۱ > تعداد کل: ۱) */}
            <div className="flex items-center justify-between text-xs text-crm-g500 mb-2">
              <div className="flex items-center gap-2">
                <span>
                  تعداد کل:{' '}
                  <strong className="text-crm-g700">
                    {toPersianDigits(filteredActivities.length)}
                  </strong>
                </span>
                <div className="flex items-center gap-1 border border-crm-g200 rounded px-1.5 py-0.5 bg-white">
                  <button type="button" className="text-crm-g400 hover:text-crm-g600">
                    <ChevronRight className="w-3 h-3" />
                  </button>
                  <span className="text-[11px] font-mono">۱ از ۱</span>
                  <button type="button" className="text-crm-g400 hover:text-crm-g600">
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            {/* Activities Table (Image 1) */}
            <div className="bg-white rounded-lg border border-crm-g200 shadow-2xs overflow-hidden">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-crm-g50 text-crm-g600 border-b border-crm-g200 font-bold select-none">
                    <th className="py-2.5 px-4">
                      <div className="flex items-center justify-between">
                        <span>عنوان</span>
                        <MoreHorizontal className="w-3.5 h-3.5 text-crm-g400 cursor-pointer" />
                      </div>
                    </th>
                    <th className="py-2.5 px-3 text-center w-16">اطلاعات</th>
                    <th className="py-2.5 px-4 w-36 bg-crm-g100/70">
                      <div className="flex items-center gap-1">
                        <span>زمان</span>
                        <ArrowUpDown className="w-3 h-3 text-crm-g500" />
                      </div>
                    </th>
                    <th className="py-2.5 px-4">شخص</th>
                    <th className="py-2.5 px-4">موبایل شخص</th>
                    <th className="py-2.5 px-4">شرکت</th>
                    <th className="py-2.5 px-4">معامله</th>
                    <th className="py-2.5 px-4">کارت</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-crm-g100">
                  {filteredActivities.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-crm-g400 text-xs">
                        فعالیتی با این فیلترها یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    filteredActivities.map((act) => {
                      return (
                        <tr
                          key={act.id}
                          className="hover:bg-crm-g50 transition-colors group cursor-default"
                        >
                          {/* عنوان با آیکون دایره‌ای (Image 1) */}
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              {/* Circular Icon (Orange/Coral for call, Green for incoming, Blue for meeting, etc.) */}
                              <div
                                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border ${
                                  act.type === 'call'
                                    ? 'bg-crm-danger-soft border-crm-danger-soft text-crm-danger'
                                    : act.type === 'incoming_call'
                                    ? 'bg-crm-success-soft border-crm-success-soft text-crm-success'
                                    : act.type === 'invoice'
                                    ? 'bg-crm-warning-soft border-crm-warning-soft text-crm-warning'
                                    : 'bg-crm-info-soft border-crm-info-soft text-crm-info'
                                }`}
                              >
                                {act.type === 'call' ? (
                                  <Phone className="w-3.5 h-3.5" />
                                ) : act.type === 'incoming_call' ? (
                                  <PhoneIncoming className="w-3.5 h-3.5" />
                                ) : act.type === 'invoice' ? (
                                  <FileCheck className="w-3.5 h-3.5" />
                                ) : (
                                  <Coffee className="w-3.5 h-3.5" />
                                )}
                              </div>

                              <span className="font-bold text-crm-g900">{act.title}</span>

                              {act.isDone && (
                                <span className="bg-crm-success-soft text-crm-success text-[10px] font-bold px-1.5 py-0.5 rounded border border-crm-success-soft">
                                  انجام شده
                                </span>
                              )}
                            </div>
                          </td>

                          {/* اطلاعات (آیکون پیام حبابی - Image 1) */}
                          <td className="py-3 px-3 text-center">
                            {act.needsDescription || act.description ? (
                              <span
                                title={act.description || 'دارای توضیحات'}
                                className="inline-flex p-1 rounded hover:bg-crm-g100 text-crm-g500 cursor-pointer"
                              >
                                <MessageCircle className="w-4 h-4" />
                              </span>
                            ) : null}
                          </td>

                          {/* زمان (Image 1: پنج‌شنبه ۰۶/۱۲، ۰۹:۳۳) */}
                          <td className="py-3 px-4 font-mono text-crm-g700">
                            <span>{act.date}</span>
                            {act.time && (
                              <span className="mr-1 text-crm-g500">، {act.time}</span>
                            )}
                          </td>

                          {/* شخص (Image 1: ریسمانیان [حذف شده]) */}
                          <td className="py-3 px-4 text-crm-g800 font-medium">
                            {act.personName || '—'}
                          </td>

                          {/* موبایل شخص (Image 1: ۰۹۱۲۲۰۹۹۹۷) */}
                          <td className="py-3 px-4 font-mono text-crm-g600">
                            {act.personMobile || '—'}
                          </td>

                          {/* شرکت */}
                          <td className="py-3 px-4 text-crm-g600">{act.companyName || '—'}</td>

                          {/* معامله */}
                          <td className="py-3 px-4 text-crm-g600">
                            {act.dealTitle ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const d = deals.find((x) => x.title === act.dealTitle);
                                  if (d && onOpenDeal) onOpenDeal(d);
                                }}
                                className="text-crm-brand-hover hover:underline font-medium cursor-pointer"
                              >
                                {act.dealTitle}
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>

                          {/* کارت */}
                          <td className="py-3 px-4 text-crm-g600">{act.cardTitle || '—'}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ================= CALENDAR VIEW ================= */}
        {viewMode === 'calendar' && (
          <div className="p-4 overflow-x-auto min-w-[960px]">
            <div className="bg-white rounded-lg border border-crm-g200 shadow-2xs overflow-hidden">
              {/* 7-column header: شنبه تا جمعه */}
              <div className="grid grid-cols-[80px_repeat(7,1fr)] border-b border-crm-g200 text-center text-xs font-semibold bg-white select-none">
                {/* Time header */}
                <div className="py-2 border-l border-crm-g200 text-crm-g500">ساعت</div>

                {/* Weekday columns (Right to Left: شنبه تا جمعه) */}
                {weekDays.map((day) => {
                  return (
                    <div
                      key={day.isoDate}
                      className={`py-2 px-1 border-l border-crm-g200 transition-colors ${
                        day.isToday ? 'bg-crm-info-soft/70 text-crm-info font-bold' : 'text-crm-g700'
                      }`}
                    >
                      <div className="text-[11px] text-crm-g500">{day.name}</div>
                      <div
                        className={`text-sm mt-0.5 ${
                          day.isToday
                            ? 'text-crm-info font-bold'
                            : 'text-crm-g800'
                        }`}
                      >
                        {toPersianDigits(day.dateNum)}
                      </div>
                      <div className="text-[10px] font-mono text-crm-g400">{day.slashShort}</div>
                    </div>
                  );
                })}
              </div>

              {/* Grid Body: Hours rows and day columns */}
              <div className="relative divide-y divide-crm-g100">
                {CALENDAR_HOURS.map((hour) => {
                  return (
                    <div
                      key={hour}
                      className="grid grid-cols-[80px_repeat(7,1fr)] min-h-[48px] text-xs"
                    >
                      {/* Hour label */}
                      <div className="p-2 border-l border-crm-g200 bg-crm-g50 text-crm-g400 font-mono text-[11px] flex items-center justify-center select-none">
                        {hour}
                      </div>

                      {/* 7 Day Slots */}
                      {weekDays.map((day) => {
                        const slotActs = filteredActivities.filter((act) => {
                          const matchesDate = isActivityOnDay(act, day);
                          const matchesTime =
                            act.time === hour ||
                            (hour === '۰۸:۰۰' && (!act.time || act.time === 'ساعت مشخص نیست'));
                          return matchesDate && matchesTime;
                        });

                        return (
                          <div
                            key={day.isoDate}
                            onClick={() => {
                              setModalInitialDate(day.slashFull);
                              setModalInitialTime(hour);
                              setIsAddModalOpen(true);
                            }}
                            className={`p-1 border-l border-crm-g100 hover:bg-crm-g50/80 transition-colors cursor-pointer relative group ${
                              day.isToday ? 'bg-crm-info-soft/20' : ''
                            }`}
                          >
                            {/* Render activities in this cell */}
                            {slotActs.map((act) => (
                              <div
                                key={act.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleDone(act.id);
                                }}
                                className={`p-1.5 rounded text-[11px] font-bold shadow-2xs flex items-center gap-1.5 transition-transform hover:scale-[1.02] cursor-pointer mb-0.5 ${
                                  act.isDone
                                    ? 'bg-crm-g400 text-white line-through'
                                    : act.type === 'incoming_call'
                                    ? 'bg-[#00875a] text-white'
                                    : act.type === 'call'
                                    ? 'bg-crm-danger text-white'
                                    : act.type === 'invoice'
                                    ? 'bg-crm-warning text-white'
                                    : 'bg-crm-info text-white'
                                }`}
                              >
                                {act.type === 'incoming_call' ? (
                                  <PhoneIncoming className="w-3 h-3 shrink-0" />
                                ) : (
                                  <Phone className="w-3 h-3 shrink-0" />
                                )}
                                <span className="truncate">{act.title}</span>
                              </div>
                            ))}

                            {/* Current Time Indicator on Today */}
                            {day.isToday && hour === '۱۰:۰۰' && (
                              <div
                                className="absolute left-0 right-0 border-t-2 border-crm-danger z-10 pointer-events-none"
                                style={{ top: '70%' }}
                              >
                                <span className="absolute -left-1 -top-1.5 w-2.5 h-2.5 bg-crm-danger rounded-full" />
                              </div>
                            )}

                            {/* Quick Add Hint on Hover */}
                            <span className="opacity-0 group-hover:opacity-100 text-[10px] text-crm-g400 absolute bottom-1 left-1 pointer-events-none">
                              +
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add Activity Modal (Images 4 & 5) */}
      <AddActivityModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSave={handleSaveActivity}
        initialDate={modalInitialDate}
        initialTime={modalInitialTime}
        deals={deals}
        existingActivities={activities}
      />
    </div>
  );
}
