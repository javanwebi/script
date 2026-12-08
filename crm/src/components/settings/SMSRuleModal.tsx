import { useState, useEffect, FormEvent } from 'react';
import { X } from 'lucide-react';
import { SMSRule } from './types';

interface SMSRuleModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (rule: SMSRule) => void;
  initialData?: SMSRule | null;
}

export default function SMSRuleModal({
  isOpen,
  onClose,
  onSave,
  initialData,
}: SMSRuleModalProps) {
  const [title, setTitle] = useState('');
  const [allNumbers, setAllNumbers] = useState(false);
  const [selectedNumber, setSelectedNumber] = useState('(SMS.IR) 30002108034040');
  const [allIncoming, setAllIncoming] = useState(false);
  const [matchType, setMatchType] = useState<'contains' | 'exact' | 'startsWith'>('contains');
  const [textPattern, setTextPattern] = useState('');
  const [prefixFilter, setPrefixFilter] = useState('');
  const [mustBeInPhonebook, setMustBeInPhonebook] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState('');

  // Actions
  const [addSender, setAddSender] = useState(true);
  const [autoReply, setAutoReply] = useState(false);
  const [autoReplyText, setAutoReplyText] = useState('');
  const [forwardSMS, setForwardSMS] = useState(false);
  const [forwardNumber, setForwardNumber] = useState('');
  const [callWebhook, setCallWebhook] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [saveEmailFromSMS, setSaveEmailFromSMS] = useState(false);

  useEffect(() => {
    if (initialData) {
      setTitle(initialData.title);
      setAllNumbers(initialData.allNumbers);
      setSelectedNumber(initialData.selectedNumber);
      setAllIncoming(initialData.allIncoming);
      setMatchType(initialData.matchType);
      setTextPattern(initialData.textPattern);
      setPrefixFilter(initialData.prefixFilter || '');
      setMustBeInPhonebook(initialData.mustBeInPhonebook);
      setSelectedGroup(initialData.selectedGroup || '');

      setAddSender(initialData.actions.addSender);
      setAutoReply(initialData.actions.autoReply);
      setAutoReplyText(initialData.actions.autoReplyText || '');
      setForwardSMS(initialData.actions.forwardSMS);
      setForwardNumber(initialData.actions.forwardNumber || '');
      setCallWebhook(initialData.actions.callWebhook);
      setWebhookUrl(initialData.actions.webhookUrl || '');
      setSaveEmailFromSMS(initialData.actions.saveEmailFromSMS);
    } else {
      setTitle('');
      setAllNumbers(false);
      setSelectedNumber('(SMS.IR) 30002108034040');
      setAllIncoming(false);
      setMatchType('contains');
      setTextPattern('');
      setPrefixFilter('');
      setMustBeInPhonebook(false);
      setSelectedGroup('');

      setAddSender(true);
      setAutoReply(false);
      setAutoReplyText('');
      setForwardSMS(false);
      setForwardNumber('');
      setCallWebhook(false);
      setWebhookUrl('');
      setSaveEmailFromSMS(false);
    }
  }, [initialData, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      alert('لطفاً عنوان قانون را وارد کنید.');
      return;
    }

    onSave({
      id: initialData?.id || `rule-${Date.now()}`,
      title: title.trim(),
      allNumbers,
      selectedNumber,
      allIncoming,
      matchType,
      textPattern: textPattern.trim(),
      prefixFilter: prefixFilter.trim(),
      mustBeInPhonebook,
      selectedGroup,
      actions: {
        addSender,
        autoReply,
        autoReplyText: autoReplyText.trim(),
        forwardSMS,
        forwardNumber: forwardNumber.trim(),
        callWebhook,
        webhookUrl: webhookUrl.trim(),
        saveEmailFromSMS,
      },
      isActive: initialData ? initialData.isActive : true,
    });

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs font-sans text-right select-none overflow-y-auto"
      dir="rtl"
    >
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-6">
        {/* Header */}
        <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-bold text-slate-800 text-sm">قوانین پیامکی</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 transition-colors p-1 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Content */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          {/* Title */}
          <div className="space-y-1">
            <label className="block text-slate-700 font-medium">عنوان</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:border-[#009688] text-slate-800"
              placeholder="مثال: پاسخ خودکار به مشتریان کاریز لطیفان"
              required
            />
          </div>

          {/* Section: شرایط قوانین (in Cyan/Blue as in screenshot) */}
          <div className="pt-2">
            <h4 className="text-[#0288d1] font-bold text-xs mb-3">شرایط قوانین</h4>

            {/* Line / Number Selection */}
            <div className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-100">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={allNumbers}
                  onChange={(e) => setAllNumbers(e.target.checked)}
                  className="rounded text-[#009688] w-4 h-4 cursor-pointer"
                />
                <span>همه شماره</span>
              </label>

              <select
                value={selectedNumber}
                onChange={(e) => setSelectedNumber(e.target.value)}
                disabled={allNumbers}
                className="px-2.5 py-1.5 border border-slate-300 rounded text-slate-800 bg-white text-xs disabled:bg-slate-100 disabled:text-slate-400 cursor-pointer min-w-[200px]"
              >
                <option value="(SMS.IR) 30002108034040">(SMS.IR) 30002108034040</option>
                <option value="(نوتیف پیامک) 5000104080">(نوتیف پیامک) 5000104080</option>
                <option value="(ملی پیامک) 10008822">(ملی پیامک) 10008822</option>
              </select>
            </div>

            {/* All incoming SMS checkbox */}
            <div className="py-2 border-b border-slate-100">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={allIncoming}
                  onChange={(e) => setAllIncoming(e.target.checked)}
                  className="rounded text-[#009688] w-4 h-4 cursor-pointer"
                />
                <span>همه پیامک های ورودی</span>
              </label>
            </div>

            {/* Text Condition */}
            {!allIncoming && (
              <div className="space-y-2 py-2 border-b border-slate-100">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-700">متن پیامک</span>
                  <select
                    value={matchType}
                    onChange={(e) => setMatchType(e.target.value as any)}
                    className="px-2 py-1 border border-slate-300 rounded text-xs text-slate-700 bg-white"
                  >
                    <option value="contains">شامل متن</option>
                    <option value="startsWith">شروع با</option>
                    <option value="exact">دقیقاً برابر با</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={textPattern}
                  onChange={(e) => setTextPattern(e.target.value)}
                  placeholder="کلمه کلیدی یا عبارت مورد نظر (مثال: لطیفان، ۱، خرید)"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded text-slate-800 focus:outline-none focus:border-[#009688]"
                />
              </div>
            )}

            {/* Prefix filter */}
            <div className="space-y-1 py-2 border-b border-slate-100">
              <label className="block text-slate-700">پیش شماره: 913, 912</label>
              <input
                type="text"
                value={prefixFilter}
                onChange={(e) => setPrefixFilter(e.target.value)}
                placeholder="پیش شماره‌های مجاز را با کاما جدا کنید"
                className="w-full px-3 py-1.5 border border-slate-300 rounded text-slate-800 focus:outline-none focus:border-[#009688]"
              />
            </div>

            {/* In Phonebook */}
            <div className="py-2 border-b border-slate-100">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={mustBeInPhonebook}
                  onChange={(e) => setMustBeInPhonebook(e.target.checked)}
                  className="rounded text-[#009688] w-4 h-4 cursor-pointer"
                />
                <span>ارسال کننده حتما در دفترچه تلفن باشد</span>
              </label>
            </div>

            {/* Group Selection */}
            <div className="py-2 border-b border-slate-100">
              <select
                value={selectedGroup}
                onChange={(e) => setSelectedGroup(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded text-slate-700 bg-white cursor-pointer"
              >
                <option value="">انتخاب گروه بندی...</option>
                <option value="مشتریان کارت لطیفان">مشتریان کارت لطیفان</option>
                <option value="سرنخ‌های پیامکی">سرنخ‌های پیامکی</option>
                <option value="مشتریان وفادار">مشتریان وفادار</option>
                <option value="متقاضیان پنل">متقاضیان پنل</option>
              </select>
            </div>

            {/* Action Checkboxes */}
            <div className="space-y-2.5 pt-3">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={addSender}
                  onChange={(e) => setAddSender(e.target.checked)}
                  className="rounded text-[#009688] w-4 h-4 cursor-pointer"
                />
                <span>افزودن فرستنده</span>
              </label>

              <div className="space-y-1">
                <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={autoReply}
                    onChange={(e) => setAutoReply(e.target.checked)}
                    className="rounded text-[#009688] w-4 h-4 cursor-pointer"
                  />
                  <span>پاسخ دهی اتوماتیک</span>
                </label>
                {autoReply && (
                  <textarea
                    value={autoReplyText}
                    onChange={(e) => setAutoReplyText(e.target.value)}
                    rows={2}
                    placeholder="متن پاسخ خودکار پیامکی..."
                    className="w-full mt-1 p-2 border border-slate-300 rounded text-xs focus:outline-none focus:border-[#009688]"
                  />
                )}
              </div>

              <div className="space-y-1">
                <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={forwardSMS}
                    onChange={(e) => setForwardSMS(e.target.checked)}
                    className="rounded text-[#009688] w-4 h-4 cursor-pointer"
                  />
                  <span>forward پیامک ورودی</span>
                </label>
                {forwardSMS && (
                  <input
                    type="text"
                    value={forwardNumber}
                    onChange={(e) => setForwardNumber(e.target.value)}
                    placeholder="شماره موبایل جهت فوروارد پیامک (مثال: 09121112233)"
                    className="w-full mt-1 p-2 border border-slate-300 rounded text-xs focus:outline-none focus:border-[#009688]"
                  />
                )}
              </div>

              <div className="space-y-1">
                <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={callWebhook}
                    onChange={(e) => setCallWebhook(e.target.checked)}
                    className="rounded text-[#009688] w-4 h-4 cursor-pointer"
                  />
                  <span>فراخوانی یک آدرس</span>
                </label>
                {callWebhook && (
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://example.com/api/webhook"
                    className="w-full mt-1 p-2 border border-slate-300 rounded text-xs text-left font-mono focus:outline-none focus:border-[#009688]"
                    dir="ltr"
                  />
                )}
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={saveEmailFromSMS}
                  onChange={(e) => setSaveEmailFromSMS(e.target.checked)}
                  className="rounded text-[#009688] w-4 h-4 cursor-pointer"
                />
                <span>ذخیره ایمیل از متن پیامک در پرونده فرستنده</span>
              </label>
            </div>
          </div>

          {/* Action buttons matching Image 3: ذخیره (Blue) and انصراف (Gray) */}
          <div className="flex items-center pt-3 border-t border-slate-100">
            <button
              type="submit"
              className="flex-1 bg-[#0288d1] hover:bg-[#0277bd] text-white py-2.5 rounded-r-md font-bold transition-colors cursor-pointer text-center text-sm"
            >
              ذخیره
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 bg-[#64748b] hover:bg-[#475569] text-white py-2.5 rounded-l-md font-bold transition-colors cursor-pointer text-center text-sm"
            >
              انصراف
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
