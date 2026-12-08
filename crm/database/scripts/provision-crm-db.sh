#!/usr/bin/env bash
# Provision an isolated PostgreSQL server ONLY. Does not deploy CRM or the website.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" -eq 0 ]] || { echo "Run with sudo"; exit 1; }
MODE="${1:-}"
[[ "$MODE" == init || "$MODE" == apply || "$MODE" == verify ]] || { echo "Usage: sudo bash database/scripts/provision-crm-db.sh init|apply|verify"; exit 1; }
NAME=sanatpish-crm-db
NETWORK=sanatpish-crm-private
VOLUME=sanatpish-crm-pg17-data
DB=sanatpish_crm
ADMIN=crm_admin
LABEL=com.sanatpish.crm-db
ROOT=/opt/sanatpish-crm-db
PASSWORD="$ROOT/secrets/postgres-password"
MIGRATION="$(cd "$(dirname "${BASH_SOURCE[0]}")/../migrations" && pwd)/0001_crm_relational_foundation.sql"
command -v docker >/dev/null
command -v openssl >/dev/null
docker info >/dev/null
check_owned() {
  local kind="$1" name="$2" label=""
  if docker "$kind" inspect "$name" >/dev/null 2>&1; then
    if [[ "$kind" == container ]]; then
      label="$(docker "$kind" inspect --format '{{ index .Config.Labels "com.sanatpish.crm-db" }}' "$name")"
    else
      label="$(docker "$kind" inspect --format '{{ index .Labels "com.sanatpish.crm-db" }}' "$name")"
    fi
    [[ "$label" == isolated ]] || { echo "REFUSED: existing $kind $name is not owned by this setup"; exit 1; }
    return 0
  fi
  return 1
}
assert_container() {
  check_owned container "$NAME" || { echo "CRM database does not exist"; exit 1; }
  [[ "$(docker inspect --format '{{.State.Running}}' "$NAME")" == true ]] || { echo "CRM database is not running"; exit 1; }
  [[ "$(docker inspect --format '{{len .HostConfig.PortBindings}}' "$NAME")" == 0 ]] || { echo "REFUSED: database container exposes a host port"; exit 1; }
  [[ "$(docker network inspect --format '{{.Internal}}' "$NETWORK")" == true ]] || { echo "REFUSED: network is not internal"; exit 1; }
  docker exec "$NAME" pg_isready -U "$ADMIN" -d "$DB"
}
psql_crm() { docker exec -i "$NAME" psql -X -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 "$@"; }
if [[ "$MODE" == init ]]; then
  echo "Available resources:"
  df -h /
  free -h
  if check_owned container "$NAME"; then
    echo "CRM DB already exists; no replacement performed."
    assert_container
    exit 0
  fi
  # Refuse to attach an existing data volume to a new container without an explicit recovery procedure.
  if check_owned volume "$VOLUME"; then
    echo "REFUSED: existing CRM data volume; use a reviewed recovery procedure"
    exit 1
  fi
  if [[ -e "$PASSWORD" ]]; then
    echo "REFUSED: existing password file without CRM container; review previous initialization"
    exit 1
  fi
  if check_owned network "$NETWORK"; then
    [[ "$(docker network inspect --format '{{.Internal}}' "$NETWORK")" == true ]] || { echo "REFUSED: network is not internal"; exit 1; }
  fi
  install -d -m 0700 "$ROOT" "$ROOT/secrets"
  # Docker image is deliberately fixed to PostgreSQL major 17, matching current infrastructure.
  docker pull postgres:17
  openssl rand -hex 32 > "$PASSWORD"
  chmod 0600 "$PASSWORD"
  if ! check_owned network "$NETWORK"; then
    docker network create --internal --label "$LABEL=isolated" "$NETWORK" >/dev/null
  fi
  docker volume create --label "$LABEL=isolated" "$VOLUME" >/dev/null
  docker run -d --name "$NAME" --label "$LABEL=isolated" \
    --restart unless-stopped --network "$NETWORK" \
    --mount "type=volume,source=$VOLUME,target=/var/lib/postgresql/data" \
    --mount "type=bind,source=$PASSWORD,target=/run/secrets/postgres-password,readonly" \
    -e POSTGRES_DB="$DB" -e POSTGRES_USER="$ADMIN" \
    -e POSTGRES_PASSWORD_FILE=/run/secrets/postgres-password \
    --health-cmd "pg_isready -U $ADMIN -d $DB" --health-interval 5s --health-timeout 5s --health-retries 15 \
    postgres:17 >/dev/null
  for i in $(seq 1 30); do
    if [[ "$(docker inspect --format '{{.State.Health.Status}}' "$NAME")" == healthy ]]; then break; fi
    sleep 2
  done
  [[ "$(docker inspect --format '{{.State.Health.Status}}' "$NAME")" == healthy ]] || { echo "CRM DB not healthy; inspect its logs; no site changes made"; exit 1; }
  assert_container
  psql_crm -c "SELECT current_database(), current_user, version();"
  echo "CRM_DB_CREATED_NO_SITE_CHANGES"
  echo "No schema migration or application deployment performed."
  exit 0
fi
assert_container
if [[ "$MODE" == apply ]]; then
  [[ -f "$MIGRATION" ]] || { echo "Migration file missing"; exit 1; }
  schema_count="$(psql_crm -At -c "SELECT count(*) FROM pg_namespace WHERE nspname='crm'")"
  [[ "$schema_count" == 0 ]] || { echo "REFUSED: CRM schema already exists; no overwrite"; exit 1; }
  psql_crm < "$MIGRATION"
fi
psql_crm -c "SELECT current_database(), current_user;"
psql_crm -c "SELECT count(*) AS crm_tables FROM information_schema.tables WHERE table_schema='crm' AND table_type='BASE TABLE';"
psql_crm -c "SELECT count(*) AS json_storage_columns FROM information_schema.columns WHERE table_schema='crm' AND data_type IN ('json','jsonb');"
echo "CRM_DB_INSPECTED_NO_SITE_CHANGES"
