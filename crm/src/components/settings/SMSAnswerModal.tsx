import { useState, useEffect, FormEvent } from 'react';
import { X, Hash, Sparkles } from 'lucide-react';
import { SMSTemplate } from './types';

interface SMSAnswerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (template: SMSTemplate) => void;
  initialData?: SMSTemplate | null;
}

export default function SMSAnswerModal({
  isOpen,
  onClose,
  onSave,
  initialData,
}: SMSAnswerModalProps) {
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('پیامک های آماده');
  const [smsBody, setSmsBody] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  const [activeVariableTarget, setActiveVariableTarget] = useState<'sms' | 'email' | null>(null);

  useEffect(() => {
    if (initialData) {
      setTitle(initialData.title);
      setTopic(initialData.topic || 'پیامک های آماده');
      setSmsBody(initialData.smsBody);
      setEmailSubject(initialData.emailSubject || '');
      setEmailBody(initialData.emailBody || '');
    } else {
      setTitle('');
      setTopic('پیامک های آماده');
      setSmsBody('');
      setEmailSubject('');
      setEmailBody('');
    }
  }, [initialData, isOpen]);

  if (!isOpen) return null;

  const handleInsertVariable = (variable: string) => {
    if (activeVariableTarget === 'sms') {
      setSmsBody((prev) => prev + variable);
    } else if (activeVariableTarget === 'email') {
      setEmailBody((prev) => prev + variable);
    }
    setActiveVariableTarget(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !smsBody.trim()) {
      alert('لطفاً عنوان و متن پیامک را وارد کنید.');
      return;
    }

    onSave({
      id: initialData?.id || `tpl-${Date.now()}`,
      title: title.trim(),
      topic,
      smsBody: smsBody.trim(),
      emailSubject: emailSubject.trim(),
      emailBody: emailBody.trim(),
      createdAt: initialData?.createdAt || '۱۴۰۵/۰۶/۲۴',
    });

    onClose();
  };

  const variables = [
    { label: 'نام مخاطب', tag: ' {نام_مخاطب} ' },
    { label: 'نام شرکت', tag: ' {نام_شرکت} ' },
    { label: 'عنوان معامله', tag: ' {عنوان_معامله} ' },
    { label: 'نام مسئول معامله', tag: ' {نام_مسئول} ' },
    { label: 'لینک اختصاصی', tag: ' {لینک} ' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs font-sans text-right select-none"
      dir="rtl"
    >
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-bold text-slate-800 text-sm">پیامک های آماده</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 transition-colors p-1 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          {/* Title */}
          <div className="space-y-1">
            <label className="block text-slate-700 font-medium">عنوان</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:border-[#009688] text-slate-800"
              placeholder="مثال: پیامک خوش‌آمدگویی یا پاسخ آماده"
              required
            />
          </div>

          {/* Topic / Type Dropdown */}
          <div className="space-y-1">
            <label className="block text-slate-700 font-medium">موضوع را انتخاب کنید</label>
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:border-[#009688] text-slate-800 bg-white cursor-pointer"
            >
              <option value="پیامک های آماده">پیامک های آماده</option>
              <option value="پاسخ های آماده">پاسخ های آماده</option>
              <option value="پیامک خوش‌آمدگویی">پیامک خوش‌آمدگویی</option>
              <option value="پیامک یادآوری پیگیری">پیامک یادآوری پیگیری</option>
              <option value="اطلاع‌رسانی تغییر مرحله">اطلاع‌رسانی تغییر مرحله</option>
            </select>
          </div>

          {/* SMS Body */}
          <div className="space-y-1 relative">
            <label className="block text-slate-700 font-medium">متن خود را اینجا بنویسید</label>
            <div className="relative border border-slate-300 rounded-md focus-within:border-[#009688]">
              <textarea
                value={smsBody}
                onChange={(e) => setSmsBody(e.target.value)}
                rows={4}
                className="w-full px-3 py-2 rounded-md focus:outline-none text-slate-800 resize-none pb-7"
                placeholder="متن خود را اینجا بنویسید..."
                required
              />

              {/* Variable inserter icon [#] at bottom left */}
              <div className="absolute bottom-1.5 left-2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setActiveVariableTarget(activeVariableTarget === 'sms' ? null : 'sms')
                  }
                  className="p-1 rounded text-slate-400 hover:text-[#009688] hover:bg-slate-100 transition-colors cursor-pointer text-xs font-mono font-bold"
                  title="درج متغیر هوشمند"
                >
                  [#]
                </button>
              </div>
            </div>

            {/* Variable insertion dropdown for SMS */}
            {activeVariableTarget === 'sms' && (
              <div className="absolute left-2 bottom-10 bg-white border border-slate-200 rounded-lg shadow-xl p-2 z-20 w-48 space-y-1">
                <div className="text-[10px] text-slate-400 font-bold px-1 mb-1">
                  انتخاب متغیر هوشمند:
                </div>
                {variables.map((v) => (
                  <button
                    key={v.tag}
                    type="button"
                    onClick={() => handleInsertVariable(v.tag)}
                    className="w-full text-right px-2 py-1 hover:bg-teal-50 hover:text-[#009688] rounded text-xs transition-colors"
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Email Subject */}
          <div className="space-y-1 pt-1">
            <label className="block text-slate-700 font-medium">عنوان ایمیل</label>
            <input
              type="text"
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:border-[#009688] text-slate-800"
              placeholder="موضوع ایمیل (اختیاری)"
            />
          </div>

          {/* Email Body */}
          <div className="space-y-1 relative">
            <label className="block text-slate-700 font-medium">متن ایمیل</label>
            <div className="relative border border-slate-300 rounded-md focus-within:border-[#009688]">
              <textarea
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                rows={3}
                className="w-full px-3 py-2 rounded-md focus:outline-none text-slate-800 resize-none pb-7"
                placeholder="متن ایمیل خود را اینجا بنویسید..."
              />

              {/* Variable inserter icon [#] at bottom left */}
              <div className="absolute bottom-1.5 left-2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setActiveVariableTarget(activeVariableTarget === 'email' ? null : 'email')
                  }
                  className="p-1 rounded text-slate-400 hover:text-[#009688] hover:bg-slate-100 transition-colors cursor-pointer text-xs font-mono font-bold"
                  title="درج متغیر هوشمند"
                >
                  [#]
                </button>
              </div>
            </div>

            {/* Variable insertion dropdown for Email */}
            {activeVariableTarget === 'email' && (
              <div className="absolute left-2 bottom-10 bg-white border border-slate-200 rounded-lg shadow-xl p-2 z-20 w-48 space-y-1">
                <div className="text-[10px] text-slate-400 font-bold px-1 mb-1">
                  انتخاب متغیر هوشمند:
                </div>
                {variables.map((v) => (
                  <button
                    key={v.tag}
                    type="button"
                    onClick={() => handleInsertVariable(v.tag)}
                    className="w-full text-right px-2 py-1 hover:bg-teal-50 hover:text-[#009688] rounded text-xs transition-colors"
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Footer Action Buttons matching Image 2 */}
          <div className="flex items-center pt-3 border-t border-slate-100">
            <button
              type="submit"
              className="flex-1 bg-[#009688] hover:bg-[#00796b] text-white py-2.5 rounded-r-md font-bold transition-colors cursor-pointer text-center text-sm"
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
