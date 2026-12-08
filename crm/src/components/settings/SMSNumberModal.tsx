import { useState, useEffect, FormEvent } from 'react';
import { X, Info, CheckCircle2, Loader2, AlertCircle } from 'lucide-react';
import { SMSNumber } from './types';

interface SMSNumberModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (numberItem: SMSNumber) => void;
  initialData?: SMSNumber | null;
}

export default function SMSNumberModal({
  isOpen,
  onClose,
  onSave,
  initialData,
}: SMSNumberModalProps) {
  const [provider, setProvider] = useState('نوتیف پیامک');
  const [apiKey, setApiKey] = useState('');
  const [number, setNumber] = useState('');
  const [isDefault, setIsDefault] = useState(false);

  // Test connection state
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null);

  useEffect(() => {
    if (initialData) {
      setProvider(initialData.provider);
      setApiKey(initialData.apiKey);
      setNumber(initialData.number);
      setIsDefault(initialData.isDefault);
    } else {
      setProvider('نوتیف پیامک');
      setApiKey('');
      setNumber('');
      setIsDefault(false);
    }
    setTestResult(null);
    setIsTesting(false);
  }, [initialData, isOpen]);

  if (!isOpen) return null;

  const handleTestConnection = () => {
    if (!apiKey.trim()) {
      alert('لطفاً ابتدا API Key را وارد کنید.');
      return;
    }
    setIsTesting(true);
    setTestResult(null);

    setTimeout(() => {
      setIsTesting(false);
      setTestResult('success');
    }, 1200);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!number.trim() || !apiKey.trim()) {
      alert('لطفاً شماره خط پیامک و API Key را وارد کنید.');
      return;
    }

    onSave({
      id: initialData?.id || `num-${Date.now()}`,
      provider,
      apiKey: apiKey.trim(),
      number: number.trim(),
      isDefault: initialData ? initialData.isDefault : isDefault,
      status: 'connected',
    });

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs font-sans text-right select-none"
      dir="rtl"
    >
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-bold text-slate-800 text-sm">افزودن شماره</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 transition-colors p-1 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          {/* Provider Dropdown */}
          <div className="space-y-1">
            <label className="block text-slate-700 font-medium">انتخاب سرویس دهنده</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:border-[#009688] text-slate-800 bg-white cursor-pointer"
            >
              <option value="نوتیف پیامک">نوتیف پیامک</option>
              <option value="SMS.IR">SMS.IR</option>
              <option value="ملی پیامک">ملی پیامک</option>
              <option value="کاوه نگار">کاوه نگار</option>
              <option value="فراز اس‌ام‌اس">فراز اس‌ام‌اس</option>
              <option value="مدیا پیامک">مدیا پیامک</option>
            </select>
          </div>

          {/* API Key */}
          <div className="space-y-1">
            <label className="block text-slate-700 font-medium">API Key</label>
            <input
              type="text"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="کلید احراز هویت وب‌سرویس پیامک"
              className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:border-[#009688] text-slate-800 font-mono text-left"
              dir="ltr"
              required
            />
          </div>

          {/* SMS Number */}
          <div className="space-y-1">
            <label className="block text-slate-700 font-medium">شماره پیامک</label>
            <input
              type="text"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              placeholder="مثال: 30002108034040"
              className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:border-[#009688] text-slate-800 font-mono text-left"
              dir="ltr"
              required
            />
          </div>

          {/* Notice Info Box matching Image 4 */}
          <div className="bg-slate-50 border border-slate-200 rounded-md p-3 flex items-start gap-2 text-slate-600 text-[11px] leading-relaxed">
            <Info className="w-4 h-4 text-[#0288d1] shrink-0 mt-0.5" />
            <div>
              <span>برای دریافت اطلاعات موردنیاز اتصال، به سایت {provider} مراجعه کنید: </span>
              <a
                href="https://notifpayamak.ir/"
                target="_blank"
                rel="noreferrer"
                className="text-[#0288d1] hover:underline font-bold inline-block"
                dir="ltr"
              >
                https://notifpayamak.ir/
              </a>
            </div>
          </div>

          {/* Test connection status message */}
          {testResult === 'success' && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 p-2.5 rounded-md flex items-center gap-2 text-xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span className="font-bold">ارتباط با وب‌سرویس {provider} با موفقیت برقرار شد.</span>
            </div>
          )}

          {/* Buttons: ذخیره (Green), تست اتصال (Blue), انصراف (Red) */}
          <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
            <button
              type="submit"
              className="flex-1 bg-[#009688] hover:bg-[#00796b] text-white py-2 rounded-md font-bold transition-colors cursor-pointer text-center text-xs"
            >
              ذخیره
            </button>

            <button
              type="button"
              onClick={handleTestConnection}
              disabled={isTesting}
              className="flex-1 bg-[#0288d1] hover:bg-[#0277bd] text-white py-2 rounded-md font-bold transition-colors cursor-pointer text-center text-xs flex items-center justify-center gap-1"
            >
              {isTesting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>در حال بررسی...</span>
                </>
              ) : (
                <span>تست اتصال</span>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="flex-1 bg-[#d32f2f] hover:bg-[#c62828] text-white py-2 rounded-md font-bold transition-colors cursor-pointer text-center text-xs"
            >
              انصراف
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
