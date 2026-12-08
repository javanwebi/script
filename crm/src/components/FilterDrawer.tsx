import React from 'react';
import { X, Filter, RotateCcw } from 'lucide-react';
import { Stage } from '../types';

interface FilterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  stages: Stage[];
  warningOnly: boolean;
  onToggleWarningOnly: (val: boolean) => void;
  selectedStageFilter: string;
  onSelectStageFilter: (val: string) => void;
  minAmount: string;
  onMinAmountChange: (val: string) => void;
  onResetFilters: () => void;
}

export default function FilterDrawer({
  isOpen,
  onClose,
  stages,
  warningOnly,
  onToggleWarningOnly,
  selectedStageFilter,
  onSelectStageFilter,
  minAmount,
  onMinAmountChange,
  onResetFilters,
}: FilterDrawerProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/30 backdrop-blur-xs flex justify-end">
      <div className="w-full max-w-sm bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-left duration-200 text-right">
        {/* Header */}
        <div className="bg-[#1c2841] text-white p-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Filter className="w-5 h-5 text-teal-400" />
            <h3 className="font-bold text-sm">فیلترهای کاریز معاملات</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Controls */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Warning Only Checkbox */}
          <div className="bg-amber-50/70 border border-amber-200 p-3 rounded-md">
            <label className="flex items-center gap-2 cursor-pointer font-bold text-amber-900">
              <input
                type="checkbox"
                checked={warningOnly}
                onChange={(e) => onToggleWarningOnly(e.target.checked)}
                className="rounded text-amber-600 focus:ring-amber-500 w-4 h-4"
              />
              <span>فقط معاملات دارای هشدار (بدون فعالیت)</span>
            </label>
            <p className="text-[11px] text-amber-700 mt-1 mr-6">
              معاملاتی که نیاز به پیگیری فوری دارند و فعالیتی برای آن‌ها ثبت نشده است.
            </p>
          </div>

          {/* Stage Filter */}
          <div>
            <label className="block text-slate-700 font-bold mb-1.5">مرحله کاریز</label>
            <select
              value={selectedStageFilter}
              onChange={(e) => onSelectStageFilter(e.target.value)}
              className="w-full p-2 border border-slate-300 rounded focus:outline-none focus:border-teal-600 bg-white"
            >
              <option value="all">تمام مراحل کاریز</option>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>

          {/* Minimum Amount */}
          <div>
            <label className="block text-slate-700 font-bold mb-1.5">
              حداقل ارزش معامله (ریال)
            </label>
            <input
              type="number"
              placeholder="0"
              value={minAmount}
              onChange={(e) => onMinAmountChange(e.target.value)}
              className="w-full p-2 border border-slate-300 rounded focus:outline-none focus:border-teal-600"
            />
          </div>

          {/* Owner Filter */}
          <div>
            <label className="block text-slate-700 font-bold mb-1.5">مسئول معامله</label>
            <select className="w-full p-2 border border-slate-300 rounded focus:outline-none focus:border-teal-600 bg-white">
              <option value="all">همه کاربران تیم</option>
              <option value="me">فقط معاملات من</option>
            </select>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 flex items-center justify-between">
          <button
            onClick={onResetFilters}
            className="flex items-center gap-1 text-slate-500 hover:text-slate-800 text-xs"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>پاک کردن فیلترها</span>
          </button>
          <button
            onClick={onClose}
            className="bg-[#00a86b] hover:bg-[#00925d] text-white px-5 py-2 rounded text-xs font-bold"
          >
            اعمال فیلتر
          </button>
        </div>
      </div>
    </div>
  );
}
