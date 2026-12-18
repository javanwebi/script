import { Check } from 'lucide-react';
import { ProformaItem, SellerProfile } from '../types';
import { formatExactPersianDateTime, formatPersianNumber, numberToPersianWords, toPersianDigits } from '../utils/persian';

interface OfficialProformaDocumentProps {
  proforma: ProformaItem;
  seller: SellerProfile;
  mode: 'proforma' | 'final_invoice';
  /** Only honored when mode === 'final_invoice'. Proforma is ALWAYS stamp-free! */
  includeStamp?: boolean;
  printable?: boolean;
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'نقدی',
  credit: 'اعتباری',
  check: 'چکی',
};

export default function OfficialProformaDocument({
  proforma,
  seller,
  mode,
  includeStamp = false,
  printable = true,
}: OfficialProformaDocumentProps) {
  const isFinal = mode === 'final_invoice';
  // Enforce hard business rule: Proforma NEVER displays a stamp
  const shouldRenderStamp = isFinal && Boolean(includeStamp);
  const serialNumber = isFinal
    ? proforma.finalInvoiceSerial || proforma.proformaSerial
    : proforma.proformaSerial;

  const allowedMethods = proforma.allowedPaymentMethods || [];
  const isCashSelected =
    proforma.selectedPaymentMethod === 'cash' ||
    (!proforma.selectedPaymentMethod && allowedMethods.length === 1 && allowedMethods[0] === 'cash');
  const isNonCashSelected =
    proforma.selectedPaymentMethod === 'credit' ||
    proforma.selectedPaymentMethod === 'check' ||
    (!proforma.selectedPaymentMethod && allowedMethods.length > 0 && !allowedMethods.includes('cash'));

  const allowedMethodsText = allowedMethods.length > 0
    ? allowedMethods.map((m) => PAYMENT_METHOD_LABELS[m] || m).join(' / ')
    : 'روش مجاز در پرونده ثبت نشده است';

  const minRows = Math.max(proforma.items.length, 4);
  const paddedRows = Array.from({ length: minRows }, (_, idx) => proforma.items[idx] || null);

  return (
    <div
      dir="rtl"
      className={`${
        printable ? 'printable-official-invoice' : ''
      } bg-white text-slate-950 w-full mx-auto select-text`}
      style={{ fontFamily: "'Vazirmatn', Tahoma, sans-serif" }}
    >
      <div className="p-5 sm:p-7 bg-white border border-slate-300 rounded-md print:border-none print:p-0">
        {/* Top Header Row */}
        <div className="grid grid-cols-12 items-center pb-3">
          <div className="col-span-3 flex items-center gap-2.5 text-[11px] text-slate-600 leading-5">
            {seller.logoImageDataUrl && (
              <img
                src={seller.logoImageDataUrl}
                alt={seller.name || 'لوگوی فروشنده'}
                referrerPolicy="no-referrer"
                className="max-h-12 max-w-[90px] object-contain shrink-0"
              />
            )}
            <div>
              {proforma.externalInquiryId ? (
                <div>کد استعلام سایت: {toPersianDigits(proforma.externalInquiryId)}</div>
              ) : null}
              {!isFinal && (
                <div className="text-[10px] text-slate-500 mt-0.5">نسخه بدون مهر (صرفاً جهت استعلام و تایید)</div>
              )}
            </div>
          </div>

          <div className="col-span-6 text-center">
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-950 tracking-tight">
              {isFinal ? 'فاکتور فروش کالا و خدمات' : 'پیش فاکتور فروش کالا و خدمات'}
            </h1>
            <div className="text-xs font-bold text-slate-700 mt-0.5">{seller.name || 'قطعه سرام'}</div>
          </div>

          <div className="col-span-3 text-[11px] leading-6 text-slate-900 space-y-0.5 tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-700">شماره سریال :</span>
              <span className="font-bold">{toPersianDigits(serialNumber)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-700">تاریخ :</span>
              <span>{toPersianDigits(proforma.issueDateJalali)}</span>
            </div>
            {!isFinal && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700">تاریخ اعتبار :</span>
                <span>{formatExactPersianDateTime(proforma.priceValidityDate) || toPersianDigits(proforma.validUntilJalali)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Main Official Bordered Frame */}
        <div className="border-[1.5px] border-slate-900 text-[11px] leading-5">
          {/* Section 1: Seller Information (مشخصات فروشنده) */}
          <div className="bg-slate-200/90 border-b border-slate-900 text-center py-1 font-bold text-slate-900">
            مشخصات فروشنده
          </div>
          <div className="grid grid-cols-12 gap-y-1.5 gap-x-3 px-3 py-2 border-b border-slate-900">
            <div className="col-span-4 flex items-baseline gap-1.5">
              <span className="font-semibold text-slate-700 shrink-0">نام فروشنده :</span>
              <span className="font-bold text-slate-950">{seller.name || 'قطعه سرام'}</span>
            </div>
            <div className="col-span-4 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-slate-700 shrink-0">شماره اقتصادی :</span>
              <span>{toPersianDigits(seller.economicCode || '—')}</span>
            </div>
            <div className="col-span-4 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-slate-700 shrink-0">شماره ثبت / شماره ملی :</span>
              <span>{toPersianDigits(seller.registrationOrNationalNo || '—')}</span>
            </div>

            <div className="col-span-4 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-slate-700 shrink-0">شناسه ملی :</span>
              <span>{toPersianDigits(seller.nationalId || '—')}</span>
            </div>
            <div className="col-span-4 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-slate-700 shrink-0">کد پستی :</span>
              <span>{toPersianDigits(seller.postalCode || '—')}</span>
            </div>
            <div className="col-span-4 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-slate-700 shrink-0">فکس :</span>
              <span>{toPersianDigits(seller.fax || '—')}</span>
            </div>

            <div className="col-span-8 flex items-baseline gap-1.5">
              <span className="font-semibold text-slate-700 shrink-0">نشانی :</span>
              <span>{toPersianDigits(seller.address || '—')}</span>
            </div>
            <div className="col-span-4 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-slate-700 shrink-0">تلفن :</span>
              <span dir="ltr" className="inline-block">
                {toPersianDigits(seller.phone || '—')}
              </span>
            </div>
          </div>

          {/* Section 2: Buyer Information (مشخصات خریدار) */}
          <div className="bg-slate-200/90 border-b border-slate-900 text-center py-1 font-bold text-slate-900">
            مشخصات خریدار
          </div>
          <div className="grid grid-cols-12 gap-y-1.5 gap-x-3 px-3 py-2 border-b border-slate-900">
            <div className="col-span-4 flex items-baseline gap-1.5">
              <span className="font-semibold text-slate-700 shrink-0">نام خریدار :</span>
              <span className="font-bold text-slate-950">
                {proforma.buyer.companyName
                  ? `${proforma.buyer.companyName}${
                      proforma.buyer.name && proforma.buyer.name !== proforma.buyer.companyName
                        ? ` (${proforma.buyer.name})`
                        : ''
                    }`
                  : proforma.buyer.name || '—'}
              </span>
            </div>
            <div className="col-span-4 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-slate-700 shrink-0">شماره اقتصادی :</span>
              <span>{toPersianDigits(proforma.buyer.economicCode || '—')}</span>
            </div>
            <div className="col-span-4 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-slate-700 shrink-0">شماره ثبت / شماره ملی :</span>
              <span>{toPersianDigits(proforma.buyer.registrationOrNationalNo || '—')}</span>
            </div>

            <div className="col-span-6 flex items-baseline gap-1.5">
              <span className="font-semibold text-slate-700 shrink-0">نشانی :</span>
              <span>{toPersianDigits(proforma.buyer.address || '—')}</span>
            </div>
            <div className="col-span-3 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-slate-700 shrink-0">تلفن :</span>
              <span dir="ltr" className="inline-block">
                {toPersianDigits(proforma.buyer.phone || proforma.buyer.mobile || '—')}
              </span>
            </div>
            <div className="col-span-3 flex items-baseline gap-1.5 tabular-nums">
              <span className="font-semibold text-slate-700 shrink-0">کد پستی :</span>
              <span>{toPersianDigits(proforma.buyer.postalCode || '—')}</span>
            </div>
          </div>

          {/* Section 3: Line Items Table (مشخصات کالا یا خدمات مورد معامله) */}
          <div className="bg-slate-200/90 border-b border-slate-900 text-center py-1 font-bold text-slate-900">
            مشخصات کالا یا خدمات مورد معامله
          </div>

          <table className="w-full border-collapse table-fixed">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-900 text-slate-900 font-bold text-center">
                <th className="w-10 py-1.5 px-1 border-l border-slate-900">ردیف</th>
                <th className="w-24 py-1.5 px-1 border-l border-slate-900">کد کالا</th>
                <th className="py-1.5 px-2 border-l border-slate-900">شرح کالا / خدمت</th>
                <th className="w-20 py-1.5 px-1 border-l border-slate-900">تعداد / مقدار</th>
                <th className="w-16 py-1.5 px-1 border-l border-slate-900">واحد</th>
                <th className="w-32 py-1.5 px-2 border-l border-slate-900">مبلغ واحد</th>
                <th className="w-36 py-1.5 px-2">مبلغ کل</th>
              </tr>
            </thead>
            <tbody>
              {paddedRows.map((item, idx) => (
                <tr key={item ? item.id : `empty-${idx}`} className="border-b border-slate-400 h-8">
                  <td className="py-1.5 px-1 text-center border-l border-slate-900 tabular-nums">
                    {item ? toPersianDigits(idx + 1) : ''}
                  </td>
                  <td className="py-1.5 px-1 text-center border-l border-slate-900 tabular-nums font-mono text-[10.5px]">
                    {item ? (
                      <div>
                        <div>{toPersianDigits(item.accountingCode || item.sku || '—')}</div>
                        {item.vitrinCode && item.vitrinCode !== item.accountingCode && (
                          <div className="text-[9.5px] text-slate-500">ویترین: {toPersianDigits(item.vitrinCode)}</div>
                        )}
                      </div>
                    ) : (
                      ''
                    )}
                  </td>
                  <td className="py-1.5 px-2 text-right border-l border-slate-900 font-medium">
                    {item ? (
                      <div>
                        <div>{item.title}</div>
                        {(item.brand || item.size || item.model || item.technicalSpecs || (item.discountPercent ?? 0) > 0) && (
                          <div className="text-[9.5px] text-slate-600 font-normal mt-0.5 flex flex-wrap gap-x-2">
                            {item.brand && <span>برند: {item.brand}</span>}
                            {item.size && <span>سایز: {toPersianDigits(item.size)}</span>}
                            {item.model && <span>مدل: {item.model}</span>}
                            {item.technicalSpecs && <span>مشخصات: {item.technicalSpecs}</span>}
                            {(item.discountPercent ?? 0) > 0 && (
                              <span className="text-emerald-700 font-semibold">
                                تخفیف ردیف: {toPersianDigits(item.discountPercent || 0)}٪
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      ''
                    )}
                  </td>
                  <td className="py-1.5 px-1 text-center border-l border-slate-900 tabular-nums">
                    {item ? formatPersianNumber(item.quantity) : ''}
                  </td>
                  <td className="py-1.5 px-1 text-center border-l border-slate-900">
                    {item ? item.unit : ''}
                  </td>
                  <td className="py-1.5 px-2 text-left border-l border-slate-900 tabular-nums font-medium">
                    {item ? formatPersianNumber(item.unitPrice) : ''}
                  </td>
                  <td className="py-1.5 px-2 text-left tabular-nums font-semibold">
                    {item ? formatPersianNumber(item.totalPrice) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Totals & Amount in Words Row */}
          <div className="grid grid-cols-12 border-t border-slate-900">
            {/* Right side: Amount in Persian words */}
            <div className="col-span-7 border-l border-slate-900 p-3 flex flex-col justify-between">
              <div>
                <div className="text-[10.5px] text-slate-600 mb-1">جمع کل به حروف :</div>
                <div className="text-xs sm:text-[13px] font-bold text-slate-950 leading-6">
                  {numberToPersianWords(proforma.payableAmount, proforma.currency)}
                </div>
              </div>
              {proforma.paymentReference && (
                <div className="mt-2 pt-2 border-t border-dashed border-slate-300 text-[10.5px] text-slate-700 tabular-nums">
                  کد پیگیری پرداخت : <span className="font-bold">{proforma.paymentReference}</span>
                </div>
              )}
            </div>

            {/* Left side: 5-row Financial Breakdown */}
            <div className="col-span-5 divide-y divide-slate-900 tabular-nums">
              <div className="grid grid-cols-12">
                <div className="col-span-5 px-2.5 py-1.5 bg-slate-50 border-l border-slate-900 font-semibold">
                  جمع کل
                </div>
                <div className="col-span-7 px-2.5 py-1.5 text-left font-semibold">
                  {formatPersianNumber(proforma.subtotal)}
                </div>
              </div>
              <div className="grid grid-cols-12">
                <div className="col-span-5 px-2.5 py-1.5 bg-slate-50 border-l border-slate-900 font-semibold">
                  اضافات
                </div>
                <div className="col-span-7 px-2.5 py-1.5 text-left">
                  {proforma.additions > 0 ? formatPersianNumber(proforma.additions) : '۰'}
                </div>
              </div>
              <div className="grid grid-cols-12">
                <div className="col-span-5 px-2.5 py-1.5 bg-slate-50 border-l border-slate-900 font-semibold">
                  تخفیف
                </div>
                <div className="col-span-7 px-2.5 py-1.5 text-left">
                  {proforma.discount > 0 ? formatPersianNumber(proforma.discount) : '۰'}
                </div>
              </div>
              <div className="grid grid-cols-12">
                <div className="col-span-5 px-2.5 py-1.5 bg-slate-50 border-l border-slate-900 font-semibold">
                  مالیات و عوارض{' '}
                  <span className="text-[10px] font-normal text-slate-600">
                    ({toPersianDigits(proforma.taxEnabled ? proforma.taxPercent : 0)}٪)
                  </span>
                </div>
                <div className="col-span-7 px-2.5 py-1.5 text-left">
                  {formatPersianNumber(proforma.taxAmount)}
                </div>
              </div>
              <div className="grid grid-cols-12 bg-slate-100">
                <div className="col-span-5 px-2.5 py-2 border-l border-slate-900 font-extrabold text-slate-950">
                  مبلغ پرداختی
                </div>
                <div className="col-span-7 px-2.5 py-2 text-left font-extrabold text-slate-950 text-xs">
                  {formatPersianNumber(proforma.payableAmount)}
                </div>
              </div>
            </div>
          </div>

          {/* Sales Terms Row (شرایط و نحوه فروش) */}
          <div className="border-t border-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-6">
              <span className="font-bold text-slate-900">شرایط و نحوه فروش :</span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                نقدی
                <span className="w-4 h-4 border border-slate-900 inline-flex items-center justify-center bg-white">
                  {isCashSelected && <Check className="w-3 h-3 text-slate-950 stroke-[3]" />}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                غیر نقدی
                <span className="w-4 h-4 border border-slate-900 inline-flex items-center justify-center bg-white">
                  {isNonCashSelected && <Check className="w-3 h-3 text-slate-950 stroke-[3]" />}
                </span>
              </span>
            </div>
            <div className="text-[10.5px] text-slate-700">
              روش‌های مجاز پنل مشتری: <span className="font-semibold">{allowedMethodsText}</span>
            </div>
          </div>

          {/* Notes Row (توضیحات) */}
          <div className="border-t border-slate-900 px-3 py-2 min-h-[38px]">
            <span className="font-bold text-slate-900 ml-1.5">توضیحات :</span>
            <span className="text-slate-800 whitespace-pre-line">
              {proforma.notes || '—'}
            </span>
          </div>

          {/* Signatures Row (مهر و امضای فروشنده | مهر و امضای خریدار) */}
          <div className="grid grid-cols-2 border-t border-slate-900 min-h-[110px]">
            <div className="p-2.5 border-l border-slate-900 relative flex flex-col justify-between">
              <div className="font-bold text-slate-900">مهر و امضای فروشنده</div>

              {shouldRenderStamp ? (
                <div className="flex items-center justify-center py-1">
                  {seller.stampImageDataUrl ? (
                    <img
                      src={seller.stampImageDataUrl}
                      alt={`مهر فروشنده ${seller.name}`}
                      referrerPolicy="no-referrer"
                      className="max-h-20 max-w-[180px] object-contain opacity-90"
                    />
                  ) : (
                    <div className="border-2 border-blue-800/80 text-blue-900 px-4 py-1.5 text-center rounded-sm -rotate-3">
                      <div className="font-extrabold text-xs">{seller.name || 'قطعه سرام'}</div>
                      <div className="text-[9.5px] font-semibold">انواع قطعات صنعتی · تایید رسمی</div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1" />
              )}
            </div>

            <div className="p-2.5 flex flex-col justify-between">
              <div className="font-bold text-slate-900">مهر و امضای خریدار</div>
              <div className="flex-1" />
            </div>
          </div>
        </div>

        {/* Page Number Footer */}
        <div className="mt-2 flex items-center justify-between text-[10.5px] text-slate-700 tabular-nums">
          <span>
            {isFinal
              ? 'این سند پس از تایید و تسویه مشتری صادر شده است.'
              : 'این سند پیش‌فاکتور بدون مهر است و پس از تایید در پنل کاربری و تسویه، فاکتور فروش نهایی صادر می‌گردد.'}
          </span>
          <span className="font-semibold">صفحه : ۱</span>
        </div>
      </div>
    </div>
  );
}
