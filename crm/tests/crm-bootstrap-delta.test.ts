import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBootstrapDelta } from '../server/bootstrapDelta.ts';
import { mergeBootstrapSections } from '../src/services/bootstrapDelta.ts';

test('background updates transfer changed sections only and preserve unchanged references', () => {
  const large = Array.from({ length: 10_000 }, (_, i) => ({ sku: 'sku-' + i, price: i }));
  const first = { prices: large, orders: [{ id: 'a', status: 'new' }], meta: { updatedAt: 'one' } };
  const full = makeBootstrapDelta(first, undefined);
  const updated = { ...first, orders: [{ id: 'a', status: 'paid' }], meta: { updatedAt: 'two' } };
  const delta = makeBootstrapDelta(updated, JSON.stringify(full.hashes));
  assert.deepEqual(Object.keys(delta.data), ['orders', 'meta']);
  const merged = mergeBootstrapSections(first, delta.data, delta.hashes);
  assert.deepEqual(merged, updated);
  assert.equal(merged.prices, large);
  assert.ok(JSON.stringify(delta).length < JSON.stringify(full).length / 100);
});

test('authorization-reduced data replaces old contents and removed sections are not retained', () => {
  const previous = { contacts: [{ id: 'private' }], secretSection: ['removed'] };
  const full = makeBootstrapDelta(previous, undefined);
  const restricted = { contacts: [] as { id: string }[] };
  const delta = makeBootstrapDelta(restricted, JSON.stringify(full.hashes));
  assert.deepEqual(mergeBootstrapSections(previous, delta.data, delta.hashes), restricted);
  assert.deepEqual(makeBootstrapDelta(restricted, 'invalid').data, restricted);
});
