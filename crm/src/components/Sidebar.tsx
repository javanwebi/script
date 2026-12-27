import { useState } from 'react';
import {
  LayoutDashboard,
  Inbox,
  DollarSign,
  CheckSquare,
  Hash,
  Layers,
  ArrowLeftRight,
  Database,
  MessageSquare,
  BarChart2,
  Sliders,
  ChevronRight,
  ChevronLeft,
  FileText,
  ShoppingCart,
  CreditCard,
  Workflow,
  Factory,
  Shield,
  Users,
  User,
  Truck,
  PiggyBank,
  Settings,
  AlertTriangle,
  Activity,
} from 'lucide-react';
import { toPersianDigits } from '../utils/persian';
import { CrmModuleKey, EffectiveAuthInfo } from '../types';

interface SidebarProps {
  isExpanded: boolean;
  onToggleExpand: () => void;
  activeItem: string;
  onSelectItem: (item: string) => void;
  onPrefetchItem?: (item: string) => void;
  effectiveAuth?: EffectiveAuthInfo;
  warningDealsCount?: number;
  proformasBadgeCount?: number;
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
 * New unified CRM menu structure (9 categories).
 * Duplicate dashboards removed; role-based visibility enforced.
 * Sales reps never see system-management menus.
 */
const allMenuItems: MenuItem[] = [
  // ۱. میزکار (Unified Dashboard)
  {
    id: 'workspace',
    title: 'میزکار',
    icon: LayoutDashboard,
    badge: null,
    moduleKey: 'workspace',
    role: 'all',
  },
  // ۲. فروش
  {
    id: 'inquiries',
    title: 'درخواست‌های پیش‌فاکتور',
    icon: Inbox,
    badge: null,
    moduleKey: 'inquiries',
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
    id: 'deals',
    title: 'معاملات و کاریز فروش',
    icon: DollarSign,
    badge: null,
    moduleKey: 'deals',
    role: 'all',
  },
  {
    id: 'orders',
    title: 'سفارش‌ها',
    icon: ShoppingCart,
    badge: null,
    moduleKey: 'orders',
    role: 'all',
    subItems: [
      { id: 'orders', title: 'فهرست سفارش‌ها' },
      { id: 'orders-supply', title: 'انبار و تأمین کالا' },
      { id: 'orders-shipping', title: 'ارسال و رهگیری' },
      { id: 'orders-returns', title: 'لغو و مرجوعی' },
    ],
  },
  // ۳. مشتریان
  {
    id: 'contacts',
    title: 'مشتریان',
    icon: Users,
    badge: null,
    moduleKey: 'contacts',
    role: 'all',
  },
  // ۴. کالا و قیمت‌گذاری
  {
    id: 'products',
    title: 'کالا و قیمت‌گذاری',
    icon: Layers,
    badge: null,
    moduleKey: 'price_lists',
    role: 'all',
    subItems: [
      { id: 'products', title: 'فهرست کالا‌ها' },
      { id: 'price-lists', title: 'لیست‌های قیمت A–E' },
      { id: 'settings-import', title: 'تطبیق کد کالا و SKU' },
    ],
  },
  // ۵. تأمین و انبار
  {
    id: 'supply',
    title: 'تأمین و انبار',
    icon: Factory,
    badge: null,
    moduleKey: 'supply',
    role: 'all',
    subItems: [
      { id: 'supply', title: 'موجودی انبار' },
      { id: 'orders-supply', title: 'درخواست‌های تأمین' },
      { id: 'industrial', title: 'فروش صنعتی و FORZA' },
    ],
  },
  // ۶. امور مالی
  {
    id: 'finance',
    title: 'امور مالی',
    icon: PiggyBank,
    badge: null,
    moduleKey: 'finance',
    role: 'finance',
    subItems: [
      { id: 'finance', title: 'پرداخت‌ها' },
      { id: 'analytics', title: 'تأییدهای مالی' },
    ],
  },
  // ۷. ارسال و تحویل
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
  // ۸. تحلیل و گزارش‌ها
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
  // ۹. تنظیمات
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
      { id: 'sepidar', title: 'اتصال سپیدیار (فقط‌خواندنی)' },
      { id: 'automation', title: 'اتوماسیون فروش' },
    ],
  },
];

/**
 * Role-based menu filtering.
 * - superAdmin: sees everything
 * - admin: sees admin-level menus (finance sub-items, analytics, settings)
 * - sales: sees sales, customers, products, supply, shipping (no finance admin, no settings)
 * - warehouse: sees supply/inventory only
 * - finance: sees finance menus
 */
function roleAllows(role: MenuItem['role'] | undefined, auth: EffectiveAuthInfo | undefined): boolean {
  if (!role) return true;
  if (!auth) return true; // no auth info: show all (safe default for dev)
  if (auth.isSuperAdmin) return true;
  switch (role) {
    case 'all':
      return true;
    case 'admin':
      // admins and super-admins see admin menus
      return auth.isSuperAdmin || auth.roleCodes.includes('admin') || auth.roleCodes.includes('sales_manager');
    case 'sales':
      return (
        auth.isSuperAdmin ||
        auth.roleCodes.includes('admin') ||
        auth.roleCodes.includes('sales_manager') ||
        auth.roleCodes.includes('salesman')
      );
    case 'finance':
      return (
        auth.isSuperAdmin ||
        auth.roleCodes.includes('admin') ||
        auth.roleCodes.includes('finance_manager') ||
        auth.roleCodes.includes('accountant')
      );
    case 'warehouse':
      return (
        auth.isSuperAdmin ||
        auth.roleCodes.includes('admin') ||
        auth.roleCodes.includes('warehouse_operator') ||
        auth.roleCodes.includes('stock_keeper')
      );
  }
  return true;
}

export default function Sidebar({
  isExpanded,
  onToggleExpand,
  activeItem,
  onSelectItem,
  onPrefetchItem,
  effectiveAuth,
  warningDealsCount = 0,
  proformasBadgeCount = 0,
  inquiriesBadgeCount = 0,
  approvalsBadgeCount = 0,
}: SidebarProps) {
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);

  const menuItems = allMenuItems.filter((m) => roleAllows(m.role, effectiveAuth));

  return (
    <aside
      className={`fixed top-0 right-0 h-full bg-[#1c2841] text-slate-300 z-40 transition-all duration-300 ease-in-out flex flex-col border-l border-[#2c3d61] shadow-xl ${
        isExpanded ? 'w-64' : 'w-16'
      }`}
      aria-label="منوی اصلی صنعت‌پیش CRM"
    >
      {/* Top Header */}
      <div className="h-14 flex items-center justify-between px-3 border-b border-[#253657]">
        {isExpanded ? (
          <div className="flex items-center justify-between w-full">
            <div className="flex items-center gap-2">
              <span className="text-lg font-bold tracking-tight text-white select-none">
                صنعت‌پیش
              </span>
              <span className="text-[11px] bg-[#E56B1E]/15 text-orange-300 border border-[#E56B1E]/30 px-1.5 py-0.5 rounded font-mono">
                CRM
              </span>
            </div>
            <button
              onClick={onToggleExpand}
              className="text-slate-400 hover:text-white p-1 rounded-md hover:bg-slate-700/50 transition-colors cursor-pointer"
              title="بستن منو"
              aria-label="بستن منو"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            onClick={onToggleExpand}
            className="mx-auto text-slate-400 hover:text-white p-1 rounded-md hover:bg-slate-700/50 transition-colors cursor-pointer"
            title="باز کردن منو"
            aria-label="باز کردن منو"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Navigation List */}
      <nav className="flex-1 overflow-y-auto py-2 px-1.5 space-y-1 select-none">
        {menuItems.map((item) => {
          const Icon = item.icon;
          const isItemActive =
            activeItem === item.id ||
            (item.subItems && item.subItems.some((s) => s.id === activeItem)) ||
            (item.id === 'orders' && activeItem.startsWith('orders')) ||
            (item.id === 'analytics' && activeItem.startsWith('analytics')) ||
            (item.id === 'settings' &&
              (activeItem === 'settings' || activeItem.startsWith('settings'))) ||
            (item.id === 'supply' && activeItem.startsWith('orders-supply')) ||
            (item.id === 'products' && (activeItem === 'price-lists' || activeItem === 'products')) ||
            (item.id === 'shipping' && (activeItem.startsWith('orders-shipping') || activeItem.startsWith('orders-returns'))) ||
            (item.id === 'finance' && activeItem === 'finance');

          return (
            <div key={item.id} className="relative group">
              <button
                type="button"
                aria-label={item.title}
                aria-current={isItemActive ? 'page' : undefined}
                onClick={() => {
                  if (item.subItems && item.subItems.length > 0) {
                    onSelectItem(item.subItems[0].id);
                  } else {
                    onSelectItem(item.id);
                  }
                }}
                onMouseEnter={() => { setHoveredItem(item.id); onPrefetchItem?.(item.id); }}
                onFocus={() => onPrefetchItem?.(item.id)}
                onMouseLeave={() => setHoveredItem(null)}
                className={`w-full flex items-center rounded transition-colors text-right cursor-pointer ${
                  isExpanded ? 'px-3 py-2 gap-3' : 'justify-center py-2.5'
                } ${
                  isItemActive
                    ? 'bg-orange-50 text-[#a6420a] font-semibold shadow-sm'
                    : 'text-slate-300 hover:bg-[#27385a] hover:text-white'
                }`}
              >
                <div className="relative flex items-center justify-center flex-shrink-0">
                  <Icon
                    className={`w-4 h-4 ${
                      isItemActive ? 'text-[#E56B1E]' : 'text-slate-300 group-hover:text-white'
                    }`}
                  />
                  {item.badge !== null && (
                    <span
                      className={`absolute -top-1.5 -right-2 min-w-[16px] h-[16px] flex items-center justify-center text-[10px] font-bold text-white bg-red-600 rounded-full px-1 ring-2 ${
                        isItemActive ? 'ring-orange-50' : 'ring-[#1c2841]'
                      }`}
                    >
                      {toPersianDigits(item.badge)}
                    </span>
                  )}
                </div>

                {isExpanded && (
                  <span className="text-xs truncate flex-1 font-medium">{item.title}</span>
                )}
              </button>

              {isExpanded && item.subItems && isItemActive && (
                <div className="mr-6 my-1 pr-3 border-r-2 border-slate-600/60 space-y-1">
                  {item.subItems.map((sub) => {
                    const isSubActive =
                      activeItem === sub.id ||
                      (sub.id === 'analytics-dashboard' && activeItem === 'analytics');

                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onPointerEnter={() => onPrefetchItem?.(sub.id)}
                        onFocus={() => onPrefetchItem?.(sub.id)}
                        onClick={() => onSelectItem(sub.id)}
                        className={`w-full text-right px-2.5 py-1.5 rounded text-xs transition-colors cursor-pointer flex items-center gap-2 ${
                          isSubActive
                            ? 'bg-orange-500/15 text-orange-200 font-bold'
                            : 'text-slate-400 hover:text-white hover:bg-slate-700/30'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isSubActive ? 'bg-[#E56B1E]' : 'bg-slate-500'
                          }`}
                        />
                        <span>{sub.title}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {!isExpanded && hoveredItem === item.id && (
                <div
                  onMouseEnter={() => setHoveredItem(item.id)}
                  onMouseLeave={() => setHoveredItem(null)}
                  className="absolute right-full top-0 mr-2 bg-slate-900 text-white text-xs rounded-lg shadow-xl whitespace-nowrap z-50 pointer-events-auto border border-slate-700 p-2 min-w-[175px]"
                >
                  <div className="font-bold text-slate-200 px-2 py-1 border-b border-slate-800 mb-1 flex items-center justify-between gap-2">
                    <span>{item.title}</span>
                    {item.badge !== null && (
                      <span className="text-red-400 font-bold">
                        ({toPersianDigits(item.badge)})
                      </span>
                    )}
                  </div>

                  {item.subItems ? (
                    <div className="space-y-1">
                      {item.subItems.map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onPointerEnter={() => onPrefetchItem?.(sub.id)}
                          onFocus={() => onPrefetchItem?.(sub.id)}
                          onClick={() => {
                            onSelectItem(sub.id);
                            setHoveredItem(null);
                          }}
                          className="w-full text-right px-2.5 py-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-xs"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-teal-400" />
                          <span>{sub.title}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Bottom Brand Footer */}
      <div className="p-3 border-t border-[#253657] flex items-center justify-center">
        {isExpanded ? (
          <div className="flex items-center justify-between w-full px-2 text-slate-400 text-xs">
            <span className="font-semibold text-slate-300">صنعت‌پیش</span>
            <span className="text-[11px] text-teal-400 font-mono">sanatpish.com</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onSelectItem('workspace')}
            className="text-slate-400 hover:text-teal-300 transition-colors cursor-pointer select-none text-center font-mono text-[11px] font-bold"
            title="صنعت‌پیش CRM"
          >
            SP
          </button>
        )}
      </div>
    </aside>
  );
}
