import { useState } from 'react';
import {
  LayoutDashboard,
  Inbox,
  DollarSign,
  Layers,
  ChevronLeft,
  ChevronDown,
  FileText,
  ShoppingCart,
  Factory,
  Users,
  Truck,
  PiggyBank,
  Settings,
  BarChart2,
  Send,
  Warehouse,
  FolderOpen,
  MoreHorizontal,
  X,
} from 'lucide-react';
import { toPersianDigits } from '../utils/persian';
import { CrmModuleKey, EffectiveAuthInfo } from '../types';

interface SidebarProps {
  isExpanded: boolean;
  onToggleExpand: () => void;
  activeItem: string;
  onSelectItem: (item: string) => void;
  effectiveAuth?: EffectiveAuthInfo;
  warningDealsCount?: number;
  proformasBadgeCount?: number;
  sepidarQueueBadgeCount?: number;
  inquiriesBadgeCount?: number;
  approvalsBadgeCount?: number;
}

interface SubMenuItem {
  id: string;
  title: string;
}

interface MenuItem {
  id: string;
  title: string;
  icon: any;
  badge: number | null;
  moduleKey: CrmModuleKey;
  role?: 'all' | 'admin' | 'sales' | 'finance' | 'warehouse';
  subItems?: SubMenuItem[];
}

/**
 * Navigation groups. Ids are the module ids used by App routing; they must not change.
 * Role visibility is enforced by roleAllows (sales reps never see system menus).
 */
const allMenuItems: MenuItem[] = [
  { id: 'workspace', title: 'میزکار', icon: LayoutDashboard, badge: null, moduleKey: 'workspace', role: 'all' },
  { id: 'inquiries', title: 'کارتابل فروش', icon: Inbox, badge: null, moduleKey: 'inquiries', role: 'all',
    subItems: [
      { id: 'inquiries', title: 'همه درخواست‌ها' },
      { id: 'inquiries-online', title: 'فروش سایت' },
      { id: 'inquiries-direct', title: 'فروش حضوری و تلفنی' },
      { id: 'inquiries-other', title: 'سایر منابع فروش' },
    ],
  },
  {
    id: 'documents-center',
    title: 'مرکز اسناد فروش',
    icon: FolderOpen,
    badge: null,
    moduleKey: 'proformas',
    role: 'all',
  },
  {
    id: 'proformas',
    title: 'پیش‌فاکتورها',
    icon: FileText,
    badge: null,
    moduleKey: 'proformas',
    role: 'all',
  },
  {
    id: 'sepidar-proforma-queue',
    title: 'صف ارسال پیش‌فاکتور سپیدار',
    icon: Send,
    badge: null,
    moduleKey: 'proformas',
    role: 'sales',
  },
  { id: 'deals', title: 'معاملات و کاریز فروش', icon: DollarSign, badge: null, moduleKey: 'deals', role: 'all' },
  {
    id: 'orders',
    title: 'سفارش‌ها',
    icon: ShoppingCart,
    badge: null,
    moduleKey: 'orders',
    role: 'all',
    subItems: [
      { id: 'orders', title: 'فهرست سفارش‌ها' },
      { id: 'orders-supply', title: 'درخواست‌های تأمین' },

    ],
  },
  { id: 'contacts', title: 'مشتریان', icon: Users, badge: null, moduleKey: 'contacts', role: 'all' },
  {
    id: 'products',
    title: 'کالا و قیمت‌گذاری',
    icon: Layers,
    badge: null,
    moduleKey: 'price_lists',
    role: 'all',
    subItems: [
      { id: 'products', title: 'فهرست کالاها' },
      { id: 'price-lists', title: 'لیست‌های قیمت A–E' },
      { id: 'settings-import', title: 'تطبیق کد کالا و SKU' },
    ],
  },
  {
    id: 'supply',
    title: 'تأمین و انبار',
    icon: Factory,
    badge: null,
    moduleKey: 'supply',
    role: 'all',
    subItems: [
      { id: 'warehouse-ops', title: 'عملیات انبار' },
      { id: 'supply', title: 'موجودی انبار' },
      { id: 'industrial', title: 'فروش صنعتی و FORZA' },
    ],
  },
  {
    id: 'finance',
    title: 'امور مالی',
    icon: PiggyBank,
    badge: null,
    moduleKey: 'finance',
    role: 'finance',
    subItems: [
      { id: 'finance', title: 'پرداخت‌ها' },
      { id: 'finance-approvals', title: 'تأییدهای مالی' },
    ],
  },
  {
    id: 'shipping',
    title: 'ارسال و تحویل',
    icon: Truck,
    badge: null,
    moduleKey: 'orders',
    role: 'all',
    subItems: [
      { id: 'orders-shipping', title: 'مرسوله‌ها' },
      { id: 'orders-returns', title: 'تحویل و مرجوعی' },
    ],
  },
  {
    id: 'analytics',
    title: 'تحلیل و گزارش‌ها',
    icon: BarChart2,
    badge: null,
    moduleKey: 'reports',
    role: 'admin',
    subItems: [
      { id: 'analytics-dashboard', title: 'نشانگر عملکرد' },
      { id: 'analytics-reports', title: 'گزارشات فروش' },
      { id: 'analytics-goals', title: 'اهداف و پورسانت' },
    ],
  },
  {
    id: 'settings',
    title: 'تنظیمات',
    icon: Settings,
    badge: null,
    moduleKey: 'staff',
    role: 'admin',
    subItems: [
      { id: 'settings-system', title: 'تنظیمات پایه و بکاپ' },
      { id: 'settings-sms', title: 'پیامک‌ها' },
      { id: 'settings-contacts', title: 'اشخاص و شرکت‌ها' },
      { id: 'settings-lostReasons', title: 'دلایل شکست' },
      { id: 'settings-leadSources', title: 'شیوه آشنایی' },
      { id: 'staff', title: 'کارکنان و دسترسی‌ها' },
      { id: 'integrations', title: 'اتصالات (حسابداری و سایت)' },
      { id: 'sepidar', title: 'اتصال سپیدار (فقط‌خواندنی)' },
      { id: 'automation', title: 'اتوماسیون فروش' },
    ],
  },
];

/** Items shown in the mobile bottom bar. Everything else lives in the "بیشتر" sheet. */
const MOBILE_PRIMARY = ['workspace', 'inquiries', 'contacts', 'orders', 'warehouse'] as const;

/**
 * Role-based menu filtering.
 * - superAdmin: sees everything
 * - admin: admin menus, analytics and settings
 * - sales: sales, customers, products, supply, shipping
 * - warehouse: supply and inventory
 * - finance: finance menus
 */
function roleAllows(role: MenuItem['role'] | undefined, auth: EffectiveAuthInfo | undefined): boolean {
  if (!role) return true;
  if (!auth) return true; // no auth info: show all (safe default for dev)
  if (auth.isSuperAdmin) return true;
  switch (role) {
    case 'all':
      return true;
    case 'admin':
      return auth.roleCodes.includes('admin') || auth.roleCodes.includes('sales_manager');
    case 'sales':
      return (
        auth.roleCodes.includes('admin') ||
        auth.roleCodes.includes('sales_manager') ||
        auth.roleCodes.includes('salesman')
      );
    case 'finance':
      return (
        auth.roleCodes.includes('admin') ||
        auth.roleCodes.includes('finance_manager') ||
        auth.roleCodes.includes('accountant')
      );
    case 'warehouse':
      return (
        auth.roleCodes.includes('admin') ||
        auth.roleCodes.includes('warehouse_operator') ||
        auth.roleCodes.includes('stock_keeper')
      );
  }
  return true;
}

function badgeFor(id: string, props: SidebarProps): number {
  if (id === 'inquiries') return props.inquiriesBadgeCount ?? 0;
  if (id === 'proformas') return props.proformasBadgeCount ?? 0;
  if (id === 'sepidar-proforma-queue') return props.sepidarQueueBadgeCount ?? 0;
  if (id === 'deals') return props.warningDealsCount ?? 0;
  if (id === 'finance-approvals') return props.approvalsBadgeCount ?? 0;
  return 0;
}

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-crm-brand text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
      {toPersianDigits(count)}
    </span>
  );
}

export default function Sidebar(props: SidebarProps) {
  const { isExpanded, onToggleExpand, activeItem, onSelectItem, effectiveAuth } = props;
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const menuItems = allMenuItems.filter((m) => roleAllows(m.role, effectiveAuth));
  const isGroupActive = (item: MenuItem) =>
    activeItem === item.id || Boolean(item.subItems?.some((s) => s.id === activeItem));
  const expandedGroup = openGroup ?? menuItems.find((m) => isGroupActive(m) && m.subItems)?.id ?? null;

  const select = (id: string) => {
    onSelectItem(id);
    setSheetOpen(false);
  };

  const renderItem = (item: MenuItem, sheet: boolean) => {
    const active = isGroupActive(item);
    const count = badgeFor(item.id, props);
    const hasSub = Boolean(item.subItems?.length);
    const open = hasSub && expandedGroup === item.id;
    const Icon = item.icon;
    if (sheet && hasSub) {
      // Full-menu sheet: a group label with every sub-item listed directly.
      return (
        <li key={item.id} className="pt-2">
          <div className="flex items-center gap-2 px-3 h-9 text-[12px] font-bold text-crm-ink-muted">
            <Icon className="w-4 h-4" />
            <span>{item.title}</span>
          </div>
          <ul className="space-y-0.5">
            {item.subItems!.map((sub) => {
              const subActive = activeItem === sub.id;
              return (
                <li key={sub.id}>
                  <button
                    type="button"
                    onClick={() => select(sub.id)}
                    aria-current={subActive ? 'page' : undefined}
                    className={`w-full min-h-[44px] px-3 rounded-lg text-right text-[15px] ${
                      subActive ? 'text-crm-brand-hover font-bold bg-crm-brand-soft' : 'text-crm-ink-strong hover:bg-crm-canvas'
                    }`}
                  >
                    {sub.title}
                  </button>
                </li>
              );
            })}
          </ul>
        </li>
      );
    }
    return (
      <li key={item.id}>
        <button
          type="button"
          onClick={() => {
            if (hasSub) {
              setOpenGroup(open ? '__none__' : item.id);
              if (!isExpanded) onToggleExpand();
              return;
            }
            select(item.id);
          }}
          aria-current={active && !hasSub ? 'page' : undefined}
          aria-expanded={hasSub ? open : undefined}
          title={!isExpanded ? item.title : undefined}
          data-active={active || undefined}
          className={`group relative w-full flex items-center gap-3 rounded-lg transition-colors text-right ${
            isExpanded ? 'h-10 px-3' : 'h-11 justify-center'
          } ${active ? 'bg-crm-brand-soft text-crm-brand-hover font-bold' : 'text-crm-ink hover:bg-crm-canvas hover:text-crm-ink-strong'}`}
        >
          {active && <span className="absolute inset-y-1.5 right-0 w-1 rounded-l-full bg-crm-brand" aria-hidden />}
          <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-crm-brand' : 'text-crm-ink-muted group-hover:text-crm-ink'}`} />
          {isExpanded && <span className="flex-1 truncate text-[14px]">{item.title}</span>}
          {isExpanded && count > 0 && <Badge count={count} />}
          {isExpanded && hasSub && (
            <ChevronDown className={`w-4 h-4 text-crm-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} />
          )}
          {!isExpanded && count > 0 && (
            <span className="absolute top-1 left-1.5 w-2 h-2 rounded-full bg-crm-brand" aria-label={`${count} مورد`} />
          )}
        </button>
        {isExpanded && open && (
          <ul className="mt-1 mb-2 mr-5 pr-3 border-r border-crm-line space-y-0.5">
            {item.subItems!.map((sub) => {
              const subActive = activeItem === sub.id;
              return (
                <li key={sub.id}>
                  <button
                    type="button"
                    onClick={() => select(sub.id)}
                    aria-current={subActive ? 'page' : undefined}
                    className={`w-full h-9 px-2.5 rounded-md text-right text-[13px] transition-colors ${
                      subActive ? 'text-crm-brand-hover font-bold bg-crm-brand-soft' : 'text-crm-ink hover:text-crm-ink-strong hover:bg-crm-canvas'
                    }`}
                  >
                    {sub.title}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </li>
    );
  };

  const brand = (
    <div className={`flex items-center gap-3 ${isExpanded ? 'px-4' : 'justify-center'} h-16 border-b border-crm-line shrink-0`}>
      <div className="w-9 h-9 rounded-lg bg-crm-brand text-white flex items-center justify-center font-black text-lg shrink-0 shadow-sm" aria-hidden>
        ص
      </div>
      {isExpanded && (
        <div className="min-w-0">
          <div className="text-[15px] font-black text-crm-ink-strong leading-tight">صنعت‌پیش</div>
          <div className="text-[11px] text-crm-ink-muted leading-tight tracking-wide">مدیریت ارتباط با مشتری</div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop and tablet rail */}
      <aside
        className={`hidden md:flex fixed top-0 right-0 h-full z-40 flex-col bg-crm-surface border-l border-crm-line transition-[width] duration-200 ease-out ${
          isExpanded ? 'w-[264px]' : 'w-[76px]'
        }`}
        aria-label="منوی اصلی صنعت‌پیش CRM"
      >
        {brand}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3">
          <ul className="space-y-1">{menuItems.map((item) => renderItem(item, false))}</ul>
        </nav>
        <div className="border-t border-crm-line p-2.5">
          <button
            type="button"
            onClick={onToggleExpand}
            className={`w-full h-10 rounded-lg flex items-center gap-2 text-crm-ink hover:bg-crm-canvas text-[13px] ${isExpanded ? 'px-3' : 'justify-center'}`}
            aria-label={isExpanded ? 'جمع کردن منو' : 'باز کردن منو'}
            aria-expanded={isExpanded}
          >
            <ChevronLeft className={`w-4 h-4 transition-transform ${isExpanded ? '' : 'rotate-180'}`} />
            {isExpanded && <span>جمع کردن منو</span>}
          </button>
        </div>
      </aside>

      {/* Mobile bottom navigation */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-crm-surface border-t border-crm-line shadow-[0_-4px_16px_rgba(46,47,51,0.06)] pb-[env(safe-area-inset-bottom)]"
        aria-label="ناوبری اصلی"
      >
        <ul className="grid grid-cols-5">
          {MOBILE_PRIMARY.map((id) => {
            const item = id === 'warehouse' ? null : menuItems.find((m) => m.id === id);
            const target = id === 'warehouse' ? 'warehouse-ops' : id;
            const Icon = id === 'warehouse' ? Warehouse : item?.icon ?? LayoutDashboard;
            const label = id === 'warehouse' ? 'انبار' : item?.title ?? '';
            const active = activeItem === target || (item ? isGroupActive(item) : false);
            const count = item ? badgeFor(item.id, props) : 0;
            if (id !== 'warehouse' && !item) return <li key={id} />;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => select(target)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative w-full min-h-[60px] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
                    active ? 'text-crm-brand-hover' : 'text-crm-ink-muted'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="truncate max-w-full px-1">{label.split(' ')[0]}</span>
                  {count > 0 && <span className="absolute top-2 left-[calc(50%+6px)] w-2 h-2 rounded-full bg-crm-brand" />}
                </button>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="w-full min-h-[60px] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-crm-ink-muted"
              aria-haspopup="dialog"
            >
              <MoreHorizontal className="w-5 h-5" />
              <span className="whitespace-nowrap text-[11px] leading-none">بیشتر</span>
            </button>
          </li>
        </ul>
      </nav>

      {/* Mobile full menu sheet */}
      {sheetOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-crm-ink-strong/40" onClick={() => setSheetOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="همه بخش‌ها"
            className="absolute bottom-0 inset-x-0 max-h-[82vh] bg-crm-surface rounded-t-2xl shadow-[var(--crm-shadow-pop)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 h-14 border-b border-crm-line shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-crm-brand text-white flex items-center justify-center font-black">ص</div>
                <span className="font-bold text-crm-ink-strong">همه بخش‌ها</span>
              </div>
              <button type="button" onClick={() => setSheetOpen(false)} className="w-10 h-10 rounded-lg flex items-center justify-center text-crm-ink hover:bg-crm-canvas" aria-label="بستن">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="overflow-y-auto px-3 py-3">
              <ul className="space-y-1">{menuItems.map((item) => renderItem(item, true))}</ul>
            </nav>
          </div>
        </div>
      )}
    </>
  );
}
