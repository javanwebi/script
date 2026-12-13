import test from 'node:test';
import assert from 'node:assert/strict';
import type { Product } from '../src/types';
import { prepareBulkProformaRequest, resolvePurchaseLines } from '../src/utils/purchaseList';

const makeSku = (code: string) => ({ code, name: code, prices: { base: 0, retail: 0, wholesale: 0, dealer: 0 } }) as Product;
test('bulk proforma accepts unpriced exact SKUs and combines repeated codes', () => {
  const sku = makeSku('SKU-1');
  const rows = resolvePurchaseLines('SKU-1, ۲\nsku-1, 3\nWRONG, 1', [sku]);
  assert.deepEqual(prepareBulkProformaRequest(rows), [{ product: sku, quantity: 5 }]);
  assert.deepEqual(prepareBulkProformaRequest(rows, { 0: false }), [{ product: sku, quantity: 3 }]);
});
test('bulk proforma refuses no selection, over 30 codes and cumulative quantity over 9999', () => {
  const sku = makeSku('SKU-1');
  assert.throws(() => prepareBulkProformaRequest(resolvePurchaseLines('SKU-1', [sku]), { 0: false }));
  assert.throws(() => prepareBulkProformaRequest(resolvePurchaseLines('SKU-1, 9999\nSKU-1, 1', [sku])));
  const catalogue = Array.from({ length: 31 }, (_, index) => makeSku('SKU-' + index));
  assert.throws(() => prepareBulkProformaRequest(resolvePurchaseLines(catalogue.map(x => x.code).join('\n'), catalogue)));
});
test('a bulk request preserves the exact variant identifiers rather than inheriting family accounting codes', () => {
  const family = {
    ...makeSku('FAM-1'), accountingCode: 'not-the-sku', vitrinCode: 'wrong-vitrine',
    variants: [{ code: 'SKU-9', accountingCode: 'ACC-9', vitrinCode: 'VIT-9', size: '40', name: 'Size 40' }],
  } as Product;
  const [accepted] = prepareBulkProformaRequest(resolvePurchaseLines('SKU-9, 2', [family]));
  assert.equal(accepted.product.code, 'SKU-9');
  assert.equal(accepted.product.accountingCode, 'ACC-9');
  assert.equal(accepted.product.vitrinCode, 'VIT-9');
  assert.equal(accepted.product.variantSize, '40');
});
