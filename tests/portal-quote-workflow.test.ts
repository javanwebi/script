import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("customer quote lifecycle is visible and actionable in My Orders", () => {
  const panel = read("src/components/portal/PortalInquiries.tsx");
  const api = read("api/portal.ts");
  const cart = read("src/context/CartContext.tsx");
  const checkout = read("src/pages/CheckoutPage.tsx");
  const admin = read("src/admin/AdminLayout.tsx");
  const account = read("src/pages/AccountPage.tsx");
  const nonBelt = read("src/components/product/NonBeltFamilyGrid.tsx");
  const productCard = read("src/components/product/ProductCard.tsx");
  const resources = read("server/db/privateIntegrationResourcesApi.ts");
  const adoptedCheckout = read("server/db/adoptedCheckout.ts");

  assert.match(panel, /در حال پردازش پیش‌فاکتور/);
  assert.match(panel, /تأیید پیش‌فاکتور/);
  assert.match(panel, /رد پیش‌فاکتور/);
  assert.match(panel, /ثبت سفارش با این پیش‌فاکتور/);
  assert.match(panel, /فاقد مهر/);
  assert.match(api, /body\.action === "quote_decision"/);
  assert.match(api, /customerDecisionAt/);
  assert.match(cart, /action: "quote_decision"/);
  assert.match(cart, /quotePriceLocked: true/);
  assert.match(cart, /quoteId:quoteCheckoutId/);
  assert.match(cart, /خرید بر اساس پیش‌فاکتور تأییدشده فقط در پایگاه داده عملیاتی فعال است/);
  assert.match(checkout, /quoteCheckout\?\.paymentMethods/);
  assert.match(checkout, /quoteCheckout\?\.answeredPrice/);
  assert.match(checkout, /requestedPaymentMethods\.filter\(\(method\) => method !== 'online' &&/);
  assert.match(account, /submitInquiryItems\(\[/);
  assert.match(account, /سفارش‌های من/);
  assert.match(nonBelt, /submitInquiryItems/);
  assert.match(nonBelt, /quantityFor/);
  assert.doesNotMatch(nonBelt, /addToCart/);
  assert.match(productCard, /ثبت درخواست پیش‌فاکتور/);
  assert.doesNotMatch(productCard, /افزودن به سبد خرید|افزودن به سبد/);
  assert.match(resources, /payment-confirmation/);
  assert.match(resources, /credit-decision/);
  assert.match(resources, /record_verified_payment/);
  assert.match(resources, /finish_order_credit/);
  assert.match(adoptedCheckout, /quoteId/);
  assert.match(adoptedCheckout, /paymentAttemptId/);
  assert.doesNotMatch(admin, /GuestQuoteRequestsModule|guest_quotes/);
  assert.match(admin, /\/admin\/guest-quotes/);
});
