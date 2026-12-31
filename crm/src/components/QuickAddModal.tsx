import React, { useState } from 'react';
import { X, User, DollarSign, Calendar, FileText, Check } from 'lucide-react';
import { Stage } from '../types';

interface QuickAddModalProps {
  type: string | null;
  isOpen: boolean;
  onClose: () => void;
  stages: Stage[];
  onAddDeal: (dealData: { title: string; customerName: string; amount: number; stageId: string }) => void;
}

export default function QuickAddModal({
  type,
  isOpen,
  onClose,
  stages,
  onAddDeal,
}: QuickAddModalProps) {
  const [dealTitle, setDealTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [amount, setAmount] = useState('0');
  const [stageId, setStageId] = useState(stages[0]?.id || 'negotiation');
  const [phone, setPhone] = useState('');

  if (!isOpen || !type) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (type === 'deal') {
      if (!dealTitle.trim()) return;
      onAddDeal({
        title: dealTitle.trim(),
        customerName: customerName.trim() || 'مشتری جدید',
        amount: Number(amount) || 0,
        stageId,
      });
    } else {
      alert(`اطلاعات ${type === 'contact' ? 'مخاطب' : type === 'activity' ? 'فعالیت' : 'یادداشت'} با موفقیت ذخیره شد.`);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-crm-g900/40 backdrop-blur-xs p-4">
      <div className="bg-white rounded-lg shadow-2xl border border-crm-g200 w-full max-w-md overflow-hidden animate-in fade-in text-right text-xs">
        <div className="bg-[#2E2F33] text-white px-4 py-3 flex items-center justify-between">
          <span className="font-bold text-sm">
            {type === 'deal'
              ? 'افزودن سریع معامله'
              : type === 'contact'
              ? 'افزودن شخص جدید'
              : type === 'activity'
              ? 'ثبت سریع فعالیت'
              : type === 'card'
              ? 'افزودن کارت جدید'
              : 'ثبت یادداشت'}
          </span>
          <button onClick={onClose} className="text-crm-g400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          {type === 'deal' && (
            <>
              <div>
                <label className="block text-crm-g700 font-bold mb-1">عنوان معامله *</label>
                <input
                  type="text"
                  required
                  placeholder="مثال: خرید پکیج نرم‌افزار دیدار"
                  value={dealTitle}
                  onChange={(e) => setDealTitle(e.target.value)}
                  className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover"
                />
              </div>
              <div>
                <label className="block text-crm-g700 font-bold mb-1">نام مخاطب / مشتری</label>
                <input
                  type="text"
                  placeholder="مثال: سید حسین طلبه"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">مبلغ (IRR)</label>
                  <input
                    type="number"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover"
                  />
                </div>
                <div>
                  <label className="block text-crm-g700 font-bold mb-1">مرحله کاریز</label>
                  <select
                    value={stageId}
                    onChange={(e) => setStageId(e.target.value)}
                    className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover bg-white"
                  >
                    {stages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          {type === 'contact' && (
            <>
              <div>
                <label className="block text-crm-g700 font-bold mb-1">نام و نام خانوادگی *</label>
                <input
                  type="text"
                  required
                  placeholder="نام شخص"
                  className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover"
                />
              </div>
              <div>
                <label className="block text-crm-g700 font-bold mb-1">شماره همراه</label>
                <input
                  type="tel"
                  placeholder="۰۹۱۲۰۰۰۰۰۰۰"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover"
                />
              </div>
            </>
          )}

          {type === 'card' && (
            <>
              <div>
                <label className="block text-crm-g700 font-bold mb-1">عنوان کارت *</label>
                <input
                  type="text"
                  required
                  value={dealTitle}
                  onChange={(e) => setDealTitle(e.target.value)}
                  placeholder="مثال: پیگیری هماهنگی جلسه حضوری"
                  className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover"
                />
              </div>
              <div>
                <label className="block text-crm-g700 font-bold mb-1">نام شخص / مخاطب</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="نام شخص مرتبط"
                  className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover"
                />
              </div>
            </>
          )}

          {type !== 'deal' && type !== 'contact' && type !== 'card' && (
            <div>
              <label className="block text-crm-g700 font-bold mb-1">متن یا توضیحات</label>
              <textarea
                rows={3}
                placeholder="توضیحات مورد نظر..."
                className="w-full p-2 border border-crm-g300 rounded focus:outline-none focus:border-crm-brand-hover"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-crm-g200">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-crm-g600 hover:bg-crm-g100 rounded"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="bg-[#2F7D57] hover:bg-[#00925d] text-white px-4 py-1.5 rounded font-bold shadow-xs flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5" />
              <span>ثبت اطلاعات</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
