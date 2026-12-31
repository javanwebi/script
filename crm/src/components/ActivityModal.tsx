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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-crm-g900/50 backdrop-blur-xs p-4">
      <div className="bg-white rounded-lg shadow-2xl border border-crm-g200 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 text-right">
        {/* Header */}
        <div className="bg-[#2E2F33] text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-crm-brand" />
            <h3 className="font-bold text-sm">برنامه‌ریزی فعالیت جدید</h3>
          </div>
          <button onClick={onClose} className="text-crm-g400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="bg-crm-g50 p-2.5 rounded border border-crm-g200 text-crm-g700">
            معامله: <span className="font-bold">{deal.title}</span> ({deal.customerName})
          </div>

          {/* Type Selector */}
          <div>
            <label className="block text-crm-g700 font-bold mb-1.5">نوع فعالیت</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setActivityType('call');
                  setTitle('تماس تلفنی با مشتری');
                }}
                className={`py-2 px-3 rounded border text-center font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  activityType === 'call'
                    ? 'bg-crm-brand-soft border-crm-brand-hover text-crm-brand-hover font-bold'
                    : 'border-crm-g200 text-crm-g600 hover:bg-crm-g50'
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
                    ? 'bg-crm-brand-soft border-crm-brand-hover text-crm-brand-hover font-bold'
                    : 'border-crm-g200 text-crm-g600 hover:bg-crm-g50'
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
                    ? 'bg-crm-brand-soft border-crm-brand-hover text-crm-brand-hover font-bold'
                    : 'border-crm-g200 text-crm-g600 hover:bg-crm-g50'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>کار / وظیفه</span>
              </button>
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-crm-g700 font-bold mb-1.5">موضوع فعالیت</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover"
            />
          </div>

          {/* Due Date/Time */}
          <div>
            <label className="block text-crm-g700 font-bold mb-1.5 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-crm-g500" />
              <span>زمان سررسید و یادآوری</span>
            </label>
            <input
              type="text"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              placeholder="مثال: فردا ساعت ۱۰:۰۰"
              className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-crm-g200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-crm-g600 hover:bg-crm-g100 rounded"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="bg-[#2F7D57] hover:bg-[#00925d] text-white px-4 py-2 rounded font-bold flex items-center gap-1 shadow-sm"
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
