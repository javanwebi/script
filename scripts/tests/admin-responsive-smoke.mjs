import { chromium } from 'playwright';

const viewports = [390, 1440];
const currentModules = [
  'داشبورد و گزارش‌ها',
  'اطلاعیه‌ها',
  'مدیریت محتوا',
  'کاتالوگ و کالاها',
  'ورود گروهی کالا',
  'مشتریان ما',
  'تنظیمات و امنیت',
  'کاربران و دسترسی‌ها',
  'حساب‌های انبارداری',
];
const retiredSalesModules = [
  'سفارش‌ها و لجستیک',
  'استعلام و پیش‌فاکتور',
  'مشتریان و CRM',
  'اعتبار و قیمت‌ها',
  'نمایندگی‌ها',
];

const problems = [];

for (const width of viewports) {
  let fullCatalogRequests = 0;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({
    viewport: { width, height: 850 },
    deviceScaleFactor: 1,
  });

  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    if (path === '/api/portal') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, revision: 1, admin: true, user: null, values: {} }),
      });
    }

    if (path === '/api/runtime') {
      if (route.request().method() !== 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, version: 1 }),
        });
      }
      const includeProducts = url.searchParams.get('includeProducts') !== '0';
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          database: true,
          userId: null,
          values: {},
          versions: {},
          productsIncluded: includeProducts,
          products: [],
        }),
      });
    }

    if (path === '/api/admin/catalog') {
      if (route.request().method() === 'GET') fullCatalogRequests++;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, database: true, admin: true, productsIncluded: true, products: [] }),
      });
    }

    if (path === '/api/admin/reports') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          period: '30',
          currency: 'IRT',
          overview: { order_count: 0, revenue: '0', avg_order: '0' },
          topProducts: [],
          topCustomers: [],
          topAgencies: [],
          trend: [],
          categories: [],
        }),
      });
    }

    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: '{"success":false}',
    });
  });

  page.on('pageerror', error => {
    if (!error.message.includes('تنظیمات سایت از دیتابیس دریافت نشده است')) {
      problems.push(width + ': ' + error.message);
    }
  });

  await page.goto('http://127.0.0.1:4173/admin', {
    waitUntil: 'domcontentloaded',
    timeout: 20000,
  });

  const nav = page.getByRole('navigation', { name: 'بخش‌های پنل مدیریت' });
  await nav.waitFor({ state: 'attached', timeout: 15000 });

  const openMenu = page.getByRole('button', { name: 'باز کردن منوی مدیریت' });
  const closeMenu = page.getByRole('button', { name: 'بستن منوی مدیریت' });

  if (width < 768) {
    await openMenu.click();
    await nav.waitFor({ state: 'visible', timeout: 5000 });
  } else {
    await nav.waitFor({ state: 'visible', timeout: 5000 });
  }

  const crmLink = nav.getByRole('link', { name: 'ورود به CRM' });
  if (await crmLink.count() !== 1) {
    problems.push(width + ': expected one CRM workspace link in the admin sidebar');
  } else if (await crmLink.getAttribute('href') !== '/crm/') {
    problems.push(width + ': CRM workspace link must target /crm/');
  }

  for (const title of retiredSalesModules) {
    const count = await nav.getByRole('button', { name: new RegExp(title) }).count();
    if (count !== 0) problems.push(width + ': retired sales module remains in admin: ' + title);
  }

  if (width < 768) {
    const quickNav = page.getByRole('navigation', { name: 'دسترسی سریع موبایل' });
    if (await quickNav.getByRole('link', { name: 'CRM' }).count() !== 1) {
      problems.push(width + ': mobile quick navigation must expose the CRM link');
    }
    if (await quickNav.getByRole('button', { name: 'همه بخش‌ها' }).count() !== 1) {
      problems.push(width + ': mobile quick navigation must expose all sections');
    }
    await closeMenu.click();
    await page.waitForTimeout(350);
  }

  for (const title of currentModules) {
    try {
      if (width < 768) {
        await openMenu.click();
        await nav.waitFor({ state: 'visible', timeout: 5000 });
      }

      const fullCatalogResponse = title === 'کاتالوگ و کالاها'
        ? page.waitForResponse(response => {
            const url = new URL(response.url());
            return url.pathname === '/api/admin/catalog'
              && response.request().method() === 'GET'
              && response.ok();
          }, { timeout: 10000 })
        : null;

      await nav.getByRole('button', { name: new RegExp(title) }).click({ timeout: 7000 });
      if (fullCatalogResponse) await fullCatalogResponse;

      await page.waitForTimeout(width < 768 ? 350 : 120);

      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 12)) {
        problems.push(width + ': horizontal overflow in ' + title);
      }
    } catch (error) {
      problems.push(width + ': ' + title + ': ' + String(error?.message || error).slice(0, 180));
    }
  }

  if (fullCatalogRequests !== 1) {
    problems.push(width + ': expected one on-demand full catalogue request, got ' + fullCatalogRequests);
  }

  await page.screenshot({ path: '/tmp/admin-' + width + '.png', fullPage: true });
  await browser.close();
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Current admin modules and CRM navigation passed responsive smoke on desktop and mobile.');
}
