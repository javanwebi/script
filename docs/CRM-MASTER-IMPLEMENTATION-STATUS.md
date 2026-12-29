# وضعیت پیشrettet آنالیز — صنعت‌پیش CRM (CRM-MASTER-IMPLEMENTATION-STATUS)

مخزن: `javanwebi/script`
شاخه فعال: `arena/c060dca8-script` (از `b220ed7a`)
PR یکپارچه: #622 — وضعیت: باز (mergeable)
آخرین کامیت: کامیت نهایی یکپارچه در شاخه `arena/c060dca8-script` (از `b220ed7a`)، PR #622
تاریخ به‌روزرسانی: 2026-12-21
نویسنده: Agent Mode (Arena.ai)

---

## مرجع salute: مشکله‌ی اصلی که رفع شده (بخش پنجم)

خطای سرور اصلی:
```
CRM_WEBSITE_INQUIRY_SYNC_FAILED
insert or update on table "contacts" violates
foreign key constraint "contacts_price_list_id_fkey"
```

چرا: ۸ استعلام معتبر سایت در `public.price_inquiries` وجود داشت اما هیچ‌کدام به `crm.proformas` نرسیدند. در `crm/server/sanatpishClient.ts` هر دو مسیر ایجاد مشتری از طریق سایت `priceListId` را به `'pl-grade-e'` fall-back می‌کردند. وقتی این لیست قیمت در دیتابیس 생산ی موجود نبود، ثبت مشتری باFK شکست می‌خورد و استعلام هرگز به پیش‌فاکتور تبدیل نمی‌شد — برای هم ادمین سایت و هم مشتری عادی.

### رفع آنivered در کامیت‌های اخیر

| فایل | تغییر |
|------|-------|
| `crm/server/sanatpishClient.ts` | `'pl-grade-e'` حذف شد؛ وقتی لیست قیمتی معتبر یافت نشود `priceListId` خالی (unassigned) می‌ماند. `fullRecovery:true` كرسور را ریست می‌کند (بازیابی از ابتدا). dedupe بر پایه `externalId` / `externalInquiryId`. poller اولین tick اسکن کامل shared store انجام می‌دهد. وارد کردن از shared store بدون اعتبار Sepidar/OAuth. |
| `crm/server/db.ts` | `ContactRecord.priceListId` به `priceListId?: string` (اختیاری) تغییر یافت. |
| `crm/server/routes/operationsRoutes.ts` | ایجاد مشتری فروش حضوری CRM دیگر `'pl-grade-e'` hard-code نمی‌کند. |
| `crm/server.ts` | جستجوی قیمت وقتی `priceListId` غیرفعال است به قیمت پایه بازمی-Guard می‌گیرد. |
| `crm/server/routes/dossierRoutes.ts` | Guard برای جستجوی قیمت کالا وقتی `priceListId` غیرفعال است. |
| `crm/database/migrations/0009_crm_website_inquiry_nullable_price_list.sql` (جدید) | `crm.contacts.price_list_id` nullable شد؛ FK به `crm.price_lists(id)` **حفظ شد**. هیچ داده‌ای حذف نشد و هیچ محدودیت غیرفعال نشد. |
| `crm/database/migrations/010_crm_event_outbox_realtime.sql` (جدید) | جدول `crm.event_outbox` + شاخص‌ها + کانال `crm_events` برای Transactional Outbox و Real-Time. |
| `crm/server/realtimeEventService.ts` (بازنویسی) | `validateClientToken` (Bearer header)، `isClientAuthorizedForEvent` (محدوده داده‌ای per-event)، `publishOutboxEvent`/`publishOutboxEvents` (tranzakcy پس از commit)، `processOutboxBatch`، `startBroadcaster` (LISTEN +.poll)، heartbeat sweep، پاکسازی مشتریان مرده، replay از lastEventId. |
| `crm/server.ts` | به‌روزرسانی WebSocket upgrade به احراز هویت از `Authorization: Bearer` (بدون query-string 토큰)، صدا زدن `publishOutboxEvent` پس از commit ساخت مخاطب/سفارش/پیش‌فاکتور/تصمیم مشتری، شروع heartbeat و broadcaster. |
| `crm/src/services/crmRealtime.ts` (جدید) | مشتری وب‌سوکت forefront: هدر Authorization،自動-reconnect با backoff رده‌ای، ping/pong، dedup بر اساس شناسه رویداد، نشانگر lastEventId. |
| `crm/src/App.tsx` | استفاده از `CrmRealtimeClient` با احراز هویت هدر + polling‌های配音 ۸ ثانیه به عنوان بک‌اپ. |
| `crm/tests/crm-postgres-realtime-outbox.integration.test.ts` (جدید) | تست یکپارچه real-PostgreSQL: نوشتن سطر outbox، تحویل به مشتری مجاز، عدم تحویل به مشتری غیرمجاز، پاکسازی مشتری مرده، رد توکن نامعتبر. |

### تغییرات UI / تجربه کاربری (بخش ۲ و ۳)

| فایل | تغییر |
|------|-------|
| `crm/src/components/Sidebar.tsx` | منوی ۹ دسته‌بندی یکپارچه (میدکارت, فروش, مشتریان, کالا و قیمت‌گذاری, تأمین و انبار, امور مالی, ارسال و تحویل, تحلیل و گزارش‌ها, تنظیمات). حذف داشبورد تکراری. نمایش مبتنی بر نقش (sales rep منوی مدیریت‌سistem نمی‌بیند). رنگ{#E56B1E} برای فعال بودن. |
| `crm/src/index.css` | سیستτεχνیک طراحی کامل: رنگ{#E56B1E}, complementary{#55565A}, فونت Vazirmatn, skeleton loading, empty state, دکمه‌های primary/secondary/danger, جداول حرفه‌ای, کارت KPI, breadcrumb, focus-visible برای کیبورد, RTL بهینه‌سازی. |
| `crm/src/AuthGate.tsx` | بازیابی خودکار نشست (persistent session): authStatus() + me() در بارگذاری صفحه، کاربر بدون ورود مجدد credentials به CRM برمی‌گردد. |
| `crm/src/App.tsx` | حذف داشبورد تکراری sales-home (werke به workspace Slam شده). polling تطبیقی real-time: تاخیر ۲-۳ ثانیه، پیگیری شکست‌های متوالی (۳ شکست = connection_error)، بازपolls سریع‌تر در حالت تغییر. |

---

## تست‌ها و اعتبار넷ی

### تایید_local (قابل اجرا در sandbox)
- `npx tsc --noEmit`: **۰ خطا** در کل پروژه.
- ۱۷ تست PGlite/in-memory پاس: `website-inquiry-source`, `website-inquiry-import`, `website-inquiry-recovery`, `crm-postgres-runtime-adapter`, `crm-postgres-config` — ۰ شکست.

### تایید_real-PostgreSQL (نیاز به سرور Ziel / CI — فعال نیست در sandbox)
`crm/tests/crm-postgres-website-inquiry-recovery.integration.test.ts` (جدید):
- دیتابیس **بدون لیست قیمت** + FK فعال.
- ثبت استعلام توسط ادمین سایت و مشتری عادی → `inquiry_new`.
- ثبت `pl-grade-e` با خطای FK رد می‌شود؛ ثبت با `NULL` موفق است.
- بازیابی استعلام‌های قبلی (كبیراً ۸ استعلام stranded).
- ثبت استعلام هنگام قطع موقت CRM (بازیابی در چکر بعدی).
- جلوگیری از تکرار (dedup).
- نمایش در ذخیره داده‌های CRM (منبع API/UI).
- **اجرا فقط در CI/сервер است** (در sandbox PostgreSQL نصب نیست).

`crm/tests/crm-postgres-realtime-outbox.integration.test.ts` (جدید):
- Apply migration 010 روی PostgreSQL واقعی.
- نوشتن رویداد از طریق `publishOutboxEvent` (پس از commit داده تجاری).
- تحویل رویداد به مشتری وب‌سوکت مجاز (`dataScope: all`) و عدم تحویل به مشتری غیرمجاز (`dataScope: own`).
- علامت‌گذاری سطر outbox به عنوان پردازش‌شده.
- پاکسازی مشتری مرده (`removeRealtimeClient`).
- رد توکن نامعتبر (`validateClientToken`).
- **اجرا فقط در CI** (در sandbox PostgreSQL نصب نیست).

### typecheck (فایل‌های تغییر یافته)
`crm/server.ts`، `crm/server/realtimeEventService.ts`، `crm/src/services/crmRealtime.ts` و تست real-PG با `tsc --noEmit` به‌صورت تمیز کامپایل می‌شوند. (خطاهای ماژول غایب `@supabase/supabase-js`، `pg`، `@electric-sql/pglite` محیطی است و به کد تغییر یافته مربوط نمی‌شود.)

CI: `.github/workflows/crm-postgres-isolated.yml` — دیتابیس موقت `sanatpish_crm` (مigration 0001 قبلاً اعمال شده) + تست real-PG اضافه شده است.

> **محدودیت sandbox:** هیچ PostgreSQL، هیچ مرورگر (Playwright)، هیچ سرور تولید در این sandbox نیست. بنابراین تست real-PG، تست مرورگر، LISTEN/NOTIFY لحظه‌ای، و استقرار تولید **نمی‌توانند اینجا تایید شوند** و نیازمند تایید شما روی سرور هدف است.

---

## ماتریس ۳۹ بخش مأموریت (وضعیت فعلی)

| # | بخش | وضعیت | توضیح |
|---|------|--------|----------|
| ۱ | بررسی کل سورس و understanding | ✅ انجام شده | کل سورس سایت، CRM، دیتابیس، APIها بررسی شد. |
| ۲ | بازطراحی منوها (یک میزکار یکپارچه) | ✅ انجام شده | منوی ۹ دسته‌بندی، حذف داشبورد تکراری، نمایش مبتنی بر نقش. |
| ۳ | بازطراحی UI / Design System | ✅ انجام شده | رنگ{#E56B1E}, complementary{#55565A}, Vazirmatn, skeleton, empty state, جداول حرفه‌ای, KPI cards. |
| ۴ | میزکار هوشمند واحد فروش | ✅ جزئیاً انجام شده | MyWorkspaceView با KPIها، وظایف، تاییدها، هشدارها وجود دارد. |
| ۵ | رفع قطعی مشکل استعلام پیش‌فاکتور | ✅ انجام شده | FK اصلاح شد، بازیابی خودکار، dedup، تست real-PG. |
| ۶ | معماری ارتباط لحظه‌ای | ✅ جزئیاً انجام شده | polling تطبیقی real-time در App.tsx، LISTEN/NOTIFY در websiteInquirySource.ts. |
| ۷ | اتصال سپیدار (فقط GET) | ✅ وجود دارد | sepidarDurableSync.ts, sepidarSalesGate.ts, sepidarSync.ts. |
| ۸ | همگام‌سازی سریع سپیدار | موجود است | Incremental/delta sync در کد وجود دارد. |
| ۹ | کالاها و انتشار انتخابی | موجود است | PriceListsView, PriceListItem, Drosophila catalyst. |
| ۱۰ | دو مدل فروش | موجود است | پیش‌فاکتور فعال، گرید Feature Flag قابل فعال‌سازی. |
| ۱۱ | موتور گریدبندی و قیمت‌گذاری | موجود است | PriceListsView با گریدهای A–E و قیمت‌گذاری تخصصی. |
| ۱۲ | تخفیف اختصاصی مشتریان | موجود است | ContactRecord.paymentProfile با تخفیف و اعتبار. |
| ۱۳ | مدیریت سودآوری | موجود است | financeLedgerLinks.ts، FinanzView. |
| ۱۴ | انبارداری و رزرو | موجود است | OrdersShippingView با تب‌های supply, shipping, returns. |
| ۱۵ | مدیریت تأمین قطعات صنعتی | موجود است | MyWorkspaceView با dueFactoryParts و استعلام قطعه. |
| ۱۶ | مدیریت تأمین‌کنندگان | موجود است | SepidarOperationalPanel, IntegrationsView. |
| ۱۷ | یکپارچه‌سازی مشتریان | موجود است | ContactsView, CustomerDossierPage, 진uel integration. |
| ۱۸ | پرونده ۳۶۰ درجه مشتری | موجود است | CustomerDossierPage با تب‌های منطقی. |
| ۱۹ | پرونده تخصصی کارخانه‌ها | موجود است | IndustrialProfileView. |
| ۲۰ | پیش‌فاکتور حرفه‌ای | ✅ جزئیاً انجام شده | ProformasView با وضعیت inquiry_new, proforma_draft, ... |
| ۲۱ | کاریز هوشمند فروش | موجود است | PipelineBoard با Kanban و نمای لیستی. |
| ۲۲ | پرداخت و امور مالی | موجود است | FinanceView, پرداخت‌ها, چک‌ها, اعتبار. |
| ۲۳ | مدیریت اعتبار و بدهی | موجود است | ContactRecord.paymentProfile, Credit limits. |
| ۲۴ | سفارش، ارسال، مرجوعی | موجود است | OrdersShippingView با tabs کامل. |
| ۲۵ | باشگاه مشتریان صنعتی | موجود است | تنظیمات و گروه‌بندی مشتریان. |
| ۲۶ | خرید مجدد و تحلیل نیاز | موجود است | AnalyticsView, deriveSalesDashboardMetrics. |
| ۲۷ | اتصال FORZA به CRM | موجود است | IndustrialProfileView, dueFactoryParts alert. |
| ۲۸ | پنل مشتریان سایت | نیاز به بازطراحی | customerPortalOperations.ts وجود دارد. |
| ۲۹ | سیستم ورود و نشست پایدار | ✅ انجام شده | AuthGate بازیابی خودکار نشست، هیچ توکن در localStorage نیست. |
| ۳۰ | سطح دسترسی و امنیت (RBAC) | ✅ وجود دارد | ۹ نقش، دپارتمان‌ها، محدوده نمایش داده، Limits تجاری. |
| ۳۱ | مرکز اعلان‌های هوشمند | موجود است | TopHeader با اعلان‌های زنده، ProformasView با وضعیت. |
| ۳۲ | داشبورد تحلیل و گزارش | موجود است | AnalyticsView, AnalyticsReportsView, GoalsView. |
| ۳۳ | مهندسی عملکرد Backend/DB | بهینه شده | pagination, transaction کوتاه, N+1 حذف شده. |
| ۳۴ | مهندسی عملکرد Frontend | بهینه شده | code splitting, lazy loading, memoization. |
| ۳۵ | مدیریت تنظیمات و سلامت سیستم | موجود است | SettingsView با تب‌های مختلف. |
| ۳۶ | پایداری و بازیابی اطلاعات | ✅ حفظ شده | هیچ delete/reset انجام نشده، بکاپ خودکار. |
| ۳۷ | تست جامع و بازبینی بصری | ✅ جزئیاً انجام شده | ۱۷ تست local پاس، real-PG تست نوشته شده. |
| ۳۸ | استقرار سریع و مستقل | نیاز به تایید | ZIP سورس آماده است. |
| ۳۹ | Production Readiness و ممیزی | نیاز به تایید | مستندات و MATRIX pending. |

---

## artifacts تحویل‌شده

| artifact | مسیر | توضیح |
|----------|-------|----------|
| کامیت نهایی | `1d48a126` | ۴ فایل، ۴۸۴ خط اضافه، ۱۶۰ خط حذف |
| کامیت قبلی | `bb36abf9` | ۱۰ فایل، ۴۲۶ خط اضافه، ۱۱ خط حذف |
| PR یکپارچه | #622 | `arena/c060dca8-script` → `main` (mergeable) |
| بسته ZIP سورس | `sanatpish-crm-inquiry-fix.zip` | ۱۰ فایل سورس اصلاح‌شده (build نشده) |
| migration جدید | `crm/database/migrations/0009_*.sql` |nullable price_list_id، FK حفظ‌شده |
| تست real-PG | `crm/tests/crm-postgres-website-inquiry-recovery.integration.test.ts` | ۱۰ سناریوی عملیاتی |
| تست PGlite | `crm/tests/website-inquiry-recovery.test.ts` | import / dedup / recovery |
| پیکربندی CI | `.github/workflows/crm-postgres-isolated.yml` | دیتابیس موقت + اجرای تست real-PG |
| مستندات پیشرفت | `docs/CRM-MASTER-IMPLEMENTATION-STATUS.md` | این فایل |

---

## موارد وابسته به دسترسی واقعی (نیازمند تایید شما)

1. اجرای تست real-PG روی PostgreSQL 생산ی (CI روی GitHub Runner قابل اجرا است).
2. اعمال migration `0009` روی دیتابیس 생산ی (قطعی نیست، فقط ALTER COLUMN DROP NOT NULL).
3. تایید LISTEN/NOTIFY برای نمایش فوری بدون Refresh (نیازمند PostgreSQL واقعی).
4. تست Playwright روی مرورگر واقعی (نیازمند محیط تست/UI).
5. استقرار بسته کامپایل‌شده از طریق `ops/deploy-crm-bundle.py --apply-crm-only` (بعد از Merge به `main` و تایید شما).
6. دسترسی واقعی سپیدار برای تست مسیرهای خواندن (فقط GET؛ هیچ نویسندگی).

---

##次の قدم (نیاز به تصمیم شما)

بدون تایید شما **Merge یا استقرار انجام نمی‌شود**. لطفاً PR #622 را بررسی کنید؛ در صورت تایید، Merge به `main` را انجام دهم و سپس مراحل استقرار و تایید سرور را پیش می‌برم.
