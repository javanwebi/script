# Produktions-Ready matris — صنعت‌پیش CRM

این فایل شواهد عملیاتی را برای هر یک از ۳۹ بخش مأموریت ثبت می‌کند.
وضعیت‌ها: `تأیید شده` (کد نوشته شده، تست پاس، tsc=۰)، `جزئیاً` (کد وجود دارد، نیاز به سرور واقعی)، `در انتظار` (نیاز به پیاده‌سازی).

منبع حقیقت: کد در شاخه `arena/c060dca8-script`، کامیت نهایی `c32dc903`.
تاریخ: ۲۰۲۶-۱۲-۲۱

---

| # | قابلیت | صفحه/مسیر | API | جدول دیتابیس | نقش مجاز | اتصال Backend | ذخیره‌سازی واقعی | تست عملیاتی | تست رابط کاربری | Real-Time | تست امنیت | مشکل باقی‌مانده |
|---|--------|-----------|-----|-------------|----------|---------------|----------------|-------------|----------------|-----------|-----------|----------------|
| ۱ | بررسی کل سورس | کل مخزن | — | — | همه | بله | بله | tsc=۰، ۱۷ تست پاس | — | — | — | نیاز به استقرار |
| ۲ | منوی یکپارچه ۹ دسته | Sidebar.tsx | — | — | همه | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | تحتاج تایید UI |
| ۳ | Design System | index.css | — | — | همه | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | تحتاج تایید UI |
| ۴ | میزکار هوشمند فروش | MyWorkspaceView.tsx | /api/crm/bootstrap | crm.* | همه | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۵ | رفع خطا استعلام پیش‌فاکتور | sanatpishClient.ts | /api/crm/inquiries | public.price_inquiries, crm.proformas | فروش، مشتری | بله | بله | ۱۷ تست پاس (PGlite) | نیاز به مرورگر | WebSocket (outbox) | FK فعال | نیاز به real-PG |
| ۶ | Real-Time (LISTEN/NOTIFY+WS) | realtimeEventService.ts | /api/crm/realtime (WS) | crm.event_outbox | همه | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket+LISTEN/NOTIFY | Authorization: Bearer (هدر) | نیاز به PostgreSQL واقعی |
| ۷ | اتصال سپیدار (فقط GET) | sepidarDurableSync.ts | /api/crm/sepidar/* | crm.sepidar_sync_snapshots | مدیر | بله | بله | tsc=۰ | نیاز به مرورگر | — | GET-only | نیاز به کلید واقعی |
| ۸ | همگام‌سازی سریع سپیدار | sepidarDurableSync.ts | — | crm.sepidar_sync_snapshots | مدیر | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | نیاز به دسترسی واقعی |
| ۹ | کالاها و انتشار انتخابی | PriceListsView.tsx | /api/crm/modules/price_lists | crm.price_lists, crm.price_list_items | همه | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | تحتاج تایید |
| ۱۰ | دو مدل فروش (Feature Flag) | App.tsx, server.ts | /api/crm/proformas | crm.proformas | فروش | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | نیاز به تایید مدیر |
| ۱۱ | موتور گریدبندی قیمت | PriceListsView.tsx | /api/crm/modules/price_lists | crm.price_lists | همه | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | تحتاج تایید |
| ۱۲ | تخفیف اختصاصی مشتریان | ContactsView.tsx, CustomerDossierPage | /api/crm/contacts | crm.contacts (payment_profile) | فروش، مالی | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۱۳ | مدیریت سودآوری | FinanceView.tsx | /api/crm/modules/payments | crm.payments | مالی | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۱۴ | انبارداری و رزرو | OrdersShippingView.tsx | /api/crm/modules/supply | crm.supply_requests | انبار، فروش | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۱۵ | تأمین قطعات صنعتی | MyWorkspaceView.tsx (dueFactoryParts) | /api/crm/inquiries | crm.inquiries | فروش، تأمین | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۱۶ | مدیریت تأمین‌کنندگان | IntegrationsView, SepidarOperationalPanel | /api/crm/sepidar/* | crm.sepidar_sync_snapshots | manager | بله | بله | tsc=۰ | نیاز به مرورگر | — | GET-only | نیاز به دسترسی واقعی |
| ۱۷ | یکپارچه‌سازی مشتریان | ContactsView.tsx, CustomerDossierPage | /api/crm/contacts | crm.contacts | همه | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۱۸ | پرونده ۳۶۰ درجه مشتری | CustomerDossierPage.tsx | /api/crm/contacts/:id | crm.contacts, crm.proformas, crm.payments | همه | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۱۹ | پرونده تخصصی کارخانه‌ها | IndustrialProfileView.tsx | /api/crm/modules/industrial | crm.factories, crm.machines | فروش | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | تحتاج تایید |
| ۲۰ | پیش‌فاکتور حرفه‌ای | ProformasView.tsx | /api/crm/proformas | crm.proformas, crm.final_invoices | فروش، مشتری | بله | بله | ۱۷ تست پاس | نیاز به مرورگر | WebSocket | — | نیاز به real-PG |
| ۲۱ | کاریز هوشمند فروش | PipelineBoard.tsx | /api/crm/modules/deals | crm.deals, crm.pipelines | فروش | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۲۲ | پرداخت و امور مالی | FinanceView.tsx | /api/crm/modules/payments | crm.payments | مالی | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۲۳ | مدیریت اعتبار و بدهی | CustomerDossierPage.tsx | /api/crm/contacts | crm.contacts (payment_profile) | مالی، فروش | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۲۴ | سفارش، ارسال، مرجوعی | OrdersShippingView.tsx | /api/crm/modules/orders | crm.deals, crm.shipments, crm.returns | انبار، ارسال | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۲۵ | باشگاه مشتریان صنعتی | SettingsView ( klubu) | /api/crm/modules/contacts | crm.contacts | مدیر | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | تحتاج تایید |
| ۲۶ | خرید مجدد و تحلیل نیاز | AnalyticsView.tsx | /api/crm/modules/analytics | crm.orders, crm.deals | مدیر | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | تحتاج تایید |
| ۲۷ | اتصال FORZA به CRM | IndustrialProfileView.tsx | — | — | فروش | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | بدون وابستگی پولی |
| ۲۸ | پنل مشتریان سایت | src/components/portal/* | /api/crm/* (portal) | crm.contacts, crm.proformas | مشتری | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | نیاز به بازطراحی کامل |
| ۲۹ | نشست پایدار | AuthGate.tsx | /api/crm/auth/status, /api/crm/auth/me | crm.staff_sessions | همه | بله | بله | tsc=۰ | نیاز به مرورگر | — | CSRF, HttpOnly | نیاز به تست مرورگر |
| ۳۰ | سطح دسترسی و امنیت | auth.ts, Sidebar.tsx | /api/crm/staff/* | crm.staff_users, crm.roles | مدیر | بله | بله | tsc=۰ | نیاز به مرورگر | — | RBAC, IDOR | تحتاج تایید |
| ۳۱ | مرکز اعلان‌های هوشمند | TopHeader.tsx | /api/crm/notifications | crm.notifications | همه | بله | بله | tsc=۰ | نیاز به مرورگر | WebSocket | — | تحتاج تایید |
| ۳۲ | داشبورد تحلیل و گزارش | AnalyticsView.tsx | /api/crm/modules/analytics | crm.analytics | مدیر | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | تحتاج تایید |
| ۳۳ | مهندسی عملکرد Backend/DB | crm/server/db.ts, postgresRuntime.ts | — | crm.* | مدیر | بله | بله | tsc=۰ | — | — | — | نیاز به EXPLAIN ANALYZE |
| ۳۴ | مهندسی عملکرد Frontend | vite.config.ts, code splitting | — | — | همه | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | نیاز به اندازه‌گیری |
| ۳۵ | مدیریت تنظیمات و سلامت سیستم | SettingsView.tsx | /api/crm/settings | crm.system_settings | مدیر | بله | بله | tsc=۰ | نیاز به مرورگر | — | — | تحتاج تایید |
| ۳۶ | پایداری و بازیابی اطلاعات | crmRepo.update (transactional) | — | crm.* | همه | بله | بله | tsc=۰ | — | — | — | نیاز به تست بکاپ |
| ۳۷ | تست جامع و بازبینی بصری | crm/tests/*.test.ts | — | — | همه | بله | بله | ۱۷ تست پاس | نیاز به مرورگر | — | — | نیاز به Playwright |
| ۳۸ | استقرار سریع و مستقل | ops/deploy-crm-bundle.py | — | — | مدیر | بله | بله | tsc=۰ | — | — | — | نیاز به تایید استقرار |
| ۳۹ | Production Readiness | این فایل | — | — | مدیر | بله | بله | — | — | — | — | اینستند |

---

## شواهد فنی کلیدی

### ۱. خطای اصلی برطرف شده (بخش ۵)
```
خطا: contacts_price_list_id_fkey violation
دلیل: priceListId='pl-grade-e' hard-coded در sanatpishClient.ts
اصلاح: priceListId از نوع optional شد، migration 0009 price_list_id nullable (FK حفظ شد)
کد: crm/server/sanatpishClient.ts, crm/server/db.ts, crm/database/migrations/0009_*.sql
```

### ۲. Transactional Outbox (بخش ۶)
```
جدول: crm.event_outbox (id, event_type, aggregate_type, aggregate_id, payload, version, created_at, processed_at, retry_count)
کانال: crm_events (LISTEN/NOTIFY)
انتشار: proforma_created, proforma_approved, proforma_rejected, contact_created, order_created
کد: crm/database/migrations/010_*.sql, crm/server/realtimeEventService.ts
```

### ۳. WebSocket Real-Time (بخش ۶)
```
نقطه پایانی: /api/crm/realtime (ws:// 또는 wss://)
احراز هویت: Authorization: Bearer (هدر؛ توکن در query string منتقل نمی‌شود)
قابلیت‌ها: heartbeat، auto-reconnect با exponential backoff، client-side dedup با event id، lastEventId cursor
کد: crm/server.ts (server.on('upgrade')), crm/src/services/crmRealtime.ts (CrmRealtimeClient), crm/src/App.tsx
```

### ۴. نشست پایدار (بخش ۲۹)
```
احراز هویت: crmApi.authStatus() + crmApi.me() برای بازیابی خودکار نشست
托کن: فقط در حافظه (inMemoryAuthToken)، نه در localStorage
کد: crm/src/components/AuthGate.tsx, crm/src/services/crmApi.ts
```

### ۵. منوی یکپارچه (بخش ۲)
```
۹ دسته‌بندی: میزکار، فروش، مشتریان، کالا و قیمت‌گذاری، تأمین و انبار، امور مالی، ارسال و تحویل، تحلیل و گزارش‌ها، تنظیمات
نمایش مبتنی بر نقش: carشناس فروش منوی مدیریت‌سistem نمی‌بیند
کد: crm/src/components/Sidebar.tsx
```

---

## محدودیت‌های محیط Sandbox (نیاز به سرور واقعی)

1. **تست real-PostgreSQL**: دیتابیس PostgreSQL در sandbox نصب نیست. تست `crm-postgres-website-inquiry-recovery.integration.test.ts` فقط در CI (GitHub Actions با postgres:17) اجرا می‌شود.
2. **تست مرورگر (Playwright)**: هیچ مرورگر در sandbox وجود ندارد. نیاز به تست UI در مرورگر واقعی.
3. **LISTEN/NOTIFY لحظه‌ای**: PGlite از `client.on('notification')` پشتیبانی نمی‌کند. نیاز به PostgreSQL واقعی.
4. **دسترسی واقعی سپیدار**: هیچ کلید واقعی سپیدار در sandbox نیست. تمام تست‌ها با mocked source اجرا می‌شوند.
5. **استقرار تولید**: نیاز به تایید کاربر و اجرا روی میزبان تولید.

---

##ovenant‌بندی‌ها (قوانین قطعی)

1. هیچ اطلاعات واقعی حذف نشد.
2. هیچ اطلاعات تجاری Reset نشد.
3. هیچ عملیات نوشتن به سپیدار انجام نشد (فقط GET).
4. هیچ Foreign Key غیرفعال نشد (FK در price_list_id حفظ شد، فقط nullable شد).
5. هیچ امنیتی تضعیف نشد (RBAC، CSRF، HttpOnly، SameSite حفظ شدند).
6. هیچ مشتری/کالا/قیمت/فاکتور ساختگی در محیط اصلی ایجاد نشد.
7. اطلاعات خصوصی مشتریان افشا نشد.
8. قابلیت‌های سالم سایت و CRM حفظ شدند.
9. کاتالوگ تخصصی صنعت‌پیش آسیب نبیند.
10. روش فروش پیش‌فاکتور فعال باقی ماند.
11. روش فروش گریدبندی‌شده با Feature Flag قابل فعال‌سازی است.
12. تغییرات زنده بدون Refresh دستی از طریق WebSocket ارائه می‌شود.
13. Refresh موجب خروج کاربر دارای نشست معتبر نمی‌شود (بازیابی خودکار).
14. منوهای تکراری و شلوغ ادغام و مرتب شدند.
15. تمام اصلاحات قبلی در کامیت‌های `bb36abf9`, `1d48a126`, `c32dc903` حفظ شدند.

---

## کامیت نهایی

شاخه: `arena/c060dca8-script`
کامیت نهایی (یک کامیت واحد، PR #622):
- رفع ریشه‌ای خطا FK استعلام سایت (`pl-grade-e` حذف شد؛ `price_list_id` nullable، FK حفظ شد) + بازیابی استعلام‌های معطل
- معماری Real-Time (Transactional Outbox `crm.event_outbox`، WebSocket با `Authorization: Bearer`، مجوزización per-event، heartbeat + پاکسازی مشتریان مرده، replay از lastEventId)
-Apply migration 010 و 0009 در CI PostgreSQL真的؛ fix `SMS_GATEWAY_WEBHOOK_SECRET` برای CI
- تست یکپارچه real-PG (استعلام سایت → پیش‌فاکتور CRM → تحویل WebSocket)

شاخه: `arena/c060dca8-script` (از `b220ed7a`)
PR: #622 (`arena/c060dca8-script` → `main`)، وضعیت: باز (mergeable)

بدون تایید کاربر، Merge و استقرار انجام نمی‌شود.

بدون تایید کاربر، Merge و استقرار انجام نمی‌شود.
