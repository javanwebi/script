# Customer quote request → CRM integration

This is the supported first-stage integration between the Sanat Pish storefront and the external CRM.

## Ownership

- The storefront owns customer authentication, SKU selection, requested quantities, and the customer-visible request status.
- The storefront PostgreSQL-backed portal record is the source record for the inquiry.
- The CRM backend polls the private Sanat Pish API and creates/updates one local CRM record per storefront inquiry.
- The CRM owns manual unit prices, discounts, validity, and the commercial response.
- The browser must never call the private API with a client secret. Only the CRM server may exchange credentials and call private endpoints.

## 1. Customer submits a request

The storefront sends an authenticated request to its own backend:

```http
POST /api/portal
Content-Type: application/json
Cookie: sanat_portal=...
```

Example body:

```json
{
  "action": "inquiry",
  "requestKey": "123e4567-e89b-42d3-a456-426614174000",
  "items": [
    {
      "productCode": "SKU-236",
      "productName": "کفی کامل یاتاقان",
      "accountingCode": "10042",
      "vitrinCode": "1056",
      "quantity": 10,
      "unit": "عدد",
      "brand": "FORZA",
      "variantSize": "10×16"
    }
  ]
}
```

Rules:

- An authenticated, onboarded customer is required for the new customer-facing quote workflow. The legacy `POST /api/guest-quote-requests` route is retained for its existing warehouse intake integration and is not used by the new storefront quote flow.
- Customer ID, customer name, company and phone are taken from the verified server session, never trusted from the request body.
- One request can contain 1–30 distinct SKU lines.
- Duplicate SKU lines are consolidated by SKU code.
- The client creates one UUID requestKey and reuses it if the same network operation must be retried. The server returns the existing inquiry for the same customer and requestKey rather than creating a duplicate.
- The request is saved before the success response is returned.
- The created record is stored under `atlas_admin_inquiries_v1`, projected to the adopted `price_inquiries` table, with status `pending`.

The storefront then displays the request number and the message that the quotation is being processed.

## 2. CRM discovers new requests

The CRM backend exchanges its Client ID and Client Secret for a short-lived bearer token:

```http
POST https://sanatpish.com/api/v1/auth/token
Content-Type: application/json

{
  "grant_type": "client_credentials",
  "client_id": "spc_...",
  "client_secret": "..."
}
```

The token lasts 900 seconds. Store the client secret only in the CRM server's secret manager/environment variables. Never put it in React, localStorage, browser requests, or logs.

Every 10–20 seconds, the CRM backend calls:

```http
GET https://sanatpish.com/api/v1/inquiries?status=pending&limit=100&offset=0
Authorization: Bearer spat_...
Cache-Control: no-store
```

The response contains:

- `revision`: required for safe write operations.
- `inquiries[]`: request ID/number, customer ID/name/company, request date, status, and item lines.
- Customer phone is included only when the integration client also has `customers:read`.

The CRM must upsert each item by the stable pair `sourceSystem = "sanatpish.com"` and `externalId = inquiry.id`. Do not use the request number or customer name as the unique key. This makes repeated polling safe.

The CRM inbox should show each inquiry as a new deal/request with the customer, every requested SKU, accounting code, quantity and unit. New records should start in the CRM's "در حال پردازش پیش‌فاکتور" stage.

## 3. CRM sends manual pricing back

Manual pricing is supported; no price-list import is required. Each issued quote has a fixed 24-hour validity measured from the server timestamp; clients cannot extend it.

After the salesperson enters the price for every requested line, the CRM backend calls:

```http
POST https://sanatpish.com/api/v1/inquiries/INQ-.../response
Authorization: Bearer spat_...
Content-Type: application/json

{
  "expectedRevision": 123,
  "validityDays": 1,
  "currency": "TOMAN",
  "note": "پیش‌فاکتور آماده بررسی است.",
  "externalReference": "CRM-PROFORMA-1042",
  "taxEnabled": true,
  "taxPercent": 10,
  "paymentMethods": ["transfer", "credit"],
  "paymentTerms": "طبق شرایط همکاری ثبت‌شده برای مشتری",
  "sellerInfo": {
    "legalName": "نام حقوقی فروشنده از تنظیمات CRM",
    "bankName": "نام بانک از تنظیمات CRM",
    "bankIban": "شماره شبای تأییدشده فروشنده",
    "bankCard": "شماره کارت تأییدشده فروشنده",
    "accountHolder": "نام صاحب حساب"
  },
  "items": [
    {
      "productCode": "SKU-236",
      "unitPrice": 1250000,
      "discountPercent": 0
    }
  ]
}
```

The response validates that every requested SKU has a price, calculates line totals from the original quantities, applies 10% tax by default (or the explicit `taxEnabled` / `taxPercent` supplied by CRM), stores allowed `paymentMethods` (`transfer`, `credit` only; online is rejected until a real gateway exists), payment terms and seller details, writes the answer to the same inquiry, changes its status to `answered`, and returns the new revision and quotation total. To make bank transfer available at checkout, include `sellerInfo.bankIban` or `sellerInfo.bankCard`; without either account identifier the storefront hides the transfer option.

If the endpoint returns HTTP 409, another write changed the portal revision. Re-fetch the inquiry list/detail and retry with the latest revision. Do not retry the same stale payload blindly.

The customer portal refreshes the customer's own scoped inquiry snapshot while the customer is viewing "سفارش‌های من". The customer sees line prices, tax, the final amount, payment terms and a print-ready unsigned proforma view that can be saved as PDF. The proforma is always shown without a stamp.

The customer may accept or reject the quote through the authenticated `POST /api/portal` action `quote_decision`. The decision is stored on the same inquiry: `status=approved` with `customerDecision=accepted` means accepted by the customer; `status=rejected` with `customerDecision=rejected` means rejected. The response also stores `customerDecisionAt`.

**Important polling rule:** `GET /api/v1/inquiries` defaults to `status=pending`, so polling it without a status change will not return decisions. After publishing a quote, CRM must also poll `GET /api/v1/inquiries?status=approved&limit=100&offset=0`, `status=rejected`, and `status=converted_to_order` (or use `status=all` and paginate). Read `customerDecision`, `customerDecisionAt`, and `convertedOrderId` from the same inquiry. Never create a second CRM quote record for a customer decision.


### CRM order polling and payment decisions

After a customer accepts a quote and completes checkout, poll:

```http
GET /api/v1/orders?limit=100&offset=0
Authorization: Bearer <token>
```

For manual transfer, the order includes `paymentAttemptId`, `customerReceiptNumber`, `customerBankName`, `quoteId`, and the final amount. Finance staff must compare the customer's receipt reference with the actual bank statement, then call `POST /api/v1/orders/{id}/payment-confirmation` using the latest `revision`. This marks the payment paid only after the server-side verification function succeeds.

For credit orders, CRM must call `POST /api/v1/orders/{id}/credit-decision` with `decision: "approved"` or `"rejected"`. Approval captures the reserved credit and confirms the order; rejection releases the hold and cancels the order.

The integration client needs `orders:read` and `orders:write` for this stage. For the complete quote lifecycle, grant `inquiries:read` and `quotes:write`; add `inquiries:write` only if CRM will manage inquiry status, `quotes:read` if it reads the dedicated quote endpoints, and `customers:read` only when it needs customer phone/contact details. Use the smallest required scope set. Online bank gateway payment is intentionally unavailable until a real payment provider adapter and verified callback are configured.

## 4. Quote acceptance and checkout

After the customer accepts the quote, the website customer portal enables "ثبت سفارش با این پیش‌فاکتور". The customer-facing `/api/checkout` backend accepts the `quoteId`, verifies ownership, accepted status, validity, exact SKU/quantity set, CRM-approved payment method, tax and total, then creates the order using the server-stored quoted prices. Browser-submitted prices are ignored. The accepted quote is marked `converted_to_order` and linked to the new order.

The quote-backed checkout is currently supported on the adopted PostgreSQL runtime. It does not silently fall back to current catalogue prices on the legacy JSON runtime.

## 5. Payment and credit decisions

The current production website does not yet have a live online bank-gateway adapter. For CRM quotes, online payment is therefore not offered by the production checkout until a real gateway adapter is configured and tested. Transfer and credit methods are supported:

- Transfer orders create a pending manual payment attempt. After finance verifies the bank receipt, CRM calls `POST /api/v1/orders/{id}/payment-confirmation` with `orders:write` and the latest revision.
- Credit orders reserve the available credit at checkout. CRM calls `POST /api/v1/orders/{id}/credit-decision` with `decision: "approved"` or `"rejected"`. Approval captures the credit reservation; rejection releases it and cancels the order.
- CRM polls `GET /api/v1/orders` to receive the new order and subsequent payment/credit state.

These are server-validated actions; browser-only payment success is never accepted.

## 6. Important remaining boundary

This connection now covers authenticated multi-SKU inquiry creation, CRM manual pricing, customer accept/reject, quote-backed locked-price checkout, manual transfer verification and credit approval/rejection.

The following still require a separate implementation and CRM integration before the full commercial lifecycle is complete:

- A real online payment gateway adapter and provider callback verification.
- CRM-generated signed/unsigned PDF storage and secure publication. The website provides a printable, unsigned proforma view and a final-invoice download link once CRM publishes a secure HTTPS PDF URL. The website does not generate or store the final invoice PDF itself.
- CRM-side final invoice PDF generation/storage and calling `POST /api/v1/orders/{id}/invoice` after payment or credit approval.
- A dedicated API for CRM-managed B2B approval, grade, price-list assignment, credit limit and customer payment permissions.
- Unified customer messages, support tickets and FORZA activity timeline.

Do not claim these remaining capabilities are live until they are implemented and tested end-to-end.

## 5. Required CRM runtime configuration

Set these only in the CRM server environment/secret manager:

- `SANATPISH_BASE_URL=https://sanatpish.com`
- `SANATPISH_CLIENT_ID=...`
- `SANATPISH_CLIENT_SECRET=...`

The CRM server should cache the bearer token until shortly before expiry, refresh it safely, poll the pending inquiry endpoint, upsert by external ID, and log only request IDs/status codes—not secrets, bearer tokens, or full customer payloads.

## 6. Release checks

Before enabling the workflow in production:

1. Apply/verify the private API database migration on the intended production database.
2. Confirm the integration client has `inquiries:read`, `quotes:write`, `orders:read`, and `orders:write`; add `inquiries:write`, `quotes:read`, and `customers:read` only when the CRM actually uses those operations.
3. Rotate any client secret previously pasted into chat or source code.
4. Test one logged-in customer request containing multiple SKU lines.
5. Confirm the CRM receives exactly one record after repeated polling.
6. Price the request manually in CRM and confirm the same customer's portal displays the price.
7. Test a retry, expired token, missing scope, and stale revision.
8. Test manual transfer verification and both credit decisions (approve/reject); confirm the CRM sees updated payment/credit state.
9. Do not deploy until the release checks pass and the owner approves.
