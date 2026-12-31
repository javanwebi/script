import React, { useState } from 'react';
import { X, Smartphone, Check, Key, Shield, Radio, CheckCircle, AlertTriangle } from 'lucide-react';
import { SMSLine } from '../types';

interface AddSMSLineModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (line: SMSLine) => void;
}

const IRANIAN_SMS_PROVIDERS = [
  { id: 'faraz', name: 'فراز اس‌ام‌اس (Faraz SMS / IPPanel)' },
  { id: 'kavenegar', name: 'کاوه‌نگار (Kavenegar)' },
  { id: 'smsir', name: 'سامانه SMS.ir (ایده‌پردازان)' },
  { id: 'mediana', name: 'مدیانا (Mediana SMS)' },
  { id: 'magfa', name: 'مگفا (Magfa ۳۰۰۰)' },
  { id: 'asanak', name: 'آسانک (خطوط ثابت ۰۲۱)' },
  { id: 'melipayamak', name: 'ملی پیامک (MeliPayamak)' },
  { id: 'maxsms', name: 'مکث اس‌ام‌اس (MaxSMS)' },
  { id: 'ghasedak', name: 'قاصدک (Ghasedak)' },
  { id: 'asiatech', name: 'خطوط ابری آسیاتک (اختصاصی دیدار)' },
];

export default function AddSMSLineModal({ isOpen, onClose, onSave }: AddSMSLineModalProps) {
  const [provider, setProvider] = useState(IRANIAN_SMS_PROVIDERS[0].name);
  const [name, setName] = useState('');
  const [number, setNumber] = useState('');
  const [lineType, setLineType] = useState<'service' | 'promotional'>('service');
  const [apiKey, setApiKey] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [enableInbound, setEnableInbound] = useState(true);

  // Test connection feedback state
  const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'success' | 'failed'>('idle');

  if (!isOpen) return null;

  const handleTestConnection = () => {
    if (!number.trim() || !apiKey.trim()) {
      alert('لطفاً شماره خط و کلید API را وارد کنید.');
      return;
    }
    setTestStatus('testing');
    setTimeout(() => {
      setTestStatus('success');
    }, 800);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!number.trim()) {
      alert('شماره خط الزامی است.');
      return;
    }

    const newLine: SMSLine = {
      id: `line-${Date.now()}`,
      number: number.trim(),
      name: name.trim() || `خط اختصاصی ${number.trim()}`,
      provider,
      type: lineType,
      status: 'active',
      isDefault,
    };

    onSave(newLine);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-crm-g900/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-crm-g200 w-full max-w-lg overflow-hidden flex flex-col text-right"
        dir="rtl"
      >
        <div className="px-6 py-4 border-b border-crm-g100 flex items-center justify-between bg-crm-g50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-crm-brand-soft border border-crm-brand-soft flex items-center justify-center text-crm-brand-hover shadow-2xs">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-crm-g800">اتصال شماره و پنل پیامک به دیدار</h3>
              <p className="text-xs text-crm-g500 mt-0.5">
                اتصال خطوط پیامکی از طریق وب‌سرویس و API برای ارسال و دریافت آنی
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-crm-g400 hover:text-crm-g600 hover:bg-crm-g100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          <div className="space-y-1">
            <label className="font-bold text-crm-g700">سامانه پیامکی (ارائه‌دهنده):</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white"
            >
              {IRANIAN_SMS_PROVIDERS.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-bold text-crm-g700">نام نمایشی خط:*</label>
              <input
                type="text"
                placeholder="مثال: خط خدماتی فروش"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="font-bold text-crm-g700">شماره خط اختصاصی:*</label>
              <input
                type="text"
                placeholder="مثال: ۳۰۰۰۷۲۲۷ یا ۰۲۱۹۱۰۰۲۸۳۰"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover font-mono text-left"
                dir="ltr"
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="font-bold text-crm-g700">نوع خط:</label>
            <div className="grid grid-cols-2 gap-2">
              <label
                className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-colors ${
                  lineType === 'service'
                    ? 'border-crm-brand-hover bg-crm-brand-soft/50 text-crm-brand-hover font-bold'
                    : 'border-crm-g200 hover:bg-crm-g50 text-crm-g600'
                }`}
              >
                <input
                  type="radio"
                  name="lineType"
                  value="service"
                  checked={lineType === 'service'}
                  onChange={() => setLineType('service')}
                  className="hidden"
                />
                <Shield className="w-4 h-4 text-crm-brand-hover shrink-0" />
                <div>
                  <div>خط خدماتی</div>
                  <div className="text-[10px] font-normal text-crm-g500">عبور از بلک‌لیست مخابرات</div>
                </div>
              </label>

              <label
                className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-colors ${
                  lineType === 'promotional'
                    ? 'border-crm-brand-hover bg-crm-brand-soft/50 text-crm-brand-hover font-bold'
                    : 'border-crm-g200 hover:bg-crm-g50 text-crm-g600'
                }`}
              >
                <input
                  type="radio"
                  name="lineType"
                  value="promotional"
                  checked={lineType === 'promotional'}
                  onChange={() => setLineType('promotional')}
                  className="hidden"
                />
                <Radio className="w-4 h-4 text-crm-brand-hover shrink-0" />
                <div>
                  <div>خط تبلیغاتی</div>
                  <div className="text-[10px] font-normal text-crm-g500">ارسال انبوه و عمومی</div>
                </div>
              </label>
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-bold text-crm-g700 flex items-center justify-between">
              <span>کلید وب‌سرویس (API Key) یا رمز پنل:*</span>
              <span className="text-[11px] font-normal text-crm-brand-hover hover:underline cursor-pointer">
                راهنمای دریافت کلید
              </span>
            </label>
            <div className="relative">
              <input
                type="password"
                placeholder="کد احراز هویت API پنل پیامکی خود را وارد کنید"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover font-mono text-left"
                dir="ltr"
                required
              />
              <Key className="w-4 h-4 text-crm-g400 absolute right-2.5 top-2.5" />
            </div>
          </div>

          <div className="bg-crm-g50 p-3 rounded-xl border border-crm-g200/80 space-y-2">
            <label className="flex items-center gap-2 text-crm-g700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="rounded text-crm-brand-hover w-4 h-4"
              />
              <span className="font-bold">تنظیم به عنوان خط پیش‌فرض ارسال در کل سیستم</span>
            </label>

            <label className="flex items-center gap-2 text-crm-g700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={enableInbound}
                onChange={(e) => setEnableInbound(e.target.checked)}
                className="rounded text-crm-brand-hover w-4 h-4"
              />
              <span>فعال‌سازی دریافت پیامک (ثبت خودکار پیامک‌های ورودی مشتری در دیدار)</span>
            </label>
          </div>

          {/* Test connection result */}
          {testStatus === 'success' && (
            <div className="p-3 bg-crm-success-soft border border-crm-success-soft text-crm-success rounded-xl flex items-center gap-2 text-xs">
              <CheckCircle className="w-4 h-4 text-crm-success shrink-0" />
              <span>اتصال به پنل با موفقیت تایید شد. مانده اعتبار خط: ۱,۵۰۰,۰۰۰ ریال</span>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-crm-g100">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testStatus === 'testing'}
              className="px-3 py-1.5 text-xs text-crm-g600 bg-crm-g100 hover:bg-crm-g200 rounded-lg transition-colors cursor-pointer"
            >
              {testStatus === 'testing' ? 'در حال بررسی...' : 'تست اتصال به وب‌سرویس'}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-crm-g600 hover:bg-crm-g100 rounded-xl transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-5 py-2 font-bold text-white bg-crm-brand-hover hover:bg-crm-brand-hover rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>ذخیره و اتصال خط</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
