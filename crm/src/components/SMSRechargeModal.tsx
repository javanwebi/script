import React, { useState } from 'react';
import { X, CreditCard, Check, Sparkles, ShieldCheck, Zap, ArrowLeft } from 'lucide-react';
import { toPersianDigits, formatPersianNumber } from '../utils/persian';

interface SMSRechargeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccessRecharge: (smsCount: number, amountRials: number) => void;
  currentCredit: number;
}

interface PackageOption {
  id: string;
  smsCount: number;
  costPerSms: number; // in Rials
  discountPercent: number;
  isPopular?: boolean;
}

const PACKAGES: PackageOption[] = [
  { id: 'pkg-1', smsCount: 1000, costPerSms: 220, discountPercent: 0 },
  { id: 'pkg-2', smsCount: 2500, costPerSms: 205, discountPercent: 7, isPopular: true },
  { id: 'pkg-3', smsCount: 5000, costPerSms: 195, discountPercent: 12 },
  { id: 'pkg-4', smsCount: 10000, costPerSms: 180, discountPercent: 18 },
];

export default function SMSRechargeModal({
  isOpen,
  onClose,
  onSuccessRecharge,
  currentCredit,
}: SMSRechargeModalProps) {
  const [selectedPkgId, setSelectedPkgId] = useState<string>('pkg-2');
  const [paymentGateway, setPaymentGateway] = useState<'saman' | 'mellat' | 'zarinpal'>('saman');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  if (!isOpen) return null;

  const selectedPkg = PACKAGES.find((p) => p.id === selectedPkgId) || PACKAGES[1];
  const subtotalRials = selectedPkg.smsCount * selectedPkg.costPerSms;
  const vatRials = Math.round(subtotalRials * 0.1); // 10% VAT
  const totalRials = subtotalRials + vatRials;
  const totalTomans = Math.round(totalRials / 10);

  const handlePay = () => {
    setIsProcessing(true);
    setTimeout(() => {
      setIsProcessing(false);
      setIsSuccess(true);
      setTimeout(() => {
        onSuccessRecharge(selectedPkg.smsCount, totalRials);
        setIsSuccess(false);
        onClose();
      }, 1200);
    }, 1000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-crm-g900/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-crm-g200 w-full max-w-xl overflow-hidden flex flex-col text-right"
        dir="rtl"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-crm-g100 flex items-center justify-between bg-crm-g50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-crm-brand-soft border border-crm-brand-soft flex items-center justify-center text-crm-brand-hover shadow-2xs">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-crm-g800 flex items-center gap-2">
                <span>افزایش اعتبار و شارژ پنل پیامک</span>
                <span className="text-[11px] bg-crm-brand-soft text-crm-brand-hover px-2 py-0.5 rounded-full border border-crm-brand-line font-normal">
                  دیدار CRM
                </span>
              </h3>
              <p className="text-xs text-crm-g500 mt-0.5">
                مانده اعتبار فعلی شما:{' '}
                <strong className="text-crm-g700 font-mono">
                  {toPersianDigits(formatPersianNumber(currentCredit))}
                </strong>{' '}
                پیامک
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

        {/* Content */}
        <div className="p-6 space-y-5 text-xs text-crm-g700 overflow-y-auto">
          {isSuccess ? (
            <div className="py-10 flex flex-col items-center justify-center text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-crm-success-soft text-crm-success flex items-center justify-center shadow-inner animate-bounce">
                <Check className="w-8 h-8" />
              </div>
              <h4 className="text-base font-bold text-crm-g900">پرداخت با موفقیت انجام شد</h4>
              <p className="text-xs text-crm-g500 max-w-sm">
                تعداد{' '}
                <strong className="text-crm-success">
                  {toPersianDigits(formatPersianNumber(selectedPkg.smsCount))}
                </strong>{' '}
                پیامک به اعتبار پنل شما افزوده شد. فاکتور رسمی صادر گردید.
              </p>
            </div>
          ) : (
            <>
              {/* Package Selection */}
              <div className="space-y-2">
                <label className="font-bold text-crm-g800 block">
                  ۱. بسته پیامکی مورد نظر را انتخاب نمایید:
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {PACKAGES.map((pkg) => {
                    const isSelected = selectedPkgId === pkg.id;
                    const pkgTomans = Math.round((pkg.smsCount * pkg.costPerSms) / 10);
                    return (
                      <div
                        key={pkg.id}
                        onClick={() => setSelectedPkgId(pkg.id)}
                        className={`p-3 rounded-xl border-2 transition-all cursor-pointer relative flex flex-col justify-between ${
                          isSelected
                            ? 'border-crm-brand-hover bg-crm-brand-soft/50 shadow-2xs'
                            : 'border-crm-g200 hover:border-crm-g300 bg-white'
                        }`}
                      >
                        {pkg.isPopular && (
                          <span className="absolute -top-2.5 right-2 bg-crm-warning text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full shadow-2xs">
                            پیشنهاد ویژه
                          </span>
                        )}
                        <div>
                          <div className="font-bold text-crm-g900 font-mono text-sm">
                            {toPersianDigits(formatPersianNumber(pkg.smsCount))}
                          </div>
                          <div className="text-[10px] text-crm-g500 mt-0.5">پیامک فارسی</div>
                        </div>

                        <div className="mt-3 pt-2 border-t border-crm-g100">
                          <div className="font-bold text-crm-brand-hover text-[11px]">
                            {toPersianDigits(formatPersianNumber(pkgTomans))}
                            <span className="text-[9px] font-normal text-crm-g500 mr-1">تومان</span>
                          </div>
                          {pkg.discountPercent > 0 && (
                            <span className="text-[9px] text-crm-success font-medium">
                              %{toPersianDigits(pkg.discountPercent)} تخفیف
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Payment Gateway */}
              <div className="space-y-2">
                <label className="font-bold text-crm-g800 block">۲. درگاه پرداخت بانکی:</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'saman', name: 'درگاه سامان کیش (SEP)' },
                    { id: 'mellat', name: 'درگاه به‌پرداخت ملت' },
                    { id: 'zarinpal', name: 'زرین‌پال (ZarinPal)' },
                  ].map((gw) => (
                    <label
                      key={gw.id}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition-colors ${
                        paymentGateway === gw.id
                          ? 'border-crm-brand-hover bg-crm-brand-soft/40 font-bold text-crm-brand-hover'
                          : 'border-crm-g200 hover:bg-crm-g50 text-crm-g700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="gateway"
                        checked={paymentGateway === gw.id}
                        onChange={() => setPaymentGateway(gw.id as any)}
                        className="text-crm-brand-hover focus:ring-crm-brand-hover"
                      />
                      <span className="text-[11px]">{gw.name}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Invoice Breakdown */}
              <div className="bg-crm-g50 p-4 rounded-xl border border-crm-g200/90 space-y-2">
                <div className="flex items-center justify-between text-crm-g600">
                  <span>مبلغ بسته ({toPersianDigits(formatPersianNumber(selectedPkg.smsCount))} پیامک):</span>
                  <span className="font-mono">{toPersianDigits(formatPersianNumber(subtotalRials))} ریال</span>
                </div>
                <div className="flex items-center justify-between text-crm-g600">
                  <span>مالیات بر ارزش افزوده و عوارض (۱۰٪):</span>
                  <span className="font-mono">{toPersianDigits(formatPersianNumber(vatRials))} ریال</span>
                </div>
                <div className="pt-2 border-t border-crm-g200 flex items-center justify-between text-crm-g900 font-bold text-sm">
                  <span>مبلغ کل قابل پرداخت:</span>
                  <div className="text-left">
                    <span className="text-crm-brand-hover text-base font-mono">
                      {toPersianDigits(formatPersianNumber(totalTomans))}
                    </span>
                    <span className="text-xs font-normal text-crm-g500 mr-1">تومان</span>
                    <div className="text-[10px] text-crm-g400 font-mono font-normal">
                      ({toPersianDigits(formatPersianNumber(totalRials))} ریال)
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        {!isSuccess && (
          <div className="px-6 py-4 bg-crm-g50 border-t border-crm-g100 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-crm-g400 text-[11px]">
              <ShieldCheck className="w-4 h-4 text-crm-success" />
              <span>پرداخت امن با پروتکل شاپرک و ضمانت فعال‌سازی آنی</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-crm-g600 hover:bg-crm-g200 rounded-xl transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handlePay}
                disabled={isProcessing}
                className="px-6 py-2 text-xs font-bold text-white bg-crm-brand-hover hover:bg-crm-brand-hover disabled:opacity-50 rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer"
              >
                {isProcessing ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>در حال اتصال به بانک...</span>
                  </>
                ) : (
                  <>
                    <span>پرداخت آنلاین و شارژ آنی</span>
                    <ArrowLeft className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
