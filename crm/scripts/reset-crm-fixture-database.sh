#!/usr/bin/env bash
# Recreates the DISPOSABLE sanatpish_crm fixture database in a pristine state and applies the
# complete ordered migration chain. Refuses production environments and any other database name.
set -euo pipefail
if [ "${DATABASE_ENV:-}" = "production" ] || [ "${NODE_ENV:-}" = "production" ]; then
  echo "RESET_REFUSED_PRODUCTION" >&2; exit 2
fi
: "${MIGRATION_DATABASE_URL:?MIGRATION_DATABASE_URL is required}"
db_name="$(node -e 'const u=new URL(process.argv[1]);process.stdout.write(decodeURIComponent(u.pathname.slice(1)))' "$MIGRATION_DATABASE_URL")"
if [ "$db_name" != "sanatpish_crm" ]; then echo "RESET_REFUSED_DATABASE_NAME: $db_name" >&2; exit 2; fi
admin_url="$(node -e 'const u=new URL(process.argv[1]);u.pathname="/postgres";process.stdout.write(u.toString())' "$MIGRATION_DATABASE_URL")"
psql -X -v ON_ERROR_STOP=1 -d "$admin_url" -c "DROP DATABASE IF EXISTS sanatpish_crm WITH (FORCE)"
psql -X -v ON_ERROR_STOP=1 -d "$admin_url" -c "CREATE DATABASE sanatpish_crm"
node crm/scripts/apply-crm-migration-chain.mjs
psql -X -v ON_ERROR_STOP=1 -d "$MIGRATION_DATABASE_URL" -c "INSERT INTO crm.schema_metadata(id,schema_version,storage_engine,supabase_compatible,updated_at,admin_claimed) VALUES(1,'3.0.0','postgresql',true,now()::text,false)"
echo "FIXTURE_RESET_COMPLETE database=sanatpish_crm"
