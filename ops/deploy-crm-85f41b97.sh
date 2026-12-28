#!/usr/bin/env bash
# CRM-only release. No website deploy. Run as root on the existing VPS.
set -Eeuo pipefail
umask 077
export GIT_TERMINAL_PROMPT=0
REV=85f41b979e3353fb26d67bc8b710ffd887f79f00
ZIP="sanatpish-crm-scoped-$REV.zip"
TGZ="sanatpish-crm-$REV.tgz"
ZIP_SHA=1022f5e6444f88131160ec7346cc64a2d9174cd59e9512de4bda060b96d0af43
TGZ_SHA=18fa5e075f60d7e751e968a79a9944bfc07753e4c9e82a9d38c2d85a9e033d4f
SQL_SHA=50debda8e9d4d38422da00fbe58bddfc7c56eaf6a7b65717acfaca7ca4f887b1
C=sanatpish-crm-postgres-17b7aee
ROOT=/opt/sanatpish
HELPER="$ROOT/ops/deploy-crm-bundle.py"
D=$(mktemp -d /tmp/sanatpish-crm-release.XXXXXX)
trap 'echo "Release working directory: $D"' EXIT
[[ $(id -u) == 0 ]] || { echo ROOT_REQUIRED; exit 1; }
MODE=${1:---verify-only}
[[ "$MODE" == --verify-only || "$MODE" == --apply ]] || { echo INVALID_MODE; exit 1; }
echo "===== PINNED MAIN ====="
git -C "$ROOT" fetch --no-tags origin main
[[ "$(git -C "$ROOT" rev-parse FETCH_HEAD)" == "$REV" ]] || { echo MAIN_MOVED; exit 1; }
git -C "$ROOT" show "$REV:crm/database/migrations/0015_crm_sepidyar_v1_all_reference_data.sql" > "$D/migration.sql"
printf '%s  %s\n' "$SQL_SHA" "$D/migration.sql" | sha256sum -c -
echo "===== VERIFIED ZIP ====="
if [[ -f "${CRM_ZIP_PATH:-/root/$ZIP}" ]]; then
  cp -- "${CRM_ZIP_PATH:-/root/$ZIP}" "$D/$ZIP"
elif [[ -n "${CRM_ZIP_URL:-}" ]]; then
  curl -fLsS --retry 2 --retry-all-errors --max-time 120 "$CRM_ZIP_URL" -o "$D/$ZIP"
else
  echo "ZIP_REQUIRED: copy $ZIP to /root/ or supply CRM_ZIP_URL"; exit 1
fi
printf '%s  %s\n' "$ZIP_SHA" "$D/$ZIP" | sha256sum -c -
unzip -tq "$D/$ZIP"
unzip -q "$D/$ZIP" -d "$D"
printf '%s  %s\n' "$TGZ_SHA" "$D/$TGZ" | sha256sum -c -
echo "===== CRM PREFLIGHT ====="
python3 "$HELPER" --probe
python3 "$HELPER" --artifact "$D/$TGZ" --sha256 "$TGZ_SHA" --revision "$REV"
NODE_CODE=$(cat <<'NODE'
const {Client}=require('pg');
const fs=require('fs');
const crypto=require('crypto');
const sql=fs.readFileSync(0,'utf8');
const expected=process.argv[1],mode=process.argv[2];
const applied=mode==='apply';
const allowed=['customers','products','stockSummary','warehouses','partyPhones','partyAddresses','itemStocks','units','saleTypes','locations','currencies'];
const base=['sepidyar_v1_sync_config','sepidyar_v1_sync_resource_state','sepidyar_v1_sync_snapshots','sepidyar_v1_products','sepidyar_v1_warehouses','sepidyar_v1_stock_balances'];
const constraints=['sepidyar_v1_sync_config_resources_check','sepidyar_v1_sync_resource_state_resource_check','sepidyar_v1_sync_snapshots_resource_check'];
const columns=['source_binding','resource','external_id','party_ref','is_main','type_code','phone','address','location_ref','zip_code','title','city_title','province_title','item_ref','stock_ref','stock_code','stock_title','item_title','item_code','number','parent_ref','generation','read_at','imported_at'];
const must=(v,code)=>{if(!v)throw Error(code)};
const origin='http://78.39.83.109:8585';
let db;
(async()=>{
 must(crypto.createHash('sha256').update(sql).digest('hex')===expected,'MIGRATION_HASH_MISMATCH');
 must(['verify','apply'].includes(mode),'INVALID_MIGRATION_MODE');
 must(process.env.DATABASE_SCHEMA==='crm'||(process.env.DATABASE_SCHEMA==='adopted'&&process.env.CRM_SHARED_DATABASE_APPROVED==='1'),'UNAPPROVED_CRM_SCHEMA');
 const url=new URL(process.env.DATABASE_URL);
 for(const k of ['sslmode','sslrootcert','sslcert','sslkey','ssl','options'])url.searchParams.delete(k);
 db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:process.env.DATABASE_CA_CERT||fs.readFileSync('../certs/supabase-root-2021-ca.crt','utf8')},options:applied?'-c lock_timeout=5000 -c statement_timeout=60000':'-c default_transaction_read_only=on -c statement_timeout=10000',connectionTimeoutMillis:10000});
 await db.connect();
 const identity=(await db.query('SELECT current_database() AS name')).rows[0];
 must(identity.name===process.env.CRM_DATABASE_NAME,'DATABASE_IDENTITY_MISMATCH');
 const config=(await db.query("SELECT origin,resources,enabled,encrypted_credentials IS NOT NULL AS credentials_present FROM crm.sepidyar_v1_sync_config WHERE id=1")).rows[0];
 must(config&&config.origin===origin&&config.credentials_present&&config.enabled&&process.env.CRM_SEPIDYAR_V1_ENCRYPTION_KEY,'CRM_CONFIGURATION_MISSING');
 must(Array.isArray(config.resources)&&config.resources.every(x=>allowed.includes(x)),'UNKNOWN_SELECTED_RESOURCE');
 console.log('CURRENT_SELECTED_RESOURCES',JSON.stringify(config.resources));
 const check=async()=>{
  const tbl=(await db.query("SELECT c.relname,c.relrowsecurity,pg_has_role(c.relowner,'USAGE') AS can_alter FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='crm' AND c.relkind='r' AND c.relname=ANY($1::text[])",[[...base,'sepidyar_v1_reference_records']])).rows;
  must(base.every(name=>tbl.some(t=>t.relname===name)),'BASE_SCHEMA_INCOMPLETE');
  const cons=(await db.query("SELECT conname,pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE connamespace='crm'::regnamespace AND conname=ANY($1::text[])",[constraints])).rows;
  must(cons.length===3&&constraints.every(name=>cons.some(c=>c.conname===name)),'BASE_RESOURCE_CONSTRAINTS_MISSING');
  const ref=tbl.find(t=>t.relname==='sepidyar_v1_reference_records');
  if(ref){
   must(ref.relrowsecurity&&cons.every(c=>allowed.every(x=>c.def.includes("'"+x+"'"))),'REFERENCE_SCHEMA_PARTIAL_OR_UNEXPECTED');
   const cols=(await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema='crm' AND table_name='sepidyar_v1_reference_records'")).rows;
   must(columns.every(x=>cols.some(c=>c.column_name===x)),'REFERENCE_COLUMNS_MISSING');
   const pk=(await db.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='crm.sepidyar_v1_reference_records'::regclass AND contype='p'")).rows[0];
   must(pk&&pk.def==='PRIMARY KEY (source_binding, resource, external_id)','REFERENCE_PRIMARY_KEY_MISSING');
   const idx=(await db.query("SELECT to_regclass('crm.sepidyar_v1_reference_party_idx') IS NOT NULL AS phone_idx,to_regclass('crm.sepidyar_v1_reference_item_stock_idx') IS NOT NULL AS item_idx")).rows[0];
   must(idx.phone_idx&&idx.item_idx,'REFERENCE_INDEX_MISSING');
   return true;
  }
  must(tbl.filter(t=>base.slice(0,3).includes(t.relname)).every(t=>t.can_alter),'MIGRATION_ROLE_NOT_TABLE_OWNER');
  must((await db.query("SELECT has_schema_privilege('crm','CREATE') AS can_create")).rows[0].can_create,'MIGRATION_ROLE_CANNOT_CREATE');
  return false;
 };
 const exists=await check();
 if(!applied){console.log(exists?'MIGRATION_ALREADY_READY':'MIGRATION_0015_READY_TO_APPLY');return;}
 if(!exists){
  try{await db.query(sql);}catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}
 }
 must(await check(),'MIGRATION_POSTCHECK_FAILED');
 console.log('CRM_MIGRATION_0015_VERIFIED');
})().catch(e=>{console.error('CRM_MIGRATION_STOP:',/^[A-Z_0-9]+$/.test(e.message||'')?e.message:(e.code||'FAILED'));process.exitCode=1;}).finally(async()=>{if(db)await db.end().catch(()=>{});});
NODE
)
migration() {
  docker exec -i -w /workspace/crm "$C" node -e "$NODE_CODE" "$SQL_SHA" "$1" < "$D/migration.sql"
}
migration verify
if [[ "$MODE" == --verify-only ]]; then
  echo "CRM_RELEASE_VERIFIED_ONLY: no database or application changes"
  exit 0
fi
echo "NOTICE: all CRM/code checks passed; existing public catalog latency smoke failed. This action changes CRM ONLY."
read -r -p "Type CRM-ONLY to acknowledge and apply: " ACK </dev/tty
[[ "$ACK" == CRM-ONLY ]] || { echo CANCELLED; exit 1; }
echo "===== MIGRATION 0015: CRM ONLY ====="
migration apply
echo "===== DEPLOY CRM ONLY ====="
python3 "$HELPER" --artifact "$D/$TGZ" --sha256 "$TGZ_SHA" --revision "$REV" --apply-crm-only
echo "===== VERIFY LIVE CRM ====="
curl -fsS --max-time 20 http://127.0.0.1:3022/healthz |
python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] and d["revision"]==sys.argv[1]; print(d)' "$REV"
echo "CRM_DEPLOYMENT_COMPLETE: select all eleven verified resources in CRM settings"
