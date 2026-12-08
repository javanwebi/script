import React from 'react';
import { ChevronRight, ChevronLeft, ChevronsRight, ChevronsLeft } from 'lucide-react';
import { toPersianDigits } from '../utils/persian';

interface PersianDatePickerPopupProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDay?: number;
  onSelectDay: (day: number) => void;
  onGoToToday: () => void;
}

const PERSIAN_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export default function PersianDatePickerPopup({
  isOpen,
  onClose,
  selectedDay = 23,
  onSelectDay,
  onGoToToday,
}: PersianDatePickerPopupProps) {
  if (!isOpen) return null;

  // Days 1 to 31 for Shahrivar
  const days = Array.from({ length: 31 }, (_, i) => i + 1);

  return (
    <div
      className="absolute top-full left-1/2 -translate-x-1/2 mt-2 bg-white rounded-lg shadow-xl border border-slate-200 z-50 p-3 w-64 text-right select-none animate-in fade-in zoom-in-95 duration-100"
      dir="rtl"
    >
      {/* Header controls: navigation and month/year (Image 3) */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-100 text-xs">
        {/* Year & Month Dropdowns */}
        <div className="flex items-center gap-1">
          <select
            defaultValue="۱۴۰۵"
            className="border border-slate-200 rounded px-1.5 py-0.5 text-xs bg-white text-slate-700 focus:outline-none"
          >
            <option value="۱۴۰۴">۱۴۰۴</option>
            <option value="۱۴۰۵">۱۴۰۵</option>
            <option value="۱۴۰۶">۱۴۰۶</option>
          </select>

          <select
            defaultValue="شهریور"
            className="border border-slate-200 rounded px-1.5 py-0.5 text-xs bg-white text-slate-700 focus:outline-none"
          >
            {PERSIAN_MONTHS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        {/* Navigation arrows (Image 3) */}
        <div className="flex items-center gap-0.5 text-slate-500">
          <button
            type="button"
            className="p-1 hover:text-slate-900 rounded hover:bg-slate-100"
            title="سال بعد"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            className="p-1 hover:text-slate-900 rounded hover:bg-slate-100"
            title="ماه بعد"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            className="p-1 hover:text-slate-900 rounded hover:bg-slate-100"
            title="ماه قبل"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            className="p-1 hover:text-slate-900 rounded hover:bg-slate-100"
            title="سال قبل"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Weekday headers: ش، ی، د، س، چ، پ، ج (Image 3) */}
      <div className="grid grid-cols-7 gap-1 text-center py-2 text-[11px] font-semibold text-slate-600">
        <div>ش</div>
        <div>ی</div>
        <div>د</div>
        <div>س</div>
        <div>چ</div>
        <div>پ</div>
        <div className="text-red-500 font-bold">ج</div>
      </div>

      {/* Month Days Grid (Image 3) */}
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {/* Offset for Saturday starting on day 1 */}
        {days.map((d) => {
          const isSelected = d === selectedDay;
          const isGreenCircle = d === 17; // Green circle on 17 from Image 3
          const isFriday = (d + 2) % 7 === 0;

          return (
            <button
              key={d}
              type="button"
              onClick={() => {
                onSelectDay(d);
                onClose();
              }}
              className={`h-7 w-7 mx-auto flex items-center justify-center rounded-full text-xs transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-sky-500 text-white font-bold shadow-xs'
                  : isGreenCircle
                  ? 'border-2 border-emerald-500 text-emerald-700 font-bold hover:bg-emerald-50'
                  : isFriday
                  ? 'text-red-500 hover:bg-slate-100 font-medium'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {toPersianDigits(d)}
            </button>
          );
        })}
      </div>

      {/* Footer: برو به امروز (Image 3) */}
      <div className="pt-2.5 mt-2 border-t border-slate-100">
        <button
          type="button"
          onClick={() => {
            onGoToToday();
            onClose();
          }}
          className="w-full py-1 text-center text-xs text-sky-600 hover:text-sky-700 hover:bg-sky-50 font-bold rounded transition-colors cursor-pointer border border-sky-200"
        >
          برو به امروز
        </button>
      </div>
    </div>
  );
}
