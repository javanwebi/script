#!/usr/bin/env bash
# Deploy an isolated, read-only CRM preview beside the live website.
# This does not migrate CRM tables, import customer data, or change the main app.
set -Eeuo pipefail
umask 077

[[ "$EUID" == 0 ]] || { echo "RUN_AS_ROOT: sudo bash ops/deploy-crm-preview-vps.sh <commit-sha>" >&2; exit 1; }
APP=/opt/sanatpish
BRANCH=feat/crm-supabase-auth-20261208
EXPECTED="${1:-}"
[[ "$EXPECTED" =~ ^[a-f0-9]{40}$ ]] || { echo "INVALID_CRM_PREVIEW_SHA" >&2; exit 1; }
test -d "$APP/.git"
ORIGIN="$(git -C "$APP" remote get-url origin)"
case "$ORIGIN" in
  https://github.com/javanwebi/script.git|git@github.com:javanwebi/script.git|ssh://git@github.com/javanwebi/script.git) ;;
  *) echo "UNEXPECTED_ORIGIN_URL: refusing to deploy from $ORIGIN" >&2; exit 1 ;;
esac

echo "===== FETCH EXACT CRM PREVIEW RELEASE ====="
git -C "$APP" fetch --no-tags origin "$BRANCH"
FETCHED="$(git -C "$APP" rev-parse FETCH_HEAD)"
test "$FETCHED" = "$EXPECTED" || {
  echo "CRM_PREVIEW_BRANCH_HEAD_MISMATCH expected=$EXPECTED actual=$FETCHED" >&2
  exit 1
}
test "$(git -C "$APP" cat-file -t "$EXPECTED")" = commit

echo "===== LOCATE THE CURRENT WEBSITE CONTAINER (READ ONLY) ====="
MAIN=''
while read -r name; do
  if docker port "$name" 3000/tcp 2>/dev/null | grep -Fxq '127.0.0.1:3013'; then
    MAIN="$name"
    break
  fi
done < <(docker ps --format '{{.Names}}')
test -n "$MAIN" || { echo "LIVE_WEBSITE_CONTAINER_NOT_FOUND_ON_3013" >&2; exit 1; }
NETWORK="$(docker inspect "$MAIN" --format '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' | head -1)"
test -n "$NETWORK"
echo "LIVE_CONTAINER_FOUND=true"
echo "CRM_PREVIEW_PORT=3021"

PREVIEW_NAME=sanatpish-crm-preview
if docker ps -a --format '{{.Names}}' | grep -Fxq "$PREVIEW_NAME"; then
  echo "CRM_PREVIEW_ALREADY_EXISTS: refusing to replace it automatically." >&2
  exit 1
fi
if ss -H -ltn '( sport = :3021 )' | grep -q .; then
  echo "CRM_PREVIEW_PORT_3021_ALREADY_IN_USE" >&2
  exit 1
fi

STAMP="$(date +%Y%m%d-%H%M%S)-$BASHPID"
RELEASE_ROOT="$APP/.crm-preview/releases"
STAGE="$RELEASE_ROOT/$STAMP"
ENV_FILE="$(mktemp /tmp/sanatpish-crm-preview-env.XXXXXXXX)"
MULTILINE_ENV_FILE="$(mktemp /tmp/sanatpish-crm-preview-env-args.XXXXXXXX)"
AUTH_RESPONSE_FILE="$(mktemp /tmp/sanatpish-crm-preview-auth.XXXXXXXX)"
NGINX_SNIPPET=/etc/nginx/snippets/sanatpish-crm-preview.conf
CONF_DOMAIN=''
CONF_BACKUP="/root/sanatpish-crm-preview-nginx-$STAMP.conf"
SNIPPET_BACKUP="/root/sanatpish-crm-preview-snippet-$STAMP.conf"
SNIPPET_EXISTED=0
CONFIG_CHANGED=0
CID=''
SUCCESS=0

cleanup() {
  status=$?
  trap - EXIT
  set +e
  if [[ "$SUCCESS" != 1 ]]; then
    echo "CRM_PREVIEW_DEPLOY_FAILED; restoring only CRM preview changes."
    if [[ -n "$CID" ]]; then docker rm -f "$CID" >/dev/null 2>&1 || true; fi
    if [[ "$CONFIG_CHANGED" == 1 && -n "$CONF_DOMAIN" && -f "$CONF_BACKUP" ]]; then
      cp -p "$CONF_BACKUP" "$CONF_DOMAIN"
      if nginx -t >/dev/null 2>&1; then systemctl reload nginx; fi
      echo "CRM_PREVIEW_NGINX_CONFIG_ROLLBACK_OK"
    fi
    if [[ "$SNIPPET_EXISTED" == 1 && -f "$SNIPPET_BACKUP" ]]; then
      cp -p "$SNIPPET_BACKUP" "$NGINX_SNIPPET"
    elif [[ "$SNIPPET_EXISTED" == 0 ]]; then
      rm -f "$NGINX_SNIPPET"
    fi
    [[ -d "$STAGE" ]] && rm -rf -- "$STAGE"
  fi
  rm -f -- "$ENV_FILE" "$MULTILINE_ENV_FILE" "$AUTH_RESPONSE_FILE"
  exit "$status"
}
trap cleanup EXIT
trap 'echo "CRM_PREVIEW_FAILED_AT_LINE=$LINENO" >&2' ERR

echo "===== STAGE PINNED SOURCE IN AN ISOLATED RELEASE DIRECTORY ====="
install -d -m 700 "$RELEASE_ROOT"
mkdir -m 700 "$STAGE"
git -C "$APP" archive "$EXPECTED" | tar -xf - -C "$STAGE"
test -s "$STAGE/package-lock.json"
sed -i 's#https://registry.npmjs.org/#https://registry.npmmirror.com/#g' "$STAGE/package-lock.json"

echo "===== COPY ONLY THE RUNNING WEBSITE ENVIRONMENT WITHOUT PRINTING SECRETS ====="
docker inspect "$MAIN" | python3 -c '
import json,sys
env=json.load(sys.stdin)[0]["Config"].get("Env",[])
env_path,args_path=sys.argv[1:]
allowed={
 "DATABASE_URL","DATABASE_SSL","DATABASE_CA_CERT","DATABASE_ENV",
 "DATA_BACKEND","DATABASE_SCHEMA","SUPABASE_URL",
 "SUPABASE_PUBLISHABLE_KEY","SUPABASE_ANON_KEY",
}
multiline=0
with open(env_path,"w",encoding="utf-8") as env_out, open(args_path,"wb") as args_out:
 for entry in env:
  key,sep,_=entry.partition("=")
  if not sep or key not in allowed: continue
  if "\n" in entry or "\r" in entry:
   args_out.write(b"-e\0"+entry.encode("utf-8")+b"\0")
   multiline+=1
  else:
   env_out.write(entry+"\n")
print("CRM_PREVIEW_ENV_CAPTURE_OK multiline="+str(multiline))
' "$ENV_FILE" "$MULTILINE_ENV_FILE"
mapfile -d '' MULTILINE_ENV_ARGS < "$MULTILINE_ENV_FILE"

docker image inspect node:22-bookworm >/dev/null
echo "===== BUILD CRM FRONTEND AND SERVER IN THE ISOLATED STAGE ====="
docker run --rm --pull=never --network "$NETWORK" --cpus=1.5 --memory=3g --memory-swap=3g \
  --mount "type=bind,source=$STAGE,target=/app" -w /app \
  -e npm_config_registry=https://registry.npmmirror.com \
  -e npm_config_maxsockets=2 -e npm_config_fetch_retries=5 \
  node:22-bookworm sh -ec 'npm ci --include=dev --no-audit --no-fund && VITE_CRM_PREVIEW_MODE=true npm --prefix crm run build'
test -s "$STAGE/crm/dist/index.html"
grep -Fq '/crm/assets/' "$STAGE/crm/dist/index.html"
test -s "$STAGE/crm/dist/server.cjs"
echo "CRM_PREVIEW_BUILD_OK"

echo "===== START ISOLATED READ-ONLY CRM SERVICE ====="
CID="$(docker run -d --name "$PREVIEW_NAME" --restart unless-stopped \
  --network "$NETWORK" --cpus=1.5 --memory=2g --memory-swap=2g \
  -p 127.0.0.1:3021:3000 \
  --mount "type=bind,source=$STAGE,target=/app" -w /app/crm \
  --env-file "$ENV_FILE" "${MULTILINE_ENV_ARGS[@]}" \
  -e NODE_ENV=production -e PORT=3000 -e CRM_PREVIEW_MODE=1 \
  -e APP_URL=https://sanatpish.com \
  node:22-bookworm node dist/server.cjs)"
for attempt in $(seq 1 30); do
  if curl --noproxy '*' -fsS --connect-timeout 2 --max-time 5 http://127.0.0.1:3021/healthz 2>/dev/null | grep -q '"mode":"read-only-preview"'; then
    echo "CRM_PREVIEW_LOCAL_HEALTH_OK attempt=$attempt"
    break
  fi
  if [[ "$attempt" == 30 ]]; then
    docker logs --tail 80 "$PREVIEW_NAME" >&2 || true
    echo "CRM_PREVIEW_LOCAL_HEALTH_FAILED" >&2
    exit 1
  fi
  sleep 2
done

echo "===== VERIFY CRM AUTH ROUTE DIRECTLY BEFORE NGINX ====="
LOCAL_AUTH_STATUS="$(curl --noproxy '*' -sS --connect-timeout 3 --max-time 10 \
  -o "$AUTH_RESPONSE_FILE" -w '%{http_code}' \
  http://127.0.0.1:3021/api/crm-preview/auth/status)"
if [[ "$LOCAL_AUTH_STATUS" != "200" ]] || ! grep -q '"preview":true' "$AUTH_RESPONSE_FILE"; then
  echo "CRM_PREVIEW_LOCAL_AUTH_ROUTE_FAILED status=$LOCAL_AUTH_STATUS" >&2
  cat "$AUTH_RESPONSE_FILE" >&2 || true
  docker logs --tail 80 "$PREVIEW_NAME" >&2 || true
  exit 1
fi
echo "CRM_PREVIEW_LOCAL_AUTH_ROUTE_OK status=$LOCAL_AUTH_STATUS"

echo "===== PREPARE THE DOMAIN HTTPS NGINX ROUTES ====="
# Discover the actual HTTPS vhost from Nginx's fully expanded configuration.
# Do not assume a historical filename: the live domain may be defined in any
# included sites-enabled/conf.d file or in a separately named TLS vhost.
CONF_DOMAIN="$(python3 - <<'PYNGINXDISCOVER'
from pathlib import Path
import re, subprocess, sys

result = subprocess.run(
    ["nginx", "-T"],
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT,
    text=True,
)
if result.returncode != 0:
    print("NGINX_CONFIG_DUMP_FAILED", file=sys.stderr)
    print(result.stdout[-5000:], file=sys.stderr)
    raise SystemExit(result.returncode)

def code_line(line):
    out = []
    quote = None
    escaped = False
    for ch in line:
        if escaped:
            escaped = False
            out.append(" ")
            continue
        if quote:
            if ch == "\\": escaped = True
            elif ch == quote: quote = None
            out.append(" ")
            continue
        if ch in ('"', "'"):
            quote = ch
            out.append(" ")
        elif ch == "#":
            break
        else:
            out.append(ch)
    return "".join(out)

blocks = []
current_file = None
inside = False
depth = 0
buf = []
start_line = 0
file_line = 0

for line in result.stdout.splitlines(keepends=True):
    marker = re.match(r"^# configuration file (.+):\s*$", line.rstrip("\n"))
    if marker:
        current_file = marker.group(1)
        inside = False
        depth = 0
        buf = []
        file_line = 0
        continue
    if not current_file:
        continue
    file_line += 1
    clean = code_line(line)
    if not inside and re.match(r"^\s*server\s*\{", clean):
        inside = True
        depth = 0
        start_line = file_line
        buf = []
    if inside:
        buf.append((file_line, line, clean))
        depth += clean.count("{") - clean.count("}")
        if depth == 0:
            blocks.append((current_file, start_line, file_line, buf))
            inside = False
            buf = []

domain_blocks = []
https_blocks = []
for filename, start, end, block in blocks:
    clean_block = "\n".join(item[2] for item in block)
    names = []
    for value in re.findall(r"(?m)^\s*server_name\s+([^;]+);", clean_block):
        names.extend(value.split())
    if "sanatpish.com" not in names and "www.sanatpish.com" not in names:
        continue
    listens = re.findall(r"(?m)^\s*listen\s+([^;]+);", clean_block)
    item = (filename, start, end, listens)
    domain_blocks.append(item)
    if any(re.search(r"(?<!\d)443(?!\d)", value) for value in listens):
        https_blocks.append(item)

if len(https_blocks) != 1:
    print("EXPECTED_EXACTLY_ONE_SANATPISH_HTTPS_SERVER_BLOCK found=" + str(len(https_blocks)), file=sys.stderr)
    print("SANATPISH_DOMAIN_BLOCKS=" + repr(domain_blocks), file=sys.stderr)
    raise SystemExit(1)

path = Path(https_blocks[0][0]).resolve(strict=True)
if not path.is_file():
    print("SANATPISH_NGINX_VHOST_SOURCE_NOT_A_FILE=" + str(path), file=sys.stderr)
    raise SystemExit(1)
print(path)
PYNGINXDISCOVER
)"
test -f "$CONF_DOMAIN"
echo "CRM_PREVIEW_NGINX_VHOST_FILE=$CONF_DOMAIN"
cp -p "$CONF_DOMAIN" "$CONF_BACKUP"
install -d -m 755 /etc/nginx/snippets
if [[ -f "$NGINX_SNIPPET" ]]; then
  cp -p "$NGINX_SNIPPET" "$SNIPPET_BACKUP"
  SNIPPET_EXISTED=1
fi
cat > "$NGINX_SNIPPET" <<'NGINX'
# Isolated read-only CRM preview. API prefixes are owned by the CRM preview
# process; the website's catalog, AI, checkout and admin APIs remain upstream.
location = /crm { return 301 /crm/; }
location ^~ /crm/ {
  proxy_pass http://127.0.0.1:3021/;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_read_timeout 60s;
}
location ^~ /api/crm-preview/auth/ {
  proxy_pass http://127.0.0.1:3021;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
location ^~ /api/crm/ {
  proxy_pass http://127.0.0.1:3021;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
location ^~ /api/integrations/ {
  proxy_pass http://127.0.0.1:3021;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
location ^~ /api/didar/ {
  proxy_pass http://127.0.0.1:3021;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
NGINX
chmod 644 "$NGINX_SNIPPET"

python3 - "$CONF_DOMAIN" <<'PYNGINX'
from pathlib import Path
import re,sys
path=Path(sys.argv[1])
source=path.read_text()
include='include /etc/nginx/snippets/sanatpish-crm-preview.conf;'
if include in source:
    print('CRM_PREVIEW_NGINX_INCLUDE_ALREADY_PRESENT')
    raise SystemExit(0)

def code_line(line):
    out=[]
    quote=None
    escaped=False
    for ch in line:
        if escaped:
            escaped=False
            out.append(' ')
            continue
        if quote:
            if ch=='\\': escaped=True
            elif ch==quote: quote=None
            out.append(' ')
            continue
        if ch in ('"', "'"):
            quote=ch
            out.append(' ')
        elif ch=='#':
            break
        else:
            out.append(ch)
    return ''.join(out)

blocks=[]
inside=False
depth=0
start=0
buf=[]
for number,line in enumerate(source.splitlines(keepends=True)):
    clean=code_line(line)
    if not inside and re.match(r'^\s*server\s*\{',clean):
        inside=True
        depth=0
        start=number
        buf=[]
    if inside:
        buf.append((number,line,clean))
        depth += clean.count('{')-clean.count('}')
        if depth==0:
            blocks.append((start,number,buf))
            inside=False
            buf=[]

matches=[]
for start,end,block in blocks:
    body=''.join(line for _,line,_ in block)
    names=[]
    for match in re.findall(r'(?m)^\s*server_name\s+([^;]+);', '\n'.join(clean for _,_,clean in block)):
        names.extend(match.split())
    listens=re.findall(r'(?m)^\s*listen\s+([^;]+);', '\n'.join(clean for _,_,clean in block))
    if ('sanatpish.com' in names or 'www.sanatpish.com' in names) and any(re.search(r'(?<!\d)443(?!\d)',item) for item in listens):
        matches.append((start,end,block))
if len(matches)!=1:
    raise SystemExit('EXPECTED_EXACTLY_ONE_SANATPISH_HTTPS_SERVER_BLOCK found='+str(len(matches)))
start,end,block=matches[0]
insert_at=block[-1][0]
lines=source.splitlines(keepends=True)
indent='    '
lines.insert(insert_at,indent+include+'\n')
path.write_text(''.join(lines))
print('CRM_PREVIEW_NGINX_INCLUDE_ADDED',path)
PYNGINX
CONFIG_CHANGED=1
nginx -t
systemctl reload nginx

echo "===== VERIFY PUBLIC CRM PREVIEW ROUTE ====="
curl --noproxy '*' -kfsS --connect-timeout 4 --max-time 15 \
  --resolve sanatpish.com:443:127.0.0.1 \
  https://sanatpish.com/crm/ | grep -qi '<html'
PUBLIC_AUTH_STATUS="$(curl --noproxy '*' -ksS --connect-timeout 4 --max-time 15 \
  -o "$AUTH_RESPONSE_FILE" -w '%{http_code}' \
  --resolve sanatpish.com:443:127.0.0.1 \
  https://sanatpish.com/api/crm-preview/auth/status)"
if [[ "$PUBLIC_AUTH_STATUS" != "200" ]] || ! grep -q '"preview":true' "$AUTH_RESPONSE_FILE"; then
  echo "CRM_PREVIEW_PUBLIC_AUTH_ROUTE_FAILED status=$PUBLIC_AUTH_STATUS" >&2
  cat "$AUTH_RESPONSE_FILE" >&2 || true
  echo "===== EFFECTIVE NGINX CRM ROUTES =====" >&2
  nginx -T 2>&1 | grep -nE 'sanatpish-crm-preview|api/crm-preview/auth|server_name sanatpish\.com' >&2 || true
  docker logs --tail 80 "$PREVIEW_NAME" >&2 || true
  exit 1
fi
echo "CRM_PREVIEW_PUBLIC_AUTH_ROUTE_OK status=$PUBLIC_AUTH_STATUS"
AUTH_STATUS="$(curl --noproxy '*' -skS --connect-timeout 4 --max-time 15 -o /dev/null -w '%{http_code}' \
  --resolve sanatpish.com:443:127.0.0.1 https://sanatpish.com/api/crm-preview/auth/me)"
test "$AUTH_STATUS" = "401"
WRITE_STATUS="$(curl --noproxy '*' -skS --connect-timeout 4 --max-time 15 -o /dev/null -w '%{http_code}' \
  --resolve sanatpish.com:443:127.0.0.1 -X POST -H 'Origin: https://sanatpish.com' -H 'Content-Type: application/json' \
  --data '{}' https://sanatpish.com/api/crm/contacts)"
test "$WRITE_STATUS" = "403"
curl --noproxy '*' -kfsS --connect-timeout 4 --max-time 15 \
  --resolve sanatpish.com:443:127.0.0.1 \
  https://sanatpish.com/api/health | grep -q '"database":"ok"'
echo "CRM_PREVIEW_AUTH_GATE_OK status=$AUTH_STATUS"
echo "CRM_PREVIEW_WRITE_GUARD_OK status=$WRITE_STATUS"
echo "MAIN_WEBSITE_HEALTH_UNCHANGED"
SUCCESS=1
echo "CRM_PREVIEW_DEPLOY_OK"
echo "CRM_PREVIEW_URL=https://sanatpish.com/crm/"
echo "CRM_PREVIEW_COMMIT=$EXPECTED"
echo "CRM_PREVIEW_MODE=read-only; WEBSITE_DATABASE_MIGRATION=NOT_RUN; CUSTOMER_DATA_IMPORT=NOT_RUN"
