import test from 'node:test';
import assert from 'node:assert/strict';
import { inquiryChannelGroup, isInquiryChannelGroup, matchesInquiryChannelGroup, DIRECT_INQUIRY_CHANNELS } from '../shared/inquiryChannels.ts';
test('only the verified website channel enters the website workspace', () => {
  assert.equal(inquiryChannelGroup('website_sanatpish'), 'website');
  assert.equal(inquiryChannelGroup('website'), 'other');
  assert.equal(inquiryChannelGroup('sepidar'), 'other');
});
test('direct channels remain distinct from website and accounting', () => {
  for (const channel of DIRECT_INQUIRY_CHANNELS) assert.equal(inquiryChannelGroup(channel), 'direct');
  for (const channel of ['forza', 'accounting', 'sepidar', undefined, null, '', 'future_channel']) assert.equal(inquiryChannelGroup(channel), 'other');
});
test('partition is exhaustive, disjoint and validates filters', () => {
  const groups = ['website','direct','other'] as const;
  const rows = ['website_sanatpish', 'in_person', 'phone', 'messenger', 'forza', 'accounting', undefined, 'unknown'];
  for (const row of rows) assert.equal(groups.filter(g => matchesInquiryChannelGroup(row, g)).length, 1);
  assert.equal(isInquiryChannelGroup('all'), false);
  assert.equal(isInquiryChannelGroup(['website']), false);
  assert.equal(isInquiryChannelGroup('other'), true);
});
