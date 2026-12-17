# PostgreSQL CRM runtime — implementation and production cutover gates

## Current implementation status

The PostgreSQL runtime implementation is present in the integration-review branch. It is **not enabled on the live VPS** and this document is not production cutover approval.

When `CRM_RUNTIME_BACKEND=postgres` and `CRM_PREVIEW_MODE=0` are explicitly set, `crm/server.ts` installs the request-scoped PostgreSQL adapter before mounting the existing CRM HTTP routers. The adapter provides an isolated request snapshot and commits changed business roots to PostgreSQL before a successful API response is completed. A failed commit returns an error (409 for a stale-write conflict, otherwise 500); it does not fall back to JSON.

The repository uses:
- repeatable-read snapshots for reads;
- serializable transactions and a transaction-scoped advisory lock for writes;
- explicit changed-root detection and relational mapping;
- Supabase Auth/RBAC ownership for staff identity and role data;
- a dedicated PostgreSQL webhook inbox for idempotent event claims;
- PostgreSQL custom-format backups, with HTTP restore deliberately disabled.

The integration branch has passed its current GitHub validation at commit `00947ce04bee5d3565ac05fc56891f22f8adab2f`:
- CRM Supabase Auth origin/cookie tests;
- CRM TypeScript validation;
- CRM frontend/server build;
- 134-table synthetic JSON-to-relational import and round-trip;
- PostgreSQL runtime CRUD and rollback;
- customer HTTP operations against the migrated CRM schema.

These are CI results using isolated test databases and synthetic fixtures. They do not prove that the production source data has been imported or that the live VPS is using the PostgreSQL runtime.

## Live environment findings

The VPS inspection supplied by the owner established:
- the website and CRM preview use the same PostgreSQL endpoint;
- the private `crm` schema contains 134 tables;
- `schema_metadata` contains one row and the other 133 CRM tables were empty at the time of inspection;
- the running `sanatpish-crm-preview` container has `CRM_PREVIEW_MODE=1` and an empty `CRM_RUNTIME_BACKEND`;
- `/crm/` and `/api/crm/` are routed by Nginx to the isolated preview container on port 3021;
- the preview's `crm/data/crm-db.json` contains sample/demo records and is not an approved production import source.

No production data import or runtime cutover has been performed.

## Canonical website customer data — do not duplicate

The existing operational customer directory already has real PostgreSQL-backed sources:
- `public.crm_customers` stores manually managed CRM contacts and customer/commercial fields.
- `public.user_profiles` stores verified website identities and account/customer profile fields.
- `public.orders`, `public.financial_entries`, and `public.support_tickets` are authoritative for orders, ledger entries, and support history.

The existing website endpoint `/api/admin/crm/customers` joins `public.crm_customers` and `public.user_profiles` and derives purchase totals from real orders. This is the current customer source of truth. Do not bulk-copy these rows into `crm.contacts` or create a second customer master.

The relational CRM schema includes `crm.website_customer_links`, but the current integration branch does not yet implement a production bridge that reads/writes those links or synchronizes canonical website customer changes. That bridge, plus a shared customer-directory UI/API, is required before the new CRM can replace the existing website customer module. Until then, preserve the current website customer module and its APIs.

## Required production gates

1. **Identify the authoritative CRM source.** Inspect sanitized metadata for `app_private.source_archives`, existing website customer records, and any verified CRM backup. Do not import the preview JSON or duplicate canonical website customers.
2. **Reconcile the source.** Confirm ownership, completeness, record counts, duplicate handling, customer/accounting identity links, price-list totals, deal totals, and financial precision. Review every unmapped field and secret reference.
3. **Verify the live schema and database role.** Confirm the existing 134-table schema matches this branch's migration and that the runtime database role has only required privileges. Never recreate the existing `crm` schema.
4. **Create and verify a current backup.** Record the backup path, size, restore rehearsal result, and SHA-256. Keep all existing JSON files and backups unchanged.
5. **Run import planning only.** Produce and review the exact import plan and its SHA-256. Import must refuse preview/demo data, duplicate IDs, orphaned Auth identities, non-empty target tables, unmapped data, and an unapproved plan.
6. **Import only after explicit owner approval.** Supply the exact reviewed plan hash and verified backup hash. Reconcile source and target counts and business totals after import.
7. **Production runtime rehearsal.** Test staff login, role/data scopes, customer CRUD, price lists, deals, inquiries, proformas, orders, SMS, integrations, webhooks, concurrent writes, backup creation, and failure/rollback behaviour against a protected production-like copy.
8. **Prepare a separate blue-green CRM runtime deployment.** The current `ops/deploy-crm-preview-vps.sh` is preview-only. A production deployment must use a distinct pinned release, keep the current preview available for rollback, verify the new service health and database identity, and only then switch Nginx.
9. **Cut over only after approval.** Set `CRM_RUNTIME_BACKEND=postgres` and `CRM_PREVIEW_MODE=0` only in the new runtime release after all gates pass. Do not enable JSON and PostgreSQL writers simultaneously.

## Explicit non-goals for this stage

- Do not deploy or restart the live website.
- Do not change Nginx routing.
- Do not apply the schema migration again; the schema already exists on the inspected VPS.
- Do not import the 53 KB preview JSON.
- Do not delete the preview container, preview release, JSON source, existing backups, or untracked VPS files.
- Do not expose the CRM workspace link in the production admin menu while `/crm/` still points to read-only preview.

The current branch is an implementation candidate for review. The live data source, production import, deployment script, and cutover remain separate gated tasks.
