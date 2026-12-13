import test from 'node:test';
import assert from 'node:assert/strict';
import { linkPreviouslyUnassignedWebsiteInquiry, resolveWebsiteInquiryOwner } from '../server/websiteInquiryOwner';

const actual = { id: 'dossier-a', sourceSystem: 'sanatpish', externalId: 'account-a',
  portalAccount: { portalUserId: 'auth-a' }, mobile: 'same-phone' };
const unrelated = { id: 'dossier-b', sourceSystem: 'crm', externalId: 'account-a', mobile: 'same-phone' };

test('only an exact and unique website identity resolves a dossier', () => {
  assert.equal(resolveWebsiteInquiryOwner([unrelated, actual], 'account-a'), actual);
  assert.equal(resolveWebsiteInquiryOwner([unrelated, actual], 'auth-a'), actual);
  assert.equal(resolveWebsiteInquiryOwner([actual, unrelated], 'same-phone'), undefined);
  assert.equal(resolveWebsiteInquiryOwner([unrelated, actual], undefined), undefined);
  assert.equal(resolveWebsiteInquiryOwner([actual, {...unrelated, portalAccount:{portalUserId:'account-a'}}], 'account-a'), undefined);
});

test('a late match attaches once without overriding an existing owner', () => {
  const waiting: { contactId?: string; updatedAt: string; revision: number } = { updatedAt: 'old', revision: 1 };
  assert.equal(linkPreviouslyUnassignedWebsiteInquiry(waiting, undefined, 'new'), false);
  assert.equal(linkPreviouslyUnassignedWebsiteInquiry(waiting, actual, 'new'), true);
  assert.deepEqual(waiting, { contactId: actual.id, updatedAt: 'new', revision: 1 });
  assert.equal(linkPreviouslyUnassignedWebsiteInquiry(waiting, unrelated, 'later'), false);
  assert.deepEqual(waiting, { contactId: actual.id, updatedAt: 'new', revision: 1 });
});
