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

const dongilBx66Family = {
  code: 'FAM-507',
  name: 'تسمه دنده‌ای دانگیل',
  brand: 'DONGIL',
  variants: [{
    code: '1056',
    name: 'تسمه دانگيل دنده اي BX66',
    size: 'BX66',
    active: true,
    images: [],
  }],
} as unknown as Product;

test('numeric code search resolves 10042 to its exact SKU record', () => {
  const [result] = searchProductVariantsBySkuCode([family], '10042');
  assert.equal(result.code, '10042');
  assert.equal(result.name, 'کفی کامل یاتاقان');
  assert.equal(result.variantSize, '10×16 · تلاویز');
  assert.deepEqual(result.images, ['/storage/products/catalog/e(236).png']);
  assert.equal(result.imageScope, 'family-example');
  assert.equal(result.hasCatalogueImage, true);
  assert.equal(result.galleryImages?.[0]?.scope, 'family');
});

test('storefront code 1056 resolves to the owning accounting SKU 10042', () => {
  const [result] = searchProductVariantsBySkuCode([family], '1056');
  assert.equal(result.code, '10042');
  assert.equal(result.name, 'کفی کامل یاتاقان');
  assert.equal(result.variantSize, '10×16 · تلاویز');
});

test('colliding vitrin code 1056 keeps both SKUs and prioritizes the pillow-block vitrin match', () => {
  const results = searchProductVariantsBySkuCode([dongilBx66Family, family], '1056');
  assert.deepEqual(results.map(result => result.code), ['10042', '1056']);
  assert.equal(results[0].name, 'کفی کامل یاتاقان');
  assert.equal(results[0].variantSize, '10×16 · تلاویز');
  assert.equal(results[1].brand, 'DONGIL');
  assert.equal(results[1].variantSize, 'BX66');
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

test('numeric partial-code search resolves 40078 while clearly marking the shared family photo as an example', () => {
  const [result] = searchProductVariantsBySkuCode([family], '4007');
  assert.equal(result.code, '40078');
  assert.deepEqual(result.images, ['/storage/products/catalog/e(236).png']);
  assert.equal(result.imageScope, 'family-example');
  assert.equal(result.galleryImages?.[0]?.scope, 'family');
  assert.equal(result.variantSize, '10×10 · تلاویز');
});

test('family-name searches are left to normal product search rather than numeric SKU lookup', () => {
  assert.deepEqual(searchProductVariantsBySkuCode([family], 'کفی کامل یاتاقان'), []);
});


const teflonGuideFamily = {
  code: 'PFAM-OWNER-IMAGE-283-TEFLON-GUIDE-RAIL',
  name: 'گاید نگهدارنده ریل تفلونی',
  variants: [
    { code: '32760', accountingCode: '32760', vitrinCode: '1023', name: 'گاید نگهدارنده ریل تفلونی', active: true },
    { code: '36873', accountingCode: '36873', vitrinCode: '1023/3', name: 'گاید نگهدارنده ریل تفلونی', active: true },
    { code: '44625', accountingCode: '44625', vitrinCode: '1023/2', name: 'گاید نگهدارنده ریل تفلونی', active: true },
  ],
} as unknown as Product;

const dongilBx33Family = {
  code: 'FAM-507',
  name: 'تسمه دنده ای دانگیل',
  brand: 'DONGIL',
  variants: [{
    code: '1023',
    name: 'تسمه دانگيل دنده اي BX33',
    size: 'BX33',
    active: true,
    images: [],
  }],
} as unknown as Product;

const adjustableBaseFamily = {
  code: 'PFAM-OWNER-IMAGE-354-ADJUSTABLE-TABLE-BASE',
  name: 'پایه ریگلاژی میز',
  variants: [
    { code: '35461', accountingCode: '35461', vitrinCode: '1273/20', name: 'پایه ریگلاژی میز متحرک', active: true },
    { code: '35274', accountingCode: '35274', vitrinCode: '1273/20', name: 'پایه ریگلاژی میز ثابت', active: true },
  ],
} as unknown as Product;

test('an exact vitrin code does not also return longer prefix-sharing SKU codes', () => {
  const results = searchProductVariantsBySkuCode([teflonGuideFamily], '1023');
  assert.deepEqual(results.map(result => result.code), ['32760']);
});

test('colliding vitrin code 1023 prioritizes the teflon guide over DONGIL BX33 internal SKU', () => {
  const results = searchProductVariantsBySkuCode([dongilBx33Family, teflonGuideFamily], '1023');
  assert.deepEqual(results.map(result => result.code), ['32760', '1023']);
  assert.equal(results[0].name, 'گاید نگهدارنده ریل تفلونی');
  assert.equal(results[0].vitrinCode, '1023');
  assert.equal(results[1].name, 'تسمه دانگيل دنده اي BX33');
  assert.equal(results[1].brand, 'DONGIL');
});

const dongilBx43Family = {
  code: 'FAM-507',
  name: 'تسمه دنده‌ای دانگیل',
  brand: 'DONGIL',
  variants: [{
    code: '1033',
    name: 'تسمه دانگيل دنده اي BX43',
    size: 'BX43',
    active: true,
    images: [],
  }],
} as unknown as Product;

const rollerHolderFamily = {
  code: 'PFAM-OWNER-IMAGE-344-ROLLER-HOLDER-BASE',
  name: 'پایه نگهدارنده رولر',
  variants: [{
    code: '32142',
    accountingCode: '32142',
    vitrinCode: '1033',
    name: 'پایه نگهدارنده رولر',
    size: 'پین 12 · ارتفاع 77 · عرض 40 میلی‌متر',
    active: true,
    images: [],
  }],
} as unknown as Product;

test('colliding vitrin code 1033 prioritizes roller holder SKU 32142 over DONGIL BX43 internal SKU', () => {
  const results = searchProductVariantsBySkuCode([dongilBx43Family, rollerHolderFamily], '1033');
  assert.deepEqual(results.map(result => result.code), ['32142', '1033']);
  assert.equal(results[0].name, 'پایه نگهدارنده رولر');
  assert.equal(results[0].vitrinCode, '1033');
  assert.equal(results[1].name, 'تسمه دانگيل دنده اي BX43');
  assert.equal(results[1].brand, 'DONGIL');
});

test('a vitrin code intentionally shared by two variants resolves both exact SKUs', () => {
  const results = searchProductVariantsBySkuCode([adjustableBaseFamily], '1273/20');
  assert.deepEqual(results.map(result => result.code).sort(), ['35274', '35461']);
});


const aluminumRailFamily = {
  code: 'PFAM-OWNER-IMAGE-323-UNDER-BELT-RAIL-B',
  name: 'ریل آلومینیوم زیر تسمه B',
  variants: [
    { code: '36431', accountingCode: '1052/13', name: 'ریل آلومینیوم زیر تسمه B', size: 'جنس گالوانیزه', active: true },
    { code: '34411', accountingCode: '34411', name: 'ریل آلومینیوم زیر تسمه B', size: 'جنس آلومینیوم', active: true },
  ],
} as unknown as Product;

const ingoopFamily = {
  code: 'PFAM-OWNER-IMAGE-331-3-LOBE-INGOOP-RUBBER',
  name: 'لاستیک اینگوپ 3 پره',
  variants: [
    { code: '32590', accountingCode: '314/1', name: 'لاستیک اینگوپ 3 پره', active: true },
  ],
} as unknown as Product;

test('owner accounting code 1052/13 resolves to internal SKU 36431, not a fabricated SKU key', () => {
  const [result] = searchProductVariantsBySkuCode([aluminumRailFamily], '1052/13');
  assert.equal(result.code, '36431');
  assert.equal(result.accountingCode, '1052/13');
  assert.equal(result.name, 'ریل آلومینیوم زیر تسمه B');
});

test('owner accounting code 314/1 resolves to internal SKU 32590', () => {
  const [result] = searchProductVariantsBySkuCode([ingoopFamily], '314/1');
  assert.equal(result.code, '32590');
  assert.equal(result.accountingCode, '314/1');
  assert.equal(result.name, 'لاستیک اینگوپ 3 پره');
});


test('pillow block dimensions remain distinct SKUs with the exact owner names and model labels', () => {
  const [twelve] = searchProductVariantsBySkuCode([family], '37180');
  const [ten] = searchProductVariantsBySkuCode([family], '40078');
  assert.equal(twelve.name, 'کفی کامل یاتاقان');
  assert.equal(twelve.variantSize, '12×12 · تلویز');
  assert.equal(ten.name, 'کفی کامل یاتاقان');
  assert.equal(ten.variantSize, '10×10 · تلاویز');
});

const underBeltGuideFamily = {
  code: 'PFAM-OWNER-IMAGE-276-UNDER-BELT-GUIDE-C',
  name: 'ریل راهنما زیر تسمه c',
  variants: [
    { code: '33005', accountingCode: '33005', name: 'ریل راهنما زیر تسمه c', size: 'عمق زیر تسمه زیاد · ضخامت 1.5 میلی‌متر', active: true },
    { code: '10812', accountingCode: '10812', name: 'ریل راهنما زیر تسمه c', size: 'عمق زیر تسمه کم · ضخامت 1.5 میلی‌متر', active: true },
  ],
} as unknown as Product;

test('under-belt guide C variants keep the exact family name and their separate depth specifications', () => {
  const [deep] = searchProductVariantsBySkuCode([underBeltGuideFamily], '33005');
  const [shallow] = searchProductVariantsBySkuCode([underBeltGuideFamily], '10812');
  assert.equal(deep.name, 'ریل راهنما زیر تسمه c');
  assert.equal(deep.variantSize, 'عمق زیر تسمه زیاد · ضخامت 1.5 میلی‌متر');
  assert.equal(shallow.name, 'ریل راهنما زیر تسمه c');
  assert.equal(shallow.variantSize, 'عمق زیر تسمه کم · ضخامت 1.5 میلی‌متر');
});

const dongilBx32Family = {
  code: 'FAM-508',
  name: 'تسمه دنده‌ای دانگیل',
  brand: 'DONGIL',
  variants: [{
    code: '10232',
    name: 'تسمه دانگیل',
    size: 'BX32',
    active: true,
    images: [],
  }],
} as unknown as Product;

test('slash-delimited vitrin codes stay distinct from compact numeric SKU codes', () => {
  const [slashCode] = searchProductVariantsBySkuCode(
    [teflonGuideFamily, dongilBx32Family],
    '1023/2',
  );
  assert.equal(slashCode.code, '44625');
  assert.equal(slashCode.vitrinCode, '1023/2');

  const [compactCode] = searchProductVariantsBySkuCode(
    [teflonGuideFamily, dongilBx32Family],
    '10232',
  );
  assert.equal(compactCode.code, '10232');

  const [otherSlashCode] = searchProductVariantsBySkuCode(
    [teflonGuideFamily, dongilBx32Family],
    '1023/3',
  );
  assert.equal(otherSlashCode.code, '36873');
});
