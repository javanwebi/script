import { useMemo } from 'react';
import {
  Activity, AlertTriangle, ArrowLeft, Clock3, FileClock, FileText,
  Inbox, Package, PhoneCall, Users, Workflow,
} from 'lucide-react';
import type { CrmBootstrapData, DossierEntityType } from '../types';
import { deriveSalesDashboardMetrics } from '../utils/salesDashboardMetrics';
import { formatExactPersianDateTime, toPersianDigits } from '../utils/persian';

interface Props {
  bootstrap: CrmBootstrapData;
  onNavigate: (moduleId: string) => void;
  onOpenDossier: (type: DossierEntityType, id: string) => void;
  userName: string;
}

type Tile = {
  key: keyof ReturnType<typeof deriveSalesDashboardMetrics>;
  title: string;
  description: string;
  route: string;
  Icon: typeof Inbox;
  tone: string;
  getLabel: (row: any) => string;
  getSubLabel: (row: any) => string;
  open?: (row: any) => [DossierEntityType, string] | null;
};

const tiles: Tile[] = [
  {
    key: 'websiteRequests', title: 'درخواست‌های جدید سایت', description: 'درخواست‌های باز و پیگیری‌نشده وب‌سایت', route: 'inquiries', Icon: Inbox, tone: 'orange',
    getLabel: (row) => row.customerName || row.buyer?.name || row.title || row.code || 'درخواست سایت',
    getSubLabel: (row) => row.code || row.externalInquiryId || row.createdAt || 'درخواست ثبت‌شده',
    open: (row) => row.sourceRecordId ? ['proforma', String(row.sourceRecordId)] : row.proformaId ? ['proforma', String(row.proformaId)] : null,
  },
  {
    key: 'proformasNeedingAction', title: 'پیش‌فاکتورهای نیازمند اقدام', description: 'استعلام‌های باز، اصلاحات و پیش‌فاکتورهای منتظر تأیید مشتری', route: 'proformas', Icon: FileText, tone: 'amber',
    getLabel: (row) => `پیش‌فاکتور ${row.proformaSerial ? `#${toPersianDigits(row.proformaSerial)}` : ''} · ${row.buyer?.name || row.customerName || 'مشتری'}`,
    getSubLabel: (row) => ({ inquiry_new: 'استعلام جدید؛ نیازمند اقدام', proforma_sent: 'ارسال‌شده؛ منتظر تأیید مشتری', customer_approved: 'تأیید مشتری؛ نیازمند ثبت سفارش', revision_requested: 'درخواست اصلاح؛ نیازمند بررسی', proforma_draft: 'پیش‌نویس؛ نیازمند تکمیل' }[row.status] || 'در انتظار اقدام فروش'), open: (row) => row.id ? ['proforma', String(row.id)] : null,
  },
  {
    key: 'followupsToday', title: 'پیگیری‌های امروز', description: 'فعالیت‌های ناتمام با موعد امروز', route: 'activities', Icon: PhoneCall, tone: 'blue',
    getLabel: (row) => row.title || 'فعالیت فروش', getSubLabel: (row) => row.personName || row.companyName || row.time || 'موعد امروز',
    open: (row) => row.dealId ? ['deal', String(row.dealId)] : row.contactId ? ['contact', String(row.contactId)] : null,
  },
  {
    key: 'customersWithoutFollowup', title: 'مشتریان بدون پیگیری باز', description: 'مشتریانی که فعالیت ناتمام متصل ندارند', route: 'contacts', Icon: Users, tone: 'violet',
    getLabel: (row) => row.companyName || row.name || 'مشتری', getSubLabel: (row) => row.owner || row.mobile || 'پرونده مشتری',
    open: (row) => row.id ? ['contact', String(row.id)] : null,
  },
  {
    key: 'stagnantDeals', title: 'معاملات راکد', description: 'معاملات باز بدون رویداد فروش در ۱۴ روز گذشته', route: 'deals', Icon: Workflow, tone: 'rose',
    getLabel: (row) => row.title || row.customerName || 'معامله', getSubLabel: (row) => row.stageName || row.owner || 'معامله باز',
    open: (row) => row.id ? ['deal', String(row.id)] : null,
  },
  {
    key: 'expiringProformas', title: 'پیش‌فاکتورهای نزدیک انقضا', description: 'پیش‌فاکتورهای ارسال‌شده با مهلت ۲۴ ساعت آینده', route: 'proformas', Icon: FileClock, tone: 'amber',
    getLabel: (row) => `پیش‌فاکتور #${toPersianDigits(row.proformaSerial || '')} · ${row.buyer?.name || 'مشتری'}`,
    getSubLabel: (row) => formatExactPersianDateTime(row.priceValidityDate) || row.validUntilJalali || 'مهلت دقیق ثبت نشده',
    open: (row) => row.id ? ['proforma', String(row.id)] : null,
  },
  {
    key: 'ordersWithIssues', title: 'سفارش‌های دارای مشکل یا تأخیر', description: 'تاخیر، وضعیت مالی باز یا کمبود تامین ثبت‌شده', route: 'orders-shipping', Icon: AlertTriangle, tone: 'rose',
    getLabel: (row) => `سفارش ${row.orderNumber || row.code || ''} · ${row.customerName || 'مشتری'}`,
    getSubLabel: (row) => row.shippingStatus === 'delayed' ? 'ارسال با تأخیر' : row.financialStatus === 'pending_verification' ? 'پرداخت منتظر تأیید مالی' : row.financialStatus === 'partially_paid' ? 'پرداخت ناقص' : row.financialStatus === 'unpaid' ? 'تسویه‌نشده' : row.supplyStatus === 'shortage' ? 'کمبود تأمین' : row.status || row.shippingStatus || 'نیازمند بررسی', open: (row) => row.id ? ['order', String(row.id)] : null,
  },
];

const toneClasses: Record<string, string> = {
  orange: 'bg-crm-brand-soft text-[#B4501A] border-crm-brand-soft',
  amber: 'bg-crm-warning-soft text-crm-warning border-crm-warning-soft',
  blue: 'bg-crm-info-soft text-crm-info border-crm-info-soft',
  violet: 'bg-crm-info-soft text-crm-info border-crm-info-soft',
  rose: 'bg-crm-danger-soft text-crm-danger border-crm-danger-soft',
};

export default function SalesDashboardView({ bootstrap, onNavigate, onOpenDossier, userName }: Props) {
  const metrics = useMemo(() => deriveSalesDashboardMetrics(bootstrap), [bootstrap]);
  const welcome = userName || 'همکار فروش';
  const today = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'full', timeZone: 'Asia/Tehran' }).format(new Date());

  return (
    <main className="mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8" dir="rtl">
      <header className="mb-6 flex flex-col gap-4 rounded-2xl border border-crm-g200 bg-white p-5 shadow-sm sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-crm-brand-soft px-3 py-1 text-[11px] font-bold text-[#bb4d0d]">
            <span className="h-2 w-2 rounded-full bg-[#E56B1E]" />
            میز فروش صنعت‌پیش
          </div>
          <h1 className="text-xl font-black text-crm-g900 sm:text-2xl">سلام {welcome}</h1>
          <p className="mt-1 text-sm text-crm-g500">نمای روزانه از کارهای ثبت‌شده و پرونده‌های نیازمند پیگیری؛ فقط بر پایه داده‌های در دسترس شما.</p>
        </div>
        <div className="flex items-center gap-2 self-start rounded-xl border border-crm-g200 bg-crm-g50 px-3 py-2 text-xs text-crm-g600 sm:self-auto">
          <Clock3 size={15} className="text-[#E56B1E]" /> {today}
        </div>
      </header>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="شاخص‌های عملیاتی فروش">
        {tiles.map(({ key, title, description, route, Icon, tone, getLabel, getSubLabel, open }) => {
          const rows = metrics[key] as any[];
          return (
            <article key={key} className="min-w-0 rounded-2xl border border-crm-g200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md">
              <button type="button" onClick={() => onNavigate(route)} className="flex w-full items-start gap-3 text-right focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E56B1E]">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border ${toneClasses[tone]}`}><Icon size={19} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-extrabold leading-6 text-crm-g900">{title}</span>
                  <span className="mt-0.5 block text-[11px] leading-5 text-crm-g500">{description}</span>
                </span>
                <span className="rounded-lg bg-crm-g100 px-2.5 py-1 text-sm font-black tabular-nums text-crm-g800">{toPersianDigits(rows.length)}</span>
              </button>
              {rows.length > 0 ? (
                <ul className="mt-3 divide-y divide-crm-g100 border-t border-crm-g100">
                  {rows.slice(0, 2).map((row, index) => {
                    const target = open?.(row) || null;
                    const content = <><span className="block truncate text-xs font-bold text-crm-g700">{getLabel(row)}</span><span className="mt-1 block truncate text-[10px] text-crm-g500">{getSubLabel(row)}</span></>;
                    return <li key={row.id || row.externalInquiryId || `${key}-${index}`} className="py-2">
                      {target ? <button type="button" onClick={() => onOpenDossier(target[0], target[1])} className="w-full text-right">{content}</button> : <div>{content}</div>}
                    </li>;
                  })}
                </ul>
              ) : (
                <p className="mt-3 border-t border-crm-g100 pt-3 text-[11px] text-crm-g400">موردی در داده‌های ثبت‌شده این بخش نیست.</p>
              )}
              <button type="button" onClick={() => onNavigate(route)} className="mt-2 inline-flex min-h-9 items-center gap-1 text-[11px] font-bold text-[#B4501A] hover:text-[#9c3f08]">
                مشاهده کارتابل <ArrowLeft size={14} />
              </button>
            </article>
          );
        })}
      </section>

      <section className="mt-5 grid gap-3 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-2xl border border-crm-g200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div><h2 className="text-sm font-extrabold text-crm-g900">مسیرهای کاری سریع</h2><p className="mt-1 text-xs text-crm-g500">ورود مستقیم به ابزارهای واقعی ثبت و پیگیری.</p></div>
            <Activity className="text-[#E56B1E]" size={19} />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['inquiries', 'صندوق استعلام‌ها', Inbox], ['deals', 'کاریز معاملات', Workflow],
              ['activities', 'فعالیت‌های فروش', PhoneCall], ['orders-shipping', 'سفارش و ارسال', Package],
            ].map(([route, label, Icon]: any) => <button key={route} type="button" onClick={() => onNavigate(route)} className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-crm-g200 bg-crm-g50 px-3 text-xs font-bold text-crm-g700 hover:border-crm-brand-line hover:bg-crm-brand-soft">
              <Icon size={16} className="text-[#E56B1E]" />{label}
            </button>)}
          </div>
        </div>
        <div className="rounded-2xl border border-crm-brand-soft bg-gradient-to-br from-crm-brand-soft to-white p-4 shadow-sm sm:p-5">
          <h2 className="text-sm font-extrabold text-crm-g900">یادآوری داده‌ای</h2>
          <p className="mt-2 text-xs leading-6 text-crm-g600">مواردی که موعد یا مهلت دقیق ندارند در شمارنده «امروز» یا «نزدیک انقضا» حدس زده نمی‌شوند. برای جزئیات بیشتر، کارتابل مربوط را باز کنید.</p>
          <div className="mt-3 text-[11px] font-semibold text-[#9a4b1a]">به‌روزرسانی داده: {formatExactPersianDateTime(bootstrap.meta?.updatedAt) || 'زمان ثبت نشده'}</div>
        </div>
      </section>
    </main>
  );
}
