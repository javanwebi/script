import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const file = (name: string) => fs.readFileSync(path.resolve(process.cwd(), name), "utf8");
const one = file("ops/deploy-single-port-vps.sh");
const launcher = file("ops/deploy-main-bluegreen-vps.sh");
const mainEntrypoint = file("ops/sanatpish-deploy-main.sh");
const nimaDeploy = file("ops/deploy-forza-nima-pinned-vps.sh");

test("Nima promotion accepts only the canonical isolated release directory created by the site deployer", () => {
  assert.match(one, /RELEASE_ROOT="\$DEPLOY_ROOT\/releases"/);
  assert.match(one, /STAGE="\$RELEASE_ROOT\/\$STAMP"/);
  assert.match(nimaDeploy, /RELEASE_ROOT=\/opt\/sanatpish\/\.deploy\/releases/);
  assert.match(nimaDeploy, /\[\[ "\$STAGE" == "\$RELEASE_ROOT\/"\* \]\]/);
  assert.match(nimaDeploy, /dirname -- "\$STAGE"/);
  assert.match(nimaDeploy, /\[\[ -d "\$STAGE" && ! -L "\$STAGE" \]\]/);
  assert.match(nimaDeploy, /realpath -e -- "\$STAGE"/);
  assert.doesNotMatch(nimaDeploy, /\/opt\/sanatpish-unified-stage-/);
});

test("the canonical command deploys pinned main and fast-forwards the /opt/sanatpish source checkout only after successful promotion", () => {
  assert.match(mainEntrypoint, /APP=\/opt\/sanatpish/);
  assert.match(mainEntrypoint, /CURRENT_BRANCH=.*branch --show-current/);
  assert.match(mainEntrypoint, /\[\[ "\$CURRENT_BRANCH" == "main" \]\]/);
  assert.match(mainEntrypoint, /git -C "\$APP" diff --quiet && git -C "\$APP" diff --cached --quiet/);
  assert.match(mainEntrypoint, /git -C "\$APP" merge-base --is-ancestor HEAD "\$SHA"/);
  const deploy = mainEntrypoint.indexOf('SANATPISH_RELEASE_SHA="$SHA" bash "$TEMP"');
  const sync = mainEntrypoint.indexOf('git -C "$APP" merge --ff-only "$SHA"');
  assert.ok(deploy >= 0 && sync > deploy, "source checkout must only fast-forward after a successful deployment");
  assert.match(mainEntrypoint, /SOURCE_CHECKOUT_UPDATED path=\$APP commit=\$SHA/);
  assert.match(mainEntrypoint, /test "\$\(git -C "\$APP" rev-parse HEAD\)" = "\$SHA"/);
});

test("the existing server entrypoint always uses the fixed-port release script", () => {
  assert.match(launcher, /ops\/deploy-single-port-vps\.sh/);
  assert.match(launcher, /bash -n "\$SINGLE_TMP"/);
  assert.match(launcher, /bash "\$SINGLE_TMP"/);
  assert.ok(launcher.indexOf("bash \"$SINGLE_TMP\"") < launcher.indexOf("for p in 3006"));
});

test("one fixed website host port replaces rotating blue-green publication", () => {
  assert.match(one, /FIXED_PORT=3013/);
  assert.match(one, /test "\$ACTIVE" != "\$FIXED_PORT"/);
  assert.doesNotMatch(one, /for p in 3006 3007 3008 3009/);
  const canary = one.split("===== PRIVATE CANARY WITHOUT A HOST PORT =====")[1].split("===== PROMOTE ON SAME FIXED PORT")[0];
  assert.doesNotMatch(canary, /-p "127\.0\.0\.1:/);
  assert.match(one, /-p "127\.0\.0\.1:\$FIXED_PORT:3000"/);
  assert.match(one, /verify-single-port-canary\.mjs/);
});

test("container environment capture preserves multiline values without leaking them into Docker env files", () => {
  assert.match(one, /MULTILINE_ENV_FILE=/);
  assert.match(one, /LIVE_ENV_CAPTURE_OK multiline=/);
  assert.ok(one.includes('args_out.write(b"-e\\0"+entry.encode("utf-8")+b"\\0")'));
  assert.match(one, /mapfile -d '' MULTILINE_ENV_ARGS/);
  assert.equal((one.match(/MULTILINE_ENV_ARGS/g) ?? []).length, 3);
  assert.match(one, /override_keys/);
  assert.doesNotMatch(one, /MULTILINE_ENV_UNSUPPORTED/);
});

test("promotion retains same database and storage settings and reverses failures", () => {
  assert.match(one, /--env-file "\$ENV_FILE"/);
  assert.match(one, /"\$\{MOUNTS\[@\]\}"/);
  assert.match(one, /PROMOTING=1/);
  assert.match(one, /docker stop -t 12 "\$OLD"/);
  assert.match(one, /docker start "\$OLD"/);
  assert.match(one, /cp -p "\$BACKUP\/domain" "\$CONF_DOMAIN"/);
  assert.match(one, /SINGLE_PORT_NGINX_UPDATED/);
  assert.match(one, /DOMAIN_BUILD_AND_DATABASE_OK/);
  assert.match(one, /SANATPISH_SINGLE_PORT_RELEASE_OK/);
});

test("live preflight retries health and uses the canonical domain for HTTPS SNI", () => {
  assert.match(one, /wait_for_live_health\(\)/);
  assert.match(one, /for attempt in \$\(seq 1 8\)/);
  assert.match(one, /ACTIVE_HTTP_HEALTH/);
  assert.match(one, /ACTIVE_HTTPS_HEALTH/);
  assert.match(one, /https:\/\/sanatpish\.com\/api\/health/);
  assert.match(one, /--resolve "\$resolve_domain:443:127\.0\.0\.1"/);
  assert.doesNotMatch(one, /wait_for_live_health "https:\/\/127\.0\.0\.1/);
});

test("post-promotion HTTPS and database checks preserve canonical hostname and SNI without gating on STT", () => {
  const verify = one.slice(one.indexOf("===== VERIFY PUBLIC HTTPS ====="), one.indexOf("===== VERIFY DOMAIN AND IP ROUTE"));
  assert.ok(verify.includes("domain='sanatpish.com'"));
  assert.ok(verify.includes("--resolve',f'{domain}:443:127.0.0.1'"));
  assert.ok(verify.includes("get('/api/health')"));
  assert.ok(!verify.includes("forza-stt-info"));
  assert.ok(!verify.includes("https://127.0.0.1"));
});

test("Nginx root fallback accepts deep indentation only when it is a direct child of server", () => {
  assert.ok(one.includes("root_depth=nginx_depth_before(source,roots[0].start())"));
  assert.ok(!one.includes("NGINX_ROOT_INDENT_UNSAFE"));
  assert.ok(!one.includes("len(indent) <= 16"));

  const helperStart = one.indexOf("def nginx_depth_before(text, stop):");
  const helperEnd = one.indexOf("\ndef require_read_only_spa_guard", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = one.slice(helperStart, helperEnd);
  const fixture = `
import re
${helper}
source = "server {\\n" + (" " * 32) + "location / {\\n" + (" " * 36) + "try_files $uri /index.html;\\n" + (" " * 32) + "}\\n}\\n"
root = re.search(r"(?m)^([ \\t]*)location\\s+/\\s*\\{", source)
assert root
assert len(root.group(1)) == 32
assert nginx_depth_before(source, root.start()) == 1

nested = "server {\\n    location /nested/ {\\n        location / {\\n            try_files $uri /index.html;\\n        }\\n    }\\n}\\n"
nested_root = re.search(r"(?m)^([ \\t]*)location\\s+/\\s*\\{", nested)
assert nested_root
assert nginx_depth_before(nested, nested_root.start()) == 2
print("NGINX_ROOT_CONTEXT_FIXTURES_OK")
`;
  const result = spawnSync("python3", ["-c", fixture], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /NGINX_ROOT_CONTEXT_FIXTURES_OK/);
});

test("read-only SPA guard validation scans the complete root block without weakening the guard", () => {
  assert.ok(one.includes("def nginx_block_at(text, opening_brace):"));
  assert.ok(one.includes("def nginx_depth_before(text, stop):"));
  assert.ok(one.includes("def require_read_only_spa_guard(root_block, filename):"));
  assert.ok(one.includes('set(methods) not in ({"GET"},{"GET","HEAD"})'));
  assert.ok(one.includes("deny[ \\t]+all"));
  assert.ok(one.includes("root_block=nginx_block_at(source,roots[0].end()-1)"));
  assert.ok(one.includes("READ_ONLY_SPA_GUARD_OK"));
  assert.equal(one.includes("roots[0].start()+700"), false);
});

test("Nginx SPA guard parser handles long blocks, nested locations, comments and quoted braces", () => {
  const helperStart = one.indexOf("def nginx_block_at(text, opening_brace):");
  const helperEnd = one.indexOf("\ncontents=[Path(p).read_text() for p in files]", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = one.slice(helperStart, helperEnd);
  const fixture = `
import re
${helper}
source = """location / {
    root /srv/www;
    add_header X-Quoted "brace { } #";
    # fake { } limit_except POST { deny all; }
${Array.from({ length: 110 }, (_, index) => `    add_header X-Padding-${index} value;`).join("\n")}
    location /nested/ {
        limit_except POST {
            deny all;
        }
    }
    limit_except GET {
        deny all;
    }
    try_files $uri $uri/ /index.html;
}"""
root = re.search(r"(?m)^location\\s+/\\s*\\{", source)
assert root
block = nginx_block_at(source, root.end() - 1)
methods, _ = require_read_only_spa_guard(block, "fixture")
assert methods == ["GET"]
assert source.index("limit_except GET") > 700

nested_only = """location / {
    location /nested/ {
        limit_except GET {
            deny all;
        }
    }
}"""
nested_root = re.search(r"(?m)^location\\s+/\\s*\\{", nested_only)
try:
    require_read_only_spa_guard(
        nginx_block_at(nested_only, nested_root.end() - 1), "nested-only"
    )
except AssertionError as error:
    assert error.args[0][0] == "READ_ONLY_SPA_GUARD_NOT_PRESERVED"
else:
    raise AssertionError("nested-only guard must not protect the SPA root")

missing_deny = """location / {
    limit_except GET {
        allow all;
    }
}"""
missing_root = re.search(r"(?m)^location\\s+/\\s*\\{", missing_deny)
try:
    require_read_only_spa_guard(
        nginx_block_at(missing_deny, missing_root.end() - 1), "missing-deny"
    )
except AssertionError as error:
    assert error.args[0][0] == "READ_ONLY_SPA_GUARD_NOT_PRESERVED"
else:
    raise AssertionError("guard without deny all must be rejected")
print("NGINX_SPA_GUARD_PARSER_FIXTURES_OK")
`;
  const result = spawnSync("python3", ["-c", fixture], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /NGINX_SPA_GUARD_PARSER_FIXTURES_OK/);
});

test("private FORZA config is preserved without requiring AvalAI or GLM for realtime conversation", () => {
  assert.ok(one.includes('if [[ -f "$APP/.env.forza-voice" ]]'));
  assert.ok(one.includes('PRIVATE_FORZA_CONFIG_MOUNT_OK'));
  assert.doesNotMatch(one, /FORZA_VOICE_PROVIDER_NOT_AVALAI|AVALAI_API_KEY_NOT_EFFECTIVE|AVALAI_CANARY_CONFIG_OK/);
  assert.ok(one.includes("ops/verify-single-port-canary.mjs"));
  assert.match(file("ops/verify-single-port-canary.mjs"), /FORZA_REALTIME_PROVIDER_NOT_GISOO_QWEN/);
});

test("the private canary requires a real Gisoo Qwen Realtime session before promotion", () => {
  const canary = file("ops/verify-single-port-canary.mjs");
  assert.match(canary, /FORZA_REALTIME_PROVIDER_NOT_GISOO_QWEN/);
  assert.match(canary, /FORZA_QWEN_GISOO_REALTIME_CANARY_OK/);
  assert.match(canary, /FORZA_LIVE_CALL_PROVIDER_OK provider=qwen/);
  assert.match(canary, /turn_detection=semantic_vad/);
  assert.match(canary, /FORZA_QWEN_GISOO_AUDIO_APPEND_OK/);
  assert.match(canary, /buildGisooQwenSessionUpdate/);
  assert.match(canary, /isGisooQwenVoiceConfirmed/);
  assert.match(canary, /isGisooQwenTurnDetectionConfirmed/);
  assert.match(canary, /FORZA_QWEN_GISOO_SEMANTIC_VAD_NOT_CONFIRMED/);
  assert.match(canary, /FORZA_QWEN_API_KEY_NOT_EFFECTIVE/);
  assert.match(canary, /FORZA_QWEN_MIC_WORKLET_ASSET_OK/);
  assert.doesNotMatch(canary, /FORZA_VOICE_CANARY_AVALAI_READY_OK|FORZA_STT_CANARY_AVALAI_READY_DIBA_FALLBACK_OK|PRIVATE_CANARY_DIBA_BROWSER_MODEL_OK|PRIVATE_CANARY_DIBA_BROWSER_VOSK_SCRIPT_OK/);
});

test("private FORZA provider credentials are mounted read-only into each release", () => {
  assert.ok(one.includes('if [[ -f "$APP/.env.forza-voice" ]]'));
  assert.ok(one.includes('-v "$APP/.env.forza-voice:/app/.env.forza-voice:ro"'));
  assert.match(one, /Always bind the canonical host FORZA config/);
});

test("industrial belt PFAM reconciliation skips only PFAM-specific work in mixed lineage and keeps exact FAM projections", () => {
  assert.ok(one.includes('BELT_TAXONOMY_SQL="$STAGE/ops/sql/20261116_belt_family_taxonomy_followup.sql"'));
  assert.ok(one.includes('active_pfam'));
  assert.ok(one.includes('active_fam'));
  assert.ok(one.includes('PRODUCTION_CATALOG_FAMILY_LINEAGE'));
  assert.ok(one.includes('activePfam===0&&activeFam===0'));
  assert.ok(one.includes('const reason=activePfam>0?"mixed_fam_pfam_lineage":"legacy_fam_catalog"'));
  assert.ok(one.includes('PRODUCTION_BELT_PFAM_FOLLOWUP_SKIPPED reason='));
  assert.ok(one.includes('PRODUCTION_PFAM_DIRECT_SKU_FOLLOWUP_SKIPPED reason='));
  assert.ok(!one.includes('Mixed active FAM/PFAM family lineage; refusing to apply PFAM-only belt taxonomy follow-up'));
  assert.ok(one.includes('PRODUCTION_BELT_TAXONOMY_APPLIED backup_rows=138'));
  assert.ok(one.includes('PRODUCTION_BELT_TAXONOMY_ALREADY_APPLIED backup_rows=138'));
  assert.ok(one.includes('Existing belt taxonomy backup is incomplete'));
  assert.ok(one.includes('count(*)::int as rows from internal.catalog_belt_taxonomy_followup_backup_20261116'));

  assert.ok(one.includes('BELT_ENGINEERING_SQL="$STAGE/ops/sql/20261117_belt_family_engineering_corrections.sql"'));
  assert.ok(one.includes('PRODUCTION_BELT_ENGINEERING_SKIPPED reason='));
  assert.ok(one.includes('PRODUCTION_BELT_ENGINEERING_APPLIED variants=292 families=19 assignments=8 direct=14 categories=5'));
  assert.ok(one.includes('PRODUCTION_BELT_ENGINEERING_ALREADY_APPLIED variants=292 families=19 assignments=8 direct=14 categories=5'));
  assert.ok(one.includes('Existing belt engineering backup is incomplete'));

  assert.ok(one.includes('LEGACY_FAM_WELDING_SQL="$STAGE/ops/sql/20261121_legacy_fam_belt_welding_direct_skus.sql"'));
  assert.ok(one.includes('if(activeFam>0){'));
  assert.ok(one.includes('PRODUCTION_LEGACY_FAM_WELDING_SOURCE_LINEAGE'));
  assert.ok(one.includes('PRODUCTION_LEGACY_FAM_WELDING_DIRECT_SKUS_APPLIED_OR_VERIFIED count=3'));
  assert.ok(one.includes('PRODUCTION_PFAM_WELDING_DIRECT_SKUS_ALREADY_PRESENT count=3'));
  assert.ok(!one.includes('Mixed or missing FAM/PFAM lineage; refusing legacy welding SKU projection'));
  const famWeldingSql = file("ops/sql/20261121_legacy_fam_belt_welding_direct_skus.sql");
  assert.ok(famWeldingSql.includes('IF coalesce(active_fam,0) = 0 THEN'));
  assert.ok(!famWeldingSql.includes('coalesce(active_pfam,0) <> 0 OR'));

  const skuMenuSync = one.indexOf('===== APPLY SOURCE-VERIFIED SKU-LEVEL MENU ASSIGNMENTS =====');
  const belt = one.indexOf('===== APPLY GUARDED INDUSTRIAL BELT TAXONOMY RECONCILIATION =====');
  const engineering = one.indexOf('===== APPLY GUARDED BELT FAMILY ENGINEERING CORRECTIONS =====');
  const legacyFamDirect = one.indexOf('===== APPLY LEGACY FAM-ONLY WELDING EQUIPMENT DIRECT SKU PROJECTION =====');
  const customer360 = one.indexOf('===== APPLY CUSTOMER 360 AND MANUFACTURING REQUEST SCHEMA =====');
  assert.ok(skuMenuSync >= 0 && belt > skuMenuSync && engineering > belt && legacyFamDirect > engineering && customer360 > legacyFamDirect,
    "source SKU menu assignments run before guarded belt and customer migrations");

  const guestMigration = one.indexOf('20261128140000_guest_quote_warehouse_workflow.sql');
  const publicCodeMigration = one.indexOf('20261129140000_catalog_variant_public_codes.sql');
  const guestSchemaGate = one.indexOf('===== VERIFY GUEST QUOTE AND WAREHOUSE SCHEMA =====');
  const referenceArchiveSync = one.indexOf('scripts/sync-popd-reference-archives.mjs');
  const ownerCatalogSync = one.indexOf('scripts/sync-owner-catalog-corrections-to-adopted.mjs');
  const privateCanary = one.indexOf("echo '===== PRIVATE CANARY WITHOUT A HOST PORT ====='");
  assert.ok(
    guestMigration > customer360 &&
    publicCodeMigration > guestMigration &&
    guestSchemaGate > publicCodeMigration &&
    referenceArchiveSync > guestSchemaGate &&
    ownerCatalogSync > referenceArchiveSync &&
    ownerCatalogSync > skuMenuSync &&
    privateCanary > ownerCatalogSync,
    'owner sync must run after SKU menu projection to retire direct rows for promoted family variants before the private canary',
  );
  assert.ok(one.includes('GUEST_QUOTE_WAREHOUSE_SCHEMA_READY'));
  assert.ok(one.includes('SKU_PUBLIC_CODES_SCHEMA_READY'));
  assert.ok(one.includes('sync-owner-catalog-corrections-to-adopted.mjs'));
  assert.match(file('ops/verify-single-port-canary.mjs'), /OWNER_CATALOG_RUNTIME_SYNC_OK/);
  assert.ok(one.includes('catalog_belt_family_engineering_backup_20261117'));
  assert.ok(one.includes('tests/catalog-menu-semantic-guard.test.ts'));
  assert.ok(one.includes('tests/belt-category-experience.test.ts'));
  assert.ok(one.includes('tests/database/belt-family-taxonomy-followup.test.ts'));
  assert.ok(one.includes('tests/database/belt-family-engineering-corrections.test.ts'));
});

test("Gisoo Qwen realtime is the voice promotion gate and the existing private voice service is left untouched", () => {
  const canary = one.indexOf("ops/verify-single-port-canary.mjs");
  const promotion = one.indexOf("===== PROMOTE ON SAME FIXED PORT");
  const voice = one.indexOf("SITE_AND_GISOO_QWEN_REALTIME_HEALTHY");
  const cleanup = one.indexOf("===== STOP OLD WEBSITE CONTAINERS WITHOUT DELETING DATA");
  assert.ok(canary >= 0 && promotion > canary && voice > promotion && cleanup > voice);
  assert.ok(!one.includes('bash "$STAGE/ops/deploy-forza-nima-pinned-vps.sh"'));
  const tail = one.slice(cleanup);
  assert.ok(tail.includes('docker stop -t 8 "$stale"'));
  assert.ok(!tail.includes('docker rm -f "$stale"'));
  assert.match(tail, /RETAIN_REFERENCED_CONTAINER/);
});

test("owner-managed untracked mobile assets are copied into the isolated release stage", () => {
  const archive = one.indexOf('git -C "$APP" archive "$EXPECTED"');
  const build = one.indexOf('docker run --rm --pull=never');
  assert.ok(archive >= 0 && build > archive);
  const stage = one.slice(archive, build);
  assert.ok(stage.includes('if [[ -d "$APP/src/assets/IMAGESITE/mobile" ]]'));
  assert.ok(stage.includes('cp -a "$APP/src/assets/IMAGESITE/mobile/." "$STAGE/src/assets/IMAGESITE/mobile/"'));
  assert.ok(stage.includes('diff -qr "$APP/src/assets/IMAGESITE/mobile" "$STAGE/src/assets/IMAGESITE/mobile"'));
  assert.ok(stage.includes('PRESERVED_OWNER_MANAGED_MOBILE_ASSETS=YES'));
});

test("local vision canary resumes only stale persisted PostgreSQL index rows before promotion", () => {
  const prepare = one.indexOf('# Optional local vision sidecar:');
  const privateCanary = one.indexOf("echo '===== PRIVATE CANARY WITHOUT A HOST PORT ====='");
  const indexGate = one.indexOf('===== RESUME PERSISTED LOCAL IMAGE INDEX BEFORE PROMOTION =====');
  const promotion = one.indexOf("echo '===== PROMOTE ON SAME FIXED PORT");
  const gate = one.slice(indexGate, promotion);
  assert.ok(prepare >= 0 && prepare < privateCanary);
  assert.ok(indexGate > privateCanary && indexGate < promotion);
  assert.doesNotMatch(one.slice(privateCanary, indexGate), /SANATPISH_DISABLE_LOCAL_VISION_WARMUP=1/);
  assert.match(gate, /LIVE_VISION_STATUS=/);
  const liveProbe = gate.slice(0, gate.indexOf("VISION_INDEX_READY=0"));
  assert.match(liveProbe, /loadLocalVisionConfig\(process\.cwd\(\)\)/);
  assert.match(liveProbe, /localVisionProfile\(\)/);
  assert.match(liveProbe, /LIVE_VISION_CONFIG/);
  assert.doesNotMatch(liveProbe, /local-vision-status|siteAccessGate/);
  assert.ok(
    liveProbe.indexOf("loadLocalVisionConfig") < liveProbe.indexOf("localVisionProfile"),
    "load the mounted private vision config before reading the live encoder profile",
  );
  assert.match(gate, /CANARY_VISION_STATUS=/);
  assert.match(gate, /seq 1 360/);
  assert.match(gate, /sleep 5/);
  assert.match(gate, /CANARY_INDEX_NOT_READY/);
  assert.match(gate, /d\.total!==869/);
  assert.match(gate, /d\.approvedFamilies!==14/);
  assert.match(gate, /d\.approvedSkus!==26/);
  assert.match(gate, /d\.approvedImages!==14/);
  assert.match(gate, /d\.searchOnlyImages!==850/);
  assert.match(gate, /d\.approvedSkuImages!==14/);
  assert.match(gate, /d\.approvedFamilyImages!==5/);
  assert.match(gate, /d\.nonRecognitionImages!==855/);
  assert.match(gate, /d\.skuCandidateCount!==14/);
  assert.match(gate, /d\.familyCandidateCount!==0/);
  assert.match(gate, /next\.total!==869/);
  assert.match(gate, /next\.approvedFamilies!==14/);
  assert.match(gate, /next\.approvedSkus!==26/);
  assert.match(gate, /next\.approvedImages!==14/);
  assert.match(gate, /next\.searchOnlyImages!==850/);
  assert.match(gate, /next\.approvedSkuImages!==14/);
  assert.match(gate, /next\.approvedFamilyImages!==5/);
  assert.match(gate, /next\.nonRecognitionImages!==855/);
  assert.match(gate, /next\.skuCandidateCount!==14/);
  assert.match(gate, /next\.familyCandidateCount!==0/);
  assert.match(gate, /all-869-indexed; 14 exact-SKU photos only for customer recognition; five family photos are display-only/);
  assert.match(gate, /CANARY_FULL_CORPUS_OR_APPROVED_ONLY_POLICY_MISMATCH/);
  assert.match(gate, /LOCAL_VISION_RESUME_TIMEOUT_AFTER_30_MINUTES/);
  assert.match(gate, /LOCAL_VISION_PERSISTED_INDEX_RESUMED_OK/);
  assert.match(gate, /LIVE_CANARY_MISMATCH_/);
  const backend = file("server.ts");
  assert.match(backend, /SANATPISH_DISABLE_LOCAL_VISION_WARMUP!=='1'/);
  assert.match(backend, /persistence:databaseEnabled\(\)\?'postgres':'file'/);
  const index = file("src/services/catalogVisualIndex.ts");
  assert.match(index, /storedEntries:this\.entries\.size,missing,signatureChanged/);
  assert.match(index, /const missing=images\.filter\(row=>this\.entries\.get\(row\.id\)\?\.signature!==signature\(row\)\)/);
});

test("Nginx API route upgrade is idempotent for 12 consecutive releases (regression: exponential indentation)", () => {
  const startTag = `python3 - "$CONF1" "$CONF2" "$CONF_DOMAIN" "$FIXED_PORT" <<'PY'`;
  const startPos = one.indexOf(startTag);
  assert.ok(startPos >= 0);
  const codeStart = one.indexOf("\n", startPos) + 1;
  const codeEnd = one.indexOf("\nPY\nnginx -t\nsystemctl reload nginx", codeStart);
  assert.ok(codeEnd > codeStart);
  const migrationPython = one.slice(codeStart, codeEnd);
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "sanatpish-nginx-idempotence-"));
  try {
    const paths = ["ip", "https", "domain"].map(name => path.join(sandbox, name + ".conf"));
    for (let i = 0; i < paths.length; i++) {
      const indent = i === 2 ? " ".repeat(32) : " ".repeat(4);
      const host = i === 2 ? "sanatpish.com www.sanatpish.com" : "localhost";
      fs.writeFileSync(paths[i], `server {
    server_name ${host};
    location = /api/live {
        proxy_pass http://127.0.0.1:3013;
    }
${indent}location / {
        limit_except GET {
            deny all;
        }
        try_files $uri /index.html;
    }
}
`);
    }
    let first: string[] | undefined;
    for (let iteration = 0; iteration < 12; iteration++) {
      const cmd = spawnSync("python3", ["-c", migrationPython, ...paths, "3013"], {encoding: "utf8"});
      assert.equal(cmd.status, 0, `Nginx rewrite failed at repeat ${iteration + 1}: ${cmd.stderr || cmd.stdout}`);
      const current = paths.map(p => fs.readFileSync(p, "utf8"));
      if (first) assert.deepEqual(current, first, `vhost changed on identical deploy repeat ${iteration + 1}`);
      else first = current;
      assert.ok(current.every(config => config.length < 4096), "Nginx vhost unexpectedly ballooned");
      assert.ok(current[2].includes(" ".repeat(32) + "location / {"), "original 32-space root indent changed");
      assert.equal(current[1].split("# SANATPISH_API_WRITE_ROUTE_V2").length - 1, 1);
      assert.equal(current[2].split("# SANATPISH_API_WRITE_ROUTE_V2").length - 1, 1);
      assert.match(current[0], /limit_except GET/);
    }
  } finally {
    fs.rmSync(sandbox, {recursive: true, force: true});
  }
});

test("standalone Nginx hotfix is idempotent and preserves the same root whitespace", () => {
  const standalone = file("ops/fix-nginx-api-write-routing-vps.sh");
  const startTag = `python3 - "$HTTPS" "$HTTP" "$PORT" <<'PY'`;
  const startPos = standalone.indexOf(startTag);
  assert.ok(startPos >= 0);
  const codeStart = standalone.indexOf("\n", startPos) + 1;
  const codeEnd = standalone.indexOf("\nPY\n\nnginx -t", codeStart);
  assert.ok(codeEnd > codeStart);
  const migrationPython = standalone.slice(codeStart, codeEnd);
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "sanatpish-nginx-hotfix-"));
  try {
    const names = ["https", "http"].map(name => path.join(sandbox, name + ".conf"));
    for (const p of names) fs.writeFileSync(p, `server {
    server_name sanatpish.com www.sanatpish.com;
    location = /api/live { proxy_pass http://127.0.0.1:3013; }
    location / {
        limit_except GET { deny all; }
        try_files $uri /index.html;
    }
}
`);
    let snapshot: string[] | undefined;
    for (let i=0;i<8;i++) {
      const cmd=spawnSync("python3",["-c",migrationPython,...names,"3013"],{encoding:"utf8"});
      assert.equal(cmd.status,0,cmd.stderr || cmd.stdout);
      const next=names.map(p=>fs.readFileSync(p,"utf8"));
      if(snapshot)assert.deepEqual(next,snapshot);
      snapshot=next;
      assert.ok(next.every(s=>s.length<4096));
    }
  } finally {fs.rmSync(sandbox,{recursive:true,force:true});}
});

test("one-time recovery removes only runaway whitespace from the actual live-style vhost", () => {
  const repair = file("ops/repair-nginx-indentation-vps.sh");
  assert.ok(repair.includes("flock -w 15 9"));
  assert.ok(repair.includes("NGINX_REPAIR_ROLLBACK_OK"));
  assert.ok(repair.includes("systemctl reload nginx"));
  const marker = `python3 - "$CONF" <<'PY'`;
  const start = repair.indexOf(marker);
  assert.ok(start >= 0);
  const begin = repair.indexOf("\n", start) + 1;
  const end = repair.indexOf("\nPY\nnginx -t\nsystemctl reload nginx", begin);
  assert.ok(end > begin);
  const python = repair.slice(begin,end);
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "sanatpish-nginx-repair-test-"));
  try {
    const domain = path.join(sandbox,"domain.conf");
    const huge = " ".repeat(65536);
    const source = `server {
    listen 80;
    server_name sanatpish.com www.sanatpish.com;
${huge}# SANATPISH_API_WRITE_ROUTE_V2
${huge}location ^~ /api/ {
${huge}return 308 https://$host$request_uri;
${huge}}
${huge}location / {
        limit_except GET { deny all; }
        proxy_pass http://127.0.0.1:3013;
    }
}
`;
    fs.writeFileSync(domain,source);
    assert.ok(fs.statSync(domain).size>262144);
    const run=spawnSync("python3",["-c",python,domain],{encoding:"utf8"});
    assert.equal(run.status,0,run.stderr || run.stdout);
    const clean=fs.readFileSync(domain,"utf8");
    assert.ok(Buffer.byteLength(clean)<262144);
    const normalize=(text:string)=>text.replace(/^[ \t]+/gm,"");
    assert.equal(normalize(clean),normalize(source));
    assert.equal(clean.split("SANATPISH_API_WRITE_ROUTE_V2").length-1,1);
    assert.ok(clean.includes("proxy_pass http://127.0.0.1:3013;"));
    assert.ok(clean.includes("limit_except GET { deny all; }"));
  } finally { fs.rmSync(sandbox,{recursive:true,force:true}); }
});


test("release bundle gates match automatic KIKI camera capture and inline results, not removed confirmation UI", () => {
  const mobileScan = file("tests/mobile-scan-ui.test.ts");
  const cameraModal = file("src/components/search/AiVisualPartSearchModal.tsx");
  const kikiVision = file("src/components/search/ImageRegionReview.tsx");
  assert.match(one, /grep -RlF 'full-screen-camera-experience'.*dist\/assets/);
  assert.match(one, /grep -RlF 'kiki-inline-catalog-results'.*dist\/assets/);
  assert.doesNotMatch(one, /عکس‌برداری مجدد|تأیید و جستجوی قطعه/);
  assert.match(one, /tests\/forza-vision-kiki-fastpath\.test\.ts/);
  assert.ok(mobileScan.includes("uploadAndPrepareImage"));
  assert.ok(cameraModal.includes('uploadAndPrepareImage(dataUrl, "camera-capture.jpg")'));
  assert.ok(kikiVision.includes('data-testid="kiki-inline-catalog-results"'));
  assert.match(launcher, /grep -RlF 'kiki-inline-catalog-results'.*dist\/assets/);
  assert.doesNotMatch(launcher, /عکس‌برداری مجدد|تأیید و جستجوی قطعه/);
  assert.doesNotMatch(launcher, /grep -qF 'عکس‌برداری مجدد'/);
});

test("the production canary verifies the POPD reference archive and every approved image before promotion", () => {
  const canary = file("ops/verify-single-port-canary.mjs");
  for (const marker of [
    "/api/catalog/reference/status",
    "/api/catalog/reference/categories",
    "/api/catalog/reference/navigation-groups",
    "/api/catalog/reference/menu-category/",
    "/api/catalog/reference/product/",
    "POPD_REFERENCE_FAMILY_COUNT_MISMATCH",
    "POPD_REFERENCE_SKU_COUNT_MISMATCH",
    "POPD_REFERENCE_CATEGORY_COUNT_MISMATCH",
    "POPD_REFERENCE_GROUP_COUNT_MISMATCH",
    "POPD_REFERENCE_CATEGORY_MUST_BELONG_TO_EXACTLY_ONE_GROUP",
    "POPD_REFERENCE_STORAGE_IMAGES_MISSING",
    "POPD_REFERENCE_FAMILY_SKU_IMAGE_OVERLAP",
    "POPD_REFERENCE_FAMILY_IMAGE_URL_INVALID",
    "POPD_REFERENCE_PRODUCT_PREVIEW_IMAGE_OWNER_MISMATCH",
    "familyGalleryUrls",
    "variantOwnedImageUrls",
    "POPD_REFERENCE_STORAGE_IMAGES_OK",
    'method: "HEAD"',
  ]) {
    assert.ok(canary.includes(marker), "production catalogue canary is missing " + marker);
  }
  const start = canary.indexOf("===== POPD REFERENCE CATALOGUE CANARY =====");
  const end = canary.indexOf('for (const [route, key] of [', start);
  assert.ok(start >= 0 && end > start);
  const referenceGate = canary.slice(start, end);
  assert.ok(referenceGate.includes("referenceStatus.verifiedFamilyImageCount >= 28"));
  assert.ok(referenceGate.includes("sharedFamilySkuImageUrls"));
  assert.ok(referenceGate.includes('url.startsWith("/images/")'));
  assert.ok(referenceGate.indexOf("POPD_REFERENCE_STORAGE_IMAGES_OK") <
    referenceGate.indexOf("POPD_REFERENCE_CATEGORY_FAMILY_SKU_ROUTES_OK"));
  assert.ok(one.indexOf("node --import tsx ops/verify-single-port-canary.mjs") <
    one.indexOf("===== PROMOTE ON SAME FIXED PORT"));
  const syntax = spawnSync("node", ["--check", "ops/verify-single-port-canary.mjs"], { encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr || syntax.stdout);
});

test("public API latency smoke respects the site-access lock without exposing the full catalogue", () => {
  const smoke = file("scripts/performance/live-api-smoke.mjs");
  assert.ok(smoke.includes("'/api/site-access/status'"));
  assert.match(smoke, /siteAccess\?\.enabled === true && siteAccess\.authorized === false/);
  assert.match(smoke, /payload\?\.success === false && payload\?\.code === 'SITE_ACCESS_REQUIRED'/);
  assert.match(smoke, /public full catalogue unexpectedly bypassed the active site-access gate/);
});
