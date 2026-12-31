import React, { useMemo, useState } from 'react';
import {
  LayoutDashboard, Inbox, DollarSign, CheckSquare, Hash, Users, Shield, Settings, Truck,
  PiggyBank, BarChart2, AlertTriangle, Activity, FileText, ShoppingCart, User, Monitor,
  Cpu, Phone, Globe, PieChart, CreditCard, Factory, Menu, X, ChevronRight, Search,
} from 'lucide-react';
import { cn } from '@/utils/cn';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/Avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/DropdownMenu';
import { Separator } from '@/components/ui/Separator';
import { Sheet, SheetContent, SheetHeader, SheetFooter, SheetTitle, SheetClose } from '@/components/ui/Sheet';
import type { AuthenticatedSession } from '@/types';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ElementType;
  badge?: number;
  role?: 'all' | 'admin' | 'sales' | 'finance' | 'warehouse';
  subItems?: NavItem[];
}

interface CrmLayoutProps {
  children: React.ReactNode;
  session: AuthenticatedSession | null;
  activeModule: string;
  onNavigate: (module: string) => void;
  onLogout: () => void;
  isSidebarExpanded: boolean;
  onToggleExpand: () => void;
  notifications: Array<{ id: string; title: string; targetModule: string }>;
  onMarkAllRead: () => void;
  onOpenPinnedRecord?: (type: string, id: string) => void;
  pinnedRecords?: Array<{ entityType: string; entityId: string; title: string; subtitle?: string }>;
}

const roleBadges: Record<string, string> = {
  admin: 'مدیر',
  sales: 'فروش',
  finance: 'مالی',
  warehouse: 'انبار',
};

const ROLE_NAV: Record<string, NavItem[]> = {
  admin: [
    { id: 'workspace', label: 'میزکار', icon: LayoutDashboard, role: 'all' },
    { id: 'inquiries', label: 'درخواست‌ها', icon: Inbox, role: 'all' },
    { id: 'deals', label: 'معاملات', icon: CheckSquare, role: 'all' },
    { id: 'contacts', label: 'مشتریان', icon: Users, role: 'all' },
    { id: 'proformas', label: 'پیش‌فاکتورها', icon: FileText, role: 'all' },
    { id: 'orders', label: 'سفارش‌ها', icon: ShoppingCart, role: 'all' },
    { id: 'price-lists', label: 'لیست قیمت‌ها', icon: Monitor, role: 'all' },
    { id: 'finance', label: 'مالی', icon: PiggyBank, role: 'finance' },
    { id: 'activities', label: 'فعالیت‌ها', icon: Activity, role: 'all' },
    { id: 'cards', label: 'کارتابل', icon: CreditCard, role: 'all' },
    { id: 'sms', label: 'پیامک', icon: Phone, role: 'all' },
    { id: 'sepidar', label: 'سپیدار', icon: Globe, role: 'admin' },
    { id: 'integrations', label: 'یکپارچه‌سازی‌ها', icon: Cpu, role: 'admin' },
    { id: 'analytics', label: 'تحلیل‌ها', icon: PieChart, role: 'admin' },
    { id: 'automation', label: 'اتوماسیون', icon: BarChart2, role: 'admin' },
    { id: 'industrial', label: 'صنعتی', icon: Factory, role: 'admin' },
    { id: 'staff', label: 'کادر و دسترسی', icon: Shield, role: 'admin' },
    { id: 'settings', label: 'تنظیمات', icon: Settings, role: 'admin' },
  ],
  sales: [
    { id: 'workspace', label: 'میزکار', icon: LayoutDashboard, role: 'all' },
    { id: 'inquiries', label: 'درخواست‌ها', icon: Inbox, role: 'all' },
    { id: 'deals', label: 'معاملات', icon: CheckSquare, role: 'all' },
    { id: 'contacts', label: 'مشتریان', icon: Users, role: 'all' },
    { id: 'proformas', label: 'پیش‌فاکتورها', icon: FileText, role: 'all' },
    { id: 'orders', label: 'سفارش‌ها', icon: ShoppingCart, role: 'all' },
    { id: 'price-lists', label: 'لیست قیمت‌ها', icon: Monitor, role: 'all' },
    { id: 'activities', label: 'فعالیت‌ها', icon: Activity, role: 'all' },
    { id: 'cards', label: 'کارتابل', icon: CreditCard, role: 'all' },
    { id: 'sms', label: 'پیامک', icon: Phone, role: 'all' },
  ],
  finance: [
    { id: 'workspace', label: 'میزکار', icon: LayoutDashboard, role: 'all' },
    { id: 'finance', label: 'مالی', icon: PiggyBank, role: 'finance' },
    { id: 'contacts', label: 'مشتریان', icon: Users, role: 'all' },
    { id: 'proformas', label: 'پیش‌فاکتورها', icon: FileText, role: 'all' },
    { id: 'orders', label: 'سفارش‌ها', icon: ShoppingCart, role: 'all' },
    { id: 'price-lists', label: 'لیست قیمت‌ها', icon: Monitor, role: 'all' },
    { id: 'activities', label: 'فعالیت‌ها', icon: Activity, role: 'all' },
  ],
  warehouse: [
    { id: 'workspace', label: 'میزکار', icon: LayoutDashboard, role: 'all' },
    { id: 'orders', label: 'سفارش‌ها', icon: ShoppingCart, role: 'all' },
    { id: 'supply', label: 'تأمین و انبار', icon: Truck, role: 'warehouse' },
  ],
};

function getMenuForRoles(userRoles: string[]): NavItem[] {
  const roles = userRoles || ['sales'];
  const primaryRole = roles[0];
  return ROLE_NAV[primaryRole] || ROLE_NAV.sales;
}

export function CrmLayout({
  children,
  session,
  activeModule,
  onNavigate,
  onLogout,
  isSidebarExpanded,
  onToggleExpand,
  notifications,
  onMarkAllRead,
  onOpenPinnedRecord,
  pinnedRecords,
}: CrmLayoutProps) {
  const menuItems = useMemo(() => {
    if (!session) return [];
    return getMenuForRoles(session.effective.roleCodes);
  }, [session]);

  const unreadCount = notifications.filter((n) => n.targetModule !== 'read').length;
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [menuQuery, setMenuQuery] = useState('');
  const activeItem = menuItems.find((i) => i.id === activeModule)
    || menuItems.find((i) => i.subItems?.some((subItem) => subItem.id === activeModule));
  const moduleTitles: Record<string, string> = {
    'orders-supply': 'انبار و تأمین کالا',
    'orders-shipping': 'ارسال و رهگیری',
    'orders-returns': 'لغو و مرجوعی',
    'sepidar-proforma-queue': 'صف ارسال پیش‌فاکتور سپیدار',
    'analytics-reports': 'گزارش‌های مدیریتی',
    'analytics-goals': 'اهداف و عملکرد',
    'settings-import': 'ورود اطلاعات',
    'settings-export': 'خروجی اطلاعات',
    'settings-lostReasons': 'دلایل عدم تبدیل',
    'settings-leadSources': 'منابع جذب مشتری',
    'settings-contacts': 'تنظیمات مشتریان',
    'settings-automation': 'اتوماسیون',
    'settings-reservation': 'تنظیمات رزرو',
    'settings-system': 'تنظیمات سیستم',
  };
  const activeTitle = moduleTitles[activeModule] || activeItem?.label || 'میزکار';
  const visibleMenuItems = menuItems.filter((item) =>
    item.label.toLocaleLowerCase('fa').includes(menuQuery.trim().toLocaleLowerCase('fa')),
  );
  const isMenuItemActive = (id: string) =>
    activeModule === id || (id === 'orders' && activeModule.startsWith('orders-'));

  return (
    <div className="flex min-h-screen w-full rtl" dir="rtl">

      {/* Mobile Drawer */}
      <Sheet open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen}>
        <SheetContent className="w-[280px] bg-white border-l border-slate-200 p-0 rtl">
          <SheetHeader className="px-4 py-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#E56B1E] flex items-center justify-center text-white font-bold text-xs">
                C
              </div>
              <span className="font-bold text-slate-900">CRM صنعت‌پیش</span>
            </div>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col p-0">
            <div className="border-b border-slate-100 p-3">
              <label className="relative block">
                <span className="sr-only">جست‌وجوی منو</span>
                <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} placeholder="جست‌وجوی منو..." className="crm-ui-input pr-9" />
              </label>
            </div>
            <nav className="min-h-0 flex-1 overflow-y-auto p-2 space-y-1 rtl">
              {visibleMenuItems.map((item) => {
                const isActive = isMenuItemActive(item.id);
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onNavigate(item.id);
                      setMobileDrawerOpen(false);
                    }}
                    className={cn(
                      'w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-[#E56B1E]/10 text-[#E56B1E] border-r-2 border-[#E56B1E]'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                    )}
                  >
                    <item.icon className="w-5 h-5" />
                    <span className="rtl-aware">{item.label}</span>
                    {item.badge && item.badge > 0 && (
                      <Badge variant="neutral">{item.badge}</Badge>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-100">
              <Separator orientation="horizontal" className="my-3" />
              <div className="flex items-center gap-3 p-2">
                <Avatar className="h-8 w-8">
                  <AvatarFallback>
                    {session?.user.fullName.charAt(0) || 'U'}
                  </AvatarFallback>
                </Avatar>
                <div className="overflow-hidden">
                  <div className="text-sm font-medium text-slate-900 truncate">
                    {session?.user.fullName || 'کاربر'}
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {roleBadges[session?.effective.roleCodes?.[0] || ''] || session?.effective.roleCodes?.[0] || ''}
                  </div>
                </div>
              </div>
              <div className="px-2">
                <Button
                  onClick={() => { onLogout(); setMobileDrawerOpen(false); }}
                  variant="outline"
                  size="sm"
                  className="w-full text-xs"
                >
                  خروج
                </Button>
              </div>
            </div>
          </div>
          <SheetClose className="absolute left-3 top-3" aria-label="بستن منو">
            <X className="w-5 h-5" />
          </SheetClose>
        </SheetContent>
      </Sheet>

      {/* Desktop Sidebar (always visible on lg+) */}
      <aside
        className={cn(
          'hidden lg:flex shrink-0 bg-white border-l border-slate-200 flex-col transition-[width] duration-200',
          isSidebarExpanded ? 'w-64' : 'w-16',
        )}
        aria-label="منو اصلی CRM"
      >
        <div className="flex items-center justify-between h-12 px-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#E56B1E] flex items-center justify-center text-white font-bold text-xs">
              C
            </div>
            {isSidebarExpanded && (
              <span className="font-bold text-slate-900">CRM صنعت‌پیش</span>
            )}
          </div>
          <button
            onClick={onToggleExpand}
            className={cn(
              'p-2 text-slate-500 hover:text-slate-800 rtl-aware',
              isSidebarExpanded ? 'hidden' : '',
            )}
            aria-label="بستن منو"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isSidebarExpanded && (
          <div className="border-b border-slate-100 p-3">
            <label className="relative block">
              <span className="sr-only">جست‌وجوی منو</span>
              <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} placeholder="جست‌وجوی منو..." className="crm-ui-input pr-9" />
            </label>
          </div>
        )}
        <nav className="flex-1 overflow-y-auto p-2 space-y-1">
          {visibleMenuItems.map((item) => {
            const isActive = isMenuItemActive(item.id);
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={cn(
                  'w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-[#E56B1E]/10 text-[#E56B1E] border-r-2 border-[#E56B1E]'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                )}
              >
                <item.icon title={item.label} className={cn('w-5 h-5 shrink-0', !isSidebarExpanded && 'mx-auto')} />
                {isSidebarExpanded && <span className="rtl-aware min-w-0 flex-1 text-right">{item.label}</span>}
                {item.badge && item.badge > 0 && (
                  <Badge variant="neutral">{item.badge}</Badge>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100">
          <Separator orientation="horizontal" className="my-3" />
          <div className="flex items-center gap-3 p-2">
            <Avatar className="h-8 w-8">
              <AvatarFallback>
                {session?.user.fullName.charAt(0) || 'U'}
              </AvatarFallback>
            </Avatar>
            {isSidebarExpanded && (
              <div className="overflow-hidden">
                <div className="text-sm font-medium text-slate-900 truncate">
                  {session?.user.fullName || 'کاربر'}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {roleBadges[session?.effective.roleCodes?.[0] || ''] || session?.effective.roleCodes?.[0] || ''}
                </div>
              </div>
            )}
          </div>
          <div className="px-2">
            <Button
              onClick={onLogout}
              variant="outline"
              size="sm"
              className="w-full text-xs"
            >
              خروج
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div
        className={cn(
          'flex-1 flex flex-col min-w-0 min-h-screen',
        )}
      >
        <header className="sticky top-0 z-30 min-h-16 border-b border-slate-200 bg-white/95 backdrop-blur flex items-center justify-between gap-3 px-4 sm:px-6 shrink-0">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileDrawerOpen(true)}
              className="p-2 text-slate-500 hover:text-slate-800 lg:hidden"
              aria-label="باز کردن منوی اصلی"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              onClick={onToggleExpand}
              className="p-2 text-slate-500 hover:text-slate-800 hidden lg:block"
              aria-label="توسعه/بستن نوار کناری"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 truncate max-w-xs">{activeTitle}</h1>
              <div className="hidden sm:block text-[11px] text-slate-500 mt-0.5">صنعت پیش <ChevronRight className="inline h-3 w-3 mx-1" /> {activeTitle}</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <Button variant="outline" size="sm" onClick={onMarkAllRead} className="px-2">
                <Badge variant="destructive" className="absolute top-1 right-1">
                  {unreadCount}
                </Badge>
                اعلان‌ها
              </Button>
            )}
            <UserMenu session={session} onLogout={onLogout} />
          </div>
        </header>

        <main className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-5 xl:p-7">
          {children}
        </main>
      </div>
    </div>
  );
}

function UserMenu({ session, onLogout }: { session: any; onLogout: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="hidden sm:block">
          {session?.user.fullName} <svg className="ml-1 w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>حساب کاربری</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onLogout}>خروج از سیستم</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
