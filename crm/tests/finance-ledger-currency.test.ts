import test from 'node:test';
import assert from 'node:assert/strict';
import { amountInRial, convertCurrency, formatCurrency, numberToPersianWords } from '../src/utils/persian.ts';
import { isChequePaymentAlreadyCounted, resolveInvoiceOrderLinks, resolveReturnCurrency } from '../src/utils/financeLedgerLinks.ts';

test('currency display and base-unit conversion never infer an unspecified currency', () => {
  assert.match(formatCurrency(2500), /واحد پول نامشخص/);
  assert.match(formatCurrency(2500, 'USD'), /USD/);
  assert.match(numberToPersianWords(2500), /واحد پول نامشخص/);
  assert.match(numberToPersianWords(2500, 'TOMAN'), /تومان/);
  assert.equal(amountInRial(2500), null);
  assert.equal(amountInRial(2500, 'TOMAN'), 25000);
  assert.equal(amountInRial(2500, 'IRR'), 2500);
  assert.equal(amountInRial(undefined, 'IRR'), null);
  assert.equal(amountInRial(2500, 'USD'), null);
  assert.equal(convertCurrency(2500, 'TOMAN', 'IRR'), 25000);
  assert.equal(convertCurrency(25000, 'IRR', 'TOMAN'), 2500);
  assert.equal(convertCurrency(2500, undefined, 'IRR'), null);
});

test('ledger treats order and invoice as one charge only for a unique exact relationship', () => {
  const orders = [
    { id: 'order-a', finalInvoiceId: 'invoice-a', proformaId: 'pf-a', externalOrderId: 'site-a' },
    { id: 'order-b', proformaId: 'pf-b', externalOrderId: 'site-b' },
    { id: 'order-c', proformaId: 'pf-shared' },
    { id: 'order-d', proformaId: 'pf-shared' },
  ];
  const invoices = [
    { id: 'invoice-a', proformaId: 'pf-a', externalOrderId: 'site-a' },
    { id: 'invoice-b', proformaId: 'pf-b' },
    { id: 'invoice-ambiguous', proformaId: 'pf-shared' },
  ];
  const links = resolveInvoiceOrderLinks(orders, invoices);
  assert.deepEqual([...links.invoicedOrderIds].sort(), ['order-a', 'order-b']);
  assert.deepEqual([...links.ambiguousInvoiceIds], ['invoice-ambiguous']);
  assert.deepEqual([...links.ambiguousOrderIds].sort(), ['order-c', 'order-d']);
});

test('return currency comes only from one exact same-customer document link and rejects ambiguity', () => {
  const orders = [{ id: 'order-a', contactId: 'contact-a', currency: 'IRR' }];
  const proformas = [{ id: 'pf-a', contactId: 'contact-a', currency: 'IRR' }];
  const invoices = [{ id: 'invoice-a', contactId: 'contact-a', currency: 'IRR' }];
  assert.equal(resolveReturnCurrency({ contactId: 'contact-a', orderId: 'order-a' }, orders, proformas, invoices), 'IRR');
  assert.equal(resolveReturnCurrency({ contactId: 'contact-a', orderId: 'order-a', invoiceId: 'invoice-a' }, orders, proformas, invoices), 'IRR');
  assert.equal(resolveReturnCurrency({ contactId: 'contact-b', orderId: 'order-a' }, orders, proformas, invoices), null);
  assert.equal(resolveReturnCurrency({ contactId: 'contact-a' }, orders, proformas, invoices), null);
  assert.equal(resolveReturnCurrency({ contactId: 'contact-a', orderId: 'order-a', currency: 'USD' }, orders, proformas, invoices), null);
  assert.equal(resolveReturnCurrency({ contactId: 'contact-a', orderId: 'order-a', proformaId: 'pf-a' }, orders, [{ ...proformas[0], currency: 'TOMAN' }], invoices), null);
});

test('a cleared cheque is deduplicated only against its explicitly linked approved payment', () => {
  const approved = new Set(['payment-approved']);
  assert.equal(isChequePaymentAlreadyCounted({ paymentId: 'payment-approved' }, approved), true);
  assert.equal(isChequePaymentAlreadyCounted({ paymentId: 'different-payment' }, approved), false);
  assert.equal(isChequePaymentAlreadyCounted({}, approved), false);
});
