import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  OWNER_CATALOG_CORRECTIONS as rawCorrections,
  selectOwnerCorrectionProducts,
  materializeVariantGalleryRows,
} from '../scripts/sync-owner-catalog-corrections-to-adopted.mjs';

type CorrectionVariant = { code: string; name: string; accountingCode?: string; vitrinCode?: string; size?: string; model?: string; unit?: string; imageNumber?: number; ownerCreated?: boolean; inquiryOnly?: boolean; technicalSpecs?: {key: string; value: string}[] };
type CorrectionGroup = { familyCode: string; familyName: string; imageNumber?: number; imageScope?: string; primaryVariantCode: string; variants: CorrectionVariant[] };
const OWNER_CATALOG_CORRECTIONS = rawCorrections as readonly CorrectionGroup[];

const imageUrl = (number: number) => '/storage/products/catalog/e(' + number + ').png';

function ownerCorrectionFixture() {
  const pillow = {
    code: 'PFAM-TEST-PILLOW-BLOCK',
    name: 'کفی کامل یاتاقان',
    images: [],
    galleryImages: [164, 236, 237].map((number, index) => ({
      id: 'pillow-sku-image-' + number,
      url: imageUrl(number),
      scope: 'variant',
      variantCode: ['10042', '37180', '40078'][index],
      identityVerified: true,
    })),
    variants: [
      { code: '10042', name: 'کفی کامل یاتاقان', accountingCode: '10042', vitrinCode: '1056', size: '10×16', model: 'تلاویز', images: [imageUrl(164)] },
      { code: '37180', name: 'کفی کامل یاتاقان', accountingCode: '37180', size: '12×12', model: 'تلویز', images: [imageUrl(236)] },
      { code: '40078', name: 'کفی کامل یاتاقان', accountingCode: '40078', size: '10×10', model: 'تلاویز', images: [imageUrl(237)] },
    ],
  };
  const ownerFamilies = OWNER_CATALOG_CORRECTIONS.map(group => ({
    code: group.familyCode,
    name: group.familyName,
    images: group.imageScope === 'family' && group.imageNumber
      ? [imageUrl(group.imageNumber)]
      : group.variants.flatMap(variant => variant.imageNumber ? [imageUrl(variant.imageNumber)] : []).slice(0, 1),
    galleryImages: group.imageScope === 'family' && group.imageNumber
      ? [{
          id: 'family-' + group.imageNumber,
          url: imageUrl(group.imageNumber),
          scope: 'family',
          identityVerified: true,
        }]
      : [],
    variants: group.variants.map(variant => ({
      ...variant,
      active: true,
      images: variant.imageNumber ? [imageUrl(variant.imageNumber)] : [],
    })),
  }));
  return [pillow, ...ownerFamilies];
}

test('owner correction selector returns the exact 14 families and 26 real SKUs', () => {
  const selection = selectOwnerCorrectionProducts(ownerCorrectionFixture());
  assert.equal(selection.products.length, 14);
  assert.equal(selection.familyCodes.length, 14);
  assert.equal(selection.skuCodes.length, 26);
  assert.equal(new Set(selection.skuCodes).size, 26);
  assert.ok(selection.publicCodes.includes('1052/13'));
  assert.ok(selection.publicCodes.includes('314/1'));
  assert.ok(selection.publicCodes.includes('1273/20'));
  assert.ok(selection.publicCodes.includes('1056'));
  assert.ok(!selection.publicCodes.includes('1056/1'));
  assert.equal(selection.expectedImageRows.length, 19);
  for (const imageNumber of [164, 236, 237]) {
    assert.ok(selection.imageUrls.includes(imageUrl(imageNumber)));
  }
  assert.ok(selection.imageUrls.includes(imageUrl(695)));
  assert.equal(selection.wrongImageUrl, imageUrl(695));
});

test('owner SKU images are materialized before strict gallery validation', () => {
  const fixture = ownerCorrectionFixture();
  // The canonical reference API provides the exact SKU URL on variant.images.
  // Its selector input may not yet contain the adopted-writer gallery rows.
  fixture[0].galleryImages = [];
  const prepared = fixture.map(materializeVariantGalleryRows);
  const selection = selectOwnerCorrectionProducts(prepared);

  const variantRows = selection.products[0].galleryImages as Array<{
    scope: string;
    variantCode?: string;
    url: string;
  }>;
  const mappedRows: [string, string][] = variantRows
    .filter((image) => image.scope === 'variant')
    .map((image): [string, string] => [String(image.variantCode || ''), image.url])
    .sort((a, b) => a[0].localeCompare(b[0]));
  assert.deepEqual(mappedRows, [
    ['10042', imageUrl(164)],
    ['37180', imageUrl(236)],
    ['40078', imageUrl(237)],
  ]);

  const syncSource = readFileSync('scripts/sync-owner-catalog-corrections-to-adopted.mjs', 'utf8');
  assert.match(
    syncSource,
    /const referenceProducts = \(await readReferenceVisionProducts\(\)\)\.map\(materializeVariantGalleryRows\);\s*const selection = selectOwnerCorrectionProducts\(referenceProducts\);\s*const productsToPersist = selection\.products;/,
  );
});

test('owner correction selector rejects missing families, SKUs and incorrect names', () => {
  const fixture = ownerCorrectionFixture();
  assert.throws(
    () => selectOwnerCorrectionProducts(fixture.filter(product => product.name !== 'کفی کامل یاتاقان')),
    /OWNER_CATALOG_PILLOW_FAMILY_NOT_UNIQUE/,
  );
  const missingSkuImage = ownerCorrectionFixture();
  missingSkuImage[0].galleryImages = missingSkuImage[0].galleryImages.filter(image => image.url !== imageUrl(237));
  missingSkuImage[0].variants[2].images = [];
  assert.throws(
    () => selectOwnerCorrectionProducts(missingSkuImage),
    /OWNER_CATALOG_PILLOW_SKU_IMAGE_MISMATCH_40078_E237/,
  );
  const wrongName = ownerCorrectionFixture();
  wrongName[1].name = 'نام اشتباه';
  assert.throws(
    () => selectOwnerCorrectionProducts(wrongName),
    /OWNER_CATALOG_FAMILY_NAME_OR_CODE_MISMATCH/,
  );
  const missingSku = ownerCorrectionFixture();
  missingSku[2].variants = missingSku[2].variants.slice(1);
  assert.throws(
    () => selectOwnerCorrectionProducts(missingSku),
    /OWNER_CATALOG_FAMILY_SKU_SET_MISMATCH/,
  );
});

test('variant images are materialized as SKU-scoped gallery rows, never family art', () => {
  const product = {
    code: 'PFAM-TEST-318',
    name: 'گاید شیارداری آلومینیوم',
    images: [imageUrl(318)],
    galleryImages: [],
    variants: [{ code: '35510', images: [imageUrl(318)] }],
  };
  const result = materializeVariantGalleryRows(product);
  assert.equal(result.galleryImages.length, 1);
  assert.equal(result.galleryImages[0].scope, 'variant');
  assert.equal(result.galleryImages[0].variantCode, '35510');
  assert.equal(result.galleryImages[0].url, imageUrl(318));
  assert.equal(result.galleryImages[0].identityVerified, true);
});

test('deployment mirrors owner corrections after archive sync and before the private canary', () => {
  const deploy = readFileSync('ops/deploy-single-port-vps.sh', 'utf8');
  const archiveSync = deploy.indexOf('scripts/sync-popd-reference-archives.mjs');
  const adoptedSync = deploy.indexOf('scripts/sync-owner-catalog-corrections-to-adopted.mjs');
  const canary = deploy.indexOf('===== PRIVATE CANARY WITHOUT A HOST PORT =====');
  assert.ok(archiveSync >= 0 && adoptedSync > archiveSync && canary > adoptedSync);

  const canarySource = readFileSync('ops/verify-single-port-canary.mjs', 'utf8');
  assert.match(canarySource, /OWNER_CATALOG_RUNTIME_SYNC_OK/);
  assert.match(canarySource, /OWNER_CATALOG_PILLOW_SKUS_MISMATCH/);
  assert.match(canarySource, /OWNER_CATALOG_PUBLIC_CODE_COLLISION/);
  assert.match(canarySource, /OWNER_CATALOG_MADE_TO_ORDER_INQUIRY_ONLY_MISMATCH/);
  assert.match(canarySource, /affectedSourceFamilyCodes/);
  assert.match(canarySource, /legacySkuCodes/);

  const syncSource = readFileSync('scripts/sync-owner-catalog-corrections-to-adopted.mjs', 'utf8');
  assert.match(syncSource, /saveAdoptedProducts\(client, productsToPersist\)/);
  assert.match(syncSource, /catalog_variants/);
  assert.match(syncSource, /catalog_gallery_images/);
  assert.match(syncSource, /catalog_direct_skus set is_active = false/);
  assert.match(syncSource, /catalog_direct_skus set image_url = null/);
  assert.match(syncSource, /'where sku_code = any\(\$1::text\[\]\)',\s*\[selection\.skuCodes\]/);
  assert.doesNotMatch(syncSource, /'where sku_code = any\(\$1::text\[\]\)',\s*\[selection\.publicCodes\]/);
  assert.match(syncSource, /publicCodes: \[\.\.\.publicCodes\]/);
  assert.match(syncSource, /d\.source_family_code = f\.code and d\.is_active = true/);
  assert.match(syncSource, /sourceFamiliesDeactivated/);
  assert.match(syncSource, /variant_commercial_specs set inquiry_only = true/);
  assert.doesNotMatch(syncSource, /update public\.variant_commercial_specs set (price|stock|stock_reserved)/i);
  assert.doesNotMatch(syncSource, /delete from public\.catalog_families/i);
});

test('global SKU search uses exact accounting and storefront codes from adopted products', () => {
  const source = readFileSync('src/data/mockGenerator.ts', 'utf8');
  assert.match(source, /variant\.accountingCode \|\| ''/);
  assert.match(source, /variant\.vitrinCode \|\| ''/);
  assert.match(source, /searchProductVariantsBySkuCode\(generateMockProducts\(\), query, limit\)/);
});
