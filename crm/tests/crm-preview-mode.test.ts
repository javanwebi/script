import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crmAuthBase } from '../authPaths';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

test('CRM preview is read-only and never falls through to CRM schema migration', () => {
  const server = read('crm/server.ts');
  const auth = read('crm/server/auth.ts');
  assert.match(server, /CRM_PREVIEW_MODE = process\.env\.CRM_PREVIEW_MODE === '1'/);
  assert.match(server, /CRM_PREVIEW_READ_ONLY/);
  const connection = read('server/db/connection.ts');
  assert.match(connection, /CRM_PREVIEW_MODE==='1'.*default_transaction_read_only=on/);
  assert.match(server, /!\['GET', 'HEAD', 'OPTIONS'\]\.includes\(req\.method\)/);
  assert.match(server, /if \(!CRM_PREVIEW_MODE\) startSanatpishBackgroundPoller\(\)/);
  assert.match(auth, /PREVIEW_ADMIN_ONLY/);
  assert.match(auth, /public\.user_profiles/);
  assert.match(auth, /if \(process\.env\.CRM_PREVIEW_MODE === '1'\)/);
  assert.match(auth, /authBase = crmAuthBase\(process\.env\.CRM_PREVIEW_MODE === '1'\)/);
  assert.equal(crmAuthBase(true), '/api/crm-preview/auth');
  assert.equal(crmAuthBase(false), '/api/crm/auth');
  const api = read('crm/src/services/crmApi.ts');
  assert.match(api, /AUTH_BASE = crmAuthBase\(import\.meta\.env\.VITE_CRM_PREVIEW_MODE === 'true'\)/);
  assert.match(auth, /preview_read_only|preview/);
});

test('CRM preview ships clearly marked demo records and a same-origin /crm asset base', () => {
  const database = read('crm/server/db.ts');
  const vite = read('crm/vite.config.ts');
  const app = read('crm/src/App.tsx');
  assert.match(database, /preview-customer-1/);
  assert.match(database, /preview-deal-1/);
  assert.match(database, /preview-sku-hs-100/);
  assert.match(database, /sanatpishConfig\.clientSecret = ''/);
  assert.match(database, /smsGatewayConfig\.apiKey = ''/);
  assert.match(database, /apiKeyOrToken: previewMode \? ''/);
  assert.match(vite, /base: '\/crm\/'/);
  assert.match(app, /نسخه پیش‌نمایش CRM صنعت‌پیش/);
  assert.match(app, /VITE_CRM_PREVIEW_MODE/);
  const authGate = read('crm/src/components/AuthGate.tsx');
  assert.match(authGate, /ورود مدیر مجموعه به پیش‌نمایش CRM/);
  assert.match(authGate, /href="\/admin"/);
});

test('admin does not expose the CRM preview as an operational workspace before cutover', () => {
  const admin = read('src/admin/AdminLayout.tsx');
  assert.doesNotMatch(admin, /window\.location\.assign\('\/crm\/'\)/);
  assert.doesNotMatch(admin, /id: 'crm_workspace'/);
});

test('VPS preview deploy uses an isolated port and preserves the main website release', () => {
  const deploy = read('ops/deploy-crm-preview-vps.sh');
  assert.match(deploy, /127\.0\.0\.1:3021:3000/);
  assert.match(deploy, /127\.0\.0\.1:3013/);
  assert.match(deploy, /CRM_PREVIEW_MODE=1/);
  assert.match(deploy, /allowed=\{/);
  assert.match(deploy, /SUPABASE_PUBLISHABLE_KEY/);
  assert.doesNotMatch(deploy, /SUPABASE_SERVICE_ROLE_KEY|SANATPISH_CLIENT_SECRET|SMS_GATEWAY_API_KEY/);
  assert.match(deploy, /nginx -t/);
  assert.match(deploy, /\[\"nginx\", \"-T\"\]/);
  assert.match(deploy, /CRM_PREVIEW_NGINX_VHOST_FILE=/);
  assert.doesNotMatch(deploy, /sanatpish-domain-20261103\.conf/);
  assert.match(deploy, /CRM_PREVIEW_DEPLOY_OK/);
  assert.match(deploy, /CRM_PREVIEW_AUTH_GATE_OK/);
  assert.match(deploy, /CRM_PREVIEW_WRITE_GUARD_OK/);
  assert.match(deploy, /CRM_PREVIEW_LOCAL_AUTH_ROUTE_OK/);
  assert.match(deploy, /CRM_PREVIEW_PUBLIC_AUTH_ROUTE_OK/);
  assert.match(deploy, /CRM_PREVIEW_PUBLIC_AUTH_ROUTE_FAILED/);
  assert.match(deploy, /MAIN_WEBSITE_HEALTH_UNCHANGED/);
  assert.match(deploy, /location \^~ \/api\/crm-preview\/auth\//);
  assert.doesNotMatch(deploy, /location \^~ \/api\/auth\//);
  assert.doesNotMatch(deploy, /location \^~ \/api\/v1\//);
  assert.match(deploy, /refusing to replace it automatically/i);
});
