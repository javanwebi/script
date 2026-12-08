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

This is a relational schema foundation, not a fully migrated application. Real JSON data must be reconciled in an isolated migration run, and the Express backend must stop reading/writing JSON before cutover. No direct database access between the website and CRM; stable mapped IDs and authenticated API calls with durable inbox/outbox. The actual website integration remains out of scope here.
