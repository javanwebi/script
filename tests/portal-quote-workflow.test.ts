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

  assert.match(panel, /در حال پردازش پیش‌فاکتور/);
  assert.match(panel, /تأیید پیش‌فاکتور/);
  assert.match(panel, /رد پیش‌فاکتور/);
  assert.match(panel, /افزودن به سبد خرید و ادامه پرداخت/);
  assert.match(panel, /فاقد مهر/);
  assert.match(api, /body\.action === "quote_decision"/);
  assert.match(api, /customerDecisionAt/);
  assert.match(cart, /action: "quote_decision"/);
  assert.match(cart, /quotePriceLocked: true/);
  assert.match(cart, /quoteId:quoteCheckoutId/);
  assert.match(checkout, /quoteCheckout\?\.paymentMethods/);
  assert.match(checkout, /quoteCheckout\?\.answeredPrice/);
  assert.doesNotMatch(admin, /GuestQuoteRequestsModule|guest_quotes/);
  assert.match(admin, /\/admin\/guest-quotes/);
});
