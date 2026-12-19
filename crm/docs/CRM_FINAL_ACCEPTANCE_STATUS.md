# CRM acceptance status — 2026-12-17

## Decision

**Not fully accepted for operational use or deployment.** PostgreSQL persistence code and a dedicated disposable-PostgreSQL CI workflow have been added, but this turn has not yet received the results from GitHub Actions. No production service, operational database, VPS, Nginx, live customer data, Sepidar account, credentials, payment, or SMS endpoint was accessed. No production schema change, data deletion, migration, merge, or deployment was performed.

## Delivered in source

- Selective PostgreSQL foundation from commit `17b7aeeda018cfdeef5c583f97137ba1dbbaa51f` was brought into the current CRM without replacing its current route/UI tree or data contracts: relational mapper/snapshot, transactional repository, request-scoped adapter, importer/preflight, base schema plus additive shipping/quote/settlement/price-policy migrations, and focused tests.
- `crmRepo` now accepts a repository adapter. CRM HTTP API requests can opt into PostgreSQL via `CRM_RUNTIME_BACKEND=postgres`; successful responses wait for the database commit, failed responses roll back staged changes, and stale writes return conflict instead of silently overwriting newer data. The Sanatpish poller uses the same snapshot boundary when this mode is enabled.
- PostgreSQL production configuration requires `DATA_BACKEND=postgres`, `DATABASE_SCHEMA=crm`, explicit `DATABASE_ENV`, a dedicated `DATABASE_URL`, TLS, and a matching `CRM_DATABASE_NAME`. Production startup refuses to use the JSON repository by default. PostgreSQL HTTP restore is explicitly disabled; restore requires an offline verified maintenance procedure.
- PostgreSQL credential fields are mapped as external secret references; the repository resolves integration secrets from server environment variables and does not persist the secret plaintext in relational fields.
- `.github/workflows/crm-postgres-isolated.yml` creates its own disposable PostgreSQL 17 service/database and checks schema, mapping, full CRM snapshot round-trip, runtime transaction/rollback, and additive sales/shipping migrations. It does not target any operational database. Existing workflows/tests were not removed or weakened.
- Sepidar behavior remains read-only: the existing worker core uses explicitly configured V101 GET operations, coalesces polling, validates complete snapshots, and retains last-good data on failures. No Sepidar POST/PUT/PATCH/DELETE was introduced or sent.

## Local verification for this change

- `npm --prefix crm run lint` passed after the adapter, route, runtime, importer, and dedicated-database guard changes.
- 53 focused CRM tests passed, covering the PostgreSQL mapper/snapshot/runtime adapter, CRM authorization/pagination, read-only Sepidar endpoints and mocked GET polling.
- `python3 -m unittest ops.test_deploy_crm_bundle` passed (8 tests), including the revised dedicated-database/TLS deployment guard.
- An exploratory grouped run of the imported migration-preflight tests exposed two assertions that depend on `ops/crm-readonly-vps-preflight.sh`, which is absent in this branch. That unrelated test module is not part of this change; no existing test was removed or weakened.
- No local PostgreSQL server/client is installed, so actual PostgreSQL integration tests have not run locally. Complete builds were not run locally, by instruction.

## Remaining acceptance blockers

1. **CI result is required.** The newly added PostgreSQL service workflow must pass against the exact pushed commit. Until then, the live PostgreSQL schema/round-trip/transaction behavior is unverified.
2. **No operational source export or import approval.** The relational map and importer have not been reconciled against real CRM records. Do not execute the importer or migration against an operational database; preserve all source files/backups and require a separate reviewed, resumable, non-destructive plan.
3. **Sepidar credential durability and deployment are incomplete.** Credentials for the current V101 read-session flow are held only in process memory; host configuration contains protocol metadata/public key, not durable private credentials. There is no deployed worker, durable selected-resource configuration, or PostgreSQL snapshot sink wired into startup. No confirmed vendor contract/operational credentials were supplied for any additional endpoints, so none were guessed. The read-only worker tests are mocked and do not prove connectivity to a live instance.
4. **Freshness is not yet enforced end-to-end.** Source read timestamps exist in the worker core, but quote/order/payment workflows do not yet block on persisted source freshness/unavailable snapshots using real PostgreSQL-backed Sepidar data.
5. **Full sales acceptance remains incomplete.** Current CRM business routes were retained and continue to pass focused tests, but the complete customer-to-quote-to-finance-to-order-to-inventory-to-shipment/return lifecycle has not been exercised end-to-end against the new PostgreSQL runtime and authoritative source data.
6. **Explicit production approval is absent.** No DB provisioning, cutover, migration/import, deployment, or production verification is authorized or performed in this work.

## Safe next steps

- Wait for the isolated PostgreSQL GitHub Actions job and fix any failures without weakening existing checks.
- Review transaction behavior for all current routes and edge cases (including backup and external side effects) before enabling `CRM_RUNTIME_BACKEND=postgres` operationally.
- Obtain an authorized non-production CRM export and documented Sepidar API contract/credential lifecycle. Add durable server-managed secret references, PostgreSQL snapshot storage/fencing, freshness gating, and deterministic integration tests without sending non-GET requests to Sepidar.
- Complete workflow-level sales acceptance and reconciliation before any owner-approved cutover. Do not deploy or mutate production as part of this PR.
