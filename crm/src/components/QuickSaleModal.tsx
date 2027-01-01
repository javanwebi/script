import React, { useMemo, useState } from 'react';
import { X, Plus, Trash2, Zap, AlertCircle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { CrmBootstrapData } from '../types';
import { crmApi } from '../services/crmApi';
import { formatPersianNumber, toPersianDigits } from '../utils/persian';

interface QuickSaleModalProps {
  isOpen: boolean;
  onClose: () => void;
  bootstrap: CrmBootstrapData;
  onSuccess: () => Promise<void>;
}

interface DraftItem {
  id: string;
  sku: string;
  title: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  priceSource: 'manual' | 'price_list';
}

interface PaymentLegDraft {
  id: string;
  method: '' | 'cash' | 'bank_transfer' | 'credit' | 'check' | 'installment' | 'agreed';
  amount: number;
  referenceNo?: string;
  dueDateJalali?: string;
}

export default function QuickSaleModal({
  isOpen,
  onClose,
  bootstrap,
  onSuccess,
}: QuickSaleModalProps) {
  const [channel, setChannel] = useState<'in_person' | 'phone' | 'exhibition' | 'messenger'>('in_person');
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [contactId, setContactId] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newMobile, setNewMobile] = useState('');
  const [currency, setCurrency] = useState<'TOMAN' | 'IRR'>('TOMAN');

  const [items, setItems] = useState<DraftItem[]>([
    {
      id: 'row-1',
      sku: '',
      title: '',
      quantity: 1,
      unit: 'عدد',
      unitPrice: 0,
      priceSource: 'manual',
    },
  ]);

  const [discountPercent, setDiscountPercent] = useState(0);
  const [taxEnabled, setTaxEnabled] = useState(
    bootstrap.sellerProfile?.defaultTaxEnabled ?? true
  );
  const [taxPercent, setTaxPercent] = useState(
    bootstrap.sellerProfile?.defaultTaxPercent ?? 10
  );
  const [paymentMode, setPaymentMode] = useState<'single' | 'mixed'>('single');
  const [singleMethod, setSingleMethod] = useState<PaymentLegDraft['method']>('');
  const [legs, setLegs] = useState<PaymentLegDraft[]>([]);
  const [createOrderImmediately, setCreateOrderImmediately] = useState(true);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultInfo, setResultInfo] = useState<any | null>(null);

  const selectedContact = useMemo(
    () => bootstrap.contacts.find((c) => c.id === contactId),
    [bootstrap.contacts, contactId]
  );

  const selectedGrade=customerMode==='existing'
    ? bootstrap.priceLists.find(list=>list.id===selectedContact?.priceListId&&list.isActive&&['A','B','C','D','E'].includes(String(list.code).toUpperCase()))
    : bootstrap.priceLists.find(list=>list.isDefault&&list.isActive&&['A','B','C','D','E'].includes(String(list.code).toUpperCase()));
  const activeCatalog=useMemo(()=>bootstrap.priceListItems.filter(item=>item.isActive),[bootstrap.priceListItems]);
  const catalogBySku=useMemo(()=>{
    const bySku=new Map<string,typeof activeCatalog>();
    for(const item of activeCatalog){
      const found=bySku.get(item.sku)||[];
      found.push(item);bySku.set(item.sku,found);
    }
    return bySku;
  },[activeCatalog]);
  // Reprice every row on customer/grade/catalog changes, never keep a previous
  // customer's price or an operator-entered value as current grade evidence.
  const resolvedItems=useMemo(()=>items.map(row=>{
    const matches=catalogBySku.get(row.sku.trim())||[];
    const catalog=matches.length===1?matches[0]:undefined;
    const rawPrice=catalog&&selectedGrade?catalog.prices?.[selectedGrade.id]:undefined;
    const unitPrice=Number(rawPrice);
    return {...row,title:catalog?.title||'',unit:catalog?.unit||'',unitPrice:Number.isFinite(unitPrice)&&unitPrice>0?unitPrice:0,priceSource:'price_list' as const};
  }),[items,catalogBySku,selectedGrade]);

  const totals = useMemo(() => {
    const subtotal = resolvedItems.reduce(
      (sum, it) => sum + Math.max(0, Number(it.quantity) || 0) * Math.max(0, Number(it.unitPrice) || 0),
      0
    );
    const discountAmount = Math.round((subtotal * Math.max(0, Number(discountPercent) || 0)) / 100);
    const afterDiscount = Math.max(0, subtotal - discountAmount);
    const taxAmount = taxEnabled ? Math.round((afterDiscount * (Number(taxPercent) || 0)) / 100) : 0;
    const payable = afterDiscount + taxAmount;
    return { subtotal, discountAmount, taxAmount, payable };
  }, [resolvedItems, discountPercent, taxEnabled, taxPercent]);

  const legsSum = useMemo(
    () => legs.reduce((s, l) => s + (Number(l.amount) || 0), 0),
    [legs]
  );

  if (!isOpen) return null;

  const pickCatalogItem = (rowIdx: number, itemId: string) => {
    const found = activeCatalog.find(p => p.id === itemId);
    setItems(prev=>prev.map((row,idx)=>idx===rowIdx?{...row,sku:found?.sku||''}:row));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResultInfo(null);

    if (customerMode === 'existing' && !contactId) {
      setError('لطفاً یک مشتری را انتخاب کنید یا حالت مشتری جدید حضوری را فعال نمایید.');
      return;
    }
    if (customerMode === 'new' && !newCustomerName.trim()) {
      setError('نام مشتری حضوری الزامی است.');
      return;
    }

    if (!selectedGrade) {
      setError('ابتدا گرید قیمت فعال A تا E مشتری را مشخص کنید.');
      return;
    }
    const validItems = resolvedItems.filter(it=>it.sku.trim());
    if (validItems.some(it=>!it.title||!it.unit)) {
      setError('هر ردیف باید دقیقاً با یک کالای فعال کاتالوگ مطابقت داشته باشد.');
      return;
    }
    if (validItems.length === 0) {
      setError('حداقل یک قلم کالا وارد کنید.');
      return;
    }
    if (validItems.some((it) => Number(it.unitPrice) <= 0 || Number(it.quantity) <= 0)) {
      setError('قیمت واحد و تعداد تمام اقلام باید بزرگتر از صفر باشد (کالای بدون قیمت قابل فروش نیست).');
      return;
    }

    if (paymentMode === 'single' && !singleMethod) {
      setError('روش پرداخت را صریحاً انتخاب کنید.');
      return;
    }
    if (paymentMode === 'mixed' && legs.some((leg) => Number(leg.amount) > 0 && !leg.method)) {
      setError('روش هر بخش از پرداخت را انتخاب کنید.');
      return;
    }
    if (paymentMode === 'mixed' && Math.abs(legsSum - totals.payable) > 1) {
      setError(
        `جمع پرداخت‌های ترکیبی (${formatPersianNumber(legsSum)}) با مبلغ قابل پرداخت (${formatPersianNumber(
          totals.payable
        )}) برابر نیست.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        channel,
        contactId: customerMode === 'existing' ? contactId : undefined,
        newCustomer: customerMode === 'new' ? {
          name:newCustomerName.trim(),companyName:newCompanyName.trim(),mobile:newMobile.trim(),
        } : undefined,
        currency,
        items: validItems.map((it) => ({
          sku: it.sku.trim(),
          title: it.title.trim(),
          quantity: Number(it.quantity),
          unit: it.unit,
          unitPrice: Number(it.unitPrice),
          priceSource: it.priceSource,
        })),
        discount:totals.discountAmount,
        discountPercent: Number(discountPercent) || 0,
        taxEnabled,
        taxPercent: Number(taxPercent),
        paymentMethod: paymentMode === 'mixed' ? 'mixed' : singleMethod,
        paymentLegs:
          paymentMode === 'mixed'
            ? legs.filter((l) => Number(l.amount) > 0)
            : [{ method: singleMethod, amount: totals.payable }],
        createOrderDirectly: createOrderImmediately,
        notes: notes.trim() || undefined,
      };
      const res = await crmApi.createQuickSale(payload);
      setResultInfo(res);
      await onSuccess();
    } catch (err: any) {
      setError(err?.message || 'خطا در ثبت فروش سریع');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-crm-g900/55 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto" dir="rtl">
      <div className="bg-white border border-crm-g200 rounded-xl w-full max-w-4xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#2E2F33] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-crm-brand" />
            <h2 className="text-sm font-bold">ثبت فروش حضوری و چندکاناله سریع</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-crm-g300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="bg-crm-danger-soft border border-crm-danger-soft text-crm-danger rounded-lg p-3 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {resultInfo && (
            <div className="bg-crm-success-soft border border-crm-success-soft text-crm-success rounded-lg p-3.5 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-crm-success" />
                <span>
                  فروش سریع با موفقیت ثبت شد (پیش‌فاکتور #
                  {toPersianDigits(resultInfo.proforma?.proformaSerial || '')}
                  {resultInfo.order ? ` — سفارش ${resultInfo.order.orderNumber}` : ''})
                </span>
              </div>
              {resultInfo.approvalRequest && (
                <div className="text-crm-warning bg-crm-warning-soft border border-crm-warning-soft rounded p-2 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 flex-shrink-0" />
                  <span>
                    سقف اختیارات تجاری رد شده است؛ درخواست تایید مدیریتی ({resultInfo.approvalRequest.reason}) ثبت شد.
                  </span>
                </div>
              )}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1.5 bg-crm-success text-white rounded-lg font-bold cursor-pointer"
                >
                  بستن پنجره
                </button>
              </div>
            </div>
          )}

          {/* Customer & Channel Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-crm-g700 mb-1">کانال فروش</label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as any)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >
                <option value="in_person">فروش حضوری (بدون نیاز به ثبت‌نام سایت)</option>
                <option value="phone">تماس تلفنی</option>
                <option value="exhibition">نمایشگاه</option>
                <option value="messenger">پیام‌رسان‌ها</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-crm-g700 mb-1">نوع انتخاب مشتری</label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setCustomerMode('existing')}
                  className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                    customerMode === 'existing'
                      ? 'bg-[#2E2F33] text-white border-[#2E2F33]'
                      : 'bg-white text-crm-g700 border-crm-g300'
                  }`}
                >
                  مشتری موجود
                </button>
                <button
                  type="button"
                  onClick={() => setCustomerMode('new')}
                  className={`py-2 rounded-lg border font-semibold cursor-pointer ${
                    customerMode === 'new'
                      ? 'bg-[#2E2F33] text-white border-[#2E2F33]'
                      : 'bg-white text-crm-g700 border-crm-g300'
                  }`}
                >
                  مشتری جدید حضوری
                </button>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-crm-g700 mb-1">واحد پول سند</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as any)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >
                <option value="TOMAN">تومان (پیش‌فرض)</option>
                <option value="IRR">ریال</option>
              </select>
            </div>
          </div>

          {customerMode === 'existing' ? (
            <div>
              <label className="block font-semibold text-crm-g700 mb-1">انتخاب مشتری</label>
              <select
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >
                <option value="">-- انتخاب مشتری از لیست --</option>
                {bootstrap.contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.companyName ? `— ${c.companyName}` : ''} ({c.mobile || c.phone || 'بدون شماره'})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-crm-g50 border border-crm-g200 rounded-lg">
              <div>
                <label className="block font-semibold text-crm-g700 mb-1">نام و نام خانوادگی *</label>
                <input
                  type="text"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  placeholder="مثال: مهندس کریمی"
                />
              </div>
              <div>
                <label className="block font-semibold text-crm-g700 mb-1">نام کارخانه / شرکت</label>
                <input
                  type="text"
                  value={newCompanyName}
                  onChange={(e) => setNewCompanyName(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-crm-g700 mb-1">موبایل</label>
                <input
                  type="text"
                  dir="ltr"
                  value={newMobile}
                  onChange={(e) => setNewMobile(e.target.value)}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white text-left font-mono"
                  placeholder="0912..."
                />
              </div>
            </div>
          )}

          {/* Line Items */}
          <div className="border border-crm-g200 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-crm-g50 border-b border-crm-g200 flex items-center justify-between">
              <span className="font-bold text-crm-g800">اقلام فروش (قیمت گرید مشتری)</span>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    {
                      id: `row-${Date.now()}`,
                      sku: '',
                      title: '',
                      quantity: 1,
                      unit: 'عدد',
                      unitPrice: 0,
                      priceSource: 'manual',
                    },
                  ])
                }
                className="px-2.5 py-1 bg-white border border-crm-g300 hover:bg-crm-g100 rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>افزودن ردیف</span>
              </button>
            </div>
            <div className="p-3 space-y-2.5">
              {resolvedItems.map((row, idx) => (
                <div
                  key={row.id}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center pb-2.5 border-b border-crm-g100 last:border-0 last:pb-0"
                >
                  <select
                    onChange={(e) => pickCatalogItem(idx, e.target.value)}
                    value={catalogBySku.get(row.sku.trim())?.length===1?catalogBySku.get(row.sku.trim())![0].id:''}
                    aria-label="انتخاب کالای مرجع"
                    className="md:col-span-3 px-2 py-1.5 border border-crm-g300 rounded bg-white text-[11px]"
                  >
                    <option value="">انتخاب از کاتالوگ...</option>
                    {activeCatalog.filter(p=>!row.sku.trim()||p.sku.toLowerCase().includes(row.sku.trim().toLowerCase())||p.title.toLowerCase().includes(row.sku.trim().toLowerCase())).slice(0, 60).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.title}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="عنوان کالای مرجع"
                    value={row.title}
                    readOnly
                    aria-label="عنوان کالای مرجع"
                    className="md:col-span-3 px-2.5 py-1.5 border border-crm-g300 rounded"
                  />
                  <input
                    type="text"
                    placeholder="جستجو با کد کالا"
                    value={row.sku}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, sku: e.target.value } : r))
                      )
                    }
                    className="md:col-span-2 px-2 py-1.5 border border-crm-g300 rounded font-mono"
                  />
                  <input
                    type="number"
                    min={1}
                    placeholder="تعداد"
                    value={row.quantity}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) } : r))
                      )
                    }
                    className="md:col-span-1 px-2 py-1.5 border border-crm-g300 rounded tabular-nums"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="قیمت گرید"
                    value={row.unitPrice||''}
                    readOnly
                    aria-label="قیمت معتبر گرید مشتری"
                    className="md:col-span-2 px-2 py-1.5 border border-crm-g300 rounded tabular-nums"
                  />
                  <div className="md:col-span-1 flex items-center justify-end">
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-crm-danger hover:bg-crm-danger-soft rounded cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Discount, Tax & Totals */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3.5 bg-crm-g50 border border-crm-g200 rounded-lg space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">درصد تخفیف (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(Number(e.target.value))}
                    className="w-full px-3 py-1.5 border border-crm-g300 rounded bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-crm-g700 mb-1">مالیات ارزش افزوده</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={taxEnabled}
                      onChange={(e) => setTaxEnabled(e.target.checked)}
                    />
                    <input
                      type="number"
                      min={0}
                      max={30}
                      disabled={!taxEnabled}
                      value={taxPercent}
                      onChange={(e) => setTaxPercent(Number(e.target.value))}
                      className="w-full px-2 py-1.5 border border-crm-g300 rounded bg-white tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-crm-g200">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-crm-g700">روش تسویه:</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMode('single')}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                        paymentMode === 'single'
                          ? 'bg-crm-brand-hover text-white'
                          : 'bg-white border border-crm-g300 text-crm-g700'
                      }`}
                    >
                      تک‌روشی
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMode('mixed')}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                        paymentMode === 'mixed'
                          ? 'bg-crm-brand-hover text-white'
                          : 'bg-white border border-crm-g300 text-crm-g700'
                      }`}
                    >
                      پرداخت ترکیبی
                    </button>
                  </div>
                </div>

                {paymentMode === 'single' ? (
                  <select
                    value={singleMethod}
                    onChange={(e) => setSingleMethod(e.target.value as any)}
                    className="w-full px-3 py-1.5 border border-crm-g300 rounded bg-white"
                  >
                    <option value="" disabled>روش پرداخت را انتخاب کنید</option>
                    <option value="cash">نقدی</option>
                    <option value="bank_transfer">کارت‌به‌کارت / حواله</option>
                    <option value="credit">اعتباری / نسیه</option>
                    <option value="check">چکی</option>
                    <option value="installment">اقساطی</option>
                    <option value="agreed">شرایط توافقی</option>
                  </select>
                ) : (
                  <div className="space-y-2">
                    {legs.map((leg, i) => (
                      <div key={leg.id} className="grid grid-cols-12 gap-1.5">
                        <select
                          value={leg.method}
                          onChange={(e) =>
                            setLegs((prev) =>
                              prev.map((l, idx) =>
                                idx === i ? { ...l, method: e.target.value as any } : l
                              )
                            )
                          }
                          className="col-span-5 px-2 py-1 border border-crm-g300 rounded bg-white"
                        >
                          <option value="">انتخاب روش</option>
                          <option value="cash">نقدی</option>
                          <option value="bank_transfer">حواله بانکی</option>
                          <option value="check">چک</option>
                          <option value="credit">اعتباری</option>
                          <option value="installment">قسط</option>
                        </select>
                        <input
                          type="number"
                          min={0}
                          placeholder="مبلغ"
                          value={leg.amount}
                          onChange={(e) =>
                            setLegs((prev) =>
                              prev.map((l, idx) =>
                                idx === i ? { ...l, amount: Number(e.target.value) } : l
                              )
                            )
                          }
                          className="col-span-6 px-2 py-1 border border-crm-g300 rounded bg-white tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => setLegs((prev) => prev.filter((_, idx) => idx !== i))}
                          className="col-span-1 text-crm-danger cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <div className="flex items-center justify-between text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          setLegs((prev) => [
                            ...prev,
                            { id: `leg-${Date.now()}`, method: '', amount: 0 },
                          ])
                        }
                        className="text-crm-brand-hover font-semibold cursor-pointer"
                      >
                        + افزودن بخش پرداخت
                      </button>
                      <span
                        className={
                          Math.abs(legsSum - totals.payable) <= 1
                            ? 'text-crm-success font-bold'
                            : 'text-crm-danger font-bold'
                        }
                      >
                        جمع ردیف‌ها: {formatPersianNumber(legsSum)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Summary Box */}
            <div className="p-3.5 bg-white border border-crm-g200 rounded-lg flex flex-col justify-between space-y-2">
              <div className="space-y-1.5">
                <div className="flex justify-between text-crm-g600">
                  <span>جمع کل اقلام:</span>
                  <span className="tabular-nums font-medium">{formatPersianNumber(totals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-crm-g600">
                  <span>تخفیف ({toPersianDigits(discountPercent)}٪):</span>
                  <span className="tabular-nums text-crm-danger">
                    -{formatPersianNumber(totals.discountAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-crm-g600">
                  <span>مالیات ({taxEnabled ? `${toPersianDigits(taxPercent)}٪` : 'معاف'}):</span>
                  <span className="tabular-nums">{formatPersianNumber(totals.taxAmount)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-crm-g900 pt-2 border-t border-crm-g200">
                  <span>مبلغ نهایی قابل پرداخت:</span>
                  <span className="tabular-nums text-crm-brand-hover">
                    {formatPersianNumber(totals.payable)} {currency === 'TOMAN' ? 'تومان' : 'ریال'}
                  </span>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <label className="flex items-center gap-2 text-crm-g700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createOrderImmediately}
                    onChange={(e) => setCreateOrderImmediately(e.target.checked)}
                  />
                  <span>سفارش فروش نیز بلافاصله ایجاد شود</span>
                </label>
                <input
                  type="text"
                  placeholder="یادداشت فروش (شرایط تحویل، پیک، ...)"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-1.5 border border-crm-g300 rounded"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-crm-g100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-crm-g300 rounded-lg text-crm-g700 cursor-pointer"
            >
              بستن
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 bg-[#E56B1E] hover:bg-[#CC5C15] disabled:opacity-60 text-white font-bold rounded-lg cursor-pointer"
            >
              {submitting ? 'در حال ثبت...' : 'ثبت نهایی فروش سریع'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
