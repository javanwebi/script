import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  Search,
  Bell,
  Plus,
  X,
  User,
  Calendar,
  FileText,
  Layers,
  ArrowLeftRight,
  CheckCircle2,
  Zap,
  LogOut,
  KeyRound,
  Shield,
  Pin,
  Briefcase,
  Package,
  Trash2,
  PhoneCall,
  ChevronDown,
} from 'lucide-react';
import { toPersianDigits } from '../utils/persian';
import { AuthenticatedSession, DossierEntityType, PinnedRecord } from '../types';
import { crmApi } from '../services/crmApi';

export interface TopNotificationItem {
  id: string;
  title: string;
  time: string;
  targetModule?: string;
}

interface TopHeaderProps {
  onToggleSidebar: () => void;
  onOpenQuickAdd: (type?: string) => void;
  onOpenQuickSale?: () => void;
  onOpenQuickCallLog?: () => void;
  onSearchQuery: (query: string) => void;
  searchQuery: string;
  notifications?: TopNotificationItem[];
  onNavigate?: (moduleId: string) => void;
  session?: AuthenticatedSession | null;
  onLogout?: () => void;
  onMarkAllRead?: () => Promise<void>;
  pinnedRecords?: PinnedRecord[];
  onOpenPinnedRecord?: (type: DossierEntityType, id: string) => void;
  onUnpinRecord?: (pin: PinnedRecord) => Promise<void>;
}

const PIN_META: Record<DossierEntityType, { label: string; icon: React.ReactNode }> = {
  contact: { label: 'مشتری', icon: <User className="w-4 h-4" /> },
  deal: { label: 'معامله', icon: <Briefcase className="w-4 h-4" /> },
  order: { label: 'سفارش', icon: <Package className="w-4 h-4" /> },
  proforma: { label: 'پیش‌فاکتور', icon: <FileText className="w-4 h-4" /> },
};

/** Popover panel shared by the notification, pin, add and profile menus. */
function Panel({ children, className = '', align = 'left' }: { children: React.ReactNode; className?: string; align?: 'left' | 'right' }) {
  return (
    <div
      className={`absolute mt-2 z-50 bg-crm-surface text-crm-ink-strong rounded-xl border border-crm-line shadow-[var(--crm-shadow-pop)] overflow-hidden text-right ${
        align === 'left' ? 'left-0' : 'right-0'
      } ${className}`}
    >
      {children}
    </div>
  );
}

function IconButton({ label, onClick, children, badge, active }: { label: string; onClick: () => void; children: React.ReactNode; badge?: number; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`relative w-10 h-10 rounded-lg flex items-center justify-center transition-colors ${
        active ? 'bg-crm-brand-soft text-crm-brand-hover' : 'text-crm-ink hover:bg-crm-canvas hover:text-crm-ink-strong'
      }`}
    >
      {children}
      {badge !== undefined && badge > 0 && (
        <span className="absolute -top-0.5 -left-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-crm-brand text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
          {toPersianDigits(badge)}
        </span>
      )}
    </button>
  );
}

export default function TopHeader({
  onToggleSidebar,
  onOpenQuickAdd,
  onOpenQuickSale,
  onOpenQuickCallLog,
  onSearchQuery,
  searchQuery,
  notifications = [],
  onNavigate,
  session,
  onLogout,
  onMarkAllRead,
  pinnedRecords = [],
  onOpenPinnedRecord,
  onUnpinRecord,
}: TopHeaderProps) {
  const [showNotifications, setShowNotifications] = useState(false);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showPinnedMenu, setShowPinnedMenu] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);

  const notifRef = useRef<HTMLDivElement>(null);
  const plusRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) setShowNotifications(false);
      if (plusRef.current && !plusRef.current.contains(target)) setShowPlusMenu(false);
      if (userRef.current && !userRef.current.contains(target)) setShowUserMenu(false);
      if (pinnedRef.current && !pinnedRef.current.contains(target)) setShowPinnedMenu(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const visibleNotifications = notifications.filter((n) => !dismissedIds.includes(n.id));
  const initials = (session?.user.fullName || 'ک').trim().charAt(0);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    try {
      await crmApi.changePassword(currPwd, newPwd);
      setPwdMsg('رمز عبور با موفقیت تغییر کرد.');
      setCurrPwd('');
      setNewPwd('');
    } catch (err: any) {
      setPwdMsg(err?.message || 'خطا در تغییر رمز عبور');
    }
  };

  const menuItem = (icon: React.ReactNode, label: string, onClick: () => void, tone = 'text-crm-ink-strong') => (
    <button
      type="button"
      onClick={onClick}
      className={`w-full min-h-[40px] px-3.5 py-2 flex items-center gap-2.5 text-[14px] text-right hover:bg-crm-canvas ${tone}`}
    >
      <span className="text-crm-ink-muted">{icon}</span>
      <span>{label}</span>
    </button>
  );

  return (
    <>
      <header className="sticky top-0 z-30 h-16 bg-crm-surface/95 backdrop-blur border-b border-crm-line flex items-center gap-2 px-3 md:px-6 select-none">
        {/* Start: rail toggle (desktop) and search */}
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <button
            type="button"
            onClick={onToggleSidebar}
            className="hidden md:flex w-10 h-10 rounded-lg items-center justify-center text-crm-ink hover:bg-crm-canvas"
            title="منوی اصلی"
            aria-label="تغییر وضعیت منو"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="hidden sm:flex items-center gap-2 h-10 px-3 rounded-lg bg-crm-canvas border border-transparent focus-within:border-crm-brand focus-within:bg-crm-surface focus-within:shadow-[0_0_0_3px_rgba(229,107,30,0.16)] w-full max-w-xl transition-colors">
            <Search className="w-4 h-4 text-crm-ink-muted shrink-0" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQuery(e.target.value)}
              placeholder="جستجوی مشتری، معامله، پیش‌فاکتور یا کد کالا"
              className="bg-transparent text-[14px] text-crm-ink-strong placeholder:text-crm-ink-muted focus:outline-none w-full min-w-0"
              dir="rtl"
              aria-label="جستجو"
            />
            {searchQuery && (
              <button type="button" onClick={() => onSearchQuery('')} className="text-crm-ink-muted hover:text-crm-ink-strong" aria-label="پاک کردن جستجو">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Mobile: brand + search toggle */}
          <div className="flex sm:hidden items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-crm-brand text-white flex items-center justify-center font-black shrink-0">ص</div>
            <span className="font-black text-crm-ink-strong truncate">صنعت‌پیش</span>
          </div>
        </div>

        {/* End: pinned, quick actions, notifications, profile */}
        <div className="flex items-center gap-1 md:gap-2">
          <button
            type="button"
            onClick={() => setMobileSearch((v) => !v)}
            className="sm:hidden w-10 h-10 rounded-lg flex items-center justify-center text-crm-ink hover:bg-crm-canvas"
            aria-label="جستجو"
          >
            <Search className="w-5 h-5" />
          </button>

          {/* Pinned records */}
          <div className="relative hidden md:block" ref={pinnedRef}>
            <button
              type="button"
              onClick={() => setShowPinnedMenu((v) => !v)}
              className={`h-10 px-3 rounded-lg text-[13px] font-semibold flex items-center gap-1.5 border transition-colors ${
                showPinnedMenu || pinnedRecords.length > 0
                  ? 'border-crm-line text-crm-ink-strong bg-crm-surface hover:bg-crm-canvas'
                  : 'border-transparent text-crm-ink hover:bg-crm-canvas'
              }`}
              title="پرونده‌های پین‌شده برای دسترسی سریع"
              aria-expanded={showPinnedMenu}
            >
              <Pin className="w-4 h-4 text-crm-brand" />
              <span>پین‌شده‌ها</span>
              {pinnedRecords.length > 0 && <span className="text-crm-ink-muted tabular-nums">({toPersianDigits(pinnedRecords.length)})</span>}
            </button>
            {showPinnedMenu && (
              <Panel className="w-80">
                <div className="px-4 py-3 border-b border-crm-line flex items-center justify-between">
                  <span className="text-[14px] font-bold">پرونده‌های پین‌شده شما</span>
                  <span className="text-[12px] text-crm-ink-muted tabular-nums">{toPersianDigits(pinnedRecords.length)} مورد</span>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-crm-line">
                  {pinnedRecords.length === 0 ? (
                    <div className="px-4 py-8 text-center">
                      <Pin className="w-6 h-6 text-crm-line-strong mx-auto mb-2" />
                      <p className="text-[13px] font-semibold">هنوز پرونده‌ای پین نکرده‌اید</p>
                      <p className="text-[12px] text-crm-ink-muted mt-1">از بالای هر پرونده مشتری، معامله، سفارش یا پیش‌فاکتور دکمه پین را بزنید.</p>
                    </div>
                  ) : (
                    pinnedRecords.map((pin) => (
                      <div key={pin.id} className="flex items-center gap-2 px-3 py-2.5 hover:bg-crm-canvas">
                        <button
                          type="button"
                          onClick={() => {
                            onOpenPinnedRecord?.(pin.entityType, pin.entityId);
                            setShowPinnedMenu(false);
                          }}
                          className="flex-1 min-w-0 flex items-center gap-3 text-right"
                        >
                          <span className="w-8 h-8 rounded-lg bg-crm-brand-soft text-crm-brand-hover flex items-center justify-center shrink-0">
                            {PIN_META[pin.entityType].icon}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[14px] font-bold truncate">{pin.title}</span>
                            <span className="block text-[12px] text-crm-ink-muted truncate">
                              {PIN_META[pin.entityType].label}
                              {pin.subtitle ? ` · ${pin.subtitle}` : ''}
                            </span>
                          </span>
                        </button>
                        {onUnpinRecord && (
                          <button
                            type="button"
                            onClick={() => void onUnpinRecord(pin)}
                            className="w-9 h-9 rounded-lg flex items-center justify-center text-crm-ink-muted hover:text-crm-danger hover:bg-crm-danger-soft"
                            title="برداشتن از پین"
                            aria-label="برداشتن از پین"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </Panel>
            )}
          </div>

          {/* Quick actions (desktop) */}
          <div className="hidden xl:flex items-center gap-2">
            {onOpenQuickCallLog && (
              <button
                type="button"
                onClick={onOpenQuickCallLog}
                className="h-10 px-3 rounded-lg border border-crm-line-strong text-[13px] font-bold text-crm-ink-strong hover:bg-crm-canvas flex items-center gap-2"
                title="ثبت سریع تماس تلفنی و یادآور پیگیری"
              >
                <PhoneCall className="w-4 h-4 text-crm-brand" />
                <span>ثبت سریع تماس</span>
              </button>
            )}
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('price-lists')}
                className="h-10 px-3 rounded-lg border border-crm-line-strong text-[13px] font-bold text-crm-ink-strong hover:bg-crm-canvas flex items-center gap-2"
              >
                <Layers className="w-4 h-4 text-crm-brand" />
                <span>لیست‌های قیمت</span>
              </button>
            )}
          </div>

          {onOpenQuickSale && (
            <button
              type="button"
              onClick={onOpenQuickSale}
              className="hidden md:flex h-10 px-3.5 rounded-lg bg-crm-brand hover:bg-crm-brand-hover text-white text-[13px] font-bold items-center gap-2 shadow-sm"
            >
              <Zap className="w-4 h-4" />
              <span>فروش حضوری سریع</span>
            </button>
          )}

          {/* Add menu */}
          <div className="relative" ref={plusRef}>
            <IconButton label="افزودن سریع" onClick={() => setShowPlusMenu((v) => !v)} active={showPlusMenu}>
              <Plus className="w-5 h-5" />
            </IconButton>
            {showPlusMenu && (
              <Panel className="w-64" align="right">
                {onOpenQuickSale && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenQuickSale();
                      setShowPlusMenu(false);
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2 text-[14px] font-bold text-crm-brand-hover hover:bg-crm-brand-soft flex items-center gap-2.5 border-b border-crm-line"
                  >
                    <Zap className="w-4 h-4" />
                    <span>ثبت فروش حضوری سریع</span>
                  </button>
                )}
                {menuItem(<Briefcase className="w-4 h-4" />, 'افزودن معامله جدید', () => {
                  onOpenQuickAdd('deal');
                  setShowPlusMenu(false);
                })}
                {menuItem(<User className="w-4 h-4" />, 'مشتریان و ایمپورت اکسل', () => {
                  onNavigate?.('contacts');
                  setShowPlusMenu(false);
                })}
                {menuItem(<Calendar className="w-4 h-4" />, 'فعالیت‌ها و پیگیری‌ها', () => {
                  onNavigate?.('activities');
                  setShowPlusMenu(false);
                })}
                {menuItem(<FileText className="w-4 h-4" />, 'یادداشت در پرونده مشتری', () => {
                  onNavigate?.('contacts');
                  setShowPlusMenu(false);
                })}
              </Panel>
            )}
          </div>

          {/* Notifications */}
          <div className="relative" ref={notifRef}>
            <IconButton
              label="اعلان‌ها"
              onClick={() => setShowNotifications((v) => !v)}
              badge={visibleNotifications.length}
              active={showNotifications}
            >
              <Bell className="w-5 h-5" />
            </IconButton>
            {showNotifications && (
              <Panel className="w-[min(92vw,22rem)]" align="right">
                <div className="px-4 py-3 border-b border-crm-line flex items-center justify-between">
                  <span className="text-[14px] font-bold">اعلان‌ها ({toPersianDigits(visibleNotifications.length)})</span>
                  {visibleNotifications.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setDismissedIds(notifications.map((n) => n.id));
                        void onMarkAllRead?.();
                      }}
                      className="text-[12px] font-semibold text-crm-brand-hover hover:underline"
                    >
                      علامت‌گذاری همه به‌عنوان خوانده‌شده
                    </button>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-crm-line">
                  {visibleNotifications.length === 0 ? (
                    <div className="py-8 text-center text-[13px] text-crm-ink-muted flex flex-col items-center gap-2">
                      <CheckCircle2 className="w-6 h-6 text-crm-success" />
                      <span>اعلان خوانده‌نشده‌ای وجود ندارد.</span>
                    </div>
                  ) : (
                    visibleNotifications.map((n) => (
                      <button
                        type="button"
                        key={n.id}
                        onClick={() => {
                          if (n.targetModule && onNavigate) onNavigate(n.targetModule);
                          setShowNotifications(false);
                        }}
                        className="w-full text-right p-3.5 hover:bg-crm-canvas block"
                      >
                        <div className="text-[14px] font-semibold text-crm-ink-strong leading-snug">{n.title}</div>
                        <div className="text-[12px] text-crm-ink-muted mt-1">{n.time}</div>
                      </button>
                    ))
                  )}
                </div>
              </Panel>
            )}
          </div>

          {/* Profile */}
          <div className="relative" ref={userRef}>
            <button
              type="button"
              onClick={() => setShowUserMenu((v) => !v)}
              className="h-10 pr-1 pl-2 rounded-lg flex items-center gap-2 hover:bg-crm-canvas"
              aria-label="پروفایل کاربر"
              aria-expanded={showUserMenu}
            >
              <span className="w-8 h-8 rounded-full bg-crm-ink text-white text-[13px] font-bold flex items-center justify-center">{initials}</span>
              {session && (
                <span className="hidden lg:block text-right leading-tight">
                  <span className="block text-[13px] font-bold text-crm-ink-strong">{session.user.fullName}</span>
                  <span className="block text-[11px] text-crm-ink-muted">{session.effective.roleNames[0] || 'کاربر سامانه'}</span>
                </span>
              )}
              <ChevronDown className="hidden lg:block w-4 h-4 text-crm-ink-muted" />
            </button>
            {showUserMenu && (
              <Panel className="w-64" align="right">
                <div className="px-4 py-3 border-b border-crm-line">
                  <div className="text-[14px] font-bold">{session?.user.fullName || 'کاربر'}</div>
                  <div className="text-[12px] text-crm-ink-muted">{session?.effective.roleNames.join('، ') || 'کاربر سامانه'}</div>
                </div>
                <div className="py-1">
                  {session?.effective.isSuperAdmin &&
                    onNavigate &&
                    menuItem(<Shield className="w-4 h-4" />, 'مدیریت کارکنان و نقش‌ها', () => {
                      onNavigate('staff');
                      setShowUserMenu(false);
                    })}
                  {onNavigate &&
                    menuItem(<ArrowLeftRight className="w-4 h-4" />, 'اتصالات حسابداری و سایت', () => {
                      onNavigate('integrations');
                      setShowUserMenu(false);
                    })}
                  {menuItem(<KeyRound className="w-4 h-4" />, 'تغییر رمز عبور', () => {
                    setShowPwdModal(true);
                    setShowUserMenu(false);
                    setPwdMsg(null);
                  })}
                  {onLogout &&
                    menuItem(
                      <LogOut className="w-4 h-4" />,
                      'خروج از حساب کاربری',
                      () => {
                        setShowUserMenu(false);
                        onLogout();
                      },
                      'text-crm-danger border-t border-crm-line mt-1'
                    )}
                </div>
              </Panel>
            )}
          </div>
        </div>
      </header>

      {mobileSearch && (
        <div className="sm:hidden sticky top-16 z-30 bg-crm-surface border-b border-crm-line p-3">
          <div className="flex items-center gap-2 h-11 px-3 rounded-lg bg-crm-canvas">
            <Search className="w-4 h-4 text-crm-ink-muted" />
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => onSearchQuery(e.target.value)}
              placeholder="جستجوی مشتری، معامله یا کد کالا"
              className="bg-transparent text-[15px] w-full focus:outline-none"
              dir="rtl"
              aria-label="جستجو"
            />
          </div>
        </div>
      )}

      {showPwdModal && (
        <div className="fixed inset-0 bg-crm-ink-strong/40 z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-crm-surface rounded-xl border border-crm-line w-full max-w-sm shadow-[var(--crm-shadow-pop)] overflow-hidden">
            <div className="px-5 h-14 border-b border-crm-line flex items-center justify-between">
              <span className="text-[15px] font-bold">تغییر رمز عبور</span>
              <button type="button" onClick={() => setShowPwdModal(false)} className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-crm-canvas" aria-label="بستن">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="p-5 space-y-3">
              {pwdMsg && <div className="p-3 rounded-lg bg-crm-canvas text-[13px] text-crm-ink-strong border border-crm-line">{pwdMsg}</div>}
              <label className="block space-y-1.5">
                <span className="text-[13px] font-semibold">رمز عبور فعلی</span>
                <input type="password" dir="ltr" required value={currPwd} onChange={(e) => setCurrPwd(e.target.value)} className="input-crm text-left" />
              </label>
              <label className="block space-y-1.5">
                <span className="text-[13px] font-semibold">رمز عبور جدید <span className="text-crm-ink-muted font-normal">(حداقل ۸ کاراکتر)</span></span>
                <input type="password" dir="ltr" required minLength={8} value={newPwd} onChange={(e) => setNewPwd(e.target.value)} className="input-crm text-left" />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowPwdModal(false)} className="btn-secondary">
                  بستن
                </button>
                <button type="submit" className="btn-primary">
                  ذخیره رمز جدید
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
