import type { CrmModuleKey, EffectiveAuthInfo } from './types';

export type WorkspaceRoute = { id: string; label: string; module: CrmModuleKey };
export type WorkspaceGroup = { id: string; label: string; routes: WorkspaceRoute[] };

export const workspaceGroups: WorkspaceGroup[] = [
  { id: 'daily', label: 'میزکار', routes: [
    { id: 'workspace', label: 'میزکار امروز', module: 'workspace' },
    { id: 'activities', label: 'فعالیت‌ها و پیگیری', module: 'activities' },
  ] },
  { id: 'sales', label: 'درخواست و پیگیری', routes: [
    { id: 'inquiries-online', label: 'درخواست‌های سایت', module: 'inquiries' },
    { id: 'inquiries-direct', label: 'فروش حضوری و تلفنی', module: 'inquiries' },
    { id: 'inquiries-other', label: 'سایر درخواست‌ها', module: 'inquiries' },
    { id: 'inquiries', label: 'نمای همه درخواست‌ها', module: 'inquiries' },
    { id: 'deals', label: 'کاریز معاملات', module: 'deals' },
  ] },
  { id: 'documents', label: 'اسناد و سفارش‌ها', routes: [
    { id: 'proformas', label: 'پیش‌فاکتورهای CRM', module: 'proformas' },
    { id: 'sepidar-proforma-queue', label: 'ارسال پیش‌فاکتور سپیدار', module: 'proformas' },
    { id: 'documents-center', label: 'اسناد رسمی فروش', module: 'contacts' },
    { id: 'orders', label: 'سفارش‌ها', module: 'orders' },
  ] },
  { id: 'customers', label: 'مشتریان', routes: [
    { id: 'contacts', label: 'کارپوشه مشتریان', module: 'contacts' },
    { id: 'industrial', label: 'پرونده صنعتی و FORZA', module: 'industrial' },
  ] },
  { id: 'logistics', label: 'کالا و عملیات', routes: [
    { id: 'price-lists', label: 'کالا و لیست قیمت A–E', module: 'price_lists' },
    { id: 'warehouse-ops', label: 'موجودی و عملیات انبار', module: 'supply' },
    { id: 'orders-supply', label: 'درخواست‌های تأمین', module: 'supply' },
    { id: 'orders-shipping', label: 'ارسال و مرسوله‌ها', module: 'shipping' },
    { id: 'orders-returns', label: 'تحویل و مرجوعی', module: 'returns' },
  ] },
  { id: 'management', label: 'مالی و مدیریت', routes: [
    { id: 'finance', label: 'پرداخت، چک و اعتبار', module: 'finance' },
    { id: 'analytics-dashboard', label: 'شاخص‌های عملکرد', module: 'reports' },
    { id: 'analytics-reports', label: 'گزارش‌های فروش', module: 'reports' },
    { id: 'analytics-goals', label: 'اهداف و پورسانت', module: 'goals' },
  ] },
  { id: 'settings', label: 'تنظیمات', routes: [
    { id: 'settings-system', label: 'تنظیمات پایه و بکاپ', module: 'settings' },
    { id: 'settings-import', label: 'ورود و تطبیق اطلاعات', module: 'settings' },
    { id: 'settings-sms', label: 'تنظیمات پیامک', module: 'settings' },
    { id: 'settings-contacts', label: 'تنظیمات مشتریان', module: 'settings' },
    { id: 'settings-lostReasons', label: 'دلایل شکست', module: 'settings' },
    { id: 'settings-leadSources', label: 'شیوه آشنایی', module: 'settings' },
    { id: 'staff', label: 'کارکنان و دسترسی‌ها', module: 'staff' },
    { id: 'integrations', label: 'اتصالات سایت و حسابداری', module: 'integrations' },
    { id: 'sepidar', label: 'اتصال سپیدیار', module: 'integrations' },
    { id: 'automation', label: 'اتوماسیون فروش', module: 'automation' },
    { id: 'sms', label: 'پیامک‌ها', module: 'sms' },
  ] },
];

export function canViewModule(auth: EffectiveAuthInfo | undefined, module: CrmModuleKey): boolean {
  return !auth || auth.isSuperAdmin || module === 'workspace' || !!auth.permissions[module]?.includes('view');
}

export function visibleWorkspaceGroups(auth?: EffectiveAuthInfo): WorkspaceGroup[] {
  return workspaceGroups.map(group => ({ ...group, routes: group.routes.filter(route => canViewModule(auth, route.module)) })).filter(group => group.routes.length);
}

export function workspaceTitle(id: string): string {
  return workspaceGroups.flatMap(group => group.routes).find(route => route.id === id)?.label || 'میزکار';
}

/** Navigation only: these are work areas, not the status of a particular order. */
export const salesWorkflow: Array<WorkspaceRoute & { aliases: string[] }> = [
  { id: 'inquiries', label: 'دریافت و پیگیری', module: 'inquiries', aliases: ['inquiries-online', 'inquiries-direct', 'inquiries-other', 'deals'] },
  { id: 'proformas', label: 'پیش‌فاکتور CRM', module: 'proformas', aliases: [] },
  { id: 'sepidar-proforma-queue', label: 'ارسال سند سپیدار', module: 'proformas', aliases: [] },
  { id: 'documents-center', label: 'اسناد رسمی', module: 'contacts', aliases: [] },
  { id: 'finance', label: 'تأیید مالی', module: 'finance', aliases: ['finance-approvals'] },
  { id: 'orders', label: 'سفارش', module: 'orders', aliases: [] },
  { id: 'warehouse-ops', label: 'تأمین و انبار', module: 'supply', aliases: ['orders-supply', 'supply'] },
  { id: 'orders-shipping', label: 'ارسال و تحویل', module: 'shipping', aliases: [] },
  { id: 'orders-returns', label: 'مرجوعی', module: 'returns', aliases: [] },
 ];

export function visibleSalesWorkflow(auth?: EffectiveAuthInfo) {
  return salesWorkflow.filter(step => canViewModule(auth, step.module));
}

export function activeSalesWorkflow(route: string) {
  return salesWorkflow.find(step => step.id === route || step.aliases.includes(route))?.id;
}
