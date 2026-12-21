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

const inquiries = Array.from({ length: 6 }, (_, index) => ({
  id: "test-inquiry-" + index, inquiryNumber: "INQ-12345678-1234-5678-abcd-12345678900" + index,
  customerId: customer.id, productCode: "BELT-" + index, productName: "تسمه صنعتی آزمایشی " + index,
  requestedQty: 2, createdAt: "2026-12-21T09:00:00Z", status: "pending",
  items: [{ productCode: "BELT-" + index, productName: "تسمه صنعتی آزمایشی " + index, quantity: 2 }],
}));
const values = { atlas_admin_inquiries_v1: inquiries };
async function verifyOrders(page, width) {
  const hero = page.locator(".consumer-orders-hero");
  await hero.waitFor({state:"visible"});
  const background = await hero.evaluate(el => getComputedStyle(el).backgroundImage);
  assert.match(background, /linear-gradient.*rgb\(255, 255, 255\)/, "order hero must match white saved-products background");
  const cards = page.locator(".portal-quote-card");
  await cards.nth(5).waitFor({ timeout: 30000 });
  assert.equal(await cards.count(), 6);
  const metrics = await cards.evaluateAll(nodes => nodes.map(card => {
    const b = card.getBoundingClientRect();
    const ref = card.querySelector(".portal-quote-reference");
    const rb = ref.getBoundingClientRect();
    const steps = card.querySelector(".customer-purchase-steps");
    return { x:b.x, y:b.y, bottom:b.bottom, width:b.width, parentWidth:card.parentElement.clientWidth,
      scroll:card.scrollWidth, client:card.clientWidth, refHeight:rb.height, refLine:parseFloat(getComputedStyle(ref).lineHeight),
      steps:steps.children.length, stepScroll:steps.scrollWidth, stepClient:steps.clientWidth };
  }));
  for (let index=0; index<metrics.length; index++) {
    const m=metrics[index];
    assert.ok(m.width >= m.parentWidth - 3 && m.x >= -3 && m.x+m.width <= width+3, JSON.stringify({width,m}));
    assert.ok(m.scroll <= m.client+3 && m.stepScroll <= m.stepClient+3, "card or journey overflow: "+JSON.stringify(m));
    assert.ok(m.refHeight <= 3*m.refLine+2, "tracking number vertically broken: "+JSON.stringify(m));
    assert.equal(m.steps,4);
    if(index) assert.ok(m.y >= metrics[index-1].bottom-1, "cards must be stacked in separate rows");
  }
  await page.screenshot({ path: out+"/consumer-orders-filled-"+width+".png", fullPage:true });
  console.log("PASS six populated quote cards at "+width+"px");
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
          body: JSON.stringify({ success: true, user: customer, admin: false, revision: 1, values }),
        });
      });
      await page.route("**/api/runtime**", route => route.fulfill({status: 200, contentType:"application/json", body:JSON.stringify({success:true,database:true,userId:customer.id,values,versions:{},products:[],productsIncluded:true})}));
      await page.route("**/api/portal/operations?**", route => {
        const params = new URL(route.request().url()).searchParams;
        if (width === 1920) return route.fulfill({status:403,contentType:"application/json",body:JSON.stringify({success:false,code:"CUSTOMER_SESSION_REQUIRED"})});
        return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({success:true,state:"empty",resource:params.get("resource"),page:Number(params.get("page")),pageSize:Number(params.get("pageSize")),total:0,records:[]})});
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
        const ordersPanel = page.locator(".consumer-orders-section");
        await ordersPanel.waitFor();
        assert.equal(await ordersPanel.locator(".consumer-summary-duo").count(), 0, "retail orders must not show redundant summary tiles");
        const bounds = await ordersPanel.boundingBox();
        assert.ok(bounds && bounds.x >= -3 && bounds.x + bounds.width <= width + 3,
          "retail orders clipped outside mobile viewport: " + JSON.stringify({ width, bounds }));
        const summary = ordersPanel.getByText("همه سفارش‌ها", { exact: true });
        const statusFilter = ordersPanel.getByRole("combobox", { name: /فیلتر وضعیت سفارش‌ها/ });
        assert.ok(await summary.isVisible() || await statusFilter.isVisible(), "retail order overview must show the all-orders state");

        await verifyOrders(page,width);
        await bottomNav.locator("button").last().click();
        await page.locator("dialog[open]").waitFor();
        await page.locator("dialog[open]").getByRole("button", { name: /آدرس‌ها و اطلاعات تحویل/ }).click();
        await page.getByRole("heading", { name: "آدرس‌ها و اطلاعات تحویل" }).waitFor();
      } else {
        assert.ok(await sidebar.isVisible(), "desktop must show its section sidebar");
        assert.ok(!(await bottomNav.isVisible()), "desktop should not show the mobile dock");
        await sidebar.getByRole("button", {name:"سفارش‌های من",exact:false}).click();
        await verifyOrders(page,width);
        if (width === 1920) {
          await page.getByRole("alert").filter({hasText:"با حساب مشتری فعال وارد شوید"}).waitFor();
          assert.equal(await page.getByRole("button", {name:"تلاش دوباره",exact:true}).count(),0);
        }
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
          // The four secondary portal panels are lazy-loaded, so wait for their real UI.
          await page.locator(panelSelectors[screen.id]).waitFor({ timeout: 30000 });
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
