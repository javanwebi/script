#!/usr/bin/env node
/**
 * Project owner-confirmed product-family/SKU corrections into the adopted
 * storefront catalogue. The immutable POPD archive remains the source of truth;
 * this step mirrors only the 14 corrected families into catalog_families,
 * catalog_variants and catalog_gallery_images while preserving prices, stock and reservations.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { readReferenceVisionProducts } from '../server/catalogReferenceApi.ts';
import { assertProductionDatabaseConfig, transaction, closeDatabase } from '../server/db/connection.ts';
import { saveAdoptedProducts } from '../server/db/adopted.ts';

const manifest = JSON.parse(
  readFileSync(new URL('./owner-catalog-corrections.json', import.meta.url), 'utf8'),
);
if (Number(manifest?.schemaVersion) !== 1 || !Array.isArray(manifest?.corrections)) {
  throw new Error('OWNER_CATALOG_CORRECTIONS_SCHEMA_INVALID');
}
export const OWNER_CATALOG_CORRECTIONS = manifest.corrections;
const PILLOW_FAMILY_NAME = 'کفی کامل یاتاقان';
const PILLOW_SKUS = [
  { code: '10042', name: PILLOW_FAMILY_NAME, accountingCode: '10042', vitrinCode: '1056', size: '10×16', model: 'تلاویز', imageNumber: 164 },
  { code: '37180', name: PILLOW_FAMILY_NAME, accountingCode: '37180', size: '12×12', model: 'تلویز', imageNumber: 236 },
  { code: '40078', name: PILLOW_FAMILY_NAME, accountingCode: '40078', size: '10×10', model: 'تلاویز', imageNumber: 237 },
];
const WRONG_PILLOW_IMAGE_URL = '/storage/products/catalog/e(695).png';
const imageUrl = imageNumber => '/storage/products/catalog/e(' + Number(imageNumber) + ').png';

function sorted(values) {
  return [...values].map(value => String(value)).sort();
}

function sameValues(left, right) {
  return JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));
}

function requireVariant(product, code) {
  const variant = (product?.variants || []).find(item => String(item.code) === String(code));
  assert.ok(variant, 'OWNER_CATALOG_RUNTIME_SKU_MISSING_' + code);
  return variant;
}

export function selectOwnerCorrectionProducts(products, corrections = OWNER_CATALOG_CORRECTIONS) {
  if (!Array.isArray(products) || !Array.isArray(corrections) || corrections.length !== 13) {
    throw new Error('OWNER_CATALOG_RUNTIME_INPUT_INVALID');
  }

  const pillowMatches = products.filter(product =>
    product.name === PILLOW_FAMILY_NAME &&
    PILLOW_SKUS.every(expected => (product.variants || []).some(item => String(item.code) === expected.code)),
  );
  if (pillowMatches.length !== 1) throw new Error('OWNER_CATALOG_PILLOW_FAMILY_NOT_UNIQUE');
  const pillow = pillowMatches[0];
  if (!sameValues(
    (pillow.variants || []).filter(item => item.active !== false).map(item => item.code),
    PILLOW_SKUS.map(item => item.code),
  )) {
    throw new Error('OWNER_CATALOG_PILLOW_SKU_SET_MISMATCH');
  }

  for (const expected of PILLOW_SKUS) {
    const actual = requireVariant(pillow, expected.code);
    for (const key of ['name', 'accountingCode', 'vitrinCode', 'size', 'model']) {
      if (String(actual[key] || '') !== String(expected[key] || '')) {
        throw new Error('OWNER_CATALOG_PILLOW_SKU_FIELD_MISMATCH_' + expected.code + '_' + key);
      }
    }
    const expectedUrl = imageUrl(expected.imageNumber);
    // readReferenceVisionProducts exposes the authoritative e869 SKU image on
    // variant.images, but deliberately returns only family-scoped gallery rows.
    // SKU gallery rows are materialized below before persistence; requiring one
    // here rejects a correct archive before that materialization can run.
    if ((actual.images || []).length !== 1 || actual.images[0] !== expectedUrl) {
      throw new Error('OWNER_CATALOG_PILLOW_SKU_IMAGE_MISMATCH_' + expected.code + '_E' + expected.imageNumber);
    }
  }
  const pillowSkuImageUrls = PILLOW_SKUS.map(item => imageUrl(item.imageNumber));
  const pillowSkuImageUrlSet = new Set(pillowSkuImageUrls);
  // The reference API may expose the first exact SKU image as a family-card
  // preview (imageScope=sku-verified). It is not family artwork. Reject only
  // non-SKU previews or SKU photos promoted to family gallery scope.
  if ((pillow.images || []).length > 1 ||
      (pillow.images || []).some(url => !pillowSkuImageUrlSet.has(String(url))) ||
      (pillow.galleryImages || []).some(image =>
        image.scope !== 'variant' && pillowSkuImageUrlSet.has(String(image.url)),
      ) ||
      (pillow.galleryImages || []).some(image => image.scope !== 'variant')) {
    throw new Error('OWNER_CATALOG_PILLOW_FAMILY_IMAGE_MUST_BE_EMPTY');
  }

  const targetFamilyCodes = [...new Set([
    pillow.code,
    ...corrections.map(group => String(group.familyCode || '').trim()),
  ])];
  const targetCodeSet = new Set(targetFamilyCodes);
  const targetProducts = products.filter(product => targetCodeSet.has(String(product.code)));
  if (targetProducts.length !== targetFamilyCodes.length || targetProducts.length !== 14) {
    throw new Error('OWNER_CATALOG_TARGET_FAMILY_TOTAL_INVALID');
  }

  const expectedImageRows = PILLOW_SKUS.map(item => ({
    url: imageUrl(item.imageNumber),
    familyCode: pillow.code,
    scope: 'variant',
    variantCode: item.code,
  }));
  const expectedSkuCodes = PILLOW_SKUS.map(item => item.code);

  for (const group of corrections) {
    const product = targetProducts.find(item => String(item.code) === String(group.familyCode));
    if (!product || product.name !== group.familyName) {
      throw new Error('OWNER_CATALOG_FAMILY_NAME_OR_CODE_MISMATCH_' + group.familyCode);
    }
    const expectedCodes = group.variants.map(item => String(item.code));
    const actualCodes = (product.variants || [])
      .filter(item => item.active !== false)
      .map(item => String(item.code));
    if (!sameValues(actualCodes, expectedCodes)) {
      throw new Error('OWNER_CATALOG_FAMILY_SKU_SET_MISMATCH_' + group.familyCode);
    }

    for (const expected of group.variants) {
      const actual = requireVariant(product, expected.code);
      for (const key of ['name', 'accountingCode', 'vitrinCode', 'size', 'model', 'unit']) {
        if (expected[key] !== undefined &&
            String(actual[key] || '') !== String(expected[key] || '')) {
          throw new Error('OWNER_CATALOG_SKU_FIELD_MISMATCH_' + expected.code + '_' + key);
        }
      }
      for (const spec of expected.technicalSpecs || []) {
        const actualSpec = (actual.technicalSpecs || []).find(item => item.key === spec.key);
        if (!actualSpec || String(actualSpec.value) !== String(spec.value)) {
          throw new Error('OWNER_CATALOG_SKU_TECHNICAL_SPEC_MISMATCH_' + expected.code + '_' + spec.key);
        }
      }
      expectedSkuCodes.push(String(expected.code));
      if (expected.imageNumber) {
        const url = imageUrl(expected.imageNumber);
        if (!(actual.images || []).includes(url)) {
          throw new Error('OWNER_CATALOG_SKU_IMAGE_MISMATCH_' + expected.code + '_E' + expected.imageNumber);
        }
        expectedImageRows.push({
          url,
          familyCode: product.code,
          scope: 'variant',
          variantCode: String(expected.code),
        });
      }
    }

    if (group.imageScope === 'family' && group.imageNumber) {
      const url = imageUrl(group.imageNumber);
      if (!(product.galleryImages || []).some(image =>
        image.scope === 'family' && image.identityVerified === true && image.url === url,
      )) {
        throw new Error('OWNER_CATALOG_FAMILY_IMAGE_MISMATCH_' + group.familyCode);
      }
      expectedImageRows.push({
        url,
        familyCode: product.code,
        scope: 'family',
        variantCode: null,
      });
    }
  }

  const uniqueSkuCodes = [...new Set(expectedSkuCodes)];
  if (uniqueSkuCodes.length !== 26) throw new Error('OWNER_CATALOG_TARGET_SKU_TOTAL_INVALID');
  const publicCodes = new Set(uniqueSkuCodes);
  for (const product of targetProducts) {
    for (const variant of product.variants || []) {
      for (const value of [
        variant.accountingCode,
        variant.vitrinCode,
        ...(variant.vitrinCodeAliases || []),
      ]) {
        const code = String(value || '').trim();
        if (code) publicCodes.add(code);
      }
    }
  }
  const uniqueImageUrls = [...new Set([
    ...expectedImageRows.map(item => item.url),
    WRONG_PILLOW_IMAGE_URL,
  ])];
  return {
    products: targetProducts,
    familyCodes: targetFamilyCodes,
    skuCodes: uniqueSkuCodes,
    publicCodes: [...publicCodes],
    expectedImageRows,
    imageUrls: uniqueImageUrls,
    wrongImageUrl: WRONG_PILLOW_IMAGE_URL,
  };
}

/**
 * The reference archive carries exact variant images on variant.images. The
 * adopted writer expects those images to also be represented as gallery rows.
 * Materialize the exact e869 assignments without promoting them to family art.
 */
export function materializeVariantGalleryRows(product) {
  const galleryImages = Array.isArray(product.galleryImages) ? [...product.galleryImages] : [];
  for (const variant of product.variants || []) {
    for (const url of variant.images || []) {
      const exists = galleryImages.some(image =>
        image.scope === 'variant' &&
        String(image.variantCode || '') === String(variant.code) &&
        String(image.url || '') === String(url),
      );
      if (exists) continue;
      galleryImages.push({
        id: 'owner-variant-' + encodeURIComponent(product.code) + '-' +
          encodeURIComponent(variant.code) + '-' + encodeURIComponent(url),
        url,
        fileName: String(url).split('/').pop() || '',
        scope: 'variant',
        variantCode: String(variant.code),
        identityVerified: true,
        title: 'تصویر اختصاصی SKU ' + variant.code,
        order: galleryImages.length,
      });
    }
  }
  return { ...product, galleryImages };
}

export async function syncOwnerCatalogCorrectionsToAdopted() {
  assertProductionDatabaseConfig();
  try {
    const referenceProducts = await readReferenceVisionProducts();
    const selection = selectOwnerCorrectionProducts(referenceProducts);
    const productsToPersist = selection.products.map(materializeVariantGalleryRows);

    const summary = await transaction(async client => {
      const columns = await client.query(
        "select count(*)::int as present from information_schema.columns " +
        "where table_schema='public' and table_name='catalog_variants' " +
        "and column_name = any($1::text[])",
        [['accounting_code', 'vitrin_code', 'vitrin_code_aliases']],
      );
      if (Number(columns.rows[0]?.present || 0) !== 3) {
        throw new Error('OWNER_CATALOG_PUBLIC_SKU_CODE_COLUMNS_MISSING');
      }

      const sourceRows = await client.query(
        'select family_code from public.catalog_variants where code = any($1::text[]) ' +
        'union select family_code from public.catalog_gallery_images where url = any($2::text[]) ' +
        'union select family_code from public.catalog_variants where images ?| $2::text[] ' +
        'union select code as family_code from public.catalog_families where images ?| $2::text[] ' +
        'union select source_family_code as family_code from public.catalog_direct_skus ' +
        'where sku_code = any($1::text[]) or image_url = any($2::text[])',
        [selection.publicCodes, selection.imageUrls],
      );
      const targetSet = new Set(selection.familyCodes);
      const sourceFamilyCodeSet = new Set(sourceRows.rows
        .map(row => String(row.family_code || '').trim())
        .filter(code => code && !targetSet.has(code)));

      await saveAdoptedProducts(client, productsToPersist);
      await client.query(
        'update public.catalog_families set is_active = true, is_deleted = false where code = any($1::text[])',
        [selection.familyCodes],
      );
      const inquiryOnlyCodes = OWNER_CATALOG_CORRECTIONS
        .flatMap(group => group.variants || [])
        .filter(variant => variant.inquiryOnly === true)
        .map(variant => String(variant.code));
      if (inquiryOnlyCodes.length) {
        // Owner-declared made-to-order SKUs remain quote-only; prices and stock are preserved.
        await client.query(
          'update public.variant_commercial_specs set inquiry_only = true where variant_code = any($1::text[])',
          [inquiryOnlyCodes],
        );
      }

      // Retire obsolete pseudo-SKU keys from the earlier draft. These are now
      // public accounting codes on the canonical internal SKU rows.
      const legacyNames = new Map([
        ['1052/13', 'ریل آلومینیوم زیر تسمه B'],
        ['314/1', 'لاستیک اینگوپ 3 پره'],
        ['OWNER-323-ALUMINUM', 'ریل آلومینیوم زیر تسمه B'],
      ]);
      const legacyRows = await client.query(
        'select code, name, family_code from public.catalog_variants where active = true and code = any($1::text[])',
        [[...legacyNames.keys()]],
      );
      for (const row of legacyRows.rows) {
        const legacyFamilyCode = String(row.family_code || '').trim();
        if (legacyFamilyCode && !targetSet.has(legacyFamilyCode)) sourceFamilyCodeSet.add(legacyFamilyCode);
        if (String(row.name || '').trim() !== legacyNames.get(String(row.code))) {
          throw new Error('OWNER_CATALOG_LEGACY_SKU_KEY_COLLISION_' + row.code);
        }
        await client.query(
          'update public.catalog_variants set active = false where code = $1',
          [row.code],
        );
      }

      const sourceFamilyCodes = [...sourceFamilyCodeSet];

      // A prior partial attempt must not leave extra active variants in one of
      // these owner-confirmed families.
      await client.query(
        'update public.catalog_variants set active = false ' +
        'where family_code = any($1::text[]) and active = true and not (code = any($2::text[]))',
        [selection.familyCodes, selection.skuCodes],
      );

      // Remove the corrected e869 images from former family and SKU owners.
      // The target families already hold the exact family/SKU gallery rows.
      await client.query(
        'delete from public.catalog_gallery_images where url = any($1::text[]) ' +
        'and not (family_code = any($2::text[]))',
        [selection.imageUrls, selection.familyCodes],
      );
      await client.query(
        "update public.catalog_variants v set images = coalesce((" +
        "select jsonb_agg(to_jsonb(image.value)) " +
        "from jsonb_array_elements_text(coalesce(v.images, '[]'::jsonb)) as image(value) " +
        "where not (image.value = any($1::text[]))" +
        "), '[]'::jsonb) where not (v.code = any($2::text[])) and v.images ?| $1::text[]",
        [selection.imageUrls, selection.skuCodes],
      );
      // Only internal SKU keys identify direct-SKU rows. Public aliases such as
      // vitrin code 1056 may also be another active family's internal SKU and
      // must never deactivate that unrelated direct-SKU record.
      await client.query(
        'update public.catalog_direct_skus set is_active = false, image_url = null, updated_at = now() ' +
        'where sku_code = any($1::text[])',
        [selection.skuCodes],
      );
      await client.query(
        'update public.catalog_direct_skus set image_url = null, updated_at = now() ' +
        'where image_url = any($1::text[])',
        [selection.imageUrls],
      );
      if (sourceFamilyCodes.length) {
        await client.query(
          "update public.catalog_families f set images = coalesce((" +
          "select jsonb_agg(to_jsonb(image.value)) " +
          "from jsonb_array_elements_text(coalesce(f.images, '[]'::jsonb)) as image(value) " +
          "where not (image.value = any($2::text[]))" +
          "), '[]'::jsonb) where f.code = any($1::text[])",
          [sourceFamilyCodes, selection.imageUrls],
        );
        const deactivated = await client.query(
          'update public.catalog_families f set is_active = false ' +
          'where f.code = any($1::text[]) ' +
          'and not exists (select 1 from public.catalog_variants v where v.family_code = f.code and v.active = true) ' +
          'and not exists (select 1 from public.catalog_direct_skus d where d.source_family_code = f.code and d.is_active = true) ' +
          'returning f.code',
          [sourceFamilyCodes],
        );
        // No source family is deleted; only truly empty families are retired.
        var deactivatedSourceFamilies = deactivated.rows.map(row => String(row.code));
      } else {
        var deactivatedSourceFamilies = [];
      }

      const verified = await client.query(
        'select f.code as family_code, f.name as family_name, f.is_active, ' +
        'v.code as sku_code, v.name as sku_name, v.accounting_code, v.vitrin_code, ' +
        'v.size, v.model, v.technical_specs, v.active, c.inquiry_only ' +
        'from public.catalog_families f left join public.catalog_variants v ' +
        'on v.family_code = f.code and v.active = true ' +
        'left join public.variant_commercial_specs c on c.variant_code = v.code ' +
        'where f.code = any($1::text[]) order by f.code, v.code',
        [selection.familyCodes],
      );
      for (const product of productsToPersist) {
        const rows = verified.rows.filter(row => row.family_code === product.code);
        if (!rows.length || rows[0].is_active !== true || rows[0].family_name !== product.name) {
          throw new Error('OWNER_CATALOG_ADOPTED_FAMILY_VERIFY_FAILED_' + product.code);
        }
        const actualCodes = rows.filter(row => row.sku_code).map(row => String(row.sku_code));
        const expectedCodes = (product.variants || []).map(variant => String(variant.code));
        if (!sameValues(actualCodes, expectedCodes)) {
          throw new Error('OWNER_CATALOG_ADOPTED_SKU_SET_VERIFY_FAILED_' + product.code);
        }
        for (const expected of product.variants || []) {
          const actual = rows.find(row => String(row.sku_code) === String(expected.code));
          if (!actual || actual.sku_name !== expected.name) {
            throw new Error('OWNER_CATALOG_ADOPTED_SKU_NAME_VERIFY_FAILED_' + expected.code);
          }
          if (expected.accountingCode !== undefined &&
              String(actual.accounting_code || '') !== String(expected.accountingCode || '')) {
            throw new Error('OWNER_CATALOG_ADOPTED_ACCOUNTING_CODE_VERIFY_FAILED_' + expected.code);
          }
          if (String(actual.vitrin_code || '') !== String(expected.vitrinCode || '')) {
            throw new Error('OWNER_CATALOG_ADOPTED_VITRIN_CODE_VERIFY_FAILED_' + expected.code);
          }
          if (expected.size !== undefined && String(actual.size || '') !== String(expected.size || '')) {
            throw new Error('OWNER_CATALOG_ADOPTED_SIZE_VERIFY_FAILED_' + expected.code);
          }
          if (expected.inquiryOnly === true && actual.inquiry_only !== true) {
            throw new Error('OWNER_CATALOG_ADOPTED_INQUIRY_ONLY_VERIFY_FAILED_' + expected.code);
          }
        }
      }

      const imageResult = await client.query(
        'select url, family_code, scope, variant_code, identity_verified ' +
        'from public.catalog_gallery_images where url = any($1::text[])',
        [selection.imageUrls],
      );
      for (const expected of selection.expectedImageRows) {
        const matches = imageResult.rows.filter(row => row.url === expected.url);
        if (matches.length !== 1 ||
            matches[0].family_code !== expected.familyCode ||
            matches[0].scope !== expected.scope ||
            String(matches[0].variant_code || '') !== String(expected.variantCode || '') ||
            matches[0].identity_verified !== true) {
          throw new Error('OWNER_CATALOG_ADOPTED_IMAGE_VERIFY_FAILED_' + expected.url);
        }
      }
      if (imageResult.rows.some(row => row.url === selection.wrongImageUrl)) {
        throw new Error('OWNER_CATALOG_WRONG_IMAGE_695_STILL_ASSIGNED');
      }
      const staleDirectRows = await client.query(
        'select sku_code from public.catalog_direct_skus ' +
        'where is_active = true and sku_code = any($1::text[]) ' +
        'union all select sku_code from public.catalog_direct_skus where image_url = any($2::text[])',
        [selection.publicCodes, selection.imageUrls],
      );
      if (staleDirectRows.rows.length) {
        throw new Error('OWNER_CATALOG_DIRECT_SKU_DUPLICATE_OR_STALE_IMAGE_REMAINS');
      }

      return {
        familyCount: productsToPersist.length,
        skuCount: selection.skuCodes.length,
        imageAssignmentCount: selection.expectedImageRows.length,
        sourceFamiliesChecked: sourceFamilyCodes.length,
        sourceFamiliesDeactivated: deactivatedSourceFamilies,
        retiredLegacySkuKeys: legacyRows.rows.map(row => String(row.code)),
      };
    });

    console.log(
      'OWNER_CATALOG_ADOPTED_SYNC_OK',
      'families=' + summary.familyCount,
      'skus=' + summary.skuCount,
      'images=' + summary.imageAssignmentCount,
      'sourceFamiliesChecked=' + summary.sourceFamiliesChecked,
      'sourceFamiliesDeactivated=' + summary.sourceFamiliesDeactivated.length,
      'legacySkuKeysRetired=' + summary.retiredLegacySkuKeys.join(','),
    );
    return summary;
  } finally {
    await closeDatabase();
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath && fileURLToPath(import.meta.url) === invokedPath) {
  syncOwnerCatalogCorrectionsToAdopted().catch(error => {
    console.error('[OWNER_CATALOG_ADOPTED_SYNC_FAILED]', error?.code || '', error?.message || String(error));
    process.exitCode = 1;
  });
}
