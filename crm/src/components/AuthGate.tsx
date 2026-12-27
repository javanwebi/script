import React, { useEffect, useRef, useState } from 'react';
import { Lock, ShieldCheck, User, KeyRound, Mail, Building2, AlertCircle, Loader2, Eye, EyeOff } from 'lucide-react';
import { crmApi, setAuthToken } from '../services/crmApi';
import { AuthenticatedSession } from '../types';

function acceptSession(res: any): AuthenticatedSession {
  if (!res?.ok || !res.user?.id || !res.effective || !res.expiresAt) throw new Error('پاسخ نشست معتبر نیست.');
  const cookieMode = res.authMode === 'supabase';
  if (!cookieMode && (typeof res.token !== 'string' || !res.token)) throw new Error('توکن نشست معتبر نیست.');
  const token = cookieMode ? crypto.randomUUID() : res.token;
  setAuthToken(token, !cookieMode);
  return {token, expiresAt: res.expiresAt, user: res.user, effective: res.effective};
}

interface AuthGateProps {
  onAuthenticated: (session: AuthenticatedSession) => void;
}

export default function AuthGate({ onAuthenticated }: AuthGateProps) {
  const restoreRef = useRef<AbortController | null>(null);
  const manualEntryRef = useRef(false);
  const submittingRef = useRef(false);
  const [requiresSetup, setRequiresSetup] = useState(false);
  const [companyName, setCompanyName] = useState('صنعت‌پیش');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Login form state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // First-run admin setup form state
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    // Render the login form immediately; status and cookie restore are optional background work.
    const statusDeadline = window.setTimeout(() => controller.abort(), 2500);

    crmApi
      .authStatus(controller.signal)
      .then(async (res) => {
        if (!active || controller.signal.aborted) return;
        setRequiresSetup(Boolean(res.requiresSetup));
        if (res.companyName) setCompanyName(res.companyName);

        // Restore a valid HttpOnly-cookie session in the background.
        if (!manualEntryRef.current && res.ok && res.authMode === 'supabase' && !res.requiresSetup) {
          restoreRef.current = controller;
          try {
            const me = await crmApi.me(controller.signal);
            if (active && !controller.signal.aborted && !manualEntryRef.current && me?.ok && me.user && me.effective && me.expiresAt) {
              const token = crypto.randomUUID();
              setAuthToken(token, false);
              onAuthenticated({
                token,
                expiresAt: me.expiresAt,
                user: me.user,
                effective: me.effective,
              });
            }
          } catch {
            // Keep the manual login form available when session restore fails.
          }
        }
      })
      .catch((err) => {
        if (!active || manualEntryRef.current || err?.name === 'AbortError') return;
        setError(err?.message || 'خطا در برقراری ارتباط با سرور احراز هویت');
      })
      .finally(() => {
        window.clearTimeout(statusDeadline);
        if (restoreRef.current === controller) restoreRef.current = null;
      });
    return () => {
      active = false;
      window.clearTimeout(statusDeadline);
      controller.abort();
      if (restoreRef.current === controller) restoreRef.current = null;
    };
  }, []);

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !username.trim()) {
      setError('نام کامل و نام کاربری الزامی است.');
      return;
    }
    if (setupPassword.length < 8) {
      setError('رمز عبور مدیر باید حداقل ۸ کاراکتر باشد.');
      return;
    }
    if (setupPassword !== confirmPassword) {
      setError('رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }
    if (submittingRef.current) return;
    submittingRef.current = true;
    manualEntryRef.current = true;
    restoreRef.current?.abort();
    setSubmitting(true);
    try {
      const res = await crmApi.setupAdmin({
        fullName: fullName.trim(),
        username: username.trim(),
        email: email.trim(),
        password: setupPassword,
      });
      onAuthenticated(acceptSession(res));
    } catch (err: any) {
      setError(err?.message || 'خطا در ایجاد حساب مدیر مجموعه');
    } finally {
      submittingRef.current = false;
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
    if (submittingRef.current) return;
    submittingRef.current = true;
    manualEntryRef.current = true;
    restoreRef.current?.abort();
    setSubmitting(true);
    try {
      const res = await crmApi.login(identifier.trim(), password);
      onAuthenticated(acceptSession(res));
    } catch (err: any) {
      setError(err?.message || 'نام کاربری یا رمز عبور نادرست است.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full bg-[#f4f6f9] flex items-center justify-center p-4"
      dir="rtl"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl shadow-slate-900/5 overflow-hidden">
        {/* Brand header */}
        <div className="bg-[#1c2841] text-white px-6 py-5 border-b-4 border-[#E56B1E]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-orange-500/15 border border-orange-400/30 flex items-center justify-center text-orange-300">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight">{companyName}</h1>
                <p className="text-[11px] text-slate-300">
                  سامانه یکپارچه مدیریت فروش، مشتریان و عملیات
                </p>
              </div>
            </div>
            <span className="text-[11px] font-mono bg-orange-500/15 text-orange-200 border border-orange-500/30 px-2 py-0.5 rounded">
              CRM
            </span>
          </div>
        </div>

        <div className="p-6">
          {requiresSetup ? (
            <form onSubmit={handleSetupAdmin} className="space-y-4">
              <div className="bg-teal-50 border border-teal-200 rounded-lg p-3.5 text-xs text-teal-900 leading-relaxed flex gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#E56B1E] flex-shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold mb-1">راه‌اندازی اولیه حساب مدیر مجموعه</div>
                  <p>
                    هنوز حساب مدیریتی ثبت نشده است. این مرحله فقط یک‌بار اجرا می‌شود و پس از ثبت،
                    ورود همه کارکنان از طریق نام کاربری و رمز عبور اختصاصی انجام خواهد شد.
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
                    className="w-full pr-9 pl-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#E56B1E] focus:ring-2 focus:ring-orange-100"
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
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#E56B1E] focus:ring-2 focus:ring-orange-100 font-mono text-left"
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
                      className="w-full pr-8 pl-2.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#E56B1E] focus:ring-2 focus:ring-orange-100 font-mono text-left"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  رمز عبور (حداقل ۸ کاراکتر)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    className="w-full pr-9 pl-9 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#E56B1E] focus:ring-2 focus:ring-orange-100 text-left"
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

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  تکرار رمز عبور
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#E56B1E] focus:ring-2 focus:ring-orange-100 text-left"
                  placeholder="••••••••"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#E56B1E] hover:bg-[#c85612] disabled:opacity-60 text-white text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>ثبت حساب مدیر و ورود به CRM</span>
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
                    className="w-full pr-9 pl-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#E56B1E] focus:ring-2 focus:ring-orange-100 text-left"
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
                    className="w-full pr-9 pl-9 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#E56B1E] focus:ring-2 focus:ring-orange-100 text-left"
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
                className="w-full py-2.5 px-4 bg-[#E56B1E] hover:bg-[#c85612] disabled:opacity-60 text-white text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                <span>ورود امن به میزکار</span>
              </button>

              <p className="text-[11px] text-slate-400 text-center pt-2 border-t border-slate-100">
                نشست کاربری به صورت امن در حافظه نگهداری می‌شود و پس از خروج یا بستن صفحه پاک می‌گردد.
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
