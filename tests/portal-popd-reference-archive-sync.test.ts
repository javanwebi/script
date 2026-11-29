import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  POPD_COMMIT,
  SOURCES,
  applyPillowBlockFamilyOverride,
  validateE869Payload,
  validateEngineeredPayload,
} from '../scripts/sync-popd-reference-archives.mjs';

const engineeredFixture = () => ({
  products: Array.from({ length: 492 }, (_, index) => ({ code: `PFAM-${index + 1}` })),
  aliases: Array.from({ length: 3156 }, (_, index) => [`LEGACY-${index + 1}`, {}]),
  stats: {
    validSkus: 10308,
    sourceSkus: 10435,
    quarantinedSkus: 127,
    aliases: 1372,
    directSkus: 678,
  },
});

const e869Fixture = () => ({
  totalImages: 869,
  linkedImages: 868,
  uniqueSkusLinked: 867,
  variantSkusLinked: 867,
  familyImagesLinked: 1,
  unassignedImages: 1,
  directSkusLinked: 0,
  assignments: Array.from({ length: 869 }, (_, index) => index === 235
    ? {
        targetKind: 'family',
        skuCode: null,
        familyCode: 'PFAM-کفی-یاتاقان-صن-GENERIC--PILLOW-BLOCK-279',
        url: '/storage/products/catalog/e(236).png',
      }
    : index === 694
      ? {
          targetKind: 'unassigned',
          skuCode: null,
          url: '/storage/products/catalog/e(695).png',
        }
      : {
          targetKind: 'variant',
          skuCode: `SKU-${index + 1}`,
          url: `/storage/products/catalog/e(${index + 1}).png`,
        }),
});

test('pinned engineered POPD archive reconciles canonical families and SKU totals', () => {
  assert.deepEqual(validateEngineeredPayload(engineeredFixture()), {
    families: 492,
    aliasRows: 3156,
    validSkus: 10308,
    sourceSkus: 10435,
    quarantinedSkus: 127,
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

test('pinned POPD e869 mapping preserves one owner-confirmed family image and one unassigned image', () => {
  assert.deepEqual(validateE869Payload(e869Fixture()), {
    assignments: 869,
    uniqueSkus: 867,
    uniqueImages: 869,
    familyImages: 1,
    unassignedImages: 1,
  });
});

test('pillow-block override moves SKU 10042, adopts family 236, and quarantines the wrong SKU image', () => {
  const oldTargetCode = 'PFAM-کفی-یاتاقان-صن-GENERIC-PILLOW-BLOCK-296';
  const targetCode = 'PFAM-کفی-یاتاقان-صن-GENERIC--PILLOW-BLOCK-279';
  const sourceCode = 'PFAM-حفاظ-و-کاور-مح-GENERIC-BEARING-SAFE-222';
  const familyImage = '/images/nonbelt-studio/pillow-block-base.jpg';
  const image236 = '/storage/products/catalog/e(236).png';
  const image695 = '/storage/products/catalog/e(695).png';
  const engineered = {
    products: [
      {
        code: oldTargetCode,
        name: 'کفی یاتاقان صنعتی',
        description: 'توضیح قدیمی خانواده',
        subcategory: 'یاتاقان و انواع محافظ یاتاقان',
        variants: ['37180', '38905', '38949', '40076', '40078', '90018'].map(code => ({ code, name: 'old name' })),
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
    ],
    aliases: [['10042', { newFamilyCode: sourceCode }], ['FAM-10042', { newFamilyCode: oldTargetCode }]],
  };
  const e869 = {
    totalImages: 869,
    linkedImages: 869,
    uniqueSkusLinked: 869,
    variantSkusLinked: 869,
    familyImagesLinked: 0,
    unassignedImages: 0,
    directSkusLinked: 0,
    assignments: Array.from({ length: 869 }, (_, index) => ({
      targetKind: 'variant',
      skuCode: index === 694 ? '10042' : index === 235 ? '32156' : `SKU-${index + 1}`,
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
  const target = engineered.products.find(product => product.code === targetCode);
  const source = engineered.products.find(product => product.code === sourceCode);
  const unassigned = e869.assignments.find(assignment => assignment.url === image695);
  const familyAssignment = e869.assignments.find(assignment => assignment.url === image236);

  assert.equal(result.movedSkuCode, '10042');
  assert.ok(target, 'Target family must exist after override');
  assert.ok(source, 'Source family must exist before override');
  assert.ok(unassigned, 'The wrong SKU image must be found in the unassigned archive');
  assert.ok(familyAssignment, 'The designated family image must be found in the archive');

  const familyGalleryEntry = target.galleryImages[0];
  assert.ok(familyGalleryEntry, 'The target family must have a gallery image');
  assert.equal(target.name, 'کفی کامل یاتاقان');
  assert.equal(target.variants.length, 7);
  assert.ok(target.variants.some(variant => variant.code === '10042'));
  assert.equal(target.hasCatalogueImage, true);
  assert.deepEqual(target.images, [image236]);
  const sku10042 = target.variants.find(variant => variant.code === '10042') as
    (typeof target.variants[number] & { accountingCode?: string; vitrinCode?: string; vitrinCodeAliases?: string[] }) | undefined;
  const sku37180 = target.variants.find(variant => variant.code === '37180') as
    (typeof target.variants[number] & { accountingCode?: string; vitrinCode?: string; vitrinCodeAliases?: string[] }) | undefined;
  const sku40078 = target.variants.find(variant => variant.code === '40078') as
    (typeof target.variants[number] & { accountingCode?: string; vitrinCode?: string; vitrinCodeAliases?: string[] }) | undefined;
  assert.ok(sku10042);
  assert.ok(sku37180);
  assert.ok(sku40078);
  assert.equal(sku10042.accountingCode, '10042');
  assert.equal(sku10042.vitrinCode, '1056');
  assert.deepEqual(sku10042.vitrinCodeAliases, ['1056/1']);
  assert.doesNotMatch(sku10042.name, /1056|1056\/1/);
  assert.doesNotMatch(sku37180.name, /1056|1056\/1/);
  assert.doesNotMatch(sku40078.name, /1056|1056\/1/);
  assert.equal(sku37180.accountingCode, '37180');
  assert.equal(sku37180.vitrinCode, undefined);
  assert.equal(sku40078.accountingCode, '40078');
  assert.equal(sku40078.vitrinCode, undefined);
  assert.doesNotMatch(String(target.description || ''), /1056|10042|37180|40078|کد ویترین|کد حسابداری/);
  assert.ok(!(target.tags || []).some(tag => /1056|کد ویترین|کد حسابداری/i.test(String(tag))));
  assert.ok(!(target.technicalSpecs || []).some(spec => /کد ویترین|کد حسابداری/i.test(String(spec.key))));
  assert.equal(familyGalleryEntry.scope, 'family');
  assert.ok('identityVerified' in familyGalleryEntry);
  assert.equal(familyGalleryEntry.identityVerified, true);
  assert.ok(!source.variants.some(variant => variant.code === '10042'));

  const firstAlias = engineered.aliases[0][1];
  const secondAlias = engineered.aliases[1][1];
  assert.ok(typeof firstAlias === 'object' && firstAlias !== null);
  assert.ok(typeof secondAlias === 'object' && secondAlias !== null);
  assert.equal(firstAlias.newFamilyCode, targetCode);
  assert.equal(secondAlias.newFamilyCode, targetCode);

  assert.equal(unassigned.targetKind, 'unassigned');
  assert.equal(unassigned.skuCode, null);
  assert.equal(familyAssignment.targetKind, 'family');
  assert.ok('familyCode' in familyAssignment);
  assert.equal(familyAssignment.familyCode, targetCode);
  assert.equal(familyAssignment.skuCode, null);
  assert.deepEqual(validateE869Payload(e869), {
    assignments: 869,
    uniqueSkus: 867,
    uniqueImages: 869,
    familyImages: 1,
    unassignedImages: 1,
  });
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
  const canaryIndex = deploy.indexOf("===== PRIVATE CANARY WITHOUT A HOST PORT =====");
  assert.ok(syncIndex >= 0 && canaryIndex > syncIndex);
  const syncBlock = deploy.slice(syncIndex, canaryIndex);
  assert.match(syncBlock, /--network "\$NETWORK"/);
  assert.match(syncBlock, /-e NODE_ENV=production/);
  assert.match(syncBlock, /--mount "type=bind,source=\$STAGE,target=\/app"/);
  assert.match(syncBlock, /DATABASE_URL/);
  assert.match(syncBlock, /DATABASE_CA_CERT/);
  assert.doesNotMatch(syncBlock, /--env-file "\$ENV_FILE"/);
  assert.doesNotMatch(syncBlock, /MOUNTS/);
});

test('archive importer only appends immutable private source snapshots, not live catalog data', () => {
  const importer = readFileSync('scripts/sync-popd-reference-archives.mjs', 'utf8');
  assert.match(importer, /assertProductionDatabaseConfig\(\)/);
  assert.match(importer, /insert into app_private\.source_archives/);
  assert.match(importer, /on conflict \(source_path, sha256\) do update set imported_at = now\(\)/);
  assert.doesNotMatch(importer, /\b(?:delete|truncate)\s+(?:from\s+)?(?:public\.)?(?:catalog_|variant_commercial_specs|orders|inventory)/i);
  assert.doesNotMatch(importer, /update\s+public\.(?:catalog_|variant_commercial_specs|orders|inventory)/i);
});
