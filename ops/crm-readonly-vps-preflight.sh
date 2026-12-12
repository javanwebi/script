#!/usr/bin/env bash
# Read-only CRM VPS preflight. It inspects the existing website DB connection,
# CRM containers, JSON snapshots and backup metadata. It never writes or deploys.
set -Eeuo pipefail
umask 077

APP="${SANATPISH_APP_DIR:-/opt/sanatpish}"
PREVIEW_NAME="sanatpish-crm-preview"

fail() {
  printf 'PREFLIGHT_ABORTED=%s\n' "$1" >&2
  exit 2
}

[[ "$EUID" == 0 ]] || fail "run with sudo"
[[ -d "$APP/.git" ]] || fail "repository_not_found_at_$APP"
command -v docker >/dev/null 2>&1 || fail "docker_not_available"
command -v python3 >/dev/null 2>&1 || fail "python3_not_available"

ORIGIN="$(git -C "$APP" remote get-url origin 2>/dev/null || true)"
case "$ORIGIN" in
  https://github.com/javanwebi/script.git|git@github.com:javanwebi/script.git|ssh://git@github.com:javanwebi/script.git) ;;
  *) fail "unexpected_repository_origin" ;;
esac

printf '%s\n' "===== SANAT PISH CRM READ-ONLY VPS PREFLIGHT ====="
printf 'APP_DIRECTORY=%s\n' "$APP"
printf 'REPOSITORY_ORIGIN=verified\n'
printf 'PREFLIGHT_MODE=read-only\n'
printf 'MIGRATIONS_RUN=0\n'
printf 'DATA_IMPORTS_RUN=0\n'
printf 'FILES_CHANGED=0\n'
printf 'SERVICES_RESTARTED=0\n'
printf 'NGINX_CHANGED=0\n'

MAIN=""
while read -r name; do
  [[ -n "$name" ]] || continue
  ports="$(docker port "$name" 3000/tcp 2>/dev/null || true)"
  if grep -Fxq '127.0.0.1:3013' <<<"$ports"; then
    MAIN="$name"
    break
  fi
done < <(docker ps --format '{{.Names}}')

if [[ -n "$MAIN" ]]; then
  printf 'WEBSITE_CONTAINER=%s\n' "$MAIN"
  docker inspect "$MAIN" | python3 -c '
import json,sys
d=json.load(sys.stdin)[0]
env=dict(x.split("=",1) for x in d.get("Config",{}).get("Env",[]) if "=" in x)
keys=["DATA_BACKEND","DATABASE_SCHEMA","DATABASE_ENV","DATABASE_SSL","CRM_RUNTIME_BACKEND","CRM_PREVIEW_MODE"]
out={
 "state":d.get("State",{}).get("Status"),
 "image":d.get("Config",{}).get("Image"),
 "workingDirectory":d.get("Config",{}).get("WorkingDir"),
 "environment":{k:env.get(k,"") for k in keys},
 "databaseUrlConfigured":bool(env.get("DATABASE_URL")),
 "databaseCaConfigured":bool(env.get("DATABASE_CA_CERT")),
 "supabaseUrlConfigured":bool(env.get("SUPABASE_URL")),
 "mounts":[{"type":m.get("Type"),"source":m.get("Source"),"destination":m.get("Destination"),"readWrite":bool(m.get("RW"))} for m in d.get("Mounts",[])]
}
print(json.dumps(out,ensure_ascii=False))
'
else
  printf '%s\n' "WEBSITE_CONTAINER=NOT_FOUND_ON_127.0.0.1:3013"
fi

PREVIEW=""
if docker inspect "$PREVIEW_NAME" >/dev/null 2>&1; then
  PREVIEW="$PREVIEW_NAME"
  printf 'CRM_PREVIEW_CONTAINER=%s\n' "$PREVIEW"
  docker inspect "$PREVIEW" | python3 -c '
import json,sys
d=json.load(sys.stdin)[0]
env=dict(x.split("=",1) for x in d.get("Config",{}).get("Env",[]) if "=" in x)
keys=["CRM_PREVIEW_MODE","CRM_RUNTIME_BACKEND","DATA_BACKEND","DATABASE_SCHEMA","DATABASE_ENV","DATABASE_SSL"]
out={
 "state":d.get("State",{}).get("Status"),
 "image":d.get("Config",{}).get("Image"),
 "workingDirectory":d.get("Config",{}).get("WorkingDir"),
 "environment":{k:env.get(k,"") for k in keys},
 "databaseUrlConfigured":bool(env.get("DATABASE_URL")),
 "mounts":[{"type":m.get("Type"),"source":m.get("Source"),"destination":m.get("Destination"),"readWrite":bool(m.get("RW"))} for m in d.get("Mounts",[])]
}
print(json.dumps(out,ensure_ascii=False))
'
else
  printf '%s\n' "CRM_PREVIEW_CONTAINER=NOT_FOUND"
fi

mapfile -t CRM_CONTAINERS < <(
  docker ps --format '{{.Names}}' | while read -r name; do
    [[ "$name" == *crm* || "$name" == *CRM* ]] && printf '%s\n' "$name"
  done
)

printf '%s\n' "===== HOST CRM JSON SNAPSHOT DISCOVERY ====="
declare -a SNAPSHOTS=()
declare -A SEEN=()
add_snapshot() {
  local candidate="$1"
  [[ -f "$candidate" ]] || return 0
  [[ -n "${SEEN[$candidate]:-}" ]] && return 0
  SEEN["$candidate"]=1
  SNAPSHOTS+=("$candidate")
}
SEARCH_ROOTS=()
for root in /opt /tmp /root /srv /var/backups; do
  [[ -d "$root" ]] && SEARCH_ROOTS+=("$root")
done

add_snapshot "$APP/crm/data/crm-db.json"
add_snapshot "$APP/data/crm-db.json"

while IFS= read -r candidate; do
  [[ -n "$candidate" ]] && add_snapshot "$candidate"
done < <(
  find "${SEARCH_ROOTS[@]}" -maxdepth 10 -type f -name 'crm-db.json' \
    -not -path '*/node_modules/*' \
    -not -path '*/.git/*' \
    -not -path '*/dist/*' \
    -not -path '*/.cache/*' \
    -not -path '*/.npm/*' \
    -not -path '*/.local/*' \
    -print 2>/dev/null | sort -u
)

for container in "$MAIN" "$PREVIEW" "${CRM_CONTAINERS[@]}"; do
  [[ -n "$container" ]] || continue
  while IFS= read -r source; do
    [[ -n "$source" ]] || continue
    add_snapshot "$source/crm/data/crm-db.json"
    add_snapshot "$source/data/crm-db.json"
    add_snapshot "$source/crm-db.json"
  done < <(
    docker inspect "$container" | python3 -c '
import json,sys
d=json.load(sys.stdin)[0]
for m in d.get("Mounts",[]):
    if m.get("Source"):
        print(m["Source"])
' 2>/dev/null || true
  )
done

if ((${#SNAPSHOTS[@]} == 0)); then
  printf '%s\n' "CRM_JSON_SNAPSHOTS=NOT_FOUND"
else
  printf 'CRM_JSON_SNAPSHOT_CANDIDATES=%s\n' "${#SNAPSHOTS[@]}"
  for snapshot in "${SNAPSHOTS[@]}"; do
    python3 - "$snapshot" <<'PY'
import os,sys,json,hashlib,datetime
p=sys.argv[1]
out={"path":p,"exists":os.path.isfile(p)}
try:
    st=os.stat(p)
    raw=open(p,"rb").read()
    out.update({
      "bytes":st.st_size,
      "mode":oct(st.st_mode & 0o777),
      "modifiedUtc":datetime.datetime.fromtimestamp(st.st_mtime,datetime.timezone.utc).isoformat(),
      "sha256":hashlib.sha256(raw).hexdigest()
    })
    try:
        db=json.loads(raw.decode("utf-8-sig"))
    except Exception:
        out["jsonValid"]=False
        print(json.dumps(out,ensure_ascii=False))
        raise SystemExit(0)
    out["jsonValid"]=isinstance(db,dict)
    if not isinstance(db,dict):
        print(json.dumps(out,ensure_ascii=False))
        raise SystemExit(0)
    meta=db.get("meta") if isinstance(db.get("meta"),dict) else {}
    out["schemaVersion"]=meta.get("schemaVersion","")
    out["storageEngine"]=meta.get("storageEngine","")
    required="""priceLists priceListItems priceHistory contacts customerAddresses customerRelatedPersons customerMergeLogs pipelines deals inquiries proformas proformaVersions finalInvoices customerEvents orders payments cheques creditReservations supplyRequests shipments returns activities notifications supportTickets smsMessages smsReceived smsTemplates smsLines smsAutomationRules dailyTasks cards cardPipelines automationRules automationRuns salesGoals commissionRules commissionRecords factories forzaRecords departments roles users apiAuditLogs accountingLogs processedWebhookEventIds customerSpecialPrices userSessions approvalRequests auditLogs failedJobs importLogs customFieldDefinitions attachments pinnedRecords dossierNotes""".split()
    out["counts"]={k:len(db[k]) for k in required if isinstance(db.get(k),list)}
    out["missingRequiredArrays"]=[k for k in required if not isinstance(db.get(k),list)]
    duplicate={}
    for key in required:
        rows=db.get(key)
        if not isinstance(rows,list): continue
        ids=[str(row.get("id")) for row in rows if isinstance(row,dict) and row.get("id") not in (None,"")]
        dup=len(ids)-len(set(ids))
        if dup: duplicate[key]=dup
    out["duplicateIdCollections"]=duplicate
    contacts=db.get("contacts") if isinstance(db.get("contacts"),list) else []
    items=db.get("priceListItems") if isinstance(db.get("priceListItems"),list) else []
    preview_ids=sum(1 for row in contacts if isinstance(row,dict) and str(row.get("id","")).startswith("preview-customer-"))
    preview_ids+=sum(1 for row in items if isinstance(row,dict) and str(row.get("id","")).startswith("preview-sku-"))
    demo_codes=sum(1 for row in contacts if isinstance(row,dict) and ("DEMO-" in str(row.get("customerCode","")) or "DEMO-" in str(row.get("accountingCode",""))))
    demo_emails=sum(1 for row in contacts if isinstance(row,dict) and ".example.invalid" in str(row.get("email","")))
    out["previewOrDemoIndicators"]={"previewIds":preview_ids,"demoCodes":demo_codes,"exampleEmails":demo_emails}
    out["secretPresence"]={
      "sanatpishClientSecret":bool((db.get("sanatpishConfig") or {}).get("clientSecret")) if isinstance(db.get("sanatpishConfig"),dict) else False,
      "smsApiKey":bool((db.get("smsGatewayConfig") or {}).get("apiKey")) if isinstance(db.get("smsGatewayConfig"),dict) else False,
      "accountingApiToken":bool((db.get("accountingConfig") or {}).get("apiKeyOrToken")) if isinstance(db.get("accountingConfig"),dict) else False
    }
    preview=(out["storageEngine"]=="preview_read_only" or preview_ids>0 or demo_codes>0 or demo_emails>0)
    if preview:
        out["classification"]="PREVIEW_OR_SAMPLE_NOT_IMPORTABLE"
    elif out["schemaVersion"]=="3.0.0" and out["storageEngine"]=="json_repository":
        out["classification"]="JSON_REPOSITORY_CANDIDATE_REQUIRES_OWNER_RECONCILIATION"
    else:
        out["classification"]="UNKNOWN_REQUIRES_MANUAL_REVIEW"
except Exception:
    out["inspectionError"]="FILE_READ_OR_STAT_FAILED"
print(json.dumps(out,ensure_ascii=False))
PY
  done
fi

printf '%s\n' "===== CRM SOURCE ARCHIVES (NAMES, HASHES AND SAFE METADATA ONLY) ====="
while IFS= read -r archive; do
  [[ -n "$archive" ]] || continue
  python3 - "$archive" <<'PY'
import os,sys,hashlib,json,zipfile,tarfile
p=sys.argv[1]
out={"path":p}
try:
    h=hashlib.sha256()
    with open(p,"rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""): h.update(chunk)
    out["bytes"]=os.path.getsize(p)
    out["sha256"]=h.hexdigest()
    members=[]
    payloads=[]
    if zipfile.is_zipfile(p):
        out["archiveType"]="zip"
        with zipfile.ZipFile(p) as z:
            for info in z.infolist():
                name=info.filename
                base=os.path.basename(name).lower()
                if base=="crm-db.json" or ("/backups/" in ("/"+name.lower()) and name.lower().endswith((".dump",".json",".bak"))):
                    members.append({"name":name,"bytes":info.file_size})
                    if base=="crm-db.json" and info.file_size<=50*1024*1024:
                        payloads.append((name,z.read(info)))
    elif tarfile.is_tarfile(p):
        out["archiveType"]="tar"
        with tarfile.open(p,"r:*") as t:
            for info in t.getmembers():
                name=info.name
                base=os.path.basename(name).lower()
                if base=="crm-db.json" or ("/backups/" in ("/"+name.lower()) and name.lower().endswith((".dump",".json",".bak"))):
                    members.append({"name":name,"bytes":info.size})
                    if base=="crm-db.json" and info.isfile() and info.size<=50*1024*1024:
                        stream=t.extractfile(info)
                        if stream: payloads.append((name,stream.read()))
    else:
        out["archiveType"]="unrecognized"
    out["relevantMembers"]=members[:100]
    out["relevantMemberCount"]=len(members)
    summaries=[]
    for name,raw in payloads:
        item={"member":name,"sha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw)}
        try:
            db=json.loads(raw.decode("utf-8-sig"))
            meta=db.get("meta") if isinstance(db,dict) and isinstance(db.get("meta"),dict) else {}
            keys="""contacts priceLists priceListItems deals inquiries proformas finalInvoices orders payments shipments activities users roles departments supportTickets smsMessages auditLogs""".split()
            item["jsonValid"]=isinstance(db,dict)
            item["schemaVersion"]=meta.get("schemaVersion","")
            item["storageEngine"]=meta.get("storageEngine","")
            item["counts"]={k:len(db[k]) for k in keys if isinstance(db.get(k),list)}
            contacts=db.get("contacts") if isinstance(db.get("contacts"),list) else []
            items=db.get("priceListItems") if isinstance(db.get("priceListItems"),list) else []
            preview_ids=sum(1 for x in contacts if isinstance(x,dict) and str(x.get("id","")).startswith("preview-customer-"))
            preview_ids+=sum(1 for x in items if isinstance(x,dict) and str(x.get("id","")).startswith("preview-sku-"))
            demo_codes=sum(1 for x in contacts if isinstance(x,dict) and "DEMO-" in str(x.get("customerCode","")))
            demo_emails=sum(1 for x in contacts if isinstance(x,dict) and ".example.invalid" in str(x.get("email","")))
            is_preview=meta.get("storageEngine")=="preview_read_only" or preview_ids>0 or demo_codes>0 or demo_emails>0
            item["previewOrDemoIndicators"]={"previewIds":preview_ids,"demoCodes":demo_codes,"exampleEmails":demo_emails}
            item["classification"]="PREVIEW_OR_SAMPLE_NOT_IMPORTABLE" if is_preview else "SOURCE_CANDIDATE_REQUIRES_OWNER_RECONCILIATION"
        except Exception:
            item["jsonValid"]=False
        summaries.append(item)
    out["crmJsonSummaries"]=summaries
except Exception:
    out["inspectionError"]="ARCHIVE_READ_FAILED"
print(json.dumps(out,ensure_ascii=False))
PY
done < <(
  find "${SEARCH_ROOTS[@]}" -maxdepth 10 -type f \
    \( -iname '*crm*.zip' -o -iname '*crm*.tar' -o -iname '*crm*.tar.gz' -o -iname '*sanatpish*.zip' \) \
    -not -path '*/node_modules/*' -not -path '*/.git/*' -not -path '*/.cache/*' -not -path '*/.npm/*' -not -path '*/.local/*' \
    -print 2>/dev/null | sort -u
)

printf '%s\n' "===== CRM JSON INSIDE RUNNING CONTAINERS (SANITIZED METADATA ONLY) ====="
declare -A CONTAINER_FILES_SEEN=()
for container in "$MAIN" "$PREVIEW" "${CRM_CONTAINERS[@]}"; do
  [[ -n "$container" ]] || continue
  [[ -n "${CONTAINER_FILES_SEEN[$container]:-}" ]] && continue
  CONTAINER_FILES_SEEN["$container"]=1
  if CONTAINER_FILES="$(docker exec -i "$container" node - 2>/dev/null <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const roots = [
  process.cwd(),
  path.resolve(process.cwd(), '..'),
  '/app/crm',
  '/app',
  '/opt/sanatpish/crm',
];
const candidates = new Set([
  '/app/crm/data/crm-db.json',
  '/app/data/crm-db.json',
  '/opt/sanatpish/crm/data/crm-db.json',
  '/opt/sanatpish/data/crm-db.json',
]);
for (const root of roots) candidates.add(path.join(root, 'data', 'crm-db.json'));
const required = [
  'contacts','priceLists','priceListItems','deals','inquiries','proformas',
  'orders','finalInvoices','payments','cheques','shipments','activities',
  'users','roles','departments','processedWebhookEventIds'
];
const files = [];
for (const file of candidates) {
  try {
    if (!fs.statSync(file).isFile()) continue;
    const raw = fs.readFileSync(file);
    const db = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''));
    const meta = db && db.meta && typeof db.meta === 'object' ? db.meta : {};
    const counts = {};
    for (const key of required) counts[key] = Array.isArray(db[key]) ? db[key].length : null;
    const contacts = Array.isArray(db.contacts) ? db.contacts : [];
    const items = Array.isArray(db.priceListItems) ? db.priceListItems : [];
    const previewIds = contacts.filter(x => String(x && x.id || '').startsWith('preview-customer-')).length +
      items.filter(x => String(x && x.id || '').startsWith('preview-sku-')).length;
    const demoCodes = contacts.filter(x => /DEMO-/.test(String(x && (x.customerCode || x.accountingCode) || ''))).length;
    const exampleEmails = contacts.filter(x => String(x && x.email || '').includes('.example.invalid')).length;
    const preview = meta.storageEngine === 'preview_read_only' || previewIds > 0 || demoCodes > 0 || exampleEmails > 0;
    files.push({
      path: file,
      bytes: raw.length,
      sha256: crypto.createHash('sha256').update(raw).digest('hex'),
      jsonValid: true,
      schemaVersion: meta.schemaVersion || '',
      storageEngine: meta.storageEngine || '',
      counts,
      previewOrDemoIndicators: { previewIds, demoCodes, exampleEmails },
      classification: preview ? 'PREVIEW_OR_SAMPLE_NOT_IMPORTABLE' :
        (meta.schemaVersion === '3.0.0' && meta.storageEngine === 'json_repository'
          ? 'JSON_REPOSITORY_CANDIDATE_REQUIRES_OWNER_RECONCILIATION'
          : 'UNKNOWN_REQUIRES_MANUAL_REVIEW')
    });
  } catch (error) {
    if (error && error.code !== 'ENOENT') {
      files.push({ path: file, inspectionError: error && error.code ? String(error.code) : 'UNCLASSIFIED' });
    }
  }
}
console.log(JSON.stringify({ files }));
NODE
)"; then
    printf 'CONTAINER=%s %s\n' "$container" "$CONTAINER_FILES"
  else
    printf 'CONTAINER=%s JSON_INSPECTION=UNAVAILABLE\n' "$container"
  fi
done

printf '%s\n' "===== CRM BACKUP INVENTORY (METADATA ONLY) ====="
declare -a BACKUP_DIRS=()
declare -A BACKUP_SEEN=()
add_backup_dir() {
  local candidate="$1"
  [[ -d "$candidate" ]] || return 0
  [[ -n "${BACKUP_SEEN[$candidate]:-}" ]] && return 0
  BACKUP_SEEN["$candidate"]=1
  BACKUP_DIRS+=("$candidate")
}
add_backup_dir "$APP/crm/data/backups"
add_backup_dir "$APP/data/backups"
for container in "$MAIN" "$PREVIEW" "${CRM_CONTAINERS[@]}"; do
  [[ -n "$container" ]] || continue
  while IFS= read -r source; do
    [[ -n "$source" ]] || continue
    add_backup_dir "$source/crm/data/backups"
    add_backup_dir "$source/data/backups"
  done < <(
    docker inspect "$container" | python3 -c '
import json,sys
d=json.load(sys.stdin)[0]
for m in d.get("Mounts",[]):
    if m.get("Source"):
        print(m["Source"])
' 2>/dev/null || true
  )
done
while IFS= read -r dir; do
  [[ -n "$dir" ]] && add_backup_dir "$dir"
done < <(
  find /opt -maxdepth 9 -type d \( -path '*/crm/data/backups' -o -path '*/data/backups' \) \
    -not -path '*/node_modules/*' -not -path '*/.git/*' -print 2>/dev/null | sort -u
)
if ((${#BACKUP_DIRS[@]} == 0)); then
  printf '%s\n' "CRM_BACKUP_DIRECTORIES=NOT_FOUND"
else
  for dir in "${BACKUP_DIRS[@]}"; do
    python3 - "$dir" <<'PY'
import os,sys,datetime
p=sys.argv[1]
files=[]
for name in os.listdir(p):
    full=os.path.join(p,name)
    if os.path.isfile(full):
        try:
            st=os.stat(full)
            files.append((st.st_mtime,st.st_size))
        except OSError:
            pass
files.sort()
total=sum(x[1] for x in files)
latest=datetime.datetime.fromtimestamp(files[-1][0],datetime.timezone.utc).isoformat() if files else None
print({"directory":p,"fileCount":len(files),"totalBytes":total,"latestModifiedUtc":latest})
PY
  done
fi

printf '%s\n' "===== WEBSITE POSTGRESQL INSPECTION (READ-ONLY TRANSACTION) ====="
if [[ -z "$MAIN" ]]; then
  printf '%s\n' "DATABASE_INSPECTION=SKIPPED_WEBSITE_CONTAINER_NOT_FOUND"
else
  WEBSITE_DB_FP=""
  if DB_REPORT="$(docker exec -i "$MAIN" node - 2>/dev/null <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const env = process.env;
const report = {
  status: 'not_checked',
  config: {
    dataBackend: env.DATA_BACKEND || '',
    databaseSchema: env.DATABASE_SCHEMA || '',
    databaseEnvironment: env.DATABASE_ENV || '',
    databaseSsl: env.DATABASE_SSL || '',
    crmRuntimeBackend: env.CRM_RUNTIME_BACKEND || '',
    databaseUrlConfigured: Boolean(env.DATABASE_URL),
    caCertificateConfigured: Boolean(env.DATABASE_CA_CERT),
  },
};
(async () => {
if (env.DATABASE_URL) {
  let pool;
  let client;
  try {
    const endpoint = new URL(env.DATABASE_URL);
    const endpointKey = endpoint.hostname + ':' + (endpoint.port || '5432') + endpoint.pathname;
    report.databaseEndpointFingerprint = crypto.createHash('sha256').update(endpointKey).digest('hex').slice(0,16);
    const { Pool } = require('pg');
    let ssl;
    if (env.DATABASE_SSL === 'require') {
      let ca = env.DATABASE_CA_CERT || '';
      if (!ca) {
        const candidates = [
          path.join(process.cwd(), 'certs', 'supabase-root-2021-ca.crt'),
          '/app/certs/supabase-root-2021-ca.crt',
        ];
        for (const file of candidates) {
          if (fs.existsSync(file)) { ca = fs.readFileSync(file, 'utf8'); break; }
        }
      }
      ssl = ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true };
    }
    pool = new Pool({
      connectionString: env.DATABASE_URL,
      max: 1,
      connectionTimeoutMillis: 7000,
      idleTimeoutMillis: 3000,
      ssl,
      options: '-c default_transaction_read_only=on -c statement_timeout=15000',
    });
    client = await pool.connect();
    await client.query('BEGIN READ ONLY');
    const identity = await client.query(
      "SELECT current_database() AS database_name, current_setting('transaction_read_only') AS read_only"
    );
    report.status = 'connected';
    report.databaseName = identity.rows[0].database_name;
    report.transactionReadOnly = identity.rows[0].read_only === 'on';
    const schema = await client.query(
      "SELECT EXISTS(SELECT 1 FROM information_schema.schemata WHERE schema_name='crm') AS present"
    );
    report.crmSchemaExists = Boolean(schema.rows[0].present);
    if (report.crmSchemaExists) {
      const tableResult = await client.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema='crm' AND table_type='BASE TABLE' ORDER BY table_name"
      );
      const tables = tableResult.rows.map(row => row.table_name);
      report.crmTableCount = tables.length;
      report.crmTables = tables;
      const core = [
        'schema_metadata','seller_profile','sanatpish_config','sync_state','settings_lists',
        'sms_gateway_config','system_settings','accounting_config','website_integration',
        'contacts','price_lists','price_list_items','inquiries','deals','proformas','orders',
        'final_invoices','staff_users','roles','departments','website_customer_links',
        'website_catalog_links','integration_outbox','webhook_inbox'
      ];
      report.crmCoreRowCounts = {};
      for (const name of core) {
        if (!tables.includes(name)) continue;
        const quoted = '"' + name.replace(/"/g, '""') + '"';
        const count = await client.query('SELECT count(*)::text AS n FROM crm.' + quoted);
        report.crmCoreRowCounts[name] = Number(count.rows[0].n);
      }
      if (tables.includes('schema_metadata')) {
        const metadata = await client.query(
          'SELECT schema_version, storage_engine, supabase_compatible, updated_at, admin_claimed FROM crm.schema_metadata WHERE id=1'
        );
        report.crmSchemaMetadata = metadata.rows[0] || null;
      }
      report.crmSchemaPrivileges = (await client.query(
        "SELECT has_schema_privilege(current_user,'crm','USAGE') AS schema_usage, has_schema_privilege(current_user,'crm','CREATE') AS schema_create"
      )).rows[0];
      if (tables.includes('contacts')) {
        report.contactsTablePrivileges = (await client.query(
          "SELECT has_table_privilege(current_user,'crm.contacts','SELECT') AS can_select, has_table_privilege(current_user,'crm.contacts','INSERT') AS can_insert, has_table_privilege(current_user,'crm.contacts','UPDATE') AS can_update, has_table_privilege(current_user,'crm.contacts','DELETE') AS can_delete"
        )).rows[0];
      }
    }
    const publicResult = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name"
    );
    const publicTables = publicResult.rows.map(row => row.table_name);
    report.publicSchemaTableCount = publicTables.length;
    report.publicCoreRowCounts = {};
    const publicCore = [
      'user_profiles','crm_customers','orders','price_inquiries','price_lists','price_list_items',
      'financial_entries','support_tickets','user_addresses','portal_kv_store','catalog_families',
      'catalog_variants','variant_commercial_specs','audit_logs','agencies','agency_applications',
      'official_invoices','sms_logs','price_change_history','customer_grade_configs',
      'portal_banners','static_pages','blog_posts','sms_templates','marketing_campaigns',
      'customer_image_identifications'
    ];
    for (const name of publicCore) {
      if (!publicTables.includes(name)) continue;
      const quoted = '"' + name.replace(/"/g, '""') + '"';
      const count = await client.query('SELECT count(*)::text AS n FROM public.' + quoted);
      report.publicCoreRowCounts[name] = Number(count.rows[0].n);
    }
    if (publicTables.includes('portal_kv_store')) {
      const legacyKeys = [
        'atlas_admin_customers_v1','atlas_legacy_customers_v1','atlas_customers_approval_v2',
        'atlas_admin_inquiries_v1','hyper_sanat_inquiries_v2','atlas_price_lists_v2',
        'atlas_admin_orders_v1','hyper_sanat_orders_v2','atlas_admin_tickets_v1',
        'atlas_admin_dealers_v1','atlas_admin_active_agencies_v1',
        'atlas_admin_official_invoices_v1','atlas_admin_sms_logs_v1',
        'hyper_sanat_sms_v2','atlas_admin_price_logs_v1'
      ];
      report.portalKvInventory = (await client.query(
        "SELECT key, jsonb_typeof(value) AS value_type, CASE WHEN jsonb_typeof(value)='array' THEN jsonb_array_length(value) ELSE NULL END AS array_count FROM public.portal_kv_store WHERE key = ANY($1::text[]) ORDER BY key",
        [legacyKeys]
      )).rows;
      report.portalKvAllKeys = (await client.query(
        "SELECT k.key, jsonb_typeof(k.value) AS value_type, CASE WHEN jsonb_typeof(k.value)='array' THEN jsonb_array_length(k.value) WHEN jsonb_typeof(k.value)='object' THEN (SELECT count(*) FROM jsonb_object_keys(k.value)) ELSE NULL END AS item_count FROM public.portal_kv_store AS k ORDER BY k.key"
      )).rows;
    }
    if (publicTables.includes('user_profiles')) {
      report.userProfileGroups = (await client.query(
        "SELECT role::text AS role, status::text AS status, approved_b2b, count(*)::text AS records FROM public.user_profiles GROUP BY role::text,status::text,approved_b2b ORDER BY role::text,status::text,approved_b2b"
      )).rows;
    }
    if (publicTables.includes('crm_customers') && publicTables.includes('user_profiles')) {
      report.crmCustomerProfileLinkage = (await client.query(
        "SELECT count(*)::text AS crm_customers, count(*) FILTER (WHERE c.auth_user_id IS NOT NULL)::text AS with_auth_user_id, count(*) FILTER (WHERE p.id IS NOT NULL)::text AS linked_profile_by_auth_id, count(*) FILTER (WHERE c.phone IS NOT NULL AND EXISTS (SELECT 1 FROM public.user_profiles u WHERE u.phone=c.phone))::text AS phone_match_any_profile, count(*) FILTER (WHERE c.auth_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.user_profiles u WHERE u.phone=c.phone))::text AS no_auth_or_phone_match FROM public.crm_customers c LEFT JOIN public.user_profiles p ON p.id=c.auth_user_id"
      )).rows[0] || null;
      report.userProfileCrmCoverage = (await client.query(
        "SELECT count(*)::text AS user_profiles, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.crm_customers c WHERE c.auth_user_id=p.id))::text AS linked_by_auth_id, count(*) FILTER (WHERE p.phone IS NOT NULL AND EXISTS (SELECT 1 FROM public.crm_customers c WHERE c.phone=p.phone))::text AS phone_match_any_crm_customer, count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.crm_customers c WHERE c.auth_user_id=p.id) AND NOT EXISTS (SELECT 1 FROM public.crm_customers c WHERE c.phone=p.phone))::text AS no_auth_or_phone_match FROM public.user_profiles p"
      )).rows[0] || null;
      report.crmCustomerGroups = (await client.query(
        "SELECT is_legacy, approval_status, approved_b2b, count(*)::text AS records FROM public.crm_customers GROUP BY is_legacy,approval_status,approved_b2b ORDER BY is_legacy,approval_status,approved_b2b"
      )).rows;
    }
    const privateResult = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='app_private' AND table_type='BASE TABLE' ORDER BY table_name"
    );
    const privateTables = privateResult.rows.map(row => row.table_name);
    report.appPrivateTables = privateTables;
    if (privateTables.includes('source_archives')) {
      report.sourceArchiveRowCount = Number((await client.query(
        'SELECT count(*)::text AS n FROM app_private.source_archives'
      )).rows[0].n);
      report.sourceArchiveGroups = (await client.query(
        "SELECT CASE WHEN source_path LIKE 'volume-images/%' THEN 'volume-images' WHEN source_path LIKE 'history/global/%' THEN 'history/global' WHEN source_path LIKE 'history/%' THEN 'history/scoped' ELSE 'other' END AS source_group, jsonb_typeof(payload) AS payload_type, count(*)::text AS archive_rows, coalesce(sum(CASE WHEN jsonb_typeof(payload)='array' THEN jsonb_array_length(payload) WHEN jsonb_typeof(payload)='object' AND jsonb_typeof(payload->'entries')='array' THEN jsonb_array_length(payload->'entries') ELSE 0 END),0)::text AS contained_items, coalesce(sum(octet_length(payload::text)),0)::text AS payload_bytes, min(imported_at) AS first_imported_at, max(imported_at) AS last_imported_at FROM app_private.source_archives GROUP BY 1,2 ORDER BY 1,2"
      )).rows;
      report.sourceArchiveOperationalCandidates = (await client.query(
        "SELECT CASE WHEN source_path LIKE 'history/global/%' THEN 'history/global' ELSE 'volume-images' END AS source_group, sha256, imported_at, jsonb_typeof(payload) AS payload_type, CASE WHEN jsonb_typeof(payload)='array' THEN jsonb_array_length(payload) WHEN jsonb_typeof(payload)='object' AND jsonb_typeof(payload->'entries')='array' THEN jsonb_array_length(payload->'entries') ELSE NULL END AS contained_items, CASE WHEN jsonb_typeof(payload)='object' THEN (SELECT count(*) FROM jsonb_object_keys(payload)) ELSE NULL END AS top_level_key_count, CASE WHEN jsonb_typeof(payload)='object' THEN (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(payload) AS keys(k) WHERE k = ANY(ARRAY['meta','schemaVersion','storageEngine','contacts','customers','crmCustomers','priceLists','priceListItems','priceHistory','deals','pipelines','inquiries','proformas','proformaVersions','orders','finalInvoices','payments','cheques','shipments','returns','activities','notifications','supportTickets','smsMessages','smsTemplates','users','roles','departments','settingsLists','sellerProfile','sanatpishConfig','syncState','systemSettings','accountingConfig','websiteIntegration','data','collections','records','items','snapshot','database','db','crm','crmDb','crmDatabase','export','backup','state','content','payload','version'])) ELSE NULL END AS recognized_top_level_keys FROM app_private.source_archives WHERE source_path LIKE 'history/global/%' OR source_path LIKE 'volume-images/%' ORDER BY source_path"
      )).rows;
      // The "other" archive group can contain historical application snapshots.
      // Inspect only JSON structure metadata (keys, types and item counts); never return payload values.
      // Inspect every archive outside history/global and volume-images. Never emit source paths,
      // arbitrary object keys, record identifiers, or payload values.
      report.sourceArchiveUnclassifiedMetadata = (await client.query(
        "WITH key_allowlist AS (SELECT ARRAY['meta','schemaVersion','storageEngine','contacts','customers','crmCustomers','priceLists','priceListItems','priceHistory','deals','pipelines','inquiries','proformas','proformaVersions','orders','finalInvoices','payments','cheques','shipments','returns','activities','notifications','supportTickets','smsMessages','smsTemplates','users','roles','departments','settingsLists','sellerProfile','sanatpishConfig','syncState','systemSettings','accountingConfig','websiteIntegration','data','collections','records','items','snapshot','database','db','crm','crmDb','crmDatabase','export','backup','state','content','payload','version']::text[] AS collection_keys, ARRAY['id','code','name','fullName','username','email','phone','mobile','companyName','customerName','contactId','customerId','orderId','inquiryId','proformaId','status','type','sourceSystem','channel','createdAt','updatedAt','items','sku','productId','quantity','price','amount','total','currency','address','city','postalCode','nationalId','taxId','note','message','action','actor','timestamp','created_at','updated_at','customer_id','contact_id','order_id','inquiry_id','proforma_id','company_name','customer_name','phone_number','mobile_number','sku_code','product_code','unit_price','line_total','total_amount','source_system']::text[] AS field_keys) SELECT CASE WHEN archive.source_path LIKE 'history/%' THEN 'history/scoped' ELSE 'other' END AS source_group, archive.sha256, archive.imported_at, jsonb_typeof(archive.payload) AS payload_type, octet_length(archive.payload::text)::text AS payload_bytes, CASE WHEN jsonb_typeof(archive.payload)='array' THEN jsonb_array_length(archive.payload) WHEN jsonb_typeof(archive.payload)='object' AND jsonb_typeof(archive.payload->'entries')='array' THEN jsonb_array_length(archive.payload->'entries') ELSE NULL END AS contained_items, CASE WHEN jsonb_typeof(archive.payload)='object' THEN (SELECT count(*) FROM jsonb_object_keys(archive.payload)) ELSE NULL END AS top_level_key_count, CASE WHEN jsonb_typeof(archive.payload)='object' THEN (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(archive.payload) AS keys(k) WHERE k = ANY(allowed.collection_keys)) ELSE NULL END AS recognized_top_level_keys, CASE WHEN jsonb_typeof(archive.payload)='array' THEN CASE WHEN jsonb_array_length(archive.payload)>0 THEN CASE WHEN jsonb_typeof(archive.payload->0)='object' THEN (SELECT count(*) FROM jsonb_object_keys(archive.payload->0)) ELSE NULL END ELSE NULL END ELSE NULL END AS first_array_item_key_count, CASE WHEN jsonb_typeof(archive.payload)='array' THEN CASE WHEN jsonb_array_length(archive.payload)>0 THEN CASE WHEN jsonb_typeof(archive.payload->0)='object' THEN (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(archive.payload->0) AS fields(k) WHERE k = ANY(allowed.field_keys)) ELSE NULL END ELSE NULL END ELSE NULL END AS recognized_array_item_keys, CASE WHEN jsonb_typeof(archive.payload)='object' THEN (SELECT jsonb_object_agg(k,jsonb_build_object('type',jsonb_typeof(v),'item_count',CASE WHEN jsonb_typeof(v)='array' THEN jsonb_array_length(v) WHEN jsonb_typeof(v)='object' THEN (SELECT count(*) FROM jsonb_object_keys(v)) ELSE NULL END,'nested_key_count',CASE WHEN jsonb_typeof(v)='object' THEN (SELECT count(*) FROM jsonb_object_keys(v)) ELSE NULL END,'recognized_nested_keys',CASE WHEN jsonb_typeof(v)='object' THEN (SELECT array_agg(nk ORDER BY nk) FROM jsonb_object_keys(v) AS nested(nk) WHERE nk = ANY(allowed.collection_keys)) ELSE NULL END,'nested_collection_metadata',CASE WHEN jsonb_typeof(v)='object' THEN (SELECT jsonb_object_agg(nk,jsonb_build_object('type',jsonb_typeof(nv),'item_count',CASE WHEN jsonb_typeof(nv)='array' THEN jsonb_array_length(nv) WHEN jsonb_typeof(nv)='object' THEN (SELECT count(*) FROM jsonb_object_keys(nv)) ELSE NULL END,'first_array_item_key_count',CASE WHEN jsonb_typeof(nv)='array' THEN CASE WHEN jsonb_array_length(nv)>0 THEN CASE WHEN jsonb_typeof(nv->0)='object' THEN (SELECT count(*) FROM jsonb_object_keys(nv->0)) ELSE NULL END ELSE NULL END ELSE NULL END,'recognized_array_item_keys',CASE WHEN jsonb_typeof(nv)='array' THEN CASE WHEN jsonb_array_length(nv)>0 THEN CASE WHEN jsonb_typeof(nv->0)='object' THEN (SELECT array_agg(fk ORDER BY fk) FROM jsonb_object_keys(nv->0) AS fields(fk) WHERE fk = ANY(allowed.field_keys)) ELSE NULL END ELSE NULL END ELSE NULL END)) FROM jsonb_each(v) AS nested_values(nk,nv) WHERE nk = ANY(allowed.collection_keys)) ELSE NULL END,'first_array_item_key_count',CASE WHEN jsonb_typeof(v)='array' THEN CASE WHEN jsonb_array_length(v)>0 THEN CASE WHEN jsonb_typeof(v->0)='object' THEN (SELECT count(*) FROM jsonb_object_keys(v->0)) ELSE NULL END ELSE NULL END ELSE NULL END,'recognized_array_item_keys',CASE WHEN jsonb_typeof(v)='array' THEN CASE WHEN jsonb_array_length(v)>0 THEN CASE WHEN jsonb_typeof(v->0)='object' THEN (SELECT array_agg(fk ORDER BY fk) FROM jsonb_object_keys(v->0) AS fields(fk) WHERE fk = ANY(allowed.field_keys)) ELSE NULL END ELSE NULL END ELSE NULL END)) FROM jsonb_each(archive.payload) AS entries(k,v) WHERE k = ANY(allowed.collection_keys)) ELSE NULL END AS top_level_value_metadata FROM app_private.source_archives AS archive CROSS JOIN key_allowlist AS allowed WHERE archive.source_path NOT LIKE 'history/global/%' AND archive.source_path NOT LIKE 'volume-images/%' ORDER BY source_group, archive.imported_at, archive.sha256"
      )).rows;
    }
    if (privateTables.includes('scoped_documents')) {
      report.privateScopedDocumentsByNamespace = (await client.query(
        "SELECT namespace, count(*)::text AS records, count(DISTINCT scope_id)::text AS scopes FROM app_private.scoped_documents GROUP BY namespace ORDER BY namespace"
      )).rows;
    }
    const authUsers = await client.query(
      "SELECT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema='auth' AND table_name='users') AS present"
    );
    report.authUsersTableExists = Boolean(authUsers.rows[0].present);
    if (report.authUsersTableExists) {
      try {
        const count = await client.query('SELECT count(*)::text AS n FROM auth.users');
        report.authUserCount = Number(count.rows[0].n);
      } catch (error) {
        report.authUserCount = 'not_readable';
      }
    }
    await client.query('ROLLBACK');
    report.readOnlyTransactionCompleted = true;
  } catch (error) {
    report.status = 'connection_or_query_failed';
    report.errorCode = error && error.code ? String(error.code) : 'UNCLASSIFIED';
  } finally {
    if (client) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      client.release();
    }
    if (pool) {
      try { await pool.end(); } catch (_) {}
    }
  }
} else {
  report.status = 'database_url_not_configured';
}
console.log(JSON.stringify(report));
})().catch((error) => {
  console.log(JSON.stringify({ status: 'inspection_failed', errorCode: error && error.code ? String(error.code) : 'UNCLASSIFIED' }));
});
NODE
)"; then
    printf '%s\n' "$DB_REPORT"
    WEBSITE_DB_FP="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("databaseEndpointFingerprint",""))' <<<"$DB_REPORT" 2>/dev/null || true)"
  else
    printf '%s\n' "DATABASE_INSPECTION=UNAVAILABLE_NODE_OR_POSTGRES_CLIENT"
  fi
fi

printf '%s\n' "===== CRM CONTAINER ENVIRONMENT INVENTORY ====="
if ((${#CRM_CONTAINERS[@]} == 0)); then
  printf '%s\n' "CRM_CONTAINERS=NOT_FOUND"
else
  for container in "${CRM_CONTAINERS[@]}"; do
    docker inspect "$container" | python3 -c '
import json,sys,hashlib
from urllib.parse import urlparse
d=json.load(sys.stdin)[0]
env=dict(x.split("=",1) for x in d.get("Config",{}).get("Env",[]) if "=" in x)
keys=["CRM_PREVIEW_MODE","CRM_RUNTIME_BACKEND","DATA_BACKEND","DATABASE_SCHEMA","DATABASE_ENV","DATABASE_SSL"]
fp=""
try:
 u=urlparse(env.get("DATABASE_URL",""))
 if u.hostname:
  fp=hashlib.sha256((u.hostname+":"+(str(u.port or 5432))+u.path).encode()).hexdigest()[:16]
except Exception:
 pass
website_fp=sys.argv[1]
print(json.dumps({
 "container":d.get("Name","").lstrip("/"),
 "state":d.get("State",{}).get("Status"),
 "environment":{k:env.get(k,"") for k in keys},
 "databaseUrlConfigured":bool(env.get("DATABASE_URL")),
 "databaseEndpointFingerprint":fp,
 "sameDatabaseEndpointAsWebsite":bool(fp and website_fp and fp==website_fp),
 "workingDirectory":d.get("Config",{}).get("WorkingDir")
},ensure_ascii=False))
' "$WEBSITE_DB_FP"
  done
fi

printf '%s\n' "===== PREFLIGHT CONCLUSION ====="
printf '%s\n' "CUTOVER_STATUS=NOT_PERFORMED"
printf '%s\n' "MIGRATION_STATUS=NOT_RUN"
printf '%s\n' "IMPORT_STATUS=NOT_RUN"
printf '%s\n' "DECISION=REVIEW_OUTPUT_AND_RECONCILE_REAL_SOURCE_BEFORE_ANY_PRODUCTION_CHANGE"
printf '%s\n' "SAFETY=NO_FILES_OR_DATABASE_ROWS_WERE_MODIFIED_BY_THIS_SCRIPT"
