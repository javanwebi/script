import type { CrmModuleKey, EffectiveAuthInfo, CrmActionKey } from './types';

export type WorkspaceRoute = { id: string; label: string; module: CrmModuleKey; secondary?: boolean };
export type WorkspaceGroup = { id: string; label: string; routes: WorkspaceRoute[] };

export const workspaceGroups: WorkspaceGroup[] = [
  { id: 'daily', label: 'میزکار', routes: [
    { id: 'workspace', label: 'میزکار امروز', module: 'workspace' },
    { id: 'activities', label: 'فعالیت‌ها و پیگیری', module: 'activities' },
  ] },
  { id: 'sales', label: 'درخواست‌های فروش', routes: [
    { id: 'inquiries-online', label: 'درخواست‌های سایت', module: 'inquiries' },
    { id: 'inquiries-direct', label: 'فروش حضوری و تلفنی', module: 'inquiries' },
    { id: 'inquiries-other', label: 'سایر درخواست‌ها', module: 'inquiries' },
    { id: 'inquiries', label: 'نمای همه درخواست‌ها', module: 'inquiries' },
    { id: 'deals', label: 'کاریز معاملات', module: 'deals' },
    { id: 'cards', label: 'کارت‌های پیگیری', module: 'deals' },
  ] },
  { id: 'documents', label: 'اسناد و سفارش‌ها', routes: [
    { id: 'sepidar-proforma-queue', label: 'کارتابل پیش‌فاکتور سپیدار', module: 'proformas' },
    { id: 'documents-center', label: 'آرشیو اسناد رسمی', module: 'contacts' },
    { id: 'proformas', label: 'پیش‌فاکتورهای داخلی CRM', module: 'proformas' },
    { id: 'orders', label: 'سفارش‌ها', module: 'orders' },
  ] },
  { id: 'customers', label: 'مشتریان', routes: [
    { id: 'contacts', label: 'کارپوشه مشتریان', module: 'contacts' },
    { id: 'industrial', label: 'پرونده صنعتی و FORZA', module: 'industrial' },
  ] },
  { id: 'logistics', label: 'کالا و عملیات', routes: [
    { id: 'price-lists', label: 'کالا و لیست قیمت A–E', module: 'price_lists' },
    { id: 'warehouse-ops', label: 'انبار، مغایرت و قرنطینه', module: 'supply' },
    { id:'warehouse-exit',label:'کنترل خروج انبار',module:'shipping' },
    { id: 'orders-shipping', label: 'ارسال و مرسوله‌ها', module: 'shipping' },
    { id: 'orders-returns', label: 'مرجوعی مشتری و خدمات پس از فروش', module: 'returns' },
  ] },
  { id: 'finance', label: 'مالی و حسابداری', routes: [
    { id: 'finance', label: 'بررسی پرداخت‌ها', module: 'finance' },
    { id: 'finance-cheques', label: 'چک‌ها و اقساط', module: 'finance' },
    { id: 'finance-credit', label: 'کنترل اعتبار', module: 'finance' },
    { id: 'finance-ledger', label: 'کارتکس مالی مشتری', module: 'finance' },
  ] },
  { id: 'management', label: 'مدیریت و گزارش', routes: [
    { id: 'analytics-dashboard', label: 'شاخص‌های عملکرد', module: 'reports' },
    { id: 'analytics-reports', label: 'گزارش‌های فروش', module: 'reports' },
    { id: 'analytics-goals', label: 'اهداف و پورسانت', module: 'goals' },
  ] },
  { id: 'communications', label: 'ارتباط و اتوماسیون', routes: [
    { id: 'sms', label: 'پیامک‌ها', module: 'sms' },
    { id: 'automation', label: 'اتوماسیون فروش', module: 'automation' },
  ] },
  { id: 'settings', label: 'تنظیمات و اتصالات', routes: [
    { id: 'settings-system', label: 'تنظیمات سازمان', module: 'settings' },
    { id: 'settings-import', label: 'ورود و تطبیق اطلاعات', module: 'settings' },
    { id: 'settings-export', label: 'خروجی اطلاعات', module: 'settings' },
    { id: 'settings-sms', label: 'تنظیمات پیامک', module: 'settings', secondary:true },
    { id: 'settings-contacts', label: 'تنظیمات مشتریان', module: 'settings', secondary:true },
    { id: 'settings-lostReasons', label: 'دلایل شکست', module: 'settings', secondary:true },
    { id: 'settings-leadSources', label: 'شیوه آشنایی', module: 'settings', secondary:true },
    { id: 'staff', label: 'کارکنان و دسترسی‌ها', module: 'staff' },
    { id: 'integrations', label: 'اتصالات سایت و حسابداری', module: 'integrations' },
    { id: 'sepidar', label: 'اتصال سپیدیار', module: 'integrations' },
    ...([
      ['ticketing','تیکتینگ'],['automation','تنظیم اتوماسیون'],['reservation','رزرواسیون'],
      ['fields','فیلدهای فرم'],['formBuilder','فرم‌ساز'],['activities','انواع فعالیت'],
      ['surveys','نظرسنجی'],['products','تنظیم کالا'],
      ['notes','یادداشت‌ها'],['payment','تنظیمات پرداخت'],['auditLogs','سوابق تغییرات']
    ] as const).map(([id,label])=>({id:'settings-'+id,label,module:'settings' as const,secondary:true})),
  ] },
];

export function canViewModule(auth: EffectiveAuthInfo | undefined, module: CrmModuleKey): boolean {
  return !auth || auth.isSuperAdmin || module === 'workspace' || !!auth.permissions[module]?.includes('view');
}

export function visibleWorkspaceGroups(auth?: EffectiveAuthInfo): WorkspaceGroup[] {
  return workspaceGroups.map(group => ({ ...group, routes: group.routes.filter(route => !route.secondary && canViewModule(auth, route.module)) })).filter(group => group.routes.length);
}

export function workspaceTitle(id: string): string {
  return resolveWorkspaceRoute(id)?.label || 'میزکار';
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

const routeAliases:Record<string,string>={analytics:'analytics-dashboard',settings:'settings-system',products:'price-lists',supply:'warehouse-ops','orders-supply':'warehouse-ops','finance-approvals':'finance','settings-users':'staff','settings-integrations':'integrations'};
export function resolveWorkspaceRoute(id:string):WorkspaceRoute|undefined{
 const canonical=routeAliases[id]||id;
 return workspaceGroups.flatMap(group=>group.routes).find(route=>route.id===canonical);
}
export function workspaceGroupFor(id:string){const route=resolveWorkspaceRoute(id);return workspaceGroups.find(group=>group.routes.some(r=>r.id===route?.id));}
export function canViewSettingsTab(auth:EffectiveAuthInfo|undefined,tab:string){
 if(!canViewModule(auth,'settings'))return false;
 if(tab==='payment')return !auth || auth.isSuperAdmin || Boolean(auth.commercialLimits?.canViewFinancials) || Boolean(auth.permissions.finance?.includes('view') || auth.permissions.finance?.includes('view_financials'));
 if(tab==='auditLogs')return canViewModule(auth,'staff')||canViewModule(auth,'integrations');
 const owningModule:Partial<Record<string,CrmModuleKey>>={
  automation:'automation',sms:'sms',contacts:'contacts',activities:'activities',
  products:'price_lists',users:'staff',integrations:'integrations',
  lostReasons:'contacts',leadSources:'contacts',reservation:'contacts',surveys:'contacts',
  notes:'contacts',ticketing:'contacts',formBuilder:'inquiries'
 };
 const owner=owningModule[tab];
 return owner?canViewModule(auth,owner):true;
}
export function permittedWorkspaceRoute(id:string,auth?:EffectiveAuthInfo):string|null{
 const route=resolveWorkspaceRoute(id);
 if(!route||!canViewModule(auth,route.module))return null;
 if(route.id.startsWith('settings-')&&!canViewSettingsTab(auth,route.id.slice('settings-'.length)))return null;
 return route.id;
}
export function canAct(auth:EffectiveAuthInfo|undefined,module:CrmModuleKey,action:CrmActionKey){
 return Boolean(auth&&(auth.isSuperAdmin||auth.permissions[module]?.includes(action)));
}
export function routeFromHash(hash:string){
 const match=/^#crm\/([A-Za-z0-9-]+)$/.exec(hash);
 return match?resolveWorkspaceRoute(match[1])?.id||'workspace':'workspace';
}
export function mobileWorkspaceRoutes(auth?:EffectiveAuthInfo){
 const order=auth&&!auth.isSuperAdmin&&!canViewModule(auth,'inquiries')
   ? ['workspace','warehouse-ops','orders-shipping','finance','contacts','activities','analytics-dashboard','settings-system','staff']
   : ['workspace','inquiries','contacts','orders','warehouse-ops','finance','activities'];
 return order.filter(id=>permittedWorkspaceRoute(id,auth)).slice(0,4);
}
export function settingsRouteForTab(tab:string){return tab==='baseSettings'?'settings-system':'settings-'+tab;}
export function settingsTabForRoute(route:string){return route==='settings-system'?'baseSettings':route.slice('settings-'.length);}
