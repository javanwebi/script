import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  POPD_COMMIT,
  SOURCES,
  OWNER_CATALOG_CORRECTIONS as rawCorrections,
  applyPillowBlockFamilyOverride,
  applyOwnerCatalogCorrections,
  validateE869Payload,
  validateEngineeredPayload,
} from '../scripts/sync-popd-reference-archives.mjs';

type CorrectionVariant = { code: string; name: string; accountingCode?: string; vitrinCode?: string; size?: string; model?: string; unit?: string; imageNumber?: number; ownerCreated?: boolean; inquiryOnly?: boolean; technicalSpecs?: {key: string; value: string}[] };
type CorrectionGroup = { familyCode: string; familyName: string; imageNumber?: number; imageScope?: string; primaryVariantCode: string; variants: CorrectionVariant[] };
const OWNER_CATALOG_CORRECTIONS = rawCorrections as readonly CorrectionGroup[];

const engineeredFixture = () => ({
  products: Array.from({ length: 492 }, (_, index) => ({
    code: `PFAM-${index + 1}`,
    variants: index === 0
      ? Array.from({ length: 10308 }, (_, skuIndex) => ({ code: `SKU-${skuIndex + 1}` }))
      : [],
  })),
  aliases: Array.from({ length: 3156 }, (_, index) => [`LEGACY-${index + 1}`, {}]),
  stats: {
    validSkus: 10308,
    sourceSkus: 10435,
    quarantinedSkus: 127,
    aliases: 1372,
    directSkus: 678,
  },
});

const e869Fixture = () => {
  const oldOwnerCodesByImage = new Map([
    [171, '32142'],
    [237, '32633'],
    [251, '42396'],
    [297, '35510'],
    [352, '36276'],
    [387, '39121'],
    [402, '34724'],
    [852, '33154'],
  ]);
  return {
    totalImages: 869,
    linkedImages: 869,
    uniqueSkusLinked: 869,
    variantSkusLinked: 869,
    familyImagesLinked: 0,
    unassignedImages: 0,
    directSkusLinked: 0,
    assignments: Array.from({ length: 869 }, (_, index): {targetKind: string; skuCode: string | null; url: string; familyCode?: string} => {
      const imageNumber = index + 1;
      return {
        targetKind: 'variant',
        skuCode: oldOwnerCodesByImage.get(imageNumber) || `SKU-${imageNumber}`,
        url: `/storage/products/catalog/e(${imageNumber}).png`,
      };
    }),
  };
};

test('pinned engineered POPD archive reconciles canonical families and SKU totals', () => {
  assert.deepEqual(validateEngineeredPayload(engineeredFixture()), {
    families: 492,
    aliasRows: 3156,
    validSkus: 10308,
    sourceSkus: 10435,
    quarantinedSkus: 127,
    ownerAddedSkus: 0,
    ownerAddedFamilies: 0,
  });
});

test('engineered archive refuses family, alias, or SKU count drift', () => {
  const payload = engineeredFixture();
  payload.products.pop();
  assert.throws(() => validateEngineeredPayload(payload), /FAMILY_TOTAL_INVALID/);
  const invalidStats = engineeredFixture();
  invalidStats.stats.validSkus--;
  assert.throws(() => validateEngineeredPayload(invalidStats), /STATS_INVALID_validSkus/);
});

test('pinned POPD e869 source has one unique variant owner for every image', () => {
  assert.deepEqual(validateE869Payload(e869Fixture()), {
    assignments: 869,
    uniqueSkus: 869,
    uniqueImages: 869,
    familyImages: 0,
    unassignedImages: 0,
  });
});

test('pillow-block override maps each owner-confirmed photo to its exact SKU and quarantines the wrong image', () => {
  const oldTargetCode = 'PFAM-کفی-یاتاقان-صن-GENERIC-PILLOW-BLOCK-296';
  const targetCode = 'PFAM-کفی-یاتاقان-صن-GENERIC--PILLOW-BLOCK-279';
  const sourceCode = 'PFAM-حفاظ-و-کاور-مح-GENERIC-BEARING-SAFE-222';
  const familyImage = '/images/nonbelt-studio/pillow-block-base.jpg';
  const image164 = '/storage/products/catalog/e(164).png';
  const image236 = '/storage/products/catalog/e(236).png';
  const image237 = '/storage/products/catalog/e(237).png';
  const image695 = '/storage/products/catalog/e(695).png';
  const engineered: any = {
    products: [
      {
        code: oldTargetCode,
        name: 'کفی یاتاقان صنعتی',
        description: 'توضیح قدیمی خانواده',
        subcategory: 'یاتاقان و انواع محافظ یاتاقان',
        variants: ['37180', '38905', '38949', '40076', '40078', '90018'].map(code => ({ code, name: 'old name', images: [] })),
        images: [familyImage],
        image: familyImage,
        hasCatalogueImage: true,
        galleryImages: [{ id: 'pillow-cover', url: familyImage, scope: 'family', identityVerified: true }],
        tags: ['کفی یاتاقان'],
        technicalSpecs: [{ key: 'نوع محصول', value: 'کفی یاتاقان صنعتی' }],
        resolvedAssignment: { submenuName: 'انواع یاتاقان', leafName: 'یاتاقان و انواع محافظ یاتاقان' },
        legacyFamilyCodes: ['FAM-10042'],
      },
      {
        code: sourceCode,
        name: 'حفاظ و کاور محافظ یاتاقان',
        variants: [{ code: '10042', name: 'old 10042', size: '10*16', images: [image695] }],
        images: [image695],
        image: image695,
        hasCatalogueImage: true,
        galleryImages: [{ id: 'e869-695-10042', url: image695, scope: 'variant', variantCode: '10042' }],
        description: 'حفاظ — شامل 1 کد فنی',
      },
      {
        code: 'PFAM-SOURCE-164',
        name: 'پایه راهنما',
        variants: [{ code: '36079', name: 'پایه راهنما', images: [image164] }],
        images: [image164], image: image164, hasCatalogueImage: true,
      },
      {
        code: 'PFAM-SOURCE-237',
        name: 'قطعه راهنمای کاشی',
        variants: [{ code: '32633', name: 'قطعه راهنمای کاشی', images: [image237] }],
        images: [image237], image: image237, hasCatalogueImage: true,
      },
    ],
    aliases: [['10042', { newFamilyCode: sourceCode }], ['FAM-10042', { newFamilyCode: oldTargetCode }]],
  };
  const e869: any = {
    totalImages: 869,
    linkedImages: 869,
    uniqueSkusLinked: 869,
    variantSkusLinked: 869,
    familyImagesLinked: 0,
    unassignedImages: 0,
    directSkusLinked: 0,
    assignments: Array.from({ length: 869 }, (_, index) => ({
      targetKind: 'variant',
      skuCode: index === 163 ? '36079' : index === 235 ? '32156' : index === 236 ? '32633' : index === 694 ? '10042' : `SKU-${index + 1}`,
      url: `/storage/products/catalog/e(${index + 1}).png`,
    })),
  };
  const override = {
    schemaVersion: 1,
    previousTargetFamilyCode: oldTargetCode,
    targetFamilyCode: targetCode,
    sourceFamilyCode: sourceCode,
    newFamilyName: 'کفی کامل یاتاقان',
    skuCodeToMove: '10042',
    skuNames: {
      '10042': 'کفی کامل یاتاقان — 10×16',
      '37180': 'کفی کامل یاتاقان — 12×12',
      '40078': 'کفی کامل یاتاقان — 10×10',
    },
    vitrinCode: '1056',
    skuVitrinCodes: { '10042': '1056' },
    skuVitrinCodeAliases: { '10042': ['1056/1'] },
    dimensions: { '10042': '10*16', '37180': '12*12', '40078': '10*10' },
    profile: 'PILLOW_BLOCK_BASE_PLATE_CODE_1056',
    categorySlug: 'excel-v2-13-2',
    submenuName: 'انواع یاتاقان',
    leafName: 'یاتاقان و انواع محافظ یاتاقان',
    familyImageToRemove: familyImage,
    familyImageToAssign: {
      currentSkuCode: '32156',
      id: 'FAM-FAM-35635-e(236).png',
      url: image236,
      fileName: 'e(236).png',
      title: 'کفی کامل یاتاقان — تصویر مرجع خانواده (تصویر 236)',
      titleEn: 'Pillow block base plate family reference',
      partClass: 'pillow_block_base_plate',
      scope: 'family',
      identityVerified: true,
      order: 0,
    },
    unassignImage: { skuCode: '10042', url: image695 },
  };

  const result = applyPillowBlockFamilyOverride(engineered, e869, override);
  const target = engineered.products.find((product: any) => product.code === targetCode);
  const source = engineered.products.find((product: any) => product.code === sourceCode);
  const unassigned = e869.assignments.find((assignment: any) => assignment.url === image695);
  const skuImageAssignments = [image164, image236, image237].map(url =>
    e869.assignments.find((assignment: any) => assignment.url === url)
  );

  assert.deepEqual(result.movedSkuCodes, ['10042', '37180', '40078']);
  assert.ok(target, 'Target family must exist after override');
  assert.ok(source, 'Source family must exist before override');
  assert.ok(unassigned, 'The wrong SKU image must be found in the unassigned archive');
  assert.ok(skuImageAssignments.every(Boolean), 'All three owner-confirmed SKU images must be found in the archive');

  const targetGalleryImages = target.galleryImages || [];
  assert.equal(targetGalleryImages.length, 3);
  assert.deepEqual(targetGalleryImages.map((image: any) => image.url), [image164, image236, image237]);
  assert.deepEqual(targetGalleryImages.map((image: any) => image.scope), ['variant', 'variant', 'variant']);
  assert.deepEqual(targetGalleryImages.map((image: any) => image.variantCode), ['10042', '37180', '40078']);
  assert.ok(targetGalleryImages.every((image: any) => image.identityVerified === true));
  assert.equal(target.name, 'کفی کامل یاتاقان');
  assert.equal(target.variants.length, 3);
  assert.ok(target.variants.some((variant: any) => variant.code === '10042'));
  assert.equal(target.hasCatalogueImage, true);
  assert.deepEqual(target.images, []);
  assert.equal(target.image, '');
  assert.equal(target.imageScope, 'variant-only');
  const sku10042 = target.variants.find((variant: any) => variant.code === '10042') as
    (typeof target.variants[number] & { accountingCode?: string; vitrinCode?: string; vitrinCodeAliases?: string[]; size?: string; model?: string }) | undefined;
  const sku37180 = target.variants.find((variant: any) => variant.code === '37180') as
    (typeof target.variants[number] & { accountingCode?: string; vitrinCode?: string; vitrinCodeAliases?: string[]; size?: string; model?: string }) | undefined;
  const sku40078 = target.variants.find((variant: any) => variant.code === '40078') as
    (typeof target.variants[number] & { accountingCode?: string; vitrinCode?: string; vitrinCodeAliases?: string[]; size?: string; model?: string }) | undefined;
  assert.ok(sku10042);
  assert.ok(sku37180);
  assert.ok(sku40078);
  assert.equal(sku10042.name, 'کفی کامل یاتاقان');
  assert.equal(sku37180.name, 'کفی کامل یاتاقان');
  assert.equal(sku40078.name, 'کفی کامل یاتاقان');
  assert.equal(sku10042.model, 'تلاویز');
  assert.equal(sku37180.model, 'تلویز');
  assert.equal(sku40078.model, 'تلاویز');
  assert.equal(sku10042.accountingCode, '10042');
  assert.equal(sku10042.vitrinCode, '1056');
  assert.equal(sku10042.vitrinCodeAliases, undefined);
  assert.doesNotMatch(sku10042.name, /1056|1056\/1/);
  assert.doesNotMatch(sku37180.name, /1056|1056\/1/);
  assert.doesNotMatch(sku40078.name, /1056|1056\/1/);
  assert.equal(sku37180.accountingCode, '37180');
  assert.equal(sku37180.vitrinCode, undefined);
  assert.equal(sku40078.accountingCode, '40078');
  assert.equal(sku40078.vitrinCode, undefined);
  assert.deepEqual(sku10042.images, [image164]);
  assert.deepEqual(sku37180.images, [image236]);
  assert.deepEqual(sku40078.images, [image237]);
  assert.equal(sku10042.size, '10×16');
  assert.equal(sku37180.size, '12×12');
  assert.equal(sku40078.size, '10×10');
  assert.doesNotMatch(String(target.description || ''), /1056|10042|37180|40078|کد ویترین|کد حسابداری/);
  assert.ok(!(target.tags || []).some((tag: any) => /1056|کد ویترین|کد حسابداری/i.test(String(tag))));
  assert.ok(!(target.technicalSpecs || []).some((spec: any) => /کد ویترین|کد حسابداری/i.test(String(spec.key))));
  assert.ok(!source.variants.some((variant: any) => variant.code === '10042'));
  assert.ok(!engineered.products.find((product: any) => product.code === 'PFAM-SOURCE-164')?.variants.some((variant: any) => (variant.images || []).includes(image164)));
  assert.ok(!engineered.products.find((product: any) => product.code === 'PFAM-SOURCE-237')?.variants.some((variant: any) => (variant.images || []).includes(image237)));

  const firstAlias = engineered.aliases[0][1];
  const secondAlias = engineered.aliases[1][1];
  assert.ok(typeof firstAlias === 'object' && firstAlias !== null);
  assert.ok(typeof secondAlias === 'object' && secondAlias !== null);
  assert.equal(firstAlias.newFamilyCode, targetCode);
  assert.equal(secondAlias.newFamilyCode, targetCode);

  assert.equal(unassigned.targetKind, 'unassigned');
  assert.equal(unassigned.skuCode, null);
  for (const [index, skuAssignment] of skuImageAssignments.entries()) {
    assert.equal(skuAssignment!.targetKind, 'variant');
    assert.equal(skuAssignment!.familyCode, targetCode);
    assert.equal(skuAssignment!.skuCode, ['10042', '37180', '40078'][index]);
    assert.equal(skuAssignment!.scope, 'variant');
    assert.equal(skuAssignment!.identityVerified, true);
  }
  assert.deepEqual(validateE869Payload(e869), {
    assignments: 869,
    uniqueSkus: 868,
    uniqueImages: 869,
    familyImages: 0,
    unassignedImages: 1,
  });
});

function ownerCorrectionFixture() {
  const products = Array.from({ length: 492 }, (_, index) => ({
    code: `PFAM-SOURCE-${index + 1}`,
    name: 'خانواده منبع',
    brand: 'ثبت نشده',
    unit: 'عدد',
    categorySlug: 'excel-v2-6-1',
    categoryName: 'قطعات راهنما',
    submenu: 'ریل راهنما',
    subcategory: 'قطعات صنعتی',
    resolvedAssignment: {
      categorySlug: 'excel-v2-6-1',
      submenuName: 'ریل راهنما',
      leafName: 'قطعات صنعتی',
    },
    variants: [] as Array<CorrectionVariant & {brand?: string; active?: boolean; images?: string[] }>,
    galleryImages: [] as Array<{scope: string; url: string}>,
    images: [] as string[],
  }));
  let sourceIndex = 0;
  const sourceCodes = new Set();
  for (const group of OWNER_CATALOG_CORRECTIONS) {
    const source = products[sourceIndex++];
    for (const item of group.variants) {
      if (item.ownerCreated === true) continue;
      const code = String(item.code);
      if (sourceCodes.has(code)) continue;
      sourceCodes.add(code);
      source.variants.push({
        code,
        name: 'نام قدیمی ' + code,
        size: 'old',
        model: '',
        brand: 'ثبت نشده',
        unit: item.unit || 'عدد',
        active: true,
        images: [],
        technicalSpecs: [],
        inquiryOnly: true,
      });
    }
    const imageNumbers = new Set([
      group.imageNumber,
      ...(group.variants || []).map(item => item.imageNumber),
    ].filter(Boolean).map(Number));
    for (const imageNumber of imageNumbers) {
      const code = 'SKU-' + imageNumber;
      if (sourceCodes.has(code)) continue;
      sourceCodes.add(code);
      source.variants.push({
        code,
        name: 'SKU تصویر ' + imageNumber,
        size: '',
        model: '',
        brand: 'ثبت نشده',
        unit: 'عدد',
        active: true,
        images: [],
        technicalSpecs: [],
        inquiryOnly: true,
      });
    }
  }
  let baseIndex = 0;
  for (let index = sourceCodes.size; index < 10308; index++) {
    products[13 + (baseIndex % 479)].variants.push({
      code: 'BASE-SKU-' + String(baseIndex + 1).padStart(5, '0'),
      name: 'SKU پایه',
      size: '',
      unit: 'عدد',
      active: true,
      images: [],
      technicalSpecs: [],
    });
    baseIndex += 1;
  }
  return {
    products,
    aliases: Array.from({ length: 3156 }, (_, index) => [`LEGACY-${index + 1}`, {}]),
    stats: {
      ownerAddedFamilies: 0,
      ownerAddedSkus: 0,
      validSkus: 10308,
      sourceSkus: 10435,
      quarantinedSkus: 127,
      aliases: 1372,
      directSkus: 678,
    },
  };
}

test('owner catalog corrections create exact product families, preserve SKU dimensions, and map shared family images', () => {
  assert.equal(OWNER_CATALOG_CORRECTIONS.length, 13);
  const engineered = ownerCorrectionFixture();
  const e869 = e869Fixture();
  const result = applyOwnerCatalogCorrections(engineered, e869);

  assert.equal(result.createdFamilyCount, 13);
  assert.equal(result.addedSkus, 3);
  assert.equal(result.totalFamilies, 505);
  assert.equal(result.totalSkus, 10311);
  assert.equal(engineered.stats.ownerAddedFamilies, 13);
  assert.equal(engineered.stats.ownerAddedSkus, 3);

  const findFamily = (name: string) => engineered.products.find(product => product.name === name);
  const railC = findFamily('ریل راهنما زیر تسمه c');
  const teflonGuide = findFamily('گاید نگهدارنده ریل تفلونی');
  const aluminumProfileC = findFamily('پروفیل آلومینیوم راهنمای تسمه c');
  const aluminumRailB = findFamily('ریل آلومینیوم زیر تسمه B');
  const adjustableBase = findFamily('پایه ریگلاژی میز');
  assert.ok(railC);
  assert.ok(teflonGuide);
  assert.ok(aluminumProfileC);
  assert.ok(aluminumRailB);
  assert.ok(adjustableBase);
  assert.deepEqual(railC.variants.map(item => item.code), ['33005', '10812']);
  assert.deepEqual(teflonGuide.variants.map(item => item.code), ['32760', '36873', '44625']);
  assert.deepEqual(aluminumProfileC.variants.map(item => item.code), ['38351', '39487', '32877']);
  assert.deepEqual(aluminumRailB.variants.map(item => item.code), ['36431', '34411']);
  assert.deepEqual(adjustableBase.variants.map(item => item.code), ['35461', '35274']);

  const newSkuCodes = new Set(engineered.products.flatMap(product => product.variants.map(item => String(item.code))));
  for (const code of ['10812', '39487', '32877', '36431', '34411', '32590']) assert.ok(newSkuCodes.has(code));

  for (const imageNumber of [276, 283, 291, 323, 354]) {
    const assignment = e869.assignments.find(item => item.url === `/storage/products/catalog/e(${imageNumber}).png`);
    assert.equal(assignment?.targetKind, 'family');
    assert.ok(assignment?.familyCode?.startsWith('PFAM-OWNER-IMAGE-'));
    const family = engineered.products.find(product => product.code === assignment?.familyCode);
    assert.equal(family?.galleryImages?.[0]?.scope, 'family');
    assert.equal(family?.images?.[0], assignment?.url);
  }

  const variantImages = [
    [318, '35510'], [331, '32590'], [344, '32142'], [351, '32633'],
    [356, '39591'], [385, '42396'], [359, '39585'], [393, '36276'],
    [397, '39121'], [414, '33154'], [417, '34724'],
  ];
  for (const [imageNumber, code] of variantImages) {
    const assignment = e869.assignments.find(item => item.url === `/storage/products/catalog/e(${imageNumber}).png`);
    assert.equal(assignment?.targetKind, 'variant');
    assert.equal(assignment?.skuCode, code);
  }

  assert.deepEqual(validateEngineeredPayload(engineered, { allowOwnerCorrections: true }), {
    families: 505,
    aliasRows: 3156,
    validSkus: 10311,
    sourceSkus: 10435,
    quarantinedSkus: 127,
    ownerAddedSkus: 3,
    ownerAddedFamilies: 13,
  });
  assert.deepEqual(validateE869Payload(e869), {
    assignments: 869,
    uniqueSkus: 856,
    uniqueImages: 869,
    familyImages: 5,
    unassignedImages: 8,
  });
});

test('owner correction manifest preserves the exact customer-facing names and SKU codes', () => {
  const expected = new Map([
    ['ریل راهنما زیر تسمه c', ['33005', '10812']],
    ['گاید نگهدارنده ریل تفلونی', ['32760', '36873', '44625']],
    ['پروفیل آلومینیوم راهنمای تسمه c', ['38351', '39487', '32877']],
    ['گاید شیارداری آلومینیوم', ['35510']],
    ['ریل آلومینیوم زیر تسمه B', ['36431', '34411']],
    ['لاستیک اینگوپ 3 پره', ['32590']],
    ['پایه نگهدارنده رولر', ['32142']],
    ['پایه کاشی جمع کن', ['32633']],
    ['پایه ریگلاژی میز', ['35461', '35274']],
    ['کاپ رول گردان کوره', ['39591']],
    ['سر ریلی مخصوص پروفیل آلومینیوم', ['42396', '39585']],
    ['ضربه گیر فلزی', ['36276', '39121']],
    ['چرخ پلی یورتان', ['33154', '34724']],
  ]);
  for (const group of OWNER_CATALOG_CORRECTIONS) {
    assert.deepEqual(group.variants.map(item => String(item.code)), expected.get(group.familyName));
  }
  assert.equal(OWNER_CATALOG_CORRECTIONS.find(group => group.familyName === 'ریل راهنما زیر تسمه c')?.imageScope, 'family');
  assert.equal(OWNER_CATALOG_CORRECTIONS.find(group => group.familyName === 'چرخ پلی یورتان')?.imageScope, 'variant');
  const rail = OWNER_CATALOG_CORRECTIONS.find(group => group.familyName === 'ریل آلومینیوم زیر تسمه B');
  const rubber = OWNER_CATALOG_CORRECTIONS.find(group => group.familyName === 'لاستیک اینگوپ 3 پره');
  assert.equal(rail?.variants[0].code, '36431');
  assert.equal(rail?.variants[0].accountingCode, '1052/13');
  assert.equal(rubber?.variants[0].code, '32590');
  assert.equal(rubber?.variants[0].accountingCode, '314/1');

  const getVariant = (familyName: string, code: string) => {
    const group = OWNER_CATALOG_CORRECTIONS.find(item => item.familyName === familyName);
    const variant = group?.variants.find(item => String(item.code) === code);
    assert.ok(variant, `Missing SKU ${familyName}/${code}`);
    return variant;
  };
  for (const group of OWNER_CATALOG_CORRECTIONS) {
    assert.ok(group.variants.some(item => String(item.code) === String(group.primaryVariantCode)),
      `Primary variant must reference an internal SKU key: ${group.familyName}`);
  }
  const expectSpecs = (familyName: string, code: string, expected: Record<string, string>) => {
    const variant = getVariant(familyName, code);
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(variant.technicalSpecs?.find(spec => spec.key === key)?.value, value,
        `${familyName}/${code}/${key}`);
    }
  };

  assert.equal(getVariant('گاید نگهدارنده ریل تفلونی', '32760').vitrinCode, '1023');
  assert.equal(getVariant('گاید نگهدارنده ریل تفلونی', '36873').vitrinCode, '1023/3');
  assert.equal(getVariant('گاید نگهدارنده ریل تفلونی', '44625').vitrinCode, '1023/2');
  assert.equal(getVariant('پروفیل آلومینیوم راهنمای تسمه c', '38351').vitrinCode, '1052/34');
  assert.equal(getVariant('پروفیل آلومینیوم راهنمای تسمه c', '39487').vitrinCode, '1052/35');
  assert.equal(getVariant('پروفیل آلومینیوم راهنمای تسمه c', '32877').vitrinCode, '1052/1');
  assert.equal(getVariant('گاید شیارداری آلومینیوم', '35510').vitrinCode, '1052/33');
  assert.equal(getVariant('ریل آلومینیوم زیر تسمه B', '36431').accountingCode, '1052/13');
  assert.equal(getVariant('لاستیک اینگوپ 3 پره', '32590').accountingCode, '314/1');
  assert.equal(getVariant('پایه نگهدارنده رولر', '32142').vitrinCode, '1033');
  assert.equal(getVariant('پایه کاشی جمع کن', '32633').vitrinCode, '1007/1');
  assert.equal(getVariant('پایه ریگلاژی میز', '35461').vitrinCode, '1273/20');
  assert.equal(getVariant('پایه ریگلاژی میز', '35274').vitrinCode, '1273/20');
  assert.equal(getVariant('سر ریلی مخصوص پروفیل آلومینیوم', '42396').vitrinCode, '1054/1');
  assert.equal(getVariant('سر ریلی مخصوص پروفیل آلومینیوم', '39585').vitrinCode, '1054/2');
  assert.equal(getVariant('ضربه گیر فلزی', '36276').vitrinCode, '64/1');
  assert.equal(getVariant('ضربه گیر فلزی', '39121').vitrinCode, '64/7');
  assert.equal(getVariant('چرخ پلی یورتان', '33154').vitrinCode, '1396/1');
  assert.equal(getVariant('چرخ پلی یورتان', '34724').vitrinCode, '1396/8');

  expectSpecs('ریل راهنما زیر تسمه c', '33005', { 'ضخامت': '1.5 میلی‌متر', 'عمق زیر تسمه': 'زیاد' });
  expectSpecs('ریل راهنما زیر تسمه c', '10812', { 'ضخامت': '1.5 میلی‌متر', 'عمق زیر تسمه': 'کم' });
  expectSpecs('گاید نگهدارنده ریل تفلونی', '32760', { 'ضخامت': '1 میلی‌متر', 'ارتفاع': '12 میلی‌متر', 'عرض': '28 میلی‌متر', 'شیار': '15 میلی‌متر' });
  expectSpecs('گاید نگهدارنده ریل تفلونی', '36873', { 'ضخامت': '2.5 میلی‌متر', 'ارتفاع': '20 میلی‌متر', 'عرض': '30 میلی‌متر', 'شیار': '11 میلی‌متر' });
  expectSpecs('گاید نگهدارنده ریل تفلونی', '44625', { 'ضخامت': '2.5 میلی‌متر', 'ارتفاع': '13 میلی‌متر', 'عرض': '40 میلی‌متر', 'شیار': '22 میلی‌متر' });
  expectSpecs('پروفیل آلومینیوم راهنمای تسمه c', '38351', { 'نوع گاید': 'گاید فنری', 'عرض گاید فنری': '22 میلی‌متر', 'ضخامت گاید فنری': '3 میلی‌متر', 'ارتفاع': '46 میلی‌متر', 'عرض': '30 میلی‌متر' });
  expectSpecs('پروفیل آلومینیوم راهنمای تسمه c', '39487', { 'ارتفاع': '35 میلی‌متر', 'عرض': '27 میلی‌متر' });
  assert.equal(getVariant('پروفیل آلومینیوم راهنمای تسمه c', '32877').name, 'پروفیل آلومینیوم راهنمای تسمه B');
  expectSpecs('پروفیل آلومینیوم راهنمای تسمه c', '32877', { 'نوع گاید': 'بدون گاید فنری', 'ارتفاع': '46 میلی‌متر', 'عرض': '21 میلی‌متر' });
  assert.equal(getVariant('کاپ رول گردان کوره', '39591').inquiryOnly, true);
  expectSpecs('گاید شیارداری آلومینیوم', '35510', { 'عرض': '45 میلی‌متر', 'طول': '1800 میلی‌متر' });
  expectSpecs('ریل آلومینیوم زیر تسمه B', '36431', { 'جنس': 'گالوانیزه', 'عرض': '23 میلی‌متر', 'ارتفاع': '44 میلی‌متر' });
  expectSpecs('ریل آلومینیوم زیر تسمه B', '34411', { 'جنس': 'آلومینیوم' });
  expectSpecs('لاستیک اینگوپ 3 پره', '32590', { 'قطر': '100 میلی‌متر', 'شافت': '20 میلی‌متر', 'ضخامت': '34 میلی‌متر' });
  expectSpecs('پایه نگهدارنده رولر', '32142', { 'پین': '12 میلی‌متر', 'ارتفاع': '77 میلی‌متر', 'عرض': '40 میلی‌متر' });
  expectSpecs('پایه کاشی جمع کن', '32633', { 'قوا دهنده': '34 میلی‌متر', 'ارتفاع': '118 میلی‌متر', 'عرض': '44 میلی‌متر' });
  expectSpecs('پایه ریگلاژی میز', '35461', { 'نوع پایه': 'متحرک', 'فاصله بین دو سوراخ پایین': '100 میلی‌متر', 'ارتفاع': '160 میلی‌متر', 'شماره پیچ': '20 میلی‌متر' });
  expectSpecs('پایه ریگلاژی میز', '35274', { 'نوع پایه': 'ثابت', 'فاصله بین دو سوراخ پایین': '100 میلی‌متر', 'ارتفاع': '160 میلی‌متر', 'شماره پیچ': '20 میلی‌متر' });
  expectSpecs('سر ریلی مخصوص پروفیل آلومینیوم', '42396', { 'ضخامت': '35 میلی‌متر', 'عرض': '20 میلی‌متر', 'تعداد بلبرینگ': '2' });
  expectSpecs('سر ریلی مخصوص پروفیل آلومینیوم', '39585', { 'ضخامت': '35 میلی‌متر', 'عرض': '20 میلی‌متر', 'تعداد بلبرینگ': '2' });
  expectSpecs('ضربه گیر فلزی', '36276', { 'آکس تا آکس': '125 میلی‌متر', 'پیچ': '12 میلی‌متر' });
  expectSpecs('ضربه گیر فلزی', '39121', { 'آکس تا آکس': '105 میلی‌متر', 'پیچ': '10 میلی‌متر' });
  expectSpecs('چرخ پلی یورتان', '33154', { 'نوع چرخ': 'بدون بلبرینگ', 'قطر': '70 میلی‌متر', 'قطر بلبرینگ': '37 میلی‌متر', 'ارتفاع': '42 میلی‌متر' });
  expectSpecs('چرخ پلی یورتان', '34724', { 'قطر': '100 میلی‌متر', 'ضخامت': '50 میلی‌متر', 'تعداد جای خار': '6', 'شافت وسط': '18 میلی‌متر' });

  assert.equal(OWNER_CATALOG_CORRECTIONS.flatMap(group => group.variants).filter(item => item.ownerCreated === true).length, 3);
  assert.doesNotMatch(JSON.stringify(OWNER_CATALOG_CORRECTIONS), /OWNER-323-ALUMINUM/);
});

test('e869 archive rejects duplicate SKU and image assignments', () => {
  const duplicateSku = e869Fixture();
  duplicateSku.assignments[1].skuCode = duplicateSku.assignments[0].skuCode;
  assert.throws(() => validateE869Payload(duplicateSku), /ASSIGNMENT_INVALID/);
  const duplicateImage = e869Fixture();
  duplicateImage.assignments[1].url = duplicateImage.assignments[0].url;
  assert.throws(() => validateE869Payload(duplicateImage), /ASSIGNMENT_INVALID/);
});

test('archive source paths and POPD commit match the pinned image release', () => {
  const imageSync = readFileSync('scripts/sync-popd-catalog-images.mjs', 'utf8');
  const pinnedImageCommit = imageSync.match(/const POPD_COMMIT = "([a-f0-9]{40})"/)?.[1];
  assert.equal(POPD_COMMIT, pinnedImageCommit);
  assert.deepEqual(SOURCES.map(source => source.sourcePath), [
    'github/javanwebi/POPD/server/data/engineeredCatalog.json',
    'github/javanwebi/POPD/deliverables/catalog-869-audit/e869_linked_catalog.json',
  ]);
});

test('deployment imports the pinned archive into the active DB before starting the private canary', () => {
  const deploy = readFileSync('ops/deploy-single-port-vps.sh', 'utf8');
  const syncIndex = deploy.indexOf('===== SYNC PINNED POPD REFERENCE JSON');
  const adoptedSyncIndex = deploy.indexOf('scripts/sync-owner-catalog-corrections-to-adopted.mjs');
  const canaryIndex = deploy.indexOf("===== PRIVATE CANARY WITHOUT A HOST PORT =====");
  assert.ok(syncIndex >= 0 && adoptedSyncIndex > syncIndex && canaryIndex > adoptedSyncIndex);
  const syncBlock = deploy.slice(syncIndex, canaryIndex);
  assert.match(syncBlock, /--network "\$NETWORK"/);
  assert.match(syncBlock, /-e NODE_ENV=production/);
  assert.match(syncBlock, /--mount "type=bind,source=\$STAGE,target=\/app"/);
  assert.match(syncBlock, /DATABASE_URL/);
  assert.match(syncBlock, /DATABASE_CA_CERT/);
  assert.doesNotMatch(syncBlock, /--env-file "\$ENV_FILE"/);
  assert.doesNotMatch(syncBlock, /MOUNTS/);
  assert.match(deploy, /20261128140000_guest_quote_warehouse_workflow\.sql/);
  assert.match(deploy, /20261129140000_catalog_variant_public_codes\.sql/);
  assert.match(deploy, /GUEST_QUOTE_WAREHOUSE_SCHEMA_READY/);
  assert.match(deploy, /SKU_PUBLIC_CODES_SCHEMA_READY/);
  const server = readFileSync('server.ts', 'utf8');
  const canary = readFileSync('ops/verify-single-port-canary.mjs', 'utf8');
  assert.match(server, /registerGuestQuoteWarehouseApi\(app\)/);
  assert.match(canary, /referenceStatus\.familyCount, 506/);
  assert.match(canary, /referenceStatus\.skuCount, 10311/);
  assert.match(canary, /referenceStatus\.linkedE869ImageCount, 856/);
  assert.match(canary, /referenceStatus\.verifiedVariantImageCount, 856/);
  assert.match(canary, /OWNER_CATALOG_RUNTIME_SYNC_OK/);
});

test('product detail sends authenticated quote requests and preserves legacy warehouse intake with contextual floating FORZA', () => {
  const detail = readFileSync('src/pages/PopdProductDetailPage.tsx', 'utf8');
  const cart = readFileSync('src/context/CartContext.tsx', 'utf8');
  const cartPage = readFileSync('src/pages/CartPage.tsx', 'utf8');
  const guestQuoteApi = readFileSync('server/db/guestQuoteWarehouseApi.ts', 'utf8');
  assert.match(detail, /data-testid="belt-request-quote"/);
  assert.match(detail, /data-testid="belt-mobile-request-quote"/);
  assert.match(detail, /navigate\(customerQuoteOrdersPath\(currentUser\)\)/);
  const quoteNavigation = readFileSync('src/utils/customerQuoteNavigation.ts', 'utf8');
  assert.match(quoteNavigation, /\/consumer-dashboard\?tab=orders&filter=quote_pending/);
  assert.match(quoteNavigation, /\/account\?tab=orders_pricelist&filter=quote_pending/);
  assert.doesNotMatch(detail, /handleAddToCart/);
  assert.match(detail, /درخواست پیش‌فاکتور/);
  assert.match(detail, /error\.status === 401\)\s*openAuthModal/);
  const portal = readFileSync('api/portal.ts', 'utf8');
  assert.match(portal, /if \(!auth\.user\) fail\(401,[^\n]+\n\s*if \(!canCreateSignedInInquiry\(auth\.user\)\)/);
  assert.match(detail, /openAuthModal\(window\.location\.pathname \+ window\.location\.search\)/);
  assert.doesNotMatch(detail, /data-testid="product-forza-consult"/);
  assert.match(detail, /useForzaProductAssistant/);
  assert.match(detail, /setProductContext\(productAssistantContext\)/);
  assert.match(detail, /return \(\) => setProductContext\(null\)/);
  assert.match(cart, /submitInquiryItems/);
  assert.match(cart, /quote_decision/);
  assert.match(cart, /addAcceptedQuoteToCart/);
  assert.match(cart, /quoteId:quoteCheckoutId/);
  assert.match(cart, /action: "inquiry"/);
  assert.match(guestQuoteApi, /app\.post\('\/api\/guest-quote-requests'/);
  assert.match(guestQuoteApi, /app\.get\('\/api\/admin\/guest-quote-requests'/);
  assert.match(cartPage, /ثبت پیش‌فاکتور اقلام استعلامی/);
  assert.match(cartPage, /quoteOnlyCartItems\.length > 0/);
  const selector = readFileSync('src/components/product/PopdProductVariants.tsx', 'utf8');
  const search = readFileSync('src/data/mockGenerator.ts', 'utf8');
  assert.match(selector, /v\.accountingCode/);
  assert.match(selector, /v\.vitrinCode/);
  assert.match(search, /accountingCode: variant\.accountingCode/);
  assert.match(search, /vitrinCode: variant\.vitrinCode/);
  assert.match(detail, /variantSize: selectedVariantLabel/);
});

test('archive importer only appends immutable private source snapshots, not live catalog data', () => {
  const importer = readFileSync('scripts/sync-popd-reference-archives.mjs', 'utf8');
  assert.match(importer, /assertProductionDatabaseConfig\(\)/);
  assert.match(importer, /insert into app_private\.source_archives/);
  assert.match(importer, /on conflict \(source_path, sha256\) do update set imported_at = now\(\)/);
  assert.doesNotMatch(importer, /\b(?:delete|truncate)\s+(?:from\s+)?(?:public\.)?(?:catalog_|variant_commercial_specs|orders|inventory)/i);
  assert.doesNotMatch(importer, /update\s+public\.(?:catalog_|variant_commercial_specs|orders|inventory)/i);
});
