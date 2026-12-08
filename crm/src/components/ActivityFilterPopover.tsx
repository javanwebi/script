import React from 'react';

interface ActivityFilterPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  selectedOwner: string;
  onChangeOwner: (owner: string) => void;
  statusFilter: 'all' | 'done' | 'not_done';
  onChangeStatusFilter: (status: 'all' | 'done' | 'not_done') => void;
  assignmentFilter: 'all' | 'my' | 'my_to_others';
  onChangeAssignmentFilter: (filter: 'all' | 'my' | 'my_to_others') => void;
  onResetFilters: () => void;
}

export default function ActivityFilterPopover({
  isOpen,
  onClose,
  selectedOwner,
  onChangeOwner,
  statusFilter,
  onChangeStatusFilter,
  assignmentFilter,
  onChangeAssignmentFilter,
  onResetFilters,
}: ActivityFilterPopoverProps) {
  if (!isOpen) return null;

  return (
    <div
      className="absolute top-full left-0 mt-2 bg-white rounded-lg shadow-xl border border-slate-200 z-50 p-4 w-72 text-right select-none animate-in fade-in zoom-in-95 duration-100"
      dir="rtl"
    >
      {/* Owner field (مسئول) */}
      <div className="space-y-1.5 mb-4">
        <label className="block text-xs font-bold text-slate-700">مسئول</label>
        <div className="relative">
          <select
            value={selectedOwner}
            onChange={(e) => onChangeOwner(e.target.value)}
            className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-teal-600 cursor-pointer"
          >
            <option value="all">همه کاربران</option>
            <option value="مدیر سیستم">مدیر سیستم</option>
          </select>
        </div>
      </div>

      {/* Segmented control 1: Status filter (همه فعالیت ها / انجام شده / انجام نشده) */}
      <div className="mb-4">
        <div className="bg-slate-100 p-1 rounded-full flex items-center justify-between border border-slate-200 text-[11px] font-medium text-slate-600">
          <button
            type="button"
            onClick={() => onChangeStatusFilter('all')}
            className={`flex-1 py-1 px-1.5 rounded-full flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              statusFilter === 'all'
                ? 'bg-white text-slate-900 shadow-xs font-bold'
                : 'hover:text-slate-900'
            }`}
          >
            {statusFilter === 'all' && (
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block shrink-0" />
            )}
            <span>همه فعالیت ها</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeStatusFilter('done')}
            className={`flex-1 py-1 px-1.5 rounded-full flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              statusFilter === 'done'
                ? 'bg-white text-slate-900 shadow-xs font-bold'
                : 'hover:text-slate-900'
            }`}
          >
            {statusFilter === 'done' && (
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block shrink-0" />
            )}
            <span>انجام شده</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeStatusFilter('not_done')}
            className={`flex-1 py-1 px-1.5 rounded-full flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              statusFilter === 'not_done'
                ? 'bg-white text-slate-900 shadow-xs font-bold'
                : 'hover:text-slate-900'
            }`}
          >
            {statusFilter === 'not_done' && (
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block shrink-0" />
            )}
            <span>انجام نشده</span>
          </button>
        </div>
      </div>

      {/* Segmented control 2: Assignment filter (همه فعالیت ها / فعالیت های من / فعالیت های من به دیگران) */}
      <div className="mb-5">
        <div className="bg-slate-100 p-1 rounded-full flex items-center justify-between border border-slate-200 text-[11px] font-medium text-slate-600">
          <button
            type="button"
            onClick={() => onChangeAssignmentFilter('all')}
            className={`flex-1 py-1 px-1 text-center rounded-full flex items-center justify-center gap-1 transition-all cursor-pointer ${
              assignmentFilter === 'all'
                ? 'bg-white text-slate-900 shadow-xs font-bold'
                : 'hover:text-slate-900'
            }`}
          >
            {assignmentFilter === 'all' && (
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block shrink-0" />
            )}
            <span>همه فعالیت ها</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeAssignmentFilter('my')}
            className={`flex-1 py-1 px-1 text-center rounded-full flex items-center justify-center gap-1 transition-all cursor-pointer ${
              assignmentFilter === 'my'
                ? 'bg-white text-slate-900 shadow-xs font-bold'
                : 'hover:text-slate-900'
            }`}
          >
            {assignmentFilter === 'my' && (
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block shrink-0" />
            )}
            <span>فعالیت های من</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeAssignmentFilter('my_to_others')}
            className={`flex-1 py-1 px-1 text-center rounded-full flex items-center justify-center gap-1 transition-all cursor-pointer ${
              assignmentFilter === 'my_to_others'
                ? 'bg-white text-slate-900 shadow-xs font-bold'
                : 'hover:text-slate-900'
            }`}
            title="فعالیت های من به دیگران"
          >
            {assignmentFilter === 'my_to_others' && (
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block shrink-0" />
            )}
            <span className="truncate">من به دیگران</span>
          </button>
        </div>
      </div>

      {/* Red Button: حذف فیلتر (Image 6) */}
      <button
        type="button"
        onClick={() => {
          onResetFilters();
          onClose();
        }}
        className="w-full bg-[#ea4335] hover:bg-[#d93025] text-white py-1.5 px-4 rounded text-xs font-bold transition-colors cursor-pointer text-center shadow-xs"
      >
        حذف فیلتر
      </button>
    </div>
  );
}
