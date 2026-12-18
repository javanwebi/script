import test from 'node:test';
import assert from 'node:assert/strict';
import { formatExactPersianDateTime } from '../src/utils/persian.ts';
import { scopeCrmResponse } from '../server/authorization.ts';
import type { EffectiveStaffContext } from '../server/auth.ts';

test('CRM exact quote-deadline formatter preserves the Tehran clock time and rejects invalid input', () => {
  const formatted = formatExactPersianDateTime('2026-12-17T06:30:00.000Z');
  assert.ok(formatted);
  assert.match(formatted!, /۱۰:۰۰/);
  assert.equal(formatExactPersianDateTime('not-a-date'), null);
  assert.equal(formatExactPersianDateTime(null), null);
});

test('authorized CRM proforma output retains the exact expiry timestamp without exposing share tokens', () => {
  const context: EffectiveStaffContext = {
    user: { id: 'seller-1', fullName: 'کارشناس فروش' } as any,
    sessionId: 'test-session', roleCodes: [], roleNames: [], isSuperAdmin: false,
    permissions: { proformas: ['view'] } as any,
    dataScope: 'own',
    commercialLimits: {
      maxDiscountPercent: 0, minPricePercentOfBase: 100, maxDealAmount: 0,
      canApproveCredit: false, canApprovePayment: false, canIssueFinalInvoice: false,
      canViewFinancials: false, canViewCostAndProfit: false,
    },
  };
  const state: any = {
    users: [{ id: 'seller-1', fullName: 'کارشناس فروش' }], contacts: [], deals: [], inquiries: [],
    proformas: [], orders: [], payments: [], cheques: [], supplyRequests: [], shipments: [], returns: [],
    supportTickets: [], customerAddresses: [], customerRelatedPersons: [], smsMessages: [], smsReceived: [],
    attachments: [], dossierNotes: [], activities: [], dailyTasks: [], cards: [], customerEvents: [],
    proformaVersions: [], approvalRequests: [],
  };
  const exactDeadline = '2026-12-18T07:42:31.521Z';
  const result = scopeCrmResponse('/api/crm/proformas', { ok: true, data: [{
    id: 'pf-1', assignedExpert: 'کارشناس فروش', proformaSerial: 5, validUntilJalali: '۱۴۰۵/۰۹/۲۷',
    priceValidityDate: exactDeadline, buyer: { name: 'مشتری ثبت‌شده' }, timeline: [], shareToken: 'must-not-leak',
  }] }, context, state);
  assert.equal(result.data[0].priceValidityDate, exactDeadline);
  assert.equal('shareToken' in result.data[0], false);
});
