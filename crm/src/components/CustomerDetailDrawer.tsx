import { useState, useEffect } from 'react';
import {
  X,
  User,
  Layers,
  CreditCard,
  Globe,
  Briefcase,
  Check,
  Copy,
  RefreshCw,
  ExternalLink,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  Code2,
  Clock,
  FileText,
  Plus,
  Search,
} from 'lucide-react';
import {
  ContactItem,
  CustomerEvent,
  CustomerEventType,
  CustomerPaymentProfile,
  Deal,
  FinalInvoiceItem,
  PaymentMethodType,
  PriceList,
  ProformaItem,
  SepidarAuthorityStatus,
  SepidarCustomer,
} from '../types';
import { crmApi } from '../services/crmApi';
import { formatIRR, toPersianDigits } from '../utils/persian';

interface CustomerDetailDrawerProps {
  contact: ContactItem | null;
  priceLists: PriceList[];
  deals: Deal[];
  proformas?: ProformaItem[];
  finalInvoices?: FinalInvoiceItem[];
  customerEvents?: CustomerEvent[];
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onOpenDeal?: (deal: Deal) => void;
  onShowToast: (msg: string) => void;
  sepidarAuthority: SepidarAuthorityStatus;
}

const DEFAULT_PAYMENT: CustomerPaymentProfile = {
  allowedMethods: [],
  defaultMethod: null,
  cashDiscountPercent: 0,
  creditLimit: 0,
  creditUsed: 0,
  creditTermDays: 30,
  checkLimit: 0,
  checkMaxDays: 45,
  activeChecksCount: 0,
  activeChecksAmount: 0,
  notes: '',
};

const EVENT_TYPE_LABELS: Record<CustomerEventType, string> = {
  inquiry: 'استعلام قیمت',
  proforma: 'پیش‌فاکتور',
  customer_decision: 'واکنش مشتری',
  order: 'سفارش / سبد خرید',
  payment: 'پرداخت',
  invoice: 'فاکتور نهایی',
  portal_message: 'پیام پنل سایت',
  call_request: 'درخواست تماس',
  support: 'پشتیبانی',
  sales_followup: 'پیگیری فروش',
  correspondence: 'مکاتبه / هماهنگی',
  forza_event: 'رویداد فورزا (FORZA)',
};

export default function CustomerDetailDrawer({
  contact,
  priceLists,
  deals,
  proformas = [],
  finalInvoices = [],
  customerEvents = [],
  onClose,
  onUpdated,
  onOpenDeal,
  onShowToast,
  sepidarAuthority,
}: CustomerDetailDrawerProps) {
  const [activeTab, setActiveTab] = useState<'pricing' | 'portal' | 'profile' | 'deals' | 'timeline'>('pricing');
  const [isSaving, setIsSaving] = useState(false);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [isSyncingSite, setIsSyncingSite] = useState(false);
  const [portalPreview, setPortalPreview] = useState<any | null>(null);
  const [showRawJson, setShowRawJson] = useState(false);
  const [newEventType, setNewEventType] = useState<CustomerEventType>('sales_followup');
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDetails, setNewEventDetails] = useState('');
  const [isAddingEvent, setIsAddingEvent] = useState(false);
  const [showSepidarCustomerPicker, setShowSepidarCustomerPicker] = useState(false);
  const [sepidarCustomerSearch, setSepidarCustomerSearch] = useState('');
  const [sepidarCustomerResults, setSepidarCustomerResults] = useState<SepidarCustomer[]>([]);
  const [isSearchingSepidarCustomers, setIsSearchingSepidarCustomers] = useState(false);
  const [linkingSepidarCustomerCode, setLinkingSepidarCustomerCode] = useState<string | null>(null);
  const [sepidarCustomerError, setSepidarCustomerError] = useState('');

  // Editable Profile fields
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [mobile, setMobile] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [customerCode, setCustomerCode] = useState('');
  const [accountingCode, setAccountingCode] = useState('');
  const [nationalOrEconomicId, setNationalOrEconomicId] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [fieldOfActivity, setFieldOfActivity] = useState('');
  const [owner, setOwner] = useState('مدیر سیستم');

  // Editable Grade & Payment Terms
  const [priceListId, setPriceListId] = useState('');
  const [paymentProfile, setPaymentProfile] = useState<CustomerPaymentProfile>(DEFAULT_PAYMENT);
  const [portalUsername, setPortalUsername] = useState('');

  useEffect(() => {
    if (!contact) return;
    setName(contact.name || '');
    setCompanyName(contact.companyName || '');
    setMobile(contact.mobile || '');
    setPhone(contact.phone || '');
    setEmail(contact.email || '');
    setCustomerCode(contact.customerCode || '');
    setAccountingCode(contact.accountingCode || '');
    setNationalOrEconomicId(contact.nationalOrEconomicId || '');
    setCity(contact.city || '');
    setAddress(contact.address || '');
    setFieldOfActivity(contact.fieldOfActivity || '');
    setOwner(contact.owner || 'مدیر سیستم');
    setPriceListId(contact.priceListId || priceLists[0]?.id || 'pl-grade-e');
    setPaymentProfile({
      ...DEFAULT_PAYMENT,
      ...(contact.paymentProfile || {}),
    });
    setPortalUsername(contact.portalAccount?.username || contact.mobile || '');
    setPortalPreview(null);
  }, [contact, priceLists]);

  if (!contact) return null;

  const customerDeals = deals.filter(
    (d) =>
      d.contactId === contact.id ||
      d.customerName === contact.name ||
      (contact.mobile && d.phone === contact.mobile)
  );

  const customerProformas = proformas.filter(
    (p) =>
      p.contactId === contact.id ||
      (contact.externalId && p.externalCustomerId === contact.externalId)
  );

  const customerInvoices = finalInvoices.filter(
    (inv) =>
      inv.contactId === contact.id ||
      (contact.externalId && inv.externalCustomerId === contact.externalId)
  );

  const timelineEvents = customerEvents.filter(
    (ev) =>
      ev.contactId === contact.id ||
      (contact.externalId && ev.externalCustomerId === contact.externalId)
  );

  const canSyncToSite = Boolean(
    contact.externalId &&
      (contact.externalId.startsWith('crm:') || contact.externalId.startsWith('profile:'))
  );

  const handleSyncToSite = async () => {
    setIsSyncingSite(true);
    try {
      await crmApi.syncContactToSite(contact.id);
      await onUpdated();
      onShowToast('اطلاعات هویتی و وضعیت همکاری مشتری با سایت همگام شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ارسال تغییرات مشتری به سایت');
    } finally {
      setIsSyncingSite(false);
    }
  };

  const handleAddTimelineEvent = async () => {
    if (!newEventTitle.trim()) {
      onShowToast('عنوان رویداد را وارد کنید.');
      return;
    }
    setIsAddingEvent(true);
    try {
      await crmApi.addCustomerEvent(contact.id, {
        eventType: newEventType,
        title: newEventTitle.trim(),
        details: newEventDetails.trim() || undefined,
      });
      setNewEventTitle('');
      setNewEventDetails('');
      await onUpdated();
      onShowToast('رویداد جدید در تایم‌لاین ۳۶۰ درجه مشتری ثبت شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت رویداد');
    } finally {
      setIsAddingEvent(false);
    }
  };

  const toggleMethod = (method: PaymentMethodType) => {
    setPaymentProfile((prev) => {
      const exists = prev.allowedMethods.includes(method);
      let nextMethods = exists
        ? prev.allowedMethods.filter((m) => m !== method)
        : [...prev.allowedMethods, method];
      if (nextMethods.length === 0) nextMethods = ['cash'];
      const nextDefault = prev.defaultMethod !== null && nextMethods.includes(prev.defaultMethod)
        ? prev.defaultMethod
        : nextMethods[0];
      return {
        ...prev,
        allowedMethods: nextMethods,
        defaultMethod: nextDefault,
      };
    });
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      const res = await crmApi.updateContact(contact.id, {
        name: name.trim(),
        companyName: companyName.trim() || undefined,
        mobile: mobile.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        customerCode: customerCode.trim() || undefined,
        nationalOrEconomicId: nationalOrEconomicId.trim() || undefined,
        city: city.trim() || undefined,
        address: address.trim() || undefined,
        fieldOfActivity: fieldOfActivity.trim() || undefined,
        owner,
      });
      await onUpdated();
      onShowToast(
        res.webhookLog
          ? 'اطلاعات پایه مشتری به سایت همگام شد.'
          : 'تغییرات پرونده مشتری با موفقیت ذخیره شد.'
      );
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ذخیره پرونده مشتری');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePortalAction = async (action: 'activate' | 'suspend') => {
    setIsProvisioning(true);
    try {
      const res = await crmApi.provisionCustomerPortal(contact.id, action, portalUsername);
      setPortalPreview(res.portalPayload);
      await onUpdated();
      onShowToast(
        action === 'activate'
          ? `پنل سایت sanatpish.com برای «${contact.name}» با گرید ${res.data.gradeCode} فعال شد.`
          : `دسترسی پنل سایت برای «${contact.name}» موقتاً معلق شد.`
      );
    } catch (err: any) {
      onShowToast(err.message || 'خطا در مدیریت پنل سایت مشتری');
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleSearchSepidarCustomers = async () => {
    const query = sepidarCustomerSearch.trim();
    if (!query) {
      setSepidarCustomerError('نام، شماره موبایل یا کد حساب مشتری را وارد کنید.');
      return;
    }
    setIsSearchingSepidarCustomers(true);
    setSepidarCustomerError('');
    try {
      const result = await crmApi.getSepidarCustomers(query);
      setSepidarCustomerResults(result.data?.items || []);
      if (!result.data?.items?.length) setSepidarCustomerError('مشتری‌ای با این مشخصات در سپیدار پیدا نشد.');
    } catch (error: any) {
      setSepidarCustomerResults([]);
      setSepidarCustomerError(error?.message || 'جست‌وجوی مشتریان سپیدار ناموفق بود.');
    } finally {
      setIsSearchingSepidarCustomers(false);
    }
  };

  const handleLinkSepidarCustomer = async (customer: SepidarCustomer) => {
    if (!customer.isActive || linkingSepidarCustomerCode) return;
    setLinkingSepidarCustomerCode(customer.customerCode);
    setSepidarCustomerError('');
    try {
      await crmApi.linkSepidarCustomer(contact.id, customer.customerCode);
      await onUpdated();
      setShowSepidarCustomerPicker(false);
      setSepidarCustomerResults([]);
      onShowToast('کد حساب و اطلاعات تجاری فقط‌خواندنی از سپیدار به پرونده مشتری متصل شد.');
    } catch (error: any) {
      setSepidarCustomerError(error?.message || 'اتصال کد حساب سپیدار انجام نشد.');
    } finally {
      setLinkingSepidarCustomerCode(null);
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    onShowToast(`${label} کپی شد.`);
  };

  const selectedPL = priceLists.find((p) => p.id === priceListId);
  const remainingCredit = Math.max(0, paymentProfile.creditLimit - paymentProfile.creditUsed);
  const creditPercent =
    paymentProfile.creditLimit > 0
      ? Math.min(100, Math.round((paymentProfile.creditUsed / paymentProfile.creditLimit) * 100))
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" dir="rtl">
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl border-r border-slate-200 flex flex-col overflow-hidden text-right">
        {/* Top Drawer Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-white">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 truncate">{contact.name}</h2>
              {contact.companyName && (
                <span className="text-xs text-slate-500 truncate">({contact.companyName})</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span>کد: {contact.customerCode || '-'}</span>
              {contact.externalId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[11px] text-slate-700" dir="ltr">
                    {contact.externalId}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="text-[#00796b] font-semibold">
                اطلاعات تجاری: سپیدار
              </span>
              {contact.approvedB2B !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={contact.approvedB2B ? 'text-emerald-700 font-semibold' : 'text-amber-700'}>
                    B2B: {contact.approvedB2B ? 'تاییدشده' : contact.approvalStatus || 'در انتظار'}
                  </span>
                </>
              )}
              {false && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-rose-700 font-semibold">
                    بدهی جاری: {toPersianDigits(formatIRR(contact?.currentDebt || 0))}
                  </span>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 bg-slate-50 border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
          {[
            { id: 'pricing', label: 'اطلاعات تجاری سپیدار', icon: CreditCard },
            { id: 'timeline', label: `تایم‌لاین ۳۶۰° و اسناد (${toPersianDigits(timelineEvents.length)})`, icon: Clock },
            { id: 'portal', label: 'پنل سایت sanatpish.com', icon: Globe },
            { id: 'profile', label: 'مشخصات و کدینگ', icon: User },
            { id: 'deals', label: `معاملات (${toPersianDigits(customerDeals.length)})`, icon: Briefcase },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-3.5 py-2.5 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'border-[#009688] text-[#009688] bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* ================= TAB 1: GRADE & PAYMENT TERMS ================= */}
          {activeTab === 'pricing' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                <h3 className="font-bold text-slate-900">اطلاعات تجاری از سپیدار</h3>
                <p className="text-xs leading-6 text-slate-600">قیمت‌نامه، گرید، روش پرداخت، سقف اعتبار، مانده و بدهی فقط از حسابداری سپیدار خوانده می‌شوند. CRM اجازه ثبت یا تغییر این اطلاعات را ندارد.</p>
                <div className={sepidarAuthority.connected ? 'rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800' : 'rounded-lg bg-amber-50 p-3 text-xs text-amber-800'}>
                  {sepidarAuthority.connected ? 'اتصال سپیدار فعال است؛ داده‌های تجاری از منبع اصلی خوانده می‌شوند.' : 'اتصال API سپیدار هنوز انجام نشده؛ هیچ مقدار محلی یا آزمایشی به‌عنوان اطلاعات مالی نمایش داده نمی‌شود.'}
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg bg-white border border-slate-200 p-3"><span className="block text-slate-500">کد حساب سپیدار</span><strong className="mt-1 block font-mono">{contact.accountingCode || 'هنوز تطبیق نشده'}</strong></div>
                  <div className="rounded-lg bg-white border border-slate-200 p-3"><span className="block text-slate-500">وضعیت اتصال تجاری</span><strong className="mt-1 block">{contact.commercialDataStatus === 'linked' ? 'متصل' : contact.commercialDataStatus === 'needs_review' ? 'نیازمند بررسی' : 'در انتظار اتصال'}</strong></div>
                </div>
                {contact.commercialDataStatus === 'linked' && (
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-white border border-slate-200 p-3"><span className="block text-slate-500">گروه قیمت سپیدار</span><strong className="mt-1 block">{contact.gradeCode || 'در سند سپیدار تعیین نشده'}</strong></div>
                    {contact.currentDebt !== undefined && <div className="rounded-lg bg-white border border-slate-200 p-3"><span className="block text-slate-500">مانده حساب (خوانده‌شده)</span><strong className="mt-1 block font-mono">{toPersianDigits(formatIRR(contact.currentDebt))} ریال</strong></div>}
                    <div className="col-span-2 text-[10px] text-slate-500">آخرین دریافت از سپیدار: {contact.commercialDataSyncedAt ? new Date(contact.commercialDataSyncedAt).toLocaleString('fa-IR') : 'ثبت نشده'}</div>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500">اتصال فقط با انتخاب کد حساب دقیق از سپیدار انجام می‌شود؛ تطبیق خودکار بر اساس نام یا موبایل نداریم.</p>
                  <button type="button" disabled={!sepidarAuthority.connected} onClick={() => { setSepidarCustomerSearch(contact.companyName || contact.name || ''); setSepidarCustomerError(''); setSepidarCustomerResults([]); setShowSepidarCustomerPicker(true); }} className="inline-flex items-center gap-2 rounded-lg bg-[#E56B1E] px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">
                    <Search className="h-3.5 w-3.5" /> {contact.commercialDataStatus === 'linked' ? 'بازبینی / تغییر اتصال سپیدار' : 'اتصال حساب مشتری از سپیدار'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ================= TAB 2: WEBSITE PORTAL PROVISIONING (sanatpish.com) ================= */}

          {activeTab === 'portal' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                <h3 className="font-bold text-slate-900">پنل مشتری در وب‌سایت</h3>
                <p className="text-xs leading-6 text-slate-600">CRM پرونده مشتری را مدیریت می‌کند؛ ایجاد حساب ورود باید از سرویس امن Supabase Auth وب‌سایت انجام شود. تا تکمیل این اتصال، هیچ حساب یا شناسه آزمایشی ساخته نمی‌شود.</p>
                <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">سرویس امن ساخت/بازنشانی حساب هنوز به CRM متصل نشده است.</div>
                <div className="text-xs text-slate-500">وضعیت ثبت‌شده: {contact.portalAccount?.enabled ? 'حساب متصل قبلی؛ نیازمند اعتبارسنجی شناسه' : 'بدون حساب ورود'}</div>
              </div>
            </div>
          )}

          {/* ================= TAB 3: PROFILE & ACCOUNTING CODING ================= */}

          {activeTab === 'profile' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">نام و نام خانوادگی *</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">نام شرکت / فروشگاه</label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">شماره موبایل</label>
                <input
                  type="text"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">تلفن ثابت</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">کد مشتری در CRM</label>
                <input
                  type="text"
                  value={customerCode}
                  onChange={(e) => setCustomerCode(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  کد حساب سپیدار (فقط‌خواندنی)
                </label>
                <input
                  type="text"
                  value={accountingCode}
                  readOnly
                  placeholder="پس از اتصال API سپیدار دریافت می‌شود"
                  className="w-full px-3 py-2 border border-slate-200 bg-slate-50 rounded-md font-mono text-left text-slate-500"
                  dir="ltr"
                />
                <p className="mt-1 text-[10px] text-slate-500">کد حساب فقط از اطلاعات خوانده‌شده سپیدار ثبت می‌شود.</p>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">شناسه ملی / کد اقتصادی</label>
                <input
                  type="text"
                  value={nationalOrEconomicId}
                  onChange={(e) => setNationalOrEconomicId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                  dir="ltr"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">شهر / استان</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">زمینه فعالیت</label>
                <input
                  type="text"
                  value={fieldOfActivity}
                  onChange={(e) => setFieldOfActivity(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">ایمیل</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                  dir="ltr"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">آدرس کامل</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
          )}

          {/* ================= TAB 4: CUSTOMER DEALS ================= */}
          {activeTab === 'deals' && (
            <div className="space-y-3">
              {customerDeals.length === 0 ? (
                <div className="p-8 text-center border border-slate-200 rounded-lg text-slate-500">
                  هنوز معامله‌ای برای این مشتری ثبت نشده است.
                </div>
              ) : (
                customerDeals.map((deal) => (
                  <div
                    key={deal.id}
                    onClick={() => onOpenDeal && onOpenDeal(deal)}
                    className="p-3.5 border border-slate-200 rounded-lg hover:border-[#009688] transition-colors cursor-pointer flex items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="font-bold text-slate-900">{deal.title}</div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2">
                        <span>مرحله: {deal.stageName || deal.stageId}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          پرداخت:{' '}
                          {deal.paymentMethod === 'credit'
                            ? 'اعتباری'
                            : deal.paymentMethod === 'check'
                            ? 'چکی'
                            : 'نقدی'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{deal.createdAt}</span>
                      </div>
                    </div>
                    <div className="text-left font-mono tabular-nums font-bold text-slate-900 shrink-0">
                      {toPersianDigits(formatIRR(deal.amount))} {deal.currency}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* ================= TAB 5: CUSTOMER 360 TIMELINE & DOCUMENTS ================= */}
          {activeTab === 'timeline' && (
            <div className="space-y-4">
              {/* Proformas & Final Invoices Summary */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 border border-slate-200 rounded-lg bg-slate-50">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-teal-700" />
                    <span>پیش‌فاکتورها و استعلام‌ها</span>
                  </div>
                  <div className="text-base font-extrabold text-slate-900 mt-1 tabular-nums">
                    {toPersianDigits(customerProformas.length)} سند
                  </div>
                </div>
                <div className="p-3 border border-slate-200 rounded-lg bg-slate-50">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                    <span>فاکتورهای نهایی صادرشده</span>
                  </div>
                  <div className="text-base font-extrabold text-slate-900 mt-1 tabular-nums">
                    {toPersianDigits(customerInvoices.length)} فاکتور
                  </div>
                </div>
              </div>

              {/* Add CRM Follow-up / Support / Call Event */}
              <div className="p-3.5 border border-slate-200 rounded-lg bg-white space-y-2.5">
                <div className="font-bold text-slate-800">ثبت رویداد یا پیگیری جدید در پرونده مشتری</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={newEventType}
                    onChange={(e) => setNewEventType(e.target.value as CustomerEventType)}
                    className="px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
                  >
                    <option value="sales_followup">پیگیری فروش</option>
                    <option value="call_request">تماس / درخواست تماس</option>
                    <option value="support">پشتیبانی</option>
                    <option value="correspondence">مکاتبه / هماهنگی</option>
                    <option value="portal_message">پیام پنل مشتری</option>
                  </select>
                  <input
                    type="text"
                    value={newEventTitle}
                    onChange={(e) => setNewEventTitle(e.target.value)}
                    placeholder="عنوان (مثلاً: پیگیری تایید پیش‌فاکتور ۱۳۹۶)"
                    className="sm:col-span-2 px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newEventDetails}
                    onChange={(e) => setNewEventDetails(e.target.value)}
                    placeholder="توضیحات تکمیلی (اختیاری)..."
                    className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                  <button
                    type="button"
                    disabled={isAddingEvent}
                    onClick={handleAddTimelineEvent}
                    className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {isAddingEvent ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>ثبت رویداد</span>
                  </button>
                </div>
              </div>

              {/* Unified Event Stream */}
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 bg-white">
                {timelineEvents.length === 0 ? (
                  <div className="p-8 text-center text-slate-500">
                    هنوز رویدادی در تایم‌لاین این مشتری ثبت نشده است.
                  </div>
                ) : (
                  timelineEvents.map((ev) => (
                    <div key={ev.id} className="p-3.5 flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                            {EVENT_TYPE_LABELS[ev.eventType] || ev.eventType}
                          </span>
                          <span className="font-bold text-slate-900">{ev.title}</span>
                        </div>
                        {ev.details && <div className="text-[11px] text-slate-600">{ev.details}</div>}
                      </div>
                      <div className="text-[10.5px] text-slate-500 text-left shrink-0 tabular-nums">
                        <div>{ev.timestamp}</div>
                        <div>{ev.actor} · {ev.sourceSystem}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {showSepidarCustomerPicker && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="جست‌وجوی مشتری در سپیدار">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-black text-slate-900">انتخاب حساب مشتری از سپیدار</h3>
                <p className="mt-1 text-[11px] text-slate-500">نتیجه‌ها فقط از حسابداری سپیدار خوانده می‌شوند.</p>
              </div>
              <button type="button" onClick={() => setShowSepidarCustomerPicker(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="بستن"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 p-5">
              <div className="flex gap-2">
                <input value={sepidarCustomerSearch} onChange={(event) => setSepidarCustomerSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void handleSearchSepidarCustomers(); } }} placeholder="نام، شماره موبایل یا کد حساب سپیدار" className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                <button type="button" onClick={() => void handleSearchSepidarCustomers()} disabled={isSearchingSepidarCustomers} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                  {isSearchingSepidarCustomers ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} جست‌وجو
                </button>
              </div>
              {sepidarCustomerError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{sepidarCustomerError}</p>}
              <div className="max-h-[45vh] space-y-2 overflow-y-auto">
                {sepidarCustomerResults.map((customer) => (
                  <div key={customer.id || customer.customerCode} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-800">{customer.name}</div>
                      <div className="mt-1 text-[11px] text-slate-500">{customer.companyName || ''} {customer.mobile || customer.phone || ''}</div>
                      <div className="mt-1 font-mono text-[11px] text-slate-600" dir="ltr">کد حساب: {customer.customerCode}</div>
                      {customer.priceListCode && <div className="mt-1 text-[10px] text-slate-500">گروه قیمت: {customer.priceListCode}</div>}
                    </div>
                    <button type="button" disabled={!customer.isActive || Boolean(linkingSepidarCustomerCode)} onClick={() => void handleLinkSepidarCustomer(customer)} className="rounded-lg border border-[#E56B1E] px-3 py-2 text-[11px] font-bold text-[#C65A16] disabled:cursor-not-allowed disabled:opacity-40">
                      {linkingSepidarCustomerCode === customer.customerCode ? 'در حال اتصال…' : customer.isActive ? 'اتصال این حساب' : 'حساب غیرفعال'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sticky Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            اطلاعات اعتبار و مانده پس از اتصال فقط‌خواندنی سپیدار نمایش داده می‌شود.
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {canSyncToSite && (
              <button
                type="button"
                disabled={isSyncingSite}
                onClick={handleSyncToSite}
                className="px-3.5 py-2 bg-white border border-teal-300 text-teal-700 hover:bg-teal-50 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSite ? 'animate-spin' : ''}`} />
                <span>همگام‌سازی وضعیت همکاری با سایت</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              بستن
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSaveAll}
              className="px-5 py-2 bg-[#00a86b] hover:bg-[#008f5a] disabled:opacity-50 text-white rounded-md text-xs font-semibold flex items-center gap-2 cursor-pointer"
            >
              {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>ذخیره تغییرات پرونده</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
