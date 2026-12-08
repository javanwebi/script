import React, { useState } from 'react';
import {
  X,
  PhoneIncoming,
  PhoneOutgoing,
  Clock,
  Calendar,
  User,
  Briefcase,
  CheckCircle2,
  BellPlus,
} from 'lucide-react';
import { ContactItem, Deal } from '../types';
import { crmApi } from '../services/crmApi';

interface QuickCallLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  contacts: ContactItem[];
  deals: Deal[];
  currentUserName: string;
  onSaved: () => Promise<void>;
  onShowToast?: (msg: string, type?: 'success' | 'error') => void;
}

const CALL_OUTCOMES = [
  'پاسخ داد - علاقه‌مند و منتظر پیش‌فاکتور',
  'پاسخ داد - در حال بررسی قیمت رقبا',
  'پاسخ داد - نیاز به تماس مجدد در تاریخ دیگر',
  'پاسخ نداد / اشغال بود',
  'پیگیری مالی و تسویه حساب',
  'مذاکره فنی و مشخصات کالا',
];

export default function QuickCallLogModal({
  isOpen,
  onClose,
  contacts,
  deals,
  currentUserName,
  onSaved,
  onShowToast,
}: QuickCallLogModalProps) {
  const [direction, setDirection] = useState<'incoming_call' | 'call'>('call');
  const [selectedContactId, setSelectedContactId] = useState('');
  const [customPersonName, setCustomPersonName] = useState('');
  const [personMobile, setPersonMobile] = useState('');
  const [selectedDealId, setSelectedDealId] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(5);
  const [outcome, setOutcome] = useState(CALL_OUTCOMES[0]);
  const [notes, setNotes] = useState('');
  const [scheduleFollowUp, setScheduleFollowUp] = useState(true);
  const [followUpTitle, setFollowUpTitle] = useState('پیگیری نتیجه مذاکره تلفنی');
  const [followUpDate, setFollowUpDate] = useState(() =>
    new Date(Date.now() + 86400000).toLocaleDateString('fa-IR')
  );
  const [followUpTime, setFollowUpTime] = useState('۱۰:۰۰');
  const [isSaving, setIsSaving] = useState(false);

  if (!isOpen) return null;

  const handleSelectContact = (contactId: string) => {
    setSelectedContactId(contactId);
    const found = contacts.find((c) => c.id === contactId);
    if (found) {
      setCustomPersonName(found.name);
      setPersonMobile(found.mobile || found.phone || '');
      const relatedDeal = deals.find((d) => d.contactId === found.id || d.customerName === found.name);
      if (relatedDeal) {
        setSelectedDealId(relatedDeal.id);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const contactObj = contacts.find((c) => c.id === selectedContactId);
    const dealObj = deals.find((d) => d.id === selectedDealId);
    const personName = contactObj?.name || customPersonName.trim() || 'مخاطب تماس';

    setIsSaving(true);
    try {
      const todayFa = new Date().toLocaleDateString('fa-IR');
      const nowTimeFa = new Date().toLocaleTimeString('fa-IR', {
        hour: '2-digit',
        minute: '2-digit',
      });

      // 1. Log the completed call activity
      await crmApi.createActivity({
        title: `${direction === 'incoming_call' ? 'تماس ورودی' : 'تماس خروجی'} با ${personName} — ${outcome}`,
        type: direction,
        date: todayFa,
        time: nowTimeFa,
        durationMinutes: Number(durationMinutes) || 5,
        isDone: true,
        needsDescription: true,
        description: notes.trim() ? `${outcome}\n${notes.trim()}` : outcome,
        owner: currentUserName || 'مدیر سیستم',
        personName,
        personMobile: personMobile.trim() || contactObj?.mobile || undefined,
        companyName: contactObj?.companyName || dealObj?.companyName || undefined,
        contactId: contactObj?.id,
        dealId: dealObj?.id,
        dealTitle: dealObj?.title,
      });

      // 2. If follow-up reminder is checked, schedule the open follow-up activity
      if (scheduleFollowUp && followUpTitle.trim()) {
        await crmApi.createActivity({
          title: `${followUpTitle.trim()} (${personName})`,
          type: 'call',
          date: followUpDate.trim() || todayFa,
          time: followUpTime,
          durationMinutes: 10,
          isDone: false,
          needsDescription: Boolean(notes.trim()),
          description: notes.trim() || `پیگیری خودکار پس از تماس: ${outcome}`,
          owner: currentUserName || 'مدیر سیستم',
          personName,
          personMobile: personMobile.trim() || contactObj?.mobile || undefined,
          companyName: contactObj?.companyName || dealObj?.companyName || undefined,
          contactId: contactObj?.id,
          dealId: dealObj?.id,
          dealTitle: dealObj?.title,
          hasReminder: true,
        });
      }

      await onSaved();
      onShowToast?.(
        scheduleFollowUp
          ? 'تماس تلفنی ثبت شد و یادآور پیگیری بعدی در تقویم فعالیت‌ها قرار گرفت.'
          : 'تماس تلفنی و نتیجه مذاکره با موفقیت ثبت شد.',
        'success'
      );
      onClose();
    } catch (err: any) {
      onShowToast?.(err?.message || 'خطا در ثبت تماس تلفنی', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      dir="rtl"
    >
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden text-right">
        <div className="px-5 py-3.5 bg-[#1c2841] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PhoneOutgoing className="w-4 h-4 text-teal-400" />
            <h3 className="text-sm font-bold">ثبت سریع تماس تلفنی و نتیجه مذاکره</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-300 hover:text-white p-1 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs max-h-[85vh] overflow-y-auto">
          {/* Call Direction */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection('call')}
              className={`py-2.5 px-3 rounded-lg border font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                direction === 'call'
                  ? 'bg-teal-50 border-[#009688] text-teal-900'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <PhoneOutgoing className="w-4 h-4 text-[#009688]" />
              <span>تماس خروجی با مشتری</span>
            </button>
            <button
              type="button"
              onClick={() => setDirection('incoming_call')}
              className={`py-2.5 px-3 rounded-lg border font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                direction === 'incoming_call'
                  ? 'bg-blue-50 border-blue-600 text-blue-900'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <PhoneIncoming className="w-4 h-4 text-blue-600" />
              <span>تماس ورودی از مشتری</span>
            </button>
          </div>

          {/* Select Customer or Enter Name */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-slate-400" />
                <span>انتخاب از مشتریان ثبت‌شده</span>
              </label>
              <select
                value={selectedContactId}
                onChange={(e) => handleSelectContact(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-800 focus:outline-none focus:border-[#009688]"
              >
                <option value="">-- انتخاب مشتری یا تایپ دستی --</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.companyName ? `(${c.companyName})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">نام مخاطب / شماره تماس</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={customPersonName}
                  onChange={(e) => setCustomPersonName(e.target.value)}
                  placeholder="نام شخص..."
                  className="w-1/2 border border-slate-300 rounded-lg px-2.5 py-2 text-slate-800 focus:outline-none focus:border-[#009688]"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={personMobile}
                  onChange={(e) => setPersonMobile(e.target.value)}
                  placeholder="0912..."
                  className="w-1/2 border border-slate-300 rounded-lg px-2.5 py-2 text-slate-800 font-mono text-left focus:outline-none focus:border-[#009688]"
                />
              </div>
            </div>
          </div>

          {/* Link to Deal & Call Duration */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                <span>معامله مرتبط (اختیاری)</span>
              </label>
              <select
                value={selectedDealId}
                onChange={(e) => setSelectedDealId(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-800 focus:outline-none focus:border-[#009688]"
              >
                <option value="">-- بدون معامله --</option>
                {deals.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} ({d.customerName})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span>مدت مکالمه (دقیقه)</span>
              </label>
              <input
                type="number"
                min={1}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-center font-mono text-slate-800 focus:outline-none focus:border-[#009688]"
              />
            </div>
          </div>

          {/* Outcome & Detailed Notes */}
          <div>
            <label className="block font-bold text-slate-700 mb-1">نتیجه مذاکره تلفنی</label>
            <select
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-800 font-medium focus:outline-none focus:border-[#009688]"
            >
              {CALL_OUTCOMES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">خلاصه صحبت‌ها و نکات کلیدی</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="موارد مطرح‌شده در تماس، کد کالاهای درخواستی یا شرایط پرداخت..."
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:border-[#009688]"
            />
          </div>

          {/* Automatic Next Follow-Up Reminder */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={scheduleFollowUp}
                onChange={(e) => setScheduleFollowUp(e.target.checked)}
                className="rounded text-[#009688] focus:ring-[#009688]"
              />
              <BellPlus className="w-4 h-4 text-[#009688]" />
              <span className="font-bold text-slate-800">
                ثبت خودکار یادآور پیگیری بعدی در تقویم فعالیت‌ها
              </span>
            </label>

            {scheduleFollowUp && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                <div className="sm:col-span-1">
                  <label className="block text-[11px] text-slate-500 mb-1">عنوان پیگیری بعدی</label>
                  <input
                    type="text"
                    value={followUpTitle}
                    onChange={(e) => setFollowUpTitle(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1 flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    <span>تاریخ پیگیری (شمسی)</span>
                  </label>
                  <input
                    type="text"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-800 text-center"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">ساعت یادآوری</label>
                  <input
                    type="text"
                    value={followUpTime}
                    onChange={(e) => setFollowUpTime(e.target.value)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-800 text-center"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 rounded-lg bg-[#009688] hover:bg-[#007f73] disabled:opacity-50 text-white font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSaving ? 'در حال ثبت...' : 'ثبت تماس و ذخیره پیگیری'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
