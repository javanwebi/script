# CRM database foundation — shared Supabase database

**Status: design and migration draft. Do not run this migration yet.**

CRM must use the **same existing Supabase PostgreSQL database** already used by `sanatpish.com`. The CRM data belongs in a private `crm` schema inside that database. Do not create a second PostgreSQL server, database, Docker container, network, volume, or independent Supabase project.

## Current implementation status

- Existing CRM route handlers retain the synchronous `CrmRepositoryAdapter` domain interface. The draft operational branch installs a request-scoped PostgreSQL adapter at the HTTP boundary: it loads an isolated relational snapshot, commits changes in an awaited PostgreSQL transaction before a success response, and rejects stale concurrent writes. Production activation and deployment remain gated; local development and the isolated read-only preview still use the JSON repository.
- The CRM auth runtime has been changed in the development branch to use the website's Supabase Auth cookies and PostgreSQL-backed staff, role, department, session-metadata, approval and audit queries. This code requires the `crm` schema migration before it can run.
- Staff passwords, access tokens and refresh tokens are no longer part of the CRM target schema or browser API contract.
- The SQL file in `migrations/` remains a guarded relational schema migration. The draft runtime adapter is code-reviewed and CI-tested, but it is not proof that the live CRM service has switched to PostgreSQL; that requires a verified source import and an explicit production cutover.
- No migration, data import, credential change, deployment, or production database operation has been performed.

## Target architecture

- One Supabase PostgreSQL database, shared with the website.
- Website-owned identity remains in Supabase Auth (`auth.users`) and `public.user_profiles`.
- CRM operational data and staff RBAC live in the private `crm` schema.
- **No cross-schema foreign keys:** tables in `crm` must not declare foreign keys to `public` or `auth`. Website-owned identities and canonical site entities are linked through direct in-process backend/repository calls and validated in application code. Foreign keys are allowed only between CRM-owned tables.
- Each CRM staff record stores a unique UUID in `crm.staff_users.auth_user_id`; the shared backend validates it against Supabase Auth. There is deliberately no database foreign key from CRM into `auth.users`.
- Supabase Auth owns password verification, access tokens, refresh tokens, and session revocation. CRM must not store password hashes or raw access/refresh tokens.
- The browser talks only to the CRM API. Database credentials and the Supabase service-role key remain server-side.
- The CRM application runtime must use a restricted database role; schema migration privileges must not be available to the runtime.

## Required environment

Use the existing server-side database configuration from the root application. In production, the root database guard expects:

- `DATA_BACKEND=postgres`
- `DATABASE_SCHEMA=adopted`
- `DATABASE_ENV=production`
- `DATABASE_URL` (server-only)
- `DATABASE_SSL=require`

Supabase Auth configuration is server-only:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` (or the existing supported anon-key alias)
- `SUPABASE_SERVICE_ROLE_KEY` only for server-side staff provisioning and administrative operations

Never put `DATABASE_URL`, the service-role key, or any secret in Vite/browser variables.

## Safe implementation sequence

1. Review the existing website database schema, current migration history, role grants, and backup/restore procedure.
2. Review the CRM relational migration against the existing database. It must be additive, private, and must not alter or recreate website tables.
3. Apply the `crm` schema only after explicit approval and a verified backup. The migration must refuse to run if the expected Supabase website schema is absent or if a `crm` schema already exists.
4. Rehearse and apply the reviewed schema only after explicit approval and a verified backup.
5. Validate the new Supabase Auth login, shared HttpOnly cookie refresh, staff provisioning, PostgreSQL RBAC, data-scope checks, account disablement and CRM session deny-list against the migrated schema.
6. Migrate legacy staff, roles and departments; reconcile identity links with `auth.users` and reject orphaned or duplicate accounts.
7. Rehearse the guarded import against a protected copy of the real CRM source. The draft importer now checks every mapped table, verifies a full normalized source-to-PostgreSQL round-trip, and confirms that direct-runtime tables are preserved.
8. Validate every CRM HTTP route, Supabase Auth/RBAC boundary, webhook idempotency, concurrent-write handling, financial totals, backup/restore procedure and performance before switching the live service to `CRM_RUNTIME_BACKEND=postgres`.
9. Keep JSON files and backups intact until reconciliation is signed off. Deploy only after CI, migration rehearsal, rollback rehearsal, and explicit owner approval.

Before any VPS data migration or cutover discussion, run the [read-only VPS preflight](./VPS_READ_ONLY_PREFLIGHT.md). It inspects source candidates and the shared website database without changing files, containers, services, or database rows.

## CRM schema migration commands

The CRM schema has a separate, guarded migration runner:

```bash
npm run crm:db:plan
npm run crm:db:migrate
```

The plan command is read-only. The apply command refuses to proceed unless the target is the existing adopted Supabase database, the expected website identity tables exist, the CRM schema is not already present, and all of the following are supplied:

- `CRM_SCHEMA_MIGRATION_APPROVED=yes`
- `REVIEWED_PLAN_SHA256` exactly matching the latest reviewed plan
- `VERIFIED_BACKUP_PATH` as an absolute path to a non-empty database backup
- `VERIFIED_BACKUP_SHA256` matching that backup

The apply runner takes a PostgreSQL advisory lock, recomputes the plan under the lock, runs the schema in one transaction, checks the resulting table count, and records the CRM schema version. It does **not** import customer or operational data and does **not** switch the CRM runtime from JSON to PostgreSQL. Do not supply the approval variables until the owner has reviewed the exact target and backup.

## Read-only migration preflight

The branch now includes a read-only source/database inspection command:

```bash
CRM_JSON_SOURCE=/absolute/path/to/crm-db.json npm run crm:db:preflight
```

It validates the CRM snapshot version and required collections, duplicate business identifiers, customer/deal references, mapping-document coverage, target table/column presence, and whether mapped business tables are empty. It separately inventories the three direct-runtime tables and reports their existing row counts without overwriting them. It reports row counts and a SHA-256 fingerprint, never customer names, phone numbers, passwords, API keys, or secret values. It performs **zero writes**.

Run it first against a protected copy of the real CRM JSON backup and the existing Supabase database after the reviewed CRM schema has been installed in a non-production rehearsal environment. The command intentionally exits non-zero for invalid source references, missing schema/table/columns, or occupied business tables. Authentication-owned staff/role/session tables are excluded from the empty-table check because the new Supabase Auth setup creates those records.

This is a preflight only; it is not the data importer and does not switch the CRM runtime away from JSON. Do not remove the JSON source or backups based on a successful preflight alone.

## Explicitly prohibited at this stage

- Do not run `provision-crm-db.sh`; it is intentionally disabled.
- Do not create a separate `sanatpish_crm` database.
- Do not apply the draft migration to production yet.
- Do not point CRM at a different PostgreSQL URL or a different Supabase project.
- Do not remove `crm-db.json` or any backup until data migration and reconciliation are complete.
- Do not deploy or modify the live website as part of this foundation work.

## Guarded relational data import (new draft tooling)

The branch adds a separate import planner and a guarded one-time importer for the normalized tables described in \`POSTGRESQL_FIELD_MAPPING.md\`.

- \`npm run crm:db:import:plan\` reads the protected CRM JSON source, validates the complete mapping against the installed private schema, checks staff UUIDs against \`auth.users\`, reports row counts, and verifies that operational target tables are empty. It performs zero writes.
- \`npm run crm:db:import\` is the apply command. It refuses to run unless \`CRM_DATA_IMPORT_APPROVED=yes\`, \`CRM_REVIEWED_IMPORT_PLAN_SHA256\` exactly matches the reviewed plan, and \`VERIFIED_BACKUP_PATH\` plus \`VERIFIED_BACKUP_SHA256\` identify a non-empty, hash-verified database backup.
- Secrets are never copied from the JSON source. Secret fields are converted to server-side \`env:VARIABLE_NAME\` references and the required environment variables must already exist. One-time share/invite tokens are stored only as SHA-256 hashes. Legacy password hashes and CRM bearer-token hashes are excluded.
- The importer inserts into normalized CRM tables in foreign-key order, uses a single transaction, verifies row counts for every mapped table, rehydrates and compares all mapped fields, and reconciles proforma/order/final-invoice financial totals before commit.
- The 134-table schema is classified as 131 legacy-snapshot-mapped tables plus three direct-runtime-managed tables (`website_customer_links`, `website_catalog_links`, `integration_outbox`). The importer inventories and preserves the latter; it never invents them from legacy JSON.
- Existing auth-owned staff/RBAC rows are merged with \`ON CONFLICT DO NOTHING\`; staff identities must already match real \`auth.users\` UUIDs.

**Important:** this importer does not switch the CRM runtime from \`JsonCrmRepository\` to PostgreSQL, does not delete the JSON source or backups, and does not deploy the application. Runtime repository cutover and read/write integration tests remain separate required work. Do not run the apply command against production until the exact plan and backup have been reviewed and explicitly approved.

## Shipping catalog (migration 0002)

`0002_crm_shipping_catalog.sql` is an additive migration for the existing CRM schema, separate from the guarded initial 134-table import. It creates private normalized carrier and service tables with no seeded rates. Review the migration, verify the local website/CRM database backup and rehearse it against a disposable copy before production. It is not automatically run by the 0001 migration runner. The website runtime role needs SELECT on both tables, and the authorized CRM runtime role needs SELECT, INSERT, UPDATE; neither needs DELETE or DDL. Keep PUBLIC and browser database roles denied. Do not apply to a Sepidar database.

CRM staff manage services under Orders / Shipping. The website reads active services only from `GET /api/shipping-catalog` after authentication. Fixed tariffs use integer toman; collect-on-delivery has a zero website shipping charge but does not mean delivery is free. The quote cart estimate is not a payment or order. The order creation gate remains closed for official quotes until server-side rate/revision validation, payment verification and fulfillment handling are implemented.

## Pending official quote checkout (migration 0003)

Apply `0003_crm_quote_checkout.sql` only after 0002 and a reviewed local database backup/rehearsal. It creates normalized pending checkout headers and lines, not official orders or accounting records. The website runtime requires SELECT/INSERT on these tables and read access to the existing address, quote and shipping tables (including row-lock permissions where needed); the CRM finance queue requires SELECT. Do not grant browser/PUBLIC access or apply this migration to Sepidar. `GET/POST /api/quote-checkouts` are internal website endpoints, not Sepidar endpoints. No gateway charge, credit reservation, cheque settlement, invoice creation or final order promotion occurs in this stage. Finance queue access is initially restricted to super-admin pending canonical staff scope mapping. Rehearse authorization, idempotency, exact currency and migration constraints before enabling production.

## Settlement-to-order bridge (migration 0004)

`0004_crm_checkout_settlement.sql` adds a one-to-one settlement reference with unique source/reference, after migration 0003. `server/db/quoteSettlement.ts` is an internal transaction function only. It has NO public HTTP endpoint and NO live caller. Do not enable it until the selected payment provider's server-to-server verification and the authoritative noncash eligibility/authorization and capacity reservation checks are implemented. The evidence object is a contract, not verification by itself. A future adapter must also persist verified evidence independently of promotion so a successfully charged payment that cannot be matched can be reconciled, rather than lost on rollback. Use the same existing public.orders/order_items/payment_attempts tables; do not generate or write official Sepidar invoices. Credit and check authorizations are not cash settlement. No stock or accounting journal entries are made by this bridge. Before enabling production, test exact currency, authorization, concurrent retries, rollback, credit/check capacity, provider reference namespace, order promotion against the full adopted schema, and finance/fulfillment permissions. The accounting order queue is a local read projection; it does not submit an invoice to Sepidar.
