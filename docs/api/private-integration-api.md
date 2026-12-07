# Sanat Pish private Integration API v1

The private REST API exposes explicitly scoped business operations from the Sanat Pish platform. It is not a raw database, server filesystem, environment-variable, or source-code interface.

## Base URL

**https://sanatpish.com/api/v1**

## Create a client

Create clients only from the owner-only admin page:

**/admin/settings → اتصالات و API → مدیریت کلیدهای API خصوصی**

The page returns:
- **clientId**
- **clientSecret** (shown only once)
- selected scopes
- optional exact IPv4/IPv6 allowlist and expiry

Use **انتخاب دسترسی جامع · Master API** to select all operational v1 scopes. A master client is still restricted to the operations listed below; it does not receive raw database, source-code, environment-secret, or third-party AI provider credentials.

The server stores only a scrypt hash of the client secret. It never returns the secret from list or detail endpoints.

## Exchange client credentials for a short-lived token

~~~bash
curl -X POST https://sanatpish.com/api/v1/auth/token \
  -H 'Content-Type: application/json' \
  -d '{
    "grant_type": "client_credentials",
    "client_id": "spc_REPLACE_ME",
    "client_secret": "spc_sec_REPLACE_ME"
  }'
~~~

The bearer token expires after 900 seconds. Keep the client secret on the external server; never embed it in browser JavaScript or a mobile app.

## Connection and capability checks

| Method | Endpoint | Scope |
|---|---|---|
| GET | /integrations/me | integration:identity:read |
| GET | /integrations/ping | integration:health:read |
| GET | /integrations/capabilities | integration:identity:read |

The capabilities endpoint returns the operations currently exposed by this API version.

## Catalog and store

| Method | Endpoint | Scope | Purpose |
|---|---|---|---|
| GET | /catalog/families | catalog:read | Search and page through product families |
| GET | /catalog/skus | catalog:read | Search and page through exact SKUs |
| GET | /catalog/skus/{code} | catalog:read | Find a SKU by SKU, accounting, or storefront code |
| PATCH | /catalog/skus/{code}/technical-specs | catalog:write | Replace the technical-specification object for an active SKU |

Catalog responses intentionally omit customer-specific prices and stock balances. The catalog write operation is restricted to technicalSpecs; it cannot change SKU identity, family assignment, commercial prices, stock, images, or active status.

Example:

~~~bash
curl https://sanatpish.com/api/v1/catalog/skus?limit=50&offset=0 \
  -H 'Authorization: Bearer spat_REPLACE_ME'
~~~

## Customers and CRM

| Method | Endpoint | Scope | Purpose |
|---|---|---|---|
| GET | /customers | customers:read | Search registered customers and CRM contacts |
| GET | /customers/{crm:id-or-profile:id} | customers:read | Read one customer record |
| POST | /customers | customers:write | Create a CRM contact; does not create an Auth login |
| PATCH | /customers/{crm:id-or-profile:id} | customers:write | Update approved contact fields |
| GET | /crm/customers/{key}/360 | crm:read + customers:read | Read the unified customer 360 record |
| GET | /crm/customers/{key}/followups | crm:read | Read customer follow-ups |
| POST | /crm/customers/{key}/followups | crm:write | Create a customer follow-up |
| PATCH | /crm/followups/{id} | crm:write | Update follow-up status |

The 360 response joins the customer profile, quote/inquiry history, real orders, finance entries, support tickets, purchase analytics, follow-ups, FORZA image-identification metadata and FORZA consultation summaries. It never includes original customer image bytes, base64, or permanent image URLs. Contact fields require `customers:read`; the 360 route requires both `crm:read` and `customers:read`. FORZA image/consultation history and staff follow-ups are returned only when `CUSTOMER_360_LOCAL_VAULT_ENABLED=true` and the adopted migration is installed.

Customer phone and email are returned only to clients that have customers:read. A CRM contact created through the API is not automatically a login account. Follow-up operations require CUSTOMER_360_LOCAL_VAULT_ENABLED=true in the server environment.

POST /customers accepts name, phone, and optional company, email, city, province, and notes. New contacts always remain pending CRM contacts; the API cannot approve a high-volume account or create a login. Duplicate mobile numbers are rejected.

## Storefront customer request creation

Customers create price inquiries through their authenticated storefront session using `POST /api/portal` with `action: "inquiry"`. The backend owns customer identity, stores 1–30 SKU lines in the existing `atlas_admin_inquiries_v1` projection, and accepts a UUID `requestKey` for idempotent retries. The private API below is the CRM's server-to-server read/write interface for these requests. See [the complete CRM quote workflow](./crm-quote-workflow.md) for the polling, upsert, and manual-pricing contract.

## Price inquiries and quotes

| Method | Endpoint | Scope | Purpose |
|---|---|---|---|
| GET | /inquiries?status={pending\|reviewing\|answered\|quoted\|approved\|rejected\|expired\|converted_to_order\|all}&limit=50&offset=0 | inquiries:read | List inquiries by lifecycle status; omitted status defaults to pending |
| GET | /inquiries/{id} | inquiries:read | Read one inquiry |
| PATCH | /inquiries/{id}/status | inquiries:write | Move a pending/reviewing inquiry to reviewing, rejected, or expired |
| GET | /quotes | quotes:read | List answered/approved quotes |
| GET | /quotes/{id} | quotes:read | Read one quote |
| POST | /inquiries/{id}/response | quotes:write | Submit a priced response to an inquiry |

For quote intake and manual pricing, assign `inquiries:read` and `quotes:write`. Add `orders:read` and `orders:write` for order polling, transfer verification and credit decisions. Add `inquiries:write` only when CRM changes inquiry status, `quotes:read` when it uses the dedicated quote endpoints, and `customers:read` only when customer phone/contact details are required. Phone numbers are included only when the client also has `customers:read`.

Writes to inquiry status and quote responses require the latest revision returned by the relevant GET request as expectedRevision. A stale revision returns HTTP 409; reload the record before retrying. The customer decision action updates the same inquiry; CRM reads customer acceptance/rejection by polling `status=approved`, `status=rejected`, and `status=converted_to_order` (or `status=all`).

Amounts in the current quote-response workflow are in Toman. The API calculates line totals from the original requested quantities and stores the response in the existing inquiry record. It does not create an official invoice or an order.

## Orders

| Method | Endpoint | Scope | Purpose |
|---|---|---|---|
| GET | /orders | orders:read | List orders with pagination and optional status filter |
| GET | /orders/{id-or-number} | orders:read | Read one order |
| PATCH | /orders/{id}/status | orders:write | Update order status and carrier/tracking information |
| POST | /orders/{id}/payment-confirmation | orders:write | Finance verifies a manual bank transfer receipt |
| POST | /orders/{id}/credit-decision | orders:write | Approve or reject a reserved customer credit order |
| POST | /orders/{id}/invoice | orders:write | Publish the final CRM invoice number, stamped state and secure HTTPS PDF link to the customer portal |

Order status writes require expectedRevision. Allowed transitions are:
- registered → processing or cancelled
- processing → shipped or cancelled
- shipped → delivered

Delivered and cancelled orders are terminal in the status endpoint. It does not confirm payments or create orders. Customer recipient name and phone are returned only when the client also has customers:read.

### Publish final invoice

After the order is paid or the CRM has approved the reserved credit, CRM publishes its final invoice:

```http
POST /orders/{id}/invoice
Authorization: Bearer <token>
Content-Type: application/json

{
  "expectedRevision": 456,
  "invoiceNumber": "SP-INV-1042",
  "invoiceDate": "2026-12-07",
  "totalAmount": 14500000,
  "taxAmount": 1300000,
  "stamped": true,
  "documentUrl": "https://<crm-document-host>/<unguessable-document-token>",
  "note": "فاکتور نهایی صادر شد."
}
```

The order must already have a verified payment or an approved credit decision. The invoice total and tax must exactly match the server order. The URL must be HTTPS and must point to a private, unguessable, customer-downloadable PDF stored by CRM; do not send a public directory listing or a temporary preview URL. The website stores the invoice reference in the order and returns it through the customer portal and `GET /orders`. Repeating the same invoice payload is idempotent; changing an already-issued invoice requires a separate correction/credit-note workflow.

### Manual transfer verification

A transfer order includes a server-created `paymentAttemptId` and is returned with `paymentMethod: "transfer"`. After finance staff verify the bank receipt, CRM may call:

```http
POST /orders/{id}/payment-confirmation
Authorization: Bearer <token>
Content-Type: application/json

{
  "expectedRevision": 456,
  "receiptNumber": "BANK-REC-001",
  "bankName": "Mellat",
  "note": "رسید با گردش حساب تطبیق داده شد."
}
```

The API only accepts orders created with manual transfer. `receiptNumber` must exactly match the reference entered by the customer at checkout; a mismatch returns HTTP 409. The server verifies the pending manual-transfer attempt against the server-side order total, records the CRM client and verification evidence, and marks payment as paid. The order then exposes `verifiedReceiptNumber`, `paymentVerifiedAt`, and `paymentVerifiedBy`. Repeating the same receipt is idempotent. This is a manual bank-transfer review endpoint, not an online payment gateway.

### Credit decision

A credit order reserves the customer's available credit when the order is created. CRM must explicitly decide the reserved credit:

```http
POST /orders/{id}/credit-decision
Authorization: Bearer <token>
Content-Type: application/json

{
  "expectedRevision": 456,
  "decision": "approved",
  "note": "اعتبار مشتری بررسی و تأیید شد."
}
```

Use `decision: "rejected"` to release the credit hold and cancel the order. An approved decision captures the credit reservation and confirms the order. Both endpoints require the `orders:write` scope and the latest `expectedRevision`.

## Support tickets

| Method | Endpoint | Scope | Purpose |
|---|---|---|---|
| GET | /support/tickets?status=&limit=50&offset=0 | support:read | List support tickets |
| GET | /support/tickets/{id} | support:read | Read one ticket |
| POST | /support/tickets/{id}/reply | support:write | Append a CRM support reply |

Ticket reads omit internal messages. Customer name and phone are returned only when the integration also has `customers:read`. Replies are appended transactionally; optionally send `expectedUpdatedAt` from the last read to reject stale replies with HTTP 409. Send a stable `requestKey` to make retried replies idempotent.

## Smart warehouse

| Method | Endpoint | Scope | Purpose |
|---|---|---|---|
| GET | /warehouse/requests | warehouse:read | Read paginated supply/warehouse requests |
| PATCH | /warehouse/requests/{id}/items | warehouse:write | Submit availability results for request items |

Warehouse responses omit customer contact data. The API may submit availability results only while a request is in the warehouse queue and has not been assigned to a named warehouse operator. Requests already assigned to an operator remain controlled by the existing warehouse panel, preventing two operators from editing the same request concurrently.

Each item must include its id, warehouseStatus (available, partial, or unavailable), availableQuantity, and optional warehouseNote. The quantity must be consistent with the requested quantity.

## FORZA

| Method | Endpoint | Scope | Purpose |
|---|---|---|---|
| GET | /forza/capabilities | forza:use | List externally available FORZA API capabilities |
| POST | /forza/catalog-lookup | forza:use | Search the live catalog by product name/code/size |

The current external API exposes catalog lookup and customer-specific FORZA history through the CRM 360 endpoint. The original image remains device-local; only metadata and sanitized recognition outcomes are returned. Remote image identification, belt-marking recognition, live voice, and live AI consultation are not yet exposed as external v1 processing endpoints; /forza/capabilities reports these as unavailable rather than implying they work.

## Reports

| Method | Endpoint | Scope | Purpose |
|---|---|---|---|
| GET | /reports/summary?period=30 | reports:read | Read actual PostgreSQL sales summary, top products, and daily trend |

Supported periods are 30, 90, 365, and all. Reports use completed/eligible orders from PostgreSQL; they do not return fabricated totals.

## CRM outbound event webhooks

The CRM application reports five signed receivers at `/api/v1/websites/sanatpish/events/{customer-decision,cart-checkout,payment,forza,support}`. The website-side delivery worker is not enabled by this API release. Until the CRM publishes the exact request envelope, HMAC canonical string, signature header names, timestamp/replay window, shared-secret provisioning and retry/acknowledgement rules, the website must not guess the signing format or claim these push events are live.

The CRM may continue its configured 15-second polling against the REST resources above. Polling covers inquiry/quote/order/payment/invoice state; FORZA image and consultation history is available through the customer 360 endpoint only when the local-vault feature flag and migration are active. Signed push delivery remains a separate release gate.

## Security model

- Owner-only client management through the existing admin session.
- Independent client ID and one-time client secret per external system.
- Scrypt-hashed client secrets and SHA-256 hashes for opaque bearer tokens.
- 15-minute bearer token lifetime.
- Optional exact IPv4/IPv6 allowlist.
- Rotating, disabling, or revoking a client revokes all its issued tokens.
- API scopes are checked server-side on every route.
- Minimal audit events; request bodies, secrets, and bearer tokens are never logged.
- Unknown /api/v1 paths fail closed with 404.
- No raw database queries, SQL console, server filesystem, source-code, .env, or third-party provider-secret access is exposed.

## Database migration and release

The private API client/token/audit tables are an additive migration under app_private.api_integration_*. Production activation must follow the adopted migration plan, verified backup, restore review, passing release checks, and explicit owner approval. Do not deploy the code before confirming that the migration is applied to the intended production database.
