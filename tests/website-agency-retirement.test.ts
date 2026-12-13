import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Request, Response } from 'express';
import { runtimeApi } from '../server/db/runtimeApi';
import { isRetiredAgencyNamespace, namespaces, omitRetiredAgencyNamespaces } from '../server/db/namespaces';

const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const agencyKeys = [
  'hyper_sanat_approved_dealers_v1', 'atlas_admin_active_agencies_v1', 'atlas_admin_dealers_v1',
  'hyper_sanat_agency_applications_v1', 'hyper_sanat_deposit_receipts_v1',
  'hyper_sanat_supply_requests_v1', 'atlas_admin_supply_reqs_v1', 'hyper_sanat_dealer_messages_v1',
];

test('every agency alias is retired without touching generic customer, order, invoice or SMS records', () => {
  const values = Object.fromEntries([...agencyKeys, 'atlas_admin_customers_v1', 'atlas_admin_orders_v1',
    'atlas_admin_official_invoices_v1', 'hyper_sanat_sms_logs_v1'].map(key => [key, 'historical']));
  assert.deepEqual(Object.keys(namespaces).filter(isRetiredAgencyNamespace).sort(), [...agencyKeys].sort());
  assert.deepEqual(Object.keys(omitRetiredAgencyNamespaces(values)).sort(), [
    'atlas_admin_customers_v1', 'atlas_admin_official_invoices_v1', 'atlas_admin_orders_v1', 'hyper_sanat_sms_logs_v1',
  ]);
  assert.equal(values[agencyKeys[0]], 'historical', 'persistence source is not mutated');
});

test('website runtime writes to each agency namespace are rejected before identity or storage', async () => {
  for (const key of agencyKeys) {
    let code = 200; let result: unknown;
    const response = {
      setHeader() { return this; },
      status(status: number) { code = status; return this; },
      json(body: unknown) { result = body; return this; },
    };
    await runtimeApi({ method: 'POST', body: { key, value: [] } } as Request, response as unknown as Response);
    assert.equal(code, 410, key);
    assert.deepEqual(result, { success: false, code: 'AGENCY_DISABLED' });
  }
  const api = read('server/db/runtimeApi.ts');
  assert.match(api, /metadata\.filter\(row=>!isRetiredAgencyNamespace\(row\.namespace\)/);
  assert.match(api, /adoptedNamespaces\(\)\.filter\(key=>!isRetiredAgencyNamespace\(key\)/);
});

test('agency pages are not mounted and no public navigation leads to them', () => {
  const app = read('src/App.tsx');
  assert.doesNotMatch(app, /import\("\.\/pages\/AgencyPage"\)|path="\/(?:agency|dealer)\//);
  assert.match(app, /path="\/admin\/\*"/);
  for (const path of ['src/components/layout/Header.tsx', 'src/components/layout/Footer.tsx', 'src/pages/ServicesPage.tsx']) {
    assert.doesNotMatch(read(path), /(?:to=|to:\s*)["']\/(?:agency|dealer)(?:\/|\?|"|')/, path);
  }
  const header = read('src/components/layout/Header.tsx');
  assert.match(header, /<Link\s+to=\{currentUser\.approvedB2B === true \? "\/account" : "\/consumer-dashboard"\}/);
  assert.match(header, /onClick=\{\(\) => void handleSignOut\(\)\}[\s\S]{0,800}aria-label="خروج از حساب"/);
});
