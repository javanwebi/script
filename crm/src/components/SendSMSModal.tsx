import React, { useState, useMemo } from 'react';
import {
  X,
  Send,
  User,
  Phone,
  MessageSquare,
  Clock,
  Sparkles,
  Check,
  CheckCheck,
  AlertCircle,
  Copy,
  ChevronDown,
  Info,
  Smartphone,
  Calendar,
  Layers,
  Search,
  Tag,
} from 'lucide-react';
import { SMSItem, SMSLine, SMSTemplate, Deal, ContactItem } from '../types';
import { toPersianDigits, formatPersianNumber } from '../utils/persian';

interface SendSMSModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSend: (newSms: Partial<SMSItem>) => void;
  templates: SMSTemplate[];
  lines: SMSLine[];
  contacts?: ContactItem[];
  deals?: Deal[];
  initialRecipientMobile?: string;
  initialRecipientName?: string;
  initialMessage?: string;
}

export default function SendSMSModal({
  isOpen,
  onClose,
  onSend,
  templates,
  lines,
  contacts = [],
  deals = [],
  initialRecipientMobile = '',
  initialRecipientName = '',
  initialMessage = '',
}: SendSMSModalProps) {
  // Mode: single contact or multiple
  const [sendMode, setSendMode] = useState<'single' | 'multi' | 'deal'>('single');

  // Recipient fields
  const [recipientMobile, setRecipientMobile] = useState(initialRecipientMobile);
  const [recipientName, setRecipientName] = useState(initialRecipientName);
  const [selectedContactSearch, setSelectedContactSearch] = useState('');
  const [isContactDropdownOpen, setIsContactDropdownOpen] = useState(false);

  // Selected line
  const defaultLine = lines.find((l) => l.isDefault) || lines[0];
  const [selectedLineNumber, setSelectedLineNumber] = useState(defaultLine?.number || '۰۲۱۹۱۰۰۲۸۳۰');

  // Message content
  const [message, setMessage] = useState(initialMessage);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');

  // Additional options
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledDate, setScheduledDate] = useState('۱۴۰۴/۰۶/۲۵');
  const [scheduledTime, setScheduledTime] = useState('۱۰:۰۰');
  const [recordInCRM, setRecordInCRM] = useState(true);
  const [isTestSend, setIsTestSend] = useState(false);

  // Deal linking
  const [selectedDealId, setSelectedDealId] = useState<string>('');

  // Sending state feedback
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedNotification, setCopiedNotification] = useState(false);

  // Update initial fields if modal opens with pre-selected contact
  React.useEffect(() => {
    if (initialRecipientMobile) setRecipientMobile(initialRecipientMobile);
    if (initialRecipientName) setRecipientName(initialRecipientName);
    if (initialMessage) setMessage(initialMessage);
  }, [initialRecipientMobile, initialRecipientName, initialMessage]);

  // Calculate SMS parts and characters
  const charCount = message.length;
  // Standard Persian SMS: first part 70 chars, subsequent parts 67 chars each
  const partsCount = useMemo(() => {
    if (charCount === 0) return 1;
    if (charCount <= 70) return 1;
    return Math.ceil((charCount - 70) / 67) + 1;
  }, [charCount]);

  // Estimated cost (e.g. 195 Rials per part)
  const estimatedCost = partsCount * 195;

  // Filter contacts for autocomplete
  const filteredContacts = useMemo(() => {
    if (!selectedContactSearch.trim()) return contacts.slice(0, 8);
    const q = selectedContactSearch.toLowerCase();
    return contacts
      .filter((c) => c.name.toLowerCase().includes(q) || c.mobile?.includes(q))
      .slice(0, 10);
  }, [contacts, selectedContactSearch]);

  if (!isOpen) return null;

  // Insert dynamic variable at cursor position
  const handleInsertVariable = (variableTag: string) => {
    setMessage((prev) => prev + variableTag);
  };

  // Select template
  const handleSelectTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    if (!tplId) return;
    const tpl = templates.find((t) => t.id === tplId);
    if (tpl) {
      // Replace dynamic placeholders with current recipient data if present
      let replaced = tpl.message;
      if (recipientName) {
        replaced = replaced.replace(/{نام_مخاطب}/g, recipientName);
      }
      replaced = replaced.replace(/{نام_شرکت}/g, 'صنعت‌پیش (قطعه سرام)');
      replaced = replaced.replace(/{نام_مسئول}/g, 'واحد بازرگانی');
      replaced = replaced.replace(/{لینک_اختصاصی}/g, 'https://didar.me/c/pay-920');
      replaced = replaced.replace(/{کد_پیگیری}/g, 'TRK-5829');
      setMessage(replaced);
    }
  };

  // Handle final submission
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientMobile.trim() && sendMode !== 'multi') {
      alert('لطفاً شماره موبایل گیرنده را وارد نمایید.');
      return;
    }
    if (!message.trim()) {
      alert('لطفاً متن پیامک را بنویسید.');
      return;
    }

    setIsSubmitting(true);
    setTimeout(() => {
      onSend({
        recipientName: recipientName.trim() || 'مخاطب',
        recipientMobile: recipientMobile.trim(),
        senderNumber: selectedLineNumber,
        message: message.trim(),
        partsCount,
        cost: estimatedCost,
        dealId: selectedDealId || undefined,
        dealTitle: deals.find((d) => d.id === selectedDealId)?.title,
        status: isScheduled ? 'queued' : 'delivered',
        statusText: isScheduled ? 'در صف ارسال زمان‌بندی‌شده' : 'تحویل داده شده به گوشی',
        date: isScheduled ? scheduledDate : 'امروز',
        time: isScheduled ? scheduledTime : 'هم‌اکنون',
        senderUser: 'کاربر سیستم',
        batchId: `DID-SMS-${Math.floor(100000 + Math.random() * 900000)}`,
      });
      setIsSubmitting(false);
      onClose();
    }, 600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-crm-g900/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-crm-g200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden text-right"
        dir="rtl"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-crm-g100 flex items-center justify-between bg-crm-g50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-crm-brand-soft border border-crm-brand-soft flex items-center justify-center text-crm-brand-hover shadow-2xs">
              <Send className="w-5 h-5 -rotate-45" />
            </div>
            <div>
              <h2 className="text-base font-bold text-crm-g800 flex items-center gap-2">
                <span>ارسال پیامک جدید</span>
                <span className="text-xs font-normal text-crm-brand-hover bg-crm-brand-soft px-2 py-0.5 rounded-full border border-crm-brand-line">
                  سامانه پیامک دیدار
                </span>
              </h2>
              <p className="text-xs text-crm-g500 mt-0.5">
                ارسال آنی پیامک با خطوط اختصاصی، پشتیبانی از متغیرهای پویا و ثبت در پرونده مشتری
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-crm-g400 hover:text-crm-g600 hover:bg-crm-g100 rounded-lg transition-colors cursor-pointer"
            title="بستن پنجره"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body: 2 Columns (Form on Right + Live Mobile Preview on Left) */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Main Form (8 Columns) */}
          <form onSubmit={handleSubmit} className="lg:col-span-7 flex flex-col gap-4">
            {/* Mode Selector Tabs */}
            <div className="flex items-center gap-1 bg-crm-g100 p-1 rounded-xl text-xs font-medium text-crm-g600">
              <button
                type="button"
                onClick={() => setSendMode('single')}
                className={`flex-1 py-1.5 px-3 rounded-lg transition-all ${
                  sendMode === 'single'
                    ? 'bg-white text-crm-brand-hover shadow-2xs font-bold'
                    : 'hover:text-crm-g900'
                }`}
              >
                ارسال به یک مخاطب
              </button>
              <button
                type="button"
                onClick={() => setSendMode('deal')}
                className={`flex-1 py-1.5 px-3 rounded-lg transition-all ${
                  sendMode === 'deal'
                    ? 'bg-white text-crm-brand-hover shadow-2xs font-bold'
                    : 'hover:text-crm-g900'
                }`}
              >
                ارسال به معامله / سرنخ
              </button>
              <button
                type="button"
                onClick={() => setSendMode('multi')}
                className={`flex-1 py-1.5 px-3 rounded-lg transition-all ${
                  sendMode === 'multi'
                    ? 'bg-white text-crm-brand-hover shadow-2xs font-bold'
                    : 'hover:text-crm-g900'
                }`}
              >
                ارسال گروهی / چند شماره
              </button>
            </div>

            {/* Recipient Selection */}
            {sendMode === 'single' && (
              <div className="space-y-2">
                <label className="text-xs font-bold text-crm-g700 flex items-center justify-between">
                  <span>گیرنده پیامک:</span>
                  <span className="text-[11px] font-normal text-crm-g400">
                    انتخاب از مخاطبین یا درج دستی شماره
                  </span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="نام گیرنده (اختیاری)"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover focus:ring-1 focus:ring-crm-brand-hover pr-8"
                    />
                    <User className="w-4 h-4 text-crm-g400 absolute right-2.5 top-2.5" />
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="شماره موبایل (مثلا ۰۹۱۲۳۴۵۶۷۸۹)*"
                      value={recipientMobile}
                      onChange={(e) => setRecipientMobile(e.target.value)}
                      className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover focus:ring-1 focus:ring-crm-brand-hover pr-8 font-mono text-left placeholder:text-right"
                      dir="ltr"
                      required
                    />
                    <Phone className="w-4 h-4 text-crm-g400 absolute right-2.5 top-2.5" />
                  </div>
                </div>

                {/* Quick select from recent CRM contacts */}
                {contacts.length > 0 && !recipientMobile && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    <span className="text-[11px] text-crm-g400">مخاطبین اخیر:</span>
                    {contacts.slice(0, 3).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setRecipientName(c.name);
                          setRecipientMobile(c.mobile || '');
                        }}
                        className="text-[11px] bg-crm-g100 hover:bg-crm-brand-soft hover:text-crm-brand-hover text-crm-g700 px-2 py-0.5 rounded-md transition-colors border border-crm-g200/60"
                      >
                        {c.name} ({toPersianDigits(c.mobile?.slice(-4) || '')})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Deal mode selection */}
            {sendMode === 'deal' && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-crm-g700">انتخاب معامله مرتبط در کاریز:</label>
                <select
                  value={selectedDealId}
                  onChange={(e) => {
                    const dId = e.target.value;
                    setSelectedDealId(dId);
                    const matched = deals.find((d) => d.id === dId);
                    if (matched) {
                      setRecipientName(matched.customerName);
                      setRecipientMobile(matched.phone || '۰۹۱۲۳۴۵۶۷۸۹');
                    }
                  }}
                  className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white"
                >
                  <option value="">-- یک معامله را انتخاب کنید --</option>
                  {deals.map((deal) => (
                    <option key={deal.id} value={deal.id}>
                      {deal.title} ({deal.customerName}) - {deal.pipelineName || 'کاریز دیدار'}
                    </option>
                  ))}
                </select>
                {selectedDealId && (
                  <p className="text-[11px] text-crm-brand-hover bg-crm-brand-soft px-2.5 py-1 rounded-md">
                    پیامک به <strong>{recipientName}</strong> ({recipientMobile}) ارسال شده و در تاریخچه معامله ثبت می‌گردد.
                  </p>
                )}
              </div>
            )}

            {/* Multi mode selection */}
            {sendMode === 'multi' && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-crm-g700">شماره‌های همراه گیرندگان (چندگانه):</label>
                <textarea
                  rows={2}
                  placeholder="شماره‌ها را با کاما یا خط جدید جدا کنید (مثال: 09121112233, 09354445566)"
                  value={recipientMobile}
                  onChange={(e) => setRecipientMobile(e.target.value)}
                  className="w-full text-xs p-2.5 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover font-mono text-left placeholder:text-right"
                  dir="ltr"
                />
                <p className="text-[11px] text-crm-g500">
                  پیامک به صورت مجزا برای تمامی شماره‌های معتبر ارسال خواهد شد.
                </p>
              </div>
            )}

            {/* Line Selection */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-crm-g700 flex items-center justify-between">
                <span>خط اختصاصی ارسال:</span>
                <span className="text-[11px] text-crm-g500 font-normal">
                  اعتبار مانده پنل: ۳,۴۵۰ پیامک
                </span>
              </label>
              <select
                value={selectedLineNumber}
                onChange={(e) => setSelectedLineNumber(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white"
              >
                {lines.map((line) => (
                  <option key={line.id} value={line.number}>
                    {line.number} - {line.name} ({line.provider}) {line.isDefault ? '[پیش‌فرض]' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Predefined Template Selector */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-crm-g700 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-crm-brand-hover" />
                  <span>انتخاب از قالب‌های آماده دیدار:</span>
                </label>
                {selectedTemplateId && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTemplateId('');
                      setMessage('');
                    }}
                    className="text-[11px] text-crm-danger hover:underline"
                  >
                    پاک کردن
                  </button>
                )}
              </div>
              <select
                value={selectedTemplateId}
                onChange={(e) => handleSelectTemplate(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white"
              >
                <option value="">-- بدون قالب (نوشتن متن دلخواه) --</option>
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.title} ({tpl.category}) - {toPersianDigits(tpl.charactersCount)} کاراکتر
                  </option>
                ))}
              </select>
            </div>

            {/* Variables Quick Insert */}
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-crm-g500">افزودن متغیر پویا به متن:</span>
              <div className="flex flex-wrap gap-1">
                {[
                  { tag: '{نام_مخاطب}', label: 'نام مخاطب' },
                  { tag: '{نام_شرکت}', label: 'نام شرکت' },
                  { tag: '{نام_مسئول}', label: 'مسئول فروش' },
                  { tag: '{لینک_اختصاصی}', label: 'لینک پرداخت / فاکتور' },
                  { tag: '{کد_پیگیری}', label: 'کد پیگیری' },
                ].map((v) => (
                  <button
                    key={v.tag}
                    type="button"
                    onClick={() => handleInsertVariable(v.tag)}
                    className="text-[11px] bg-crm-g100 hover:bg-crm-brand-soft hover:text-crm-brand-hover text-crm-g700 px-2 py-1 rounded-md transition-colors border border-crm-g200"
                  >
                    + {v.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Message Textarea */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-crm-g700">متن پیامک:*</label>
                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <span className="bg-crm-g100 text-crm-g700 px-2 py-0.5 rounded">
                    {toPersianDigits(charCount)} کاراکتر
                  </span>
                  <span className="bg-crm-brand-soft text-crm-brand-hover font-bold px-2 py-0.5 rounded border border-crm-brand-line">
                    {toPersianDigits(partsCount)} پارت پیامک
                  </span>
                  <span className="text-crm-g500 font-sans">
                    (تخمین: {toPersianDigits(formatPersianNumber(estimatedCost))} ریال)
                  </span>
                </div>
              </div>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="متن پیامک خود را اینجا بنویسید..."
                className="w-full text-xs p-3 border border-crm-g200 rounded-xl focus:outline-none focus:border-crm-brand-hover focus:ring-1 focus:ring-crm-brand-hover leading-relaxed"
                required
              />
            </div>

            {/* Additional Options (Schedule, Record in CRM) */}
            <div className="bg-crm-g50 p-3 rounded-xl border border-crm-g200/80 space-y-2.5">
              <label className="flex items-center gap-2 text-xs text-crm-g700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={recordInCRM}
                  onChange={(e) => setRecordInCRM(e.target.checked)}
                  className="rounded text-crm-brand-hover focus:ring-crm-brand w-4 h-4 cursor-pointer"
                />
                <span className="font-semibold">ثبت خودکار این پیامک در سوابق و فعالیت‌های پرونده مخاطب</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-crm-g700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isScheduled}
                  onChange={(e) => setIsScheduled(e.target.checked)}
                  className="rounded text-crm-brand-hover focus:ring-crm-brand w-4 h-4 cursor-pointer"
                />
                <span>زمان‌بندی ارسال (ارسال در تاریخ و ساعت مشخص)</span>
              </label>

              {isScheduled && (
                <div className="grid grid-cols-2 gap-2 pt-1 pr-6 animate-in fade-in duration-150">
                  <div>
                    <span className="text-[11px] text-crm-g500 block mb-1">تاریخ ارسال شمسی:</span>
                    <input
                      type="text"
                      value={scheduledDate}
                      onChange={(e) => setScheduledDate(e.target.value)}
                      className="w-full text-xs px-2.5 py-1.5 bg-white border border-crm-g200 rounded-lg text-center font-mono"
                    />
                  </div>
                  <div>
                    <span className="text-[11px] text-crm-g500 block mb-1">ساعت ارسال:</span>
                    <input
                      type="time"
                      value={scheduledTime}
                      onChange={(e) => setScheduledTime(e.target.value)}
                      className="w-full text-xs px-2.5 py-1.5 bg-white border border-crm-g200 rounded-lg text-center font-mono"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-crm-g100">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-crm-g600 hover:bg-crm-g100 rounded-xl transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-6 py-2 text-xs font-bold text-white bg-crm-brand-hover hover:bg-crm-brand-hover disabled:opacity-50 rounded-xl shadow-xs hover:shadow-sm transition-all flex items-center gap-2 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>در حال ارسال پیامک...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4 -rotate-45" />
                    <span>{isScheduled ? 'ثبت در صف ارسال زمان‌بندی' : 'ارسال فوری پیامک'}</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Phone Preview Column (5 Columns) */}
          <div className="lg:col-span-5 flex flex-col items-center justify-center p-2">
            <div className="w-full max-w-[280px] bg-crm-g900 rounded-[36px] p-3 shadow-2xl border-4 border-crm-g800 flex flex-col relative text-crm-g100 select-none">
              {/* Phone Speaker & Camera Notch */}
              <div className="h-5 flex items-center justify-center gap-2 mb-1">
                <div className="w-12 h-1 bg-crm-g700 rounded-full" />
                <div className="w-2.5 h-2.5 bg-crm-g800 rounded-full" />
              </div>

              {/* Phone Screen Screen Container */}
              <div className="bg-[#f0f2f5] text-crm-g800 rounded-[28px] overflow-hidden flex flex-col h-[400px] border border-crm-g700">
                {/* Status Bar */}
                <div className="bg-crm-g200/90 text-crm-g600 text-[10px] px-3 py-1 flex items-center justify-between font-mono">
                  <span>۱۴:۳۲</span>
                  <div className="flex items-center gap-1">
                    <span>IR-MCI</span>
                    <span>📶</span>
                    <span>🔋</span>
                  </div>
                </div>

                {/* SMS App Header */}
                <div className="bg-white border-b border-crm-g200 px-3 py-2 flex items-center gap-2 shadow-2xs">
                  <div className="w-7 h-7 rounded-full bg-crm-brand-hover text-white flex items-center justify-center text-xs font-bold">
                    {recipientName ? recipientName[0] : 'د'}
                  </div>
                  <div className="overflow-hidden">
                    <div className="text-[11px] font-bold text-crm-g800 truncate">
                      {recipientName || 'دیدار CRM'}
                    </div>
                    <div className="text-[9px] text-crm-g400 font-mono" dir="ltr">
                      {selectedLineNumber}
                    </div>
                  </div>
                </div>

                {/* Message Bubble Area */}
                <div className="flex-1 p-3 overflow-y-auto flex flex-col justify-end gap-2 bg-[#e5ddd5]/30">
                  <div className="text-center my-1">
                    <span className="text-[9px] bg-crm-g200/80 text-crm-g600 px-2 py-0.5 rounded-full font-mono">
                      امروز ۱۴:۳۲
                    </span>
                  </div>

                  {/* Message Bubble */}
                  <div className="max-w-[92%] self-start bg-white text-crm-g800 text-[11px] rounded-2xl rounded-tr-xs p-2.5 shadow-2xs border border-crm-g200/60 leading-relaxed relative">
                    <div className="whitespace-pre-wrap break-words">
                      {message || 'پیش‌نمایش متن پیامک در این قسمت نمایش داده می‌شود...'}
                    </div>
                    <div className="flex items-center justify-end gap-1 mt-1 text-[9px] text-crm-g400 font-mono">
                      <span>۱۴:۳۲</span>
                      <CheckCheck className="w-3 h-3 text-crm-brand-hover" />
                    </div>
                  </div>
                </div>

                {/* Fake Input Bar */}
                <div className="bg-white border-t border-crm-g200 px-2 py-1.5 flex items-center gap-2 text-[10px] text-crm-g400">
                  <div className="flex-1 bg-crm-g100 rounded-full px-3 py-1 text-crm-g400">
                    پاسخ به پیامک...
                  </div>
                  <Send className="w-3.5 h-3.5 text-crm-brand-hover -rotate-45" />
                </div>
              </div>

              {/* Bottom Home Indicator */}
              <div className="h-4 flex items-center justify-center pt-1">
                <div className="w-20 h-1 bg-crm-g600 rounded-full" />
              </div>
            </div>
            <p className="text-[11px] text-crm-g400 text-center mt-2 flex items-center gap-1">
              <Smartphone className="w-3.5 h-3.5" />
              <span>پیش‌نمایش زنده در گوشی دریافت‌کننده</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
