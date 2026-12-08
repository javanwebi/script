# یکپارچه‌سازی احراز هویت CRM با Supabase Auth

**وضعیت:** پیاده‌سازی اولیه احراز هویت مشترک در شاخه توسعه انجام شده؛ هنوز Build/CI و تست اتصال به دیتابیس واقعی تأیید نشده و Migration اجرا نشده است.  
**مخزن:** `javanwebi/script`  
**شاخه پایه:** `feat/crm-monorepo-foundation-20261208`

## ۱. تصمیم قطعی معماری

- تنها مرجع اعتبارسنجی نام کاربری/رمز، بازیابی رمز، Access Token و Refresh Token، سرویس موجود Supabase Auth است.
- شناسه اصلی هر هویت، `auth.users.id` است.
- اطلاعات مشتریان سایت در `public.user_profiles` باقی می‌ماند.
- اطلاعات سازمانی کارکنان و مجوزهای CRM در schema خصوصی `crm` نگهداری می‌شود.
- هر رکورد `crm.staff_users` شناسه UUID یکتای `auth_user_id` را نگه می‌دارد؛ Backend مشترک آن را با Supabase Auth تطبیق می‌دهد و عمداً هیچ Foreign Key بین schemaهای CRM و Auth تعریف نمی‌شود.
- نقش‌ها و مجوزهای CRM با نقش‌های سایت یکی نیستند: Supabase هویت را تأیید می‌کند و CRM مجوزهای سازمانی، سقف اختیارات و Data Scope را اعمال می‌کند.
- CRM نباید رمز عبور، هش رمز مستقل، Access Token یا Refresh Token مستقل تولید یا ذخیره کند.
- دیتابیس CRM یک دیتابیس جدا نیست؛ schema خصوصی `crm` در همان PostgreSQL فعلی سایت است.

## ۲. اجزای فعلی و تغییر لازم

| جزء | وضعیت فعلی | وضعیت مقصد |
|---|---|---|
| `crm/server/auth.ts` | **در شاخه توسعه بازنویسی شده**؛ ورود Supabase، نشست کوکی، RBAC و مدیریت کارکنان از PostgreSQL | نیازمند تست اجرایی پس از نصب schema |
| `crm/server/security.ts` | ابزارهای مستقل API key، HMAC وب‌هوک و SSRF باقی مانده‌اند | توکن نشست `sps_` دیگر در مسیر احراز هویت فعال استفاده نمی‌شود |
| `crm/server/db.ts` | `JsonCrmRepository` برای داده‌های عملیاتی هنوز فعال است | باید در فاز بعد به Repository تراکنشی PostgreSQL تبدیل شود |
| `crm/src/services/crmApi.ts` | **در شاخه توسعه اصلاح شده**؛ بدون Bearer و بدون نگهداری توکن در JS | کوکی HttpOnly و `credentials: same-origin` |
| `crm/src/components/AuthGate.tsx` | **در شاخه توسعه اصلاح شده**؛ اتصال حساب مدیر موجود سایت | ورود کارکنان با username/email و Supabase Auth |
| `crm/database/migrations/0001_crm_relational_foundation.sql` | پیش‌نویس schema | staff identity با UUID یکتا و اعتبارسنجی مستقیم Backend در برابر `auth.users`، بدون FK بین schemaها و بدون password hash/token hash |

## ۳. جریان ورود کارکنان

1. کاربر نام کاربری یا ایمیل و رمز را وارد می‌کند.
2. سرور با کوئری پارامتری، رکورد فعال کارمند را در `crm.staff_users` پیدا می‌کند.
3. سرور ایمیل تأییدشده رکورد را به Supabase Auth می‌دهد و `signInWithPassword` را اجرا می‌کند.
4. شناسه برگشتی Supabase باید دقیقاً با `crm.staff_users.auth_user_id` برابر باشد؛ هر عدم تطابق رد می‌شود.
5. سرور نشست Supabase را در کوکی‌های امن قرار می‌دهد.
6. سرور نقش‌ها، Permission Overrides، Data Scope و Commercial Limits را از جداول خصوصی CRM می‌خواند.
7. هر درخواست بعدی در سرور با `auth.getUser(accessToken)` اعتبارسنجی می‌شود؛ سپس فعال بودن کارمند و مجوز همان عملیات کنترل می‌شود.

ورود با username فقط برای پیدا کردن رکورد CRM است؛ Supabase Auth همچنان ایمیل/شماره معتبر متصل به همان `auth_user_id` را برای بررسی رمز استفاده می‌کند. رمز هیچ‌وقت با کوئری دیتابیس مقایسه نمی‌شود.

## ۴. کوکی‌ها و تمدید نشست

در شاخه حاضر helper سایت در `server/db/supabaseAuth.ts` اصلاح شده است تا:

- `sp_access` با مسیر `Path=/; HttpOnly; SameSite=Lax` صادر شود.
- `sp_refresh` با مسیر `Path=/api` صادر شود تا هم `/api/portal` و هم APIهای CRM آن را دریافت کنند.
- کوکی قدیمی `sp_refresh` با مسیر `/api/portal` هنگام صدور/پاک‌سازی نشست با `Max-Age=0` منقضی شود.
- در Production، هر دو کوکی `Secure` باشند.

CRM در همین شاخه از همین کوکی‌ها استفاده می‌کند و پیش از احراز هویت، Refresh را از مسیر helper مشترک سایت انجام می‌دهد. درخواست‌های تغییردهنده داده در auth router و middleware کارکنان، Origin را با `APP_URL` مقایسه می‌کنند. این تغییرات هنوز با ورود واقعی سایت یا Production تست نشده‌اند. پاسخ‌های احراز هویت و اطلاعات خصوصی باید `Cache-Control: no-store` داشته باشند.

درخواست‌های CRM باید `credentials: 'same-origin'` داشته باشند. توکن در `localStorage`، `sessionStorage`، state React یا Header جاوااسکریپت قرار نمی‌گیرد. در صورت انقضای Access Token، سرور با Refresh Token موجود، نشست را تمدید و کوکی جدید را صادر می‌کند؛ در صورت شکست تمدید، پاسخ 401 و خروج امن انجام می‌شود.

از آنجا که نشست Cookie-based است، همه درخواست‌های تغییردهنده داده باید Origin/Host را با دامنه مجاز سایت بررسی کنند. `SameSite=Lax` به‌تنهایی جایگزین کنترل CSRF سمت سرور نیست.

## ۵. راه‌اندازی اولین مدیر CRM

مسیر `setup-admin` در شاخه توسعه بازنویسی شده است و دیگر رمز مستقل یا حساب Supabase جدید نمی‌سازد. اکنون:

1. فرم فقط ایمیل، نام و نام کاربری مدیر موجود سایت و رمز فعلی همان حساب را می‌گیرد.
2. سرور با Supabase Auth وارد حساب موجود می‌شود.
3. شناسه کاربر باید در `public.user_profiles` دارای `role = 'super_admin'` و `status = 'active'` باشد.
4. در تراکنش PostgreSQL، همان `auth_user_id` در `crm.staff_users` ثبت و به نقش `super_admin` متصل می‌شود.
5. اگر CRM قبلاً مدیر داشته باشد، Setup با 409 رد می‌شود.
6. اگر مدیر ارشد معتبر سایت پیدا نشود، هیچ حساب مستقلی ساخته نمی‌شود.

## ۶. ایجاد و مدیریت کارکنان

- endpoint ایجاد کارمند در شاخه توسعه مجوز `staff:create` را کنترل می‌کند.
- ساخت Auth identity با helper سمت سرور و `SUPABASE_SERVICE_ROLE_KEY` انجام می‌شود.
- Service Role Key هرگز به مرورگر یا پاسخ API برگردانده نمی‌شود.
- رکورد `crm.staff_users`، نقش‌ها و Permission Overrides در تراکنش PostgreSQL ثبت می‌شوند.
- اگر درج پروفایل CRM شکست بخورد، حذف جبرانی Auth identity انجام می‌شود.
- رمز کارکنان فقط در Supabase Auth ثبت می‌شود و CRM آن را ذخیره نمی‌کند.
- غیرفعال‌سازی کارمند در هر درخواست سمت سرور بررسی می‌شود.

## ۷. نقش‌ها و مجوزها

جداول زیر منبع مرجع RBAC در CRM هستند:

- `crm.departments`
- `crm.roles`
- `crm.roles_permissions`
- `crm.staff_users`
- `crm.staff_users_role_ids`
- `crm.staff_users_permission_overrides`

ترکیب مجوزها در سرور انجام می‌شود. هیچ مجوزی از فرانت‌اند یا ادعای کاربر پذیرفته نمی‌شود. Data Scopeهای `own`، `department`، `assigned` و `all` نیز باید در Query/Repository سمت سرور اعمال شوند، نه فقط در UI.

## ۸. نشست‌ها و لغو دسترسی

- Supabase Auth مرجع نشست و Refresh Token است.
- جدول `crm.user_sessions` فقط فراداده ممیزی نشست را نگهداری می‌کند: شناسه نشست Supabase، کاربر، User-Agent، IP، زمان ایجاد/آخرین فعالیت/انقضا و زمان لغو.
- ستون‌های `token_hash`، `access_token` و `refresh_token` در schema CRM مجاز نیستند.
- خروج نشست جاری از CRM با Supabase Auth انجام می‌شود و کوکی مشترک پاک می‌شود.
- لغو نشست دیگران در نسخه فعلی CRM با `revoked_at` در PostgreSQL اعمال می‌شود و middleware CRM آن نشست را رد می‌کند؛ این اقدام به‌تنهایی نشست سایت را در Supabase سراسری باطل نمی‌کند.
- فهرست نشست‌ها و لغو دسترسی دیگران فقط با مجوز مدیریتی و از سمت سرور قابل انجام است.

## ۹. الزامات تست قبل از ادغام

- ورود مشتری سایت با روش فعلی همچنان کار کند.
- ورود مدیر سایت به CRM با همان حساب Supabase انجام شود.
- ورود کارمند با username و email هر دو به همان Auth identity برسد.
- عدم تطابق `auth_user_id` و هویت Supabase همیشه رد شود.
- کارمند غیرفعال با وجود نشست معتبر Supabase، 403 بگیرد.
- نقش فروشنده به ماژول مالی دسترسی نداشته باشد؛ نقش مالی بتواند عملیات مجاز خود را انجام دهد.
- Data Scope شخصی و دپارتمانی روی داده واقعی اعمال شود.
- Refresh Token در endpointهای CRM دریافت و نشست بدون ورود مجدد تمدید شود.
- Logout از CRM نشست مشترک را باطل کند و سایت نیز کاربر را خارج‌شده تشخیص دهد.
- کوکی قدیمی `sp_refresh; Path=/api/portal` پس از مهاجرت باقی نماند.
- هیچ توکن یا رمز در localStorage/sessionStorage، پاسخ API یا CRM database ذخیره نشود.
- setup-admin فقط حساب موجود `super_admin` سایت را بتواند به CRM متصل کند.
- دسترسی مستقیم به schema خصوصی CRM از نقش‌های عمومی/ناشناس ممکن نباشد.

## ۱۰. وضعیت اجرایی فعلی

پیاده‌سازی اولیه احراز هویت در شاخه توسعه انجام شده است، اما این به معنی آماده بودن CRM برای Production نیست:

- `crm/server/auth.ts` از Supabase Auth برای ورود، اعتبارسنجی، تغییر رمز و مدیریت حساب کارکنان استفاده می‌کند.
- اطلاعات کارکنان، نقش‌ها، دپارتمان‌ها، مجوزها، نشست‌های CRM، صف تأیید و ممیزی از جداول schema خصوصی `crm` خوانده/نوشته می‌شوند.
- `crm/src/services/crmApi.ts` دیگر Bearer token یا توکن حافظه‌ای ندارد؛ از کوکی‌های HttpOnly مشترک استفاده می‌کند.
- `crm/src/App.tsx` پس از بارگذاری صفحه نشست مشترک را از سرور بازیابی می‌کند.
- `server/db/supabaseAuth.ts` عملیات سمت سرور Supabase Auth را در اختیار CRM می‌گذارد و Refresh Cookie برای `/api` قابل ارسال است.
- `crm/server/db.ts` هنوز داده‌های عملیاتی مشتریان، استعلام‌ها، پیش‌فاکتورها، سفارش‌ها، مالی و لجستیک را از JSON می‌خواند/می‌نویسد.
- Migration هنوز فقط پیش‌نویس است؛ هیچ جدول CRM یا داده‌ای روی دیتابیس واقعی نصب یا تغییر داده نشده است.
- Build، TypeScript، CI و تست اتصال واقعی هنوز باید اجرا و تأیید شوند.

بنابراین کد احراز هویت در شاخه توسعه پیاده‌سازی شده، اما تا نصب کنترل‌شده schema، تست یکپارچه و انتقال داده‌های عملیاتی، CRM برای Production آماده نیست.
