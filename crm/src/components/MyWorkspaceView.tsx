import React, { useEffect, useState } from 'react';
import {
  Inbox,
  FileText,
  ShoppingCart,
  CheckSquare,
  Clock,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Zap,
  Users,
  TrendingUp,
  AlertTriangle,
  Package,
  Truck,
  CreditCard,
  ArrowLeft,
  FileDown,
  Factory,
  Wrench,
  Settings,
  MessageSquare,
} from 'lucide-react';
import { AuthenticatedSession, CrmBootstrapData } from '../types';
import { crmApi } from '../services/crmApi';
import { formatPersianNumber, toPersianDigits } from '../utils/persian';
import {
  downloadSampleContactsTemplate,
  downloadSamplePriceListTemplate,
} from '../utils/excel';

interface MyWorkspaceViewProps {
  bootstrap: CrmBootstrapData;
  session: AuthenticatedSession;
  onNavigate: (moduleId: string) => void;
  onOpenQuickSale: () => void;
  onRefresh: () => Promise<void>;
}

export default function MyWorkspaceView({
  bootstrap,
  session,
  onNavigate,
  onOpenQuickSale,
  onRefresh,
}: MyWorkspaceViewProps) {
  const [insights, setInsights] = useState<any | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(true);
  const [creatingPartInquiryId, setCreatingPartInquiryId] = useState<string | null>(null);

  const canViewFinancials =
    session.effective.isSuperAdmin || session.effective.commercialLimits.canViewFinancials;
  const isManager =
    session.effective.isSuperAdmin ||
    session.effective.roleCodes.includes('sales_manager') ||
    session.effective.roleCodes.includes('finance');

  useEffect(() => {
    let active = true;
    crmApi
      .fetchInsights()
      .then((res) => {
        if (active) setInsights(res.data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bootstrap.meta.updatedAt]);

  const inquiries = bootstrap.inquiries || [];
  const orders = bootstrap.orders || [];
  const activities = bootstrap.activities || [];
  const approvals = bootstrap.approvalRequests || [];
  const payments = bootstrap.payments || [];
  const supplyRequests = bootstrap.supplyRequests || [];
  const shipments = bootstrap.shipments || [];

  const openInquiries = inquiries.filter(
    (i: any) => !['converted', 'cancelled'].includes(i.status)
  );
  const overdueInquiries = openInquiries.filter(
    (i: any) => i.slaDeadlineAt && new Date(i.slaDeadlineAt).getTime() < Date.now()
  );
  const pendingProformas = (bootstrap.proformas || []).filter((p) =>
    ['inquiry_new', 'proforma_draft', 'proforma_sent', 'revision_requested'].includes(p.status)
  );
  const activeOrders = orders.filter(
    (o: any) => !['completed', 'cancelled', 'returned'].includes(o.status)
  );
  const pendingActivities = activities.filter((a: any) => !a.isDone);
  const pendingApprovals = approvals.filter((a: any) => a.status === 'pending');
  const pendingPayments = payments.filter((p: any) => p.verificationStatus === 'pending');
  const shortageSupply = supplyRequests.filter((s: any) =>
    ['shortage', 'needs_procurement', 'out_of_stock'].includes(s.status)
  );
  const delayedShipments = shipments.filter((s: any) => s.status === 'delayed');

  // Automated Cheque Due & Open Customer Debt Alerts + My Daily Staff Tasks
  const cheques = bootstrap.cheques || [];
  const pendingCheques = cheques.filter((c: any) => c.status === 'pending' || c.status === 'bounced');
  const indebtedContacts = (bootstrap.contacts || []).filter(
    (c) => (c.currentDebt || 0) > 0 || (c.paymentProfile?.creditUsed || 0) > 0
  );
  const myDailyTasks = (bootstrap.dailyTasks || []).filter(
    (t) =>
      t.assignedToUserId === session.user.id ||
      t.assignedToName === session.user.fullName ||
      session.effective.isSuperAdmin
  );
  const [taskReportDrafts, setTaskReportDrafts] = useState<Record<string, string>>({});
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  // Onboarding Checklist Live Milestones
  const onboardingSteps = [
    {
      id: 'seller_branding',
      title: '۱. تنظیم مشخصات رسمی فروشنده، لوگو و مهر شرکت',
      desc: 'ثبت شماره اقتصادی، نشانی، لوگوی سربرگ و تصویر مهر دیجیتال فاکتور نهایی',
      done: Boolean(
        bootstrap.sellerProfile?.name &&
          (bootstrap.sellerProfile?.logoImageDataUrl || bootstrap.sellerProfile?.stampImageDataUrl)
      ),
      actionLabel: 'تنظیمات پایه و مهر',
      targetModule: 'settings',
    },
    {
      id: 'staff_roles',
      title: '۲. تعریف کارشناسان فروش و نقش‌های دسترسی',
      desc: `پرسنل فعال ثبت‌شده: ${toPersianDigits((bootstrap.staffUsers || []).length)} نفر در ${toPersianDigits((bootstrap.roles || []).length)} نقش سازمانی`,
      done: (bootstrap.staffUsers || []).length >= 1,
      actionLabel: 'مدیریت کارکنان و نقش‌ها',
      targetModule: 'staff',
    },
    {
      id: 'catalog_prices',
      title: '۳. ورود کاتالوگ کالاها و ۵ گرید لیست قیمت (A تا E)',
      desc: `کالاهای فعال در کاتالوگ: ${toPersianDigits(new Set((bootstrap.priceListItems || []).map((i: any) => i.sku).filter(Boolean)).size)} قلم کالا`,
      done: new Set((bootstrap.priceListItems || []).map((i: any) => i.sku).filter(Boolean)).size > 0,
      actionLabel: 'ایمپورت اکسل کالاها',
      targetModule: 'settings',
    },
    {
      id: 'customers_import',
      title: '۴. ورود لیست مشتریان، شرکت‌ها و سقف اعتبار',
      desc: `مشتریان ثبت‌شده: ${toPersianDigits((bootstrap.contacts || []).length)} پرونده مشتری`,
      done: (bootstrap.contacts || []).length > 0,
      actionLabel: 'ورود مشتریان / اکسل',
      targetModule: 'contacts',
    },
    {
      id: 'sms_gateway',
      title: '۵. اتصال خط و درگاه پیامکی مجموعه',
      desc:
        bootstrap.systemSettings?.smsProviderStatus === 'connected'
          ? 'پنل پیامکی متصل و فعال است'
          : 'تنظیم کلید وب‌سرویس کاوه‌نگار، ملی‌پیامک، فراز اس‌ام‌اس یا SMS.ir',
      done: bootstrap.systemSettings?.smsProviderStatus === 'connected',
      actionLabel: 'تنظیم درگاه پیامک',
      targetModule: 'sms',
    },
  ];
  const completedOnboardingCount = onboardingSteps.filter((s) => s.done).length;
  const onboardingPercent = Math.round((completedOnboardingCount / onboardingSteps.length) * 100);

  // Industrial / FORZA Part Replacement Due Alerts
  const dueFactoryParts: {
    partId: string;
    factoryId: string;
    factoryName: string;
    contactId: string;
    contactName: string;
    machineName: string;
    productionLineName: string;
    partName: string;
    sku?: string;
    technicalSpecs: string;
    replacementIntervalDays: number;
    quantityPerUnit: number;
    isCriticalOrRare: boolean;
  }[] = [];

  for (const fac of bootstrap.factories || []) {
    const contact = (bootstrap.contacts || []).find((c) => c.id === fac.contactId);
    for (const mch of fac.machines || []) {
      for (const pt of mch.parts || []) {
        dueFactoryParts.push({
          partId: pt.id,
          factoryId: fac.id,
          factoryName: fac.name,
          contactId: fac.contactId,
          contactName: contact?.name || fac.name,
          machineName: mch.machineName,
          productionLineName: mch.productionLineName,
          partName: pt.partName,
          sku: pt.sku,
          technicalSpecs: pt.technicalSpecs || '',
          replacementIntervalDays: pt.replacementIntervalDays || 90,
          quantityPerUnit: pt.quantityPerUnit || 1,
          isCriticalOrRare: Boolean(pt.isCriticalOrRare),
        });
      }
    }
  }

  const handleCreatePartInquiryFromAlert = async (item: (typeof dueFactoryParts)[number]) => {
    setCreatingPartInquiryId(item.partId);
    try {
      const catalogMatch = (bootstrap.priceListItems || []).find(
        (ci) =>
          (item.sku && ci.sku.toLowerCase() === item.sku.toLowerCase()) ||
          ci.title.includes(item.partName)
      );
      await crmApi.createInquiry({
        channel: 'forza',
        contactId: item.contactId,
        customerName: item.contactName,
        companyName: item.factoryName,
        priority: item.isCriticalOrRare ? 'urgent' : 'high',
        notes: `هشدار موعد تعویض دوره‌ای (${item.replacementIntervalDays} روزه) — کارخانه: ${item.factoryName} | خط: ${item.productionLineName} | دستگاه: ${item.machineName}`,
        items: [
          {
            sku: item.sku || catalogMatch?.sku || 'FORZA-PART',
            title: `${item.partName} (${item.machineName})`,
            quantity: item.quantityPerUnit || 1,
            unit: catalogMatch?.unit || 'عدد',
            unitPrice: catalogMatch?.basePrice || 0,
            technicalSpecs: item.technicalSpecs,
          },
        ],
      });
      setFeedback(`استعلام تامین قطعه «${item.partName}» برای «${item.factoryName}» در صندوق استعلام‌ها ثبت شد.`);
      await onRefresh();
    } catch (err: any) {
      setFeedback(err?.message || 'خطا در ثبت استعلام قطعه');
    } finally {
      setCreatingPartInquiryId(null);
    }
  };

  const handleCompleteDailyTask = async (taskId: string) => {
    setUpdatingTaskId(taskId);
    try {
      await crmApi.updateDailyTask(taskId, {
        status: 'completed',
        completionReport: taskReportDrafts[taskId]?.trim() || 'انجام شد (ثبت از میزکار روزانه)',
      });
      setFeedback('گزارش انجام وظیفه روزانه ثبت شد.');
      await onRefresh();
    } catch (err: any) {
      setFeedback(err?.message || 'خطا در ثبت گزارش وظیفه');
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleDecideApproval = async (id: string, decision: 'approved' | 'rejected') => {
    setDecidingId(id);
    setFeedback(null);
    try {
      await crmApi.decideApproval(
        id,
        decision,
        decision === 'approved' ? 'تایید از میزکار مدیر' : 'رد درخواست از میزکار مدیر'
      );
      setFeedback(decision === 'approved' ? 'درخواست با موفقیت تایید شد.' : 'درخواست رد شد.');
      await onRefresh();
    } catch (err: any) {
      setFeedback(err?.message || 'خطا در ثبت تصمیم');
    } finally {
      setDecidingId(null);
    }
  };

  return (
    <div className="crm-workspace-page p-3 sm:p-5 xl:p-7 space-y-5 max-w-[1600px] mx-auto" dir="rtl">
      {/* Header Row */}
      <div className="crm-workspace-hero bg-white border border-crm-g200 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-extrabold text-crm-g900 tracking-tight">
              میزکار عملیاتی — {session.user.fullName}
            </h1>
            <span className="text-xs px-2 py-0.5 rounded bg-crm-g100 text-crm-g700 border border-crm-g200 font-medium">
              {session.effective.roleNames.join('، ') || 'کاربر سامانه'}
            </span>
          </div>
          <p className="text-xs text-crm-g500 mt-1">
            خلاصه وظایف جاری، استعلام‌های باز، سفارش‌های نیازمند اقدام و تاییدیه‌ها بر اساس نقش شما
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onOpenQuickSale}
            className="px-3.5 py-2 bg-[#E56B1E] hover:bg-[#cf5d17] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Zap className="w-4 h-4" />
            <span>ثبت فروش حضوری سریع</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('inquiries')}
            className="px-3 py-2 bg-white hover:bg-crm-g50 text-crm-g700 border border-crm-g200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Inbox className="w-4 h-4 text-[#E56B1E]" />
            <span>صندوق استعلام‌ها</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('proformas')}
            className="px-3 py-2 bg-white hover:bg-crm-g50 text-crm-g700 border border-crm-g200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileText className="w-4 h-4 text-crm-g600" />
            <span>پیش‌فاکتورها</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="bg-[#fdf3ec] border border-[#f3d9c3] text-[#cf5d17] text-xs rounded-lg px-4 py-2.5 flex items-center justify-between">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[#E56B1E] font-bold cursor-pointer"
          >
            بستن
          </button>
        </div>
      )}

      {/* Company Launch & Onboarding Checklist + 1-Click Excel Templates & Safe Factory Reset */}
      <div className="crm-workspace-section bg-white border border-crm-g200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 bg-orange-50/70 border-b border-orange-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-[#E56B1E]" />
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-crm-g900">
                چک‌لیست گام‌به‌گام راه‌اندازی اولیه مجموعه و شروع به کار واقعی ({toPersianDigits(onboardingPercent)}٪ تکمیل)
              </h2>
              <p className="text-[11px] text-crm-g600">
                ابزارهای آماده‌سازی سریع CRM برای ورود داده‌های واقعی شرکت، دانلود قالب‌های استاندارد اکسل و پاکسازی امن داده‌های آزمایشی
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => downloadSampleContactsTemplate()}
              className="px-2.5 py-1.5 bg-white hover:bg-crm-g50 text-crm-g700 border border-crm-g300 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5 text-[#E56B1E]" />
              <span>دانلود اکسل نمونه مشتریان</span>
            </button>
            <button
              type="button"
              onClick={() => downloadSamplePriceListTemplate('multi_grade', bootstrap.priceLists)}
              className="px-2.5 py-1.5 bg-white hover:bg-crm-g50 text-crm-g700 border border-crm-g300 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5 text-[#E56B1E]" />
              <span>دانلود اکسل نمونه کالاها (A–E)</span>
            </button>
            <button
              type="button"
              onClick={() => setShowOnboarding((v) => !v)}
              className="px-2.5 py-1.5 text-[11px] font-bold text-crm-brand-hover hover:underline cursor-pointer"
            >
              {showOnboarding ? 'بستن چک‌لیست' : 'نمایش چک‌لیست'}
            </button>
          </div>
        </div>

        {showOnboarding && (
          <div className="p-4 grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
            {onboardingSteps.map((step) => (
              <div
                key={step.id}
                className={`p-3 rounded-lg border flex flex-col justify-between gap-2.5 ${
                  step.done
                    ? 'bg-crm-success-soft/40 border-crm-success-soft'
                    : 'bg-crm-g50/70 border-crm-g200'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-crm-g900">{step.title}</span>
                    {step.done ? (
                      <CheckCircle2 className="w-4 h-4 text-crm-success shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-crm-warning shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-crm-g600 leading-relaxed">{step.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(step.targetModule)}
                  className="w-full py-1.5 px-2.5 rounded bg-white hover:bg-crm-g100 border border-crm-g300 text-crm-g800 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                >
                  <span>{step.actionLabel}</span>
                  <ArrowLeft className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* FORZA & Industrial Factory Part Replacement Due Alerts */}
      {dueFactoryParts.length > 0 && (
        <div className="bg-white border border-crm-info-soft rounded-xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Factory className="w-4 h-4 text-crm-info shrink-0" />
              <h2 className="text-xs sm:text-sm font-bold text-crm-g900">
                هشدار موعد تعویض قطعات مصرفی کارخانه‌ها (صنعتی و FORZA — {toPersianDigits(dueFactoryParts.length)} قطعه)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('industrial')}
              className="text-xs font-bold text-crm-info hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>مشاهده شناسنامه صنعتی کارخانه‌ها</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {dueFactoryParts.slice(0, 6).map((item) => (
              <div
                key={item.partId}
                className="p-3 rounded-lg bg-crm-g50 border border-crm-g200 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-bold text-crm-g900 truncate flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5 text-[#E56B1E] shrink-0" />
                    <span className="truncate">{item.partName}</span>
                    {item.isCriticalOrRare && (
                      <span className="px-1.5 py-0.5 rounded bg-crm-danger-soft text-crm-danger border border-crm-danger-soft text-[10px]">
                        حیاتی
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-crm-g600 truncate">
                    {item.factoryName} — {item.machineName} ({item.productionLineName})
                  </div>
                  <div className="text-[10px] text-crm-g500">
                    دوره تعویض: هر {toPersianDigits(item.replacementIntervalDays)} روز | مصرف: {toPersianDigits(item.quantityPerUnit)} عدد
                  </div>
                </div>
                <button
                  type="button"
                  disabled={creatingPartInquiryId === item.partId}
                  onClick={() => void handleCreatePartInquiryFromAlert(item)}
                  className="px-2.5 py-1.5 bg-[#E56B1E] hover:bg-[#cf5d17] text-white rounded-lg text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  {creatingPartInquiryId === item.partId ? 'در حال ثبت...' : 'ثبت استعلام قطعه'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('inquiries')}
          className="crm-workspace-kpi bg-white border border-crm-g200 rounded-xl p-4 text-right hover:border-[#E56B1E] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-crm-g500 text-xs">
            <span>استعلام‌های باز</span>
            <Inbox className="w-4 h-4 text-[#E56B1E]" />
          </div>
          <div className="text-2xl font-bold text-crm-g900 mt-2 tabular-nums">
            {toPersianDigits(openInquiries.length)}
          </div>
          <div className="text-[11px] text-crm-danger mt-1">
            {overdueInquiries.length > 0
              ? `${toPersianDigits(overdueInquiries.length)} مورد عبور از مهلت SLA`
              : 'بدون تأخیر SLA'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('proformas')}
          className="crm-workspace-kpi bg-white border border-crm-g200 rounded-xl p-4 text-right hover:border-[#E56B1E] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-crm-g500 text-xs">
            <span>پیش‌فاکتورهای جاری</span>
            <FileText className="w-4 h-4 text-crm-info" />
          </div>
          <div className="text-2xl font-bold text-crm-g900 mt-2 tabular-nums">
            {toPersianDigits(pendingProformas.length)}
          </div>
          <div className="text-[11px] text-crm-g500 mt-1">
            از مجموع {toPersianDigits(bootstrap.proformas.length)} سند
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="crm-workspace-kpi bg-white border border-crm-g200 rounded-xl p-4 text-right hover:border-[#E56B1E] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-crm-g500 text-xs">
            <span>سفارش‌های فعال</span>
            <ShoppingCart className="w-4 h-4 text-crm-success" />
          </div>
          <div className="text-2xl font-bold text-crm-g900 mt-2 tabular-nums">
            {toPersianDigits(activeOrders.length)}
          </div>
          <div className="text-[11px] text-crm-warning mt-1">
            {shortageSupply.length > 0
              ? `${toPersianDigits(shortageSupply.length)} قلم نیازمند تأمین`
              : 'وضعیت تأمین عادی'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('activities')}
          className="crm-workspace-kpi bg-white border border-crm-g200 rounded-xl p-4 text-right hover:border-[#E56B1E] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-crm-g500 text-xs">
            <span>فعالیت‌های باز</span>
            <CheckSquare className="w-4 h-4 text-crm-warning" />
          </div>
          <div className="text-2xl font-bold text-crm-g900 mt-2 tabular-nums">
            {toPersianDigits(pendingActivities.length)}
          </div>
          <div className="text-[11px] text-crm-g500 mt-1">
            کل فعالیت‌ها: {toPersianDigits(activities.length)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('contacts')}
          className="crm-workspace-kpi bg-white border border-crm-g200 rounded-xl p-4 text-right hover:border-[#E56B1E] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-crm-g500 text-xs">
            <span>مشتریان در دسترس</span>
            <Users className="w-4 h-4 text-crm-info" />
          </div>
          <div className="text-2xl font-bold text-crm-g900 mt-2 tabular-nums">
            {toPersianDigits(bootstrap.contacts.length)}
          </div>
          <div className="text-[11px] text-crm-g500 mt-1">
            محدوده نمایش: {session.effective.dataScope === 'all' ? 'کل سازمان' : 'مشتریان من'}
          </div>
        </button>
      </div>

      {/* Automated Cheque Due & Open Debt Alert Strip */}
      {canViewFinancials && (pendingCheques.length > 0 || indebtedContacts.length > 0) && (
        <div className="bg-crm-warning-soft/90 border border-crm-warning-soft rounded-xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-crm-warning shrink-0" />
              <h2 className="text-xs sm:text-sm font-bold text-crm-warning">
                هشدار خودکار سررسید چک‌ها و بدهی‌های باز مشتریان
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('finance')}
              className="text-xs font-bold text-crm-warning hover:underline flex items-center gap-1 cursor-pointer self-start sm:self-auto"
            >
              <span>مدیریت چک‌ها و حسابداری</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="bg-white border border-crm-warning-soft/80 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between font-bold text-crm-g800">
                <span>چک‌های در جریان یا سررسید نزدیک</span>
                <span className="px-2 py-0.5 rounded bg-crm-warning-soft text-crm-warning tabular-nums">
                  {toPersianDigits(pendingCheques.length)} فقره
                </span>
              </div>
              {pendingCheques.length === 0 ? (
                <p className="text-[11px] text-crm-g400">چک در انتظار وصولی ثبت نشده است.</p>
              ) : (
                <div className="divide-y divide-crm-g100">
                  {pendingCheques.slice(0, 3).map((chk: any) => (
                    <div key={chk.id} className="py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-crm-g800 truncate">
                          {chk.customerName || 'مشتری'} — بانک {chk.bankName || 'نامشخص'}
                        </div>
                        <div className="text-[11px] text-crm-g500">
                          سررسید: {chk.dueDate || '-'} | صیادی: {chk.sayadId || chk.chequeNumber || '-'}
                        </div>
                      </div>
                      <span className="font-bold text-crm-warning tabular-nums shrink-0">
                        {formatPersianNumber(chk.amount || 0)} تومان
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-crm-warning-soft/80 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between font-bold text-crm-g800">
                <span>مشتریان دارای بدهی باز / اعتبار مصرف‌شده</span>
                <span className="px-2 py-0.5 rounded bg-crm-danger-soft text-crm-danger tabular-nums">
                  {toPersianDigits(indebtedContacts.length)} مشتری
                </span>
              </div>
              {indebtedContacts.length === 0 ? (
                <p className="text-[11px] text-crm-g400">بدهی بازی برای مشتریان ثبت نشده است.</p>
              ) : (
                <div className="divide-y divide-crm-g100">
                  {indebtedContacts.slice(0, 3).map((c) => {
                    const debtVal = c.currentDebt || c.paymentProfile?.creditUsed || 0;
                    return (
                      <div key={c.id} className="py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-crm-g800 truncate">
                            {c.name} {c.companyName ? `(${c.companyName})` : ''}
                          </div>
                          <div className="text-[11px] text-crm-g500">
                            سقف اعتبار: {formatPersianNumber(c.paymentProfile?.creditLimit || 0)}
                          </div>
                        </div>
                        <span className="font-bold text-crm-danger tabular-nums shrink-0">
                          {formatPersianNumber(debtVal)} بدهکار
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left/Right 2-col Action Queues */}
        <div className="lg:col-span-2 space-y-5">
          {/* Daily Assigned Staff Tasks Board */}
          <div className="bg-white border border-crm-g200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-crm-g200 flex items-center justify-between bg-crm-g50">
              <div className="flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-[#E56B1E]" />
                <h2 className="text-sm font-bold text-crm-g800">
                  وظایف روزانه ارجاع‌شده ({toPersianDigits(myDailyTasks.filter((t) => t.status !== 'completed').length)} باز)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('staff')}
                className="text-xs text-[#E56B1E] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>میز ارجاع وظایف کارکنان</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="divide-y divide-crm-g100">
              {myDailyTasks.length === 0 ? (
                <div className="p-5 text-center text-xs text-crm-g400">
                  وظیفه روزانه‌ای برای امروز ثبت نشده است. مدیر می‌تواند از بخش «کارکنان و وظایف» وظیفه روزانه تعریف کند.
                </div>
              ) : (
                myDailyTasks.slice(0, 5).map((task) => (
                  <div
                    key={task.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-crm-g900">{task.title}</span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-semibold ${
                            task.status === 'completed'
                              ? 'bg-crm-success-soft text-crm-success border border-crm-success-soft'
                              : task.priority === 'urgent' || task.priority === 'high'
                              ? 'bg-crm-danger-soft text-crm-danger border border-crm-danger-soft'
                              : 'bg-crm-g100 text-crm-g700'
                          }`}
                        >
                          {task.status === 'completed'
                            ? 'انجام‌شده'
                            : task.priority === 'urgent'
                            ? 'فوری'
                            : task.priority === 'high'
                            ? 'اولویت بالا'
                            : 'در جریان'}
                        </span>
                      </div>
                      {task.description && (
                        <div className="text-[11px] text-crm-g600">{task.description}</div>
                      )}
                      <div className="text-[11px] text-crm-g400">
                        مسئول: {task.assignedToName} | سررسید: {task.dueDate}
                        {task.relatedEntityTitle ? ` | پرونده: ${task.relatedEntityTitle}` : ''}
                      </div>
                    </div>

                    {task.status !== 'completed' ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="text"
                          value={taskReportDrafts[task.id] || ''}
                          onChange={(e) =>
                            setTaskReportDrafts((prev) => ({ ...prev, [task.id]: e.target.value }))
                          }
                          placeholder="گزارش کوتاه انجام کار..."
                          className="border border-crm-g300 rounded-lg px-2.5 py-1.5 text-xs w-44 focus:outline-none focus:border-[#E56B1E]"
                        />
                        <button
                          type="button"
                          disabled={updatingTaskId === task.id}
                          onClick={() => void handleCompleteDailyTask(task.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#E56B1E] hover:bg-[#cf5d17] text-white font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>ثبت انجام</span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-crm-success font-semibold shrink-0">
                        گزارش: {task.completionReport || 'تکمیل شد'}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
          {/* Manager Approval Queue */}
          {isManager && (
            <div className="bg-white border border-crm-g200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-crm-g200 flex items-center justify-between bg-crm-g50">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-crm-warning" />
                  <h2 className="text-sm font-bold text-crm-g800">
                    صف تاییدیه‌های مدیریتی ({toPersianDigits(pendingApprovals.length)})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('staff')}
                  className="text-xs text-[#E56B1E] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>مشاهده همه</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="divide-y divide-crm-g100">
                {pendingApprovals.length === 0 ? (
                  <div className="p-6 text-center text-xs text-crm-g400">
                    در حال حاضر درخواست تایید باز وجود ندارد.
                  </div>
                ) : (
                  pendingApprovals.slice(0, 6).map((req: any) => (
                    <div
                      key={req.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-crm-g800">{req.entityTitle}</div>
                        <div className="text-[11px] text-crm-g600">{req.reason}</div>
                        <div className="text-[11px] text-crm-g400">
                          درخواست‌کننده: {req.requestedByName}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          type="button"
                          disabled={decidingId === req.id}
                          onClick={() => handleDecideApproval(req.id, 'approved')}
                          className="px-2.5 py-1.5 bg-crm-success hover:bg-crm-success text-white text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>تایید</span>
                        </button>
                        <button
                          type="button"
                          disabled={decidingId === req.id}
                          onClick={() => handleDecideApproval(req.id, 'rejected')}
                          className="px-2.5 py-1.5 bg-crm-danger-soft hover:bg-crm-danger-soft text-crm-danger border border-crm-danger-soft text-xs font-semibold rounded-lg flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>رد</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Recent Open Inquiries */}
          <div className="bg-white border border-crm-g200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-crm-g200 flex items-center justify-between bg-crm-g50">
              <div className="flex items-center gap-2">
                <Inbox className="w-4 h-4 text-[#E56B1E]" />
                <h2 className="text-sm font-bold text-crm-g800">
                  استعلام‌های باز و نیازمند پیگیری
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('inquiries')}
                className="text-xs text-[#E56B1E] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>صندوق استعلام‌ها</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="divide-y divide-crm-g100">
              {openInquiries.length === 0 ? (
                <div className="p-6 text-center text-xs text-crm-g400">
                  استعلام بازی ثبت نشده است.
                </div>
              ) : (
                openInquiries.slice(0, 6).map((inq: any) => {
                  const isOverdue =
                    inq.slaDeadlineAt && new Date(inq.slaDeadlineAt).getTime() < Date.now();
                  return (
                    <div
                      key={inq.id}
                      className="p-3.5 flex items-center justify-between gap-3 hover:bg-crm-g50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-bold text-crm-g700">
                            {inq.code}
                          </span>
                          <span className="text-xs font-semibold text-crm-g900 truncate">
                            {inq.customerName}
                          </span>
                          {isOverdue && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-crm-danger-soft text-crm-danger border border-crm-danger-soft font-semibold">
                              تأخیر SLA
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-crm-g500 mt-0.5">
                          کانال: {inq.channel} | مسئول: {inq.assignedExpert || 'تعیین‌نشده'} |{' '}
                          {toPersianDigits((inq.items || []).length)} قلم
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('inquiries')}
                        className="px-2.5 py-1.5 text-xs border border-crm-g200 rounded-lg hover:bg-white text-crm-g700 cursor-pointer flex-shrink-0"
                      >
                        بررسی
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Pending Activities */}
          <div className="bg-white border border-crm-g200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-crm-g200 flex items-center justify-between bg-crm-g50">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-crm-warning" />
                <h2 className="text-sm font-bold text-crm-g800">فعالیت‌ها و پیگیری‌های پیش‌رو</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('activities')}
                className="text-xs text-[#E56B1E] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>مدیریت فعالیت‌ها</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="divide-y divide-crm-g100">
              {pendingActivities.length === 0 ? (
                <div className="p-6 text-center text-xs text-crm-g400">
                  فعالیت باز یا عقب‌افتاده‌ای ندارید.
                </div>
              ) : (
                pendingActivities.slice(0, 5).map((act: any) => (
                  <div
                    key={act.id}
                    className="p-3.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-crm-g800">{act.title}</div>
                      <div className="text-[11px] text-crm-g500 mt-0.5">
                        {act.personName || act.companyName || 'عمومی'} — {act.date}{' '}
                        {act.time ? `ساعت ${toPersianDigits(act.time)}` : ''}
                      </div>
                    </div>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-crm-g100 text-crm-g600">
                      {act.owner}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Side Column: Operational Alerts & Data-Driven Insights */}
        <div className="space-y-5">
          {/* Operational Department Alerts */}
          <div className="bg-white border border-crm-g200 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-bold text-crm-g800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-crm-warning" />
              <span>وضعیت عملیاتی واحدها</span>
            </h2>
            <div className="space-y-2 text-xs">
              {canViewFinancials && (
                <button
                  type="button"
                  onClick={() => onNavigate('finance')}
                  className="w-full p-3 rounded-lg border border-crm-g200 hover:border-[#E56B1E] flex items-center justify-between text-right cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-crm-g700 font-medium">
                    <CreditCard className="w-4 h-4 text-crm-info" />
                    پرداخت‌های در انتظار تایید مالی
                  </span>
                  <span className="font-bold tabular-nums text-crm-g900">
                    {toPersianDigits(pendingPayments.length)}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('orders')}
                className="w-full p-3 rounded-lg border border-crm-g200 hover:border-[#E56B1E] flex items-center justify-between text-right cursor-pointer"
              >
                <span className="flex items-center gap-2 text-crm-g700 font-medium">
                  <Package className="w-4 h-4 text-crm-warning" />
                  اقلام دارای کسری / نیازمند تأمین
                </span>
                <span className="font-bold tabular-nums text-crm-g900">
                  {toPersianDigits(shortageSupply.length)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('orders')}
                className="w-full p-3 rounded-lg border border-crm-g200 hover:border-[#E56B1E] flex items-center justify-between text-right cursor-pointer"
              >
                <span className="flex items-center gap-2 text-crm-g700 font-medium">
                  <Truck className="w-4 h-4 text-crm-danger" />
                  مرسوله‌های دارای تأخیر ارسال
                </span>
                <span className="font-bold tabular-nums text-crm-g900">
                  {toPersianDigits(delayedShipments.length)}
                </span>
              </button>
            </div>
          </div>

          {/* Data-Driven Smart Insights */}
          <div className="bg-white border border-crm-g200 rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-bold text-crm-g800 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#E56B1E]" />
              <span>تحلیل هوشمند فروش و مشتریان</span>
            </h2>
            {!insights ? (
              <div className="text-xs text-crm-g400 py-4 text-center">
                در حال محاسبه شاخص‌های واقعی...
              </div>
            ) : insights.dataSufficiency !== 'sufficient' ? (
              <div className="bg-crm-g50 border border-crm-g200 rounded-lg p-3.5 text-xs text-crm-g600 leading-relaxed space-y-1.5">
                <div className="font-bold text-crm-g800">اطلاعات کافی نیست</div>
                <p>
                  {insights.insufficientDataMessage ||
                    'پس از ثبت حداقل ۳ سفارش قطعی، تحلیل‌های روند خرید دقیق‌تر می‌شوند.'}
                </p>
                <div className="pt-1 text-[11px] text-crm-g500">
                  سفارش‌های قطعی فعلی: {toPersianDigits(insights.salesSummary?.confirmedOrdersCount || 0)}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                {canViewFinancials && (
                  <div className="p-3 rounded-lg bg-crm-success-soft border border-crm-success-soft flex items-center justify-between">
                    <span className="text-crm-success font-medium">مجموع فروش قطعی</span>
                    <span className="font-bold text-crm-success tabular-nums">
                      {formatPersianNumber(insights.salesSummary?.confirmedSalesAmount || 0)} تومان
                    </span>
                  </div>
                )}
                {canViewFinancials && (
                  <div className="p-3 rounded-lg bg-crm-g50 border border-crm-g200 flex items-center justify-between">
                    <span className="text-crm-g700">پیش‌فاکتورهای باز (جدا از فروش قطعی)</span>
                    <span className="font-bold text-crm-g900 tabular-nums">
                      {formatPersianNumber(insights.salesSummary?.proformaPipelineAmount || 0)} تومان
                    </span>
                  </div>
                )}
                <div className="text-[11px] text-crm-g500">
                  {insights.salesSummary?.note}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
