# Sanat Pish customer portal ↔ CRM ownership contract

## Architecture decision

The independent CRM is the central workspace for customer-facing commercial operations. The website remains the customer-facing portal and the authoritative runtime for login sessions, customer authorization, catalog identity, checkout, payment-gateway callbacks, and secure document access.

"All portal interactions are managed in CRM" means that every commercial request, decision, customer communication, sales follow-up, quotation, order, payment result, and invoice is visible in the CRM customer timeline and can be handled from the CRM. It does not mean that the CRM stores passwords, impersonates customers, or bypasses the website's authenticated customer session.

## System ownership

| Data / operation | Authoritative owner | CRM responsibility |
|---|---|---|
| Login, password, OTP, session, MFA | Sanat Pish website/Auth | Read customer identity/status only; never store credentials |
| Customer identity and company profile | Website customer profile, linked to CRM customer record | Customer 360 view; update approved profile fields through scoped API |
| B2B approval, grade, credit terms | CRM decision, committed to website profile | Approve/revoke and maintain commercial terms |
| SKU identity, accounting code, vitrin code, technical specs | Website catalog | Read and link exact SKU; do not create substitute SKU identity |
| Customer quote request and requested quantity | Website session + inquiry record | Receive, assign owner, prioritize, price, and follow up |
| Quote prices, discount, tax, validity, payment terms | CRM | Calculate and publish a versioned quote |
| Quote display/PDF access | CRM document + website customer portal | Generate document, store safely, publish authorized download |
| Customer quote acceptance/rejection | Website authenticated customer action | Receive the event, update deal and timeline |
| Cart contents created from accepted quote | Website | Supply accepted quote reference; do not set browser-trusted prices |
| Order and checkout | Website transaction | Track order, fulfillment, and commercial context |
| Payment gateway result | Website/payment provider server callback | Receive verified payment event; never trust browser-only success |
| Final invoice | CRM/accounting process | Generate final invoice and publish its document/reference to website |
| Messages, support requests, calls, follow-ups | CRM customer timeline | One searchable history linked to website customer ID |

## Customer lifecycle

1. **Registration / onboarding** — the customer creates an account on the website. CRM receives the customer ID, contact data, company, approval status, and onboarding events. CRM can review/approve B2B status and assign a grade/credit terms; the website enforces those permissions.
2. **Quote request** — the signed-in customer requests one or more exact SKUs and quantities. Website saves the inquiry with server-derived customer identity. CRM imports it and creates one deal/inquiry using the website inquiry ID as its external unique key.
3. **Manual pricing** — salesperson enters prices per requested line, optional discount, tax (default 10%, configurable and switchable), validity, shipping/payment terms, and notes. Price-list-based pricing remains an optional second method; importing price lists is not required for initial activation.
4. **Publish quote** — CRM creates a versioned, unsigned proforma/PDF and sends the structured quote plus document reference to the website. The customer sees the price and can view/download the PDF. The proforma must never contain a stamp.
5. **Customer decision** — customer accepts or rejects while signed in. Website validates ownership, quote version, validity, and state; it records the decision. CRM receives the event and updates the customer timeline/deal.
6. **Quote cart** — on acceptance, website creates a cart/order draft from the exact quoted SKU lines and quantities. The price comes from the server-stored accepted quote, never from browser data or current catalog retail price. The customer may not change quoted quantities or prices without requesting a new quote.
7. **Payment/terms** — CRM determines the allowed payment methods for the customer/quote (cash/online, transfer, credit, or cheque where enabled). Website validates the method against the CRM-published terms and the customer's current credit authorization. Credit reservations and balances are updated transactionally.
8. **Payment confirmation** — website/payment provider backend verifies payment. CRM receives a signed event or polls the authoritative order/payment status. A browser redirect or client-side "success" message is not proof of payment.
9. **Final invoice** — after verified payment or approved credit terms, CRM/accounting creates the final invoice. The final invoice may include the configured digital stamp when the issuer chooses. CRM publishes invoice number, totals, issue date, and secure document reference to the website portal.
10. **After-sales** — delivery, returns, complaints, technical questions, FORZA consultations, and follow-up tasks are linked to the same customer record and shown in the CRM timeline.

## Website API that currently exists

The following operations are present in the current website API contract/code:

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/v1/auth/token` | OAuth2 client-credentials exchange; token expires in 900 seconds |
| GET | `/api/v1/integrations/me` | Read client identity and scopes |
| GET | `/api/v1/integrations/ping` | Health check |
| GET | `/api/v1/catalog/skus` | Read catalog SKU identity |
| GET | `/api/v1/customers` | Read customer records and commercial profile fields |
| PATCH | `/api/v1/customers/{key}` | Update a limited set of contact/profile fields |
| GET | `/api/v1/inquiries` | Read inquiries; default status pending |
| GET | `/api/v1/inquiries/{id}` | Read one inquiry |
| PATCH | `/api/v1/inquiries/{id}/status` | Mark reviewing/rejected/expired |
| POST | `/api/v1/inquiries/{id}/response` | Return manual per-line prices and validity to the inquiry |
| GET | `/api/v1/quotes` and `/api/v1/quotes/{id}` | Read answered/approved quotes |
| GET | `/api/v1/orders` and `/api/v1/orders/{id}` | Read orders, quote references and payment/credit state |
| PATCH | `/api/v1/orders/{id}/status` | Update permitted fulfillment status and tracking |
| POST | `/api/v1/orders/{id}/payment-confirmation` | Verify a manual bank transfer receipt |
| POST | `/api/v1/orders/{id}/credit-decision` | Approve or reject a reserved credit order |
| GET/POST | `/api/v1/crm/customers/{key}/followups` | Read/create follow-up tasks when the local vault feature is enabled |

## Website operations implemented in this branch

The website-side code now provides:

- Authenticated customer quote acceptance/rejection through `POST /api/portal` with `action: "quote_decision"`. The decision is attached to the original inquiry; CRM reads `approved` / `rejected` from the existing inquiry feed.
- Quote-backed checkout through `POST /api/checkout` with `quoteId`. The backend verifies customer ownership, acceptance, validity, exact SKU/quantity set, permitted payment method, tax and total. It uses CRM-stored prices and rejects browser price changes.
- A locked quote cart that prevents quantity and price edits before checkout.
- Transfer payment attempts and CRM-side manual verification through `POST /api/v1/orders/{id}/payment-confirmation`.
- Credit reservation and CRM approval/rejection through `POST /api/v1/orders/{id}/credit-decision`.
- CRM order responses include quote reference, tax, payment attempt, credit decision and payment state.
- The customer portal displays waiting, ready, accepted, rejected and converted-to-order states, plus an unsigned print-ready proforma that can be saved as PDF.

These changes are in the feature branch and must pass CI and an end-to-end CRM test before production release.

## Remaining website / integration operations — do not assume they exist

- A real online payment gateway adapter and provider callback verification. The production quote checkout currently offers transfer and credit; it deliberately does not pretend an online gateway is active.
- CRM-generated PDF file storage and secure publication. The website currently renders a print-ready unsigned proforma view; a CRM-generated file URL is not yet published.
- CRM-side generation/storage of the final invoice PDF and calling the website's `POST /api/v1/orders/{id}/invoice` endpoint with invoice metadata and a secure HTTPS document URL. The website endpoint and customer download UI are now available.
- Dedicated API for CRM-managed B2B approval, grade, price-list assignment, credit limit and customer payment permissions.
- Unified customer interaction/timeline events for portal messages, support tickets, calls, notifications and FORZA activity.

These operations require website-side implementation, integration tests, and an additive migration only where necessary. They must be added as scoped, server-to-server endpoints or authenticated portal actions; do not write directly to production tables from the CRM.

## API delivery and synchronization rules

- For new requests, CRM server polls `GET /api/v1/inquiries?status=pending&limit=100&offset=0` every 10–20 seconds and also re-reads on reconnect.
- After sending a quote, CRM separately polls `status=approved`, `status=rejected`, and `status=converted_to_order` (or `status=all`) to receive the customer's decision and the order conversion reference. The default status is pending and does not include those later states.
- Upsert by the stable pair `sourceSystem = "sanatpish.com"` and `externalId = inquiry.id`; never create a new CRM record on every poll.
- Use the `revision` returned by the website as `expectedRevision` for revision-guarded writes. On HTTP 409, re-read before retrying.
- Persist a CRM-side sync cursor, last successful poll, last error, and last processed external ID. A failed poll must not silently mark requests as imported.
- Until signed webhooks are implemented, poll inquiries and orders on a short interval and use the returned revision for writes. The quote decision and order payment/credit endpoints are revision-guarded. Keep polling as recovery.
- Every external mutation must be idempotent and audited with actor, source system, external ID, timestamp, and result.
- Never send Client Secret, bearer tokens, API keys, payment credentials, or private document storage keys to browser code or logs.
- CRM must never create a website login or set a customer's password through this integration.

## Initial CRM delivery (no price-list import required)

For the first live milestone, implement only:
1. Store the API credentials in the CRM server's secret manager/environment, not React or localStorage.
2. Exchange client credentials for a 15-minute bearer token and refresh before expiry.
3. Poll and import customer inquiries, including all requested SKU lines, quantities, notes, customer ID, company, and contact details allowed by scopes.
4. Upsert one CRM inquiry/deal per website inquiry ID.
5. Provide manual per-line pricing and publish the response through `POST /api/v1/inquiries/{id}/response`.
6. Show the quote status/total in the website customer portal.
7. Add audit logs and a sync-health view in CRM.

Do not claim online gateway payment, CRM-generated PDF publication, final invoice publication, or unified support/FORZA timeline is live until the remaining operations above are implemented and tested end-to-end.

## Release gates

- No production deploy or production migration before explicit owner approval.
- Verify API client scopes; start with only `inquiries:read`, `quotes:write`, and `customers:read` if customer phone/contact details are required.
- The API Client Secret must be rotated if it was exposed in chat, screenshots, source code, or any non-secret field.
- Verify the CRM is deployed to a stable public backend URL. AI Studio Preview and its temporary `ais-dev-*.run.app` preview URL are not a production webhook/poller destination.
- Run a real test with a dedicated test customer and two SKUs; confirm exactly one CRM record is created after repeated polling and the response appears only in that customer's portal.
- Keep existing warehouse intake and warehouse operator flows intact.
