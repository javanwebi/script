import React, { useState } from 'react';
import { X, Calendar, Phone, CheckSquare, Clock, Check } from 'lucide-react';
import { Deal } from '../types';

interface ActivityModalProps {
  deal: Deal | null;
  isOpen: boolean;
  onClose: () => void;
  onSaveActivity: (dealId: string, activity: { type: 'call' | 'meeting' | 'task' | 'email'; title: string; dueDate: string }) => void;
}

export default function ActivityModal({
  deal,
  isOpen,
  onClose,
  onSaveActivity,
}: ActivityModalProps) {
  const [activityType, setActivityType] = useState<'call' | 'meeting' | 'task' | 'email'>('call');
  const [title, setTitle] = useState('تماس تلفنی جهت پیگیری معامله');
  const [dueDate, setDueDate] = useState('امروز - ساعت ۱۶:۰۰');

  if (!isOpen || !deal) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    onSaveActivity(deal.id, {
      type: activityType,
      title: title.trim(),
      dueDate: dueDate.trim(),
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 text-right">
        {/* Header */}
        <div className="bg-[#1c2841] text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-teal-400" />
            <h3 className="font-bold text-sm">برنامه‌ریزی فعالیت جدید</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="bg-slate-50 p-2.5 rounded border border-slate-200 text-slate-700">
            معامله: <span className="font-bold">{deal.title}</span> ({deal.customerName})
          </div>

          {/* Type Selector */}
          <div>
            <label className="block text-slate-700 font-bold mb-1.5">نوع فعالیت</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setActivityType('call');
                  setTitle('تماس تلفنی با مشتری');
                }}
                className={`py-2 px-3 rounded border text-center font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  activityType === 'call'
                    ? 'bg-teal-50 border-teal-600 text-teal-700 font-bold'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>تماس</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivityType('meeting');
                  setTitle('جلسه حضوری یا آنلاین');
                }}
                className={`py-2 px-3 rounded border text-center font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  activityType === 'meeting'
                    ? 'bg-teal-50 border-teal-600 text-teal-700 font-bold'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>جلسه</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivityType('task');
                  setTitle('ارسال پروپوزال و پیگیری');
                }}
                className={`py-2 px-3 rounded border text-center font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  activityType === 'task'
                    ? 'bg-teal-50 border-teal-600 text-teal-700 font-bold'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>کار / وظیفه</span>
              </button>
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-slate-700 font-bold mb-1.5">موضوع فعالیت</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full p-2 border border-slate-300 rounded focus:outline-none focus:border-teal-600"
            />
          </div>

          {/* Due Date/Time */}
          <div>
            <label className="block text-slate-700 font-bold mb-1.5 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              <span>زمان سررسید و یادآوری</span>
            </label>
            <input
              type="text"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              placeholder="مثال: فردا ساعت ۱۰:۰۰"
              className="w-full p-2 border border-slate-300 rounded focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="bg-[#00a86b] hover:bg-[#00925d] text-white px-4 py-2 rounded font-bold flex items-center gap-1 shadow-sm"
            >
              <Check className="w-4 h-4" />
              <span>ثبت و ذخیره فعالیت</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
