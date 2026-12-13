import React from 'react';
import { X, ShieldAlert } from 'lucide-react';
import type { CrmBootstrapData } from '../types';

interface QuickSaleModalProps {
  isOpen: boolean;
  onClose: () => void;
  bootstrap: CrmBootstrapData;
  onSuccess: () => Promise<void>;
}

export default function QuickSaleModal({ isOpen, onClose }: QuickSaleModalProps) {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/45 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2"><ShieldAlert className="h-5 w-5 text-amber-600"/><h2 className="font-black text-slate-900">فروش سریع موقتاً غیرفعال است</h2></div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18}/></button>
        </div>
        <p className="mt-4 text-sm leading-7 text-slate-600">
          کالا، قیمت، موجودی، شرایط پرداخت و اسناد رسمی باید از سپیدار خوانده شوند. ثبت فروش یا پیش‌فاکتور محلی در CRM مجاز نیست.
        </p>
        <p className="mt-2 text-xs leading-6 text-slate-500">
          فعلاً درخواست مشتری را از بخش «استعلام‌ها» به فرصت فروش تبدیل کنید. پس از دریافت API سپیدار، اطلاعات رسمی به پرونده متصل خواهد شد.
        </p>
        <div className="mt-5 flex justify-end">
          <button type="button" onClick={onClose} className="rounded-lg bg-[#E56B1E] px-4 py-2.5 text-xs font-bold text-white">متوجه شدم</button>
        </div>
      </div>
    </div>
  );
}
