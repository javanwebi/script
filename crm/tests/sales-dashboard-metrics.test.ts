import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveSalesDashboardMetrics } from '../src/utils/salesDashboardMetrics.ts';
import { formatJalaliDateClient } from '../src/utils/persian.ts';

test('sales dashboard counts only real records, exact linked duplicates and current due dates', () => {
  const now = new Date('2026-12-17T08:00:00.000Z');
  const today = formatJalaliDateClient(now);
  const bootstrap: any = {
    inquiries: [
      { id: 'inq-web', externalId: 'SITE-44', channel: 'website_sanatpish', status: 'new', customerName: 'سایت' },
      { id: 'inq-live', channel: 'phone', status: 'new', customerName: 'تلفنی' },
    ],
    proformas: [
      { id: 'pf-web', source: 'website_sanatpish', externalInquiryId: 'SITE-44', status: 'inquiry_new', priceValidityDate: '2026-12-17T20:00:00.000Z' },
      { id: 'pf-expiring', source: 'manual', status: 'proforma_sent', priceValidityDate: '2026-12-18T07:00:00.000Z', proformaSerial: 8 },
      { id: 'pf-later', source: 'manual', status: 'proforma_sent', priceValidityDate: '2026-12-19T08:00:00.000Z' },
      { id: 'pf-draft', source: 'manual', status: 'proforma_draft' },
      { id: 'pf-approved', source: 'manual', status: 'customer_approved' },
    ],
    activities: [
      { id: 'act-today', contactId: 'contact-with-followup', dealId: 'deal-recent', rawDate: today, isDone: false },
      { id: 'act-done', contactId: 'contact-done', rawDate: today, isDone: true },
      { id: 'act-old', dealId: 'deal-stale', rawDate: '2026-11-01', isDone: true },
    ],
    contacts: [
      { id: 'contact-with-followup', name: 'مشتری پیگیری‌شده' },
      { id: 'contact-done', name: 'فقط سابقه تکمیل‌شده' },
      { id: 'contact-no-task', name: 'بدون پیگیری باز' },
    ],
    deals: [
      { id: 'deal-recent', status: 'Pending', updatedAt: '2026-10-01T00:00:00.000Z' },
      { id: 'deal-stale', status: 'Pending', updatedAt: '2026-11-01T00:00:00.000Z' },
      { id: 'deal-won', status: 'Won', updatedAt: '2026-10-01T00:00:00.000Z' },
    ],
    orders: [{ id: 'order-delayed', orderNumber: 'SP-1' }, { id: 'order-ok', orderNumber: 'SP-2' }, { id: 'order-unpaid', orderNumber: 'SP-3', financialStatus: 'unpaid' }],
    shipments: [{ id: 'ship-1', orderId: 'order-delayed', status: 'delayed' }],
  };

  const result = deriveSalesDashboardMetrics(bootstrap, now);
  assert.equal(result.websiteRequests.length, 1, 'exact external inquiry ID suppresses duplicate website projection');
  assert.equal(result.inquiriesNeedingAction.length, 2);
  assert.equal(result.proformasNeedingAction.length, 5, 'sent proformas and customer-approved drafts are actionable');
  assert.equal(result.followupsToday.length, 1);
  assert.deepEqual(result.customersWithoutFollowup.map((contact) => contact.id), ['contact-done', 'contact-no-task']);
  assert.deepEqual(result.stagnantDeals.map((deal) => deal.id), ['deal-stale']);
  assert.deepEqual(result.expiringProformas.map((proforma) => proforma.id), ['pf-expiring']);
  assert.deepEqual(result.ordersWithIssues.map((order) => order.id), ['order-delayed', 'order-unpaid']);
});
