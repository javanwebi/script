import test from "node:test";
import assert from "node:assert/strict";
import { derivePurchaseJourney } from "../src/utils/customerPurchaseJourney";

test("quote journey shows only a server-provided amount and the actual validity deadline", () => {
  const ready = derivePurchaseJourney({
    quote: { status: "answered", answeredPrice: 2750, priceValidityDate: "2026-12-18T12:00:00.000Z" },
    now: Date.parse("2026-12-17T12:00:00.000Z"),
  });
  assert.equal(ready.activeStep, 1);
  assert.equal(ready.closed, false);
  assert.equal(ready.amount, 2750);
  assert.equal(ready.deadline, "2026-12-18T12:00:00.000Z");
  assert.equal(ready.responsible, "مشتری");

  const noPrice = derivePurchaseJourney({ quote: { status: "answered", answeredPrice: null } });
  assert.equal(noPrice.amount, undefined);
  const expired = derivePurchaseJourney({
    quote: { status: "approved", answeredPrice: 2750, priceValidityDate: "2026-12-17T10:00:00.000Z" },
    now: Date.parse("2026-12-17T12:00:00.000Z"),
  });
  assert.equal(expired.closed, true);
  assert.match(expired.nextAction, /درخواست تازه/);
});

test("order journey reports the persisted order stage separately from payment approval", () => {
  const awaitingReview = derivePurchaseJourney({ order: {
    orderNumber: "SP-100", status: "registered", paymentStatus: "pending_review",
    finalAmount: 8000, paymentMethod: "transfer", shippingMethod: "pickup",
    requestedDeliveryDate: "2026-12-20T00:00:00.000Z",
  } });
  assert.equal(awaitingReview.activeStep, 2);
  assert.equal(awaitingReview.responsible, "واحد مالی");
  assert.match(awaitingReview.statusText, /ثبت شده است.*در انتظار بررسی واحد مالی/);
  assert.equal(awaitingReview.amount, 8000);
  assert.ok(awaitingReview.delivery);

  const awaitingCustomerPayment = derivePurchaseJourney({ order: {
    orderNumber: "SP-101", status: "registered", paymentStatus: "awaiting_payment",
  } });
  assert.equal(awaitingCustomerPayment.responsible, "مشتری");
  assert.match(awaitingCustomerPayment.nextAction, /مسیر رسمی/);

  const creditRejected = derivePurchaseJourney({ order: {
    orderNumber: "SP-102", status: "registered", paymentStatus: "credit_rejected",
  } });
  assert.match(creditRejected.statusText, /اعتبار تأیید نشده/);
  assert.match(creditRejected.nextAction, /کارشناس فروش/);

  const preparing = derivePurchaseJourney({ order: {
    orderNumber: "SP-100", status: "processing", paymentStatus: "credit_approved",
    finalAmount: 8000, shippingMethod: "pickup",
  } });
  assert.equal(preparing.activeStep, 3);
  assert.equal(preparing.responsible, "انبار و ارسال");
  assert.match(preparing.statusText, /در مرحله آماده‌سازی/);
  assert.match(preparing.nextAction, /فقط پس از اعلام آماده‌بودن/);

  const shipped = derivePurchaseJourney({ order: {
    orderNumber: "SP-100", status: "shipped", paymentStatus: "paid", trackingCode: "TRACK-1",
  } });
  assert.equal(shipped.activeStep, 3);
  assert.equal(shipped.trackingCode, "TRACK-1");
  assert.match(shipped.nextAction, /رهگیری/);

  const delivered = derivePurchaseJourney({ order: {
    orderNumber: "SP-100", status: "delivered", paymentStatus: "paid",
  } });
  assert.equal(delivered.activeStep, 4);
  assert.equal(delivered.statusText, "سفارش تحویل شده است.");
});

test("order journey keeps requested and warehouse-agreed dates distinct and uses operational shipment status", () => {
  const delayed = derivePurchaseJourney({ order: {
    orderNumber: "SP-103", status: "processing", paymentStatus: "paid",
    requestedDeliveryDate: "2026-12-20T00:00:00.000Z",
    agreedDeliveryDate: "2026-12-23T00:00:00.000Z",
    actualDeliveryDate: undefined,
    supplyStatus: "ready",
    shippingStatus: "delayed",
    nextAction: "تاریخ تازه پس از تأیید انبار اعلام می‌شود.",
  } });
  assert.equal(delayed.delivery, "2026-12-20T00:00:00.000Z");
  assert.equal(delayed.agreedDelivery, "2026-12-23T00:00:00.000Z");
  assert.equal(delayed.operationalStatus, "دارای تأخیر");
  assert.equal(delayed.nextAction, "تاریخ تازه پس از تأیید انبار اعلام می‌شود.");

  const collected = derivePurchaseJourney({ order: {
    orderNumber: "SP-104", status: "delivered", paymentStatus: "paid",
    actualDeliveryDate: "2026-12-22T09:00:00.000Z", shippingStatus: "delivered",
  } });
  assert.equal(collected.actualDelivery, "2026-12-22T09:00:00.000Z");
  assert.equal(collected.operationalStatus, "تحویل کامل");
});
