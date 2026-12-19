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

### Runtime architecture evidence and confidence (repository-only)

| Claim | Evidence / exact entry point | Confidence |
|---|---|---|
| The CRM application represented by the checked-out `crm/` source starts at `crm/server.ts` (development) or `crm/dist/server.cjs` (built start target). | `crm/package.json` scripts: `dev: tsx server.ts`, `build: vite build && esbuild server.ts ... --outfile=dist/server.cjs`, `start: node dist/server.cjs`. `crm/server.ts` imports `crmRepo` from `crm/server/db.ts` and mounts the auth, module-data, operations, finance/supply, CRM module, and dossier routers. | **High for this source tree and package contract.** This does not establish which artifact is live externally. |
| That CRM source's persistence is JSON, not PostgreSQL. | `crm/server/db.ts`: `CRM_DATA_DIR` selects a directory (default `<cwd>/data`), `DB_PATH` is `<dir>/crm-db.json`; `JsonCrmRepository.read/write/update` load and replace the complete aggregate. `crm/server.ts` calls `crmRepo.read()`/`update()`; no CRM runtime selector or Postgres adapter/import was found. | **High for checked-out source.** |
| The root website's PostgreSQL runtime is a separate persistence system, not a compatible substitute for the CRM aggregate repository. | `server/db/connection.ts` and `server/db/repository.ts` are root-app scoped modules; they use the root app's adopted-schema configuration and domain repositories. CRM routes consume the synchronous `CrmDatabase` aggregate from `crm/server/db.ts`. No adapter bridge or shared CRM transaction boundary exists in active source. | **High for source boundary.** Reuse of individual infrastructure (e.g. `pg` connection library) would not itself provide CRM semantics. |
| The CRM relational migration does not establish runtime integration. | `crm/database/migrations/0001_crm_relational_foundation.sql` and `crm/database/README.md` identify a draft/foundation schema; the README says no data migration is included and the Express backend must stop using JSON before cutover. The workflow checks DDL against disposable PostgreSQL, not CRM repository reads/writes. | **High.** |
| Release tooling has a PostgreSQL deployment *contract/assertion*, but the currently running production backend remains unconfirmed. | `ops/deploy-crm-bundle.py::inspect_runtime` rejects a target container unless `CRM_RUNTIME_BACKEND=postgres`, `DATA_BACKEND=postgres`, `DATABASE_SCHEMA=adopted`, and `NODE_ENV=production`; its release operation swaps only `crm/dist` into the existing container. However `docs/api/crm-sepidar-scoped-release.md` explicitly says main's runtime differs from the reviewed PostgreSQL CRM source and does not claim base/runtime compatibility until independently verified. `ops/crm-sepidar-release.patch` contains PostgreSQL runtime source as patch text, not active `crm/server/postgresRuntime.ts` files in this checkout. No authorized live `docker inspect`, server artifact digest, running revision, or deployed source was obtained. | **High that this is the release script's expected contract; low / unresolved for actual production implementation and artifact compatibility.** The script is not proof that its inspected target has been observed or that the source in this branch implements that contract. |

**Decision:** Do not implement or select a PostgreSQL adapter based on the root website's database layer, the draft CRM DDL, the PostgreSQL-only release assertion, or patch text alone. Do not activate the existing CRM PostgreSQL mode in this tree: there is no such runtime mode here to fail closed. Production CRM database identity, active source revision/artifact, server-side repository implementation and compatibility are not established from repository evidence. Resolving those facts would require separately authorized, read-only runtime/artifact evidence. Until then, no production migration, data import, cutover, VPS change, or claim that production CRM uses PostgreSQL is justified. A local adapter can be developed only as an explicitly isolated CRM implementation with a disposable PostgreSQL integration harness and no production wiring; it must preserve all aggregate semantics before it can be considered compatible.

### Safe PostgreSQL phase proposal

1. Inventory every runtime `CrmDatabase` field and mutation against a sanitized, isolated export; resolve field/null/date/polymorphic/reference constraints and add missing mappings before migration.
2. Define async repository interfaces at route boundaries and implement a PostgreSQL adapter with real transaction scopes, unique/idempotency constraints, transactional serial allocation, optimistic revisions, audited workflow transitions, and explicit retry/error behavior.
3. Build a one-way, resumable importer with reconciliation reports, checksums/counts, no implicit JSON fallback, and a hard startup failure if `CRM_STORAGE_DRIVER=postgres` is selected without a valid database.
4. Add disposable-PostgreSQL integration tests for auth/session, all critical route mutations, concurrent updates, workflow idempotency, backups/recovery, and migration/import rollback. Keep runtime role least-privileged and separate from migration owner.
5. Only after those gates, obtain explicit approval for production backup/maintenance/cutover planning. No destructive migration or deployment belongs in this PR.

## Verification blockers investigated

### Preview-mode tests

Re-ran the enabled suite on this branch at baseline `0595e52f85379fbe67ddf9054cb44b31858a3cb4` using its declared runner, `node --import tsx --test tests/crm-preview-mode.test.ts`: **0 passed / 4 failed**. The cases are “CRM preview is read-only and never falls through to CRM schema migration”, “CRM preview ships clearly marked demo records and a same-origin /crm asset base”, “admin CRM entry opens the same-origin CRM workspace”, and “VPS preview deploy uses an isolated port and preserves the main website release”. The assertions target historical `CRM_PREVIEW_MODE`, demo fixtures, `/crm` Vite/admin routing, and `ops/deploy-crm-preview-vps.sh`; these are absent from the current source/release model, and the deployment case fails with `ENOENT` for that absent script. This is confirmed test/source/release-contract drift, not evidence of a broken active preview implementation. I did not make the assertions pass by weakening/removing them or by restoring an unrequested VPS preview deployment/runtime. To resolve without weakening CI, the owner must decide whether this snapshot is meant to support that distinct read-only preview product; if yes, implement and security-test its full isolated runtime/build/auth/reverse-proxy contract; otherwise replace the obsolete suite with explicit tests for the currently supported release model and retain a regression gate that prevents advertising/deploying the unsupported preview. No preview deployment behavior was added or loosened here.

### `onnxruntime-web`

The root worker directly imports `onnxruntime-web`, but neither root manifest/lockfile declared it; multiple existing CI/deploy workflows compensated by installing pinned `onnxruntime-web@1.18.0` and copying its WASM files. The dependency is now declared as an exact root dev dependency and lockfile entry, and `scripts/prepare-onnx-runtime-assets.mjs` copies the runtime assets during the standard prebuild. The generated 77 MB WASM files are ignored and not committed.

### Netlify preview

The GitHub status for the baseline reports only the generic `Deploy Preview failed` description; the linked deployment is hosted externally and no build log is exposed through the available GitHub status. `netlify.toml` points to `npm run build`, publishes `dist`, and contains the API proxy plus SPA fallback; this audit did not change Netlify/hosting configuration. The full root build was attempted but its existing prebuild stalled while the POPD asset synchronization steps fetched hash-pinned files from `raw.githubusercontent.com`; the command was stopped at the tool's 900-second limit. That is a plausible build blocker, not a confirmed explanation for the Netlify check. Direct `npx vite build` passed after the missing ONNX package and local runtime assets were supplied. Obtain the Netlify deployment log before changing redirects, headers, or build policy.

## Runtime-contract follow-up validation (2026-12-17)

- `npm run lint` in `crm/` (TypeScript `tsc --noEmit`): **passed**.
- `npm run build` in `crm/` (Vite client and esbuild server bundle): **passed**.
- `node --import tsx --test tests/crm-authorization.test.ts` in `crm/`: **8/8 passed** (including endpoint-policy inventory and scoped access fixtures).
- `node --import tsx --test tests/crm-preview-mode.test.ts` in `crm/`: **0/4 passed**, for the documented source/release mismatch above; tests remain enabled and unchanged.
- `git diff --check`: **passed**.
- No live runtime inspection, PostgreSQL connection/integration test, production migration, VPS action, merge, or deployment was performed. The only change in this continuation is this architecture/readiness documentation; the code-build checks validate the current baseline and do not validate a PostgreSQL CRM adapter.

## CRM preview-test contract follow-up (2026-12-19)

The four old assertions described above were not deleted or disabled. In `crm/tests/crm-preview-mode.test.ts` they were replaced by four active contract checks for the current staff-authenticated CRM, guarded preview-only accounting simulation, actual mounted Sepidar routes (without the unmounted customer-import apply route), memory-only staff bearer token handling, `/crm/` navigation, and the guarded bundle release preconditions. The test file now passes 4/4. This resolves test/source drift only; it does not add the retired demo-preview product, restore a preview deployment script, or prove PostgreSQL CRM persistence. See `crm/docs/CRM_FINAL_ACCEPTANCE_STATUS.md` for the remaining release blockers and acceptance evidence.
