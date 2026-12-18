import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(file, 'utf8');

test('both customer portals use the single secure operational list and keep inquiry actions in My Orders', () => {
  for (const page of ['AccountPage', 'ConsumerDashboardPage']) {
    const source = read(`src/pages/${page}.tsx`);
    assert.match(source, /<CustomerOperationalPanel key=\{[^}]+\} view=\{activeTab === "shipments" \? "shipments" : "orders"\} sessionKey=\{/);
    assert.match(source, /<CustomerOrderFilters value=\{orderFilter\}/);
    assert.match(source, /<PortalInquiries [^>]+filter=\{orderFilter\} hideHeader/);
    assert.doesNotMatch(source, /visibleOrderHistory\.map/);
    assert.doesNotMatch(source, /<PortalRecentOrders/);
  }
  const account = read('src/pages/AccountPage.tsx');
  const consumer = read('src/pages/ConsumerDashboardPage.tsx');
  assert.match(account, /id: "shipments", label: "مرسوله‌های من"/);
  assert.match(consumer, /id: "shipments", label: "مرسوله‌های من"/);
  assert.match(consumer, /<CustomerOperationalPanel key=\{[^}]+\} view="orders" sessionKey=\{/);
  const panel = read('src/components/portal/CustomerOperationalPanel.tsx');
  assert.match(panel, /fetchCustomerPortalOperations\(query, controller\.signal\)/);
  assert.match(panel, /pageSize: 20/);
  assert.match(panel, /setPage\(p => p \+ 1\)/);
  assert.match(panel, /اقدام بعدی شما/);
  const service = read('src/services/customerPortalOperations.ts');
  assert.match(service, /CUSTOMER_OPERATIONS_RESPONSE_INVALID/);
  assert.match(service, /redirect: 'error'/);
  const quotes = read('src/components/portal/PortalInquiries.tsx');
  assert.match(quotes, /شماره پیگیری/);
  assert.match(quotes, /item\.requestNumber \|\| item\.id/);
  assert.match(quotes, /onClick=\{\(\) => handlePrint\(item\.id\)\}/);
});

test('portal refresh clears identity only on explicit rejection while mounted', () => {
  const auth = read('src/context/AuthContext.tsx');
  const refresh = auth.slice(auth.indexOf('      hydratePortal()'), auth.indexOf('    const sessionUpdated'));
  assert.ok(refresh.length > 0);
  assert.match(refresh, /mounted &&[^\n]*error\.status === 401/);
  assert.doesNotMatch(refresh, /catch\(\(\) =>/);
  assert.match(auth, /atlas-session-updated/);
});
