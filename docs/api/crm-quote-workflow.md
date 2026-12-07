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

- An authenticated, onboarded customer is required. The former anonymous `POST /api/guest-quote-requests` endpoint now returns HTTP 410; historical guest-request records and authorized legacy read access are retained, but no new guest quote requests are accepted.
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

Manual pricing is supported; no price-list import is required.

After the salesperson enters the price for every requested line, the CRM backend calls:

```http
POST https://sanatpish.com/api/v1/inquiries/INQ-.../response
Authorization: Bearer spat_...
Content-Type: application/json

{
  "expectedRevision": 123,
  "validityDays": 7,
  "currency": "TOMAN",
  "note": "پیش‌فاکتور آماده بررسی است.",
  "externalReference": "CRM-PROFORMA-1042",
  "items": [
    {
      "productCode": "SKU-236",
      "unitPrice": 1250000,
      "discountPercent": 0
    }
  ]
}
```

The response validates that every requested SKU has a price, calculates line totals from the original quantities, writes the answer to the same inquiry, changes its status to `answered`, and returns the new revision and quotation total.

If the endpoint returns HTTP 409, another write changed the portal revision. Re-fetch the inquiry list/detail and retry with the latest revision. Do not retry the same stale payload blindly.

The customer portal refreshes the customer's own scoped inquiry snapshot while the customer is viewing their account/orders workspace. The customer sees the new price and the status "پیش‌فاکتور آماده بررسی".

## 4. Important current boundary

This connection delivers customer inquiries to the CRM and returns manual line pricing/status to the storefront.

The current `POST /api/v1/inquiries/:id/response` endpoint does **not** create an official invoice, create an order, confirm a payment, or convert the approved quotation into a checkout cart. Those are the next integration phase and require the CRM-side source code plus the website quote-acceptance/checkout contract. Do not tell customers that payment or order conversion is active until those endpoints and end-to-end tests are implemented.

## 5. Required CRM runtime configuration

Set these only in the CRM server environment/secret manager:

- `SANATPISH_BASE_URL=https://sanatpish.com`
- `SANATPISH_CLIENT_ID=...`
- `SANATPISH_CLIENT_SECRET=...`

The CRM server should cache the bearer token until shortly before expiry, refresh it safely, poll the pending inquiry endpoint, upsert by external ID, and log only request IDs/status codes—not secrets, bearer tokens, or full customer payloads.

## 6. Release checks

Before enabling the workflow in production:

1. Apply/verify the private API database migration on the intended production database.
2. Confirm the integration client has `inquiries:read`, `quotes:write`, and (only if required) `customers:read`.
3. Rotate any client secret previously pasted into chat or source code.
4. Test one logged-in customer request containing multiple SKU lines.
5. Confirm the CRM receives exactly one record after repeated polling.
6. Price the request manually in CRM and confirm the same customer's portal displays the price.
7. Test a retry, expired token, missing scope, and stale revision.
8. Do not deploy until the release checks pass and the owner approves.
