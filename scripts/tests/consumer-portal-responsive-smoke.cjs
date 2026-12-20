/* Responsive visual smoke uses a synthetic retail session, never production customer data. */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { mkdirSync } = require("node:fs");
const out = process.env.SCREENSHOT_DIR || "/tmp";
const base = process.env.PREVIEW_URL || "http://127.0.0.1:4173";
const customer = {
  id: "ui-smoke-retail",
  fullName: "مشتری نمونه",
  firstName: "مشتری",
  lastName: "نمونه",
  companyName: "حساب آزمایشی",
  username: "sample-ui-test",
  phone: "09000000000",
  role: "retail",
  approvedB2B: false,
  onboardingCompleted: true,
  addresses: [],
  totalPurchases: 0,
  totalOrdersAmount: 0,
};

const sampleInquiries = Array.from({ length: 5 }, (_, i) => ({
  id: `qa-inquiry-${i}`, inquiryNumber: `INQ-0b7b8e4f-8c00-4dfa-9cc0-0bbe777559b${i}`,
  customerId: customer.id, status: "pending", createdAt: "2026-12-19T10:00:00Z",
  requestedQty: i + 1, items: [{ productCode: `QA-BELT-${i}`, productName: "تسمه صنعتی آزمایشی", quantity: i + 1, unit: "عدد" }],
}));

async function assertInquiryCards(page, width) {
  const panel = page.locator(".portal-quote-list");
  await panel.waitFor({ timeout: 30000 });
  const cards = panel.locator(".portal-quote-card");
  assert.equal(await cards.count(), 5, "five populated inquiry cards must render");
  const layout = await panel.evaluate(el => ({
    display: getComputedStyle(el).display,
    width: el.getBoundingClientRect().width,
    cards: [...el.children].map(card => {
      const b = card.getBoundingClientRect();
      return { top: b.top, bottom: b.bottom, width: b.width, display: getComputedStyle(card).display,
        overflow: card.scrollWidth - card.clientWidth };
    }),
  }));
  assert.equal(layout.display, "grid");
  for (let i = 0; i < layout.cards.length; i++) {
    const card = layout.cards[i];
    assert.equal(card.display, "block", "legacy flex rule must not affect card");
    assert.ok(card.width >= layout.width - 3 && card.overflow <= 3,
      `card should occupy one whole row at ${width}px: ${JSON.stringify(card)}`);
    if (i) assert.ok(card.top >= layout.cards[i-1].bottom + 4, "inquiry cards must stack vertically");
  }
  await cards.first().locator("summary").click();
  await cards.first().locator(".customer-purchase-journey").waitFor({ state: "visible" });
  await cards.first().getByText(/QA-BELT-\d/).waitFor({ state: "visible" });
  await cards.first().locator("summary").click();
  assert.ok(!(await cards.first().locator(".customer-purchase-journey").isVisible()), "details should collapse");
}
(async () => {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [360, 390, 768, 1280, 1440, 1920]) {
      const page = await browser.newPage({
        viewport: { width, height: width < 768 ? 800 : 960 },
        reducedMotion: "reduce",
        locale: "fa-IR",
      });
      await page.route("**/api/portal", async route => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, user: customer, admin: false, revision: 1, userId: customer.id, values: { atlas_admin_inquiries_v1: sampleInquiries } }),
        });
      });
      await page.goto(base + "/consumer-dashboard", { waitUntil: "domcontentloaded" });
      await page.locator(".customer-portal.consumer-premium").waitFor({ timeout: 30000 });
      await page.locator(".consumer-shortcuts").waitFor();
      // Real image must load in the account header: avoid a visually blank brand
      // even when the source tests and TypeScript both pass.
      // Mobile and tablet use the top brand; desktop uses the sidebar brand.
      const brandSelector = width < 1024
        ? ".portal-top-brand .portal-official-logo"
        : ".portal-brand .portal-official-logo";
      await page.locator(brandSelector).waitFor({ state: "visible" });
      await page.waitForFunction((selector) => {
        const image = document.querySelector(selector);
        return image && image.complete && image.naturalWidth > 0;
      }, brandSelector, { timeout: 30000 });
      assert.equal(await page.locator(brandSelector).count(), 1,
        "visible customer header must render exactly one official corporate brand image");

      assert.equal(await page.locator(".consumer-overview-extra .portal-club").count(),0,
        "collapsed overview reports must not render the club until requested");
      await page.screenshot({ path: `${out}/consumer-portal-${width}.png`, fullPage: true });

      const scroll = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        page: document.documentElement.scrollWidth,
      }));
      if (scroll.page > scroll.viewport + 3) {
        const offenders = await page.evaluate(() =>
          [...document.querySelectorAll("body *")].map(el => {
            const b = el.getBoundingClientRect();
            return { tag: el.tagName, className: typeof el.className === "string" ? el.className.slice(0, 110) : "",
              left: Math.round(b.left), right: Math.round(b.right), width: Math.round(b.width) };
          }).filter(b => b.left < -3 || b.right > document.documentElement.clientWidth + 3)
            .slice(0, 25));
        console.error("OVERFLOW DIAGNOSTICS", width, JSON.stringify(offenders));
      }
      assert.ok(scroll.page <= scroll.viewport + 3,
        `horizontal overflow at ${width}px: ${JSON.stringify(scroll)}`);

      const bottomNav = page.locator(".consumer-premium .portal-mobile-nav");
      const sidebar = page.locator(".consumer-premium .portal-sidebar");
      if (width < 1024) {
        assert.equal(await bottomNav.locator("button").count(), 5, "consumer bottom navigation must have five actions");
        assert.ok(await bottomNav.isVisible(), "mobile navigation should be visible");
        assert.ok(!(await sidebar.isVisible()), "desktop sidebar should be hidden on mobile");
        await bottomNav.locator("button").nth(1).click();
        await page.locator("h1").filter({ hasText: "سفارش‌های من" }).waitFor();
        await assertInquiryCards(page, width);
        const ordersPanel = page.locator(".consumer-orders-section");
        await ordersPanel.waitFor();
        assert.equal(await ordersPanel.locator(".consumer-summary-duo").count(), 0, "retail orders must not show redundant summary tiles");
        const bounds = await ordersPanel.boundingBox();
        assert.ok(bounds && bounds.x >= -3 && bounds.x + bounds.width <= width + 3,
          "retail orders clipped outside mobile viewport: " + JSON.stringify({ width, bounds }));
        const summary = ordersPanel.getByText("همه سفارش‌ها", { exact: true });
        const statusFilter = ordersPanel.getByRole("combobox", { name: /فیلتر وضعیت سفارش‌ها/ });
        assert.ok(await summary.isVisible() || await statusFilter.isVisible(), "retail order overview must show the all-orders state");

        await bottomNav.locator("button").last().click();
        await page.locator("dialog[open]").waitFor();
        await page.locator("dialog[open]").getByRole("button", { name: /آدرس‌ها و اطلاعات تحویل/ }).click();
        await page.getByRole("heading", { name: "آدرس‌ها و اطلاعات تحویل" }).waitFor();
      } else {
        assert.ok(await sidebar.isVisible(), "desktop must show its section sidebar");
        assert.ok(!(await bottomNav.isVisible()), "desktop should not show the mobile dock");
        await sidebar.getByRole("button", { name: "سفارش‌های من", exact: false }).click();
        await assertInquiryCards(page, width);
      }
      if (width === 390 || width === 1440) {
        const screens = [
          { id: "orders", label: "سفارش‌های من", title: "سفارش‌های من" },
          { id: "quick_buy", label: "ثبت سفارش سریع", title: "خرید سریع قطعات" },
          { id: "club_rewards", label: "باشگاه مشتریان", title: "باشگاه مشتریان" },
          { id: "saved_products", label: "محصولات نشان‌شده", title: "محصولات نشان‌شده" },
          { id: "purchase_list", label: "لیست خرید چندکدی", title: "لیست خرید چندکدی" },
          { id: "receipts", label: "فاکتورها و رسیدها", title: "فاکتورها و رسیدها" },
          { id: "addresses", label: "آدرس‌ها و اطلاعات تحویل", title: "آدرس‌ها و اطلاعات تحویل" },
        ];
        for (const screen of screens) {
          if (width < 1024) {
            await bottomNav.locator("button").last().click();
            await page.locator("dialog[open]").getByRole("button", { name: screen.label, exact: false }).click();
          } else {
            await sidebar.getByRole("button", { name: screen.label, exact: false }).click();
          }
          await page.locator(".portal-heading h1").waitFor();
          const panelSelectors = {
            orders: ".consumer-orders-section", quick_buy: ".consumer-quickbuy-panel",
            club_rewards: ".consumer-club-page", saved_products: ".consumer-saved-reference",
            purchase_list: ".consumer-multicode-panel", receipts: ".consumer-invoices-panel",
            addresses: ".consumer-address-panel",
          };
          // The secondary portal panels are lazy-loaded, so wait for their real UI.
          await page.locator(panelSelectors[screen.id]).waitFor({ timeout: 30000 });
          if (screen.id === "orders") await assertInquiryCards(page, width);
          const title = await page.locator(".portal-heading h1").textContent();
          assert.equal(title?.trim(), screen.title, `incorrect page title for ${screen.id}`);
          const bounds = await page.evaluate(() => ({
            viewport: document.documentElement.clientWidth,
            page: document.documentElement.scrollWidth,
          }));
          assert.ok(bounds.page <= bounds.viewport + 3,
            `horizontal overflow at ${width}px in ${screen.id}: ${JSON.stringify(bounds)}`);
          await page.screenshot({ path: `${out}/consumer-portal-${width}-${screen.id}.png`, fullPage: true });
          if (screen.id === "quick_buy") {
            const input = page.locator(".consumer-search-field input");
            await input.fill("UNIT-DOES-NOT-EXIST-999999");
            await page.locator(".consumer-quickbuy-panel[aria-busy='false']").waitFor();
            await page.getByText("کالایی با این جستجو پیدا نشد").waitFor();
            await input.fill("");
            await page.locator(".consumer-quickbuy-panel[aria-busy='false']").waitFor();
          }
          if (screen.id === "purchase_list") {
            await page.locator("#portal-bulk-input").fill("UNIT-NONEXISTENT-999, 2");
            await page.getByRole("button", {name: /بررسی لیست خرید/}).click();
            await page.locator(".consumer-bulk-results").waitFor();
          }
          console.log(`PASS consumer page ${screen.id} at ${width}px`);
        }
        await page.getByRole("button", { name: /افزودن آدرس جدید/ }).click();
        await page.getByRole("heading", { name: "ثبت آدرس جدید" }).waitFor();
        await page.locator(".consumer-address-fields input").first().fill("آدرس آزمایشی");
      }
      console.log(`PASS consumer portal ${width}px, no horizontal overflow; screenshot saved`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => {
  const message = `${error?.name || 'Error'}: ${error?.message || error}`
    .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/:/g, '%3A').replace(/,/g, '%2C');
  console.error(`::error title=Responsive smoke failure::${message}`);
  console.error(error);
  process.exitCode = 1;
});
