# PostgreSQL runtime cutover gate

This branch is a development-only foundation, not a deployable cutover. The existing HTTP handlers continue to use JsonCrmRepository. Do not select PostgresCrmRepository in production until the gates below have passed.

- The new async read uses a repeatable-read transaction. The new async update requires explicit root scopes, serializes writes, rejects changes outside the scope and waits for database commit. No background flush or disk fallback.
- Scope-owned relational rows are changed inside the transaction. Auth/RBAC roots remain owned by the Auth repository. The webhook inbox requires its own state-transition repository. Audit history must not be deleted. Restores require offline maintenance.
- The integration test uses a separate, loopback-only PostgreSQL CI database with deliberately minimal fixtures. It does not certify the full 134-table mapping or production migration.

Remaining gates: full-schema import/hydration and financial reconciliation against representative synthetic fixtures; check lossless handling of optional/unmapped fields, numeric precision, secrets and child reordering; implement asynchronous HTTP handlers with RBAC and explicit root scopes, dedicated integration/auth/outbox operations, shared Express mount and error handling; load and concurrency tests; verified backup, production data reconciliation and approved cutover. Do not enable the legacy JSON and PostgreSQL writers simultaneously.

## Staged contacts API

`createPostgresContactsRouter` implements list/create/basic edit/delete with explicit permission middleware, owner data-scope checks and awaited database commits. It never writes JSON and does not call the old website poller/webhooks. Commercial/credit changes, portal activation, bulk operations, custom fields and complete dossier operations still require dedicated endpoints. The router is intentionally not mounted in the legacy app; this prevents divergent data writers. Legacy mutable CRM startup is blocked in production or PostgreSQL mode, while the read-only preview remains available. The HTTP regression test uses an in-memory test double; the separate PostgreSQL integration test verifies repository CRUD and rollback. Neither by itself certifies end-to-end migration of the complete CRM schema.
