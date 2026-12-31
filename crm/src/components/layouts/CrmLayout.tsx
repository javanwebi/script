import React, { useMemo, useState } from 'react';
import {
  LayoutDashboard, Inbox, DollarSign, CheckSquare, Hash, Users, Shield, Settings, Truck,
  PiggyBank, BarChart2, AlertTriangle, Activity, FileText, ShoppingCart, User, Monitor,
  Cpu, Phone, Globe, PieChart, CreditCard, Factory, Menu, X, ChevronRight,
} from 'lucide-react';
import { cn } from '@/utils/cn';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/Avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/DropdownMenu';
import { Separator } from '@/components/ui/Separator';
import { Sheet, SheetContent, SheetHeader, SheetFooter, SheetTitle, SheetTrigger, SheetClose } from '@/components/ui/Sheet';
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

  const activeItem = menuItems.find((i) => i.id === activeModule);

  return (
    <div className="flex h-full w-full rtl">
      {/* Mobile Drawer Overlay */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm rtl"
          onClick={() => setMobileDrawerOpen(false)}
          aria-label="پوشش منو موبایل"
        />
      )}

      {/* Mobile Drawer */}
      <Sheet open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen}>
        <SheetTrigger asChild>
          <button className="p-2 text-slate-500 hover:text-slate-800 lg:hidden" aria-label="باز کردن منو">
            <Menu className="w-5 h-5" />
          </button>
        </SheetTrigger>
        <SheetContent className="w-[280px] bg-white border-l border-slate-200 p-0 rtl">
          <SheetHeader className="px-4 py-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#E56B1E] flex items-center justify-center text-white font-bold text-xs">
                C
              </div>
              <span className="font-bold text-slate-900">CRM صنعت‌پیش</span>
            </div>
          </SheetHeader>
          <SheetContent className="p-0">
            <nav className="flex-1 overflow-y-auto p-2 space-y-1 rtl">
              {menuItems.map((item) => {
                const isActive = activeModule === item.id;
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
          </SheetContent>
          <SheetClose className="absolute right-2 top-2" aria-label="بستن منو">
            <X className="w-5 h-5" />
          </SheetClose>
        </SheetContent>
      </Sheet>

      {/* Desktop Sidebar (always visible on lg+) */}
      <aside
        className={cn(
          'hidden lg:flex inset-y-0 right-0 z-40 w-64 bg-white border-l border-slate-200 flex flex-col',
          isSidebarExpanded ? '' : 'w-16',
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

        <nav className="flex-1 overflow-y-auto p-2 space-y-1">
          {menuItems.map((item) => {
            const isActive = activeModule === item.id;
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
                <item.icon className={cn('w-5 h-5', !isSidebarExpanded && 'mx-auto')} />
                {isSidebarExpanded && <span className="rtl-aware">{item.label}</span>}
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
          'flex-1 flex flex-col min-w-0',
          isSidebarExpanded ? 'lg:mr-[calc(100%-16rem)]' : 'lg:mr-16',
        )}
      >
        <header className="h-14 border-b border-slate-100 bg-white flex items-center justify-between px-4 shrink-0">
          <div className="flex items-center gap-3">
            <button
              onClick={onToggleExpand}
              className="p-2 text-slate-500 hover:text-slate-800 lg:hidden"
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
            {isSidebarExpanded || true && (
              <h1 className="text-lg font-bold text-slate-900 truncate max-w-xs">
                {activeItem?.label || 'میزکار'}
              </h1>
            )}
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

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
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
