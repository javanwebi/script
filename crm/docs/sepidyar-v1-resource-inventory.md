# Sepidyar Gateway v1 — Read-only resource inventory

Date: 2026-12-28
Branch: feat/sepidyar-single-section-final-v4
Purpose: establish a verified, fail-closed inventory before adding resources to the operational sync worker.

## Authentication and transport

- Login: POST /api/auth/Authentication/Login with username/password.
- The observed Swagger security scheme is HTTP Bearer JWT.
- The operator-verified server origin currently recorded in the project is http://78.39.83.109:8585.
- Per the operator's explicit instruction, the exact HTTP origin is supported for production V1 login and background sync. HTTP does not encrypt credentials or JWTs in transit; other HTTP origins remain rejected.
- Keep this adapter separate from the native Sepidar GenerationVersion 101 adapter.
- Only explicitly reviewed Get operations may be added to the read-only importer. Never call Save, Delete, ToInvoice, Generate, webhook, or other mutation/side-effect operations.

## Endpoint inventory from the supplied Swagger export

The export lists these candidate read operations. Listing in Swagger is not proof that the endpoint works, returns JSON, or has a validated response mapping.

| CRM resource | Sepidyar v1 read endpoint | Request contract observed | Current evidence / gate |
|---|---|---|---|
| Customers / parties | POST /api/v1/Party/Get | GetPartyRequest; partyId, type, partyCode, partyName, paging | Live read completed: 331 unique parties across 4 pages; returned fields include partyId, isCustomer, isVendor, code, name, lastName. Import must filter isCustomer=true and preserve non-customer parties separately |
| Customer phones | POST /api/v1/PartyPhone/Get | GetPartyPhoneRequest | Live verified HTTP 200 / success=true; `data.partyPhones`, ID `partyPhoneId`; fields `partyRef`, `isMain`, `type`, `phone` |
| Customer addresses | POST /api/v1/PartyAddress/Get | GetPartyAddressRequest | Live verified HTTP 200 / success=true; `data.partyAddresss`, ID `partyAddressId`; fields `partyRef`, `isMain`, `type`, `address`, `locationRef`, `zipCode`, `title`, `cityTitle`, `provinceTitle` |
| Products | POST /api/v1/Item/Get | GetItemRequest; itemID, code, title, unitRef, stockRef, saleTypeRef, paging | Live read completed: 13,730 unique items across 138 pages; itemID is numeric. Item/Get includes nested itemStock and priceNoteItem arrays, but the inspected priceNoteItem arrays were empty |
| Stock detail | POST /api/v1/ItemStock/Get | GetItemStockRequest | LIVE VERIFIED HTTP 200 / success=true; `data.itemStocks`, ID `itemStockID`; fields `itemRef`, `stockRef`, `stockCode`, `stockTitle`, `itemTitle`, `itemCode` |
| Stock summary | POST /api/v1/ItemStockSummary/Get | GetItemStockSummaryRequest; stockRef, itemRef, tracingRef, unitRef, fiscalYearRef, paging | Live read completed: 10,426 unique rows across 105 pages; data.itemstocksummary and itemStockSummaryID confirmed. Quantity fields include quantity, inputQuantity, outputQuantity, saleQuantity, saleWithReserveQuantity |
| Warehouses | POST /api/v1/Stock/Get | GetStockRequest | Live read completed: 2 warehouses; data.stocks and stockID confirmed, with code, title, isActive |
| Units of measure | POST /api/v1/Unit/Get | GetUnitRequest | Live verified HTTP 200 / success=true; `data.units`, ID `unitID`; field `title` |
| Sale types | POST /api/v1/SaleType/Get | GetSaleTypeRequest | Live verified HTTP 200 / success=true; `data.saletype`, ID `saleTypeId`; fields `number`, `title` |
| Customer/item groupings | POST /api/v1/Grouping/Get | GetGroupingRequest | Group type/filter semantics and response shape not yet verified |
| Geographic locations | POST /api/v1/Location/Get | GetLocationRequest | Live verified HTTP 200 / success=true; `data.locations`, ID `locationId`; fields `title`, `parent` |
| Currencies | POST /api/v1/Currency/Get | GetCurrencyRequest | Live verified HTTP 200 / success=true; `data.currencys`, ID `currencyID`; field `title` |
| Price rows | POST /api/v1/PriceNoteItem/Get | GetPriceNoteItemRequest; itemRef, saleTypeRef, priceNoteItemID, paging | Direct endpoint returned HTTP 400; inspected all 13,730 Item/Get rows and found zero nested priceNoteItem rows. Price synchronization remains blocked; do not fabricate prices from Item.fee or other fields |
| Proformas / quotations | POST /api/v1/Quotation/Get | `{take,skip}`; `data.quotations`; stable ID `quotationID`; nested `quotationItem` / `quotationItemID` | Operator live probe 2026-12-29: HTTP 200, success=true; document fields and 10 line items observed. Imported read-only to source-owned sales document tables after migration 0016; no save/convert flags sent |
| Final invoices | POST /api/v1/Invoice/Get | `{take,skip}`; `data.invoices`; stable ID `invoiceID`; nested `invoiceItem` / `invoiceItemID` | Operator live probe 2026-12-29: HTTP 200, success=true; document fields and 10 line items observed. Imported read-only to source-owned sales document tables after migration 0016; no write/issue flags sent |
| Returned invoices | POST /api/v1/ReturnedInvoice/Get | `{take,skip}`; `data.returninvoices`; stable ID `returnedInvoiceID`; nested `returnedInvoiceItem` / `returnedInvoiceItemID` | Operator live probe 2026-12-29: HTTP 200, success=true; document fields and line-item shape observed. Imported read-only to source-owned sales document tables after migration 0016 |

## Important Swagger limitations

- Several GET-named operations are exposed as HTTP POST. The verb alone does not establish read-only behavior; only the exact Get operations above are candidates, and they must be live-probed before enabling unattended reads.
- The supplied Swagger export advertises application/octet-stream for several 200 responses even though the observed Party/Get endpoint returned a JSON envelope. Do not infer a shared JSON response schema from the request DTOs.
- Request DTOs are not response DTOs. Do not infer line-item tables, nested relation names, stable external IDs, or CRM destination columns from request schemas.
- Quotation/Get includes optional flags named autoCreateAccountingVoucher and autoCreateReceiptAfterInvoice in its request DTO. Do not send these flags; omit them entirely until the vendor confirms their semantics and the endpoint is proven side-effect-free.
- PriceNoteItem/Get remains blocked by the observed upstream SQL transaction error. Retry only as a read probe with bounded backoff; do not use undocumented legacy Plugin endpoints as fallback.
- Save/Delete/ToInvoice and GenerateItemPriceQuantity are explicitly outside this read-only integration.

## Implementation order and release gates

1. Use the operator-approved gateway origin; the application rejects other HTTP origins.
2. Probe each selected Get endpoint independently using an operator-authorized account. Record HTTP status, application status, response content type, envelope keys, array key, stable ID field, row count, and a redacted sample. Never persist credentials/JWT in logs.
3. Add a resource to the worker allowlist only after its response contract and stable external key are confirmed.
4. Model prerequisites explicitly: stock rows require products + warehouses; prices require products + sale types + customer grouping (and units where the returned price row references them); quotations/invoices require customers + products + units + currencies + sale types.
5. Persist each resource independently with source_system='sepidyar_v1', source_binding, external ID, generation, and read timestamp. Use a transaction per resource so one source failure does not invalidate other successful resources.
6. Keep imported source documents read-only and visibly distinguish them from CRM/site-originated proformas and invoices.
7. Upsert into operational tables only after a schema audit proves the destination table, constraints, uniqueness rules, and ownership policy. Preserve manually maintained CRM records and A–E price lists.
8. Remove resource-count limits only after the complete verified allowlist and dependency graph are represented consistently in UI, API validation, and database constraints.

## Current release decision

Not production-ready. The current PR is an isolated adapter/probe foundation. It is not a complete durable sync implementation and must not be merged or deployed as completion of the requested integration. No production migration or deployment is authorized by this document. The counts above are from the operator's 2026-12-28 read-only inspection; they are evidence for the inspected account and are not permanent expected counts.


## Durable V1 sync implementation status (2026-12-28)

The branch now contains a durable, per-resource sync path for eleven live-verified read resources:
- AES-256-GCM encryption of username/password using the mandatory server-only `CRM_SEPIDYAR_V1_ENCRYPTION_KEY` (32 bytes, base64 or 64-character hex). The JWT is still obtained afresh for each sync and is never persisted.
- Super-admin-only endpoints: `GET /api/crm/sepidyar-v1/status`, `POST /api/crm/sepidyar-v1/configure`, and `POST /api/crm/sepidyar-v1/sync`.
- Configuration verifies JWT login before persisting the encrypted credentials and selected resource allowlist.
- A production PostgreSQL worker runs every 60 seconds, uses a database lease, and syncs each resource independently.
- Successful resources atomically replace their own last-good snapshot; failed resources update only their own status and preserve their last-good snapshot.
- Lease ownership and generation are checked before committing a resource snapshot to prevent an old worker from overwriting a newer configuration.
- A dedicated Persian RTL V1 panel is mounted in the Sepidyar connection page. Eleven independently verified sources are available; each dataset is fetched only when its section is opened.

Operational prerequisite: configure `CRM_SEPIDYAR_V1_ENCRYPTION_KEY` as a stable server-only secret before enabling this service. Do not put it in Vite/client environment variables, repository files, or logs. The fixed HTTP gateway and existing HTTPS origins are supported; migration 0014 updates the origin constraint without modifying existing records.

Important scope boundary: this phase persists source snapshots and reports per-resource status. It does NOT yet upsert product, stock, warehouse or imported customer rows into every operational CRM table. It must not be described as complete operational module integration until those mappings and read paths are separately implemented and verified.


## Resource selection cap correction

The native V101 connector inventory contains 13 declared resources. The former seven-resource cap has been raised to all 13 in:
- `crm/server/sepidarV101Customer.ts` (server-side allowlist size),
- `crm/src/components/SepidarResourcesPreviewPanel.tsx` (UI selection limit),
- additive migration `0011_crm_sepidar_unlimited_resource_selection.sql` (PostgreSQL constraint).

The separate JWT V1 adapter now contains eleven independently live-verified resources. Grouping and PriceNoteItem remain blocked; Quotation, Invoice and ReturnedInvoice have not yet passed live response-contract verification. The 13-source V101 selection change does not assert that all 13 JWT V1 endpoints are verified.


## Customer source identity

Imported Party/Get contacts are now stored with `crm.contacts.source_system='sepidyar_v1'` and a stable `external_id` derived from the source binding plus `partyId`. Migration `0012_crm_sepidyar_v1_contact_source.sql` extends the existing source-system check without changing existing values. The contact importer updates only records already owned by `sepidyar_v1`; a matching manually owned CRM accounting code is treated as a conflict, not adopted or overwritten.


## Normalized product and inventory destinations

Migration `0013_crm_sepidyar_v1_operational_reference_tables.sql` adds source-owned relational destinations based on the observed live response fields:
- `crm.sepidyar_v1_products`: itemID, code, title, unit, unitRef, saleUnitRef, sellable and isActive.
- `crm.sepidyar_v1_warehouses`: stockID, code, title, phone, address, accountSLRef and isActive.
- `crm.sepidyar_v1_stock_balances`: itemStockSummaryID, itemRef, stockRef, tracingRef, unitRef, fiscalYearRef, quantities and the returned item/stock/unit/fiscal-year labels.

All three retain `source_binding`, external IDs, generation and read timestamp. The original source records remain in the dedicated last-good JSON snapshot table; the operational tables themselves contain only normalized relational columns. Stock rows have foreign keys to the same source's product and warehouse rows; selection automatically requires both dependencies and the worker processes products, warehouses, then stock. These source-owned tables do not overwrite manually curated `crm.price_list_items` or A–E prices. The remaining work is to connect the CRM catalog, inventory and sales screens to these verified source tables through explicit read paths.


## CRM module read paths

The normalized V1 source tables are now exposed through the super-admin read-only paginated route `GET /api/crm/sepidyar-v1/resources/:resource`. The catalog view in Price Lists displays V1 products separately from manually curated A–E price rows; the Orders/Supply view displays V1 warehouses and stock balances separately from native V101 snapshots and manual supply requests. These screens cannot edit source rows or write back to Sepidyar.


## Additional live-verified V1 reference reads (2026-12-28)

The operator's live read-only probe confirmed HTTP 200 and JSON envelopes for:
- PartyPhone/Get: `data.partyPhones`, stable key `partyPhoneId`, relation `partyRef`.
- PartyAddress/Get: `data.partyAddresss`, stable key `partyAddressId`, relation `partyRef`.
- ItemStock/Get: `data.itemStocks`, stable key `itemStockID`, relations `itemRef` and `stockRef`.
- Unit/Get: `data.units`, stable key `unitID`.
- SaleType/Get: `data.saletype`, stable key `saleTypeId`.
- Location/Get: `data.locations`, stable key `locationId`, hierarchy field `parent`.
- Currency/Get: `data.currencys`, stable key `currencyID`.

These seven resources are enabled as read-only, paginated source records in the dedicated Sepidyar integration panel. Their observed fields are stored in typed relational columns in `crm.sepidyar_v1_reference_records`, uniquely keyed by `(source_binding, resource, external_id)`. A repeated import with an existing key uses `ON CONFLICT DO UPDATE`; it refreshes the same source-owned row without creating a duplicate. CRM-managed commercial fields and manually maintained records remain outside this update boundary. No JSON/JSONB payload column is introduced. Product, warehouse and stock normalized tables and the original source snapshots likewise preserve first-imported records on duplicate keys. Repeated customer imports update only source-owned identity/profile fields on the exact linked `sepidyar_v1` contact; price lists, grade, owner, portal settings and manually maintained CRM fields remain untouched.

Still blocked pending a successful live read and stable ID confirmation:
- Grouping/Get: live HTTP 500.
- PriceNoteItem/Get: live HTTP 400 / application SQL transaction error.
- Quotation/Get, Invoice/Get, ReturnedInvoice/Get: Swagger request contracts exist, but no verified live response envelope, row array key, line-item contract, or stable response ID is recorded yet. Do not activate background imports or infer table structures until these are verified.

This inventory does not declare the entire Sepidyar integration complete. Production rollout remains gated on the isolated PostgreSQL and frontend checks for PR #647, then live verification of the remaining document and pricing endpoints.


## Live probe confirmation — seven additional reference endpoints (2026-12-28)

The operator supplied a redacted live probe confirming HTTP 200, `success=true`, and `statusCode=200` for PartyPhone/Get, PartyAddress/Get, ItemStock/Get, Unit/Get, SaleType/Get, Location/Get and Currency/Get. Their array keys, stable IDs and observed fields are recorded in the endpoint table above. Grouping/Get returned HTTP 500 / `success=false`; PriceNoteItem/Get returned HTTP 400 with application status 500 and `sqlError=true`. Quotation/Get, Invoice/Get and ReturnedInvoice/Get remain unverified; they must not be added to the allowlist until live envelopes, line-item shapes and safe read behavior are confirmed.


## Customer and operational module reference integration (2026-12-29)

- Customer profile: linked, source-owned PartyPhone and PartyAddress rows are fetched only after opening their respective disclosure. The server resolves the CRM contact ID to its exact external Party ID for the active source binding, then filters the reference rows by both source binding and party ID. A missing or differently bound contact returns an empty not_linked result, never the unfiltered data. Access remains restricted to super-admin or staff with contacts:view and all-record data scope; a restricted-scope user is not granted new global contact visibility.
- Supply: item-to-warehouse relationships and units are available in the inventory tab as on-demand read-only tables.
- Price lists: units, sale types and currencies are available in the price-list screen for authorized staff; they do not fill or change manual A–E prices.
- The integration regression test imports two distinct parties' reference rows and verifies that the linked customer reads only its own records, with a different source binding and missing contact rejected.
- Grouping, prices and source sales documents remain blocked. No pending Get endpoint is added to the unattended worker and no mutation API is used.

## Live-verified sales documents and customer dossier integration (2026-12-29)

The operator supplied a read-only live probe for all three exact Get endpoints:
- Quotation/Get: HTTP 200, success=true, response array at `data.quotations`, stable key `quotationID`, nested line array `quotationItem` with `quotationItemID`.
- Invoice/Get: HTTP 200, success=true, response array at `data.invoices`, stable key `invoiceID`, nested line array `invoiceItem` with `invoiceItemID`.
- ReturnedInvoice/Get: HTTP 200, success=true, response array at `data.returninvoices`, stable key `returnedInvoiceID`, nested line array `returnedInvoiceItem` with `returnedInvoiceItemID`.

The inspected sample contained 10 quotation items, 10 invoice items and one returned-invoice item. Document headers include customerPartyRef, number, date, currencyRef, saleTypeRef, totals, discounts, tax, creator/modifier and closed state. Line rows include stable line ID, rowID, itemRef, stockRef, quantity, fee/price, discount, tax, unit and item labels. Optional fields remain nullable because the three document types do not return identical field sets. The scalar line fields observed in the probe are mapped to typed columns, including bilingual description, quotation-line reference, product-pack fields, VAT-effective/ineffective additions and invoice readiness flags. The nested `stocks` arrays were observed but their child-object schema was not included in the probe output; they are deliberately not flattened or discarded as if fully understood. A further redacted read-only probe is required before that nested allocation detail can be declared complete.

Implementation added on top of current main:
- Read-only pagination for these three Get resources; the request body contains only take/skip. No Save, Delete, ToInvoice, receipt, auto-create or other side-effect flags are sent.
- Additive migration 0016 creates typed relational source-owned header and line tables. No raw JSON document payload is persisted.
- Source identity is (source_binding, resource, external_id); repeated imports update only those source-owned rows and replace that document's source-owned line rows transactionally. CRM-created proformas and invoices remain in their native tables and are not overwritten.
- The worker requires customers, products, warehouses, units, sale types and currencies before enabling any of the three document resources.
- A customer-scoped, read-only API resolves the exact linked sepidyar_v1 contact to its stable Party ID and returns only documents for that party. Financial fields are omitted for staff without financial visibility.
- The customer dossier has a distinct “Sepidyar documents” section, separate from CRM-issued proformas/invoices.
- PostgreSQL integration coverage verifies all three document types, line persistence, customer filtering and idempotent repeat import.

Remaining release gates: CI on this branch, applying migrations 0015 and 0016 to the production CRM database through the approved CRM-only release path (0015 creates the missing seven-resource reference table; 0016 extends the allowlist and creates document tables), selecting the three resources in the V1 panel, and verifying the live per-resource counts plus customer dossier visibility. The live probe itself verifies one sample page per endpoint; it does not establish total historical document counts or prove that every possible nested vendor field has been mapped.


## Document-line warehouse observations (operator probe, 2026-12-29)

The follow-up read-only live probe returned 20 quotations (63 line items, 49 nested stock rows) and 20 invoices (51 line items, 51 nested stock rows), both HTTP 200 / success=true. The verified child fields are itemStockSummaryID, stockRef, itemRef, tracingRef, order, unitRef, inputQuantity, outputQuantity, quantity, saleQuantity, saleWithReserveQuantity, fiscalYearRef, feedFromClosingOperation, itemTitle, itemCode, stockCode, stockTitle, unitTitle and fiscalYearTitle. Several labels and tracingRef were null. Counts are probe observations, not fixed expectations.

Migration 0017 adds a normalized source-owned stock child table with a composite parent foreign key and scoped RLS. Each row is a stock observation attached to a document line, not a reservation or stock movement. Missing arrays remain empty; malformed arrays roll back the resource transaction. The dossier renders reported warehouse balances separately from document line quantity. The returned-invoice child array remains unverified and is not mapped. Production application still requires explicit approval and the migration/restore gate.


### Production response-envelope correction (2026-12-29)

The operator's live read-only follow-up confirmed the direct response arrays `root.data.quotations`, `root.data.invoices`, and `root.data.returninvoices` for all three endpoints, each returning 20 records at take=20/skip=0 and 100 at take=100/skip=0 and take=100/skip=100. The previous nested data.data assumption caused production RESOURCE_SHAPE_INVALID. The parser and fixtures now match the direct arrays; regression tests exercise multiple pages and reject a missing array instead of importing an empty dataset. No database migration or source mutation is required.
