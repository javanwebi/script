# CRM P0 readiness follow-up — 2026-12-18

## Scope and safety

This review is based on the CRM source and disposable local fixtures only. No production database, production service, hosting configuration, VPS, Sepidar mutation endpoint, or customer record was accessed or changed. No migration was applied to an external database.

## Authorization and route handling

- `crmAuthorizationMiddleware` is mounted before the auth and CRM routers. It now recognizes the API prefix case-insensitively, matches static route segments case-insensitively, accepts harmless trailing slashes, and decodes only opaque parameter segments. Encoded API prefixes/separators, encoded static route aliases, malformed/double-encoded IDs, traversal segments, and separator/control characters fail closed.
- Response scoping uses the canonical matched route template, so case and trailing-slash variants do not bypass collection filtering.
- Privileged staff creation, role CRUD, department creation, and staff privilege/department changes now have checks in both the policy middleware and the actual route handlers. Staff who can edit ordinary profiles cannot assign roles, change departments/data scope, grant permissions, change commercial limits, deactivate users, or reset passwords.
- Payment verification uses the distinct finance-approval permission path; finance read capability alone does not approve.
- HTTP fixtures cover sales ownership and ambiguity, parent consistency, finance/warehouse/admin reads, case/trailing-slash/encoded paths, response field allowlists, and denied role/department/privilege mutations with before/after repository assertions.
- Existing department scope is implemented as same-department canonical staff-ID membership; name-only matches remain ambiguous and deny access. Authorization tests exercise department scope and unlinked-child denial.

## Paginated module reads and UI behavior

New permission-checked GET resources are available for contacts, inquiries, deals, proformas, orders, payments, and activities at `/api/crm/modules/<name>`. They support bounded page/pageSize, allowlisted search/sort/filter fields, stable ID tie-breaking, data-scope filtering, a repository revision per page, and financial-read gating. The client API supports abort signals and the main CRM navigation refreshes only the active module using these paginated resources; a revision change across pages prevents a mixed snapshot from committing, and dirty edits prevent replacement.

The existing large modules still have legacy cross-module dependencies and client-side table filters. To avoid silently truncating what users can see, the current App integration drains all pages (500 records/page) for the selected module rather than yet delegating each visible table's page/search controls to the server. The initial/login bootstrap also remains full, and component-level search/filter controls are not all wired to query parameters. Therefore, this is a safe module-specific refresh path and server pagination contract, not a completed bootstrap removal or a fully server-driven grid migration. A follow-up UI pass should move each screen's page/filter state to its module query and reduce the initial bootstrap to workspace summary/config data.

### Isolated payload/request measurement

Using an isolated fixture with 301 contacts visible to the test user:

- Full CRM bootstrap: **134,073 bytes, 1 request**.
- All contacts via the module endpoint at 500/page: **117,010 bytes, 1 request** (one page for this fixture).
- Bootstrap revision poll: **48 bytes, 1 request**.
- The module response was about **12.7% smaller** than bootstrap in this contact-dominated fixture; it avoids unrelated module collections but does not reduce contact data itself. The 48-byte revision response is about **2,793× smaller** than bootstrap. These are serialized endpoint payloads in a local fixture, not production latency, bandwidth, or database performance measurements.

## PostgreSQL runtime compatibility — blocker, no cutover

- The running CRM repository is `JsonCrmRepository` in `crm/server/db.ts`; its persistent path is `CRM_DATA_DIR` (default `data/crm-db.json`). `CrmDatabase` is loaded/migrated as one aggregate object and written via temporary file plus rename. Auth/session, authorization auditing, CRM route handlers, finance/supply, dossiers, operations, and the Sanat Pish client call `crmRepo.read()` / `crmRepo.update()` directly. The class also owns JSON backup/restore/recovery and a per-process write queue.
- The repository has a filesystem signature check for external atomic writes, but there is no cross-process transaction, compare-and-swap, row lock, or serializable operation. Multi-process read-modify-write races and last-writer-wins updates remain possible; generated serials, state transitions, assignments, audit events, and payment/order relationships need transaction-level treatment.
- The CRM server has no PostgreSQL adapter, `pg` import, CRM database URL/storage-driver setting, or CRM package dependency on `pg`. The root website has an unrelated `pg` dependency; that is not proof of CRM runtime compatibility. No code silently selects PostgreSQL today because no PostgreSQL mode exists: current runtime is explicitly JSON-backed (`storageEngine: 'json_repository'`).
- `crm/database/migrations/0001_crm_relational_foundation.sql` and `crm/database/tests/verify_foundation.sql` are a draft schema verification layer (134 tables / 154 foreign keys). The GitHub workflow applies and checks only this schema in a disposable PostgreSQL service. It does not exercise Express repository calls or an importer. `crm/docs/POSTGRESQL_FIELD_MAPPING.md` explicitly leaves undeclared fields, live-data reconciliation, transaction semantics, and importer compatibility unresolved.
- This sandbox has no `psql` or Docker/PostgreSQL server. An embedded PGlite check was attempted, but the migration's explicit `current_database() = 'sanatpish_crm'` guard cannot be exercised by its in-memory default database, and requesting that database at startup did not initialize. No production migration was attempted. The schema adapter/runtime must therefore remain a separate phase.

### Safe PostgreSQL phase proposal

1. Inventory every runtime `CrmDatabase` field and mutation against a sanitized, isolated export; resolve field/null/date/polymorphic/reference constraints and add missing mappings before migration.
2. Define async repository interfaces at route boundaries and implement a PostgreSQL adapter with real transaction scopes, unique/idempotency constraints, transactional serial allocation, optimistic revisions, audited workflow transitions, and explicit retry/error behavior.
3. Build a one-way, resumable importer with reconciliation reports, checksums/counts, no implicit JSON fallback, and a hard startup failure if `CRM_STORAGE_DRIVER=postgres` is selected without a valid database.
4. Add disposable-PostgreSQL integration tests for auth/session, all critical route mutations, concurrent updates, workflow idempotency, backups/recovery, and migration/import rollback. Keep runtime role least-privileged and separate from migration owner.
5. Only after those gates, obtain explicit approval for production backup/maintenance/cutover planning. No destructive migration or deployment belongs in this PR.

## Verification blockers investigated

### Preview-mode tests

The four failures in `crm/tests/crm-preview-mode.test.ts` are pre-existing test/source drift at baseline `57bcbe8553157d38642e365f44331d9c7a7bd856`: the tests require `CRM_PREVIEW_MODE` infrastructure, while the baseline server has no such constant; they also require `ops/deploy-crm-preview-vps.sh`, which is absent at that baseline. No preview deployment behavior was added or loosened here. The tests were left enabled.

### `onnxruntime-web`

The root worker directly imports `onnxruntime-web`, but neither root manifest/lockfile declared it; multiple existing CI/deploy workflows compensated by installing pinned `onnxruntime-web@1.18.0` and copying its WASM files. The dependency is now declared as an exact root dev dependency and lockfile entry, and `scripts/prepare-onnx-runtime-assets.mjs` copies the runtime assets during the standard prebuild. The generated 77 MB WASM files are ignored and not committed.

### Netlify preview

The GitHub status for the baseline reports only the generic `Deploy Preview failed` description; the linked deployment is hosted externally and no build log is exposed through the available GitHub status. `netlify.toml` points to `npm run build`, publishes `dist`, and contains the API proxy plus SPA fallback; this audit did not change Netlify/hosting configuration. The full root build was attempted but its existing prebuild stalled while the POPD asset synchronization steps fetched hash-pinned files from `raw.githubusercontent.com`; the command was stopped at the tool's 900-second limit. That is a plausible build blocker, not a confirmed explanation for the Netlify check. Direct `npx vite build` passed after the missing ONNX package and local runtime assets were supplied. Obtain the Netlify deployment log before changing redirects, headers, or build policy.
