import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CRM_WORKSPACE_PATH, isLegacySalesAdminPath, isLegacySalesAdminTab, isRetiredAgencyAdminPath } from '../src/admin/adminCrmNavigation';

test('legacy sales entry points go to the standalone CRM', () => {
  assert.equal(CRM_WORKSPACE_PATH, '/crm/');
  for (const section of ['guest-quotes','inquiries','orders','crm','customers','grading','credit']) {
    assert.equal(isLegacySalesAdminPath('/admin/' + section), true, section);
    assert.equal(isLegacySalesAdminPath('/admin/' + section + '/detail'), true, section);
  }
  for (const tab of ['guest_quotes','pricing_inquiries','inquiries','orders','crm','customers','customer_grading']) {
    assert.equal(isLegacySalesAdminTab(tab), true, tab);
  }
});

test('catalog, reports, staff and customer portal stay in their own workspaces', () => {
  for (const path of ['/admin','/admin/agencies','/admin/products','/admin/clients','/admin/reports/top-customers','/admin/warehouse-accounts','/admin/staff-users','/admin/orders-archive','/crm/','/consumer-dashboard']) {
    assert.equal(isLegacySalesAdminPath(path), false, path);
  }
  for (const tab of ['agencies','dashboard','products','clients','staff_users','warehouse_accounts']) {
    assert.equal(isLegacySalesAdminTab(tab), false, tab);
  }
});

test('desktop and mobile expose CRM links, not legacy sales modules', () => {
  const layout = readFileSync(new URL('../src/admin/AdminLayout.tsx', import.meta.url), 'utf8');
  assert.equal(layout.match(/href=\{CRM_WORKSPACE_PATH\}/g)?.length, 2);
  assert.match(layout, /window\.location\.replace\(CRM_WORKSPACE_PATH\)/);
  assert.doesNotMatch(layout, /PricingInquiriesModule|OrdersModule|RealCustomersCrmModule|CustomerGradingModule/);
  assert.doesNotMatch(layout, /AgenciesAdminModule|id: 'agencies'|onNavigateAgency/);
});

test('retired agency pages are blocked without affecting other reports and customer pages', () => {
  for (const path of ['/admin/agencies','/admin/agencies/123','/admin/demo-agencies','/admin/reports/top-agencies','/admin/reports/top-agencies/']) {
    assert.equal(isRetiredAgencyAdminPath(path), true, path);
  }
  for (const path of ['/admin','/admin/reports/top-customers','/admin/reports/top-products','/admin/clients','/admin/agencies-archive','/crm/','/consumer-dashboard']) {
    assert.equal(isRetiredAgencyAdminPath(path), false, path);
  }
  const layout = readFileSync(new URL('../src/admin/AdminLayout.tsx', import.meta.url), 'utf8');
  assert.match(layout, /isRetiredAgencyAdminPath\(path\)/);
  assert.match(layout, /navigate\('\/admin', \{ replace: true \}\)/);
  const api = readFileSync(new URL('../server/db/adminReports.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(api, /from public\.agencies/);
  assert.match(api, /topAgencies:\[\]/);
});
