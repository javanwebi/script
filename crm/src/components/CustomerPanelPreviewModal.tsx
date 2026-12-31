import { useEffect, useState } from 'react';
import {
  X,
  Printer,
  CheckCircle2,
  ShoppingCart,
  CreditCard,
  Banknote,
  FileCheck2,
  ShieldCheck,
  Loader2,
  Globe,
  AlertCircle,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { ContactItem, PaymentMethodType, ProformaItem, SellerProfile } from '../types';
import { formatExactPersianDateTime, formatPersianNumber, toPersianDigits } from '../utils/persian';
import { crmApi } from '../services/crmApi';
import OfficialProformaDocument from './OfficialProformaDocument';

interface CustomerPanelPreviewModalProps {
  proforma: ProformaItem;
  seller: SellerProfile;
  contact?: ContactItem;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

const METHOD_META: Record<
  PaymentMethodType,
  { label: string; desc: string; icon: typeof Banknote }
> = {
  cash: {
    label: 'پرداخت نقدی / درگاه بانکی',
    desc: 'تسویه آنلاین از طریق درگاه بانکی یا واریز نقدی',
    icon: Banknote,
  },
  credit: {
    label: 'خرید اعتباری (حساب دفتری)',
    desc: 'کسر از سقف اعتبار تعریف‌شده برای مشتری در CRM',
    icon: CreditCard,
  },
  check: {
    label: 'پرداخت چکی (صیادی)',
    desc: 'ثبت مشخصات چک مطابق سقف و سررسید مجاز در CRM',
    icon: FileCheck2,
  },
};

export default function CustomerPanelPreviewModal({
  proforma,
  seller,
  contact,
  onClose,
  onUpdated,
  onShowToast,
}: CustomerPanelPreviewModalProps) {
  const [activeView, setActiveView] = useState<'document' | 'cart'>(
    proforma.status === 'customer_approved' ? 'cart' : 'document'
  );
  const configuredMethods = (contact?.paymentProfile?.allowedMethods ?? proforma.allowedPaymentMethods ?? []) as PaymentMethodType[];
  const allowedMethods: PaymentMethodType[] = [...new Set<PaymentMethodType>([...configuredMethods, 'cash'])];

  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodType | undefined>(
    proforma.selectedPaymentMethod && allowedMethods.includes(proforma.selectedPaymentMethod)
      ? proforma.selectedPaymentMethod
      : undefined
  );
  useEffect(() => {
    setSelectedMethod(
      proforma.selectedPaymentMethod && allowedMethods.includes(proforma.selectedPaymentMethod)
        ? proforma.selectedPaymentMethod
        : undefined
    );
  }, [proforma.id, proforma.selectedPaymentMethod]);

  const [paymentRef, setPaymentRef] = useState('');
  const [decisionNote, setDecisionNote] = useState('');
  const [showRevisionInput, setShowRevisionInput] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const remainingCredit = contact?.paymentProfile
    ? Math.max(0, (contact.paymentProfile.creditLimit || 0) - (contact.paymentProfile.creditUsed || 0))
    : 0;

  const isAlreadyPaidOrFinal =
    proforma.status === 'payment_completed' || proforma.status === 'final_invoice_issued';
  const isFinalIssued = proforma.status === 'final_invoice_issued';

  const handlePrint = () => {
    window.print();
  };

  const handleApproveProforma = async () => {
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await crmApi.customerProformaAction(proforma.id, 'approve');
      await onUpdated();
      setActiveView('cart');
      onShowToast('پیش‌فاکتور توسط مشتری تایید شد و کالاها با قیمت مصوب وارد سبد خرید سایت شدند.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در تایید پیش‌فاکتور');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCustomerDecision = async (action: 'revise' | 'reject') => {
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await crmApi.customerProformaAction(proforma.id, action, decisionNote.trim() || undefined);
      await onUpdated();
      setShowRevisionInput(false);
      setDecisionNote('');
      onShowToast(
        action === 'revise'
          ? 'درخواست اصلاح پیش‌فاکتور ثبت شد و کارشناس فروش برای بازنگری قیمت مطلع گردید.'
          : 'رد پیش‌فاکتور توسط مشتری در پرونده ثبت شد.'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در ثبت تصمیم مشتری');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCompletePayment = async () => {
    setErrorMsg(null);
    if (!selectedMethod || !allowedMethods.includes(selectedMethod)) {
      setErrorMsg('روش پرداخت مجاز برای این مشتری ثبت نشده است؛ برای ثبت شرایط با کارشناس فروش تماس بگیرید.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await crmApi.confirmProformaPayment(proforma.id, {
        paymentMethod: selectedMethod,
        paymentReference: paymentRef.trim() || undefined,
        paidAmount: proforma.payableAmount,
      });
      await onUpdated();
      onShowToast(
        res.message || 'پرداخت ثبت شد و به CRM برگشت؛ اکنون می‌توانید فاکتور نهایی را صادر کنید.'
      );
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'خطا در ثبت پرداخت');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-crm-g900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      dir="rtl"
    >
      <div className="bg-white w-full max-w-6xl max-h-[92vh] rounded-lg border border-crm-g200 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Simulated Website Panel Header */}
        <div className="px-5 py-3.5 bg-[#2E2F33] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Globe className="w-5 h-5 text-crm-brand shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold truncate">
                  شبیه‌ساز داخلی قرارداد پنل مشتری (sanatpish.com Contract Preview)
                </h2>
                <span className="text-[10px] px-2 py-0.5 rounded bg-crm-g700 text-crm-brand-line shrink-0">
                  تست داخلی CRM
                </span>
              </div>
              <p className="text-[11px] text-crm-g300 truncate">
                خریدار: {proforma.buyer.companyName || proforma.buyer.name} · پیش‌فاکتور شماره{' '}
                {toPersianDigits(proforma.proformaSerial)} · نسخه پیش‌فاکتور بدون مهر
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-crm-g800 rounded-md">
              <button
                type="button"
                onClick={() => setActiveView('document')}
                className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors ${
                  activeView === 'document'
                    ? 'bg-crm-brand-hover text-white'
                    : 'text-crm-g300 hover:text-white'
                }`}
              >
                {isFinalIssued ? 'فاکتور نهایی' : 'پیش‌فاکتور و دانلود'}
              </button>
              <button
                type="button"
                onClick={() => setActiveView('cart')}
                className={`px-3 py-1 text-xs font-medium rounded whitespace-nowrap cursor-pointer transition-colors flex items-center gap-1.5 ${
                  activeView === 'cart'
                    ? 'bg-crm-brand-hover text-white'
                    : 'text-crm-g300 hover:text-white'
                }`}
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                سبد خرید و پرداخت
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-crm-g300 hover:text-white hover:bg-crm-g700 cursor-pointer"
              aria-label="بستن پیش‌نمایش"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {errorMsg && (
          <div className="mx-5 mt-3 px-4 py-2.5 bg-crm-danger-soft border border-crm-danger-soft text-crm-danger rounded-md text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 bg-[#F6F6F7]">
          {activeView === 'document' ? (
            <div className="space-y-4">
              {/* Customer Action Bar */}
              <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-crm-g900">
                      {isFinalIssued
                        ? `فاکتور فروش نهایی شماره ${toPersianDigits(proforma.finalInvoiceSerial || proforma.proformaSerial)}`
                        : `پیش‌فاکتور شماره ${toPersianDigits(proforma.proformaSerial)} — آماده مشاهده، دانلود و تصمیم مشتری`}
                    </div>
                    <div className="text-[11px] text-crm-g600 tabular-nums">
                      مبلغ قابل پرداخت:{' '}
                      <span className="font-bold text-crm-g900">
                        {formatPersianNumber(proforma.payableAmount)}{' '}
                        {proforma.currency === 'TOMAN' ? 'تومان' : 'ریال'}
                      </span>{' '}
                      · اعتبار تا {formatExactPersianDateTime(proforma.priceValidityDate) || toPersianDigits(proforma.validUntilJalali)} ·{' '}
                      {isFinalIssued
                        ? proforma.includeStampOnFinalInvoice
                          ? 'فاکتور نهایی دارای مهر فروشنده'
                          : 'فاکتور نهایی بدون مهر'
                        : 'پیش‌فاکتور همواره بدون مهر است'}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handlePrint}
                      className="px-3.5 py-2 text-xs font-semibold text-crm-g700 bg-white border border-crm-g300 rounded-md hover:bg-crm-g50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Printer className="w-4 h-4" />
                      {isFinalIssued ? 'دانلود / چاپ فاکتور نهایی' : 'دانلود PDF پیش‌فاکتور (بدون مهر)'}
                    </button>

                    {!isAlreadyPaidOrFinal && proforma.status !== 'customer_approved' && (
                      <>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => setShowRevisionInput((v) => !v)}
                          className="px-3 py-2 text-xs font-semibold text-crm-warning bg-crm-warning-soft border border-crm-warning rounded-md hover:bg-crm-warning-soft disabled:opacity-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          درخواست اصلاح
                        </button>

                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleCustomerDecision('reject')}
                          className="px-3 py-2 text-xs font-semibold text-crm-danger bg-crm-danger-soft border border-crm-danger-soft rounded-md hover:bg-crm-danger-soft disabled:opacity-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          رد
                        </button>

                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={handleApproveProforma}
                          className="px-4 py-2 text-xs font-semibold text-white bg-crm-brand-hover rounded-md hover:bg-crm-brand-hover disabled:opacity-50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          {isSubmitting ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          تایید پیش‌فاکتور و انتقال به سبد خرید
                        </button>
                      </>
                    )}

                    {proforma.status === 'customer_approved' && (
                      <button
                        type="button"
                        onClick={() => setActiveView('cart')}
                        className="px-4 py-2 text-xs font-semibold text-white bg-crm-brand-hover rounded-md hover:bg-crm-brand-hover flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <ShoppingCart className="w-4 h-4" />
                        ادامه و پرداخت در سبد خرید
                      </button>
                    )}
                  </div>
                </div>

                {showRevisionInput && !isAlreadyPaidOrFinal && (
                  <div className="pt-3 border-t border-crm-g100 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={decisionNote}
                      onChange={(e) => setDecisionNote(e.target.value)}
                      placeholder="توضیحات درخواست اصلاح مشتری (مثلاً: تغییر تعداد یا درخواست تخفیف ردیف دوم)..."
                      className="flex-1 min-w-[240px] px-3 py-1.5 text-xs border border-crm-warning rounded-md focus:outline-none focus:border-crm-warning"
                    />
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleCustomerDecision('revise')}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-crm-warning hover:bg-crm-warning rounded-md cursor-pointer disabled:opacity-50"
                    >
                      ثبت درخواست اصلاح در CRM
                    </button>
                  </div>
                )}
              </div>

              {/* Official Document Sheet */}
              <OfficialProformaDocument
                proforma={proforma}
                seller={seller}
                mode={isFinalIssued ? 'final_invoice' : 'proforma'}
                includeStamp={isFinalIssued && proforma.includeStampOnFinalInvoice}
                printable={true}
              />
            </div>
          ) : (
            /* Tab 2: Simulated Website Cart & Payment Method Gate */
            <div className="max-w-4xl mx-auto space-y-4">
              {proforma.status !== 'customer_approved' && !isAlreadyPaidOrFinal ? (
                <div className="bg-white border border-crm-g200 rounded-lg p-8 text-center space-y-3">
                  <ShoppingCart className="w-10 h-10 text-crm-g300 mx-auto" />
                  <h3 className="text-sm font-bold text-crm-g800">
                    سبد خرید هنوز از این پیش‌فاکتور پر نشده است
                  </h3>
                  <p className="text-xs text-crm-g500 max-w-md mx-auto">
                    مشتری ابتدا باید قیمت‌ها و پیش‌فاکتور بدون مهر را مشاهده و تایید کند تا اقلام با
                    قیمت مصوب و قفل‌شده وارد سبد خرید پنل سایت شوند.
                  </p>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleApproveProforma}
                    className="px-5 py-2.5 text-xs font-semibold text-white bg-crm-brand-hover rounded-md hover:bg-crm-brand-hover cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    تایید پیش‌فاکتور و افزودن به سبد خرید
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Cart Items */}
                  <div className="lg:col-span-7 bg-white border border-crm-g200 rounded-lg overflow-hidden">
                    <div className="px-4 py-3 border-b border-crm-g200 flex items-center justify-between">
                      <div className="font-bold text-xs text-crm-g900">
                        اقلام سبد خرید (مبتنی بر پیش‌فاکتور #{toPersianDigits(proforma.proformaSerial)})
                      </div>
                      <span className="text-[11px] text-crm-brand-hover font-medium">
                        قیمت مصوب و قفل‌شده
                      </span>
                    </div>

                    <div className="divide-y divide-crm-g100">
                      {proforma.items.map((item) => (
                        <div
                          key={item.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-crm-g900 truncate">{item.title}</div>
                            <div className="text-[11px] text-crm-g500 tabular-nums mt-0.5">
                              کد کالا: {toPersianDigits(item.accountingCode || item.sku || '—')} ·{' '}
                              {formatPersianNumber(item.quantity)} {item.unit} ×{' '}
                              {formatPersianNumber(item.unitPrice)}
                            </div>
                          </div>
                          <div className="font-bold text-crm-g900 tabular-nums shrink-0">
                            {formatPersianNumber(item.totalPrice)}{' '}
                            <span className="text-[10px] font-normal text-crm-g500">
                              {proforma.currency === 'TOMAN' ? 'تومان' : 'ریال'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="px-4 py-3 bg-crm-g50 border-t border-crm-g200 space-y-1.5 text-xs tabular-nums">
                      <div className="flex justify-between text-crm-g600">
                        <span>جمع اقلام</span>
                        <span>{formatPersianNumber(proforma.subtotal)}</span>
                      </div>
                      {proforma.additions > 0 && (
                        <div className="flex justify-between text-crm-g600">
                          <span>اضافات</span>
                          <span>{formatPersianNumber(proforma.additions)}</span>
                        </div>
                      )}
                      {proforma.discount > 0 && (
                        <div className="flex justify-between text-crm-success">
                          <span>تخفیف</span>
                          <span>-{formatPersianNumber(proforma.discount)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-crm-g600">
                        <span>
                          مالیات و عوارض ({toPersianDigits(proforma.taxEnabled ? proforma.taxPercent : 0)}٪)
                        </span>
                        <span>{formatPersianNumber(proforma.taxAmount)}</span>
                      </div>
                      <div className="flex justify-between font-extrabold text-crm-g950 pt-2 border-t border-crm-g200 text-sm">
                        <span>مبلغ نهایی قابل پرداخت</span>
                        <span>
                          {formatPersianNumber(proforma.payableAmount)}{' '}
                          {proforma.currency === 'TOMAN' ? 'تومان' : 'ریال'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Payment Method Selection strictly from CRM profile */}
                  <div className="lg:col-span-5 bg-white border border-crm-g200 rounded-lg p-4 space-y-4">
                    <div>
                      <h3 className="text-xs font-bold text-crm-g900 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-crm-brand-hover" />
                        روش‌های پرداخت مجاز این مشتری (از CRM)
                      </h3>
                      <p className="text-[11px] text-crm-g500 mt-1">
                        فقط روش‌هایی که در پروفایل CRM برای این مشتری فعال کرده‌اید در سبد خرید سایت
                        قابل انتخاب هستند.
                      </p>
                    </div>

                    {!allowedMethods.length && (
                      <p className="rounded-md border border-crm-warning-soft bg-crm-warning-soft px-3 py-2 text-[11px] font-medium text-crm-warning">
                        روش پرداخت مجاز برای این مشتری ثبت نشده است؛ امکان ثبت پرداخت از این پیش‌نمایش وجود ندارد.
                      </p>
                    )}
                    <div className="space-y-2">
                      {(['cash', 'credit', 'check'] as PaymentMethodType[]).map((method) => {
                        const isAllowed = allowedMethods.includes(method);
                        const meta = METHOD_META[method];
                        const Icon = meta.icon;
                        const isSelected = selectedMethod === method;
                        return (
                          <button
                            key={method}
                            type="button"
                            disabled={!isAllowed || isAlreadyPaidOrFinal}
                            onClick={() => setSelectedMethod(method)}
                            className={`w-full text-right p-3 rounded-md border transition-colors flex items-start gap-2.5 ${
                              !isAllowed
                                ? 'bg-crm-g50 border-crm-g200 opacity-50 cursor-not-allowed'
                                : isSelected
                                  ? 'bg-crm-brand-soft/70 border-crm-brand-hover cursor-pointer'
                                  : 'bg-white border-crm-g200 hover:border-crm-g300 cursor-pointer'
                            }`}
                          >
                            <Icon
                              className={`w-4 h-4 mt-0.5 shrink-0 ${
                                isSelected && isAllowed ? 'text-crm-brand-hover' : 'text-crm-g400'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-crm-g900">{meta.label}</span>
                                <span className="text-[10px] text-crm-g500">
                                  {isAllowed ? 'مجاز' : 'غیرفعال در CRM'}
                                </span>
                              </div>
                              <div className="text-[11px] text-crm-g500 mt-0.5">{meta.desc}</div>

                              {isAllowed && method === 'credit' && contact?.paymentProfile && (
                                <div className="text-[10.5px] text-crm-brand-hover mt-1 tabular-nums">
                                  مانده اعتبار: {formatPersianNumber(remainingCredit)} · سررسید:{' '}
                                  {toPersianDigits(contact.paymentProfile.creditTermDays || 0)} روز
                                </div>
                              )}
                              {isAllowed && method === 'check' && contact?.paymentProfile && (
                                <div className="text-[10.5px] text-crm-warning mt-1 tabular-nums">
                                  سقف چک: {formatPersianNumber(contact.paymentProfile.checkLimit || 0)} ·
                                  حداکثر {toPersianDigits(contact.paymentProfile.checkMaxDays || 0)} روز
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {!isAlreadyPaidOrFinal ? (
                      <div className="space-y-3 pt-2 border-t border-crm-g100">
                        <div>
                          <label className="block text-[11px] font-medium text-crm-g700 mb-1">
                            کد پیگیری بانکی / شناسه صیادی چک (اختیاری)
                          </label>
                          <input
                            type="text"
                            value={paymentRef}
                            onChange={(e) => setPaymentRef(e.target.value)}
                            placeholder="مثلاً: SHP-948271 یا شناسه چک صیادی"
                            className="w-full px-3 py-2 text-xs border border-crm-g300 rounded-md focus:outline-none focus:border-crm-brand-hover"
                          />
                        </div>

                        <button
                          type="button"
                          disabled={isSubmitting || !selectedMethod}
                          onClick={handleCompletePayment}
                          className="w-full py-2.5 px-4 text-xs font-bold text-white bg-crm-brand-hover rounded-md hover:bg-crm-brand-hover disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                        >
                          {isSubmitting ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          تکمیل پرداخت و ارسال سفارش به CRM جهت صدور فاکتور
                        </button>
                      </div>
                    ) : (
                      <div className="p-3 bg-crm-success-soft border border-crm-success-soft rounded-md text-xs text-crm-success">
                        پرداخت این سفارش ثبت شده است (کد پیگیری:{' '}
                        <span className="font-bold">{proforma.paymentReference || '—'}</span>).
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
