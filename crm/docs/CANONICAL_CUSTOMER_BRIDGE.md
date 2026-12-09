# Canonical customer bridge and Sepidar authority

PR #568 is stacked on PR #567. Keep CRM_CANONICAL_LINKS_ENABLED=0 in production until all gates pass.

## Ownership boundaries

- Sepidar is the sole source of truth for product master, accounting SKU, customer-specific price, stock, proforma, invoice, payment and commercial balance data.
- The website owns presentation metadata (technical descriptions/images) and customer-facing inquiry capture. CRM owns customer relationships, identity links, inquiry/deal pipeline, tasks, communications and follow-up.
- CRM reads Sepidar through a dedicated read-only gateway. There are deliberately no create/update/delete methods in that gateway. No CRM or website process writes commercial data to Sepidar.
- CRM may write customer/inquiry events and Sepidar document references back to the website. That is a website/CRM operation, not a write to Sepidar.

## Customer identity

- The website customer directory remains authoritative for website identity and portal access. CRM dossiers link to website customers using exact canonical IDs, never name/phone guessing.
- A basic CRM dossier may be created without any price list, grade, credit, payment method, balance or other commercial default. These fields remain unmapped until the Sepidar API provides the customer's exact accounting code and read-only commercial profile.
- Duplicate website identities, existing portal accounts, ambiguous CRM matches or mismatched portal-user IDs fail closed and require review.
- A verified link is one-to-one and audited. Repeated verification is idempotent. No website customer or Supabase Auth account is created, modified or deleted by the bridge.

## Website read-through bridge

- The website server has a server-only client for CRM. It obtains a short-lived scoped token using the existing private site client credentials; no credential is exposed to browser code.
- CRM exposes GET-only product, customer-specific price, stock, proforma and invoice projections.
- Customer prices and documents require a canonical website customer key. CRM resolves that key through a verified one-to-one website_customer_links row and uses the linked contact's Sepidar accounting code. The website/browser cannot choose an arbitrary ledger code.
- Website portal routes require a signed-in customer with commerce permission before returning customer-specific price, stock or documents.
- Configure CRM_SITE_API_BASE_URL on the website server only after the operational CRM URL is cut over. Until then the routes fail closed with CRM_SITE_BRIDGE_NOT_CONFIGURED.

## Inquiry and official document flow

1. Website sends an inquiry to CRM with exact SKU and quantity only. Client-supplied prices, discounts, stock and totals are discarded.
2. CRM creates/updates a sales opportunity. It does not create a proforma, invoice, accounting order or payment status.
3. Sales staff creates the official proforma in Sepidar itself.
4. After the Sepidar read-only adapter retrieves it, CRM verifies the exact inquiry reference and customer accounting code, then publishes a read-only document reference/PDF URL to the website inquiry.
5. The customer may accept/reject the document on the website. That decision is stored as a CRM/site event; it does not change the Sepidar document.
6. CRM later reads the invoice/payment state from Sepidar. The website displays the official document and status without generating a local substitute.

## API and deployment gates

- The concrete Sepidar HTTP adapter is intentionally not guessed. Obtain the actual API base URL, authentication flow, endpoint catalogue, response schemas, pagination, customer account identifier, PDF/document access rules and rate limits first.
- Until then, all Sepidar read endpoints return SEPIDAR_READ_ONLY_NOT_CONFIGURED; there is no fallback to CRM-local/demo prices, stock or documents.
- Legacy generic accounting writes, local price-list CRUD/import, CRM-local proforma/invoice issuance and CRM quick-sale are disabled.
- Website polling reads customer identities and all inquiry statuses only. It does not import website-side prices, orders, quotes or payment states as accounting truth.
- CI uses disposable PostgreSQL only. The previous canonical bridge test failure was caused by a missing staff fixture; seed a real test staff row, never remove the audit foreign key.
- Before enabling: implement the exact Sepidar adapter; map every website SKU to Sepidar item code; map each CRM contact to a Sepidar customer ledger code; validate customer-specific prices, warehouse stock, units, taxes, document totals and PDFs; test inquiry/document correlation and portal visibility; reconcile customer decisions; then perform production-like tests.
- No live data, VPS configuration or Nginx route is changed by this branch.
