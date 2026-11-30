#!/usr/bin/env node
/**
 * Import the pinned POPD reference JSON into the exact PostgreSQL database
 * already used by the live SCRIPT container. This is a deploy-time sync only;
 * the runtime catalogue API reads the private Supabase archive and never calls
 * POPD or GitHub.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { assertProductionDatabaseConfig, database, closeDatabase } from '../server/db/connection.ts';

export const POPD_COMMIT = '7ef864ad5832da7266b92f73f4e1b172ca7df44f';

const ownerCatalogCorrectionsDocument = JSON.parse(
  readFileSync(new URL('./owner-catalog-corrections.json', import.meta.url), 'utf8'),
);
if (Number(ownerCatalogCorrectionsDocument?.schemaVersion) !== 1 ||
    !Array.isArray(ownerCatalogCorrectionsDocument?.corrections)) {
  throw new Error('OWNER_CATALOG_CORRECTIONS_SCHEMA_INVALID');
}
export const OWNER_CATALOG_CORRECTIONS = Object.freeze(ownerCatalogCorrectionsDocument.corrections);

export const SOURCES = Object.freeze([
  {
    sourcePath: 'github/javanwebi/POPD/server/data/engineeredCatalog.json',
    url: `https://raw.githubusercontent.com/javanwebi/POPD/${POPD_COMMIT}/server/data/engineeredCatalog.json`,
    maxBytes: 12 * 1024 * 1024,
    validate: validateEngineeredPayload,
  },
  {
    sourcePath: 'github/javanwebi/POPD/deliverables/catalog-869-audit/e869_linked_catalog.json',
    url: `https://raw.githubusercontent.com/javanwebi/POPD/${POPD_COMMIT}/deliverables/catalog-869-audit/e869_linked_catalog.json`,
    maxBytes: 2 * 1024 * 1024,
    validate: validateE869Payload,
  },
]);

export function validateEngineeredPayload(payload, options = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('POPD_ENGINEERED_ARCHIVE_INVALID_OBJECT');
  }
  const stats = payload.stats || {};
  const allowOwnerCorrections = options.allowOwnerCorrections === true &&
    Number(payload.ownerCorrectionsVersion) === 1;
  const ownerAddedSkus = allowOwnerCorrections ? Number(stats.ownerAddedSkus || 0) : 0;
  const ownerAddedFamilies = allowOwnerCorrections ? Number(stats.ownerAddedFamilies || 0) : 0;
  const expectedFamilyTotal = 492 + ownerAddedFamilies;
  if (!Array.isArray(payload.products) || payload.products.length !== expectedFamilyTotal) {
    throw new Error('POPD_ENGINEERED_ARCHIVE_FAMILY_TOTAL_INVALID');
  }
  if (!Array.isArray(payload.aliases) || payload.aliases.length !== 3156) {
    throw new Error('POPD_ENGINEERED_ARCHIVE_ALIAS_TOTAL_INVALID');
  }
  const expected = {
    validSkus: 10308 + ownerAddedSkus,
    sourceSkus: 10435,
    quarantinedSkus: 127,
    aliases: 1372,
    directSkus: 678,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (Number(stats[key]) !== value) {
      throw new Error('POPD_ENGINEERED_ARCHIVE_STATS_INVALID_' + key);
    }
  }
  if (expected.validSkus + expected.quarantinedSkus !== expected.sourceSkus + ownerAddedSkus) {
    throw new Error('POPD_ENGINEERED_ARCHIVE_OWNER_SKU_TOTAL_INVALID');
  }
  const skuCodes = new Set();
  for (const product of payload.products) {
    if (!Array.isArray(product?.variants)) throw new Error('POPD_ENGINEERED_ARCHIVE_VARIANTS_INVALID');
    for (const variant of product.variants) {
      const code = String(variant?.code || '').trim();
      if (!code || skuCodes.has(code)) throw new Error('POPD_ENGINEERED_ARCHIVE_DUPLICATE_SKU_CODE');
      skuCodes.add(code);
    }
  }
  if (skuCodes.size !== expected.validSkus) {
    throw new Error('POPD_ENGINEERED_ARCHIVE_SKU_TOTAL_INVALID');
  }
  return {
    families: payload.products.length,
    aliasRows: payload.aliases.length,
    validSkus: expected.validSkus,
    sourceSkus: expected.sourceSkus,
    quarantinedSkus: expected.quarantinedSkus,
    ownerAddedSkus,
    ownerAddedFamilies,
  };
}

export function validateE869Payload(payload) {
  const assignments = Array.isArray(payload?.assignments) ? payload.assignments : [];
  const skuCodes = new Set();
  const imageNumbers = new Set();
  let familyImages = 0;
  let unassignedImages = 0;
  for (const assignment of assignments) {
    const targetKind = String(assignment?.targetKind || '');
    const skuCode = String(assignment?.skuCode || '').trim();
    const familyCode = String(assignment?.familyCode || '').trim();
    const match = String(assignment?.url || '').match(/^\/storage\/products\/catalog\/e\(([1-9]\d{0,3})\)\.png$/i);
    const imageNumber = match ? Number(match[1]) : 0;
    if (
      (targetKind === 'variant' && (!skuCode || skuCodes.has(skuCode))) ||
      (targetKind === 'family' && (skuCode || !familyCode)) ||
      (targetKind === 'unassigned' && (skuCode || familyCode)) ||
      !['variant', 'family', 'unassigned'].includes(targetKind) ||
      !Number.isInteger(imageNumber) ||
      imageNumber < 1 ||
      imageNumber > 869 ||
      imageNumbers.has(imageNumber)
    ) {
      throw new Error('POPD_E869_ARCHIVE_ASSIGNMENT_INVALID');
    }
    if (targetKind === 'variant') skuCodes.add(skuCode);
    else if (targetKind === 'family') familyImages += 1;
    else unassignedImages += 1;
    imageNumbers.add(imageNumber);
  }
  const linkedImages = skuCodes.size + familyImages;
  if (
    Number(payload?.totalImages) !== 869 ||
    Number(payload?.linkedImages) !== linkedImages ||
    Number(payload?.uniqueSkusLinked) !== skuCodes.size ||
    Number(payload?.variantSkusLinked) !== skuCodes.size ||
    Number(payload?.familyImagesLinked ?? 0) !== familyImages ||
    Number(payload?.unassignedImages ?? 0) !== unassignedImages ||
    assignments.length !== 869 ||
    skuCodes.size + familyImages + unassignedImages !== 869 ||
    imageNumbers.size !== 869
  ) {
    throw new Error('POPD_E869_ARCHIVE_TOTALS_INVALID');
  }
  for (let imageNumber = 1; imageNumber <= 869; imageNumber++) {
    if (!imageNumbers.has(imageNumber)) throw new Error('POPD_E869_ARCHIVE_IMAGE_SEQUENCE_INVALID');
  }
  return {
    assignments: assignments.length,
    uniqueSkus: skuCodes.size,
    uniqueImages: imageNumbers.size,
    familyImages,
    unassignedImages,
  };
}

export const PILLOW_BLOCK_OVERRIDE_SOURCE = Object.freeze({
  path: 'deliverables/catalog-overrides/pillow-block-base-family.json',
  maxBytes: 32 * 1024,
  url: `https://raw.githubusercontent.com/javanwebi/POPD/${POPD_COMMIT}/deliverables/catalog-overrides/pillow-block-base-family.json`,
});

// Owner-confirmed on 2026-11-30: these three catalogue photographs all depict
// the same pillow-block base family in different dimensions. They are shared
// family references until an exact one-photo-to-one-size mapping is supplied.
export const PILLOW_BLOCK_SHARED_FAMILY_IMAGES = Object.freeze([
  { id: 'owner-pillow-e164', url: '/storage/products/catalog/e(164).png', fileName: 'e(164).png', title: 'کفی کامل یاتاقان — تصویر مرجع ابعاد مختلف (164)' },
  { id: 'owner-pillow-e237', url: '/storage/products/catalog/e(237).png', fileName: 'e(237).png', title: 'کفی کامل یاتاقان — تصویر مرجع ابعاد مختلف (237)' },
]);

export function applyPillowBlockFamilyOverride(engineered, e869, override) {
  if (Number(override?.schemaVersion) !== 1) throw new Error('POPD_PILLOW_OVERRIDE_SCHEMA_INVALID');
  const previousFamilyCode = String(override.previousTargetFamilyCode || '').trim();
  const targetFamilyCode = String(override.targetFamilyCode || '').trim();
  const sourceFamilyCode = String(override.sourceFamilyCode || '').trim();
  const previousTarget = engineered.products?.find(product => product.code === previousFamilyCode);
  const source = engineered.products?.find(product => product.code === sourceFamilyCode);
  if (!previousTarget || !source || !targetFamilyCode) throw new Error('POPD_PILLOW_OVERRIDE_FAMILY_NOT_FOUND');
  if (engineered.products.some(product => product.code === targetFamilyCode)) {
    throw new Error('POPD_PILLOW_OVERRIDE_TARGET_CODE_ALREADY_EXISTS');
  }

  const familyImage = override.familyImageToAssign;
  const familyImageUrl = String(familyImage?.url || '');
  const familyImageToRemove = String(override.familyImageToRemove || '');
  const familyImageSpecs = [
    PILLOW_BLOCK_SHARED_FAMILY_IMAGES[0],
    familyImage,
    PILLOW_BLOCK_SHARED_FAMILY_IMAGES[1],
  ];
  const familyImageUrls = familyImageSpecs.map(image => String(image?.url || ''));
  if (familyImageUrls.length !== 3 || new Set(familyImageUrls).size !== 3 ||
      familyImageSpecs.some(image => !/^\/storage\/products\/catalog\/e\((164|236|237)\)\.png$/.test(String(image?.url || '')))) {
    throw new Error('POPD_PILLOW_OVERRIDE_SHARED_IMAGE_SET_INVALID');
  }
  if (!familyImageUrl || !familyImageToRemove ||
      !(previousTarget.galleryImages || []).some(image =>
        image.scope === 'family' && image.url === familyImageToRemove && image.identityVerified === true
      )) {
    throw new Error('POPD_PILLOW_OVERRIDE_FAMILY_IMAGE_NOT_FOUND');
  }

  const selectedCodes = ['10042', '37180', '40078'];
  const selectedVariants = [];
  for (const code of selectedCodes) {
    let owner = null;
    for (const product of engineered.products) {
      const variant = (product.variants || []).find(item => String(item.code) === code);
      if (variant) {
        owner = { product, variant };
        break;
      }
    }
    if (!owner) throw new Error('POPD_PILLOW_OVERRIDE_SKU_NOT_FOUND_' + code);
    const variant = structuredClone(owner.variant);
    owner.product.variants = owner.product.variants.filter(item => String(item.code) !== code);
    variant.name = String(override.newFamilyName || 'کفی کامل یاتاقان');
    variant.size = String(override.dimensions?.[code] || variant.size || '').replace(/\*/g, '×');
    const pillowModel = ({ '10042': 'تلاویز', '37180': 'تلویز', '40078': 'تلاویز' })[code];
    variant.model = pillowModel;
    variant.accountingCode = code;
    variant.active = true;
    if (code === '10042') variant.vitrinCode = String(override.vitrinCode || '1056');
    else delete variant.vitrinCode;
    delete variant.vitrinCodeAliases;
    variant.images = [];
    const existingSpecs = Array.isArray(variant.technicalSpecs) ? variant.technicalSpecs : [];
    variant.technicalSpecs = [
      ...existingSpecs.filter(spec => !['مدل', 'ابعاد'].includes(String(spec?.key || ''))),
      { key: 'مدل', value: pillowModel },
      { key: 'ابعاد', value: variant.size + ' میلی‌متر' },
    ];
    selectedVariants.push(variant);
  }

  const target = structuredClone(previousTarget);
  target.code = targetFamilyCode;
  target.name = String(override.newFamilyName);
  target.categorySlug = String(override.categorySlug || previousTarget.categorySlug || '');
  target.subcategory = String(override.leafName || previousTarget.subcategory || '');
  target.submenu = String(override.submenuName || previousTarget.submenu || '');
  target.description = 'کفی کامل یاتاقان؛ سه اندازه قابل انتخاب 10×16، 12×12 و 10×10 با مشخصات مستقل هر SKU.';
  target.variants = selectedVariants.sort((left, right) => Number(left.code) - Number(right.code));
  target.hasCatalogueImage = true;
  target.images = familyImageUrls;
  target.image = familyImageUrl;
  target.imageScope = 'family-example';
  target.galleryImages = familyImageSpecs.map((image, index) => ({
    id: String(image.id || 'owner-family-pillow-block-' + index),
    url: String(image.url),
    fileName: String(image.fileName || image.url.split('/').pop()),
    scope: 'family',
    identityVerified: true,
    title: String(image.title || 'کفی کامل یاتاقان — تصویر مرجع خانواده'),
    order: index,
    familyCode: targetFamilyCode,
  }));
  target.tags = [...new Set([
    ...(Array.isArray(target.tags) ? target.tags : []).filter(tag =>
      !/1056|کد ویترین|کد حسابداری/i.test(String(tag))
    ),
    String(override.newFamilyName),
    'کفی یاتاقان',
    'کفی یاتاقان صنعتی',
    'یاتاقان و متعلقات',
  ])];
  target.technicalSpecs = [
    { key: 'نام محصول تأییدشده', value: String(override.newFamilyName) },
    { key: 'ابعاد قابل انتخاب', value: '10×16، 12×12، 10×10 میلی‌متر' },
    { key: 'تصاویر مرجع خانواده', value: '164، 236، 237' },
  ];
  target.resolvedAssignment = {
    ...(target.resolvedAssignment || {}),
    categorySlug: target.categorySlug,
    submenuName: target.submenu || 'انواع یاتاقان',
    leafName: target.subcategory || 'یاتاقان و انواع محافظ یاتاقان',
    method: 'owner-confirmed-catalog-correction',
  };
  target.legacyFamilyCodes = [...new Set([
    ...(previousTarget.legacyFamilyCodes || []).filter(code => String(code) !== 'FAM-10042'),
    'FAM-10042',
  ])];

  previousTarget.variants = (previousTarget.variants || []).filter(variant =>
    !selectedCodes.includes(String(variant.code))
  );
  previousTarget.galleryImages = (previousTarget.galleryImages || []).filter(image =>
    image.url !== familyImageToRemove
  );
  previousTarget.images = (previousTarget.images || []).filter(url => url !== familyImageToRemove);
  previousTarget.image = previousTarget.images[0] || '';
  previousTarget.hasCatalogueImage = previousTarget.images.length > 0;
  previousTarget.legacyFamilyCodes = (previousTarget.legacyFamilyCodes || []).filter(code =>
    String(code) !== 'FAM-10042'
  );
  source.galleryImages = (source.galleryImages || []).filter(image =>
    String(image.variantCode || '') !== '10042'
  );
  source.images = (source.images || []).filter(url =>
    String(url) !== String(override.unassignImage?.url || '')
  );
  source.image = source.images[0] || '';
  source.hasCatalogueImage = source.images.length > 0;
  source.description = String(source.description || '').replace(
    /شامل \d+ کد فنی/,
    'شامل ' + source.variants.filter(variant => variant.active !== false).length + ' کد فنی',
  );
  engineered.products.push(target);

  for (const code of selectedCodes) {
    const alias = engineered.aliases?.find(entry =>
      Array.isArray(entry) && String(entry[0] || '').trim() === code
    );
    if (alias) alias[1] = { ...(alias[1] || {}), newFamilyCode: targetFamilyCode };
  }
  const familyAlias = engineered.aliases?.find(entry =>
    Array.isArray(entry) && String(entry[0] || '').trim() === 'FAM-10042'
  );
  if (familyAlias) familyAlias[1] = { ...(familyAlias[1] || {}), newFamilyCode: targetFamilyCode };

  const assignments = Array.isArray(e869.assignments) ? e869.assignments : [];
  const familyImageAssignments = familyImageSpecs.map(image => {
    const assignment = assignments.find(item => String(item.url || '') === String(image.url));
    if (!assignment) throw new Error('POPD_PILLOW_OVERRIDE_E869_IMAGE_ASSIGNMENT_NOT_FOUND_' + image.fileName);
    return { image, assignment };
  });
  const wrongImageAssignment = assignments.find(assignment =>
    String(assignment.url || '') === String(override.unassignImage?.url || '')
  );
  if (!wrongImageAssignment) throw new Error('POPD_PILLOW_OVERRIDE_E869_WRONG_IMAGE_NOT_FOUND');

  for (const { image, assignment } of familyImageAssignments) {
    // Remove the old SKU/family ownership before assigning this photograph to the
    // owner-confirmed pillow-block family. No other product may retain the photo.
    for (const product of engineered.products) {
      if (String(product.code) === targetFamilyCode) continue;
      for (const variant of product.variants || []) {
        variant.images = (variant.images || []).filter(url => String(url) !== String(image.url));
      }
      product.galleryImages = (product.galleryImages || []).filter(entry =>
        String(entry.url) !== String(image.url)
      );
      product.images = (product.images || []).filter(url => String(url) !== String(image.url));
      if (String(product.image || '') === String(image.url)) product.image = product.images[0] || '';
      product.hasCatalogueImage = Boolean(product.images.length || (product.galleryImages || []).some(entry => entry.identityVerified));
    }

    clearE869Assignment(assignment, 'pillow-block-shared-family-image-owner-corrected');
    Object.assign(assignment, {
      targetKind: 'family',
      skuCode: null,
      skuName: null,
      familyCode: targetFamilyCode,
      familyName: String(override.newFamilyName),
      categorySlug: String(override.categorySlug),
      scope: 'family',
      identityVerified: true,
      score: 1,
      matchReasons: ['owner-confirmed-family-image', 'owner-confirmed-shared-dimensions'],
      partClass: 'pillow_block_base_plate',
      titleFa: 'کفی کامل یاتاقان',
      titleEn: 'Pillow block base plate — shared family reference',
      noteFa: 'طبق تأیید مالک در 2026-11-30، تصویر مرجع خانواده کفی کامل یاتاقان در ابعاد مختلف است؛ این تصویر به‌تنهایی سایز SKU را اثبات نمی‌کند.',
      googleRef: 'Owner-confirmed shared family image for pillow-block base plate',
    });
    const metadata = (e869.images || []).find(item =>
      String(item.url || '') === String(image.url) ||
      String(item.fileName || '') === String(image.fileName)
    );
    if (!metadata) throw new Error('POPD_PILLOW_OVERRIDE_E869_IMAGE_METADATA_NOT_FOUND_' + image.fileName);
    Object.assign(metadata, {
      title: 'کفی کامل یاتاقان — تصویر مرجع خانواده در ابعاد مختلف',
      titleFa: 'کفی کامل یاتاقان',
      titleEn: 'Pillow block base plate — shared family reference',
      partClass: 'pillow_block_base_plate',
      familyCode: targetFamilyCode,
      familyName: String(override.newFamilyName),
      targetKind: 'family',
      identityVerified: true,
      noteFa: 'تصویر مرجع مشترک خانواده؛ ابعاد دقیق از کد SKU و مشخصات مهندسی تعیین می‌شود.',
    });
  }

  clearE869Assignment(wrongImageAssignment, 'wrong-visual-product-type');
  wrongImageAssignment.noteFa = 'تصویر 695 متعلق به حفاظ یاتاقان است و برای کفی کامل یاتاقان استفاده نمی‌شود.';

  engineered.ownerCorrectionsVersion = 1;
  engineered.stats = engineered.stats || {};
  engineered.stats.ownerAddedFamilies = Number(engineered.stats.ownerAddedFamilies || 0) + 1;
  engineered.stats.ownerAddedSkus = Number(engineered.stats.ownerAddedSkus || 0);
  engineered.stats.validSkus = 10308 + engineered.stats.ownerAddedSkus;
  refreshE869Counts(e869);
  return {
    movedSkuCodes: selectedCodes,
    targetFamilyCode,
    targetFamilyVariantCount: target.variants.length,
    familyImageUrl,
    familyImageUrls,
    e869VariantLinks: e869.uniqueSkusLinked,
    e869FamilyImages: e869.familyImagesLinked,
    e869UnassignedImages: e869.unassignedImages,
  };
}

function imageNumberOf(assignment) {
  const match = String(assignment?.url || '').match(/\/e\(([1-9]\d{0,3})\)\.png$/i);
  return match ? Number(match[1]) : 0;
}

function clearE869Assignment(assignment, reason) {
  assignment.targetKind = 'unassigned';
  assignment.skuCode = null;
  assignment.skuName = null;
  assignment.familyCode = null;
  assignment.familyName = null;
  assignment.categorySlug = null;
  assignment.scope = null;
  assignment.identityVerified = false;
  assignment.score = 0;
  assignment.matchReasons = ['owner-reassigned-image', reason];
  assignment.noteFa = 'تصویر برای انتساب دقیق به SKU تأییدشده دیگری منتقل شد.';
}

function refreshE869Counts(e869) {
  const assignments = Array.isArray(e869.assignments) ? e869.assignments : [];
  const variantAssignments = assignments.filter(item => item.targetKind === 'variant');
  const familyAssignments = assignments.filter(item => item.targetKind === 'family');
  const unassignedAssignments = assignments.filter(item => item.targetKind === 'unassigned');
  const countBy = key => Object.fromEntries(
    [...assignments.reduce((counts, assignment) => {
      const value = String(assignment[key] || '').trim();
      if (value) counts.set(value, (counts.get(value) || 0) + 1);
      return counts;
    }, new Map())].sort((left, right) => left[0].localeCompare(right[0])),
  );
  e869.linkedImages = variantAssignments.length + familyAssignments.length;
  e869.uniqueSkusLinked = new Set(variantAssignments.map(item => String(item.skuCode))).size;
  e869.variantSkusLinked = e869.uniqueSkusLinked;
  e869.familyImagesLinked = familyAssignments.length;
  e869.unassignedImages = unassignedAssignments.length;
  e869.directSkusLinked = 0;
  e869.uniqueFamiliesTouched = new Set(assignments.map(item => String(item.familyCode || '')).filter(Boolean)).size;
  e869.byCategorySlug = countBy('categorySlug');
  e869.byPartClass = countBy('partClass');
}

export function applyOwnerCatalogCorrections(engineered, e869, corrections = OWNER_CATALOG_CORRECTIONS) {
  if (!engineered || !Array.isArray(engineered.products) || !e869 || !Array.isArray(e869.assignments)) {
    throw new Error('OWNER_CATALOG_CORRECTIONS_PAYLOAD_INVALID');
  }
  if (!Array.isArray(corrections) || !corrections.length) {
    throw new Error('OWNER_CATALOG_CORRECTIONS_EMPTY');
  }

  const findVariant = code => {
    const normalized = String(code || '').trim();
    const matches = [];
    for (const product of engineered.products) {
      for (const variant of product.variants || []) {
        if (String(variant.code || '').trim() === normalized) matches.push({ product, variant });
      }
    }
    if (matches.length > 1) throw new Error('OWNER_CATALOG_SKU_DUPLICATE_SOURCE_' + normalized);
    return matches[0] || null;
  };
  const assignmentForImage = imageNumber =>
    e869.assignments.find(item => imageNumberOf(item) === Number(imageNumber));
  const categoryOf = product =>
    String(product?.resolvedAssignment?.categorySlug || product?.categorySlug || '').trim();

  let addedSkus = 0;
  let movedSkus = 0;
  let linkedImages = 0;
  const createdFamilyCodes = [];
  const correctedSkuCodes = new Set();

  for (const group of corrections) {
    const familyCode = String(group?.familyCode || '').trim();
    const familyName = String(group?.familyName || '').trim();
    const requestedVariants = Array.isArray(group?.variants) ? group.variants : [];
    if (!familyCode || !familyName || !requestedVariants.length) {
      throw new Error('OWNER_CATALOG_FAMILY_CORRECTION_INVALID');
    }
    if (engineered.products.some(product => String(product.code) === familyCode)) {
      throw new Error('OWNER_CATALOG_FAMILY_CODE_ALREADY_EXISTS_' + familyCode);
    }

    const templateImageAssignment = group.imageNumber ? assignmentForImage(group.imageNumber) : null;
    // The image archive's previous owner can be wrong by definition for these
    // corrections. Derive category and family metadata from a confirmed target SKU first.
    const templateEntry =
      requestedVariants.map(item => findVariant(item.code)).find(Boolean) ||
      (templateImageAssignment?.skuCode ? findVariant(templateImageAssignment.skuCode) : null);
    if (!templateEntry) throw new Error('OWNER_CATALOG_FAMILY_TEMPLATE_NOT_FOUND_' + familyCode);
    const templateProduct = templateEntry.product;
    const templateAssignment = templateProduct.resolvedAssignment || {};
    const categorySlug = String(
      group.categorySlug || templateImageAssignment?.categorySlug || categoryOf(templateProduct)
    ).trim();
    if (!categorySlug) throw new Error('OWNER_CATALOG_CATEGORY_ASSIGNMENT_MISSING_' + familyCode);

    const targetVariants = [];
    for (const requested of requestedVariants) {
      const code = String(requested?.code || '').trim();
      const name = String(requested?.name || familyName).trim();
      if (!code || correctedSkuCodes.has(code)) {
        throw new Error('OWNER_CATALOG_SKU_CORRECTION_DUPLICATE_' + code);
      }
      correctedSkuCodes.add(code);

      const sourceEntry = findVariant(code);
      let variant;
      if (sourceEntry) {
        variant = structuredClone(sourceEntry.variant);
        sourceEntry.product.variants = sourceEntry.product.variants.filter(
          item => String(item.code || '').trim() !== code,
        );
        movedSkus += 1;
      } else if (requested.ownerCreated === true) {
        variant = {
          code,
          name,
          size: '',
          model: undefined,
          brand: templateProduct.brand || undefined,
          unit: requested.unit || templateProduct.unit || 'عدد',
          price: 0,
          prices: { base: 0, retail: 0, wholesale: 0, dealer: 0 },
          inquiryOnly: true,
          stock: 0,
          stockKnown: false,
          active: true,
          images: [],
          technicalSpecs: [],
        };
        addedSkus += 1;
      } else {
        throw new Error('OWNER_CATALOG_SKU_NOT_FOUND_' + code);
      }

      variant.code = code;
      variant.name = name;
      if (requested.accountingCode !== undefined && requested.accountingCode !== null && String(requested.accountingCode).trim()) {
        variant.accountingCode = String(requested.accountingCode).trim();
      } else if (requested.ownerCreated === true) {
        delete variant.accountingCode;
      }
      if (requested.vitrinCode) variant.vitrinCode = String(requested.vitrinCode).trim();
      else delete variant.vitrinCode;
      if (Array.isArray(requested.vitrinCodeAliases) && requested.vitrinCodeAliases.length) {
        variant.vitrinCodeAliases = requested.vitrinCodeAliases.map(value => String(value).trim()).filter(Boolean);
      } else {
        delete variant.vitrinCodeAliases;
      }
      if (requested.size !== undefined) variant.size = String(requested.size);
      if (requested.model) variant.model = String(requested.model);
      if (requested.unit) variant.unit = String(requested.unit);
      else if (!variant.unit) variant.unit = templateProduct.unit || 'عدد';
      if (requested.inquiryOnly !== undefined) variant.inquiryOnly = requested.inquiryOnly === true;
      if (requested.active !== undefined) variant.active = requested.active !== false;
      else variant.active = true;
      if (requested.description) variant.description = String(requested.description);

      const existingSpecs = Array.isArray(variant.technicalSpecs) ? variant.technicalSpecs : [];
      const requestedSpecs = Array.isArray(requested.technicalSpecs) ? requested.technicalSpecs : [];
      const overrides = new Map(requestedSpecs.map(spec => [String(spec.key || '').trim(), String(spec.value || '').trim()]));
      const mergedSpecs = existingSpecs.filter(spec => {
        const key = String(spec?.key || '').trim();
        return key && !overrides.has(key) && !/^(کد ویترین|کد حسابداری)$/i.test(key);
      });
      for (const [key, value] of overrides) {
        if (key && value) mergedSpecs.push({ key, value });
      }
      variant.technicalSpecs = mergedSpecs;

      const previousImages = Array.isArray(variant.images) ? variant.images : [];
      if (requested.imageNumber) {
        const imageUrl = '/storage/products/catalog/e(' + Number(requested.imageNumber) + ').png';
        variant.images = [imageUrl];
      } else {
        variant.images = previousImages;
      }
      targetVariants.push(variant);

      const alias = engineered.aliases?.find(entry =>
        Array.isArray(entry) && String(entry[0] || '').trim() === code
      );
      if (alias && alias[1] && typeof alias[1] === 'object') {
        alias[1].newFamilyCode = familyCode;
      }

      const currentAssignments = e869.assignments.filter(item =>
        item.targetKind === 'variant' && String(item.skuCode || '').trim() === code
      );
      if (requested.imageNumber) {
        for (const oldAssignment of currentAssignments) {
          clearE869Assignment(oldAssignment, 'sku-image-replaced-by-owner');
        }
        const targetImageAssignment = assignmentForImage(requested.imageNumber);
        if (!targetImageAssignment) {
          throw new Error('OWNER_CATALOG_IMAGE_NOT_FOUND_E' + requested.imageNumber);
        }
        if (targetImageAssignment.targetKind === 'variant' && targetImageAssignment.skuCode) {
          const oldOwner = findVariant(targetImageAssignment.skuCode);
          if (oldOwner) {
            oldOwner.variant.images = (oldOwner.variant.images || []).filter(
              url => String(url) !== String(targetImageAssignment.url),
            );
            oldOwner.product.galleryImages = (oldOwner.product.galleryImages || []).filter(
              image => String(image.url) !== String(targetImageAssignment.url),
            );
          }
        }
        clearE869Assignment(targetImageAssignment, 'sku-image-owner-corrected');
        targetImageAssignment.targetKind = 'variant';
        targetImageAssignment.skuCode = code;
        targetImageAssignment.skuName = name;
        targetImageAssignment.familyCode = familyCode;
        targetImageAssignment.familyName = familyName;
        targetImageAssignment.categorySlug = categorySlug;
        targetImageAssignment.scope = 'variant';
        targetImageAssignment.identityVerified = true;
        targetImageAssignment.score = 1;
        targetImageAssignment.matchReasons = ['owner-confirmed-sku-image'];
        targetImageAssignment.partClass = String(requested.partClass || group.partClass || 'owner_confirmed_industrial_component');
        targetImageAssignment.titleFa = name;
        targetImageAssignment.titleEn = String(group.nameEn || '');
        targetImageAssignment.noteFa = 'تصویر SKU طبق شماره تصویر تأییدشده مالک: e(' + Number(requested.imageNumber) + ').png';
        targetImageAssignment.googleRef = 'Owner-confirmed industrial SKU image';
        linkedImages += 1;
      } else {
        for (const existingAssignment of currentAssignments) {
          existingAssignment.familyCode = familyCode;
          existingAssignment.familyName = familyName;
          existingAssignment.categorySlug = categorySlug;
          existingAssignment.skuName = name;
        }
      }
    }

    const familyImageNumber = group.imageScope === 'family' ? Number(group.imageNumber) : 0;
    if (group.imageScope === 'family' && (!Number.isInteger(familyImageNumber) || familyImageNumber < 1 || familyImageNumber > 869)) {
      throw new Error('OWNER_CATALOG_FAMILY_IMAGE_NUMBER_INVALID_' + familyCode);
    }
    const primaryVariant = targetVariants.find(variant =>
      String(variant.code) === String(group.primaryVariantCode || ''),
    ) || targetVariants.find(variant => Array.isArray(variant.images) && variant.images.length) || targetVariants[0];
    const primaryImage = familyImageNumber
      ? '/storage/products/catalog/e(' + familyImageNumber + ').png'
      : primaryVariant?.images?.[0] || '';
    const targetProduct = {
      ...structuredClone(templateProduct),
      code: familyCode,
      name: familyName,
      variants: targetVariants,
      categorySlug,
      categoryName: group.categoryName || templateProduct.categoryName,
      brand: group.brand || targetVariants.find(variant => variant.brand)?.brand || undefined,
      submenu: group.submenu || templateProduct.submenu,
      subcategory: group.subcategory || templateProduct.subcategory,
      unit: group.unit || targetVariants[0]?.unit || templateProduct.unit || 'عدد',
      description: group.description || (familyName + '؛ انتخاب مدل بر اساس ابعاد و مشخصات فنی هر SKU.'),
      technicalSpecs: Array.isArray(group.technicalSpecs) ? group.technicalSpecs : [],
      tags: [...new Set([familyName, group.subcategory || templateProduct.subcategory].filter(Boolean))],
      images: primaryImage ? [primaryImage] : [],
      image: primaryImage || '',
      imageScope: familyImageNumber ? 'family-example' : primaryImage ? 'sku-verified' : undefined,
      hasCatalogueImage: Boolean(primaryImage),
      galleryImages: familyImageNumber ? [{
        id: 'owner-family-' + familyCode + '-e' + familyImageNumber,
        url: primaryImage,
        fileName: 'e(' + familyImageNumber + ').png',
        scope: 'family',
        identityVerified: true,
        title: familyName + ' — تصویر مرجع خانواده',
        order: 0,
        familyCode,
      }] : [],
      legacyFamilyCodes: [],
      resolvedAssignment: {
        ...templateAssignment,
        categorySlug,
        submenuName: group.submenu || templateAssignment.submenuName || templateProduct.submenu,
        leafName: group.subcategory || templateAssignment.leafName || templateProduct.subcategory,
        method: 'owner-confirmed-catalog-correction',
      },
    };
    if (familyImageNumber) {
      const familyImageAssignment = assignmentForImage(familyImageNumber);
      if (!familyImageAssignment) throw new Error('OWNER_CATALOG_IMAGE_NOT_FOUND_E' + familyImageNumber);
      const previousOwner = String(familyImageAssignment.skuCode || '');
      if (previousOwner) {
        const movedVariant = targetVariants.find(variant => String(variant.code) === previousOwner);
        if (movedVariant) {
          movedVariant.images = (movedVariant.images || []).filter(url => String(url) !== String(familyImageAssignment.url));
        } else {
          const oldOwner = findVariant(previousOwner);
          if (oldOwner) {
            oldOwner.variant.images = (oldOwner.variant.images || []).filter(url => String(url) !== String(familyImageAssignment.url));
            oldOwner.product.galleryImages = (oldOwner.product.galleryImages || []).filter(image =>
              String(image.url) !== String(familyImageAssignment.url)
            );
          }
        }
      }
      clearE869Assignment(familyImageAssignment, 'family-image-owner-corrected');
      Object.assign(familyImageAssignment, {
        targetKind: 'family',
        skuCode: null,
        skuName: null,
        familyCode,
        familyName,
        categorySlug,
        scope: 'family',
        identityVerified: true,
        score: 1,
        matchReasons: ['owner-confirmed-family-image'],
        partClass: String(group.partClass || 'owner_confirmed_industrial_component'),
        titleFa: familyName + ' — تصویر مرجع خانواده',
        titleEn: String(group.nameEn || familyName),
        noteFa: 'تصویر مرجع خانواده طبق تأیید مالک در 2026-11-29.',
        googleRef: 'Owner-confirmed family image ' + familyImageNumber,
      });
      linkedImages += 1;
    }
    engineered.products.push(targetProduct);
    createdFamilyCodes.push(familyCode);
  }

  for (const product of engineered.products) {
    if (!Array.isArray(product.variants)) continue;
    product.description = String(product.description || '').replace(
      /شامل \d+ کد فنی/,
      'شامل ' + product.variants.filter(variant => variant.active !== false).length + ' کد فنی',
    );
  }

  engineered.ownerCorrectionsVersion = 1;
  engineered.stats = engineered.stats || {};
  engineered.stats.ownerAddedSkus = addedSkus;
  engineered.stats.ownerAddedFamilies = engineered.products.length - 492;
  engineered.stats.validSkus = 10308 + addedSkus;
  refreshE869Counts(e869);

  return {
    createdFamilyCount: createdFamilyCodes.length,
    createdFamilyCodes,
    movedSkus,
    addedSkus,
    linkedImages,
    totalFamilies: engineered.products.length,
    totalSkus: engineered.stats.validSkus,
    e869VariantLinks: e869.uniqueSkusLinked,
    e869UnassignedImages: e869.unassignedImages,
  };
}

async function fetchPinnedOverride(source) {
  const response = await fetch(source.url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('POPD_OVERRIDE_HTTP_' + response.status + '_' + source.path);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > source.maxBytes) throw new Error('POPD_OVERRIDE_SIZE_INVALID');
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('POPD_OVERRIDE_JSON_INVALID');
  }
}

async function fetchPinnedSource(source) {
  const response = await fetch(source.url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error('POPD_ARCHIVE_HTTP_' + response.status + '_' + source.sourcePath);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > source.maxBytes) {
    throw new Error('POPD_ARCHIVE_SIZE_INVALID_' + source.sourcePath);
  }
  const raw = bytes.toString('utf8');
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error('POPD_ARCHIVE_JSON_INVALID_' + source.sourcePath);
  }
  const validation = source.validate(payload);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return { sourcePath: source.sourcePath, raw, payload, sha256, validation };
}

async function verifyProductionTarget(client) {
  assertProductionDatabaseConfig();
  const result = await client.query(`
    select
      to_regclass('app_private.source_archives') is not null as archive_table,
      (select count(*)::int from public.catalog_families where is_active = true) as active_families,
      (select count(*)::int from public.catalog_variants where active = true) as active_skus,
      (select count(*)::int from public.catalog_categories where is_active = true and slug ~ '^excel-v2-[0-9]+-[0-9]+$' and metadata->>'source' = 'industrial_megamenu_hierarchy_v2') as approved_categories,
      (select count(*)::int from public.catalog_navigation_groups where is_active = true and id ~ '^excel-v2-[0-9]+$') as active_groups,
      (select count(distinct mapped.category_slug)::int from public.catalog_navigation_groups g cross join lateral unnest(g.category_slugs) as mapped(category_slug) where g.is_active = true and g.id ~ '^excel-v2-[0-9]+$') as grouped_categories
  `);
  const row = result.rows[0];
  if (
    row?.archive_table !== true ||
    Number(row.active_families) < 1000 ||
    Number(row.active_skus) < 10000 ||
    Number(row.approved_categories) !== 40 ||
    Number(row.active_groups) !== 14 ||
    Number(row.grouped_categories) !== 40
  ) {
    throw new Error('POPD_ARCHIVE_SYNC_DATABASE_IDENTITY_CHECK_FAILED');
  }
  return {
    families: Number(row.active_families),
    skus: Number(row.active_skus),
    categories: Number(row.approved_categories),
    groupedCategories: Number(row.grouped_categories),
    groups: Number(row.active_groups),
  };
}

export async function syncPinnedPopdReferenceArchives() {
  // Download and validate both immutable sources plus the small, versioned catalog
  // correction before opening a write transaction. The correction is applied in memory;
  // the database receives an immutable, corrected archive snapshot.
  const [records, override] = await Promise.all([
    Promise.all(SOURCES.map(fetchPinnedSource)),
    fetchPinnedOverride(PILLOW_BLOCK_OVERRIDE_SOURCE),
  ]);
  const appliedOverride = applyPillowBlockFamilyOverride(records[0].payload, records[1].payload, override);
  const appliedOwnerCorrections = applyOwnerCatalogCorrections(records[0].payload, records[1].payload);
  for (const record of records) {
    record.raw = JSON.stringify(record.payload);
    record.sha256 = createHash('sha256').update(record.raw, 'utf8').digest('hex');
    record.validation = record.sourcePath === SOURCES[0].sourcePath
      ? validateEngineeredPayload(record.payload, { allowOwnerCorrections: true })
      : validateE869Payload(record.payload);
  }
  const pool = database();
  const client = await pool.connect();
  let inserted = 0;
  try {
    await client.query('begin');
    await client.query('set local statement_timeout = 120000');
    const target = await verifyProductionTarget(client);
    for (const record of records) {
      const latest = await client.query(
        'select sha256, payload from app_private.source_archives where source_path = $1 order by imported_at desc, sha256 desc limit 1',
        [record.sourcePath],
      );
      if (!latest.rows.length || latest.rows[0].sha256 !== record.sha256) {
        await client.query(
          `insert into app_private.source_archives(source_path, sha256, payload)
           values ($1, $2, $3::jsonb)
           on conflict (source_path, sha256) do update set imported_at = now()`,
          [record.sourcePath, record.sha256, record.raw],
        );
        inserted++;
      }
      const verified = await client.query(
        'select sha256, payload from app_private.source_archives where source_path = $1 order by imported_at desc, sha256 desc limit 1',
        [record.sourcePath],
      );
      if (!verified.rows.length || verified.rows[0].sha256 !== record.sha256) {
        throw new Error('POPD_ARCHIVE_NOT_CURRENT_AFTER_SYNC_' + record.sourcePath);
      }
      record.validation = record.sourcePath === SOURCES[0].sourcePath
        ? validateEngineeredPayload(verified.rows[0].payload, { allowOwnerCorrections: true })
        : validateE869Payload(verified.rows[0].payload);
    }
    await client.query('commit');
    console.log(
      'POPD_REFERENCE_ARCHIVE_SYNC_OK',
      'sourceCommit=' + POPD_COMMIT,
      'insertedOrPromoted=' + inserted,
      'families=' + records[0].validation.families,
      'validSkus=' + records[0].validation.validSkus,
      'e869Assignments=' + records[1].validation.assignments,
      'e869Linked=' + records[1].validation.uniqueSkus,
      'e869FamilyImages=' + records[1].validation.familyImages,
      'e869Unassigned=' + records[1].validation.unassignedImages,
      'catalogOverride=' + JSON.stringify(appliedOverride),
      'ownerCorrections=' + JSON.stringify(appliedOwnerCorrections),
      'target=' + JSON.stringify(target),
    );
    return { inserted, target, appliedOverride, appliedOwnerCorrections, records: records.map(({ sourcePath, sha256, validation }) => ({ sourcePath, sha256, validation })) };
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
    await closeDatabase();
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath && fileURLToPath(import.meta.url) === invokedPath) {
  syncPinnedPopdReferenceArchives().catch(error => {
    console.error('[POPD_REFERENCE_ARCHIVE_SYNC_FAILED]', error?.code || '', error?.message || String(error));
    process.exitCode = 1;
  });
}
