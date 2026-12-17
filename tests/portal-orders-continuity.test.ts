import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(file, 'utf8');

test('both customer panels keep the same stages and quote actions on My Orders', () => {
  for (const page of ['AccountPage', 'ConsumerDashboardPage']) {
    const source = read(`src/pages/${page}.tsx`);
    assert.match(source, /<h2[^>]*>سفارش‌های من<\/h2>/);
    assert.match(source, /<CustomerOrderFilters value={orderFilter}/);
    assert.match(source, /<PortalInquiries [^>]+filter={orderFilter} hideHeader/);
  }
  const account = read('src/pages/AccountPage.tsx');
  assert.match(account, /<section aria-label="سفارش‌های ثبت‌شده"/);
  assert.match(account, /filteredOrders\.map\(\(ord\)/);
  assert.match(account, /ord\.invoiceDocumentUrl/);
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

import { orderGuide, purchaseMatches, quoteMatches, quoteDisplayStatus, matchesCustomerOrderFilter, customerPaymentLabel, receiptMatchesPaymentFilter } from '../src/utils/customerOrderFilters';

test('purchase search accepts localized digits, SKU, request and converted order references', () => {
  const quote = {id:'INQ-13', status:'approved', convertedOrderId:'ORD-93', items:[{productCode:'AX-12'}]};
  assert.equal(quoteMatches('ax ۱۲',quote),true);
  assert.equal(quoteMatches('ORD۹۳',quote),true);
  assert.equal(quoteMatches('INQ-۱۴',quote),false);
  assert.equal(purchaseMatches('كالا',['کالا']),true);
});

test('financial review, fulfillment and closed orders have distinct next steps', () => {
  const pending = {status:'registered',paymentStatus:'pending_review'};
  assert.equal(orderGuide(pending).step,0);
  assert.equal(orderGuide({...pending,paymentStatus:'check_approved'}).step,1);
  assert.equal(orderGuide({...pending,status:'shipped'}).step,2);
  assert.equal(orderGuide({...pending,status:'delivered'}).step,3);
  assert.equal(orderGuide({...pending,status:'cancelled'}).step,-1);
  assert.equal(orderGuide({...pending,status:'delivered',paymentStatus:'refunded'}).step,-1);
  assert.equal(matchesCustomerOrderFilter({...pending,paymentStatus:'refunded'},'payment'),false);
});

test('approved quotes stop qualifying for checkout at the exact expiry', () => {
  const quote = {status:'approved',priceValidityDate:'2026-12-18T00:00:00Z'};
  const expiry = Date.parse(quote.priceValidityDate);
  assert.equal(quoteDisplayStatus(quote,expiry-1),'approved');
  assert.equal(quoteDisplayStatus(quote,expiry),'expired');
});

test('incomplete checkout information must not be presented as a payable quote', () => {
  const valid = {status:'approved', customerDecision:'accepted', items:[{}], priceValidityDate:'2030-01-01T10:00:00Z'};
  assert.equal(quoteDisplayStatus(valid,0),'approved');
  assert.equal(quoteDisplayStatus({...valid,priceValidityDate:'invalid'},0),'needs_review');
  assert.equal(quoteDisplayStatus({...valid,items:[]},0),'needs_review');
  assert.equal(quoteDisplayStatus({...valid,customerDecision:null},0),'needs_review');
});

test('closed financial outcomes do not appear in active delivery stages', () => {
  for (const paymentStatus of ['refunded', 'credit_rejected']) {
    for (const status of ['registered', 'processing', 'shipped', 'delivered']) {
      const order = { status, paymentStatus };
      assert.equal(matchesCustomerOrderFilter(order, 'closed'), true);
      for (const filter of ['payment', 'processing', 'shipped', 'delivered'] as const) {
        assert.equal(matchesCustomerOrderFilter(order, filter), false);
      }
    }
  }
  assert.match(orderGuide({ status: 'shipped', trackingCode: '  ' }).next, /هنوز کد رهگیری ثبت نکرده/);
});

test('receipt filters and labels distinguish payment, credit, checks and refunds', () => {
  assert.equal(receiptMatchesPaymentFilter({status:'registered',paymentStatus:'awaiting_payment'}, 'pending'), true);
  assert.equal(receiptMatchesPaymentFilter({status:'cancelled',paymentStatus:'awaiting_payment'}, 'pending'), false);
  for (const paymentStatus of ['refunded','credit_rejected','credit_approved','check_approved','unknown']) {
    assert.equal(receiptMatchesPaymentFilter({status:'registered',paymentStatus}, 'pending'), false);
  }
  assert.equal(customerPaymentLabel('refunded'), 'وجه بازگشت داده شد');
  assert.equal(customerPaymentLabel('check_approved'), 'چک تأییدشده');
  assert.equal(customerPaymentLabel('unknown'), 'وضعیت مالی نامشخص');
});
