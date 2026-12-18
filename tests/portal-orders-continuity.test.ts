import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(file, 'utf8');

test('both customer panels keep the same stages and quote actions on My Orders', () => {
  for (const page of ['AccountPage', 'ConsumerDashboardPage']) {
    const source = read(`src/pages/${page}.tsx`);
    assert.match(source, /<h2[^>]*>\{activeTab === "shipments" \? "مرسوله‌های من" : "سفارش‌های من"\}<\/h2>/);
    assert.match(source, /<CustomerOrderFilters value={orderFilter}/);
    assert.match(source, /<PortalInquiries [^>]+filter={orderFilter} hideHeader/);
  }
  const account = read('src/pages/AccountPage.tsx');
  assert.match(account, /id: "shipments", label: "مرسوله‌های من"/);
  assert.match(account, /activeTab === "shipments" \? shipmentOrders : filteredOrders/);
  assert.match(account, /visibleOrderHistory\.map\(\(ord\)/);
  assert.match(account, /ord\.invoiceDocumentUrl/);
  const consumer = read('src/pages/ConsumerDashboardPage.tsx');
  assert.match(consumer, /id: "shipments", label: "مرسوله‌های من"/);
  assert.match(consumer, /activeTab === "shipments" \? shipmentOrders : filteredOrders/);
  assert.match(consumer, /trackingCode\) \|\| \["shipped", "delivered"\]/);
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
