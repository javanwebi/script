#!/usr/bin/env node
/**
 * Import the pinned POPD reference JSON into the exact PostgreSQL database
 * already used by the live SCRIPT container. This is a deploy-time sync only;
 * the runtime catalogue API reads the private Supabase archive and never calls
 * POPD or GitHub.
 */
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { assertProductionDatabaseConfig, database, closeDatabase } from '../server/db/connection.ts';

export const POPD_COMMIT = '632c8e4f52c829c4ec1811f32633bd2b25bf97bc';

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

export function validateEngineeredPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('POPD_ENGINEERED_ARCHIVE_INVALID_OBJECT');
  }
  if (!Array.isArray(payload.products) || payload.products.length !== 492) {
    throw new Error('POPD_ENGINEERED_ARCHIVE_FAMILY_TOTAL_INVALID');
  }
  if (!Array.isArray(payload.aliases) || payload.aliases.length !== 3156) {
    throw new Error('POPD_ENGINEERED_ARCHIVE_ALIAS_TOTAL_INVALID');
  }
  const stats = payload.stats || {};
  const expected = {
    validSkus: 10308,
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
  return {
    families: payload.products.length,
    aliasRows: payload.aliases.length,
    validSkus: expected.validSkus,
    sourceSkus: expected.sourceSkus,
    quarantinedSkus: expected.quarantinedSkus,
  };
}

export function validateE869Payload(payload) {
  const assignments = Array.isArray(payload?.assignments) ? payload.assignments : [];
  const skuCodes = new Set();
  const imageNumbers = new Set();
  let unassignedImages = 0;
  for (const assignment of assignments) {
    const skuCode = String(assignment?.skuCode || '').trim();
    const match = String(assignment?.url || '').match(/^\/storage\/products\/catalog\/e\(([1-9]\d{0,3})\)\.png$/i);
    const imageNumber = match ? Number(match[1]) : 0;
    const isUnassigned = assignment?.targetKind === 'unassigned';
    if (
      (!isUnassigned && (assignment?.targetKind !== 'variant' || !skuCode || skuCodes.has(skuCode))) ||
      (isUnassigned && skuCode) ||
      !Number.isInteger(imageNumber) ||
      imageNumber < 1 ||
      imageNumber > 869 ||
      imageNumbers.has(imageNumber)
    ) {
      throw new Error('POPD_E869_ARCHIVE_ASSIGNMENT_INVALID');
    }
    if (isUnassigned) unassignedImages += 1;
    else skuCodes.add(skuCode);
    imageNumbers.add(imageNumber);
  }
  if (
    Number(payload?.totalImages) !== 869 ||
    Number(payload?.linkedImages) !== skuCodes.size ||
    Number(payload?.uniqueSkusLinked) !== skuCodes.size ||
    Number(payload?.variantSkusLinked) !== skuCodes.size ||
    assignments.length !== 869 ||
    skuCodes.size + unassignedImages !== 869 ||
    unassignedImages > 1 ||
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
    unassignedImages,
  };
}

export const PILLOW_BLOCK_OVERRIDE_SOURCE = Object.freeze({
  path: 'deliverables/catalog-overrides/pillow-block-base-family.json',
  maxBytes: 32 * 1024,
  url: `https://raw.githubusercontent.com/javanwebi/POPD/${POPD_COMMIT}/deliverables/catalog-overrides/pillow-block-base-family.json`,
});

export function applyPillowBlockFamilyOverride(engineered, e869, override) {
  if (Number(override?.schemaVersion) !== 1) throw new Error('POPD_PILLOW_OVERRIDE_SCHEMA_INVALID');
  const target = engineered.products?.find(product => product.code === override.targetFamilyCode);
  const source = engineered.products?.find(product => product.code === override.sourceFamilyCode);
  if (!target || !source) throw new Error('POPD_PILLOW_OVERRIDE_FAMILY_NOT_FOUND');

  const skuCode = String(override.skuCodeToMove || '').trim();
  const sourceVariant = source.variants?.find(variant => String(variant.code) === skuCode);
  if (!skuCode || !sourceVariant || target.variants?.some(variant => String(variant.code) === skuCode)) {
    throw new Error('POPD_PILLOW_OVERRIDE_SKU_OWNERSHIP_INVALID');
  }
  const familyImageUrl = String(override.familyImageToRemove || '');
  if (!familyImageUrl || !target.galleryImages?.some(image =>
    image.scope === 'family' && image.url === familyImageUrl && image.identityVerified === true
  )) {
    throw new Error('POPD_PILLOW_OVERRIDE_FAMILY_IMAGE_NOT_FOUND');
  }

  const movedVariant = {
    ...sourceVariant,
    name: override.skuNames?.[skuCode] || sourceVariant.name,
    size: override.dimensions?.[skuCode] || sourceVariant.size,
    model: override.profile || sourceVariant.model,
    active: true,
    images: [],
    technicalSpecs: [
      { key: 'گام', value: 'NOT_APPLICABLE میلی‌متر' },
      { key: 'سایز کاتالوگ', value: override.dimensions?.[skuCode] || sourceVariant.size || '' },
      { key: 'پروفیل / سری', value: override.profile || '' },
      { key: 'واحد', value: 'عدد' },
    ],
  };
  target.variants.push(movedVariant);
  target.variants.sort((left, right) => Number(left.code) - Number(right.code));
  for (const variant of target.variants) {
    if (override.skuNames?.[variant.code]) variant.name = override.skuNames[variant.code];
    if (override.dimensions?.[variant.code]) variant.size = override.dimensions[variant.code];
  }

  target.name = override.newFamilyName;
  target.subcategory = override.leafName || override.newFamilyName;
  target.submenu = override.submenuName || target.submenu;
  target.description = `${override.newFamilyName} — فولاد و متریال استاندارد صنعتی (Standard Industrial Grade) (PILLOW_BLOCK_BASE_PLATE) · استاندارد INDUSTRIAL_SPEC · شامل ${target.variants.length} کد فنی`;
  target.hasCatalogueImage = false;
  target.images = [];
  target.image = '';
  target.galleryImages = target.galleryImages.filter(image => image.url !== familyImageUrl);
  delete target.imageScope;
  target.tags = [...new Set([
    ...(Array.isArray(target.tags) ? target.tags : []),
    override.newFamilyName,
    'کفی یاتاقان',
    'کفی یاتاقان صنعتی',
    '1056',
    '1056/1',
    'یاتاقان و متعلقات',
    'انواع یاتاقان',
    override.profile,
  ].filter(Boolean))];
  const productKind = target.technicalSpecs?.find(spec => spec.key === 'نوع فنی محصول');
  if (productKind) productKind.value = override.newFamilyName;
  target.resolvedAssignment = {
    ...(target.resolvedAssignment || {}),
    submenuName: override.submenuName || 'انواع یاتاقان',
    leafName: override.leafName || override.newFamilyName,
  };
  target.legacyFamilyCodes = [...new Set([...(target.legacyFamilyCodes || []), 'FAM-10042'])];

  source.variants = source.variants.filter(variant => String(variant.code) !== skuCode);
  source.galleryImages = (source.galleryImages || []).filter(image => String(image.variantCode || '') !== skuCode);
  source.images = [];
  source.image = '';
  source.hasCatalogueImage = false;
  source.imageScope = 'sku-verified';
  source.description = String(source.description || '').replace(
    /شامل \\d+ کد فنی/,
    `شامل ${source.variants.filter(variant => variant.active !== false).length} کد فنی`,
  );

  const alias = engineered.aliases?.find(entry =>
    Array.isArray(entry) && String(entry[0]).toLowerCase() === skuCode.toLowerCase()
  );
  if (!alias) throw new Error('POPD_PILLOW_OVERRIDE_SKU_ALIAS_NOT_FOUND');
  alias[1] = { ...(alias[1] || {}), newFamilyCode: target.code };

  const imageUrl = String(override.unassignImage?.url || '');
  const imageAssignments = (e869.assignments || []).filter(assignment =>
    String(assignment.skuCode || '') === skuCode && String(assignment.url || '') === imageUrl
  );
  if (!imageUrl || imageAssignments.length !== 1) {
    throw new Error('POPD_PILLOW_OVERRIDE_IMAGE_ASSIGNMENT_NOT_FOUND');
  }
  const imageAssignment = imageAssignments[0];
  imageAssignment.targetKind = 'unassigned';
  imageAssignment.skuCode = null;
  imageAssignment.skuName = null;
  imageAssignment.familyCode = null;
  imageAssignment.familyName = null;
  imageAssignment.categorySlug = null;
  imageAssignment.score = 0;
  imageAssignment.matchReasons = ['identityMismatch:visual-product-type'];
  imageAssignment.noteFa = 'تصویر با کفی کامل یاتاقان تطابق بصری ندارد؛ تا دریافت تصویر دقیق بدون انتساب نگه داشته شود.';

  e869.linkedImages = Number(e869.linkedImages) - 1;
  e869.uniqueSkusLinked = Number(e869.uniqueSkusLinked) - 1;
  e869.variantSkusLinked = Number(e869.variantSkusLinked) - 1;
  const categorySlug = String(override.categorySlug || '');
  if (categorySlug && Number(e869.byCategorySlug?.[categorySlug]) > 0) {
    e869.byCategorySlug[categorySlug] = Number(e869.byCategorySlug[categorySlug]) - 1;
  }
  const excluded = (e869.assignments || []).find(assignment =>
    String(assignment.url || '') === String(override.excludedImageReference?.url || '')
  );
  if (!excluded || String(excluded.skuCode || '') !== String(override.excludedImageReference?.currentSkuCode || '')) {
    throw new Error('POPD_PILLOW_OVERRIDE_EXCLUDED_IMAGE_REFERENCE_MISMATCH');
  }

  return {
    movedSkuCode: skuCode,
    targetFamilyCode: target.code,
    targetFamilyVariantCount: target.variants.length,
    unassignedImageUrl: imageUrl,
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
  for (const record of records) {
    record.raw = JSON.stringify(record.payload);
    record.sha256 = createHash('sha256').update(record.raw, 'utf8').digest('hex');
    record.validation = SOURCES.find(source => source.sourcePath === record.sourcePath).validate(record.payload);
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
      record.validation = SOURCES.find(source => source.sourcePath === record.sourcePath).validate(verified.rows[0].payload);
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
      'e869Unassigned=' + records[1].validation.unassignedImages,
      'catalogOverride=' + JSON.stringify(appliedOverride),
      'target=' + JSON.stringify(target),
    );
    return { inserted, target, records: records.map(({ sourcePath, sha256, validation }) => ({ sourcePath, sha256, validation })) };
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
