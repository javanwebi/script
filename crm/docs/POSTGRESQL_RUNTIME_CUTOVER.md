# PostgreSQL CRM runtime — verified state and production cutover gates

## Current state

The PostgreSQL runtime is implemented in the review branch, but it is **not enabled on the live VPS**. The live /crm/ route still points to the isolated preview service. The preview's JSON/demo data is not a production source and must never be imported.

The production runtime refuses to start if CRM_RUNTIME_BACKEND=postgres is missing while NODE_ENV=production or DATA_BACKEND=postgres. It also refuses conflicting preview/PostgreSQL flags and requires the shared website database configuration:
- CRM_PREVIEW_MODE=0
- CRM_RUNTIME_BACKEND=postgres
- DATA_BACKEND=postgres
- DATABASE_SCHEMA=adopted
- explicit DATABASE_ENV
- DATABASE_SSL=require in production

The current ops/deploy-crm-preview-vps.sh is preview-only. ops/crm-release-cutover.mjs is a generic orchestration function that requires externally supplied operation adapters; it is not itself a production deployment command. No production Nginx switch or live CRM deployment is authorized by this document.

## Live schema and migration ordering

The owner's latest read-only VPS preflight reported **139 tables** in the existing private crm schema. The migration set explains that count:

| Migration | Purpose | Tables added |
| --- | --- | ---: |
| 0001_crm_relational_foundation.sql | Relational CRM foundation | 134 |
| 0002_crm_shipping_catalog.sql | Shipping/catalog additions | 2 |
| 0003_crm_quote_checkout.sql | Quote and checkout | 2 |
| 0004_crm_checkout_settlement.sql | Settlement | 1 |
| **Baseline through 0004** | **Existing VPS schema** | **139** |
| 0005_crm_website_price_policy.sql | Website sale mode and customer price grades | 3 |
| **Expected after 0005** | **Complete current schema** | **142** |

The three 0005 tables are:
- crm.website_sale_policy
- crm.website_price_grades
- crm.website_customer_price_grades

Migration 0005 defaults the website sale mode to quote_only. It creates no sample price grades and no customer grade assignments.

**Do not run npm run crm:db:migrate on the existing VPS schema.** That command is the original bootstrap runner for migration 0001; it deliberately refuses when schema crm already exists. It is not an incremental migration command.

A dedicated incremental runner is now included:
- npm run crm:db:website-pricing:plan -- EXACT_RELEASE_SHA — read-only; verifies the exact 139-table baseline, confirms the three 0005 tables are absent, prints a deterministic plan SHA-256, and performs no writes.
- npm run crm:db:website-pricing:apply -- EXACT_RELEASE_SHA — applies only 0005, and only after explicit approval, exact reviewed plan SHA, a non-empty backup whose SHA-256 matches, and a declared successful backup restore rehearsal. It rechecks the schema under a PostgreSQL advisory transaction lock, verifies schema USAGE/CREATE and REFERENCES permission on crm.contacts, strips the SQL file's own BEGIN/COMMIT wrapper so the outer transaction remains atomic, and verifies the 142-table result, quote_only default and empty grade/assignment tables. Partial or unexpected schemas fail closed.

The incremental runner has not been executed against the VPS. No production migration is being performed by this code change.

## Customer identity and canonical website data

The website's canonical customer sources remain:
- public.crm_customers — manually managed website/CRM customer records;
- public.user_profiles and auth.users — verified website accounts and identity;
- website order, inquiry and support tables — their respective authoritative records.

Staff profiles must not be imported as customers. The canonical directory query excludes staff roles and does not infer identity from a matching name or phone number.

The review branch contains a staged canonical customer directory UI and manager-only API:
- crm/src/components/CanonicalCustomerDirectory.tsx
- crm/server/routes/canonicalCustomerLinksRoutes.ts
- server/db/canonicalCustomerDirectory.ts

It is exposed only when CRM_RUNTIME_BACKEND=postgres, CRM_PREVIEW_MODE=0, and CRM_CANONICAL_LINKS_ENABLED=1, and only to a super-admin. It can reconcile website customers, verify an exact existing CRM contact link, or create an eligible base dossier without copying website financial data. It does not bulk-import customers or fabricate price/credit balances. The existing CRM ContactsView remains present; this staged directory is not yet a full replacement of every legacy contacts operation.

First staff setup is designed to link the existing active website super_admin Supabase Auth identity to crm.staff_users; it must not create a second independent admin account. The setup route is available only when crm.staff_users is empty and the existing website identity is verified.

## Sepidar and commercial data

crm/server/sepidarReadOnly.ts defines the read-only contract, but the concrete HTTP gateway is intentionally not implemented until the account owner supplies the official Sepidar API contract and authentication method. Its default status is awaiting_api_contract; reads fail closed with 503. There is no fallback to CRM-local/demo prices, stock, proformas or invoices.

The Sepidar adapter must use **GET only** and an officially supported non-POST authentication method (for example, a pre-issued API key or token in Authorization). No POST, PUT, PATCH or DELETE may be sent to Sepidar, including for authentication. If the official service requires POST authentication, do not connect it.

Until the adapter is verified:
- website sale mode remains quote_only;
- price display stays disabled;
- stock is not claimed or filterable;
- final invoices and proformas are not fabricated;
- credit/check/payment eligibility is not inferred from local CRM sample data.

## Required operational gates

1. Confirm the exact review SHA and all CI checks for that SHA.
2. Run the new 0005 plan against the existing VPS database; inspect the plan output and its SHA. This is read-only.
3. Produce a restorable backup and record its SHA-256; complete a restore rehearsal on an isolated database.
4. Review the plan, backup and restore evidence; only then obtain explicit owner approval for 0005.
5. Apply 0005 through the gated incremental runner; do not run 0001 again and do not import the preview JSON.
6. Start a separate pinned CRM PostgreSQL runtime release with CRM_PREVIEW_MODE=0, CRM_RUNTIME_BACKEND=postgres, and CRM_CANONICAL_LINKS_ENABLED=1. Do not modify the existing preview container or Nginx at this stage.
7. Link the first CRM manager to the existing active website super-admin account; verify staff roles, data scopes and denial of cross-customer access.
8. Verify real PostgreSQL customer persistence, customer dossier, inquiry/proforma lifecycle, portal projection, warehouse state and audit trail against isolated/staging data.
9. Complete the release evidence checks: website build, CRM build, portal regression, staff sign-in, customer persistence after relogin, website proforma round-trip, cross-customer denial, mobile usability, backup restore and rollback rehearsal.
10. Implement the concrete Sepidar gateway only after the official API contract and key are supplied; verify GET-only traffic and real source timestamps.
11. Prepare and rehearse a production blue-green deploy/rollback adapter. The preview deployment script is not sufficient.
12. Only after every gate passes, request explicit approval to switch /crm/ routing. No automatic Nginx change is permitted.

## Explicit non-goals

- No production database migration or import is run by CI or by this document update.
- No sample/demo JSON is imported.
- No production CRM runtime flag is changed.
- No manager account is created in the live database.
- No Sepidar request is sent.
- No Nginx, port 3013, port 3021, service or live website route is changed.
- No merge to main or deployment is authorized.


## Live schema checkpoint and Sepidar credential staging (2026-12-14)

The latest owner-supplied read-only VPS query reported 142 CRM base tables and all three 0005 website price-policy tables present. No migration ledger table was found. This proves the expected 0005 table shape is present, but does not prove which command applied it. Do not run the old 0005 apply command against this 142-table schema.

The first-staff read-only query reported one staff row, one matching auth.users identity, an active primary-admin flag, and the super_admin role. The schema_metadata.admin_claimed flag remains false. In the current PostgreSQL auth code, first-run setup is determined by the count of crm.staff_users, not by admin_claimed; the flag is not an authoritative login test. A real staff login and /api/auth/me check are still required.

Migration 0006 adds only crm.sepidar_connection_settings to the exact 142-table baseline. Its plan command is read-only. Apply requires the exact release SHA, a freshly reviewed plan hash, a non-empty backup with matching SHA-256, a successful isolated restore rehearsal, explicit approval, and an advisory lock. The expected post-migration schema is 143 tables. It fails closed on any missing or unexpected table.

The CRM now has a super-admin-only form to save the Sepidar base URL, API Key, and a pre-issued login token. The two secret values are encrypted with AES-256-GCM before PostgreSQL storage; the 32-byte Base64 key is supplied only through CRM_SEPIDAR_CREDENTIALS_ENCRYPTION_KEY. The browser never receives stored secret values. Blank secret inputs preserve existing credentials.

Credential storage is not a live Sepidar connection. No Sepidar HTTP request is made by saving credentials. There is no login/token-acquisition request, no POST to Sepidar, and no test-connection request until the official API contract and GET endpoints are supplied. The header names and token prefix are stored as owner-configurable metadata and must be matched to the official documentation before the gateway is enabled.
