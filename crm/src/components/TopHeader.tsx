import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  Search,
  Bell,
  Plus,
  Smile,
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
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
      if (plusRef.current && !plusRef.current.contains(event.target as Node)) {
        setShowPlusMenu(false);
      }
      if (userRef.current && !userRef.current.contains(event.target as Node)) {
        setShowUserMenu(false);
      }
      if (pinnedRef.current && !pinnedRef.current.contains(event.target as Node)) {
        setShowPinnedMenu(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const visibleNotifications = notifications.filter((n) => !dismissedIds.includes(n.id));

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

  return (
    <>
      <header className="h-14 bg-[#1c2841] text-white flex items-center justify-between px-3 md:px-4 select-none sticky top-0 z-30 shadow-md">
        {/* Right Section: Sidebar Hamburger + Search */}
        <div className="flex items-center gap-2 sm:gap-3 flex-1 max-w-xl">
          <button
            onClick={onToggleSidebar}
            className="p-2 text-slate-300 hover:text-white hover:bg-slate-700/50 rounded-lg transition-colors focus:outline-none cursor-pointer"
            title="منوی اصلی"
            aria-label="تغییر وضعیت منو"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="relative flex items-center bg-[#152033] border border-[#2b3c5e] rounded-md text-sm w-full max-w-md focus-within:border-teal-500 transition-colors">
            <div className="flex items-center flex-1 px-2.5 py-1.5 gap-2">
              <Search className="w-4 h-4 text-slate-400 flex-shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchQuery(e.target.value)}
                placeholder="جستجو در معاملات، مشتریان و کد کالا..."
                className="bg-transparent text-white placeholder-slate-400 text-xs sm:text-sm focus:outline-none w-full"
                dir="rtl"
              />
              {searchQuery && (
                <button
                  onClick={() => onSearchQuery('')}
                  className="text-slate-400 hover:text-white cursor-pointer"
                  aria-label="پاک کردن جستجو"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Left Section: Pinned Records, Quick Actions, Live Notifications, Profile */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Pinned Records Quick-Jump Dropdown */}
          <div className="relative" ref={pinnedRef}>
            <button
              type="button"
              onClick={() => setShowPinnedMenu((v) => !v)}
              className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap border ${
                showPinnedMenu || pinnedRecords.length > 0
                  ? 'bg-[#243454] border-[#364d7a] text-white hover:bg-[#2c3f66]'
                  : 'bg-[#1a263e] border-[#2b3c5e] text-slate-300 hover:text-white hover:bg-[#243454]'
              }`}
              title="پرونده‌های پین‌شده برای دسترسی سریع"
            >
              <Pin className="w-3.5 h-3.5 text-teal-400" />
              <span className="hidden sm:inline">پین‌شده‌ها</span>
              {pinnedRecords.length > 0 && (
                <span className="text-[11px] font-bold text-teal-300 tabular-nums">
                  ({toPersianDigits(pinnedRecords.length)})
                </span>
              )}
            </button>

            {showPinnedMenu && (
              <div className="absolute left-0 mt-2 w-72 sm:w-80 bg-white text-slate-800 rounded-md shadow-2xl border border-slate-200 z-50 overflow-hidden text-right">
                <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">پرونده‌های پین‌شده شما</span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {toPersianDigits(pinnedRecords.length)} مورد
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {pinnedRecords.length === 0 ? (
                    <div className="px-4 py-8 text-center">
                      <Pin className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                      <p className="text-xs text-slate-500 font-medium">
                        هنوز پرونده‌ای پین نکرده‌اید
                      </p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        از بالای هر صفحه مشتری، معامله، سفارش یا پیش‌فاکتور دکمه پین را بزنید.
                      </p>
                    </div>
                  ) : (
                    pinnedRecords.map((pin) => {
                      const typeMeta: Record<DossierEntityType, { label: string; icon: React.ReactNode }> = {
                        contact: { label: 'مشتری', icon: <User className="w-3.5 h-3.5 text-teal-700" /> },
                        deal: { label: 'معامله', icon: <Briefcase className="w-3.5 h-3.5 text-blue-700" /> },
                        order: { label: 'سفارش', icon: <Package className="w-3.5 h-3.5 text-indigo-700" /> },
                        proforma: { label: 'پیش‌فاکتور', icon: <FileText className="w-3.5 h-3.5 text-amber-700" /> },
                      };
                      const meta = typeMeta[pin.entityType];
                      return (
                        <div
                          key={pin.id}
                          className="flex items-center justify-between gap-2 px-3 py-2.5 hover:bg-slate-50 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onOpenPinnedRecord?.(pin.entityType, pin.entityId);
                              setShowPinnedMenu(false);
                            }}
                            className="flex-1 min-w-0 flex items-center gap-2.5 text-right cursor-pointer"
                          >
                            <div className="w-7 h-7 rounded bg-slate-100 flex items-center justify-center shrink-0">
                              {meta.icon}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-slate-800 truncate">{pin.title}</div>
                              <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                                <span>{meta.label}</span>
                                {pin.subtitle && (
                                  <>
                                    <span>·</span>
                                    <span className="truncate">{pin.subtitle}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </button>
                          {onUnpinRecord && (
                            <button
                              type="button"
                              onClick={() => void onUnpinRecord(pin)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 cursor-pointer shrink-0"
                              title="برداشتن از پین"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="hidden md:flex items-center gap-1.5 ml-2">
            {onOpenQuickCallLog && (
              <button
                type="button"
                onClick={onOpenQuickCallLog}
                className="px-2.5 py-1.5 rounded bg-[#243454] hover:bg-[#2c3f66] border border-[#364d7a] text-xs text-white font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                title="ثبت سریع تماس تلفنی و یادآور پیگیری"
              >
                <PhoneCall className="w-3.5 h-3.5 text-teal-400" />
                <span>ثبت سریع تماس</span>
              </button>
            )}
            {onOpenQuickSale && (
              <button
                type="button"
                onClick={onOpenQuickSale}
                className="px-2.5 py-1.5 rounded bg-[#009688] hover:bg-[#007f73] text-xs text-white font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>فروش حضوری سریع</span>
              </button>
            )}
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('price-lists')}
                className="px-2.5 py-1.5 rounded bg-[#243454] hover:bg-[#2c3f66] text-xs text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5 text-teal-400" />
                <span>لیست‌های قیمت</span>
              </button>
            )}
          </div>

          {/* Plus / Quick Add Dropdown */}
          <div className="relative" ref={plusRef}>
            <button
              onClick={() => setShowPlusMenu(!showPlusMenu)}
              className="p-2 text-slate-300 hover:text-white hover:bg-[#27385a] rounded-full transition-colors cursor-pointer"
              title="افزودن سریع"
              aria-label="افزودن سریع"
            >
              <Plus className="w-5 h-5" />
            </button>

            {showPlusMenu && (
              <div className="absolute left-0 mt-2 w-56 bg-white text-slate-800 rounded-md shadow-2xl border border-slate-200 z-50 py-1 text-right">
                {onOpenQuickSale && (
                  <button
                    onClick={() => {
                      onOpenQuickSale();
                      setShowPlusMenu(false);
                    }}
                    className="w-full px-3 py-2 text-xs hover:bg-teal-50 flex items-center gap-2.5 text-teal-800 font-bold cursor-pointer border-b border-slate-100"
                  >
                    <div className="w-6 h-6 rounded bg-teal-100 text-teal-700 flex items-center justify-center">
                      <Zap className="w-3.5 h-3.5" />
                    </div>
                    <span>ثبت فروش حضوری سریع</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    onOpenQuickAdd('deal');
                    setShowPlusMenu(false);
                  }}
                  className="w-full px-3 py-2 text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 cursor-pointer"
                >
                  <div className="w-6 h-6 rounded bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs">
                    $
                  </div>
                  <span>افزودن معامله جدید</span>
                </button>
                <button
                  onClick={() => {
                    if (onNavigate) onNavigate('contacts');
                    setShowPlusMenu(false);
                  }}
                  className="w-full px-3 py-2 text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 cursor-pointer"
                >
                  <div className="w-6 h-6 rounded bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-xs">
                    <User className="w-3.5 h-3.5" />
                  </div>
                  <span>مشتریان و ایمپورت اکسل</span>
                </button>
                <button
                  onClick={() => {
                    onNavigate?.('activities');
                    setShowPlusMenu(false);
                  }}
                  className="w-full px-3 py-2 text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 cursor-pointer"
                >
                  <div className="w-6 h-6 rounded bg-amber-100 text-amber-700 flex items-center justify-center font-bold text-xs">
                    <Calendar className="w-3.5 h-3.5" />
                  </div>
                  <span>فعالیت‌ها و پیگیری‌ها</span>
                </button>
                <button
                  onClick={() => {
                    onNavigate?.('contacts');
                    setShowPlusMenu(false);
                  }}
                  className="w-full px-3 py-2 text-xs hover:bg-slate-50 flex items-center gap-2.5 text-slate-700 border-t border-slate-100 cursor-pointer"
                >
                  <div className="w-6 h-6 rounded bg-purple-100 text-purple-700 flex items-center justify-center font-bold text-xs">
                    <FileText className="w-3.5 h-3.5" />
                  </div>
                  <span>یادداشت در پرونده مشتری</span>
                </button>
              </div>
            )}
          </div>

          {/* Live Notifications Bell */}
          <div className="relative" ref={notifRef}>
            <button
              onClick={() => setShowNotifications(!showNotifications)}
              className="relative p-2 text-slate-300 hover:text-white hover:bg-[#27385a] rounded-full transition-colors cursor-pointer"
              title="اعلان‌های سیستم"
              aria-label="اعلان‌ها"
            >
              <Bell className="w-5 h-5" />
              {visibleNotifications.length > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-red-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-[#1c2841]">
                  {toPersianDigits(visibleNotifications.length)}
                </span>
              )}
            </button>

            {showNotifications && (
              <div className="absolute left-0 mt-2 w-80 bg-white text-slate-800 rounded-lg shadow-2xl border border-slate-200 z-50 overflow-hidden text-right">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-xs text-slate-800">
                    اعلان‌های زنده ({toPersianDigits(visibleNotifications.length)})
                  </span>
                  {visibleNotifications.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setDismissedIds(notifications.map((n) => n.id));
                        void onMarkAllRead?.();
                      }}
                      className="text-[11px] text-teal-600 hover:underline cursor-pointer"
                    >
                      علامت‌گذاری خوانده‌شده
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {visibleNotifications.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                      <CheckCircle2 className="w-6 h-6 text-emerald-500" />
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
                        className="w-full text-right p-3 hover:bg-slate-50 transition-colors cursor-pointer text-xs block"
                      >
                        <div className="font-medium text-slate-800 leading-snug">{n.title}</div>
                        <div className="text-[10px] text-slate-400 mt-1">{n.time}</div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* User Avatar & Role Menu */}
          <div className="relative" ref={userRef}>
            <button
              onClick={() => setShowUserMenu(!showUserMenu)}
              className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-[#27385a] transition-colors cursor-pointer"
              title="پروفایل کاربر"
              aria-label="پروفایل کاربر"
            >
              <div className="w-8 h-8 rounded-full bg-[#fde68a] flex items-center justify-center text-[#92400e] border border-amber-300">
                <Smile className="w-4 h-4" />
              </div>
              {session && (
                <div className="hidden lg:block text-right leading-tight">
                  <div className="text-xs font-bold text-white">{session.user.fullName}</div>
                  <div className="text-[10px] text-slate-300">
                    {session.effective.roleNames[0] || 'کاربر سامانه'}
                  </div>
                </div>
              )}
            </button>

            {showUserMenu && (
              <div className="absolute left-0 mt-2 w-60 bg-white text-slate-800 rounded-lg shadow-2xl border border-slate-200 z-50 py-2 text-right">
                <div className="px-4 py-2 border-b border-slate-100">
                  <div className="font-bold text-xs text-slate-800">
                    {session?.user.fullName || 'کاربر'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {session?.effective.roleNames.join('، ') || 'کاربر سامانه'}
                  </div>
                </div>
                <div className="py-1 text-xs text-slate-700">
                  {session?.effective.isSuperAdmin && onNavigate && (
                    <button
                      onClick={() => {
                        onNavigate('staff');
                        setShowUserMenu(false);
                      }}
                      className="w-full px-4 py-2 hover:bg-slate-50 flex items-center gap-2 text-right cursor-pointer"
                    >
                      <Shield className="w-3.5 h-3.5 text-slate-500" />
                      <span>مدیریت کارکنان و نقش‌ها</span>
                    </button>
                  )}
                  {onNavigate && (
                    <button
                      onClick={() => {
                        onNavigate('integrations');
                        setShowUserMenu(false);
                      }}
                      className="w-full px-4 py-2 hover:bg-slate-50 flex items-center gap-2 text-right cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5 text-slate-500" />
                      <span>اتصالات حسابداری و سایت</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setShowPwdModal(true);
                      setShowUserMenu(false);
                      setPwdMsg(null);
                    }}
                    className="w-full px-4 py-2 hover:bg-slate-50 flex items-center gap-2 text-right cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                    <span>تغییر رمز عبور</span>
                  </button>
                  {onLogout && (
                    <button
                      onClick={() => {
                        setShowUserMenu(false);
                        onLogout();
                      }}
                      className="w-full px-4 py-2 hover:bg-rose-50 text-rose-700 flex items-center gap-2 text-right border-t border-slate-100 mt-1 cursor-pointer font-semibold"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>خروج از حساب کاربری</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Change Password Modal */}
      {showPwdModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-sm overflow-hidden">
            <div className="px-4 py-3 bg-[#1c2841] text-white flex items-center justify-between">
              <span className="text-sm font-bold">تغییر رمز عبور حساب کاربری</span>
              <button type="button" onClick={() => setShowPwdModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="p-4 space-y-3 text-xs">
              {pwdMsg && (
                <div className="p-2.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                  {pwdMsg}
                </div>
              )}
              <input
                type="password"
                dir="ltr"
                required
                placeholder="رمز عبور فعلی"
                value={currPwd}
                onChange={(e) => setCurrPwd(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-left"
              />
              <input
                type="password"
                dir="ltr"
                required
                minLength={8}
                placeholder="رمز عبور جدید (حداقل ۸ کاراکتر)"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-left"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPwdModal(false)}
                  className="px-3 py-2 border border-slate-300 rounded-lg cursor-pointer"
                >
                  بستن
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#009688] text-white font-bold rounded-lg cursor-pointer"
                >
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
