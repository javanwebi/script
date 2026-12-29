# Sepidyar v1 Operational Sync — Phase 0 Findings

Date: 2026-12-28
Repository: javanwebi/script
Implementation branch: feat/sepidar-v1-operational-sync
Base: main

## Objective

Make the selected Sepidyar resources feed their corresponding operational CRM modules. The connection page must not treat a successful preview or a JSON snapshot as completed integration.

## Verified live API observations supplied from the Windows-hosted Sepidyar instance

- Origin: http://78.39.83.109:8585
- Login: POST /api/auth/Authentication/Login; a JWT is returned.
- Swagger security scheme: HTTP Bearer JWT.
- Swagger server: http://78.39.83.109:8585.
- POST /api/v1/Item/Get with query=ItemStockPrice, take=1, skip=0 returned a real active, sellable item (itemID 42617, code 53398).
- POST /api/v1/Party/Get is documented with party filters and take/skip pagination.
- POST /api/v1/PriceNoteItem/Get returned HTTP 400 / statusCode 500 with "This SqlTransaction has completed; it is no longer usable." This is an upstream failure and must not be interpreted as an empty price list.
- POST /api/GetAllItemPrice and /api/GetAllItemQuantity returned HTTP 404, code 404, "کانال یکپارچه‌سازی Plugin فعال نیست." These legacy Plugin routes are unavailable and must not be used as fallback.
- Swagger lists /api/GenerateItemPriceQuantity as POST, but it is not approved for use until its exact contract and read/write side effects are established.

No username, password, JWT, API key, or customer data is included in this document.

## Critical architecture mismatch found in current main

The current CRM durable sync is wired to the native Sepidar GenerationVersion 101 protocol:
- GET /api/General/GenerationVersion
- GET /api/IsAuthorized
- GET resources such as /api/Items, /api/Customers, /api/PriceNoteItems

The verified live API supplied above is a different Sepidyar gateway contract:
- POST /api/auth/Authentication/Login
- POST /api/v1/Item/Get, /api/v1/Party/Get, and other v1 endpoints
- Authorization: Bearer JWT

The two protocols must remain separate adapters. Do not send v1 credentials or requests through the native v101 signer, and do not infer that the native v101 resource endpoints exist on this gateway.

## Current implementation gaps

1. crm/server/sepidarSync.ts writes only snapshots through its sink.
2. crm/server/sepidarDurableSync.ts persists encrypted credentials and snapshots in crm.sepidar_sync_config and crm.sepidar_sync_snapshots, but does not upsert the selected resources into operational CRM tables.
3. crm/database/migrations/0006_crm_sepidar_sync.sql caps selected resources at seven.
4. The central resource UI also caps selection at seven.
5. The gateway-v1 code is currently a bounded probe only; it is not connected to the durable sync worker.
6. Existing native v101 resource projections are not valid mappings for the v1 response objects without a separate v1 schema/normalization layer.

## Required implementation design

### Adapter and authentication
- Introduce an explicit v1 adapter with fixed, allowlisted paths and POST only where the verified Swagger contract requires POST.
- Store the source account identity and credentials encrypted at rest; never store the JWT as a permanent credential.
- Obtain a fresh JWT through the login endpoint on each worker cycle (or refresh only if the upstream contract documents a refresh flow).
- Validate HTTP status, application success/statusCode, response envelope, pagination, row limits, payload size, and stable external identifiers.
- Treat upstream transaction errors, 404 Plugin-disabled errors, auth failures, and malformed payloads as failed reads; never replace the last known good data with an empty snapshot.
- Never call GenerateItemPriceQuantity until its side effects are proven read-only.

### Resource-to-CRM mapping
- Customers: source identity mapping into crm.contacts with explicit conflict detection; do not overwrite CRM-owned fields or credit policy.
- Products: dedicated source catalog/read model keyed by Sepidyar itemID and code; preserve Sanat Pish catalog ownership and website SKU data.
- Prices: source price observations/read model keyed by source price ID, item, unit, sale type, and customer group. Do not overwrite CRM price grades A–E or approved website prices.
- Warehouses and stock: source warehouse and stock-balance read models keyed by source IDs; never overwrite CRM reservations, procurement, or fulfillment state.
- Proformas and invoices: source document headers and lines stored separately from CRM-created/site-created proformas and final invoices; link customer and item identities only after unique matches.
- Reference data: separate source reference tables/read models for units, item properties, customer groups, sale types, currencies, and administrative divisions.
- Use source system + source account binding + external ID unique constraints for idempotency.

### Scheduling and consistency
- Worker cycles must be durable, non-overlapping, leased, bounded, and observable.
- Process independent resources independently; a failure in one resource must not erase or block successful resources.
- Use transactional upserts per resource and preserve the last good committed state on failure.
- Track last attempt, last success, row count, source read time, generation, error code, and staleness per resource.
- Use incremental sync only if the upstream API provides a documented reliable cursor or modified-since field. Otherwise use bounded full reads and compare stable IDs/hashes.
- Source deletions must be handled only when the upstream API provides a complete authoritative snapshot or deletion marker. Never infer deletion from a partial response.

## Acceptance criteria

- Selecting any resource enables that resource's adapter, sync status, persistence, and correct CRM module read path.
- All available resources can be selected; worker batches them safely instead of imposing an arbitrary seven-resource UI limit.
- Repeated cycles create no duplicates.
- A source update is reflected in the correct CRM module after the next successful cycle.
- A failed/partial cycle preserves the last good data and visibly marks the affected resource stale/failed.
- No CRM-owned price, order, reservation, payment, or fulfillment state is overwritten.
- All integration tests pass before merge; production deployment remains a separate explicit approval.


## Phase 1 implementation — read-only V1 transport

Branch `feat/sepidar-v1-operational-sync` now contains:

- `crm/server/sepidyarV1ReadClient.ts`: a separate V1 adapter. It logs in once per read cycle, obtains a short-lived JWT, and reads only the allowlisted Party/Get, Item/Get, ItemStockSummary/Get, and Stock/Get resources.
- Pagination is sequential (100 rows/page), bounded (100,000 rows/resource), duplicate IDs are checked, and each resource response must match its verified envelope and stable ID field.
- HTTP is refused except HTTPS or the exact previously operator-approved host with an explicit test-only opt-in. Credentials and JWTs are never logged or returned.
- A failed HTTP/application response, malformed envelope, duplicate conflict, timeout, or response-size overflow raises an explicit error. The caller must not replace a last-good snapshot on these errors.
- `crm/tests/sepidyar-v1-read-client.test.ts`: mocked contract tests for login, bearer authorization, all four resource envelopes, error handling, duplicate identities, invalid origins, and test-only HTTP.
- The isolated CRM PostgreSQL workflow now runs this client test when a PR is opened.

Phase 1 deliberately does not enable production polling, store credentials, write CRM records, or deploy anything. The client contract is implemented, but the live test still needs to run against CI and then be exercised against the real Windows gateway. The observed PriceNoteItem/Get SQL transaction failure remains blocked; it is not silently mapped to an empty price feed.

## Next phase

Phase 2 will add a separate encrypted V1 connection configuration, durable lease/worker, per-resource last-good snapshots and statuses, then connect the verified source records to CRM-owned read models without overwriting local sales, pricing, payment, stock reservation, or fulfillment data.


## Phase 2 foundation — isolated durable storage

Added `crm/database/migrations/0010_crm_sepidyar_v1_sync.sql` with three dedicated tables:
- `crm.sepidyar_v1_sync_config`: encrypted credential blob, HTTPS-only origin, selected resources, generation and lease.
- `crm.sepidyar_v1_sync_resource_state`: independent last-attempt/last-success/error/row-count status for each source.
- `crm.sepidyar_v1_sync_snapshots`: per-resource last-good JSON snapshot, source read time, generation and row count.

The new schema is separate from the native V101 `sepidar_sync_*` tables. It enables RLS, revokes PUBLIC privileges, and rejects plaintext HTTP origins. The isolated PostgreSQL workflow applies and verifies this migration.

This is storage only: the production worker and authenticated configure/status endpoints are not wired yet. The live Windows gateway is currently HTTP, so a production durable connection must wait until HTTPS or a private authenticated tunnel is established. The exact HTTP host remains available only to explicitly opted-in tests; do not persist credentials or enable background sync over public plaintext HTTP.

## Operator-approved HTTP gateway update

The earlier HTTPS-only gate is superseded for the exact existing gateway `http://78.39.83.109:8585`. Production V1 configuration, login and worker reads accept this origin without a test flag; all other HTTP origins are rejected. Migration 0014 updates the database constraint. HTTP is plaintext in transit; credential encryption at rest and read-only endpoint restrictions remain unchanged.
