#!/usr/bin/env bash
set -euo pipefail

APP="/opt/sanatpish"
BRANCH="review/crm-delivery-0080ea3"
if [[ "$#" -ne 1 ]]; then
  echo "USAGE: crm-website-price-policy-plan-vps.sh EXACT_RELEASE_SHA" >&2
  exit 2
fi
SHA="$1"
if [[ ! "$SHA" =~ ^[a-f0-9]{40}$ ]]; then
  echo "EXACT_RELEASE_SHA_INVALID" >&2
  exit 2
fi
if [[ "$EUID" -ne 0 ]]; then
  echo "RUN_AS_ROOT_REQUIRED" >&2
  exit 1
fi
test -d "$APP/.git" || test -f "$APP/.git"
SHORT_SHA="$(printf '%s' "$SHA" | cut -c1-7)"
WORKTREE="/opt/sanatpish-review-$SHORT_SHA"
ENV_FILE="$(mktemp /tmp/sanatpish-crm-plan-env.XXXXXX)"
chmod 600 "$ENV_FILE"
trap 'rm -f "$ENV_FILE"' EXIT

echo "===== VERIFY PUBLISHED REVIEW COMMIT ====="
git -C "$APP" fetch --quiet origin "$BRANCH"
REMOTE_SHA="$(git -C "$APP" rev-parse FETCH_HEAD)"
test "$REMOTE_SHA" = "$SHA"

echo "===== PREPARE DETACHED REVIEW WORKTREE ====="
if [[ -e "$WORKTREE" ]]; then
  test "$(git -C "$WORKTREE" rev-parse HEAD)" = "$SHA"
else
  git -C "$APP" worktree add --detach "$WORKTREE" "$SHA"
fi

echo "===== REUSE EXISTING DEPENDENCIES; DO NOT INSTALL ON LIVE VPS ====="
if [[ ! -x "$WORKTREE/node_modules/.bin/tsx" && ! -e "$WORKTREE/node_modules" ]]; then
  for CANDIDATE in "$APP/node_modules" /opt/sanatpish-review-201a920/node_modules; do
    if [[ -x "$CANDIDATE/.bin/tsx" ]]; then
      ln -s "$CANDIDATE" "$WORKTREE/node_modules"
      break
    fi
  done
fi
if [[ ! -x "$WORKTREE/node_modules/.bin/tsx" ]]; then
  echo "EXISTING_TSX_DEPENDENCIES_NOT_FOUND; no npm install was attempted" >&2
  exit 1
fi

echo "===== FIND LIVE WEBSITE CONTAINER ====="
MAIN=""
while IFS= read -r CONTAINER; do
  if docker port "$CONTAINER" 3000/tcp 2>/dev/null | grep -Fxq '127.0.0.1:3013'; then
    MAIN="$CONTAINER"
    break
  fi
done < <(docker ps --format '{{.Names}}')
test -n "$MAIN" || { echo "LIVE_WEBSITE_CONTAINER_ON_3013_NOT_FOUND" >&2; exit 1; }

echo "===== CAPTURE DATABASE ENV SECURELY; NEVER PRINT SECRETS ====="
docker inspect "$MAIN" | python3 -c '
import json,sys,shlex
env=dict(x.split("=",1) for x in json.load(sys.stdin)[0].get("Config",{}).get("Env",[]) if "=" in x)
keys=["DATABASE_URL","DATABASE_SSL","DATABASE_CA_CERT","DATABASE_ENV","DATA_BACKEND","DATABASE_SCHEMA"]
required=["DATABASE_URL","DATABASE_SSL","DATABASE_ENV","DATA_BACKEND","DATABASE_SCHEMA"]
missing=[key for key in required if not env.get(key)]
if missing:
    raise SystemExit("MISSING_REQUIRED_DB_ENV="+",".join(missing))
with open(sys.argv[1],"w",encoding="utf-8") as out:
    for key in keys:
        if key in env:
            out.write(key+"="+shlex.quote(env[key])+"\n")
' "$ENV_FILE"

set -a
. "$ENV_FILE"
set +a
export CRM_PREVIEW_MODE=1

test "$DATA_BACKEND" = "postgres"
test "$DATABASE_SCHEMA" = "adopted"
test "$DATABASE_ENV" = "production"
test "$DATABASE_SSL" = "require"

echo "===== RUN READ-ONLY MIGRATION 0005 PLAN ====="
cd "$WORKTREE"
node --import tsx crm/database/migrate-website-price-policy.ts plan "$SHA"

echo "===== READ_ONLY_PLAN_COMPLETE; NO DATABASE WRITE, NO NGINX, NO SERVICE CHANGE ====="
