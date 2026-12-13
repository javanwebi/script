import { useState, useEffect } from 'react';
import {
  ArrowLeftRight,
  Globe,
  Database,
  Key,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Copy,
  Trash2,
  Plus,
  Download,
  Play,
  Loader2,
  ArrowDownLeft,
  ArrowUpRight,
  Code2,
  Webhook,
  ShieldCheck,
  Pause,
  Play as PlayIcon,
  Activity,
} from 'lucide-react';
import {
  AccountingConfig,
  AccountingSyncLog,
  ApiAuditLog,
  ContactItem,
  Deal,
  PaymentMethodType,
  PriceListItem,
  SanatpishClientConfig,
  SanatpishSyncState,
  WebsiteIntegration,
  SepidarAuthorityStatus,
} from '../types';
import { crmApi } from '../services/crmApi';
import { formatIRR, toPersianDigits } from '../utils/persian';

interface IntegrationsViewProps {
  accountingConfig: AccountingConfig;
  accountingLogs: AccountingSyncLog[];
  websiteIntegration: WebsiteIntegration;
  sanatpishConfig: SanatpishClientConfig;
  syncState?: SanatpishSyncState;
  apiAuditLogs?: ApiAuditLog[];
  contacts: ContactItem[];
  priceListItems: PriceListItem[];
  deals: Deal[];
  sepidarAuthority: SepidarAuthorityStatus;
  dbMeta: {
    schemaVersion: string;
    storageEngine: string;
    supabaseCompatible: boolean;
    updatedAt: string;
  };
  onRefreshBootstrap: () => Promise<void>;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

export default function IntegrationsView({
  accountingConfig,
  accountingLogs,
  websiteIntegration,
  sanatpishConfig,
  syncState,
  apiAuditLogs = [],
  contacts,
  priceListItems,
  deals,
  dbMeta,
  sepidarAuthority,
  onRefreshBootstrap,
  onShowToast,
}: IntegrationsViewProps) {
  const [activeTab, setActiveTab] = useState<'accounting' | 'website' | 'database'>('website');

  const [sepidarConfig, setSepidarConfig] = useState<{
    configured: boolean;
    baseUrl: string;
    apiKeyHeaderName: string;
    loginTokenHeaderName: string;
    loginTokenPrefix: string;
    apiKeyConfigured: boolean;
    loginTokenConfigured: boolean;
    encryptionReady: boolean;
    updatedAt: string | null;
  } | null>(null);
  const [sepidarBaseUrl, setSepidarBaseUrl] = useState('');
  const [sepidarApiKeyHeaderName, setSepidarApiKeyHeaderName] = useState('X-API-Key');
  const [sepidarLoginTokenHeaderName, setSepidarLoginTokenHeaderName] = useState('Authorization');
  const [sepidarLoginTokenPrefix, setSepidarLoginTokenPrefix] = useState('Bearer');
  const [sepidarApiKeyInput, setSepidarApiKeyInput] = useState('');
  const [sepidarLoginTokenInput, setSepidarLoginTokenInput] = useState('');
  const [isLoadingSepidarConfig, setIsLoadingSepidarConfig] = useState(false);
  const [isSavingSepidarConfig, setIsSavingSepidarConfig] = useState(false);
  const [sepidarConfigError, setSepidarConfigError] = useState('');

  // Live sanatpish.com OAuth2 Client Form
  const [spBaseUrl, setSpBaseUrl] = useState(sanatpishConfig.baseUrl || 'https://sanatpish.com');
  const [spClientId, setSpClientId] = useState(sanatpishConfig.clientId || '');
  const [spClientSecret, setSpClientSecret] = useState('');
  const [isSavingSp, setIsSavingSp] = useState(false);
  const [isPingingSp, setIsPingingSp] = useState(false);
  const [isTestingSp, setIsTestingSp] = useState(false);
  const [isSyncingSp, setIsSyncingSp] = useState(false);
  const [isTogglingPoll, setIsTogglingPoll] = useState(false);

  // Accounting Config Form
  const [providerName, setProviderName] = useState(accountingConfig.providerName);
  const [baseUrl, setBaseUrl] = useState(accountingConfig.baseUrl);
  const [authType, setAuthType] = useState(accountingConfig.authType);
  const [authHeaderName, setAuthHeaderName] = useState(accountingConfig.authHeaderName);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [basicUsername, setBasicUsername] = useState(accountingConfig.basicUsername || '');
  const [pullPricesPath, setPullPricesPath] = useState(accountingConfig.endpoints.pullPricesPath);
  const [pullCustomerBalancePath, setPullCustomerBalancePath] = useState(
    accountingConfig.endpoints.pullCustomerBalancePath
  );
  const [pushCustomerPath, setPushCustomerPath] = useState(
    accountingConfig.endpoints.pushCustomerPath
  );
  const [pushInvoicePath, setPushInvoicePath] = useState(accountingConfig.endpoints.pushInvoicePath);
  const [fieldMapping, setFieldMapping] = useState(accountingConfig.fieldMapping);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(accountingConfig.autoSyncEnabled);
  const [syncIntervalMinutes, setSyncIntervalMinutes] = useState(
    accountingConfig.syncIntervalMinutes
  );

  const [isSavingAcc, setIsSavingAcc] = useState(false);
  const [isTestingAcc, setIsTestingAcc] = useState(false);
  const [isSyncingAcc, setIsSyncingAcc] = useState(false);
  const [pushingDealId, setPushingDealId] = useState<string | null>(null);

  // Website Config Form
  const [siteUrl, setSiteUrl] = useState(websiteIntegration.siteUrl);
  const [webhookUrl, setWebhookUrl] = useState(websiteIntegration.webhookUrl);
  const [subscribedEvents, setSubscribedEvents] = useState<string[]>(
    websiteIntegration.subscribedEvents
  );
  const [newKeyName, setNewKeyName] = useState('');
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [isSavingWeb, setIsSavingWeb] = useState(false);
  const [isTestingWebhook, setIsTestingWebhook] = useState(false);

  // Live API Playground State
  const [pgCustomerId, setPgCustomerId] = useState(contacts[0]?.mobile || contacts[0]?.id || '');
  const [pgOrderSku, setPgOrderSku] = useState(priceListItems[0]?.sku || '');
  const [pgOrderQty, setPgOrderQty] = useState(2);
  const [pgPaymentMethod, setPgPaymentMethod] = useState<PaymentMethodType>('credit');
  const [pgResponse, setPgResponse] = useState<any | null>(null);
  const [isRunningPlayground, setIsRunningPlayground] = useState(false);

  useEffect(() => {
    setProviderName(accountingConfig.providerName);
    setBaseUrl(accountingConfig.baseUrl);
    setAuthType(accountingConfig.authType);
    setAuthHeaderName(accountingConfig.authHeaderName);
    setPullPricesPath(accountingConfig.endpoints.pullPricesPath);
    setPullCustomerBalancePath(accountingConfig.endpoints.pullCustomerBalancePath);
    setPushCustomerPath(accountingConfig.endpoints.pushCustomerPath);
    setPushInvoicePath(accountingConfig.endpoints.pushInvoicePath);
    setFieldMapping(accountingConfig.fieldMapping);
    setAutoSyncEnabled(accountingConfig.autoSyncEnabled);
    setSyncIntervalMinutes(accountingConfig.syncIntervalMinutes);
    setSpBaseUrl(sanatpishConfig.baseUrl || 'https://sanatpish.com');
    setSpClientId(sanatpishConfig.clientId || '');
  }, [accountingConfig, sanatpishConfig]);

  useEffect(() => {
    if (activeTab !== 'accounting') return;
    let active = true;
    setIsLoadingSepidarConfig(true);
    setSepidarConfigError('');
    crmApi.getSepidarCredentialConfig()
      .then((response) => {
        if (!active) return;
        setSepidarConfig(response.data);
        setSepidarBaseUrl(response.data.baseUrl || '');
        setSepidarApiKeyHeaderName(response.data.apiKeyHeaderName || 'X-API-Key');
        setSepidarLoginTokenHeaderName(response.data.loginTokenHeaderName || 'Authorization');
        setSepidarLoginTokenPrefix(response.data.loginTokenPrefix ?? 'Bearer');
      })
      .catch((error: any) => {
        if (active) setSepidarConfigError(error?.message || 'خواندن تنظیمات امن سپیدار ناموفق بود.');
      })
      .finally(() => {
        if (active) setIsLoadingSepidarConfig(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab]);

  const handleSaveSepidarCredentials = async () => {
    setIsSavingSepidarConfig(true);
    setSepidarConfigError('');
    try {
      const response = await crmApi.saveSepidarCredentialConfig({
        baseUrl: sepidarBaseUrl,
        apiKeyHeaderName: sepidarApiKeyHeaderName,
        loginTokenHeaderName: sepidarLoginTokenHeaderName,
        loginTokenPrefix: sepidarLoginTokenPrefix,
        apiKey: sepidarApiKeyInput,
        loginToken: sepidarLoginTokenInput,
      });
      setSepidarConfig(response.data);
      setSepidarApiKeyInput('');
      setSepidarLoginTokenInput('');
      onShowToast('مشخصات سپیدار با رمزنگاری سرور در PostgreSQL ذخیره شد؛ اتصال هنوز فعال نشده است.');
    } catch (error: any) {
      setSepidarConfigError(error?.message || 'ذخیره امن مشخصات سپیدار ناموفق بود.');
    } finally {
      setIsSavingSepidarConfig(false);
    }
  };

  const handleSaveSanatpishOAuth = async () => {
    setIsSavingSp(true);
    try {
      await crmApi.saveSanatpishConfig({
        baseUrl: spBaseUrl,
        clientId: spClientId,
        clientSecret: spClientSecret.trim() || undefined,
      });
      setSpClientSecret('');
      await onRefreshBootstrap();
      onShowToast('تنظیمات OAuth2 سایت sanatpish.com روی سرور ذخیره شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ذخیره تنظیمات سایت');
    } finally {
      setIsSavingSp(false);
    }
  };

  const handlePingSanatpish = async () => {
    setIsPingingSp(true);
    try {
      const res = await crmApi.pingSanatpish();
      await onRefreshBootstrap();
      onShowToast(
        `پینگ /integrations/me موفق بود (${toPersianDigits(res.data?.latencyMs || 0)} میلی‌ثانیه).`
      );
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در پینگ سرور sanatpish.com', 'error');
    } finally {
      setIsPingingSp(false);
    }
  };

  const handleToggleSanatpishPolling = async () => {
    setIsTogglingPoll(true);
    try {
      const nextPaused = !(syncState?.isPaused ?? false);
      const res = await crmApi.toggleSanatpishPolling({ isPaused: nextPaused });
      await onRefreshBootstrap();
      onShowToast(res.message || 'وضعیت همگام‌سازی خودکار تغییر یافت.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در تغییر وضعیت پولر', 'error');
    } finally {
      setIsTogglingPoll(false);
    }
  };

  const handleTestSanatpishOAuth = async () => {
    setIsTestingSp(true);
    try {
      const res = await crmApi.testSanatpishConnection();
      await onRefreshBootstrap();
      const st = res.data?.stats || {};
      onShowToast(
        `اتصال زنده به sanatpish.com تایید شد (${toPersianDigits(st.skus || 0)} کالا · ${toPersianDigits(st.customers || 0)} مشتری · ${toPersianDigits(st.inquiries || 0)} استعلام).`
      );
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در تست اتصال به sanatpish.com', 'error');
    } finally {
      setIsTestingSp(false);
    }
  };

  const handleSyncSanatpishNow = async () => {
    setIsSyncingSp(true);
    try {
      const res = await crmApi.syncSanatpishLive();
      await onRefreshBootstrap();
      const s = res.summary || {};
      onShowToast(
        `همگام‌سازی انجام شد: ${toPersianDigits(s.newInquiries || 0)} استعلام جدید، ${toPersianDigits(s.newCustomers || 0)} مشتری جدید، ${toPersianDigits(s.updatedOrders || 0)} پرداخت.`
      );
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در همگام‌سازی زنده با sanatpish.com', 'error');
    } finally {
      setIsSyncingSp(false);
    }
  };

  useEffect(() => {
    setSiteUrl(websiteIntegration.siteUrl);
    setWebhookUrl(websiteIntegration.webhookUrl);
    setSubscribedEvents(websiteIntegration.subscribedEvents);
  }, [websiteIntegration]);

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    onShowToast(`${label} کپی شد.`);
  };

  const handleSaveAccounting = async () => {
    setIsSavingAcc(true);
    try {
      await crmApi.saveAccountingConfig({
        providerName,
        baseUrl,
        authType,
        authHeaderName,
        apiKeyOrToken: apiKeyInput.trim() || undefined,
        basicUsername,
        endpoints: {
          pullPricesPath,
          pullCustomerBalancePath,
          pushCustomerPath,
          pushInvoicePath,
        },
        fieldMapping,
        autoSyncEnabled,
        syncIntervalMinutes,
      });
      setApiKeyInput('');
      await onRefreshBootstrap();
      onShowToast('تنظیمات API نرم‌افزار حسابداری با موفقیت ذخیره شد.');
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ذخیره تنظیمات حسابداری');
    } finally {
      setIsSavingAcc(false);
    }
  };

  const handleTestAccounting = async () => {
    setIsTestingAcc(true);
    try {
      const res = await crmApi.testAccountingConnection();
      await onRefreshBootstrap();
      onShowToast(res.message || 'اتصال به سرور حسابداری با موفقیت تست شد.');
    } catch (err: any) {
      await onRefreshBootstrap();
      onShowToast(err.message || 'خطا در اتصال به سرور حسابداری');
    } finally {
      setIsTestingAcc(false);
    }
  };

  const handleSyncPrices = async (simulatePct?: number) => {
    setIsSyncingAcc(true);
    try {
      const res = await crmApi.syncAccountingPrices(simulatePct);
      await onRefreshBootstrap();
      onShowToast(
        `همگام‌سازی انجام شد: ${toPersianDigits(res.updatedCount)} کالا در هر ۵ لیست قیمت (A تا E) به‌روز و به وب‌هوک سایت ارسال شد.`
      );
    } catch (err: any) {
      onShowToast(err.message || 'خطا در همگام‌سازی لیست قیمت‌ها');
    } finally {
      setIsSyncingAcc(false);
    }
  };

  const handlePushDeal = async (dealId: string) => {
    setPushingDealId(dealId);
    try {
      const res = await crmApi.pushDealToAccounting(dealId);
      await onRefreshBootstrap();
      onShowToast(res.summary);
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ارسال پیش‌فاکتور به حسابداری');
    } finally {
      setPushingDealId(null);
    }
  };

  const handleSaveWebsite = async () => {
    setIsSavingWeb(true);
    try {
      await crmApi.saveWebsiteConfig({ siteUrl, webhookUrl, subscribedEvents });
      await onRefreshBootstrap();
      onShowToast('تنظیمات اتصال و وب‌هوک سایت sanatpish.com ذخیره شد.');
    } catch (err: any) {
      onShowToast(err.message || 'خطا در ذخیره تنظیمات سایت');
    } finally {
      setIsSavingWeb(false);
    }
  };

  const handleGenerateApiKey = async () => {
    try {
      const res = await crmApi.createApiKey(
        newKeyName.trim() || 'کلید اتصال سایت sanatpish.com'
      );
      setNewlyCreatedKey(res.plaintextKey);
      setNewKeyName('');
      await onRefreshBootstrap();
      onShowToast('کلید API جدید تولید شد؛ لطفاً همین الان کپی و ذخیره کنید.');
    } catch (err: any) {
      onShowToast(err.message || 'خطا در تولید کلید API');
    }
  };

  const handleRevokeKey = async (id: string) => {
    try {
      await crmApi.deleteApiKey(id);
      await onRefreshBootstrap();
      onShowToast('کلید API باطل و حذف شد.');
    } catch (err: any) {
      onShowToast(err.message || 'خطا در حذف کلید');
    }
  };

  const handleTestWebhook = async () => {
    setIsTestingWebhook(true);
    try {
      const res = await crmApi.testWebsiteWebhook();
      await onRefreshBootstrap();
      onShowToast(res.log?.summary || 'بسته وب‌هوک آزمایشی ارسال و ثبت شد.');
    } catch (err: any) {
      onShowToast(err.message || 'خطا در تست وب‌هوک');
    } finally {
      setIsTestingWebhook(false);
    }
  };

  const handleRunPlaygroundPrices = async () => {
    if (!pgCustomerId) return;
    setIsRunningPlayground(true);
    try {
      const res = await crmApi.playgroundFetchPortalPrices(pgCustomerId);
      setPgResponse({ endpoint: `GET /api/v1/portal/prices/${pgCustomerId}`, status: 200, body: res });
    } catch (err: any) {
      setPgResponse({
        endpoint: `GET /api/v1/portal/prices/${pgCustomerId}`,
        status: 'ERROR',
        error: err.message,
      });
    } finally {
      setIsRunningPlayground(false);
    }
  };

  const handleRunPlaygroundOrder = async () => {
    if (!pgCustomerId || !pgOrderSku) return;
    setIsRunningPlayground(true);
    try {
      const res = await crmApi.playgroundSubmitWebsiteOrder({
        customerIdentifier: pgCustomerId,
        paymentMethod: pgPaymentMethod,
        items: [{ sku: pgOrderSku, quantity: pgOrderQty }],
        note: 'سفارش تست ارسال‌شده از شبیه‌ساز API سایت sanatpish.com',
      });
      await onRefreshBootstrap();
      setPgResponse({
        endpoint: 'POST /api/v1/webhooks/website/order',
        status: 201,
        body: res,
      });
      onShowToast('سفارش آزمایشی سایت با موفقیت دریافت و به عنوان معامله در «کاریز سایت» ثبت شد!');
    } catch (err: any) {
      setPgResponse({
        endpoint: 'POST /api/v1/webhooks/website/order',
        status: 'REJECTED',
        error: err.message,
      });
      onShowToast(err.message);
    } finally {
      setIsRunningPlayground(false);
    }
  };

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://crm.sanatpish.com';

  const reactHookSnippet = `// این کد فقط در سرور وب‌سایت اجرا شود؛ کلید API هرگز به مرورگر ارسال نشود.
const CRM_BASE = process.env.CRM_BASE_URL || '${originUrl}';
const CRM_API_KEY = process.env.CRM_WEBSITE_API_KEY;

async function crmRequest(path: string, init: RequestInit = {}) {
  const response = await fetch(new URL(path, CRM_BASE), {
    ...init,
    headers: { 'x-api-key': CRM_API_KEY!, ...(init.headers || {}) },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('CRM API ' + response.status);
  return response.json();
}

// کاتالوگ، موجودی، قیمت مشتری و اسناد رسمی؛ همگی فقط خواندنی از سپیدار
export const getCatalog = () => crmRequest('/api/v1/portal/catalog');
export const getStock = (sku: string) => crmRequest('/api/v1/portal/stock/' + encodeURIComponent(sku));
export const getCustomerPrices = (crmCustomerId: string) => crmRequest('/api/v1/portal/prices/' + encodeURIComponent(crmCustomerId));
export const getCustomerProformas = (crmCustomerId: string) => crmRequest('/api/v1/proformas?customerId=' + encodeURIComponent(crmCustomerId));
export const getCustomerInvoices = (crmCustomerId: string) => crmRequest('/api/v1/invoices?customerId=' + encodeURIComponent(crmCustomerId));

// سایت فقط درخواست مشتری را به CRM می‌فرستد؛ قیمت و موجودی از مرورگر پذیرفته نمی‌شود.
export const submitPriceInquiry = (payload: { externalInquiryId: string; customerIdentifier: string; buyer: { name?: string; mobile?: string; companyName?: string }; items: { sku: string; quantity: number; unit?: string; title?: string }[]; note?: string }) => crmRequest('/api/v1/inquiries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });`;

  return (
    <div className="flex-1 bg-[#f4f6f9] p-5 text-right overflow-y-auto" dir="rtl">
      <div className="max-w-[1400px] mx-auto space-y-5">
        {/* Top Header + Tabs */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200">
            <div>
              <h1 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <ArrowLeftRight className="w-5 h-5 text-[#009688]" />
                <span>مرکز اتصالات: سپیدار، سایت sanatpish.com و PostgreSQL</span>
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                پیکربندی دقیق ورودی‌ها و خروجی‌های CRM به صورت مستقل با REST API و وب‌هوک‌های امضاشده
              </p>
            </div>
          </div>

          <div className="px-4 bg-slate-50 flex items-center gap-1 overflow-x-auto">
            {[
              { id: 'accounting', label: '۱. سپیدار (فقط خواندنی)', icon: ArrowLeftRight },
              { id: 'website', label: '۲. اتصال سایت React (sanatpish.com) و تست زنده API', icon: Globe },
              { id: 'database', label: '۳. دیتابیس JSON و انتقال به Supabase', icon: Database },
            ].map((t) => {
              const Icon = t.icon;
              const isActive = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id as any)}
                  className={`px-4 py-3 text-xs font-semibold flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'border-[#009688] text-[#009688] bg-white'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ==================== TAB 1: ACCOUNTING SOFTWARE API ==================== */}
        {activeTab === 'accounting' && (
          <div className="space-y-4 text-xs">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><h2 className="text-sm font-bold text-slate-900">سپیدار؛ مرجع قطعی اطلاعات تجاری</h2><p className="text-xs text-slate-500 mt-1">CRM فقط درخواست خواندن اطلاعات را ارسال می‌کند و هیچ داده‌ای در سپیدار ایجاد یا اصلاح نمی‌کند.</p></div>
                <span className={sepidarAuthority.connected ? 'rounded-full px-3 py-1.5 bg-emerald-50 text-emerald-700' : 'rounded-full px-3 py-1.5 bg-amber-50 text-amber-800'}>{sepidarAuthority.connected ? 'متصل · فقط خواندنی' : 'در انتظار دریافت API'}</span>
              </div>
              <p className="text-sm text-slate-700 leading-7">{sepidarAuthority.message}</p>

              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-sm text-slate-900">مشخصات دسترسی سپیدار</h3>
                    <p className="text-[11px] text-slate-500 mt-1">API Key و توکن ورود از پیش صادرشده؛ ذخیره رمزگذاری‌شده در دیتابیس CRM</p>
                  </div>
                  <span className={sepidarConfig?.configured ? 'text-emerald-700 text-xs font-semibold' : 'text-amber-700 text-xs font-semibold'}>
                    {sepidarConfig?.configured ? 'مشخصات ذخیره شده' : 'هنوز پیکربندی نشده'}
                  </span>
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-6 text-amber-900">
                  این فرم فقط اطلاعات را در CRM ذخیره می‌کند. هیچ درخواست ورود، POST یا درخواست دیگری به سپیدار ارسال نمی‌شود. فعال‌سازی ارتباط فقط بعد از دریافت مستندات رسمی و تأیید مسیرهای GET انجام خواهد شد.
                </div>

                {isLoadingSepidarConfig ? (
                  <div className="text-xs text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />در حال خواندن تنظیمات امن...</div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <label className="block text-xs font-semibold text-slate-700 space-y-1">
                        <span>آدرس پایه API سپیدار</span>
                        <input type="url" dir="ltr" value={sepidarBaseUrl} onChange={(event) => setSepidarBaseUrl(event.target.value)} placeholder="https://accounting.example.com/api" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-left font-normal" />
                      </label>
                      <label className="block text-xs font-semibold text-slate-700 space-y-1">
                        <span>نام هدر API Key</span>
                        <input type="text" dir="ltr" value={sepidarApiKeyHeaderName} onChange={(event) => setSepidarApiKeyHeaderName(event.target.value)} placeholder="X-API-Key" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-left font-normal" />
                      </label>
                      <label className="block text-xs font-semibold text-slate-700 space-y-1">
                        <span>API Key</span>
                        <input type="password" autoComplete="new-password" dir="ltr" value={sepidarApiKeyInput} onChange={(event) => setSepidarApiKeyInput(event.target.value)} placeholder={sepidarConfig?.apiKeyConfigured ? 'برای جایگزینی، کلید جدید وارد کنید' : 'کلید API سپیدار'} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-left font-normal" />
                        {sepidarConfig?.apiKeyConfigured && <span className="text-emerald-700 font-normal">کلید قبلی ذخیره شده؛ مقدار آن نمایش داده نمی‌شود.</span>}
                      </label>
                      <label className="block text-xs font-semibold text-slate-700 space-y-1">
                        <span>نام هدر توکن ورود</span>
                        <input type="text" dir="ltr" value={sepidarLoginTokenHeaderName} onChange={(event) => setSepidarLoginTokenHeaderName(event.target.value)} placeholder="Authorization" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-left font-normal" />
                      </label>
                      <label className="block text-xs font-semibold text-slate-700 space-y-1">
                        <span>توکن ورود از پیش صادرشده</span>
                        <input type="password" autoComplete="new-password" dir="ltr" value={sepidarLoginTokenInput} onChange={(event) => setSepidarLoginTokenInput(event.target.value)} placeholder={sepidarConfig?.loginTokenConfigured ? 'برای جایگزینی، توکن جدید وارد کنید' : 'توکن صادرشده از سپیدار'} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-left font-normal" />
                        {sepidarConfig?.loginTokenConfigured && <span className="text-emerald-700 font-normal">توکن قبلی ذخیره شده؛ مقدار آن نمایش داده نمی‌شود.</span>}
                      </label>
                      <label className="block text-xs font-semibold text-slate-700 space-y-1">
                        <span>پیشوند توکن (طبق مستندات سپیدار)</span>
                        <input type="text" dir="ltr" value={sepidarLoginTokenPrefix} onChange={(event) => setSepidarLoginTokenPrefix(event.target.value)} placeholder="Bearer" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-left font-normal" />
                      </label>
                    </div>

                    {!sepidarConfig?.encryptionReady && <p className="text-xs text-red-700">کلید رمزنگاری سرور تنظیم نشده است؛ تا تنظیم آن امکان ذخیره کلید و توکن وجود ندارد.</p>}
                    {sepidarConfigError && <p className="text-xs text-red-700">{sepidarConfigError}</p>}

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <p className="text-[11px] text-slate-500">مقادیر محرمانه فقط در سرور رمزگذاری می‌شوند و هرگز دوباره به مرورگر برگردانده نمی‌شوند.</p>
                      <button type="button" onClick={handleSaveSepidarCredentials} disabled={isSavingSepidarConfig || !sepidarConfig?.encryptionReady} className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1c2841] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
                        {isSavingSepidarConfig && <Loader2 className="w-4 h-4 animate-spin" />}
                        ذخیره امن مشخصات
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                {[[ 'کالاها', sepidarAuthority.capabilities.products ],[ 'مشتریان', sepidarAuthority.capabilities.customers ],[ 'قیمت مشتری', sepidarAuthority.capabilities.customerPrices ],[ 'موجودی', sepidarAuthority.capabilities.stock ],[ 'پیش‌فاکتورها', sepidarAuthority.capabilities.proformas ],[ 'فاکتورها', sepidarAuthority.capabilities.invoices ]].map(([label,enabled]) => <div key={String(label)} className="rounded-lg border border-slate-200 p-3 flex items-center justify-between gap-2"><span className="font-semibold">{label}</span><span className={enabled ? 'text-emerald-700' : 'text-slate-400'}>{enabled ? 'فعال' : 'منتظر API'}</span></div>)}
              </div>
              <div className="rounded-lg bg-slate-50 p-4 space-y-2"><div className="font-bold text-slate-800">قواعد اتصال</div><ul className="list-disc pr-5 space-y-1.5 text-slate-600 leading-6"><li>کالا، قیمت و موجودی از سپیدار خوانده می‌شود؛ قیمت اختصاصی با کد حساب مشتری.</li><li>پیش‌فاکتور و فاکتور رسمی در سپیدار صادر می‌شود؛ CRM فقط نمایش و پیگیری می‌کند.</li><li>CRM اطلاعات مشتری، درخواست‌ها، فرصت فروش، فعالیت‌ها، پیامک و ارتباط با سایت را مدیریت می‌کند.</li><li>ارسال اطلاعات از CRM به سپیدار، صدور سند محلی و محاسبه قیمت در CRM ممنوع است.</li></ul></div>
            </div>
          </div>
        )}

        {false && activeTab === 'accounting' && (
          <div className="space-y-5 text-xs">
            {/* Clear Input/Output Architecture Map */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
                <div className="font-bold text-slate-900 flex items-center gap-2">
                  <ArrowDownLeft className="w-4 h-4 text-[#00a86b]" />
                  <span>ورودی‌ها (از نرم‌افزار حسابداری به داخل CRM)</span>
                </div>
                <ul className="space-y-1.5 text-slate-600 leading-relaxed list-disc list-inside">
                  <li>
                    <strong className="text-slate-800">به‌روزرسانی خودکار ۵ لیست قیمت (A تا E):</strong> هر زمان قیمت کالا در حسابداری تغییر کند، از طریق Pull دوره‌ای یا Webhook آنی در CRM آپدیت می‌شود.
                  </li>
                  <li>
                    <strong className="text-slate-800">موجودی لحظه‌ای انبار:</strong> جلوگیری از ثبت سفارش بدون موجودی در پیش‌فاکتور و سایت `sanatpish.com`.
                  </li>
                  <li>
                    <strong className="text-slate-800">مانده حساب، اعتبار مصرف‌شده و وضعیت چک‌ها:</strong> همگام‌سازی با کد تفضیلی مشتری جهت کنترل سقف اعتبار.
                  </li>
                </ul>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
                <div className="font-bold text-slate-900 flex items-center gap-2">
                  <ArrowUpRight className="w-4 h-4 text-blue-600" />
                  <span>خروجی‌ها (از CRM به سمت نرم‌افزار حسابداری)</span>
                </div>
                <ul className="space-y-1.5 text-slate-600 leading-relaxed list-disc list-inside">
                  <li>
                    <strong className="text-slate-800">ثبت مشتری جدید + کد تفضیلی:</strong> ارسال نام، شناسه ملی/اقتصادی، گرید و شرایط پرداخت مشتری به حسابداری.
                  </li>
                  <li>
                    <strong className="text-slate-800">ارسال پیش‌فاکتور / سفارش تاییدشده:</strong> ارسال اقلام معامله با قیمت دقیق گرید مشتری و روش پرداخت (نقدی/اعتباری/چکی) برای صدور فاکتور رسمی.
                  </li>
                  <li>
                    <strong className="text-slate-800">اطلاع‌رسانی به سایت پس از هر سینک:</strong> بلافاصله پس از دریافت قیمت جدید از حسابداری، وب‌هوک به‌روزرسانی قیمت به `sanatpish.com` ارسال می‌شود.
                  </li>
                </ul>
              </div>
            </div>

            {/* Universal Accounting API Config Form */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3.5">
                <div>
                  <h2 className="font-bold text-sm text-slate-900">
                    پیکربندی API نرم‌افزار حسابداری شما
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    آدرس API، کلید دسترسی و نام فیلدهای خروجی نرم‌افزار حسابداری (سپیدار، هلو، حسابفا، محک یا سرویس اختصاصی) را وارد کنید.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSavingAcc}
                    onClick={handleSaveAccounting}
                    className="px-4 py-2 bg-[#1c2841] hover:bg-slate-800 text-white rounded-md font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    {isSavingAcc && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>ذخیره تنظیمات API</span>
                  </button>
                  <button
                    type="button"
                    disabled={isTestingAcc}
                    onClick={handleTestAccounting}
                    className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-md font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    {isTestingAcc ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 text-[#009688]" />
                    )}
                    <span>تست اتصال واقعی</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">نام سیستم حسابداری</label>
                  <input
                    type="text"
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                    placeholder="مثال: سپیدار / هلو / حسابفا"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    آدرس پایه API حسابداری (Base URL)
                  </label>
                  <input
                    type="url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://accounting.yourdomain.com"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">روش احراز هویت (Auth)</label>
                  <select
                    value={authType}
                    onChange={(e) => setAuthType(e.target.value as any)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    <option value="bearer">Authorization: Bearer Token</option>
                    <option value="api_key_header">هدر اختصاصی (API Key Header)</option>
                    <option value="basic">Basic Auth (نام کاربری و رمز)</option>
                    <option value="query_param">پارامتر در آدرس (Query Param)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {authType === 'basic' ? 'نام کاربری Basic' : 'نام هدر / پارامتر'}
                  </label>
                  <input
                    type="text"
                    value={authType === 'basic' ? basicUsername : authHeaderName}
                    onChange={(e) =>
                      authType === 'basic'
                        ? setBasicUsername(e.target.value)
                        : setAuthHeaderName(e.target.value)
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    کلید API / توکن حسابداری{' '}
                    {accountingConfig.hasApiKeyOrToken && (
                      <span className="text-emerald-700 font-normal">
                        (ذخیره‌شده: {accountingConfig.apiKeyOrTokenMasked})
                      </span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="برای ثبت یا تغییر، کلید جدید را وارد کنید"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                    dir="ltr"
                  />
                </div>
              </div>

              {/* Endpoint Paths */}
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="font-bold text-slate-800">مسیرهای Endpoint ورودی و خروجی در حسابداری:</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      ورودی: دریافت لیست قیمت‌ها (GET)
                    </label>
                    <input
                      type="text"
                      value={pullPricesPath}
                      onChange={(e) => setPullPricesPath(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono text-left"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      ورودی: مانده حساب مشتری (GET)
                    </label>
                    <input
                      type="text"
                      value={pullCustomerBalancePath}
                      onChange={(e) => setPullCustomerBalancePath(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono text-left"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      خروجی: ارسال مشتری جدید (POST)
                    </label>
                    <input
                      type="text"
                      value={pushCustomerPath}
                      onChange={(e) => setPushCustomerPath(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono text-left"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      خروجی: ارسال پیش‌فاکتور (POST)
                    </label>
                    <input
                      type="text"
                      value={pushInvoicePath}
                      onChange={(e) => setPushInvoicePath(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono text-left"
                      dir="ltr"
                    />
                  </div>
                </div>
              </div>

              {/* Field Mapping */}
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="font-bold text-slate-800">
                  نگاشت نام فیلدهای JSON خروجی حسابداری به CRM:
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {[
                    { key: 'skuField', label: 'کد کالا (SKU)' },
                    { key: 'titleField', label: 'نام کالا' },
                    { key: 'stockField', label: 'موجودی انبار' },
                    { key: 'basePriceField', label: 'قیمت پایه' },
                    { key: 'gradeAField', label: 'فیلد گرید A' },
                    { key: 'gradeBField', label: 'فیلد گرید B' },
                    { key: 'gradeCField', label: 'فیلد گرید C' },
                    { key: 'gradeDField', label: 'فیلد گرید D' },
                    { key: 'gradeEField', label: 'فیلد گرید E' },
                    { key: 'unitField', label: 'واحد کالا' },
                  ].map((f) => (
                    <div key={f.key}>
                      <label className="block text-[11px] text-slate-600 mb-1">{f.label}</label>
                      <input
                        type="text"
                        value={(fieldMapping as any)[f.key] || ''}
                        onChange={(e) =>
                          setFieldMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono text-left text-[11px]"
                        dir="ltr"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Sync Controls & Incoming Webhook Info */}
              <div className="pt-4 border-t border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoSyncEnabled}
                      onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                      className="accent-[#009688] w-4 h-4"
                    />
                    <span className="font-semibold text-slate-800">همگام‌سازی خودکار قیمت‌ها هر</span>
                  </label>
                  <input
                    type="number"
                    min="5"
                    value={syncIntervalMinutes}
                    onChange={(e) => setSyncIntervalMinutes(Number(e.target.value) || 30)}
                    className="w-16 px-2 py-1 border border-slate-300 rounded font-mono text-center"
                  />
                  <span className="text-slate-600">دقیقه</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSyncingAcc}
                    onClick={() => handleSyncPrices(undefined)}
                    className="px-4 py-2 bg-[#00a86b] hover:bg-[#008f5a] text-white rounded-md font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAcc ? 'animate-spin' : ''}`} />
                    <span>دریافت زنده لیست قیمت از حسابداری</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSyncingAcc}
                    onClick={() => handleSyncPrices(5)}
                    className="px-3.5 py-2 bg-white border border-[#009688] text-[#009688] hover:bg-teal-50 rounded-md font-semibold cursor-pointer"
                  >
                    تست شبیه‌سازی تغییر قیمت حسابداری (+۵٪)
                  </button>
                </div>
              </div>

              {/* Inbound Webhook Endpoint for Instant Push from Accounting */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="font-bold text-slate-800">
                    آدرس وب‌هوک ورودی آنی از حسابداری به CRM (برای آپدیت لحظه‌ای قیمت):
                  </div>
                  <div className="font-mono text-[11px] text-slate-700 break-all" dir="ltr">
                    POST {originUrl}/api/integrations/accounting/webhook/price-update
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono" dir="ltr">
                    Header: x-accounting-secret: {accountingConfig.incomingWebhookSecret}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      `${originUrl}/api/integrations/accounting/webhook/price-update`,
                      'آدرس وب‌هوک ورودی حسابداری'
                    )
                  }
                  className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded font-medium flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>کپی آدرس</span>
                </button>
              </div>
            </div>

            {/* Outbound Push Deals + Logs Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Outbound Deals to Accounting */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-slate-800">
                  خروجی پیش‌فاکتور معاملات به حسابداری
                </div>
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {deals.map((d) => (
                    <div key={d.id} className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{d.title}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                          {toPersianDigits(formatIRR(d.amount))} ریال · گرید {d.gradeCode || 'E'}
                        </div>
                      </div>
                      {d.accountingSyncStatus === 'synced' ? (
                        <span className="text-emerald-700 font-semibold text-[11px] shrink-0">
                          ارسال‌شده ({d.accountingInvoiceNo || 'تایید'})
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={pushingDealId === d.id}
                          onClick={() => handlePushDeal(d.id)}
                          className="px-3 py-1.5 bg-[#1c2841] hover:bg-slate-800 text-white rounded text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          {pushingDealId === d.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Send className="w-3 h-3" />
                          )}
                          <span>ارسال به حسابداری</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Accounting Sync Logs */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-slate-800">
                  تاریخچه ورودی و خروجی حسابداری (Sync Logs)
                </div>
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {accountingLogs.map((log) => (
                    <div key={log.id} className="p-3 flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-bold text-[11px] ${
                              log.direction === 'INBOUND' ? 'text-[#00a86b]' : 'text-blue-700'
                            }`}
                          >
                            {log.direction === 'INBOUND' ? 'ورودی از حسابداری' : 'خروجی به حسابداری'}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-[11px] text-slate-500">{log.timestamp}</span>
                        </div>
                        <div className="text-slate-800 leading-relaxed">{log.summary}</div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          log.status === 'success' ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {log.status === 'success' ? 'موفق' : 'خطا'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: WEBSITE (sanatpish.com) REACT API ==================== */}
        {activeTab === 'website' && (
          <div className="space-y-5 text-xs">
            {/* Live OAuth2 Connector to sanatpish.com API */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                    <Globe className="w-4 h-4 text-[#009688]" />
                    <span>اتصال زنده OAuth2 به سایت sanatpish.com (دریافت استعلام‌ها، مشتریان و ۱۰٬۴۳۸ کالا)</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    مشخصات Client ID و Client Secret صرفاً در سمت سرور نگهداری می‌شوند و برای دریافت توکن از
                    POST /api/v1/auth/token استفاده می‌گردند.
                  </p>
                </div>
                {sanatpishConfig.lastSyncStatus === 'success' && (
                  <span className="text-[11px] font-semibold text-emerald-700">
                    متصل ({toPersianDigits(sanatpishConfig.connectedScopes.length)} دسترسی فعال)
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">آدرس پایه سایت</label>
                  <input
                    type="url"
                    dir="ltr"
                    value={spBaseUrl}
                    onChange={(e) => setSpBaseUrl(e.target.value)}
                    placeholder="https://sanatpish.com"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Client ID</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={spClientId}
                    onChange={(e) => setSpClientId(e.target.value)}
                    placeholder="spc_..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Client Secret{' '}
                    {sanatpishConfig.hasClientSecret && (
                      <span className="text-emerald-700 font-normal">
                        (ذخیره‌شده روی سرور: {sanatpishConfig.clientSecretMasked})
                      </span>
                    )}
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    value={spClientSecret}
                    onChange={(e) => setSpClientSecret(e.target.value)}
                    placeholder={
                      sanatpishConfig.hasClientSecret
                        ? 'برای تغییر، کلید جدید وارد کنید...'
                        : 'spc_sec_...'
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="text-[11px] text-slate-600">
                  {sanatpishConfig.lastSyncMessage || 'آماده اتصال زنده به sanatpish.com'}
                  {sanatpishConfig.lastSyncAt ? ` · ${sanatpishConfig.lastSyncAt}` : ''}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={isSavingSp}
                    onClick={handleSaveSanatpishOAuth}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-md font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isSavingSp ? 'در حال ذخیره...' : 'ذخیره مشخصات اتصال'}
                  </button>
                  <button
                    type="button"
                    disabled={isPingingSp}
                    onClick={handlePingSanatpish}
                    className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-md font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {isPingingSp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>پینگ زنده (/integrations/me)</span>
                  </button>
                  <button
                    type="button"
                    disabled={isTestingSp}
                    onClick={handleTestSanatpishOAuth}
                    className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-md font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isTestingSp ? 'در حال تست...' : 'تست کامل مسیرها'}
                  </button>
                  <button
                    type="button"
                    disabled={isSyncingSp}
                    onClick={handleSyncSanatpishNow}
                    className="px-4 py-2 bg-[#00a86b] hover:bg-[#008f5a] text-white rounded-md font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSp ? 'animate-spin' : ''}`} />
                    <span>بازیابی و همگام‌سازی کامل</span>
                  </button>
                </div>
              </div>

              {/* 15s Poller Live Telemetry & Control Card */}
              {syncState && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="font-bold text-slate-900 flex items-center gap-2">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          syncState.isPaused
                            ? 'bg-amber-500'
                            : syncState.consecutiveFailures > 0
                              ? 'bg-rose-500'
                              : 'bg-emerald-500'
                        }`}
                      />
                      <span>
                        همگام‌سازی خودکار پس‌زمینه (هر {toPersianDigits(syncState.intervalSeconds)} ثانیه):{' '}
                        {syncState.isPaused ? 'مکث‌شده' : 'فعال'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                      <span>آخرین بررسی: {syncState.lastPollAt || '—'}</span>
                      <span>آخرین موفقیت: {syncState.lastSuccessfulPollAt || '—'}</span>
                      <span>کل چرخه‌ها: {toPersianDigits(syncState.stats.totalPolls)}</span>
                      <span>استعلام واردشده: {toPersianDigits(syncState.stats.newInquiriesImported)}</span>
                      <span>مشتری واردشده: {toPersianDigits(syncState.stats.newCustomersImported)}</span>
                      <span>رفع تعارض 409: {toPersianDigits(syncState.stats.conflictsRecovered)}</span>
                      {syncState.consecutiveFailures > 0 && (
                        <span className="text-rose-700 font-semibold">
                          خطای متوالی: {toPersianDigits(syncState.consecutiveFailures)}
                        </span>
                      )}
                    </div>
                    {syncState.lastError && (
                      <div className="text-[11px] text-rose-600">{syncState.lastError}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isTogglingPoll}
                    onClick={handleToggleSanatpishPolling}
                    className={`px-3.5 py-2 rounded-md font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      syncState.isPaused
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                    }`}
                  >
                    {syncState.isPaused ? (
                      <>
                        <PlayIcon className="w-3.5 h-3.5" />
                        <span>ادامه همگام‌سازی ۱۵ ثانیه‌ای</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>مکث همگام‌سازی ۱۵ ثانیه‌ای</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {/* Ready vs Missing Endpoints Matrix + Incoming Webhook Contracts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                  <div className="font-bold text-slate-900">
                    وضعیت مسیرهای API سمت سایت sanatpish.com
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded px-2.5 py-1.5">
                      <span className="font-mono text-slate-800" dir="ltr">
                        POST /auth/token · GET /integrations/me · GET /catalog/skus
                      </span>
                      <span className="text-emerald-700 font-semibold shrink-0">متصل و آماده</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded px-2.5 py-1.5">
                      <span className="font-mono text-slate-800" dir="ltr">
                        GET /customers · PATCH /customers/{'{crm:|profile:}id'}
                      </span>
                      <span className="text-emerald-700 font-semibold shrink-0">متصل و آماده</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded px-2.5 py-1.5">
                      <span className="font-mono text-slate-800" dir="ltr">
                        GET /inquiries · POST /inquiries/{'{id}'}/response · GET /quotes · GET /orders
                      </span>
                      <span className="text-emerald-700 font-semibold shrink-0">متصل و آماده</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                      <span className="text-amber-900">
                        انتشار فاکتور نهایی به سایت، رویدادهای FORZA، سبد خرید/پرداخت لحظه‌ای و تیکتینگ
                      </span>
                      <span className="text-amber-800 font-semibold shrink-0">Pending (نیازمند API/Webhook سایت)</span>
                    </div>
                  </div>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                  <div className="font-bold text-slate-900">
                    قرارداد ۵ وب‌هوک ورودی آماده در CRM (برای تیم فنی سایت)
                  </div>
                  <div className="space-y-1.5 font-mono text-[11px]" dir="ltr">
                    {[
                      '/api/v1/websites/sanatpish/events/customer-decision',
                      '/api/v1/websites/sanatpish/events/cart-checkout',
                      '/api/v1/websites/sanatpish/events/payment',
                      '/api/v1/websites/sanatpish/events/forza',
                      '/api/v1/websites/sanatpish/events/support',
                    ].map((whPath) => (
                      <div
                        key={whPath}
                        className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded px-2.5 py-1"
                      >
                        <span className="truncate text-slate-700">POST {whPath}</span>
                        <button
                          type="button"
                          onClick={() => copyText(`${originUrl}${whPath}`, 'آدرس وب‌هوک')}
                          className="text-teal-700 hover:underline font-sans text-[10.5px] shrink-0 cursor-pointer"
                        >
                          کپی
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="text-[10.5px] text-slate-500">
                    احراز هویت وب‌هوک‌ها از طریق هدر <span className="font-mono" dir="ltr">x-sanatpish-webhook-signature</span> (HMAC-SHA256 با <span className="font-mono" dir="ltr">SANATPISH_WEBHOOK_SECRET</span>) یا <span className="font-mono" dir="ltr">x-webhook-secret</span> انجام می‌شود.
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* API Keys Management */}
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
                <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <Key className="w-4 h-4 text-[#009688]" />
                  <span>مدیریت کلیدهای API سایت sanatpish.com</span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    placeholder="نام کلید (مثلاً: سرور اصلی React sanatpish.com)"
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={handleGenerateApiKey}
                    className="px-4 py-2 bg-[#00a86b] hover:bg-[#008f5a] text-white rounded-md font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>تولید کلید جدید</span>
                  </button>
                </div>

                {newlyCreatedKey && (
                  <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-md space-y-1.5">
                    <div className="font-bold text-emerald-900">
                      کلید جدید تولید شد (به دلایل امنیتی فقط همین یک بار نمایش داده می‌شود):
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-white border border-emerald-200 rounded p-2">
                      <code className="font-mono text-[11px] text-slate-900 break-all" dir="ltr">
                        {newlyCreatedKey}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyText(newlyCreatedKey, 'کلید API')}
                        className="px-2.5 py-1 bg-emerald-600 text-white rounded text-[11px] font-semibold cursor-pointer shrink-0"
                      >
                        کپی کلید
                      </button>
                    </div>
                  </div>
                )}

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                  {websiteIntegration.apiKeys.map((k) => (
                    <div key={k.id} className="p-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-slate-900">{k.name}</div>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5" dir="ltr">
                          {k.preview} · ایجاد: {k.createdAt}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevokeKey(k.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer"
                        title="ابطال کلید"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Outbound Webhook Settings */}
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
                <div className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <Webhook className="w-4 h-4 text-[#009688]" />
                  <span>وب‌هوک خروجی به سایت sanatpish.com</span>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">آدرس وب‌سایت</label>
                    <input
                      type="url"
                      value={siteUrl}
                      onChange={(e) => setSiteUrl(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      آدرس دریافت وب‌هوک در سایت شما (Webhook URL)
                    </label>
                    <input
                      type="url"
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono text-left"
                      dir="ltr"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1.5">
                      رویدادهای ارسال خودکار به سایت:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { id: 'price_list.updated', label: 'تغییر قیمت در لیست‌ها' },
                        { id: 'customer.grade_changed', label: 'تغییر گرید مشتری' },
                        { id: 'customer.payment_changed', label: 'تغییر سقف اعتبار/پرداخت' },
                        { id: 'portal.provisioned', label: 'افتتاح یا تعلیق پنل مشتری' },
                      ].map((ev) => (
                        <label
                          key={ev.id}
                          className="flex items-center gap-2 p-2 border border-slate-200 rounded cursor-pointer hover:bg-slate-50"
                        >
                          <input
                            type="checkbox"
                            checked={subscribedEvents.includes(ev.id)}
                            onChange={() =>
                              setSubscribedEvents((prev) =>
                                prev.includes(ev.id)
                                  ? prev.filter((x) => x !== ev.id)
                                  : [...prev, ev.id]
                              )
                            }
                            className="accent-[#009688]"
                          />
                          <span>{ev.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isSavingWeb}
                      onClick={handleSaveWebsite}
                      className="px-4 py-2 bg-[#1c2841] hover:bg-slate-800 text-white rounded-md font-semibold cursor-pointer"
                    >
                      ذخیره تنظیمات وب‌هوک
                    </button>
                    <button
                      type="button"
                      disabled={isTestingWebhook}
                      onClick={handleTestWebhook}
                      className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-md font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      {isTestingWebhook && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>ارسال وب‌هوک آزمایشی</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* LIVE INTERACTIVE API PLAYGROUND */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h2 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                    <Play className="w-4 h-4 text-[#00a86b]" />
                    <span>شبیه‌ساز زنده API سایت React (تست واقعی Endpointهای /api/v1/*)</span>
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    همین الان ببینید سایت `sanatpish.com` چه داده‌ای از CRM می‌گیرد و چگونه سفارش مشتری مستقیماً در «کاریز سایت» ثبت می‌شود.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">انتخاب مشتری</label>
                  <select
                    value={pgCustomerId}
                    onChange={(e) => setPgCustomerId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    {contacts.map((c) => (
                      <option key={c.id} value={c.mobile || c.id}>
                        {c.name} (گرید {c.gradeCode || 'E'} · {c.portalAccount?.enabled ? 'پنل فعال' : 'پنل خاموش'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">کالا جهت تست سفارش سایت</label>
                  <select
                    value={pgOrderSku}
                    onChange={(e) => setPgOrderSku(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-md bg-white"
                  >
                    {priceListItems.map((it) => (
                      <option key={it.id} value={it.sku}>
                        {it.sku} — {it.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">تعداد</label>
                    <input
                      type="number"
                      min="1"
                      value={pgOrderQty}
                      onChange={(e) => setPgOrderQty(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-md font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">روش پرداخت</label>
                    <select
                      value={pgPaymentMethod}
                      onChange={(e) => setPgPaymentMethod(e.target.value as PaymentMethodType)}
                      className="w-full px-2 py-2 border border-slate-300 rounded-md bg-white"
                    >
                      <option value="cash">نقدی</option>
                      <option value="credit">اعتباری</option>
                      <option value="check">چکی</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isRunningPlayground}
                    onClick={handleRunPlaygroundPrices}
                    className="flex-1 px-3 py-2 bg-[#1c2841] hover:bg-slate-800 text-white rounded-md font-semibold cursor-pointer whitespace-nowrap"
                  >
                    دریافت قیمت پنل
                  </button>
                  <button
                    type="button"
                    disabled={isRunningPlayground}
                    onClick={handleRunPlaygroundOrder}
                    className="flex-1 px-3 py-2 bg-[#00a86b] hover:bg-[#008f5a] text-white rounded-md font-semibold cursor-pointer whitespace-nowrap"
                  >
                    ثبت سفارش سایت
                  </button>
                </div>
              </div>

              {pgResponse && (
                <div className="rounded-lg border border-slate-300 overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-800 text-slate-200 font-mono text-[11px] flex items-center justify-between" dir="ltr">
                    <span>{pgResponse.endpoint}</span>
                    <span
                      className={
                        pgResponse.status === 200 || pgResponse.status === 201
                          ? 'text-emerald-400 font-bold'
                          : 'text-red-400 font-bold'
                      }
                    >
                      HTTP {pgResponse.status}
                    </span>
                  </div>
                  <pre
                    className="p-3.5 bg-slate-950 text-emerald-300 text-[11px] font-mono overflow-x-auto max-h-72 text-left"
                    dir="ltr"
                  >
                    {JSON.stringify(pgResponse.body || { error: pgResponse.error }, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            {/* Ready React Code Snippet + Webhook Logs */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Code2 className="w-4 h-4 text-[#009688]" />
                    <span>کد آماده اتصال برای پروژه React شما (sanatpish.com)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(reactHookSnippet, 'کد اتصال React')}
                    className="text-[#009688] hover:underline font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>کپی کد</span>
                  </button>
                </div>
                <pre
                  className="p-4 bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto text-left leading-relaxed"
                  dir="ltr"
                >
                  {reactHookSnippet}
                </pre>
              </div>

              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-slate-800">
                  تاریخچه وب‌هوک‌های خروجی به سایت
                </div>
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {websiteIntegration.webhookLogs.map((w) => (
                    <div key={w.id} className="p-3 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-800 text-[11px]">{w.event}</span>
                        <span
                          className={`text-[11px] font-semibold ${
                            w.status === 'delivered'
                              ? 'text-emerald-700'
                              : w.status === 'failed'
                              ? 'text-red-600'
                              : 'text-amber-700'
                          }`}
                        >
                          {w.status === 'delivered'
                            ? 'ارسال موفق'
                            : w.status === 'failed'
                            ? 'خطا'
                            : 'ثبت در صف همگام‌سازی'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">{w.summary}</div>
                      <div className="text-[10px] text-slate-400">{w.timestamp}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Redacted API Audit Logs Table (Sanatpish Outbound / Poller / Inbound Webhooks) */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="font-bold text-slate-900 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#009688]" />
                  <span>گزارش ممیزی درخواست‌های API و وب‌هوک‌ها (بدون نمایش کلید یا توکن)</span>
                </div>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {toPersianDigits(apiAuditLogs.length)} رکورد اخیر
                </span>
              </div>

              {apiAuditLogs.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  هنوز تراکنش API ثبت نشده است. با پینگ، همگام‌سازی یا دریافت وب‌هوک، گزارش‌ها اینجا ثبت می‌شوند.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-[11px] text-right border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                      <tr>
                        <th className="py-2 px-3">زمان</th>
                        <th className="py-2 px-3">جهت</th>
                        <th className="py-2 px-3">مسیر</th>
                        <th className="py-2 px-3">کد وضعیت</th>
                        <th className="py-2 px-3">تاخیر</th>
                        <th className="py-2 px-3">نتیجه / خلاصه</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {apiAuditLogs.slice(0, 40).map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 tabular-nums text-slate-500 whitespace-nowrap">
                            {log.timestamp}
                          </td>
                          <td className="py-2 px-3 font-mono text-[10.5px] whitespace-nowrap">
                            {log.direction}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-800 whitespace-nowrap" dir="ltr">
                            {log.method} {log.path}
                          </td>
                          <td className="py-2 px-3 tabular-nums font-bold whitespace-nowrap">
                            <span
                              className={
                                log.statusCode >= 200 && log.statusCode < 300
                                  ? 'text-emerald-700'
                                  : log.statusCode === 409
                                    ? 'text-amber-700'
                                    : 'text-rose-600'
                              }
                            >
                              {log.statusCode}
                            </span>
                          </td>
                          <td className="py-2 px-3 tabular-nums text-slate-500 whitespace-nowrap">
                            {toPersianDigits(log.durationMs)} ms
                          </td>
                          <td className="py-2 px-3 text-slate-700 max-w-md truncate">
                            {log.summary}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB 3: JSON DB & SUPABASE MIGRATION ==================== */}
        {activeTab === 'database' && (
          <div className="space-y-5 text-xs">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="font-bold text-sm text-slate-900">
                    ذخیره‌سازی فعلی: دیتابیس فایل JSON سمت سرور (آماده مهاجرت مستقیم به Supabase)
                  </h2>
                  <p className="text-slate-600 mt-1">
                    تمام اطلاعات مشتریان، ۵ لیست قیمت، شرایط پرداخت، معاملات و لاگ‌ها به‌صورت دائمی در ساختار رابطه‌ای استاندارد ذخیره می‌شوند و پس از رفرش یا ری‌استارت حفظ می‌گردند.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href="/api/crm/supabase-schema"
                    download="sanatpish-crm-supabase-schema.sql"
                    className="px-4 py-2 bg-[#00a86b] hover:bg-[#008f5a] text-white rounded-md font-semibold flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    <span>دانلود اسکریپت SQL برای Supabase</span>
                  </a>
                  <a
                    href="/api/crm/database-backup"
                    download="sanatpish-crm-backup.json"
                    className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-md font-semibold flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    <span>دانلود بکاپ کامل JSON</span>
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="p-3.5 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">موتور فعلی</div>
                  <div className="font-mono font-bold text-slate-900 mt-1">{dbMeta.storageEngine}</div>
                </div>
                <div className="p-3.5 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">مشتریان ثبت‌شده</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-1 text-base">
                    {toPersianDigits(contacts.length)}
                  </div>
                </div>
                <div className="p-3.5 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">کالاهای کاتالوگ</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-1 text-base">
                    {toPersianDigits(priceListItems.length)}
                  </div>
                </div>
                <div className="p-3.5 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">معاملات فعال</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-1 text-base">
                    {toPersianDigits(deals.length)}
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2">
                <div className="font-bold text-slate-800">
                  مسیر انتقال سریع از JSON به Supabase در فاز بعد:
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-slate-600 leading-relaxed">
                  <li>فایل SQL بالا را در بخش SQL Editor پروژه Supabase خود اجرا کنید تا تمام جداول (`price_lists`, `price_list_items`, `contacts`, `deals`, `api_keys`, `integration_logs`) ساخته شوند.</li>
                  <li>فایل بکاپ JSON را وارد جداول کنید و کلید `SUPABASE_URL` و `SUPABASE_SERVICE_ROLE_KEY` را در متغیرهای محیطی سرور قرار دهید.</li>
                  <li>هیچ تغییری در فرانت‌اند یا APIهای سایت `sanatpish.com` لازم نیست؛ تمام قراردادهای داده دقیقاً یکسان طراحی شده‌اند.</li>
                </ol>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
