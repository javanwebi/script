# CRM database foundation — shared Supabase database

**Status: design and migration draft. Do not run this migration yet.**

CRM must use the **same existing Supabase PostgreSQL database** already used by `sanatpish.com`. The CRM data belongs in a private `crm` schema inside that database. Do not create a second PostgreSQL server, database, Docker container, network, volume, or independent Supabase project.

## Current implementation status

- The imported CRM server still reads and writes `crm/data/crm-db.json` through `JsonCrmRepository`.
- CRM authentication still uses its legacy JSON user/session records and local `scrypt` password hashes.
- The SQL file in `migrations/` is a proposed relational schema only. It is not proof that the CRM runtime uses PostgreSQL.
- No migration, data import, credential change, deployment, or production database operation has been performed.

## Target architecture

- One Supabase PostgreSQL database, shared with the website.
- Website-owned identity remains in Supabase Auth (`auth.users`) and `public.user_profiles`.
- CRM operational data and staff RBAC live in the private `crm` schema.
- Each CRM staff record maps to exactly one Supabase Auth identity through `crm.staff_users.auth_user_id`.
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
4. Implement a transactional PostgreSQL repository for CRM staff, roles, departments, and sessions/audit metadata.
5. Link staff identities to `auth.users`; do not copy legacy `scrypt` password hashes into the new schema.
6. Implement and test the Supabase Auth cookie flow, RBAC, data-scope checks, account disablement, and session revocation.
7. Import and reconcile CRM operational data with row counts, foreign-key checks, and financial totals.
8. Switch every CRM read/write path to PostgreSQL. Remove the JSON repository only after all compatibility tests pass.
9. Deploy only after CI, migration rehearsal, rollback rehearsal, and owner approval.

## Explicitly prohibited at this stage

- Do not run `provision-crm-db.sh`; it is intentionally disabled.
- Do not create a separate `sanatpish_crm` database.
- Do not apply the draft migration to production yet.
- Do not point CRM at a different PostgreSQL URL or a different Supabase project.
- Do not remove `crm-db.json` or any backup until data migration and reconciliation are complete.
- Do not deploy or modify the live website as part of this foundation work.
