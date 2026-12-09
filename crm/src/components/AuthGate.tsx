import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, User, KeyRound, Mail, Building2, AlertCircle, Loader2, Eye, EyeOff } from 'lucide-react';
import { crmApi } from '../services/crmApi';
import { AuthenticatedSession } from '../types';

interface AuthGateProps {
  onAuthenticated: (session: AuthenticatedSession) => void;
}

export default function AuthGate({ onAuthenticated }: AuthGateProps) {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const previewMode = import.meta.env.VITE_CRM_PREVIEW_MODE === 'true';
  const [requiresSetup, setRequiresSetup] = useState(false);
  const [companyName, setCompanyName] = useState('صنعت‌پیش / قطعه سرام');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Login form state
  const [identifier, setIdentifier] = useState('admin');
  const [password, setPassword] = useState('');

  // First-run admin setup form state
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('admin');
  const [email, setEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');

  useEffect(() => {
    let active = true;
    crmApi
      .authStatus()
      .then((res) => {
        if (!active) return;
        setRequiresSetup(Boolean(res.requiresSetup));
        if (res.companyName) setCompanyName(res.companyName);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'خطا در برقراری ارتباط با سرور احراز هویت');
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !username.trim() || !email.trim()) {
      setError('نام کامل، نام کاربری و ایمیل حساب مدیر سایت الزامی است.');
      return;
    }
    if (!setupPassword || setupPassword.length > 128) {
      setError('رمز عبور فعلی حساب مدیر سایت را وارد کنید.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await crmApi.setupAdmin({
        fullName: fullName.trim(),
        username: username.trim(),
        email: email.trim(),
        password: setupPassword,
      });
      const session: AuthenticatedSession = {
        expiresAt: res.expiresAt,
        user: res.user,
        effective: res.effective,
      };
      onAuthenticated(session);
    } catch (err: any) {
      setError(err?.message || 'خطا در اتصال حساب مدیر موجود سایت');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError('لطفاً نام کاربری (یا ایمیل) و رمز عبور را وارد کنید.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await crmApi.login(identifier.trim(), password);
      const session: AuthenticatedSession = {
        expiresAt: res.expiresAt,
        user: res.user,
        effective: res.effective,
      };
      onAuthenticated(session);
    } catch (err: any) {
      setError(err?.message || 'نام کاربری یا رمز عبور نادرست است.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full bg-[#f4f6f9] flex items-center justify-center p-4"
      dir="rtl"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        {/* Top Brand Header */}
        <div className="bg-[#1c2841] text-white px-6 py-5 border-b border-[#253657]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-teal-500/20 border border-teal-400/30 flex items-center justify-center text-teal-300">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight">{companyName}</h1>
                <p className="text-[11px] text-slate-300">
                  سامانه یکپارچه مدیریت فروش، مشتریان و عملیات
                </p>
              </div>
            </div>
            <span className="text-[11px] font-mono bg-teal-500/20 text-teal-200 border border-teal-500/30 px-2 py-0.5 rounded">
              CRM
            </span>
          </div>
        </div>

        <div className="p-6">
          {loadingStatus ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-500 text-sm">
              <Loader2 className="w-6 h-6 animate-spin text-teal-600" />
              <span>در حال بررسی وضعیت سامانه...</span>
            </div>
          ) : previewMode ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-700">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <h2 className="text-base font-bold text-slate-800">ورود مدیر مجموعه به پیش‌نمایش CRM</h2>
              <p className="text-sm leading-7 text-slate-600">
                برای مشاهده این نسخه، ابتدا در همین مرورگر وارد پنل مدیریت سایت شوید. سپس دوباره به این صفحه برگردید.
                دسترسی پیش‌نمایش فقط برای حساب فعال مدیر ارشد مجاز است.
              </p>
              <a
                href="/admin"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#E56B1E] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#cc5b15]"
              >
                <Lock className="h-4 w-4" />
                ورود به پنل مدیریت سایت
              </a>
              <p className="text-[11px] text-slate-400">
                این محیط نمایشی و فقط‌خواندنی است؛ ورود مستقل CRM و تغییر اطلاعات در آن غیرفعال است.
              </p>
            </div>
          ) : requiresSetup ? (
            <form onSubmit={handleSetupAdmin} className="space-y-4">
              <div className="bg-teal-50 border border-teal-200 rounded-lg p-3.5 text-xs text-teal-900 leading-relaxed flex gap-2.5">
                <ShieldCheck className="w-5 h-5 text-teal-600 flex-shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold mb-1">راه‌اندازی اولیه حساب مدیر مجموعه</div>
                  <p>
                    این مرحله فقط حساب مدیر ارشد موجود در سایت را به CRM متصل می‌کند. حساب جدید یا رمز مستقل CRM ساخته نمی‌شود.
                  </p>
                </div>
              </div>

              {error && (
                <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  نام و نام خانوادگی مدیر مجموعه
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full pr-9 pl-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    نام کاربری
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 font-mono text-left"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ایمیل سازمانی
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute right-2.5 top-2.5" />
                    <input
                      type="email"
                      dir="ltr"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pr-8 pl-2.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 font-mono text-left"
                    required
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  رمز عبور فعلی حساب مدیر سایت
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    className="w-full pr-9 pl-9 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 text-left"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute left-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="نمایش یا مخفی کردن رمز"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#009688] hover:bg-[#007f73] disabled:opacity-60 text-white text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>اتصال حساب مدیر سایت و ورود به CRM</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="mb-2">
                <h2 className="text-base font-bold text-slate-800">ورود کارکنان به سامانه</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  دسترسی‌ها، محدوده اطلاعات و اختیارات تجاری بر اساس نقش کاربری شما اعمال می‌شود.
                </p>
              </div>

              {error && (
                <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  نام کاربری یا ایمیل
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <input
                    type="text"
                    dir="ltr"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="w-full pr-9 pl-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 text-left"
                    placeholder="username or email"
                    autoFocus
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  رمز عبور
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pr-9 pl-9 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 text-left"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute left-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="نمایش یا مخفی کردن رمز"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#009688] hover:bg-[#007f73] disabled:opacity-60 text-white text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                <span>ورود امن به میزکار</span>
              </button>

              <p className="text-[11px] text-slate-400 text-center pt-2 border-t border-slate-100">
                نشست با کوکی‌های امن HttpOnly مدیریت می‌شود؛ توکن ورود در کد مرورگر قابل خواندن نیست.
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
