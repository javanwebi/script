# مستند تحویل فنی، معماری و ممیزی عملیاتی CRM صنعت‌پیش / قطعه سرام (نسخه ۳.۰)

> **وضعیت این سند:** این فایل توصیف نسخه مستقل و قدیمی CRM است و نباید به‌عنوان وضعیت عملیاتی CRM داخل مخزن `script` تلقی شود. در شاخه فعلی، احراز هویت CRM در `crm/server/auth.ts` به Supabase Auth و جداول PostgreSQL در schema خصوصی `crm` متصل شده و فرانت‌اند از کوکی‌های HttpOnly مشترک استفاده می‌کند؛ اما `crm/server/db.ts` هنوز داده‌های عملیاتی را از JSON می‌خواند و می‌نویسد. معماری مقصد، یک دیتابیس Supabase مشترک با سایت و هویت واحد Supabase Auth است. تا پایان مهاجرت و عبور تست‌ها، هیچ‌یک از قابلیت‌های جدول‌های زیر را نباید «متصل به PostgreSQL» یا آماده Production اعلام کرد. مرجع وضعیت مهاجرت: `crm/database/README.md` و `crm/docs/SUPABASE_AUTH_UNIFICATION.md`.

**تاریخ بروزرسانی:** ۱۴۰۵/۰۹/۱۶ (2026-12-07)  
**پشته فنی:** React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Express 4 + ذخیره‌سازی اتمی JSON (`data/crm-db.json` با اسکیمای سازگار با PostgreSQL/Supabase)  
**دامنه عملیاتی:** پنل یکپارچه مدیریت ارتباط با مشتری، فروش حضوری و آنلاین (`sanatpish.com`)، استعلام، پیش‌فاکتور، سفارش، فاکتور نهایی، مالی/اعتبار/چک، انبار و تأمین، ارسال، مرجوعی بدون حذف، اتوماسیون فروش، پروفایل صنعتی/فورزا و مدیریت پرسنل با دسترسی نقش‌محور (RBAC).

---

## ۱. ماتریس ممیزی صادقانه ماژول‌ها (۴ وضعیت رسمی)

| ماژول / قابلیت | وضعیت واقعی | توضیح و شواهد تست |
|---|---|---|
| ورود، راه‌اندازی اولیه ادمین، نشست‌ها و RBAC نه‌نقشه | **عملیاتی و تست‌شده** | قفل تک‌بار راه‌اندازی اولیه، هشینگ scrypt، محدودیت ۵ خطای ورود (HTTP 429)، لغو نشست و کنترل دسترسی سمت سرور (HTTP 403) در تست خودکار تأیید شد. |
| میزکار من (My Workspace) و تاییدیه‌های مدیریتی | **عملیاتی و تست‌شده** | تفکیک KPI پیش‌فاکتور، فروش قطعی، وصولی و مطالبات، به‌همراه کارتابل تایید تخفیف و حد اعتباری. |
| مدیریت مشتریان (Customer 360)، آدرس‌ها و ادغام تکراری | **عملیاتی و تست‌شده** | ثبت مشتری حضوری بدون نیاز به سایت، کشف خودکار رکورد تکراری با موبایل/شناسه ملی و ادغام ایمن همراه با انتقال رویدادها و ثبت لاگ. |
| صندوق استعلام چندکاناله (تلفنی، حضوری، واتساپ، سایت) | **عملیاتی و تست‌شده** | جلوگیری از ثبت تکراری با `dedupeKey` و تبدیل مستقیم به پیش‌فاکتور یا معامله. |
| ثبت فروش سریع حضوری (Quick Sale) | **عملیاتی و تست‌شده** | جلوگیری از قیمت صفر (400)، بررسی برابری جمع پرداخت ترکیبی (400) و ایجاد خودکار درخواست تایید مدیر هنگام عبور از سقف تخفیف (HTTP 202). |
| پیش‌فاکتور رسمی قطعه سرام، نسخه‌بندی و تبدیل تومان/ریال | **عملیاتی و تست‌شده** | بدون مهر به‌صورت پیش‌فرض، مالیات ۱۰٪ قابل کنترل، تبدیل دقیق تومان↔ریال، قفل ویرایش قیمت پس از تایید (409) و جلوگیری از سفارش تکراری (409). |
| مدیریت سفارش‌ها، تأمین انبار و ارسال (جزئی و کامل) | **عملیاتی و تست‌شده** | همگام‌سازی کسری تأمین روی سفارش، ثبت ارسال جزئی/کامل با تاریخ درخواستی/توافقی/تحویل واقعی. |
| مالی، اعتبارسنجی، پرداخت ترکیبی، چک و فاکتور نهایی | **عملیاتی و تست‌شده** | پرداخت با وضعیت اولیه `pending`، تایید صرفاً توسط نقش مالی (403 برای فروشنده)، جلوگیری از صدور فاکتور نهایی تکراری (409) و پشتیبانی از مهر اختیاری فاکتور نهایی. |
| لغو، مرجوعی بدون حذف و تعدیل پورسانت | **عملیاتی و تست‌شده** | حفظ کامل سفارش و فاکتور اصلی، ابطال خودکار پورسانت پرداخت‌نشده و علامت‌گذاری فاکتور با `needs_revision`. |
| فعالیت‌های پایدار، اتوماسیون فروش و اهداف/پورسانت | **عملیاتی و تست‌شده** | ذخیره فعالیت‌ها روی سرور، اجرای تکرارپذیر بدون ایجاد کار تکراری در اجرای دوم (`executedCount === 0`) و محاسبه پورسانت. |
| پروفایل صنعتی (کارخانه، ماشین‌آلات، قطعات و رکورد فورزا) | **پیاده‌سازی شده ولی نیازمند بررسی بیشتر** | CRUD کامل در CRM عملیاتی است؛ ساختار ردیف‌های ماشین‌آلات و اتصال خودکار به کدهای فنی انبار در فاز بهره‌برداری نیاز به بازبینی میدانی تیم فنی دارد. |
| گزارش‌ها، تحلیل‌های هوشمند و نمودارها | **پیاده‌سازی شده ولی نیازمند بررسی بیشتر** | تفکیک فروش قطعی از پیش‌فاکتور و پیام «داده ناکافی» پیاده‌سازی شده است؛ با ورود داده‌های واقعی چندماهه، آستانه‌های هشدار باید کالیبره شوند. |
| جستجوی کاتالوگ و لیست قیمت با مقیاس بالا (۱۰٬۰۰۰ کالا) | **عملیاتی و تست‌شده** | اندپوینت صفحه‌بندی‌شده `/api/crm/catalog/search` روی ۱۰٬۰۰۰ رکورد واقعی در **۹ میلی‌ثانیه** پاسخ دقیق برگرداند. |
| پشتیبان‌گیری و بازیابی JSON + نوشتن اتمی و همزمان | **عملیاتی و تست‌شده** | ۱۰ نوشتن همزمان با موفقیت، پشتیبان‌گیری خودکار پیش از مهاجرت اسکیمای v3.0 و بازیابی امن با محافظت مسیر فایل. |
| اتصال زنده OAuth2 و همگام‌سازی دوطرفه با `sanatpish.com` | **آماده اتصال به سرویس خارجی** | کلاینت `server/sanatpishClient.ts`، Polling با بازیابی قطعی و وب‌هوک‌های ورودی با امضای HMAC و پنجره ۵ دقیقه‌ای آماده و تست‌شده هستند؛ اتصال به محیط واقعی منوط به تنظیم کلیدها و پیاده‌سازی مسیرهای مفقود سمت سایت است. |
| پنل پیامک واقعی (SMS Gateway) | **آماده اتصال به سرویس خارجی** | ارسال پیامک در CRM صادقانه با وضعیت `queued` ذخیره می‌شود تا پس از اتصال به وب‌سرویس پیامکی (مانند کاوه‌نگار یا ملی‌پیامک) ارسال واقعی انجام شود. |
| درگاه پرداخت آنلاین (Payment Gateway) | **آماده اتصال به سرویس خارجی** | قرارداد وب‌هوک تایید پرداخت و ساختار ثبت تراکنش آماده است؛ هیچ تایید پرداخت جعلی بدون تایید دستی مالی یا درگاه واقعی انجام نمی‌شود. |
| اتصال زنده نرم‌افزار حسابداری (ارسال سند و همگام‌سازی مانده) | **آماده اتصال به سرویس خارجی** | تنظیمات مپینگ فیلدها و صف آماده ارسال (`ready_for_accounting`) پیاده‌سازی شده؛ صدور فاکتور در CRM جایگزین سند رسمی حسابداری نمی‌شود تا زمانی که API حسابداری متصل گردد. |
| دریافت خودکار خطاها و سرویس‌های فورزا (FORZA Webhook) | **آماده اتصال به سرویس خارجی** | اندپوینت `/api/v1/websites/sanatpish/events/forza` آماده است؛ نیازمند ارسال رویداد از سمت سرویس/سایت فورزا است. |
| اعلان پوش مرورگر / اپلیکیشن موبایل و ارسال واقعی ایمیل SMTP | **ناقص و نیازمند تکمیل** | اعلان‌های درون‌برنامه‌ای در CRM کامل و پایدار هستند؛ ارسال ایمیل SMTP و پوش نوتیفیکیشن خارج از مرورگر در فاز بعدی قابل افزودن است. |

---

## ۲. معماری سیستم و سازماندهی فایل‌ها

### لایه سرور (`server.ts` و `server/*`)
- `server.ts`: نقطه ورود Express روی پورت `3000`، میزبانی باندل تولیدی یا میدلور Vite در حالت توسعه، مسدودسازی کامل دسترسی مستقیم HTTP به `/data`، احراز هویت اجباری روی مسیرهای داخلی `/api/crm/*` و `/api/didar/*`، و مدیریت وب‌هوک‌های ورودی `sanatpish.com`.
- `server/security.ts`: هشینگ رمز عبور (`scrypt` + `timingSafeEqual`)، هشینگ نشست‌ها با HMAC، امضا و راستی‌آزمایی وب‌هوک‌ها (`sha256=...`)، جلوگیری از SSRF، قفل مسیر فایل (`resolveSafeChildPath`) و محدودکننده نرخ ورود/API.
- `server/schemaV3.ts`: تعریف کامل مدل‌های نسخه ۳.۰، دپارتمان‌های پیش‌فرض، ۹ نقش سازمانی با حدود اختیارات تجاری و ۶ قانون اتوماسیون فروش.
- `server/db.ts`: مخزن JSON اتمی (`JsonCrmRepository`) با کش حافظه، نوشتن موقت + `renameSync`، مهاجرت خودکار از نسخه‌های قبلی همراه با بکاپ پیش از مهاجرت، بازیابی خودکار از آخرین بکاپ سالم در صورت خرابی JSON، صف سریال‌سازی نوشتن (`runExclusive`) و ابزار تبدیل ارز (`convertCurrencyAmount`).
- `server/auth.ts`: مدیریت راه‌اندازی اولیه ادمین، ورود/خروج، تغییر رمز عبور، مدیریت نشست‌های فعال، نقش‌ها، دپارتمان‌ها، درخواست‌های تایید مدیر و گزارش ممیزی امنیتی (`auditLogs`).
- `server/routes/operationsRoutes.ts`: صندوق استعلام، فروش سریع حضوری، نسخه‌بندی و تبدیل ارز پیش‌فاکتور، تبدیل به سفارش، کشف و ادغام مخاطبین تکراری، آدرس‌ها و افراد مرتبط.
- `server/routes/financeSupplyRoutes.ts`: نمای مالی، پرداخت‌های تک‌روشی و ترکیبی، تایید مالی، چک‌ها/اقساط، بررسی و رزرو اعتبار، صدور فاکتور نهایی، درخواست تأمین انبار، ارسال جزئی/کامل و مرجوعی بدون حذف.
- `server/routes/crmModulesRoutes.ts`: فعالیت‌های پایدار، اعلان‌ها، تیکت پشتیبانی، صف صادقانه پیامک، موتور اتوماسیون فروش تکرارپذیر، اهداف و پورسانت، پروفایل صنعتی/فورزا، تحلیل هوشمند، جستجوی صفحه‌بندی‌شده کاتالوگ، تنظیمات سیستم و بکاپ/بازیابی.
- `server/sanatpishClient.ts`: کلاینت OAuth2 و همگام‌سازی دوره‌ای ۱۵ ثانیه‌ای با `sanatpish.com` (بدون تغییر تخریبی).

### لایه رابط کاربری (`src/*`)
- احراز هویت با توکن Bearer **صرفاً در حافظه (`src/services/crmApi.ts`)** بدون ذخیره در `localStorage` یا `sessionStorage`.
- `src/components/AuthGate.tsx`: تشخیص خودکار نیاز به تعریف مدیر اولیه یا نمایش صفحه ورود.
- جداسازی کد (Code Splitting) در `src/App.tsx` با `React.lazy` و `Suspense` و تقسیم باندل در `vite.config.ts` و بارگذاری تنبل کتابخانه `xlsx` در `src/utils/excel.ts`.

---

## ۳. مرجع کامل APIهای داخلی

تمامی مسیرهای `/api/crm/*` نیازمند هدر `Authorization: Bearer <session_token>` هستند.

### احراز هویت و پرسنل
- `GET /api/auth/status` — بررسی وضعیت راه‌اندازی اولیه (`requiresSetup`).
- `POST /api/auth/setup-admin` — تعریف ادمین اولیه (فقط یک‌بار مجاز؛ پس از ثبت یا تنظیم `CRM_ADMIN_INITIAL_PASSWORD` قفل می‌شود).
- `POST /api/auth/login` — ورود با نام کاربری/ایمیل و رمز عبور (محدودیت ۵ خطای متوالی و قفل ۱۵ دقیقه‌ای با کد `429`).
- `GET /api/auth/me` | `POST /api/auth/logout` | `POST /api/auth/change-password`
- `GET /api/auth/sessions` | `DELETE /api/auth/sessions/:id`
- `GET/POST/PATCH /api/crm/staff/users`, `GET/POST/PATCH /api/crm/staff/roles`, `GET/POST /api/crm/staff/departments`
- `GET /api/crm/approvals` | `POST /api/crm/approvals/:id/decide`
- `GET /api/crm/audit-logs`

### مشتریان، استعلام، فروش سریع، پیش‌فاکتور و سفارش
- `GET /api/crm/bootstrap` — دریافت داده‌های اولیه متناسب با نقش و محدوده داده کاربر (`own` / `department` / `all`).
- `GET /api/crm/contacts/duplicates` | `POST /api/crm/contacts/merge`
- `GET/POST/DELETE /api/crm/contacts/:id/addresses` | `GET/POST/DELETE /api/crm/contacts/:id/related-persons`
- `GET/POST/PATCH /api/crm/inquiries` | `POST /api/crm/inquiries/:id/convert`
- `POST /api/crm/quick-sale` — ثبت فروش سریع حضوری (در صورت عبور از حد اختیار تجاری پاسخ `202` با درخواست تایید برمی‌گرداند).
- `POST /api/crm/proformas/:id/revise` | `POST /api/crm/proformas/:id/convert-currency` | `POST /api/crm/proformas/:id/expire` | `POST /api/crm/proformas/:id/convert-to-order`
- `GET/PATCH /api/crm/orders`

### مالی، اعتبار، فاکتور نهایی، انبار، ارسال و مرجوعی
- `GET /api/crm/finance/overview`
- `GET/POST /api/crm/finance/payments` | `POST /api/crm/finance/payments/:id/verify`
- `GET/POST/PATCH /api/crm/finance/cheques`
- `POST /api/crm/finance/credit-check` | `POST /api/crm/finance/credit-reservations`
- `POST /api/crm/orders/:id/issue-final-invoice`
- `GET/POST/PATCH /api/crm/supply`
- `GET/POST/PATCH /api/crm/shipments`
- `GET/POST/PATCH /api/crm/returns`

### فعالیت، پیامک، اتوماسیون، اهداف، صنعتی، کاتالوگ و بکاپ
- `GET/POST/PATCH/DELETE /api/crm/activities`
- `GET /api/crm/notifications` | `POST /api/crm/notifications/read-all`
- `GET/POST/PATCH /api/crm/tickets`
- `POST /api/crm/sms/send` (ثبت صادقانه در صف `queued`)
- `GET/PATCH /api/crm/automations` | `POST /api/crm/automations/run`
- `GET/POST /api/crm/goals` | `GET /api/crm/commissions` | `POST /api/crm/commissions/calculate` | `PATCH /api/crm/commissions/:id`
- `GET/POST/PATCH /api/crm/industrial/factories` | `GET/POST/PATCH /api/crm/industrial/forza`
- `GET /api/crm/insights`
- `GET /api/crm/catalog/search?q=&page=&limit=&category=`
- `GET/PATCH /api/crm/system-settings`
- `GET/POST /api/crm/backups` | `POST /api/crm/backups/restore`

---

## ۴. قراردادهای اتصال خارجی (External Integration Contracts)

### الف) وب‌هوک‌های ورودی از `sanatpish.com`
مسیرها:
- `POST /api/v1/websites/sanatpish/events/customer-decision`
- `POST /api/v1/websites/sanatpish/events/cart-checkout`
- `POST /api/v1/websites/sanatpish/events/payment`
- `POST /api/v1/websites/sanatpish/events/forza`
- `POST /api/v1/websites/sanatpish/events/support`

الزامات امنیتی اجباری:
1. هدر `x-sanatpish-webhook-signature` (یا `x-webhook-signature`) با فرمت `sha256=<HMAC_SHA256_HEX(rawBody, secret)>` **یا** کلید API معتبر در `x-api-key`.
2. هدر `x-webhook-timestamp` (یا `x-sanatpish-timestamp`) با تلورانس حداکثر ۵ دقیقه برای مقابله با Replay Attack.
3. شناسه یکتای `eventId` (یا هدر `x-webhook-event-id`) برای جلوگیری از اجرای تکراری (Idempotency).

### ب) قراردادهای آماده اتصال (در فاز اتصال به سرویس‌های واقعی)
- **حسابداری:** مسیرهای `pullPricesPath`, `pullCustomerBalancePath`, `pushCustomerPath`, `pushInvoicePath` در `accountingConfig` تعریف شده و فاکتورها با وضعیت `ready_for_accounting` منتظر تایید و ارسال هستند.
- **درگاه پرداخت آنلاین:** پس از تایید بانک در سایت، وب‌هوک `events/payment` با `paymentReference`, `paidAmount`, `orderId/proformaId` فراخوانی می‌شود.
- **پنل پیامک:** Worker خارجی رکوردهای `smsMessages` با وضعیت `queued` را خوانده و پس از ارسال واقعی وضعیت را به `sent`/`delivered`/`failed` بروزرسانی می‌کند.

---

## ۵. ماشین‌های وضعیت (State Machines)

- **استعلام (`inquiries`):** `new` → `assigned` → `pricing` → `quoted` → `converted` | `closed_lost`
- **پیش‌فاکتور (`proformas`):** `draft` / `inquiry_new` → `sent` → `customer_approved` / `needs_revision` / `expired` → `final_invoice_issued`
- **سفارش (`orders`):**
  - وضعیت کلی: `confirmed` → `in_progress` → `completed` | `cancelled`
  - وضعیت مالی: `unpaid` → `partial` → `paid` | `credit_approved`
  - وضعیت تأمین: `pending` → `checking` → `shortage` / `ready`
  - وضعیت ارسال: `not_shipped` → `partially_shipped` → `delivered` | `delayed`
- **پرداخت (`payments`):** `pending` → `approved` | `rejected`
- **مرجوعی (`returns`):** `open` → `inspecting` → `approved` → `completed` | `rejected` (بدون حذف سند فروش اصلی)
- **فاکتور نهایی (`finalInvoices`):** `draft` → `ready_for_accounting` → `posted_to_accounting` | `needs_revision`

---

## ۶. ماتریس مالکیت داده (Source of Truth)

| دامنه داده | منبع مرجع (Source of Truth) | نقش CRM |
|---|---|---|
| اطلاعات مشتری حضوری، سابقه پیگیری، استعلام، پیش‌فاکتور، سفارش، فعالیت، تیکت و RBAC | **CRM** | مالک اصلی و مرجع ویرایش |
| ثبت‌نام آنلاین، سبد خرید سایت، وضعیت نمایش پنل مشتری | **وب‌سایت `sanatpish.com`** | همگام‌سازی دوطرفه بدون بازنویسی مخرب |
| سند قطعی حسابداری، مانده حساب رسمی، موجودی رسمی انبار و سند برگشتی مالیاتی | **نرم‌افزار حسابداری** | ثبت وضعیت موقت (`crm_unverified` / `ready_for_accounting`) تا اتصال رسمی |
| تایید تراکنش بانکی آنلاین | **درگاه پرداخت / واحد مالی** | ثبت `pending` تا تایید نقش مالی یا وب‌هوک معتبر |

---

## ۷. اسکیمای پایگاه داده JSON v3.0 و مسیر مهاجرت به Supabase / PostgreSQL

فایل `data/crm-db.json` با `schemaVersion: "3.0.0"` و `supabaseCompatible: true` طراحی شده است. تمامی شناسه‌ها رشته‌ای یکتا (UUID-based)، زمان‌ها ISO 8601 و جداول مستقل هستند:
`contacts`, `customerAddresses`, `customerRelatedPersons`, `customerMergeLogs`, `customerEvents`, `inquiries`, `deals`, `proformas`, `proformaVersions`, `orders`, `finalInvoices`, `payments`, `cheques`, `creditReservations`, `supplyRequests`, `shipments`, `returns`, `activities`, `notifications`, `supportTickets`, `smsMessages`, `automationRules`, `automationRuns`, `salesGoals`, `commissionRules`, `commissionRecords`, `factories`, `forzaRecords`, `departments`, `roles`, `users`, `userSessions`, `approvalRequests`, `auditLogs`, `priceLists`, `priceListItems`, `systemSettings`.

برای انتقال آینده به PostgreSQL/Supabase، کافی است پیاده‌سازی رابط `JsonCrmRepository` در `server/db.ts` به کوئری‌های SQL/Drizzle با همان نام جداول و کلیدهای خارجی (`contact_id`, `order_id`, `proforma_id`, `user_id`) متصل شود؛ لایه روت‌ها و فرانت‌اند بدون تغییر باقی می‌مانند.

---

## ۸. گزارش بهینه‌سازی باندل و کارایی

| شاخص | قبل از بهینه‌سازی | پس از بهینه‌سازی | نتیجه |
|---|---|---|---|
| حجم باندل اصلی ورودی (`index.js`) | ~۱٬۵۷۵ کیلوبایت | **۹۱.۰۶ کیلوبایت** (gzip: ۱۹.۲۷ kB) | کاهش ۹۴٪ باندل اولیه |
| بارگذاری کتابخانه Excel (`xlsx`) | درون باندل اصلی | چانک تنبل مجزا (`429.52 kB`) فقط هنگام ایمپورت/اکسپورت | حذف از زمان بارگذاری صفحه اول |
| هشدارهای حجم چانک Vite (`>500 kB`) | خطا/هشدار متعدد | **۰ هشدار** (بدون دستکاری سقف هشدار) | کاملاً استاندارد |
| جستجوی صفحه‌بندی‌شده روی ۱۰٬۰۰۰ کالا | کل کاتالوگ در کلاینت | جستجوی سمت سرور در **۹ میلی‌ثانیه** | آماده مقیاس صنعتی |

---

## ۹. خلاصه نتایج تست خودکار (`scripts/verify-crm.ts`)

تست یکپارچه روی سرور زنده اجرا شد و **۱۱ از ۱۱ سناریو (۱۰۰٪)** با موفقیت کامل پاس شد:
1. سلامت سرور، مسدودی `/data/crm-db.json` و اجبار احراز هویت (401) — **PASS**
2. راه‌اندازی اولیه ادمین، قفل تکرار، لغو نشست و محدودیت نرخ ورود (429) — **PASS**
3. تفکیک دسترسی نقش کارشناس فروش حضوری (403 روی مالی/پرسنل و محدودسازی bootstrap) — **PASS**
4. ثبت مشتری حضوری، کشف تکراری با موبایل و ادغام ایمن همراه با انتقال رویدادها — **PASS**
5. فروش سریع حضوری، مسدودی قیمت صفر (400)، جمع ترکیبی نادرست (400) و ایجاد تاییدیه مدیر (202) — **PASS**
6. تبدیل تومان↔ریال، قفل قیمت پیش‌فاکتور تاییدشده (409)، نسخه‌بندی و جلوگیری از سفارش تکراری (409) — **PASS**
7. حذف تکرار استعلام (`dedupeKey`)، رد Replay وب‌هوک قدیمی (401)، تایید HMAC و جلوگیری از تکرار رویداد — **PASS**
8. بررسی اعتبار، پرداخت ترکیبی `pending`، تایید صرفاً توسط مالی و جلوگیری از فاکتور نهایی تکراری (409) — **PASS**
9. همگام‌سازی کسری تأمین، ارسال جزئی، مرجوعی بدون حذف، ابطال پورسانت و علامت‌گذاری `needs_revision` — **PASS**
10. پایداری فعالیت‌ها، صف صادقانه پیامک (`queued`)، اتوماسیون بدون تکرار و تفکیک فروش قطعی در تحلیل — **PASS**
11. ۱۰ نوشتن همزمان، بکاپ/بازیابی و جستجوی واقعی ۱۰٬۰۰۰ کالا در ۹ میلی‌ثانیه — **PASS**

---

## ۱۰. راهنمای اجرا و استقرار اولیه

1. متغیرهای محیطی را بر اساس `.env.example` تنظیم کنید (به‌ویژه `CRM_SESSION_SECRET` و در صورت نیاز `CRM_ADMIN_INITIAL_PASSWORD`).
2. نصب وابستگی‌ها: `npm install`
3. اجرای محیط توسعه: `npm run dev` (سرور روی پورت `3000`).
4. ساخت نسخه تولیدی: `npm run build` و اجرا با `npm start`.
5. اجرای تست خودکار یکپارچه: `npx tsx scripts/verify-crm.ts` (به‌صورت خودکار از دیتابیس نسخه پشتیبان گرفته و پس از اتمام تست بازیابی می‌کند).
6. **نکته امنیتی مهم پیش از اشتراک‌گذاری یا استقرار:** در اولین ورود به سامانه، حساب مدیر ارشد را ایجاد کنید یا مقدار `CRM_ADMIN_INITIAL_PASSWORD` را در تنظیمات محرمانه محیط (Secrets) قرار دهید.
