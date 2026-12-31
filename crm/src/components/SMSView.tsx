import React, { useState, useMemo } from 'react';
import {
  MessageSquare,
  Send,
  Plus,
  Search,
  Filter,
  RotateCw,
  Download,
  CheckCheck,
  Check,
  Clock,
  AlertCircle,
  MoreHorizontal,
  ChevronRight,
  ChevronLeft,
  Smartphone,
  Sparkles,
  Zap,
  Trash2,
  Copy,
  ExternalLink,
  Tag,
  ArrowRight,
  ArrowUpDown,
  User,
  Building,
  CreditCard,
  Settings,
  Shield,
  PhoneCall,
  CheckCircle,
} from 'lucide-react';
import {
  SMSItem,
  SMSReceivedItem,
  SMSTemplate,
  SMSLine,
  SMSAutomationRule,
  SmsGatewayConfig,
  SmsProviderType,
  Deal,
  ContactItem,
  Pipeline,
  CrmBootstrapData,
} from '../types';
import { toPersianDigits, formatPersianNumber } from '../utils/persian';
import { crmApi } from '../services/crmApi';
import SendSMSModal from './SendSMSModal';
import SMSDetailModal from './SMSDetailModal';
import AddSMSTemplateModal from './AddSMSTemplateModal';
import AddSMSLineModal from './AddSMSLineModal';
import SMSRechargeModal from './SMSRechargeModal';
import AddSMSAutomationModal from './AddSMSAutomationModal';

interface SMSViewProps {
  deals: Deal[];
  contacts?: ContactItem[];
  pipelines?: Pipeline[];
  initialSentSMS?: SMSItem[];
  bootstrap?: CrmBootstrapData;
  onRefreshBootstrap?: () => Promise<void>;
  onOpenDeal?: (deal: Deal) => void;
  onBackToDeals?: () => void;
  onOpenAddDeal?: () => void;
  onCreateDeal?: (dealData: Partial<Deal>) => void;
  initialTargetDeal?: Deal | null;
}

type SMSTab = 'sent' | 'received' | 'templates' | 'lines' | 'automations' | 'campaign';

export default function SMSView({
  deals,
  contacts = [],
  pipelines = [],
  initialSentSMS = [],
  bootstrap,
  onRefreshBootstrap,
  onOpenDeal,
  onBackToDeals,
  onOpenAddDeal,
  onCreateDeal,
  initialTargetDeal,
}: SMSViewProps) {
  // Navigation tabs
  const [activeTab, setActiveTab] = useState<SMSTab>('sent');

  // Master data states synced with server
  const [sentSMSList, setSentSMSList] = useState<SMSItem[]>(bootstrap?.smsMessages || initialSentSMS);
  const [receivedSMSList, setReceivedSMSList] = useState<SMSReceivedItem[]>(bootstrap?.smsReceived || []);
  const [templates, setTemplates] = useState<SMSTemplate[]>(bootstrap?.smsTemplates || []);
  const [lines, setLines] = useState<SMSLine[]>(bootstrap?.smsLines || []);
  const [automations, setAutomations] = useState<SMSAutomationRule[]>(bootstrap?.smsAutomationRules || []);

  // Credit balance from real gateway config
  const [creditCount, setCreditCount] = useState(
    bootstrap?.smsGatewayConfig?.lastBalanceSmsCount ?? 0
  );
  const [creditRials, setCreditRials] = useState(
    bootstrap?.smsGatewayConfig?.lastBalanceRials ?? 0
  );

  // Gateway Configuration Form State
  const [gwProvider, setGwProvider] = useState<SmsProviderType>(
    bootstrap?.smsGatewayConfig?.provider || 'kavenegar'
  );
  const [gwProviderLabel, setGwProviderLabel] = useState(
    bootstrap?.smsGatewayConfig?.providerLabel || 'کاوه‌نگار (Kavenegar)'
  );
  const [gwEnabled, setGwEnabled] = useState(Boolean(bootstrap?.smsGatewayConfig?.enabled));
  const [gwApiKey, setGwApiKey] = useState(bootstrap?.smsGatewayConfig?.apiKey || '');
  const [gwUsername, setGwUsername] = useState(bootstrap?.smsGatewayConfig?.username || '');
  const [gwPassword, setGwPassword] = useState(bootstrap?.smsGatewayConfig?.password || '');
  const [gwDefaultLine, setGwDefaultLine] = useState(
    bootstrap?.smsGatewayConfig?.defaultLineNumber || ''
  );
  const [gwCustomSendUrl, setGwCustomSendUrl] = useState(
    bootstrap?.smsGatewayConfig?.customSendUrl || ''
  );
  const [gwCustomMethod, setGwCustomMethod] = useState<'GET' | 'POST'>(
    bootstrap?.smsGatewayConfig?.customSendMethod || 'POST'
  );
  const [gwCustomBodyTemplate, setGwCustomBodyTemplate] = useState(
    bootstrap?.smsGatewayConfig?.customBodyTemplate ||
      '{"from":"{from}","to":"{to}","message":"{message}","apiKey":"{apiKey}"}'
  );
  const [gwCustomHeadersJson, setGwCustomHeadersJson] = useState(
    bootstrap?.smsGatewayConfig?.customHeadersJson || ''
  );
  const [gwCustomBalanceUrl, setGwCustomBalanceUrl] = useState(
    bootstrap?.smsGatewayConfig?.customBalanceUrl || ''
  );
  const [gwWebhookSecret, setGwWebhookSecret] = useState(
    bootstrap?.smsGatewayConfig?.webhookSecret || ''
  );
  const [gwStatusMessage, setGwStatusMessage] = useState(
    bootstrap?.smsGatewayConfig?.lastStatusMessage || ''
  );
  const [isTestingGateway, setIsTestingGateway] = useState(false);
  const [testInboundFrom, setTestInboundFrom] = useState('09123456789');
  const [testInboundMsg, setTestInboundMsg] = useState('سلام، لیست قیمت روز ورق و سرامیک را ارسال بفرمایید.');

  React.useEffect(() => {
    if (!bootstrap) return;
    if (bootstrap.smsMessages) setSentSMSList(bootstrap.smsMessages);
    if (bootstrap.smsReceived) setReceivedSMSList(bootstrap.smsReceived);
    if (bootstrap.smsTemplates) setTemplates(bootstrap.smsTemplates);
    if (bootstrap.smsLines) setLines(bootstrap.smsLines);
    if (bootstrap.smsAutomationRules) setAutomations(bootstrap.smsAutomationRules);
    if (bootstrap.smsGatewayConfig) {
      setCreditCount(bootstrap.smsGatewayConfig.lastBalanceSmsCount ?? 0);
      setCreditRials(bootstrap.smsGatewayConfig.lastBalanceRials ?? 0);
      setGwProvider(bootstrap.smsGatewayConfig.provider || 'kavenegar');
      setGwProviderLabel(bootstrap.smsGatewayConfig.providerLabel || '');
      setGwEnabled(Boolean(bootstrap.smsGatewayConfig.enabled));
      setGwUsername(bootstrap.smsGatewayConfig.username || '');
      setGwDefaultLine(bootstrap.smsGatewayConfig.defaultLineNumber || '');
      setGwCustomSendUrl(bootstrap.smsGatewayConfig.customSendUrl || '');
      setGwCustomMethod(bootstrap.smsGatewayConfig.customSendMethod || 'POST');
      if (bootstrap.smsGatewayConfig.customBodyTemplate) {
        setGwCustomBodyTemplate(bootstrap.smsGatewayConfig.customBodyTemplate);
      }
      setGwCustomHeadersJson(bootstrap.smsGatewayConfig.customHeadersJson || '');
      setGwCustomBalanceUrl(bootstrap.smsGatewayConfig.customBalanceUrl || '');
      setGwWebhookSecret(bootstrap.smsGatewayConfig.webhookSecret || '');
      setGwStatusMessage(bootstrap.smsGatewayConfig.lastStatusMessage || '');
    }
  }, [bootstrap]);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'delivered' | 'sent' | 'queued' | 'failed'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'yesterday' | 'week'>('all');
  const [lineFilter, setLineFilter] = useState<string>('all');

  // Selected items for batch actions
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modals state
  const [isSendModalOpen, setIsSendModalOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isAddTemplateModalOpen, setIsAddTemplateModalOpen] = useState(false);
  const [isAddLineModalOpen, setIsAddLineModalOpen] = useState(false);
  const [isRechargeModalOpen, setIsRechargeModalOpen] = useState(false);
  const [isAddAutomationModalOpen, setIsAddAutomationModalOpen] = useState(false);

  // Active items for modals
  const [activeSentItem, setActiveSentItem] = useState<SMSItem | null>(null);
  const [activeReceivedItem, setActiveReceivedItem] = useState<SMSReceivedItem | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<SMSTemplate | null>(null);

  // Quick reply pre-fill for SendModal
  const [sendModalPreFill, setSendModalPreFill] = useState<{
    mobile?: string;
    name?: string;
    message?: string;
  }>({});

  // Campaign tab state
  const [campaignAudience, setCampaignAudience] = useState<'contacts' | 'deals' | 'excel'>('contacts');
  const [campaignLine, setCampaignLine] = useState(lines[0]?.number || '۰۲۱۹۱۰۰۲۸۳۰');
  const [campaignTemplateId, setCampaignTemplateId] = useState('');
  const [campaignMessage, setCampaignMessage] = useState(
    'مشتری گرامی، با سلام و احترام.\nتخفیف ویژه جشنواره تابستانه محصولات تا پایان هفته تمدید شد.\nدیدار CRM'
  );

  // Handle initial target deal from drawer or outside
  React.useEffect(() => {
    if (initialTargetDeal) {
      setSendModalPreFill({
        mobile: initialTargetDeal.phone || '۰۹۱۲۳۴۵۶۷۸۹',
        name: initialTargetDeal.customerName,
        message: `سلام جناب ${initialTargetDeal.customerName} عزیز،\nدر خصوص ${initialTargetDeal.title}: `,
      });
      setIsSendModalOpen(true);
    }
  }, [initialTargetDeal]);

  // Refresh feedback state
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Show temporary toast
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Refresh handler (queries live balance from connected SMS gateway)
  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const res = await crmApi.testSmsGatewayConnection();
      if (res?.data?.config) {
        setCreditCount(res.data.config.lastBalanceSmsCount ?? 0);
        setCreditRials(res.data.config.lastBalanceRials ?? 0);
        setGwStatusMessage(res.data.config.lastStatusMessage || '');
      }
      if (onRefreshBootstrap) await onRefreshBootstrap();
      showToast(res?.data?.message || 'استعلام زنده موجودی و وضعیت پنل پیامکی انجام شد.');
    } catch (err: any) {
      showToast(err?.message || 'خطا در استعلام پنل پیامکی');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSaveAndTestGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsTestingGateway(true);
    try {
      const providerLabels: Record<SmsProviderType, string> = {
        kavenegar: 'کاوه‌نگار (Kavenegar)',
        melipayamak: 'ملی‌پیامک (MeliPayamak)',
        farazsms: 'فراز اس‌ام‌اس / IPPanel',
        smsir: 'اس‌ام‌اس دات‌آی‌آر (SMS.ir)',
        custom_http: 'آداپتور وب‌سرویس اختصاصی (هر پنل پیامکی)',
      };
      await crmApi.saveSmsGatewayConfig({
        provider: gwProvider,
        providerLabel: gwProviderLabel || providerLabels[gwProvider],
        enabled: gwEnabled,
        apiKey: gwApiKey || undefined,
        username: gwUsername || undefined,
        password: gwPassword || undefined,
        defaultLineNumber: gwDefaultLine || undefined,
        customSendUrl: gwCustomSendUrl || undefined,
        customSendMethod: gwCustomMethod,
        customBodyTemplate: gwCustomBodyTemplate || undefined,
        customHeadersJson: gwCustomHeadersJson || undefined,
        customBalanceUrl: gwCustomBalanceUrl || undefined,
        webhookSecret: gwWebhookSecret || undefined,
      });
      const testRes = await crmApi.testSmsGatewayConnection();
      if (testRes?.data?.config) {
        setCreditCount(testRes.data.config.lastBalanceSmsCount ?? 0);
        setCreditRials(testRes.data.config.lastBalanceRials ?? 0);
        setGwStatusMessage(testRes.data.config.lastStatusMessage || '');
      }
      if (onRefreshBootstrap) await onRefreshBootstrap();
      showToast(
        testRes?.data?.ok
          ? `تنظیمات پنل ذخیره شد و استعلام موجودی زنده با موفقیت انجام گردید.`
          : `تنظیمات ذخیره شد: ${testRes?.data?.message || ''}`
      );
    } catch (err: any) {
      showToast(err?.message || 'خطا در ذخیره و تست پنل پیامکی');
    } finally {
      setIsTestingGateway(false);
    }
  };

  const handleTestInboundWebhook = async () => {
    try {
      await crmApi.simulateInboundSmsWebhook({
        from: testInboundFrom,
        to: gwDefaultLine || lines[0]?.number || '3000',
        message: testInboundMsg,
        secret: gwWebhookSecret || undefined,
      });
      if (onRefreshBootstrap) await onRefreshBootstrap();
      showToast('پیامک ورودی از طریق وب‌هوک دریافت و در صندوق پیامک‌های دریافتی ثبت شد.');
      setActiveTab('received');
    } catch (err: any) {
      showToast(err?.message || 'خطا در تست وب‌هوک دریافت پیامک');
    }
  };

  // Filtered Sent SMS
  const filteredSentSMS = useMemo(() => {
    return sentSMSList.filter((item) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = item.recipientName.toLowerCase().includes(q);
        const matchMobile = item.recipientMobile.includes(q);
        const matchText = item.message.toLowerCase().includes(q);
        const matchBatch = item.batchId?.toLowerCase().includes(q);
        if (!matchName && !matchMobile && !matchText && !matchBatch) return false;
      }
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (lineFilter !== 'all' && item.senderNumber !== lineFilter) return false;
      if (dateFilter === 'today' && item.date !== 'امروز' && item.date !== '۱۴۰۴/۰۶/۲۳') return false;
      if (dateFilter === 'yesterday' && item.date !== 'دیروز' && item.date !== '۱۴۰۴/۰۶/۲۲') return false;
      if (dateFilter === 'week' && (item.date.includes('۰۶/۱') || item.date.includes('۰۶/۰'))) return false;
      return true;
    });
  }, [sentSMSList, searchQuery, statusFilter, dateFilter, lineFilter]);

  // Filtered Received SMS
  const filteredReceivedSMS = useMemo(() => {
    return receivedSMSList.filter((item) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchSender = (item.senderName || '').toLowerCase().includes(q);
        const matchMobile = item.senderMobile.includes(q);
        const matchText = item.message.toLowerCase().includes(q);
        if (!matchSender && !matchMobile && !matchText) return false;
      }
      if (lineFilter !== 'all' && item.receiverNumber !== lineFilter) return false;
      return true;
    });
  }, [receivedSMSList, searchQuery, lineFilter]);

  // Unread received count
  const unreadReceivedCount = useMemo(() => {
    return receivedSMSList.filter((r) => !r.isRead).length;
  }, [receivedSMSList]);

  // Handle send SMS action from modal (dispatches via real SMS gateway + persists)
  const handleSendSMS = async (newSmsData: Partial<SMSItem>) => {
    try {
      const res = await crmApi.sendSmsPersisted({
        recipientName: newSmsData.recipientName || 'مخاطب',
        recipientMobile: newSmsData.recipientMobile || '',
        recipientCompany: newSmsData.recipientCompany || '',
        senderNumber:
          newSmsData.senderNumber || gwDefaultLine || lines[0]?.number || '3000',
        message: newSmsData.message || '',
        dealId: newSmsData.dealId,
        dealTitle: newSmsData.dealTitle,
      });
      if (res?.data) {
        setSentSMSList((prev) => [res.data, ...prev]);
        if (onRefreshBootstrap) await onRefreshBootstrap();
        showToast(
          res.data.status === 'sent' || res.data.status === 'delivered'
            ? `پیامک از طریق پنل پیامکی متصل ارسال شد (${res.data.statusText}).`
            : `پیامک ثبت شد (${res.data.statusText}).`
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'خطا در ارسال پیامک');
    }
  };

  // Convert received SMS directly into a deal in "کاریز پیامکی"
  const handleConvertReceivedToDeal = (item: SMSReceivedItem) => {
    const newDealId = `deal-sms-${Date.now()}`;
    setReceivedSMSList((prev) =>
      prev.map((r) =>
        r.id === item.id ? { ...r, convertedToDeal: true, isRead: true, dealId: newDealId } : r
      )
    );

    if (onCreateDeal) {
      onCreateDeal({
        id: newDealId,
        title: `معامله ${item.senderName || item.senderMobile}`,
        customerName: item.senderName || 'مشتری پیامکی',
        phone: item.senderMobile,
        pipelineId: 'pipeline-sms',
        pipelineName: 'کاریز پیامکی',
        stageId: 'sms-lead',
        stageName: 'دریافت پیامک',
        amount: 0,
        currency: 'IRR',
        status: 'Pending',
        notes: `پیامک ورودی از مشتری: "${item.message}"`,
        tags: ['کاریز پیامکی', 'ورودی پیامک'],
      });
    }

    showToast(`معامله جدید در کاریز پیامکی برای ${item.senderName || item.senderMobile} ایجاد گردید.`);
  };

  // Quick reply to received SMS
  const handleReplyToReceived = (mobile: string, name?: string) => {
    setSendModalPreFill({
      mobile,
      name,
      message: `سلام جناب ${name || 'مشتری گرامی'}،\nدر پاسخ به پیامک شما: `,
    });
    setIsSendModalOpen(true);
  };

  // Batch delete selected sent items
  const handleBatchDelete = () => {
    if (!window.confirm(`آیا از حذف ${toPersianDigits(selectedIds.length)} پیامک انتخاب‌شده اطمینان دارید؟`)) {
      return;
    }
    setSentSMSList((prev) => prev.filter((item) => !selectedIds.includes(item.id)));
    setSelectedIds([]);
    showToast('پیامک‌های انتخاب شده با موفقیت حذف شدند.');
  };

  // Select all toggle
  const handleToggleSelectAll = () => {
    if (selectedIds.length === filteredSentSMS.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredSentSMS.map((s) => s.id));
    }
  };

  // Add credit modal
  const handleAddCredit = () => {
    setIsRechargeModalOpen(true);
  };

  const handleSuccessRecharge = (smsCount: number, amountRials: number) => {
    setCreditCount((prev) => prev + smsCount);
    setCreditRials((prev) => prev + amountRials);
    showToast(`بسته ${toPersianDigits(formatPersianNumber(smsCount))} پیامک با موفقیت به پنل شما افزوده شد.`);
  };

  // Export to CSV
  const handleExportCSV = () => {
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      ['گیرنده,شماره همراه,فرستنده,متن,وضعیت,تاریخ,ساعت']
        .concat(
          filteredSentSMS.map(
            (s) =>
              `"${s.recipientName}","${s.recipientMobile}","${s.senderNumber}","${s.message.replace(/"/g, '""')}","${s.statusText}","${s.date}","${s.time}"`
          )
        )
        .join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'didar-sms-export.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('فایل خروجی اکسل پیامک‌ها با موفقیت دانلود شد.');
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F6F6F7] text-[#2E2F33] overflow-hidden" dir="rtl">
      {/* Toast notification */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-crm-g900 text-white text-xs px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2 animate-in fade-in slide-in-from-top-3">
          <CheckCircle className="w-4 h-4 text-crm-brand shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Main Toolbar */}
      <header className="bg-white border-b border-crm-g200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-crm-brand-soft border border-crm-brand-soft flex items-center justify-center text-crm-brand-hover shadow-2xs">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-crm-g900">سامانه پیامک دیدار</h1>
              <span className="text-[11px] bg-crm-brand-soft text-crm-brand-hover px-2 py-0.5 rounded-full border border-crm-brand-line font-medium">
                {lines.find((l) => l.isDefault)?.number || 'خط خدماتی فعال'}
              </span>
            </div>
            <p className="text-xs text-crm-g500 mt-0.5">
              مدیریت یکپارچه خطوط، ارسال‌های تکی و انبوه، و اتوماسیون هوشمند پیامکی کاریز
            </p>
          </div>
        </div>

        {/* Right side controls: Balance + Actions */}
        <div className="flex items-center gap-3 flex-wrap">
          {/* SMS Balance Widget */}
          <div className="bg-crm-g50 border border-crm-g200 px-3.5 py-1.5 rounded-xl flex items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5 text-crm-g600">
              <CreditCard className="w-4 h-4 text-crm-brand-hover" />
              <span>مانده اعتبار:</span>
              <span className="font-bold text-crm-g900 font-mono">
                {toPersianDigits(formatPersianNumber(creditCount))}
              </span>
              <span className="text-[10px] text-crm-g500">پیامک</span>
            </div>
            <button
              onClick={handleAddCredit}
              className="text-[11px] font-bold text-crm-brand-hover hover:text-crm-brand-hover hover:underline cursor-pointer"
            >
              + شارژ پنل
            </button>
          </div>

          {/* Refresh button */}
          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="p-2 text-crm-g500 hover:text-crm-g800 hover:bg-crm-g100 rounded-xl border border-crm-g200 transition-colors cursor-pointer"
            title="بروزرسانی گزارش تحویل"
          >
            <RotateCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-crm-brand-hover' : ''}`} />
          </button>

          {/* Primary Action: Send SMS */}
          <button
            onClick={() => {
              setSendModalPreFill({});
              setIsSendModalOpen(true);
            }}
            className="px-4 py-2 bg-crm-brand-hover hover:bg-crm-brand-hover text-white text-xs font-bold rounded-xl shadow-xs hover:shadow-sm transition-all flex items-center gap-2 cursor-pointer"
          >
            <Send className="w-4 h-4 -rotate-45" />
            <span>ارسال پیامک جدید</span>
          </button>
        </div>
      </header>

      {/* Sub-Navbar: Navigation Tabs */}
      <div className="bg-white border-b border-crm-g200 px-6 flex items-center justify-between overflow-x-auto text-xs font-medium">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('sent')}
            className={`py-3 px-3.5 border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'sent'
                ? 'border-crm-brand-hover text-crm-brand-hover font-bold'
                : 'border-transparent text-crm-g600 hover:text-crm-g900'
            }`}
          >
            <span>پیامک‌های ارسالی</span>
            <span className="bg-crm-g100 text-crm-g600 text-[10px] px-1.5 py-0.5 rounded-full font-mono">
              {toPersianDigits(sentSMSList.length)}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('received')}
            className={`py-3 px-3.5 border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'received'
                ? 'border-crm-brand-hover text-crm-brand-hover font-bold'
                : 'border-transparent text-crm-g600 hover:text-crm-g900'
            }`}
          >
            <span>پیامک‌های دریافتی</span>
            {unreadReceivedCount > 0 ? (
              <span className="bg-crm-danger text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                {toPersianDigits(unreadReceivedCount)} جدید
              </span>
            ) : (
              <span className="bg-crm-g100 text-crm-g600 text-[10px] px-1.5 py-0.5 rounded-full font-mono">
                {toPersianDigits(receivedSMSList.length)}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('templates')}
            className={`py-3 px-3.5 border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'templates'
                ? 'border-crm-brand-hover text-crm-brand-hover font-bold'
                : 'border-transparent text-crm-g600 hover:text-crm-g900'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-crm-warning" />
            <span>قالب‌های آماده پیامک</span>
            <span className="bg-crm-g100 text-crm-g600 text-[10px] px-1.5 py-0.5 rounded-full font-mono">
              {toPersianDigits(templates.length)}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('lines')}
            className={`py-3 px-3.5 border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'lines'
                ? 'border-crm-brand-hover text-crm-brand-hover font-bold'
                : 'border-transparent text-crm-g600 hover:text-crm-g900'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 text-crm-info" />
            <span>شماره‌ها و اتصال پنل</span>
            <span className="bg-crm-g100 text-crm-g600 text-[10px] px-1.5 py-0.5 rounded-full font-mono">
              {toPersianDigits(lines.length)}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('automations')}
            className={`py-3 px-3.5 border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'automations'
                ? 'border-crm-brand-hover text-crm-brand-hover font-bold'
                : 'border-transparent text-crm-g600 hover:text-crm-g900'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-crm-info" />
            <span>اتوماسیون کاریز</span>
            <span className="bg-crm-g100 text-crm-g600 text-[10px] px-1.5 py-0.5 rounded-full font-mono">
              {toPersianDigits(automations.length)}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('campaign')}
            className={`py-3 px-3.5 border-b-2 flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'campaign'
                ? 'border-crm-brand-hover text-crm-brand-hover font-bold'
                : 'border-transparent text-crm-g600 hover:text-crm-g900'
            }`}
          >
            <span>ارسال انبوه و کمپین</span>
          </button>
        </div>

        {/* Back to Deals Shortcut */}
        {onBackToDeals && (
          <button
            onClick={onBackToDeals}
            className="text-crm-brand-hover hover:underline flex items-center gap-1 text-xs font-semibold py-2 cursor-pointer"
          >
            <span>بازگشت به کاریز معاملات</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto p-6 flex flex-col gap-4">
        {/* ================= TAB 1: SENT MESSAGES (پیامک‌های ارسالی) ================= */}
        {activeTab === 'sent' && (
          <div className="flex-1 flex flex-col gap-4">
            {/* Filter & Search Bar */}
            <div className="bg-white p-4 rounded-xl border border-crm-g200 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3 flex-1 min-w-[280px]">
                <div className="relative flex-1 max-w-sm">
                  <input
                    type="text"
                    placeholder="جستجو در نام گیرنده، شماره موبایل، متن پیام یا کد رهگیری..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-3 pr-9 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover text-xs"
                  />
                  <Search className="w-4 h-4 text-crm-g400 absolute right-3 top-2.5" />
                </div>

                {/* Status filter */}
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  className="px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white text-xs"
                >
                  <option value="all">همه وضعیت‌ها</option>
                  <option value="delivered">تحویل داده شده</option>
                  <option value="sent">رسیده به مخابرات</option>
                  <option value="queued">در صف ارسال</option>
                  <option value="failed">ناموفق / بلک‌لیست</option>
                </select>

                {/* Date filter */}
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value as any)}
                  className="px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white text-xs"
                >
                  <option value="all">همه زمان‌ها</option>
                  <option value="today">امروز</option>
                  <option value="yesterday">دیروز</option>
                  <option value="week">۷ روز اخیر</option>
                </select>

                {/* Line filter */}
                <select
                  value={lineFilter}
                  onChange={(e) => setLineFilter(e.target.value)}
                  className="px-3 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover bg-white text-xs"
                >
                  <option value="all">همه خطوط ارسال</option>
                  {lines.map((l) => (
                    <option key={l.id} value={l.number}>
                      {l.number} ({l.name})
                    </option>
                  ))}
                </select>
              </div>

              {/* Export action */}
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportCSV}
                  className="px-3 py-2 text-xs font-semibold text-crm-g700 bg-crm-g50 hover:bg-crm-g100 border border-crm-g200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>خروجی اکسل</span>
                </button>
              </div>
            </div>

            {/* Batch action banner */}
            {selectedIds.length > 0 && (
              <div className="bg-crm-brand-soft border border-crm-brand-line p-3 rounded-xl flex items-center justify-between text-xs animate-in fade-in">
                <div className="flex items-center gap-2 text-crm-brand-hover font-bold">
                  <span>{toPersianDigits(selectedIds.length)} پیامک انتخاب شده است</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleBatchDelete}
                    className="px-3 py-1.5 bg-white hover:bg-crm-danger-soft text-crm-danger border border-crm-danger-soft rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer font-medium"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف از تاریخچه</span>
                  </button>
                  <button
                    onClick={() => setSelectedIds([])}
                    className="px-3 py-1.5 text-crm-g600 hover:text-crm-g900 text-xs cursor-pointer"
                  >
                    لغو انتخاب
                  </button>
                </div>
              </div>
            )}

            {/* Data Table */}
            <div className="bg-white rounded-xl border border-crm-g200 shadow-2xs overflow-hidden flex-1 flex flex-col">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-crm-g50/80 text-crm-g600 font-bold border-b border-crm-g200 select-none">
                    <tr>
                      <th className="p-3 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={
                            filteredSentSMS.length > 0 && selectedIds.length === filteredSentSMS.length
                          }
                          onChange={handleToggleSelectAll}
                          className="rounded text-crm-brand-hover w-4 h-4 cursor-pointer"
                        />
                      </th>
                      <th className="p-3 w-32">وضعیت</th>
                      <th className="p-3 w-48">گیرنده</th>
                      <th className="p-3 w-32">خط فرستنده</th>
                      <th className="p-3">متن پیامک</th>
                      <th className="p-3 w-20 text-center">پارت</th>
                      <th className="p-3 w-32">کاربر</th>
                      <th className="p-3 w-36">تاریخ و ساعت</th>
                      <th className="p-3 w-24 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-crm-g100">
                    {filteredSentSMS.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-12 text-center text-crm-g400">
                          <MessageSquare className="w-8 h-8 mx-auto mb-2 text-crm-g300" />
                          <p>هیچ پیامکی با فیلترهای انتخابی یافت نشد.</p>
                        </td>
                      </tr>
                    ) : (
                      filteredSentSMS.map((item) => (
                        <tr
                          key={item.id}
                          className={`hover:bg-crm-g50/80 transition-colors ${
                            selectedIds.includes(item.id) ? 'bg-crm-brand-soft/40' : ''
                          }`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(item.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedIds((prev) => [...prev, item.id]);
                                } else {
                                  setSelectedIds((prev) => prev.filter((id) => id !== item.id));
                                }
                              }}
                              className="rounded text-crm-brand-hover w-4 h-4 cursor-pointer"
                            />
                          </td>

                          {/* Status Badge */}
                          <td className="p-3">
                            <div className="flex items-center gap-1.5">
                              {item.status === 'delivered' ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-crm-success bg-crm-success-soft border border-crm-success-soft px-2 py-0.5 rounded-md">
                                  <CheckCheck className="w-3 h-3 text-crm-success" />
                                  <span>تحویل شده</span>
                                </span>
                              ) : item.status === 'sent' ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-crm-info bg-crm-info-soft border border-crm-info-soft px-2 py-0.5 rounded-md">
                                  <Check className="w-3 h-3 text-crm-info" />
                                  <span>مخابرات</span>
                                </span>
                              ) : item.status === 'queued' ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-crm-warning bg-crm-warning-soft border border-crm-warning-soft px-2 py-0.5 rounded-md">
                                  <Clock className="w-3 h-3 text-crm-warning" />
                                  <span>در صف</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-crm-danger bg-crm-danger-soft border border-crm-danger-soft px-2 py-0.5 rounded-md">
                                  <AlertCircle className="w-3 h-3 text-crm-danger" />
                                  <span>ناموفق</span>
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Recipient */}
                          <td className="p-3">
                            <div className="font-bold text-crm-g900">{item.recipientName}</div>
                            <div className="text-[11px] text-crm-g500 font-mono" dir="ltr">
                              {item.recipientMobile}
                            </div>
                            {item.recipientCompany && (
                              <div className="text-[10px] text-crm-g400 mt-0.5">
                                {item.recipientCompany}
                              </div>
                            )}
                          </td>

                          {/* Line Number */}
                          <td className="p-3 font-mono text-[11px] text-crm-g600" dir="ltr">
                            {item.senderNumber}
                          </td>

                          {/* Message snippet */}
                          <td className="p-3 max-w-md">
                            <div
                              onClick={() => {
                                setActiveSentItem(item);
                                setIsDetailModalOpen(true);
                              }}
                              className="text-crm-g800 line-clamp-2 hover:text-crm-brand-hover cursor-pointer font-sans leading-relaxed"
                              title="مشاهده متن کامل"
                            >
                              {item.message}
                            </div>
                            {item.dealTitle && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const matched = deals.find(
                                    (d) => d.id === item.dealId || d.title === item.dealTitle
                                  );
                                  if (matched && onOpenDeal) {
                                    onOpenDeal(matched);
                                  } else {
                                    showToast(`معامله "${item.dealTitle}"`);
                                  }
                                }}
                                className="text-[10px] text-crm-brand-hover hover:text-crm-brand-hover hover:underline mt-1 flex items-center gap-1 cursor-pointer font-medium"
                              >
                                <span>معامله: {item.dealTitle}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </td>

                          {/* Parts count */}
                          <td className="p-3 text-center font-mono">
                            <span className="bg-crm-g100 text-crm-g700 px-2 py-0.5 rounded text-[11px]">
                              {toPersianDigits(item.partsCount)}
                            </span>
                          </td>

                          {/* Sender user */}
                          <td className="p-3 text-crm-g600 text-[11px]">{item.senderUser}</td>

                          {/* Date & Time */}
                          <td className="p-3 font-mono text-[11px] text-crm-g600">
                            <div>{toPersianDigits(item.date)}</div>
                            <div className="text-[10px] text-crm-g400">
                              ساعت {toPersianDigits(item.time)}
                            </div>
                          </td>

                          {/* Actions */}
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(item.message);
                                  showToast('متن پیامک با موفقیت کپی شد.');
                                }}
                                className="p-1.5 text-crm-g500 hover:text-crm-brand-hover hover:bg-crm-brand-soft rounded-lg transition-colors cursor-pointer"
                                title="کپی متن پیامک"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  setActiveSentItem(item);
                                  setIsDetailModalOpen(true);
                                }}
                                className="p-1.5 text-crm-g500 hover:text-crm-brand-hover hover:bg-crm-brand-soft rounded-lg transition-colors cursor-pointer"
                                title="مشاهده جزئیات پیامک"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => {
                                  setSendModalPreFill({
                                    mobile: item.recipientMobile,
                                    name: item.recipientName,
                                    message: item.message,
                                  });
                                  setIsSendModalOpen(true);
                                }}
                                className="p-1.5 text-crm-g500 hover:text-crm-brand-hover hover:bg-crm-brand-soft rounded-lg transition-colors cursor-pointer"
                                title="ارسال مجدد"
                              >
                                <Send className="w-3.5 h-3.5 -rotate-45" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Table Footer: Summary & Pagination */}
              <div className="p-3 bg-crm-g50 border-t border-crm-g200 flex items-center justify-between text-xs text-crm-g500">
                <div>
                  نمایش <strong>{toPersianDigits(filteredSentSMS.length)}</strong> از{' '}
                  <strong>{toPersianDigits(sentSMSList.length)}</strong> پیامک ارسالی
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px]">صفحه ۱ از ۱</span>
                  <div className="flex items-center gap-1">
                    <button
                      disabled
                      className="p-1 rounded border border-crm-g200 opacity-40 cursor-not-allowed"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      disabled
                      className="p-1 rounded border border-crm-g200 opacity-40 cursor-not-allowed"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 2: RECEIVED MESSAGES (پیامک‌های دریافتی / اینباکس) ================= */}
        {activeTab === 'received' && (
          <div className="flex-1 flex flex-col gap-4">
            <div className="bg-white p-4 rounded-xl border border-crm-g200 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="relative flex-1 max-w-sm">
                <input
                  type="text"
                  placeholder="جستجو در پیامک‌های دریافتی..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-3 pr-9 py-2 border border-crm-g200 rounded-lg focus:outline-none focus:border-crm-brand-hover text-xs"
                />
                <Search className="w-4 h-4 text-crm-g400 absolute right-3 top-2.5" />
              </div>
              <div className="text-crm-g500 text-xs">
                مشتریانی که به خط اختصاصی شرکت شما پیامک داده‌اند
              </div>
            </div>

            <div className="bg-white rounded-xl border border-crm-g200 shadow-2xs overflow-hidden flex-1 flex flex-col">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-crm-g50/80 text-crm-g600 font-bold border-b border-crm-g200">
                    <tr>
                      <th className="p-3 w-48">فرستنده (مشتری)</th>
                      <th className="p-3 w-32">خط دریافت</th>
                      <th className="p-3">متن پیامک مشتری</th>
                      <th className="p-3 w-36">تاریخ و ساعت</th>
                      <th className="p-3 w-40 text-center">وضعیت کاریز</th>
                      <th className="p-3 w-48 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-crm-g100">
                    {filteredReceivedSMS.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-12 text-center text-crm-g400">
                          <MessageSquare className="w-8 h-8 mx-auto mb-2 text-crm-g300" />
                          <p>هیچ پیامک دریافتی ثبت نشده است.</p>
                        </td>
                      </tr>
                    ) : (
                      filteredReceivedSMS.map((item) => (
                        <tr
                          key={item.id}
                          className={`hover:bg-crm-g50/80 transition-colors ${
                            !item.isRead ? 'bg-crm-warning-soft/30' : ''
                          }`}
                        >
                          <td className="p-3">
                            <div className="font-bold text-crm-g900 flex items-center gap-1.5">
                              {!item.isRead && (
                                <span className="w-2 h-2 rounded-full bg-crm-danger" title="خوانده نشده" />
                              )}
                              <span>{item.senderName || 'مشتری ناشناس'}</span>
                            </div>
                            <div className="text-[11px] text-crm-g500 font-mono mt-0.5" dir="ltr">
                              {item.senderMobile}
                            </div>
                            {item.senderCompany && (
                              <div className="text-[10px] text-crm-g400">{item.senderCompany}</div>
                            )}
                          </td>

                          <td className="p-3 font-mono text-[11px] text-crm-g600" dir="ltr">
                            {item.receiverNumber}
                          </td>

                          <td className="p-3">
                            <div
                              onClick={() => {
                                setActiveReceivedItem(item);
                                setIsDetailModalOpen(true);
                              }}
                              className="text-crm-g800 hover:text-crm-brand-hover cursor-pointer font-sans leading-relaxed"
                            >
                              {item.message}
                            </div>
                          </td>

                          <td className="p-3 font-mono text-[11px] text-crm-g600">
                            <div>{toPersianDigits(item.date)}</div>
                            <div className="text-[10px] text-crm-g400">
                              ساعت {toPersianDigits(item.time)}
                            </div>
                          </td>

                          {/* Deal conversion status */}
                          <td className="p-3 text-center">
                            {item.convertedToDeal ? (
                              <span className="text-[11px] text-crm-success bg-crm-success-soft border border-crm-success-soft px-2 py-1 rounded-md font-bold inline-flex items-center gap-1">
                                <Check className="w-3 h-3 text-crm-success" />
                                <span>معامله ثبت شده</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-crm-warning bg-crm-warning-soft border border-crm-warning-soft px-2 py-1 rounded-md font-medium">
                                نیاز به بررسی
                              </span>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-2">
                              {item.convertedToDeal ? (
                                <button
                                  onClick={() => {
                                    const matched = deals.find(
                                      (d) =>
                                        d.id === item.dealId ||
                                        d.phone === item.senderMobile ||
                                        d.title.includes(item.senderName || '')
                                    );
                                    if (matched && onOpenDeal) {
                                      onOpenDeal(matched);
                                    } else if (onBackToDeals) {
                                      onBackToDeals();
                                    }
                                  }}
                                  className="px-2 py-1 bg-crm-success-soft hover:bg-crm-success-soft text-crm-success border border-crm-success-soft rounded-lg text-[11px] font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                                  title="مشاهده معامله مرتبط در کاریز"
                                >
                                  <ExternalLink className="w-3 h-3 text-crm-success" />
                                  <span>مشاهده در کاریز</span>
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleConvertReceivedToDeal(item)}
                                  className="px-2 py-1 bg-crm-brand-soft hover:bg-crm-brand-soft text-crm-brand-hover border border-crm-brand-line rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                                  title="ساخت معامله در کاریز پیامکی"
                                >
                                  + معامله در کاریز
                                </button>
                              )}
                              <button
                                onClick={() => handleReplyToReceived(item.senderMobile, item.senderName)}
                                className="px-2.5 py-1 bg-white hover:bg-crm-g100 text-crm-g700 border border-crm-g200 rounded-lg text-[11px] font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                              >
                                <Send className="w-3 h-3 -rotate-45 text-crm-brand-hover" />
                                <span>پاسخ</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================= TAB 3: SMS TEMPLATES (قالب‌های آماده پیامک) ================= */}
        {activeTab === 'templates' && (
          <div className="flex-1 flex flex-col gap-4">
            <div className="flex items-center justify-between bg-white p-4 rounded-xl border border-crm-g200 shadow-2xs">
              <div>
                <h3 className="font-bold text-sm text-crm-g900">قالب‌ها و الگوهای آماده پیامک</h3>
                <p className="text-xs text-crm-g500 mt-0.5">
                  متن‌های پرکاربرد را تعریف کرده و با متغیرهای هوشمند در هنگام ارسال به کار بگیرید
                </p>
              </div>
              <button
                onClick={() => {
                  setEditingTemplate(null);
                  setIsAddTemplateModalOpen(true);
                }}
                className="px-4 py-2 bg-crm-brand-hover hover:bg-crm-brand-hover text-white text-xs font-bold rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>افزودن قالب جدید</span>
              </button>
            </div>

            {/* Templates Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="bg-white rounded-xl border border-crm-g200 p-4 shadow-2xs hover:shadow-sm transition-all flex flex-col justify-between gap-3 group"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-bold text-xs text-crm-g900 group-hover:text-crm-brand-hover transition-colors">
                          {tpl.title}
                        </h4>
                        <span className="text-[10px] text-crm-g500 bg-crm-g100 px-2 py-0.5 rounded mt-1 inline-block">
                          {tpl.category}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-crm-brand-hover bg-crm-brand-soft px-2 py-0.5 rounded border border-crm-brand-line">
                        {toPersianDigits(tpl.partsCount)} پارت
                      </span>
                    </div>

                    <div className="p-3 bg-crm-g50 rounded-lg border border-crm-g100 text-xs text-crm-g700 leading-relaxed font-sans whitespace-pre-wrap min-h-[90px]">
                      {tpl.message}
                    </div>

                    {tpl.tags && tpl.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {tpl.tags.map((t, idx) => (
                          <span
                            key={idx}
                            className="text-[10px] text-crm-g500 bg-crm-g100 px-1.5 py-0.5 rounded"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-crm-g100 flex items-center justify-between text-xs">
                    <div className="text-[11px] text-crm-g400">
                      {toPersianDigits(tpl.usageCount || 0)} بار استفاده شده
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => {
                          setEditingTemplate(tpl);
                          setIsAddTemplateModalOpen(true);
                        }}
                        className="p-1.5 text-crm-g500 hover:text-crm-g800 hover:bg-crm-g100 rounded-lg transition-colors cursor-pointer"
                        title="ویرایش قالب"
                      >
                        ویرایش
                      </button>
                      <button
                        onClick={() => {
                          setSendModalPreFill({ message: tpl.message });
                          setIsSendModalOpen(true);
                        }}
                        className="px-3 py-1 bg-crm-brand-hover hover:bg-crm-brand-hover text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                      >
                        استفاده در ارسال
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= TAB 4: CONNECTED LINES & UNIVERSAL GATEWAY SETUP (شماره‌ها و اتصال پنل) ================= */}
        {activeTab === 'lines' && (
          <div className="flex-1 flex flex-col gap-4">
            {/* Real SMS Gateway Configuration & Live Balance Inquiry Card */}
            <form
              onSubmit={handleSaveAndTestGateway}
              className="bg-white rounded-xl border border-crm-g200 p-5 shadow-2xs space-y-4 text-xs"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-crm-g100 pb-3">
                <div>
                  <h3 className="font-bold text-sm text-crm-g900 flex items-center gap-2">
                    <Settings className="w-4 h-4 text-crm-brand-hover" />
                    <span>اتصال واقعی هر شماره و پنل پیامکی به CRM (استعلام زنده موجودی و ارسال مستقیم)</span>
                  </h3>
                  <p className="text-xs text-crm-g500 mt-0.5">
                    هر جا خط پیامکی تهیه کرده‌اید (کاوه‌نگار، ملی‌پیامک، فراز اس‌ام‌اس، SMS.ir یا هر پنل اختصاصی دیگر) کلید وب‌سرویس و شماره خط را وارد کنید تا موجودی و ارسال مستقیم فعال شود.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 font-bold text-crm-g800 bg-crm-brand-soft border border-crm-brand-line px-3 py-1.5 rounded-lg cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={gwEnabled}
                    onChange={(e) => setGwEnabled(e.target.checked)}
                    className="accent-crm-brand-hover w-4 h-4 cursor-pointer"
                  />
                  <span>فعال‌سازی ارسال واقعی از طریق وب‌سرویس</span>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-crm-g700 mb-1">ارائه‌دهنده پنل پیامکی</label>
                  <select
                    value={gwProvider}
                    onChange={(e) => setGwProvider(e.target.value as SmsProviderType)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                  >
                    <option value="kavenegar">کاوه‌نگار (Kavenegar)</option>
                    <option value="melipayamak">ملی‌پیامک (MeliPayamak)</option>
                    <option value="farazsms">فراز اس‌ام‌اس / IPPanel</option>
                    <option value="smsir">اس‌ام‌اس دات‌آی‌آر (SMS.ir)</option>
                    <option value="custom_http">آداپتور وب‌سرویس عمومی (هر پنل دلخواه دیگر)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-crm-g700 mb-1">شماره خط پیش‌فرض پنل *</label>
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="مثلاً 10008663 یا 3000505 یا 9000..."
                    value={gwDefaultLine}
                    onChange={(e) => setGwDefaultLine(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg text-left font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-crm-g700 mb-1">کلید وب‌سرویس (API Key / Token)</label>
                  <input
                    type="password"
                    dir="ltr"
                    placeholder={
                      bootstrap?.smsGatewayConfig?.hasApiKey
                        ? 'کلید ذخیره شده است (برای تغییر وارد کنید)'
                        : 'API Key پنل پیامکی...'
                    }
                    value={gwApiKey}
                    onChange={(e) => setGwApiKey(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg text-left font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-crm-g700 mb-1">رمز امنیت وب‌هوک ورودی (اختیاری)</label>
                  <input
                    type="text"
                    dir="ltr"
                    placeholder="Webhook Secret"
                    value={gwWebhookSecret}
                    onChange={(e) => setGwWebhookSecret(e.target.value)}
                    className="w-full px-3 py-2 border border-crm-g300 rounded-lg text-left font-mono"
                  />
                </div>
              </div>

              {(gwProvider === 'melipayamak' || gwProvider === 'farazsms') && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-crm-g50 p-3 rounded-lg border border-crm-g200">
                  <div>
                    <label className="block font-bold text-crm-g700 mb-1">
                      نام کاربری پنل (در صورت عدم استفاده از API Key)
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="نام کاربری پنل پیامکی"
                      value={gwUsername}
                      onChange={(e) => setGwUsername(e.target.value)}
                      className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white text-left font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-crm-g700 mb-1">رمز عبور وب‌سرویس پنل</label>
                    <input
                      type="password"
                      dir="ltr"
                      placeholder={
                        bootstrap?.smsGatewayConfig?.hasPassword
                          ? 'رمز ذخیره شده است (برای تغییر وارد کنید)'
                          : 'رمز عبور پنل...'
                      }
                      value={gwPassword}
                      onChange={(e) => setGwPassword(e.target.value)}
                      className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white text-left font-mono"
                    />
                  </div>
                </div>
              )}

              {gwProvider === 'custom_http' && (
                <div className="space-y-3 bg-crm-g50 p-4 rounded-xl border border-crm-g200">
                  <div className="font-bold text-crm-g800">
                    تنظیمات آداپتور وب‌سرویس عمومی (قابل اتصال به هر پنل پیامکی در ایران و جهان)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div className="md:col-span-2">
                      <label className="block font-semibold mb-1">
                        آدرس وب‌سرویس ارسال (URL) — می‌توانید از متغیرهای {'{to}'}, {'{from}'}, {'{message}'},{' '}
                        {'{apiKey}'} استفاده کنید
                      </label>
                      <input
                        type="url"
                        dir="ltr"
                        placeholder="https://api.your-sms-panel.ir/v1/send"
                        value={gwCustomSendUrl}
                        onChange={(e) => setGwCustomSendUrl(e.target.value)}
                        className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white text-left font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">متد HTTP</label>
                      <select
                        value={gwCustomMethod}
                        onChange={(e) => setGwCustomMethod(e.target.value as 'GET' | 'POST')}
                        className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white font-mono"
                      >
                        <option value="POST">POST (JSON)</option>
                        <option value="GET">GET (Query Params)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">آدرس وب‌سرویس استعلام موجودی (اختیاری)</label>
                      <input
                        type="url"
                        dir="ltr"
                        placeholder="https://api.your-sms-panel.ir/v1/credit"
                        value={gwCustomBalanceUrl}
                        onChange={(e) => setGwCustomBalanceUrl(e.target.value)}
                        className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white text-left font-mono"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">
                        قالب بدنه JSON ارسال (متغیرها: {'{to}'}, {'{from}'}, {'{message}'}, {'{apiKey}'})
                      </label>
                      <textarea
                        rows={2}
                        dir="ltr"
                        value={gwCustomBodyTemplate}
                        onChange={(e) => setGwCustomBodyTemplate(e.target.value)}
                        className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white text-left font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">هدرهای HTTP سفارشی (JSON اختیاری)</label>
                      <textarea
                        rows={2}
                        dir="ltr"
                        placeholder='{"Authorization": "Bearer YOUR_TOKEN"}'
                        value={gwCustomHeadersJson}
                        onChange={(e) => setGwCustomHeadersJson(e.target.value)}
                        className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white text-left font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-crm-g100">
                <div className="text-xs text-crm-g600 flex items-center gap-2">
                  <span className="font-bold text-crm-g800">آخرین وضعیت اتصال و موجودی:</span>
                  <span className="px-2.5 py-1 rounded bg-crm-g100 text-crm-g800 font-medium">
                    {gwStatusMessage || 'هنوز استعلامی انجام نشده است'}
                  </span>
                  <span className="font-mono font-bold text-crm-brand-hover">
                    ({toPersianDigits(formatPersianNumber(creditCount))} پیامک /{' '}
                    {toPersianDigits(formatPersianNumber(creditRials))} ریال)
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={isTestingGateway}
                  className="px-4 py-2 bg-[#E56B1E] hover:bg-[#CC5C15] text-white font-bold rounded-xl cursor-pointer flex items-center gap-1.5"
                >
                  <RotateCw className={`w-3.5 h-3.5 ${isTestingGateway ? 'animate-spin' : ''}`} />
                  <span>ذخیره تنظیمات پنل و استعلام زنده موجودی</span>
                </button>
              </div>
            </form>

            {/* Inbound Webhook Receiver Card */}
            <div className="bg-white rounded-xl border border-crm-g200 p-4 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <div className="font-bold text-crm-g900">
                  آدرس وب‌هوک دریافت خودکار پیامک‌های ورودی مشتریان (Inbound Webhook URL)
                </div>
                <div className="text-crm-g500">
                  این آدرس را در بخش «فراخوانی URL هنگام دریافت پیامک» در پنل پیامکی خود قرار دهید تا پاسخ مشتریان مستقیماً وارد CRM شود:
                </div>
                <div className="font-mono text-[11px] bg-crm-g100 border border-crm-g200 px-3 py-1.5 rounded inline-block select-all" dir="ltr">
                  {typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/sms/inbound` : '/api/webhooks/sms/inbound'}
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  type="text"
                  dir="ltr"
                  value={testInboundFrom}
                  onChange={(e) => setTestInboundFrom(e.target.value)}
                  placeholder="شماره فرستنده تست"
                  className="px-2.5 py-1.5 border border-crm-g300 rounded-lg font-mono text-left w-32"
                />
                <input
                  type="text"
                  value={testInboundMsg}
                  onChange={(e) => setTestInboundMsg(e.target.value)}
                  placeholder="متن پیامک ورودی..."
                  className="px-2.5 py-1.5 border border-crm-g300 rounded-lg w-52"
                />
                <button
                  type="button"
                  onClick={handleTestInboundWebhook}
                  className="px-3 py-1.5 bg-crm-g800 hover:bg-crm-g900 text-white font-semibold rounded-lg cursor-pointer"
                >
                  تست دریافت وب‌هوک
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between bg-white p-4 rounded-xl border border-crm-g200 shadow-2xs">
              <div>
                <h3 className="font-bold text-sm text-crm-g900">خطوط پیامکی ثبت‌شده در سیستم</h3>
                <p className="text-xs text-crm-g500 mt-0.5">
                  مدیریت چند خط اختصاصی و خدماتی متصل به پنل پیامکی شما
                </p>
              </div>
              <button
                onClick={() => setIsAddLineModalOpen(true)}
                className="px-4 py-2 bg-crm-brand-hover hover:bg-crm-brand-hover text-white text-xs font-bold rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>افزودن شماره خط جدید</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {lines.map((line) => (
                <div
                  key={line.id}
                  className="bg-white rounded-xl border border-crm-g200 p-5 shadow-2xs flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-mono text-base font-bold text-crm-g900" dir="ltr">
                          {line.number}
                        </div>
                        <div className="text-xs text-crm-g600 font-medium mt-0.5">{line.name}</div>
                      </div>
                      {line.isDefault && (
                        <span className="text-[10px] font-bold bg-crm-brand-soft text-crm-brand-hover border border-crm-brand-line px-2 py-0.5 rounded-full">
                          خط پیش‌فرض
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5 text-xs text-crm-g600 bg-crm-g50 p-3 rounded-lg border border-crm-g100">
                      <div className="flex justify-between">
                        <span className="text-crm-g400">اپراتور / ارائه‌دهنده:</span>
                        <span className="font-medium">{line.provider}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-crm-g400">نوع خط:</span>
                        <span className="font-medium">
                          {line.type === 'service' ? 'خدماتی (بدون بلک‌لیست)' : 'تبلیغاتی (انبوه)'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-crm-g400">وضعیت اتصال وب‌سرویس:</span>
                        <span className="text-crm-success font-bold flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" />
                          <span>{gwEnabled ? 'متصل به وب‌سرویس' : 'ثبت شده در سیستم'}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-crm-g100 flex items-center justify-between text-xs">
                    <button
                      onClick={handleRefresh}
                      className="text-crm-brand-hover hover:underline text-[11px] font-semibold cursor-pointer"
                    >
                      استعلام زنده اعتبار
                    </button>
                    <div className="flex items-center gap-2">
                      {!line.isDefault && (
                        <button
                          onClick={async () => {
                            try {
                              await crmApi.updateSmsLine(line.id, { isDefault: true });
                              setLines((prev) =>
                                prev.map((l) => ({ ...l, isDefault: l.id === line.id }))
                              );
                              setGwDefaultLine(line.number);
                              if (onRefreshBootstrap) await onRefreshBootstrap();
                              showToast(`خط ${line.number} به عنوان خط پیش‌فرض انتخاب شد.`);
                            } catch (err: any) {
                              showToast(err?.message || 'خطا در تغییر خط پیش‌فرض');
                            }
                          }}
                          className="px-2.5 py-1 text-[11px] font-bold bg-crm-g100 hover:bg-crm-g200 text-crm-g700 rounded-lg transition-colors cursor-pointer"
                        >
                          انتخاب پیش‌فرض
                        </button>
                      )}
                      <button
                        onClick={async () => {
                          try {
                            await crmApi.deleteSmsLine(line.id);
                            setLines((prev) => prev.filter((l) => l.id !== line.id));
                            if (onRefreshBootstrap) await onRefreshBootstrap();
                            showToast(`خط ${line.number} حذف شد.`);
                          } catch (err: any) {
                            showToast(err?.message || 'خطا در حذف خط');
                          }
                        }}
                        className="p-1 text-crm-g400 hover:text-crm-danger cursor-pointer"
                        title="حذف خط"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= TAB 5: AUTOMATIONS (اتوماسیون هوشمند کاریز) ================= */}
        {activeTab === 'automations' && (
          <div className="flex-1 flex flex-col gap-4">
            <div className="bg-white p-4 rounded-xl border border-crm-g200 shadow-2xs flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm text-crm-g900">اتوماسیون و ارسال خودکار پیامک در کاریز</h3>
                <p className="text-xs text-crm-g500 mt-0.5">
                  ارسال خودکار پیامک به خریدار هنگام ورود سرنخ، تغییر مرحله، ثبت پیش‌فاکتور یا بستن معامله
                </p>
              </div>
              <button
                onClick={() => setIsAddAutomationModalOpen(true)}
                className="px-4 py-2 bg-crm-brand-hover hover:bg-crm-brand-hover text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>افزودن قانون جدید</span>
              </button>
            </div>

            <div className="space-y-3">
              {automations.map((rule) => (
                <div
                  key={rule.id}
                  className={`bg-white rounded-xl border p-4 shadow-2xs flex items-center justify-between gap-4 transition-all ${
                    rule.isActive ? 'border-crm-g200' : 'border-crm-g200/60 bg-crm-g50/50 opacity-75'
                  }`}
                >
                  <div className="space-y-2 flex-1">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                          rule.isActive ? 'bg-crm-brand-soft text-crm-brand-hover' : 'bg-crm-g200 text-crm-g500'
                        }`}
                      >
                        <Zap className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="font-bold text-xs text-crm-g900">{rule.title}</h4>
                        <div className="text-[11px] text-crm-g500 flex items-center gap-2 mt-0.5">
                          <span>کاریز: {rule.pipelineName}</span>
                          <span>•</span>
                          <span>مرحله: {rule.stageName}</span>
                          <span>•</span>
                          <span>خط ارسال: {rule.senderNumber}</span>
                        </div>
                      </div>
                    </div>

                    <div className="p-2.5 bg-crm-g50 rounded-lg text-xs text-crm-g700 leading-relaxed font-sans mr-10 border border-crm-g100">
                      {rule.message}
                    </div>
                  </div>

                  {/* Toggle Switch */}
                  <div className="flex flex-col items-center gap-1.5 shrink-0 pl-2">
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.isActive}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setAutomations((prev) =>
                            prev.map((r) => (r.id === rule.id ? { ...r, isActive: val } : r))
                          );
                          showToast(
                            `قانون "${rule.title}" ${val ? 'فعال' : 'غیرفعال'} گردید.`
                          );
                        }}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-crm-g200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:border-crm-g300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-crm-brand-hover"></div>
                    </label>
                    <span className="text-[10px] text-crm-g500 font-medium">
                      {rule.isActive ? 'فعال' : 'غیرفعال'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= TAB 6: CAMPAIGN / BULK SMS (ارسال انبوه) ================= */}
        {activeTab === 'campaign' && (
          <div className="flex-1 max-w-6xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
            {/* Form Column */}
            <div className="lg:col-span-8 bg-white p-6 rounded-2xl border border-crm-g200 shadow-2xs space-y-5">
              <div className="border-b border-crm-g100 pb-4">
                <h3 className="font-bold text-sm text-crm-g900 flex items-center gap-2">
                  <Send className="w-4 h-4 text-crm-brand-hover -rotate-45" />
                  <span>کمپین ارسال پیامک انبوه هوشمند</span>
                </h3>
                <p className="text-xs text-crm-g500 mt-1">
                  ارسال پیامک هدفمند به مخاطبان انتخابی از دفترچه تلفن، مراحل کاریز، یا فایل اکسل با پیش‌نمایش زنده
                </p>
              </div>

              {/* Step 1: Target Audience */}
              <div className="space-y-2">
                <label className="font-bold text-crm-g800 block">۱. جامعه هدف و مخاطبین:</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div
                    onClick={() => setCampaignAudience('contacts')}
                    className={`p-3 border rounded-xl cursor-pointer flex flex-col gap-1 transition-all ${
                      campaignAudience === 'contacts'
                        ? 'border-crm-brand-hover bg-crm-brand-soft/50 shadow-2xs'
                        : 'border-crm-g200 hover:bg-crm-g50'
                    }`}
                  >
                    <span className="font-bold text-crm-g900">مخاطبان دفترچه تلفن CRM</span>
                    <span className="text-[11px] text-crm-g500">
                      {toPersianDigits(contacts.length || 18)} شماره فعال
                    </span>
                  </div>

                  <div
                    onClick={() => setCampaignAudience('deals')}
                    className={`p-3 border rounded-xl cursor-pointer flex flex-col gap-1 transition-all ${
                      campaignAudience === 'deals'
                        ? 'border-crm-brand-hover bg-crm-brand-soft/50 shadow-2xs'
                        : 'border-crm-g200 hover:bg-crm-g50'
                    }`}
                  >
                    <span className="font-bold text-crm-g900">معاملات کاریز فروش</span>
                    <span className="text-[11px] text-crm-g500">
                      {toPersianDigits(deals.length)} مشتری در جریان
                    </span>
                  </div>

                  <div
                    onClick={() => setCampaignAudience('excel')}
                    className={`p-3 border rounded-xl cursor-pointer flex flex-col gap-1 transition-all ${
                      campaignAudience === 'excel'
                        ? 'border-crm-brand-hover bg-crm-brand-soft/50 shadow-2xs'
                        : 'border-crm-g200 hover:bg-crm-g50'
                    }`}
                  >
                    <span className="font-bold text-crm-g900">آپلود اکسل شماره‌ها</span>
                    <span className="text-[11px] text-crm-g500">فایل شماره (.xlsx, .csv)</span>
                  </div>
                </div>
              </div>

              {/* Step 2: Line & Template */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="font-bold text-crm-g800">۲. خط ارسال‌کننده:</label>
                  <select
                    value={campaignLine}
                    onChange={(e) => setCampaignLine(e.target.value)}
                    className="w-full text-xs p-2.5 border border-crm-g200 rounded-lg bg-white focus:outline-none focus:border-crm-brand-hover"
                  >
                    {lines.map((l) => (
                      <option key={l.id} value={l.number}>
                        {l.number} ({l.name})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-crm-g800 flex items-center justify-between">
                    <span>۳. استفاده از قالب آماده:</span>
                    {campaignTemplateId && (
                      <button
                        type="button"
                        onClick={() => {
                          setCampaignTemplateId('');
                          setCampaignMessage('');
                        }}
                        className="text-[10px] text-crm-danger hover:underline"
                      >
                        پاک کردن
                      </button>
                    )}
                  </label>
                  <select
                    value={campaignTemplateId}
                    onChange={(e) => {
                      const tplId = e.target.value;
                      setCampaignTemplateId(tplId);
                      const tpl = templates.find((t) => t.id === tplId);
                      if (tpl) setCampaignMessage(tpl.message);
                    }}
                    className="w-full text-xs p-2.5 border border-crm-g200 rounded-lg bg-white focus:outline-none focus:border-crm-brand-hover"
                  >
                    <option value="">-- متن دلخواه --</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} ({t.category})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Step 3: Message Text */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-crm-g800">۴. متن پیامک کمپین:*</label>
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="bg-crm-g100 text-crm-g700 px-2 py-0.5 rounded">
                      {toPersianDigits(campaignMessage.length)} کاراکتر
                    </span>
                    <span className="bg-crm-brand-soft text-crm-brand-hover font-bold px-2 py-0.5 rounded border border-crm-brand-line">
                      {toPersianDigits(
                        campaignMessage.length <= 70
                          ? 1
                          : Math.ceil((campaignMessage.length - 70) / 67) + 1
                      )}{' '}
                      پارت
                    </span>
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={campaignMessage}
                  onChange={(e) => setCampaignMessage(e.target.value)}
                  placeholder="متن پیامک کمپین را بنویسید..."
                  className="w-full text-xs p-3 border border-crm-g200 rounded-xl focus:outline-none focus:border-crm-brand-hover leading-relaxed"
                />
              </div>

              {/* Options: Blacklist bypass */}
              <div className="bg-crm-g50 p-3 rounded-xl border border-crm-g200 space-y-2">
                <label className="flex items-center gap-2 text-xs text-crm-g700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    defaultChecked
                    className="rounded text-crm-brand-hover focus:ring-crm-brand w-4 h-4 cursor-pointer"
                  />
                  <span className="font-semibold">
                    ارسال با خط خدماتی (عبور تضمینی از بلک‌لیست تبلیغاتی مشترکین)
                  </span>
                </label>
              </div>

              {/* Cost & Recipients Calculation */}
              <div className="bg-crm-g50 p-4 rounded-xl border border-crm-g200 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-crm-g800 font-bold">
                    تعداد کل گیرندگان:{' '}
                    {toPersianDigits(
                      campaignAudience === 'contacts'
                        ? contacts.length || 18
                        : campaignAudience === 'deals'
                        ? deals.length
                        : 250
                    )}{' '}
                    شماره
                  </div>
                  <div className="text-crm-g500 text-[11px]">
                    هزینه کل تقریبی:{' '}
                    {toPersianDigits(
                      formatPersianNumber(
                        (campaignAudience === 'contacts'
                          ? contacts.length || 18
                          : campaignAudience === 'deals'
                          ? deals.length
                          : 250) * 390
                      )
                    )}{' '}
                    ریال
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      showToast('پیامک تستی به شماره مدیر (۰۹۱۲۳۴۵۶۷۸۹) با موفقیت ارسال شد.');
                    }}
                    className="px-3.5 py-2 bg-white hover:bg-crm-g100 text-crm-g700 font-semibold rounded-xl border border-crm-g200 transition-all cursor-pointer"
                  >
                    ارسال تستی به شماره من
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const count =
                        campaignAudience === 'contacts'
                          ? contacts.length || 18
                          : campaignAudience === 'deals'
                          ? deals.length
                          : 250;
                      const parts =
                        campaignMessage.length <= 70
                          ? 1
                          : Math.ceil((campaignMessage.length - 70) / 67) + 1;
                      setCreditCount((prev) => Math.max(0, prev - count * parts));
                      setSentSMSList((prev) => [
                        {
                          id: `sms-camp-${Date.now()}`,
                          recipientName: `کمپین انبوه (${toPersianDigits(count)} مخاطب)`,
                          recipientMobile: `${toPersianDigits(count)} شماره`,
                          senderNumber: campaignLine,
                          message: campaignMessage,
                          status: 'delivered',
                          statusText: 'تحویل داده شده به مخابرات',
                          date: 'امروز',
                          time: 'هم‌اکنون',
                          partsCount: parts,
                          cost: count * parts * 195,
                          senderUser: 'مدیر سیستم',
                          batchId: `CAMP-${Math.floor(100000 + Math.random() * 900000)}`,
                        },
                        ...prev,
                      ]);
                      showToast(`کمپین پیامکی برای ${toPersianDigits(count)} مخاطب با موفقیت ارسال شد.`);
                      setActiveTab('sent');
                    }}
                    className="px-5 py-2 bg-crm-brand-hover hover:bg-crm-brand-hover text-white font-bold rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-2"
                  >
                    <Send className="w-4 h-4 -rotate-45" />
                    <span>تایید و ارسال کمپین</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Smartphone Mockup Preview Column */}
            <div className="lg:col-span-4 flex flex-col items-center justify-start">
              <div className="w-full max-w-[270px] bg-crm-g900 rounded-[36px] p-3 shadow-2xl border-4 border-crm-g800 flex flex-col relative text-crm-g100 select-none">
                {/* Speaker */}
                <div className="h-5 flex items-center justify-center gap-2 mb-1">
                  <div className="w-12 h-1 bg-crm-g700 rounded-full" />
                  <div className="w-2.5 h-2.5 bg-crm-g800 rounded-full" />
                </div>

                {/* Screen */}
                <div className="bg-[#f0f2f5] text-crm-g800 rounded-[26px] overflow-hidden flex flex-col h-[380px] border border-crm-g700">
                  {/* Status Bar */}
                  <div className="bg-crm-g200/90 text-crm-g600 text-[9px] px-3 py-1 flex items-center justify-between font-mono">
                    <span>۱۴:۳۲</span>
                    <div className="flex items-center gap-1">
                      <span>MCI</span>
                      <span>📶</span>
                      <span>🔋</span>
                    </div>
                  </div>

                  {/* SMS App Header */}
                  <div className="bg-white border-b border-crm-g200 px-3 py-2 flex items-center gap-2 shadow-2xs">
                    <div className="w-6 h-6 rounded-full bg-crm-brand-hover text-white flex items-center justify-center text-[10px] font-bold">
                      د
                    </div>
                    <div className="overflow-hidden">
                      <div className="text-[11px] font-bold text-crm-g900 truncate">دیدار CRM</div>
                      <div className="text-[9px] text-crm-g400 font-mono" dir="ltr">
                        {campaignLine}
                      </div>
                    </div>
                  </div>

                  {/* Bubble Area */}
                  <div className="flex-1 p-3 overflow-y-auto flex flex-col justify-end gap-2 bg-[#e5ddd5]/30">
                    <div className="text-center my-1">
                      <span className="text-[9px] bg-crm-g200/80 text-crm-g600 px-2 py-0.5 rounded-full font-mono">
                        امروز
                      </span>
                    </div>

                    <div className="max-w-[92%] self-start bg-white text-crm-g800 text-[11px] rounded-2xl rounded-tr-xs p-2.5 shadow-2xs border border-crm-g200/60 leading-relaxed">
                      <div className="whitespace-pre-wrap break-words">
                        {campaignMessage || 'پیش‌نمایش پیامک کمپین...'}
                      </div>
                      <div className="flex items-center justify-end gap-1 mt-1 text-[9px] text-crm-g400 font-mono">
                        <span>۱۴:۳۲</span>
                        <CheckCheck className="w-3 h-3 text-crm-brand-hover" />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Home bar */}
                <div className="h-4 flex items-center justify-center pt-1">
                  <div className="w-16 h-1 bg-crm-g600 rounded-full" />
                </div>
              </div>

              <p className="text-[11px] text-crm-g400 text-center mt-2 flex items-center gap-1">
                <Smartphone className="w-3.5 h-3.5" />
                <span>پیش‌نمایش پیامک در گوشی گیرندگان</span>
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Modals */}
      <SendSMSModal
        isOpen={isSendModalOpen}
        onClose={() => setIsSendModalOpen(false)}
        onSend={handleSendSMS}
        templates={templates}
        lines={lines}
        contacts={contacts}
        deals={deals}
        initialRecipientMobile={sendModalPreFill.mobile}
        initialRecipientName={sendModalPreFill.name}
        initialMessage={sendModalPreFill.message}
      />

      <SMSDetailModal
        isOpen={isDetailModalOpen}
        onClose={() => {
          setIsDetailModalOpen(false);
          setActiveSentItem(null);
          setActiveReceivedItem(null);
        }}
        sentItem={activeSentItem}
        receivedItem={activeReceivedItem}
        onReply={handleReplyToReceived}
      />

      <AddSMSTemplateModal
        isOpen={isAddTemplateModalOpen}
        onClose={() => {
          setIsAddTemplateModalOpen(false);
          setEditingTemplate(null);
        }}
        onSave={async (newTpl) => {
          try {
            const res = await crmApi.saveSmsTemplate(newTpl);
            if (res?.data) {
              setTemplates((prev) => {
                const exists = prev.some((t) => t.id === res.data.id);
                return exists
                  ? prev.map((t) => (t.id === res.data.id ? res.data : t))
                  : [res.data, ...prev];
              });
            }
            if (onRefreshBootstrap) await onRefreshBootstrap();
            showToast('قالب پیامک در پایگاه داده سرور ذخیره شد.');
          } catch (err: any) {
            showToast(err?.message || 'خطا در ذخیره قالب پیامک');
          }
        }}
        initialTemplate={editingTemplate}
      />

      <AddSMSLineModal
        isOpen={isAddLineModalOpen}
        onClose={() => setIsAddLineModalOpen(false)}
        onSave={async (newLine) => {
          try {
            const res = await crmApi.saveSmsLine(newLine);
            if (res?.data) {
              setLines((prev) => [...prev, res.data]);
            }
            if (onRefreshBootstrap) await onRefreshBootstrap();
            showToast(`خط ${newLine.number} در سرور ثبت و متصل شد.`);
          } catch (err: any) {
            showToast(err?.message || 'خطا در ثبت خط پیامکی');
          }
        }}
      />

      <SMSRechargeModal
        isOpen={isRechargeModalOpen}
        onClose={() => setIsRechargeModalOpen(false)}
        onSuccessRecharge={handleSuccessRecharge}
        currentCredit={creditCount}
      />

      <AddSMSAutomationModal
        isOpen={isAddAutomationModalOpen}
        onClose={() => setIsAddAutomationModalOpen(false)}
        onSave={async (newRule) => {
          try {
            const res = await crmApi.saveSmsAutomation(newRule);
            if (res?.data) {
              setAutomations((prev) => [res.data, ...prev]);
            }
            if (onRefreshBootstrap) await onRefreshBootstrap();
            showToast(`قانون اتوماسیون «${newRule.title}» در سرور ذخیره و فعال شد.`);
          } catch (err: any) {
            showToast(err?.message || 'خطا در ذخیره قانون اتوماسیون');
          }
        }}
        pipelines={pipelines}
        lines={lines}
        templates={templates}
      />
    </div>
  );
}
