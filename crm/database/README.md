# Dedicated CRM database — VPS bootstrap (draft)

This setup uses a separate PostgreSQL 17 Docker container on the existing VPS, a dedicated data volume and an internal-only Docker network. It is not a second Supabase Cloud project or a full Supabase Studio/Auth installation. It never uses the website PostgreSQL container or its credentials. No ports are published, and the website's tables, container, Nginx and deployment are untouched.

The provisioning script intentionally refuses unknown existing resources, does not remove any data, generates a local admin secret, and does not print it. The CRM application must later have a separate restricted login, with the migration/admin role unavailable to the runtime. Never paste the password into chat or GitHub.

## Phase A: isolated empty database only
Review the script and VPS capacity first, then from a separate checkout of this branch run:
`sudo bash database/scripts/provision-crm-db.sh init`

## Phase B: relational schema
Only after reviewing the schema and successful isolated CI, run:
`sudo bash database/scripts/provision-crm-db.sh apply`

Verify:
`sudo bash database/scripts/provision-crm-db.sh verify`

Expected schema table count: 134; JSON storage columns: 0. No data migration or CRM deployment occurs. A failed initialization is not automatically deleted/recreated. Do not remove any Docker volume to retry; inspect failure first.

This remains a schema and runtime code foundation, not proof of production readiness. `crm/server/postgresRepository.ts` and `postgresRuntime.ts` provide an explicitly opt-in, request-scoped transactional adapter for the current synchronous CRM handlers. Enablement requires `CRM_RUNTIME_BACKEND=postgres`, `DATA_BACKEND=postgres`, `DATABASE_SCHEMA=crm`, a dedicated `DATABASE_URL`, and explicit `DATABASE_ENV`; production also requires verified TLS and `CRM_DATABASE_NAME` to match the URL database. The server refuses production JSON fallback. Do not set these against the website database.

`.github/workflows/crm-postgres-isolated.yml` provisions a disposable PostgreSQL service and exercises migration, schema verification, full source-snapshot round-trip, runtime CRUD/rollback, and additive quote/shipping migrations. It does not read or write operational databases. The importer is not run by application startup: any source import requires a separately approved export, backup, reconciliation, and isolated dry run. Current CRM staff, role, permission, and session rows remain CRM-owned; import preflight accepts only existing salted scrypt password hashes and never plaintext passwords. Integration/API secrets are external environment references, not plaintext database values. No operational migration, data import, or deployment has been performed. Website integration remains via APIs only.


## Recover the primary CRM administrator password

The CRM staff login uses its own salted scrypt hash in `crm.staff_users.password_hash`; it is separate from the linked Supabase Auth identity. Migration `0009_crm_admin_credentials.sql` additively restores the three credential columns when an adopted CRM schema is missing them. It does not delete or rewrite existing business data.

After deploying a CRM bundle containing the recovery command, run it interactively inside the CRM container from an attached terminal:

`cd /workspace/crm && node dist/admin-reset.cjs`

The command prompts twice without echoing the password, requires at least 10 characters, verifies the configured CRM database identity, applies only the additive credential migration, updates exactly the active primary administrator whose username is `admin`, clears password-reset metadata, and revokes that administrator's existing CRM sessions. It never prints or stores the plaintext password. Do not run it against the website database or paste the password into chat, shell arguments, logs, or GitHub.

This command is an explicit recovery operation, not an application-startup migration. It does not merge, deploy, restart services, or change Nginx.
