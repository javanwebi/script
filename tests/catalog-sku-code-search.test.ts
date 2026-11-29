import test from 'node:test';
import assert from 'node:assert/strict';
import { searchProductVariantsBySkuCode } from '../src/data/mockGenerator';
import type { Product } from '../src/types';

const family = {
  code: 'PFAM-کفی-یاتاقان-صن-GENERIC--PILLOW-BLOCK-279',
  name: 'کفی کامل یاتاقان',
  brand: 'Atlas',
  categorySlug: 'excel-v2-13-2',
  categoryName: 'یاتاقان و متعلقات',
  subcategory: 'یاتاقان و انواع محافظ یاتاقان',
  technicalSpecs: [],
  prices: { base: 0, retail: 0, wholesale: 0, dealer: 0 },
  stock: 0,
  inquiryOnly: true,
  images: ['/storage/products/catalog/e(236).png'],
  image: '/storage/products/catalog/e(236).png',
  imageScope: 'family-example',
  hasCatalogueImage: true,
  tags: ['کفی کامل یاتاقان'],
  unit: 'عدد',
  galleryImages: [{
    id: 'family-e236',
    url: '/storage/products/catalog/e(236).png',
    scope: 'family',
    identityVerified: true,
  }],
  variants: [
    { code: '10042', accountingCode: '10042', vitrinCode: '1056', size: '10×16', model: 'تلاویز', name: 'کفی کامل یاتاقان', images: [], active: true },
    { code: '37180', accountingCode: '37180', size: '12×12', model: 'تلویز', name: 'کفی کامل یاتاقان', images: [], active: true },
    { code: '40078', accountingCode: '40078', size: '10×10', model: 'تلاویز', name: 'کفی کامل یاتاقان', images: [], active: true },
  ],
} as unknown as Product;

test('numeric code search resolves 10042 to its exact SKU record', () => {
  const [result] = searchProductVariantsBySkuCode([family], '10042');
  assert.equal(result.code, '10042');
  assert.equal(result.name, 'کفی کامل یاتاقان');
  assert.equal(result.variantSize, '10×16');
  assert.deepEqual(result.images, ['/storage/products/catalog/e(236).png']);
  assert.equal(result.imageScope, 'family-example');
  assert.equal(result.hasCatalogueImage, true);
  assert.equal(result.galleryImages?.[0]?.scope, 'family');
});

test('storefront code 1056 resolves to the owning accounting SKU 10042', () => {
  const [result] = searchProductVariantsBySkuCode([family], '1056');
  assert.equal(result.code, '10042');
  assert.equal(result.name, 'کفی کامل یاتاقان — 10×16');
});

test('SKU name and size searches are not mistaken for accounting or vitrin code searches', () => {
  assert.deepEqual(searchProductVariantsBySkuCode([family], 'کفی کامل یاتاقان 10×16'), []);
  assert.deepEqual(searchProductVariantsBySkuCode([family], '10×16'), []);
});

test('unconfirmed storefront aliases are not invented for SKU 10042', () => {
  assert.deepEqual(searchProductVariantsBySkuCode([family], '1056/1'), []);
});

test('numeric code search normalizes Persian digits and resolves the exact 37180 SKU', () => {
  const [result] = searchProductVariantsBySkuCode([family], '۳۷۱۸۰');
  assert.equal(result.code, '37180');
});

test('numeric partial-code search resolves 40078 without returning its family image as a SKU image', () => {
  const [result] = searchProductVariantsBySkuCode([family], '4007');
  assert.equal(result.code, '40078');
  assert.deepEqual(result.images, []);
  assert.equal(result.image, undefined);
});

test('family-name searches are left to normal product search rather than numeric SKU lookup', () => {
  assert.deepEqual(searchProductVariantsBySkuCode([family], 'کفی کامل یاتاقان'), []);
});
