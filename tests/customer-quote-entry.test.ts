import test from 'node:test';
import assert from 'node:assert/strict';
import { canCreateSignedInInquiry, canSubmitCustomerInquiry } from '../api/portal';
import { customerQuoteOrdersPath, isValidQuoteQuantity } from '../src/utils/customerQuoteNavigation';

test('verified active website customers may request a quote without onboarding or price access', () => {
  const account = { authUserId: 'authenticated-DB-account', dbRole: 'client', active: true,
    role: 'retail', onboardingCompleted: false, canViewPrices: false, allowQuickSkuOrder: false };
  assert.equal(canSubmitCustomerInquiry(account), true);
  assert.equal(canSubmitCustomerInquiry({...account, dbRole: 'club', role: 'wholesale'}), true);
  assert.equal(canSubmitCustomerInquiry({...account, active: false, onboardingCompleted: true}), false);
  assert.equal(canSubmitCustomerInquiry({...account, mustChangePassword: true}), false);
  assert.equal(canSubmitCustomerInquiry({...account, registrationCredentialsPending: true}), false);
  assert.equal(canSubmitCustomerInquiry({...account, dbRole: 'super_admin', role: 'admin'}), false);
  assert.equal(canSubmitCustomerInquiry({...account, dbRole: undefined}), false);
  assert.equal(canSubmitCustomerInquiry({role: 'retail', onboardingCompleted: false}), false);
  assert.equal(canSubmitCustomerInquiry(undefined), false);
});

test('all identified active roles can create inquiries without gaining quote approval rights', () => {
  const account = { id: 'portal-user', authUserId: 'authenticated-account', active: true };
  for (const [dbRole, role] of [['client', 'retail'], ['club', 'wholesale'], ['super_admin', 'admin'],
    ['sales_manager', 'sales_manager'], ['warehouse_operator', 'warehouse_operator']]) {
    assert.equal(canCreateSignedInInquiry({...account, dbRole, role}), true);
  }
  assert.equal(canSubmitCustomerInquiry({...account, dbRole: 'super_admin', role: 'admin'}), false);
  assert.equal(canCreateSignedInInquiry(undefined), false);
  assert.equal(canCreateSignedInInquiry({...account, id: ''}), false);
  assert.equal(canCreateSignedInInquiry({...account, authUserId: undefined, role: 'admin'}), false);
  assert.equal(canCreateSignedInInquiry({...account, active: false}), false);
  assert.equal(canCreateSignedInInquiry({...account, active: undefined}), false);
  assert.equal(canCreateSignedInInquiry({...account, mustChangePassword: true}), false);
  assert.equal(canCreateSignedInInquiry({...account, registrationCredentialsPending: true}), false);
  assert.equal(canCreateSignedInInquiry({id: 'legacy-customer', role: 'retail', onboardingCompleted: true}), true);
});

test('both quote entry points route by signed-in account; quantities match server range', () => {
  assert.equal(customerQuoteOrdersPath({approvedB2B: true}), '/account?tab=orders_pricelist&filter=quote_pending');
  assert.equal(customerQuoteOrdersPath({approvedB2B: false}), '/consumer-dashboard?tab=orders&filter=quote_pending');
  for (const q of [1, 9999]) assert.equal(isValidQuoteQuantity(q), true);
  for (const q of [0, -1, 1.5, 10000, NaN, Infinity]) assert.equal(isValidQuoteQuantity(q), false);
});
