export const API_INTEGRATION_SCOPE_GROUPS = [
  {
    id: 'integration',
    label: 'اتصال و سلامت',
    description: 'بررسی اعتبار اتصال و مشخصات کلید',
    scopes: [
      { value: 'integration:health:read', label: 'بررسی سلامت API' },
      { value: 'integration:identity:read', label: 'مشاهده مشخصات اتصال' },
    ],
  },
  {
    id: 'catalog',
    label: 'کاتالوگ و فروشگاه',
    description: 'اطلاعات محصولات، SKUها و تغییرات کاتالوگ',
    scopes: [
      { value: 'catalog:read', label: 'مشاهده کاتالوگ' },
      { value: 'catalog:write', label: 'ویرایش مشخصات فنی SKU' },
    ],
  },
  {
    id: 'customers',
    label: 'مشتریان',
    description: 'اطلاعات حساب و پرونده مشتریان',
    scopes: [
      { value: 'customers:read', label: 'مشاهده مشتریان' },
      { value: 'customers:write', label: 'ثبت و ویرایش مشتریان' },
    ],
  },
  {
    id: 'inquiries',
    label: 'استعلام قیمت',
    description: 'دریافت استعلام‌ها و ارسال پاسخ',
    scopes: [
      { value: 'inquiries:read', label: 'دریافت استعلام‌ها' },
      { value: 'inquiries:write', label: 'تغییر وضعیت استعلام' },
    ],
  },
  {
    id: 'quotes',
    label: 'پیش‌فاکتورها',
    description: 'دریافت درخواست و اتصال مرجع سند رسمی سپیدار به سایت',
    scopes: [
      { value: 'quotes:read', label: 'مشاهده پیش‌فاکتورها' },
      { value: 'quotes:write', label: 'اتصال سند پیش‌فاکتور سپیدار به درخواست سایت' },
    ],
  },
  {
    id: 'orders',
    label: 'سفارش‌ها',
    description: 'مشاهده و به‌روزرسانی سفارش‌های مجاز',
    scopes: [
      { value: 'orders:read', label: 'مشاهده سفارش‌ها' },
      { value: 'orders:write', label: 'به‌روزرسانی سفارش‌ها' },
    ],
  },
  {
    id: 'crm',
    label: 'CRM',
    description: 'پرونده مشتری، سرنخ‌ها و پیگیری‌ها',
    scopes: [
      { value: 'crm:read', label: 'مشاهده CRM و پرونده ۳۶۰ مشتری' },
      { value: 'crm:write', label: 'ثبت و ویرایش CRM' },
    ],
  },
  {
    id: 'support',
    label: 'پشتیبانی',
    description: 'مشاهده تیکت‌ها و پاسخ‌گویی به مشتریان',
    scopes: [
      { value: 'support:read', label: 'مشاهده تیکت‌های پشتیبانی' },
      { value: 'support:write', label: 'ارسال پاسخ به تیکت‌ها' },
    ],
  },
  {
    id: 'warehouse',
    label: 'انبار هوشمند',
    description: 'درخواست‌های تأمین و اطلاعات موجودی مجاز',
    scopes: [
      { value: 'warehouse:read', label: 'مشاهده درخواست‌ها و موجودی' },
      { value: 'warehouse:write', label: 'ثبت و به‌روزرسانی انبار' },
    ],
  },
  {
    id: 'forza',
    label: 'FORZA',
    description: 'جست‌وجوی کاتالوگ؛ شناسایی تصویری و صوتی هنوز API خارجی ندارند',
    scopes: [
      { value: 'forza:use', label: 'جست‌وجوی کاتالوگ برای FORZA' },
    ],
  },
  {
    id: 'reports',
    label: 'گزارش‌ها',
    description: 'گزارش‌های مدیریتی مجاز',
    scopes: [
      { value: 'reports:read', label: 'مشاهده گزارش‌ها' },
    ],
  },
] as const;

export const API_INTEGRATION_SCOPES = API_INTEGRATION_SCOPE_GROUPS.flatMap(group =>
  group.scopes.map(scope => scope.value)
);

/** Scopes backed by tested, explicit REST operations in the private v1 API. */
export const API_INTEGRATION_MASTER_SCOPES = [...API_INTEGRATION_SCOPES];

export type ApiIntegrationScope = typeof API_INTEGRATION_SCOPES[number];

export function isApiIntegrationScope(value: unknown): value is ApiIntegrationScope {
  return typeof value === 'string' && (API_INTEGRATION_SCOPES as readonly string[]).includes(value);
}

export function apiIntegrationScopeLabel(value: string): string {
  for (const group of API_INTEGRATION_SCOPE_GROUPS) {
    const found = group.scopes.find(scope => scope.value === value);
    if (found) return group.label + ' · ' + found.label;
  }
  return value;
}
