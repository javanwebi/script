import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Layers,
  CheckCircle2,
  ShieldCheck,
  UserRound,
  UserPlus,
  MessageCircle,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { IRAN_PROVINCES, ACTIVITY_FIELDS } from "../../data/iranLocations";
import { normalizeIranianMobile } from "../../utils/usernameGenerator";
import { STORE_ASSETS as A } from "../../assets/images";
import { SanatPishLogo } from "../common/BrandIdentity";
import { RegisterPayload } from "../../types";
import { portalRequest, hydratePortal } from "../../services/portalRepository";
import { PhoneLogin } from "./PhoneLogin";
import { resolvePostLoginDestination } from "../../utils/accountRedirect";
const ACCOUNT_REGISTER_STEPS = ["اطلاعات پایه", "اطلاعات کسب‌وکار", "تأیید موبایل", "ساخت حساب"];

function AccountRegistrationProgress({ active }: { active: number }) {
  return (
    <div className="account-registration-progress" aria-label="مراحل ثبت‌نام">
      {ACCOUNT_REGISTER_STEPS.map((label, index) => {
        const number = index + 1;
        const complete = number < active;
        const current = number === active;
        return (
          <React.Fragment key={label}>
            <div className={`account-registration-step ${complete ? "is-complete" : current ? "is-active" : ""}`}>
              <span>{complete ? <CheckCircle2 size={15} /> : number.toLocaleString("fa-IR")}</span>
              <small>{label}</small>
            </div>
            {number < ACCOUNT_REGISTER_STEPS.length && <i className={complete ? "is-complete" : ""} />}
          </React.Fragment>
        );
      })}
    </div>
  );
}

export function AccountAccess({
  initial = "login",
  onDone,
  returnTo,
  presentation = "modal",
}: {
  initial?: "login" | "register";
  onDone?: () => void;
  returnTo?: string;
  presentation?: "page" | "modal";
}) {
  const auth = useAuth(),
    navigate = useNavigate();
  const [mode, setMode] = useState(initial),
    [step, setStep] = useState(1),
    [method, setMethod] = useState<"password" | "sms">("password");
  const [busy, setBusy] = useState(false),
    [visible, setVisible] = useState(false),
    [error, setError] = useState("");
  const [province, setProvince] = useState(""),
    [city, setCity] = useState("");
  const [requiresVerification,setRequiresVerification]=useState(false);
  const [registrationDemoOnly,setRegistrationDemoOnly]=useState(false);
  const [details, setDetails] = useState<Partial<RegisterPayload>>({});
  const [registerInfoStep, setRegisterInfoStep] = useState(1);
  const [registrationComplete, setRegistrationComplete] = useState(false);
  const [completedUser, setCompletedUser] = useState<any>(null);
  const [mustChange,setMustChange] = useState(false);
  useEffect(()=>{
    const user=auth.currentUser as ({registrationCredentialsPending?:boolean;mustChangePassword?:boolean}) | null;
    if(user?.mustChangePassword===true){setMustChange(true);setMode('login');setMethod('password');}
    else if(user?.registrationCredentialsPending){setMode('register');setStep(2);setRegisterInfoStep(2);setRequiresVerification(false);}
  },[auth.currentUser]);
  const go = (user = auth.currentUser) => {
    onDone?.();
    const root = user?.approvedB2B ? "/account" : "/consumer-dashboard";
    let destination = "";
    try {
      destination = sessionStorage.getItem("sanat_access_destination") || "";
    } catch {}
    if (user?.role !== "retail" || user?.approvedB2B || user?.onboardingCompleted === true) {
      try {
        sessionStorage.removeItem("sanat_access_destination");
      } catch {}
      navigate(resolvePostLoginDestination(root, returnTo, destination));
    } else navigate("/onboarding");
  };
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    const data = new FormData(e.currentTarget);

    // The dedicated page follows the selected four-stage registration design.
    // The modal keeps its existing single business-details step.
    if (mode === "register" && step === 1 && presentation === "page" && registerInfoStep === 1) {
      const mobile = normalizeIranianMobile(String(data.get("mobile") || ""));
      if (!mobile.isValid) {
        setError("شماره موبایل معتبر وارد کنید.");
        return;
      }
      setDetails({
        firstName: String(data.get("firstName") || ""),
        lastName: String(data.get("lastName") || ""),
        mobile: mobile.normalized,
      });
      setRegisterInfoStep(2);
      return;
    }

    if (mode === "register" && step === 1) {
      const mobile = normalizeIranianMobile(
        String(presentation === "page" ? details.mobile || "" : data.get("mobile") || ""),
      );
      if (!mobile.isValid) {
        setError("شماره موبایل معتبر وارد کنید.");
        return;
      }
      const registrationDetails = {
        firstName: String(presentation === "page" ? details.firstName || "" : data.get("firstName") || ""),
        lastName: String(presentation === "page" ? details.lastName || "" : data.get("lastName") || ""),
        mobile: mobile.normalized,
        companyName: String(data.get("companyName") || details.companyName || ""),
        email: String(data.get("email") || details.email || ""),
        activityField: String(data.get("activityField") || details.activityField || ""),
        provinceId: province,
        cityId: city,
        province: IRAN_PROVINCES.find((p) => p.id === province)?.name,
        city: IRAN_PROVINCES.find((p) => p.id === province)?.cities.find(
          (c) => c.id === city,
        )?.name,
      };
      setDetails(registrationDetails);
      setBusy(true);
      try {
        const result=await auth.registerUser(registrationDetails as RegisterPayload);
        if(!result.success){
          const localhost=typeof window!=='undefined' && ['localhost','127.0.0.1','::1'].includes(window.location.hostname);
          const smsUnavailable=/پیامک|SMS|تأیید/i.test(result.message||'');
          if(import.meta.env.DEV && localhost && smsUnavailable){
            // This independent local preview only tests the OTP UI. It does not create accounts/sessions.
            setRegistrationDemoOnly(true);setRequiresVerification(true);setMode('login');setMethod('sms');
            return;
          }
          setError(result.message || 'ارسال کد انجام نشد.');return;
        }
        setRegistrationDemoOnly(false);setRequiresVerification(true);setMode('login');setMethod('sms');
      } finally {setBusy(false);}
      return;
    }
    if (
      mode === "register" &&
      data.get("password") !== data.get("confirmPassword")
    ) {
      setError("تکرار رمز عبور با رمز یکسان نیست.");
      return;
    }
    setBusy(true);
    try {
      const r =
        mode === "login"
          ? await auth.loginWithPassword(
              String(data.get("identifier") || ""),
              String(data.get("password") || ""),
            )
          : await portalRequest({
              action: "registration_credentials",
              username: String(data.get("username") || ""),
              password: String(data.get("password") || ""),
            });
      if(mode === "register" && r.success)await hydratePortal();
      if (!r.success) {
        setError(r.message || "اطلاعات را بررسی کنید.");
        return;
      }
      if(r.requiresPhoneVerification){setRequiresVerification(true);setMode("login");setMethod("sms");return;}
      if((r as typeof r & {requiresPasswordChange?:boolean}).requiresPasswordChange){setMustChange(true);setMode('login');setMethod('password');return;}
      auth.setLatestCredentials(null);
      if (mode === "register" && presentation === "page") {
        setCompletedUser(r.user || auth.currentUser);
        setRegistrationComplete(true);
        return;
      }
      go(r.user || null);
    } catch (e:any) {
      setError(e.message || "ارتباط برقرار نشد؛ دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  };
  const savePermanentPassword = async (event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();setError('');
    const data=new FormData(event.currentTarget);
    const next=String(data.get('newPassword')||''),confirm=String(data.get('confirmPassword')||'');
    if(next.length<12){setError('رمز جدید باید حداقل ۱۲ نویسه باشد.');return;}
    if(next!==confirm){setError('تکرار رمز جدید یکسان نیست.');return;}
    setBusy(true);
    try{
      const response=await portalRequest({action:'initial_password_change',password:next});
      if(!response.success){setError(response.message||'تغییر رمز انجام نشد.');return;}
      await hydratePortal();
      setMustChange(false);auth.setLatestCredentials(null);
      go(response.user||{...auth.currentUser,mustChangePassword:false});
    }catch(e:any){setError(e?.message||'تغییر رمز انجام نشد.');}
    finally{setBusy(false);}
  };
  const finishRegistration = () => {
    const user = completedUser || auth.currentUser;
    if (user) go(user);
    else {
      onDone?.();
      navigate("/consumer-dashboard");
    }
  };
  const registrationStage = mode === "register"
    ? (step === 2 ? 4 : registerInfoStep)
    : requiresVerification ? 3 : 0;

  const password = (name: string, label: string, confirm = false) => (
    <label>
      {label}
      <div className="account-password">
        <input
          name={name}
          autoComplete={
            mode === "register" ? "new-password" : "current-password"
          }
          type={visible ? "text" : "password"}
          minLength={mode === "register" ? 10 : undefined}
          maxLength={128}
          required
          dir="ltr"
        />
        {!confirm && (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "پنهان کردن رمز" : "نمایش رمز"}
          >
            {visible ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        )}
      </div>
    </label>
  );
  if(mustChange) return (
    <div dir="rtl" className="flex min-h-[72vh] items-center justify-center bg-[#F7F8FA] px-3 py-8">
      <form onSubmit={savePermanentPassword} className="w-full max-w-lg space-y-5 rounded-3xl border border-slate-200 bg-white p-6 shadow-xl sm:p-9">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-orange-100 p-3 text-[#E56B1E]"><ShieldCheck size={26}/></div>
          <div><h1 className="text-xl font-black text-slate-800">تنظیم رمز دائمی حساب صنعت پیش</h1>
            <p className="mt-1 text-xs leading-6 text-slate-500">برای امنیت حساب، رمز اولیه‌ای که مدیریت تعیین کرده باید در اولین ورود تغییر کند.</p>
          </div>
        </div>
        <label className="block space-y-2 text-sm font-bold text-slate-700">رمز عبور جدید
          <input name="newPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" dir="ltr"
            className="h-12 w-full rounded-xl border border-slate-200 px-3 outline-none focus:border-[#E56B1E]"/>
        </label>
        <label className="block space-y-2 text-sm font-bold text-slate-700">تکرار رمز جدید
          <input name="confirmPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" dir="ltr"
            className="h-12 w-full rounded-xl border border-slate-200 px-3 outline-none focus:border-[#E56B1E]"/>
        </label>
        {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-xs leading-6 text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-[#E56B1E] px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
          {busy?'در حال ذخیره...':'تغییر رمز و ورود به پنل'}
        </button>
        <button type="button" className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm text-slate-600"
          onClick={()=>{void auth.logout().then(ok=>{if(ok){setMustChange(false);setMode('login');}});}}>خروج از حساب</button>
      </form>
    </div>
  );
  if (registrationComplete && presentation === "page") {
    return (
      <section className="account-success-screen" dir="rtl">
        <div className="account-success-card">
          <SanatPishLogo className="account-success-logo" alt="لوگوی صنعت پیش" priority />
          <span className="account-success-mark"><CheckCircle2 size={42} /></span>
          <span className="store-eyebrow">حساب کاربری شما آماده است</span>
          <h1>ثبت‌نام با موفقیت انجام شد!</h1>
          <p>اکنون می‌توانید وارد میزکار خود شوید و از کاتالوگ، استعلام قیمت و خدمات صنعت پیش استفاده کنید.</p>
          <div className="account-success-benefits">
            <span><CheckCircle2 size={16} /> دسترسی به کاتالوگ کامل</span>
            <span><CheckCircle2 size={16} /> پیگیری استعلام و سفارش</span>
            <span><CheckCircle2 size={16} /> خدمات هوشمند FORZA</span>
          </div>
          <button type="button" className="store-btn-primary account-submit" onClick={finishRegistration}>
            ورود به میزکار <ArrowLeft size={18} />
          </button>
        </div>
      </section>
    );
  }

  const pageVisual = presentation === "page";
  return (
    <div className={`account-access ${pageVisual ? "account-access--page" : "account-access--modal"}`}>
      <aside className="account-access-story">
        <img
          src={pageVisual ? A.authIndustrialHero : (mode === "register" ? (A.bannerAuthRegister || A.authIndustrialHero) : (A.bannerAuthLogin || A.authIndustrialHero))}
          alt=""
          decoding="async"
          loading={pageVisual ? "eager" : "lazy"}
        />
        <div className="account-story-inner">
          <span className="account-symbol" aria-hidden="true"><Layers size={26} /></span>
          <span className="inline-flex items-center justify-center w-36 h-14 rounded-xl bg-white/95 p-2">
            <SanatPishLogo className="w-full h-full object-contain" alt="لوگوی صنعت پیش" />
          </span>
          <span className="account-story-kicker">پیش به صنعت؛ همراه خطوط تولید</span>
          <h2>
            {mode === "register" ? "شروع یک همکاری مطمئن" : "دروازه هوشمند تأمین قطعات صنعتی"}
          </h2>
          <p>
            {mode === "register"
              ? "با حساب اختصاصی صنعت پیش، استعلام‌ها و سفارش‌های مجموعه خود را ساده‌تر مدیریت کنید."
              : "از شناسایی قطعه تا استعلام و تأمین؛ مسیر خرید صنعتی را یکپارچه و دقیق پیش ببرید."}
          </p>
          <ul>
            {[
              "دسترسی به کاتالوگ تخصصی قطعات",
              "استعلام قیمت و پیگیری سفارش",
              "خدمات هوشمند و مشاوره FORZA",
            ].map((t) => (
              <li key={t}>
                <CheckCircle2 size={17} />
                {t}
              </li>
            ))}
          </ul>
          <Link to="/about" onClick={onDone}>
            آشنایی با صنعت پیش <ArrowLeft size={17} />
          </Link>
        </div>
        {pageVisual && (
          <div className="account-story-product-art" aria-hidden="true">
            <img src={A.authHsForzaProducts} alt="" loading="eager" decoding="async" />
          </div>
        )}
      </aside>
      <section className="account-access-form">
        {pageVisual && (
          <div className="account-form-brand">
            <SanatPishLogo className="account-form-brand-logo" alt="لوگوی صنعت پیش" priority />
            <span>پیش به صنعت</span>
          </div>
        )}
        <div className="account-form-heading">
          <span className="store-eyebrow">
            {mode === "login" ? "میزکار اختصاصی مشتریان" : "همکاری با صنعت پیش"}
          </span>
          <h1>
            {mode === "login" ? "ورود به حساب کاربری" : "ساخت حساب کاربری"}
          </h1>
          <p>
            {mode === "login"
              ? "به حساب اختصاصی خود در صنعت پیش وارد شوید."
              : "برای دسترسی به خدمات و امکانات صنعت پیش، حساب خود را بسازید."}
          </p>
        </div>
        {!requiresVerification && (
          <div className="account-tabs" role="group" aria-label="انتخاب ورود یا ثبت‌نام">
          {(["login", "register"] as const).map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
                setMethod("password");
                setStep(1);
                setRegisterInfoStep(1);
                setRegistrationComplete(false);
                setRequiresVerification(false);
                setRegistrationDemoOnly(false);
                setError("");
              }}
            >
              {m === "login" ? <UserRound size={17} /> : <UserPlus size={17} />}
              {m === "login" ? "ورود" : "ثبت‌نام"}
            </button>
          ))}
          </div>
        )}
        {mode === "login" && presentation === "modal" && (
          <div className="login-methods" role="group" aria-label="روش ورود">
            <button
              aria-pressed={method === "password"}
              onClick={() => { setMethod("password"); setError(""); }}
            >با رمز عبور</button>
            <button
              aria-pressed={method === "sms"}
              onClick={() => { setMethod("sms"); setError(""); }}
            >با کد پیامکی</button>
          </div>
        )}
        {mode === "login" && method === "sms" ? (
          <div className="account-otp-panel">
            {pageVisual && requiresVerification && <AccountRegistrationProgress active={3} />}
            {pageVisual && (
              <div className="account-otp-heading">
                <h2>{requiresVerification ? "تأیید شماره موبایل" : "ورود با کد پیامکی"}</h2>
                <p>{requiresVerification ? "کد شش‌رقمی ارسال‌شده را وارد کنید." : "برای ورود، شماره موبایل خود را تأیید کنید."}</p>
              </div>
            )}
            <PhoneLogin
              initialPhone={requiresVerification ? details.mobile : undefined}
              initialSent={requiresVerification && !registrationDemoOnly}
              demoOnly={registrationDemoOnly}
              onSuccess={(user,pending)=>{
                if(pending){
                  setRequiresVerification(false);
                  setMode("register");
                  setStep(2);
                  setRegisterInfoStep(2);
                }else if((user as typeof user & {mustChangePassword?:boolean}).mustChangePassword===true){
                  setMustChange(true);
                  setMode("login");
                  setMethod("password");
                }else go(user);
              }}
            />
            {pageVisual && !requiresVerification && (
              <button type="button" className="account-otp-back" onClick={() => { setMethod("password"); setError(""); }}>
                بازگشت به ورود با رمز عبور
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={submit} className="account-fields">
            {mode === "login" ? (
              <>
                <label>
                  شماره موبایل یا نام کاربری
                  <input name="identifier" autoComplete="username" dir="ltr" required placeholder="09123456789" />
                </label>
                {password("password", "رمز عبور")}
                <p className="account-help">
                  رمز عبور حساب خود را وارد کنید.
                </p>
                {pageVisual && (
                  <button type="button" className="account-sms-switch" onClick={() => { setMethod("sms"); setError(""); }}>
                    <MessageCircle size={16} />
                    ورود با کد پیامکی
                  </button>
                )}
              </>
            ) : (
              <>
                {pageVisual ? (
                  <AccountRegistrationProgress active={registrationStage} />
                ) : (
                  <div className="registration-progress">
                    <span data-active={step === 1}>۱. اطلاعات کسب‌وکار</span>
                    <i />
                    <span>۲. تأیید موبایل</span>
                    <i />
                    <span data-active={step === 2}>۳. اطلاعات ورود</span>
                  </div>
                )}
                {step === 1 ? (
                  pageVisual ? (
                    registerInfoStep === 1 ? (
                      <>
                        <div className="account-field-pair">
                          <label>نام
                            <input name="firstName" autoComplete="given-name" defaultValue={details.firstName} required />
                          </label>
                          <label>نام خانوادگی
                            <input name="lastName" autoComplete="family-name" defaultValue={details.lastName} required />
                          </label>
                        </div>
                        <label>شماره موبایل
                          <input name="mobile" type="tel" inputMode="tel" dir="ltr" autoComplete="tel" defaultValue={details.mobile} placeholder="09123456789" required />
                        </label>
                        <p className="account-help">شماره موبایل برای تأیید حساب و پیگیری درخواست‌های شما استفاده می‌شود.</p>
                      </>
                    ) : (
                      <>
                        <label>نام شرکت، کارخانه یا فروشگاه
                          <input name="companyName" autoComplete="organization" defaultValue={details.companyName} required />
                        </label>
                        <div className="account-field-pair">
                          <label>استان
                            <select aria-label="استان" value={province} required onChange={(e) => { setProvince(e.target.value); setCity(""); }}>
                              <option value="">انتخاب استان</option>
                              {IRAN_PROVINCES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                          </label>
                          <label>شهر
                            <select aria-label="شهر" value={city} required disabled={!province} onChange={(e) => setCity(e.target.value)}>
                              <option value="">انتخاب شهر</option>
                              {IRAN_PROVINCES.find((p) => p.id === province)?.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </label>
                        </div>
                        <label>زمینه فعالیت
                          <select aria-label="زمینه فعالیت" name="activityField" required defaultValue={details.activityField || ""}>
                            <option value="">انتخاب زمینه فعالیت</option>
                            {ACTIVITY_FIELDS.map((f) => <option key={f} value={f}>{f}</option>)}
                          </select>
                        </label>
                        <label>ایمیل <small>اختیاری</small>
                          <input name="email" type="email" dir="ltr" autoComplete="email" defaultValue={details.email} />
                        </label>
                        <button type="button" className="editorial-text-link" onClick={() => { setRegisterInfoStep(1); setError(""); }}>
                          بازگشت به اطلاعات پایه
                        </button>
                      </>
                    )
                  ) : (
                    <>
                      <div className="account-field-pair">
                        <label>نام
                          <input name="firstName" autoComplete="given-name" defaultValue={details.firstName} required />
                        </label>
                        <label>نام خانوادگی
                          <input name="lastName" autoComplete="family-name" defaultValue={details.lastName} required />
                        </label>
                      </div>
                      <label>شماره موبایل
                        <input name="mobile" type="tel" inputMode="tel" dir="ltr" autoComplete="tel" defaultValue={details.mobile} placeholder="09123456789" required />
                      </label>
                      <label>نام شرکت، کارخانه یا فروشگاه
                        <input name="companyName" autoComplete="organization" defaultValue={details.companyName} required />
                      </label>
                      <div className="account-field-pair">
                        <label>استان
                          <select aria-label="استان" value={province} required onChange={(e) => { setProvince(e.target.value); setCity(""); }}>
                            <option value="">انتخاب استان</option>
                            {IRAN_PROVINCES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                          </select>
                        </label>
                        <label>شهر
                          <select aria-label="شهر" value={city} required disabled={!province} onChange={(e) => setCity(e.target.value)}>
                            <option value="">انتخاب شهر</option>
                            {IRAN_PROVINCES.find((p) => p.id === province)?.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        </label>
                      </div>
                      <label>زمینه فعالیت
                        <select aria-label="زمینه فعالیت" name="activityField" required defaultValue={details.activityField || ""}>
                          <option value="">انتخاب زمینه فعالیت</option>
                          {ACTIVITY_FIELDS.map((f) => <option key={f} value={f}>{f}</option>)}
                        </select>
                      </label>
                      <label>ایمیل <small>اختیاری</small>
                        <input name="email" type="email" dir="ltr" autoComplete="email" defaultValue={details.email} />
                      </label>
                    </>
                  )
                ) : (
                  <>
                    <label>نام کاربری
                      <input name="username" autoComplete="username" dir="ltr" pattern="[a-zA-Z][a-zA-Z0-9_]{3,31}" minLength={4} maxLength={32} required placeholder="company_name" />
                      <small>۴ تا ۳۲ حرف انگلیسی، عدد یا زیرخط؛ شروع با حرف</small>
                    </label>
                    {password("password", "رمز عبور")}
                    <p className="account-help">حداقل ۱۰ نویسه و متفاوت با شماره موبایل</p>
                    {password("confirmPassword", "تکرار رمز عبور", true)}
                    <button type="button" className="editorial-text-link" onClick={() => { setStep(1); setRegisterInfoStep(presentation === "page" ? 2 : 1); setError(""); }}>
                      اصلاح اطلاعات کسب‌وکار
                    </button>
                  </>
                )}
              </>
            )}
            {error && <p role="alert" className="account-error">{error}</p>}
            <button className="store-btn-primary account-submit" disabled={busy}>
              {busy ? "در حال بررسی…" : mode === "login" ? "ورود به صنعت پیش" : step === 1 ? (pageVisual && registerInfoStep === 1 ? "ادامه" : pageVisual ? "ادامه و دریافت کد تأیید" : "ادامه و دریافت کد تأیید") : "ساخت حساب و ادامه"}
              <ArrowLeft size={17} />
            </button>
            {pageVisual && mode === "login" && (
              <button type="button" className="account-sms-switch" onClick={() => { setMethod("sms"); setError(""); }}>
                <MessageCircle size={18} /> ورود سریع با کد پیامکی
              </button>
            )}
          </form>
        )}
        <div className="account-privacy">
          <ShieldCheck size={17} />
          <p>مشخصات محصولات برای همه قابل بررسی است؛ قیمت، موجودی و استعلام پس از ورود در پنل نمایش داده می‌شود.</p>
        </div>
        {pageVisual && (
          <div className="account-mobile-product-art" aria-hidden="true">
            <img src={A.authHsForzaProductsMobile} alt="" loading="lazy" decoding="async" />
          </div>
        )}
      </section>
    </div>
  );
}
