import React, { useState, useEffect } from 'react';
import {
  X,
  PhoneIncoming,
  Phone,
  Coffee,
  MessageSquare,
  FileCheck,
  Truck,
  DollarSign,
  Calendar as CalendarIcon,
  User,
  Search,
  Link,
  Building,
  Hash,
  Bell,
  Repeat,
  ChevronRight,
  ChevronLeft,
  Clock,
} from 'lucide-react';
import { ActivityItem, ActivityType, Deal } from '../types';
import { toPersianDigits } from '../utils/persian';

interface AddActivityModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (activity: Omit<ActivityItem, 'id'>, createAnother?: boolean) => void;
  initialDate?: string;
  initialTime?: string;
  deals?: Deal[];
  contacts?: { name: string; mobile?: string; company?: string }[];
  existingActivities?: ActivityItem[];
  salesReps?: string[];
}

const ACTIVITY_TYPES: {
  type: ActivityType;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { type: 'incoming_call', title: 'تماس ورودی', icon: PhoneIncoming },
  { type: 'call', title: 'تماس', icon: Phone },
  { type: 'meeting', title: 'جلسه', icon: Coffee },
  { type: 'message', title: 'ارسال پیام', icon: MessageSquare },
  { type: 'invoice', title: 'ارسال پیش فاکتور', icon: FileCheck },
  { type: 'shipping', title: 'ارسال کالا', icon: Truck },
  { type: 'financial', title: 'پیگیری مالی', icon: DollarSign },
];

const SCHEDULE_HOURS = [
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
];

export default function AddActivityModal({
  isOpen,
  onClose,
  onSave,
  initialDate = '۱۴۰۵/۰۶/۲۳',
  initialTime = 'ساعت مشخص نیست',
  deals = [],
  contacts = [],
  existingActivities = [],
  salesReps = [],
}: AddActivityModalProps) {
  const defaultOwner = salesReps[0] || 'مدیر سیستم';
  const [selectedType, setSelectedType] = useState<ActivityType>('incoming_call');
  const [title, setTitle] = useState('تماس ورودی');
  const [isDone, setIsDone] = useState(false);
  const [needsDescription, setNeedsDescription] = useState(false);
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [durationMinutes, setDurationMinutes] = useState(5);
  const [owner, setOwner] = useState(defaultOwner);
  const [personName, setPersonName] = useState('');
  const [personMobile, setPersonMobile] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [selectedDealTitle, setSelectedDealTitle] = useState('');
  const [selectedCardTitle, setSelectedCardTitle] = useState('');
  const [isRecurring, setIsRecurring] = useState(false);
  const [hasReminder, setHasReminder] = useState(false);

  // Suggestions state
  const [showPersonSuggestions, setShowPersonSuggestions] = useState(false);
  const [showDealSuggestions, setShowDealSuggestions] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDate(initialDate || '۱۴۰۵/۰۶/۲۳');
      setTime(initialTime || 'ساعت مشخص نیست');
    }
  }, [isOpen, initialDate, initialTime]);

  if (!isOpen) return null;

  const handleSelectType = (type: ActivityType, defaultTitle: string) => {
    setSelectedType(type);
    if (!title || ACTIVITY_TYPES.some((t) => t.title === title)) {
      setTitle(defaultTitle);
    }
  };

  const handleSubmit = (createAnother = false) => {
    if (!title.trim()) return;

    onSave(
      {
        title: title.trim(),
        type: selectedType,
        date,
        time: time === 'ساعت مشخص نیست' ? undefined : time,
        durationMinutes,
        isDone,
        needsDescription,
        description: needsDescription ? description : undefined,
        owner,
        isOwnerMe: owner === defaultOwner,
        personName: personName.trim() || undefined,
        personMobile: personMobile.trim() || undefined,
        companyName: companyName.trim() || undefined,
        dealTitle: selectedDealTitle.trim() || undefined,
        cardTitle: selectedCardTitle.trim() || undefined,
        isRecurring,
        hasReminder,
      },
      createAnother
    );

    if (createAnother) {
      // Reset form for next entry
      setTitle('تماس ورودی');
      setSelectedType('incoming_call');
      setIsDone(false);
      setDescription('');
      setPersonName('');
      setPersonMobile('');
      setCompanyName('');
      setSelectedDealTitle('');
      setSelectedCardTitle('');
    } else {
      onClose();
    }
  };

  // Find activities for the selected date to show in mini timeline
  const dayActivities = existingActivities.filter((act) => act.date.includes(date) || act.rawDate === '1405-06-23');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto"
      dir="rtl"
    >
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col text-right font-sans select-none overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Top Header (Image 4 & 5) */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-slate-200 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1 rounded-md hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
          <h2 className="text-sm font-bold text-slate-800">افزودن فعالیت</h2>
        </div>

        {/* Activity Type Icon Bar (Image 4 & 5) */}
        <div className="px-6 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-center gap-2">
          {ACTIVITY_TYPES.map((item) => {
            const Icon = item.icon;
            const isSelected = selectedType === item.type;
            return (
              <button
                key={item.type}
                type="button"
                onClick={() => handleSelectType(item.type, item.title)}
                title={item.title}
                className={`w-9 h-9 rounded flex items-center justify-center transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#00a86b] text-white shadow-xs scale-105'
                    : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-400 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        {/* Modal Body: Two Columns (Image 4 & 5) */}
        <div className="flex-1 overflow-y-auto flex divide-x divide-x-reverse divide-slate-200">
          {/* Right Column: Main Form Fields */}
          <div className="flex-1 p-6 space-y-4">
            {/* Title input */}
            <div>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="عنوان فعالیت..."
                className="w-full bg-white border border-slate-300 rounded px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-teal-600 shadow-2xs"
              />
            </div>

            {/* Checkboxes: انجام شده & نیاز به توضیح */}
            <div className="space-y-2 text-xs text-slate-700">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isDone}
                  onChange={(e) => setIsDone(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#00a86b] focus:ring-0 cursor-pointer"
                />
                <span>این فعالیت انجام شده</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={needsDescription}
                  onChange={(e) => setNeedsDescription(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#00a86b] focus:ring-0 cursor-pointer"
                />
                <span>این فعالیت نیاز به توضیح دارد</span>
              </label>

              {needsDescription && (
                <div className="pt-1">
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={3}
                    placeholder="توضیحات تکمیلی فعالیت..."
                    className="w-full bg-white border border-slate-300 rounded p-2 text-xs text-slate-800 focus:outline-none focus:border-teal-600"
                  />
                </div>
              )}
            </div>

            {/* Row: تاریخ، ساعت، مدت انجام فعالیت (Image 4 & 5) */}
            <div className="grid grid-cols-3 gap-3 pt-2 text-xs">
              {/* تاریخ */}
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">تاریخ</label>
                <div className="relative">
                  <input
                    type="text"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded px-2.5 py-1.5 pl-7 text-xs text-slate-800 focus:outline-none focus:border-teal-600 text-center font-mono"
                  />
                  <CalendarIcon className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* ساعت */}
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">ساعت</label>
                <div className="relative">
                  <select
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-teal-600 cursor-pointer"
                  >
                    <option value="ساعت مشخص نیست">ساعت مشخص نیست</option>
                    <option value="۰۸:۰۰">۰۸:۰۰</option>
                    <option value="۰۸:۳۰">۰۸:۳۰</option>
                    <option value="۰۹:۰۰">۰۹:۰۰</option>
                    <option value="۰۹:۳۳">۰۹:۳۳</option>
                    <option value="۱۰:۰۰">۱۰:۰۰</option>
                    <option value="۱۰:۴۲">۱۰:۴۲</option>
                    <option value="۱۱:۰۰">۱۱:۰۰</option>
                    <option value="۱۲:۰۰">۱۲:۰۰</option>
                    <option value="۱۴:۰۰">۱۴:۰۰</option>
                    <option value="۱۶:۰۰">۱۶:۰۰</option>
                    <option value="۱۸:۰۰">۱۸:۰۰</option>
                  </select>
                </div>
              </div>

              {/* مدت انجام فعالیت */}
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  مدت انجام فعالیت (دقیقه)
                </label>
                <input
                  type="number"
                  min="1"
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full bg-white border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-teal-600 text-center"
                />
              </div>
            </div>

            {/* مسئول انجام این فعالیت (Image 4 & 5) */}
            <div className="pt-2">
              <label className="block text-[11px] text-slate-500 mb-1">
                مسئول انجام این فعالیت
              </label>
              <div className="relative">
                <select
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded px-3 py-1.5 pl-8 text-xs text-slate-800 focus:outline-none focus:border-teal-600 cursor-pointer"
                >
                  {Array.from(new Set([...salesReps, owner, 'مدیر سیستم'].filter(Boolean))).map(
                    (repName) => (
                      <option key={repName} value={repName}>
                        {repName}
                      </option>
                    )
                  )}
                </select>
                <User className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {/* بخش: این فعالیت مرتبط است با: (Image 4 & 5) */}
            <div className="pt-3 border-t border-slate-100">
              <span className="text-xs font-bold text-sky-600 block mb-2.5">
                این فعالیت مرتبط است با:
              </span>

              <div className="space-y-2 text-xs">
                {/* شخص */}
                <div className="relative">
                  <div className="flex items-center border border-slate-300 rounded bg-white overflow-hidden">
                    <span className="px-2 text-slate-400">
                      <Search className="w-3.5 h-3.5" />
                    </span>
                    <input
                      type="text"
                      value={personName}
                      onChange={(e) => {
                        setPersonName(e.target.value);
                        setShowPersonSuggestions(true);
                      }}
                      onFocus={() => setShowPersonSuggestions(true)}
                      placeholder="شخص"
                      className="flex-1 py-1.5 px-2 text-xs focus:outline-none text-slate-800"
                    />
                    <span className="px-2 text-slate-400 border-r border-slate-200">
                      <Link className="w-3.5 h-3.5" />
                    </span>
                  </div>

                  {/* Suggestions popup */}
                  {showPersonSuggestions && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded shadow-lg z-30 max-h-36 overflow-y-auto">
                      <div className="p-3 text-center text-slate-400 text-[11px]">
                        نام مشتری را مستقیماً وارد کنید.
                      </div>
                    </div>
                  )}
                </div>

                {/* شرکت */}
                <div className="flex items-center border border-slate-300 rounded bg-white overflow-hidden">
                  <span className="px-2 text-slate-400">
                    <Search className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="شرکت"
                    className="flex-1 py-1.5 px-2 text-xs focus:outline-none text-slate-800"
                  />
                  <span className="px-2 text-slate-400 border-r border-slate-200">
                    <Building className="w-3.5 h-3.5" />
                  </span>
                </div>

                {/* معامله */}
                <div className="relative">
                  <div className="flex items-center border border-slate-300 rounded bg-white overflow-hidden">
                    <span className="px-2 text-slate-400">
                      <Search className="w-3.5 h-3.5" />
                    </span>
                    <input
                      type="text"
                      value={selectedDealTitle}
                      onChange={(e) => {
                        setSelectedDealTitle(e.target.value);
                        setShowDealSuggestions(true);
                      }}
                      onFocus={() => setShowDealSuggestions(true)}
                      placeholder="معامله"
                      className="flex-1 py-1.5 px-2 text-xs focus:outline-none text-slate-800"
                    />
                    <span className="px-2 text-slate-400 border-r border-slate-200">
                      <DollarSign className="w-3.5 h-3.5" />
                    </span>
                  </div>

                  {showDealSuggestions && deals.length > 0 && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded shadow-lg z-30 max-h-36 overflow-y-auto">
                      {deals.map((d) => (
                        <div
                          key={d.id}
                          onClick={() => {
                            setSelectedDealTitle(d.title);
                            setPersonName(d.customerName);
                            if (d.companyName) setCompanyName(d.companyName);
                            setShowDealSuggestions(false);
                          }}
                          className="p-2 hover:bg-slate-50 cursor-pointer flex items-center justify-between border-b border-slate-100"
                        >
                          <span className="font-bold text-slate-800">{d.title}</span>
                          <span className="text-slate-500 text-[11px]">{d.customerName}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* کارت */}
                <div className="flex items-center border border-slate-300 rounded bg-white overflow-hidden">
                  <span className="px-2 text-slate-400">
                    <Search className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    value={selectedCardTitle}
                    onChange={(e) => setSelectedCardTitle(e.target.value)}
                    placeholder="کارت"
                    className="flex-1 py-1.5 px-2 text-xs focus:outline-none text-slate-800"
                  />
                  <span className="px-2 text-slate-400 border-r border-slate-200">
                    <Hash className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            </div>

            {/* Notification & Repeat options (Image 5) */}
            <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 text-rose-500 font-medium">
                <Bell className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[11px]">
                  افزودن یادآور برای فعالیت (جهت افزودن یادآوری ساعت فعالیت را مشخص کنید)
                </span>
              </div>

              <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700">
                <Repeat className="w-3.5 h-3.5 text-slate-500" />
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-teal-600 focus:ring-0 cursor-pointer"
                />
                <span>می‌خواهم این فعالیت تکرار شود</span>
              </label>
            </div>
          </div>

          {/* Left Column: Mini Day Schedule (Image 4 & 5) */}
          <div className="w-64 bg-slate-50 p-4 border-r border-slate-200 flex flex-col">
            {/* Header: < دوشنبه ۲۳ شهریور ۱۴۰۵ (۰) > */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 text-xs text-slate-700">
              <button
                type="button"
                className="p-1 hover:text-slate-900 rounded hover:bg-slate-200 transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <span className="font-bold text-[11px]">
                دوشنبه ۲۳ شهریور ۱۴۰۵ ({toPersianDigits(dayActivities.length)})
              </span>
              <button
                type="button"
                className="p-1 hover:text-slate-900 rounded hover:bg-slate-200 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Hourly schedule list */}
            <div className="flex-1 overflow-y-auto mt-2 space-y-1 text-[11px]">
              {SCHEDULE_HOURS.map((hour) => {
                const isCurrentHour = time === hour;
                const actAtThisHour = dayActivities.find((a) => a.time === hour);

                return (
                  <div
                    key={hour}
                    onClick={() => setTime(hour)}
                    className={`py-1.5 px-2 rounded border cursor-pointer transition-all flex items-center justify-between ${
                      isCurrentHour
                        ? 'bg-[#00875a] text-white border-[#00875a] font-bold shadow-xs'
                        : actAtThisHour
                        ? 'bg-emerald-100 border-emerald-300 text-emerald-900'
                        : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-600'
                    }`}
                  >
                    <span className="font-mono">{hour}</span>
                    <span className="truncate max-w-[120px]">
                      {isCurrentHour ? title || 'تماس ورودی' : actAtThisHour ? actAtThisHour.title : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Modal Footer: Action Buttons (Image 4 & 5) */}
        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          {/* Right: Checkbox این فعالیت انجام شده */}
          <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-700">
            <input
              type="checkbox"
              checked={isDone}
              onChange={(e) => setIsDone(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-[#00a86b] focus:ring-0 cursor-pointer"
            />
            <span>این فعالیت انجام شده</span>
          </label>

          {/* Left: انصراف، ذخیره، ذخیره و ایجاد فعالیت دیگر */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="bg-[#ea4335] hover:bg-[#d93025] text-white px-4 py-1.5 rounded text-xs font-bold transition-colors cursor-pointer shadow-xs"
            >
              انصراف
            </button>

            <button
              type="button"
              onClick={() => handleSubmit(false)}
              className="bg-[#00a86b] hover:bg-[#00965e] text-white px-5 py-1.5 rounded text-xs font-bold transition-colors cursor-pointer shadow-xs"
            >
              ذخیره
            </button>

            <button
              type="button"
              onClick={() => handleSubmit(true)}
              className="bg-[#00875a] hover:bg-[#00744e] text-white px-4 py-1.5 rounded text-xs font-bold transition-colors cursor-pointer shadow-xs"
            >
              ذخیره و ایجاد فعالیت دیگر
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
