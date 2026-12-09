#!/usr/bin/env bash
set -Eeuo pipefail

cat >&2 <<'MESSAGE'
REFUSED: isolated CRM database provisioning is disabled.

The CRM must use the existing Supabase PostgreSQL database already used by
sanatpish.com, with CRM-owned tables in the private "crm" schema.

This script will not create Docker containers, networks, volumes, databases,
credentials, or modify any existing resource.

Follow crm/database/README.md. The draft schema migration is not approved
for execution until it has been reviewed and the existing database is backed up.
MESSAGE

exit 64
