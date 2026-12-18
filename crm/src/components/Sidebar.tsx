import { useState } from 'react';
import {
  LayoutDashboard,
  Inbox,
  DollarSign,
  CheckSquare,
  Hash,
  Smile,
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
  subItems?: SubMenuItem[];
}

export default function Sidebar({
  isExpanded,
  onToggleExpand,
  activeItem,
  onSelectItem,
  effectiveAuth,
  warningDealsCount = 0,
  proformasBadgeCount = 0,
  inquiriesBadgeCount = 0,
  approvalsBadgeCount = 0,
}: SidebarProps) {
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);

  const canSee = (mod: CrmModuleKey): boolean => {
    if (!effectiveAuth) return true;
    if (effectiveAuth.isSuperAdmin) return true;
    const acts = effectiveAuth.permissions?.[mod];
    return Array.isArray(acts) && acts.includes('view');
  };

  const allMenuItems: MenuItem[] = [
    { id: 'sales-home', title: 'داشبورد فروش', icon: LayoutDashboard, badge: null, moduleKey: 'workspace' },
    { id: 'workspace', title: 'میزکار من', icon: LayoutDashboard, badge: null, moduleKey: 'workspace' },
    {
      id: 'inquiries',
      title: 'صندوق استعلام‌ها',
      icon: Inbox,
      badge: inquiriesBadgeCount > 0 ? inquiriesBadgeCount : null,
      moduleKey: 'inquiries',
    },
    { id: 'contacts', title: 'مشتریان و شرکت‌ها', icon: Smile, badge: null, moduleKey: 'contacts' },
    { id: 'deals', title: 'معاملات و کاریز', icon: DollarSign, badge: null, moduleKey: 'deals' },
    {
      id: 'proformas',
      title: 'پیش‌فاکتور و فاکتور',
      icon: FileText,
      badge: proformasBadgeCount > 0 ? proformasBadgeCount : null,
      moduleKey: 'proformas',
    },
    {
      id: 'orders',
      title: 'سفارش، انبار و ارسال',
      icon: ShoppingCart,
      badge: null,
      moduleKey: 'orders',
      subItems: [
        { id: 'orders', title: 'سفارش‌های فروش' },
        { id: 'orders-supply', title: 'انبار و تأمین کالا' },
        { id: 'orders-shipping', title: 'ارسال و رهگیری' },
        { id: 'orders-returns', title: 'لغو و مرجوعی' },
      ],
    },
    { id: 'finance', title: 'امور مالی و چک‌ها', icon: CreditCard, badge: null, moduleKey: 'finance' },
    { id: 'price-lists', title: 'لیست‌های قیمت A–E', icon: Layers, badge: null, moduleKey: 'price_lists' },
    {
      id: 'activities',
      title: 'فعالیت‌ها و پیگیری',
      icon: CheckSquare,
      badge: warningDealsCount > 0 ? warningDealsCount : null,
      moduleKey: 'activities',
    },
    { id: 'sms', title: 'پیامک‌ها', icon: MessageSquare, badge: null, moduleKey: 'sms' },
    { id: 'industrial', title: 'فروش صنعتی و FORZA', icon: Factory, badge: null, moduleKey: 'industrial' },
    { id: 'automation', title: 'اتوماسیون فروش', icon: Workflow, badge: null, moduleKey: 'automation' },
    {
      id: 'analytics',
      title: 'گزارش‌ها و اهداف',
      icon: BarChart2,
      badge: null,
      moduleKey: 'reports',
      subItems: [
        { id: 'analytics-dashboard', title: 'نشانگر' },
        { id: 'analytics-reports', title: 'گزارشات' },
        { id: 'analytics-goals', title: 'اهداف و پورسانت' },
      ],
    },
    { id: 'cards', title: 'کارت‌های پیگیری', icon: Hash, badge: null, moduleKey: 'deals' },
    {
      id: 'staff',
      title: 'کارکنان و دسترسی‌ها',
      icon: Shield,
      badge: approvalsBadgeCount > 0 ? approvalsBadgeCount : null,
      moduleKey: 'staff',
    },
    { id: 'integrations', title: 'اتصالات (حسابداری و سایت)', icon: ArrowLeftRight, badge: null, moduleKey: 'integrations' },
    { id: 'sepidar', title: 'اتصال سپیدار (فقط‌خواندنی)', icon: Database, badge: null, moduleKey: 'integrations' },
    {
      id: 'settings',
      title: 'تنظیمات و پشتیبان‌گیری',
      icon: Sliders,
      badge: null,
      moduleKey: 'settings',
      subItems: [
        { id: 'settings-system', title: 'تنظیمات پایه و بکاپ' },
        { id: 'settings-import', title: 'ایمپورت اکسل' },
        { id: 'settings-export', title: 'اکسپورت اکسل' },
        { id: 'settings-sms', title: 'پیامک‌ها' },
        { id: 'settings-contacts', title: 'اشخاص و شرکت‌ها' },
        { id: 'settings-lostReasons', title: 'دلایل شکست' },
        { id: 'settings-leadSources', title: 'شیوه آشنایی' },
      ],
    },
  ];

  const menuItems = allMenuItems.filter((m) => canSee(m.moduleKey));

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
              <span className="text-[11px] bg-teal-500/20 text-teal-300 border border-teal-500/30 px-1.5 py-0.5 rounded font-mono">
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
              (activeItem === 'settings' || activeItem.startsWith('settings')));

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
                onMouseEnter={() => setHoveredItem(item.id)}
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
                  className="absolute right-full top-0 mr-2 bg-slate-900 text-white text-xs rounded-lg shadow-xl whitespace-nowrap z-50 pointer-events-auto border border-slate-700 p-2 min-w-[165px]"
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
