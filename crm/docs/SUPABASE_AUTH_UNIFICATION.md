# یکپارچه‌سازی احراز هویت CRM با Supabase Auth

**وضعیت:** تصمیم معماری و مشخصات اجرایی؛ هنوز Cutover کد انجام نشده است.  
**مخزن:** `javanwebi/script`  
**شاخه پایه:** `feat/crm-monorepo-foundation-20261208`

## ۱. تصمیم قطعی معماری

- تنها مرجع اعتبارسنجی نام کاربری/رمز، بازیابی رمز، Access Token و Refresh Token، سرویس موجود Supabase Auth است.
- شناسه اصلی هر هویت، `auth.users.id` است.
- اطلاعات مشتریان سایت در `public.user_profiles` باقی می‌ماند.
- اطلاعات سازمانی کارکنان و مجوزهای CRM در schema خصوصی `crm` نگهداری می‌شود.
- هر رکورد `crm.staff_users` باید به‌وسیله `auth_user_id` به یک کاربر Supabase Auth متصل باشد.
- نقش‌ها و مجوزهای CRM با نقش‌های سایت یکی نیستند: Supabase هویت را تأیید می‌کند و CRM مجوزهای سازمانی، سقف اختیارات و Data Scope را اعمال می‌کند.
- CRM نباید رمز عبور، هش رمز مستقل، Access Token یا Refresh Token مستقل تولید یا ذخیره کند.
- دیتابیس CRM یک دیتابیس جدا نیست؛ schema خصوصی `crm` در همان PostgreSQL فعلی سایت است.

## ۲. اجزای فعلی و تغییر لازم

| جزء | وضعیت فعلی | وضعیت مقصد |
|---|---|---|
| `crm/server/auth.ts` | احراز هویت محلی، scrypt و نشست JSON | تأیید هویت با Supabase Auth و بارگذاری RBAC از PostgreSQL |
| `crm/server/security.ts` | ساخت توکن `sps_` و HMAC نشست | حذف استفاده از توکن نشست محلی؛ حفظ ابزارهای مستقل API key، HMAC وب‌هوک و SSRF |
| `crm/server/db.ts` | `JsonCrmRepository` | Repository تراکنشی PostgreSQL |
| `crm/src/services/crmApi.ts` | Bearer token در حافظه JavaScript | کوکی HttpOnly و `credentials: same-origin` |
| `crm/src/components/AuthGate.tsx` | راه‌اندازی مدیر محلی و ورود محلی | اتصال حساب مدیر موجود سایت و ورود از Supabase |
| `crm/database/migrations/0001_crm_relational_foundation.sql` | پیش‌نویس schema | staff identity با FK به `auth.users` و بدون password hash/token hash |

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

سایت اکنون از `sp_access` با مسیر `/` و `sp_refresh` با مسیر `/api/portal` استفاده می‌کند. کوکی Refresh با مسیر فعلی به endpointهای CRM در `/api/crm/*` ارسال نمی‌شود؛ بنابراین اشتراک نشست قبل از تغییر مسیر کوکی کامل نیست.

تغییر لازم در helper فعلی سایت:

- `sp_access`: همان `Path=/; HttpOnly; SameSite=Lax`
- `sp_refresh`: مسیر باید به `Path=/api` تغییر کند تا هم `/api/portal` و هم APIهای CRM آن را دریافت کنند.
- هنگام اولین صدور کوکی جدید، کوکی قدیمی `sp_refresh` با مسیر `/api/portal` نیز باید با `Max-Age=0` منقضی شود تا دو کوکی هم‌نام با مسیرهای متفاوت باقی نماند.
- در Production، هر دو کوکی باید `Secure` باشند.
- پاسخ‌های احراز هویت و اطلاعات خصوصی باید `Cache-Control: no-store` داشته باشند.

درخواست‌های CRM باید `credentials: 'same-origin'` داشته باشند. توکن در `localStorage`، `sessionStorage`، state React یا Header جاوااسکریپت قرار نمی‌گیرد. در صورت انقضای Access Token، سرور با Refresh Token موجود، نشست را تمدید و کوکی جدید را صادر می‌کند؛ در صورت شکست تمدید، پاسخ 401 و خروج امن انجام می‌شود.

از آنجا که نشست Cookie-based است، همه درخواست‌های تغییردهنده داده باید Origin/Host را با دامنه مجاز سایت بررسی کنند. `SameSite=Lax` به‌تنهایی جایگزین کنترل CSRF سمت سرور نیست.

## ۵. راه‌اندازی اولین مدیر CRM

مسیر فعلی setup-admin که هر بازدیدکننده‌ای می‌تواند در نبود کاربران CRM فراخوانی کند، نباید در نسخه نهایی باقی بماند.

راهکار مقصد:

1. فرم راه‌اندازی اولیه، حساب مدیر ارشد موجود سایت را می‌خواهد؛ حساب جدید موازی ایجاد نمی‌کند.
2. سرور رمز واردشده را مستقیماً به Supabase Auth می‌دهد.
3. پس از ورود موفق، سرور بررسی می‌کند شناسه کاربر در `public.user_profiles` دارای `role = 'super_admin'` و `status = 'active'` باشد.
4. فقط اگر جدول CRM هنوز مدیر اولیه ندارد، همان `auth_user_id` به‌عنوان مدیر ارشد CRM در `crm.staff_users` ثبت و به نقش `super_admin` متصل می‌شود.
5. اجرای مجدد Setup باید با 409 رد شود.
6. اگر مدیر ارشد معتبر سایت وجود ندارد، راه‌اندازی CRM متوقف می‌شود و باید ابتدا مسیر بازیابی مدیر سایت انجام شود؛ CRM نباید یک مدیر مستقل و بی‌ارتباط بسازد.

## ۶. ایجاد و مدیریت کارکنان

- ساخت حساب کارکنان فقط از endpoint احرازشده و دارای مجوز `staff:create` انجام می‌شود.
- ساخت Auth identity با Supabase Admin API و فقط در سرور، با `SUPABASE_SERVICE_ROLE_KEY` انجام می‌شود.
- Service Role Key هرگز به مرورگر یا پاسخ API برگردانده نمی‌شود.
- پس از ساخت Auth identity، رکورد `crm.staff_users` و نقش‌ها در تراکنش PostgreSQL ثبت می‌شوند.
- اگر درج پروفایل CRM شکست بخورد، ساخت Auth identity باید rollback جبرانی امن داشته باشد یا در صف جبران ثبت شود؛ حساب یتیم نباید بی‌صدا باقی بماند.
- رمز اولیه یا از مسیر دعوت/بازیابی Supabase تنظیم می‌شود یا به‌صورت موقت با الزام تغییر رمز؛ هیچ‌کدام در CRM ذخیره نمی‌شود.
- غیرفعال‌سازی کارمند باید در هر درخواست به‌صورت server-side کنترل شود، حتی اگر نشست Supabase هنوز معتبر باشد.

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
- لغو نشست باید از Supabase Auth انجام شود؛ صرفاً پر کردن `revoked_at` در یک جدول CRM، نشست Supabase را باطل نمی‌کند.
- فهرست نشست‌ها و لغو نشست‌های دیگران فقط با مجوز مدیریتی و از سمت سرور قابل انجام است.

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

این سند مشخصات مقصد است، نه ادعای تکمیل پیاده‌سازی. در حال حاضر هنوز:

- `crm/server/auth.ts` از JSON و scrypt استفاده می‌کند.
- `crm/server/db.ts` همچنان `data/crm-db.json` را می‌خواند/می‌نویسد.
- `crm/src/services/crmApi.ts` توکن Bearer حافظه‌ای می‌فرستد.
- helper سایت هنوز Refresh Cookie را با مسیر `/api/portal` صادر می‌کند.
- هیچ migration یا داده‌ای روی دیتابیس واقعی اجرا نشده است.

این موارد باید در پیاده‌سازی و تست‌های بعدی برطرف شوند. تا آن زمان این شاخه برای Production آماده نیست.
