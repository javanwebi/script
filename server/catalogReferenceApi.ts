import type { Express, Request, Response } from 'express';
import { database, databaseEnabled } from './db/connection';
import { APPROVED_MENU_CATEGORIES, APPROVED_MENU_GROUPS } from '../src/data/popdApprovedMenu.ts';
import type { Category, Product, ProductGalleryImage, ProductVariant } from '../src/types';
import { canShareNonBeltFamilyPhoto } from '../src/utils/nonBeltFamilyDisplay';

const ENGINEERED_SOURCE_PATH = 'github/javanwebi/POPD/server/data/engineeredCatalog.json';
const E869_SOURCE_PATH = 'github/javanwebi/POPD/deliverables/catalog-869-audit/e869_linked_catalog.json';
const CACHE_TTL_MS = 45_000;
const CATEGORY_STALE_SNAPSHOT_TTL_MS = 90_000;

const SKU_DISPLAY_NAME_OVERRIDES: Readonly<Record<string, string>> = Object.freeze({
  '10042': 'کفی کامل یاتاقان',
  '37180': 'کفی کامل یاتاقان',
  '40078': 'کفی کامل یاتاقان',
  '33005': 'ریل راهنما زیر تسمه c',
  '10812': 'ریل راهنما زیر تسمه c',
  '32760': 'گاید نگهدارنده ریل تفلونی',
  '36873': 'گاید نگهدارنده ریل تفلونی',
  '44625': 'گاید نگهدارنده ریل تفلونی',
  '38351': 'پروفیل آلومینیوم راهنمای تسمه c',
  '39487': 'پروفیل آلومینیوم راهنمای تسمه c',
  '32877': 'پروفیل آلومینیوم راهنمای تسمه B',
  '35510': 'گاید شیارداری آلومینیوم',
  '36431': 'ریل آلومینیوم زیر تسمه B',
  '34411': 'ریل آلومینیوم زیر تسمه B',
  '1052/13': 'ریل آلومینیوم زیر تسمه B',
  '32590': 'لاستیک اینگوپ 3 پره',
  '314/1': 'لاستیک اینگوپ 3 پره',
  '32142': 'پایه نگهدارنده رولر',
  '32633': 'پایه کاشی جمع کن',
  '35461': 'پایه ریگلاژی میز متحرک',
  '35274': 'پایه ریگلاژی میز ثابت',
  '39591': 'کاپ رول گردان کوره',
  '42396': 'سر ریلی مخصوص پروفیل آلومینیوم',
  '39585': 'سر ریلی مخصوص پروفیل آلومینیوم',
  '36276': 'ضربه گیر فلزی',
  '39121': 'ضربه گیر فلزی',
  '33154': 'چرخ بدون بلبرینگ پلی یورتان',
  '34724': 'چرخ پلی یورتان',
});
const exactSkuDisplayName = (...codes: unknown[]) => {
  for (const code of codes) {
    const key = normalizeCode(code);
    if (SKU_DISPLAY_NAME_OVERRIDES[key]) return SKU_DISPLAY_NAME_OVERRIDES[key];
  }
  return undefined;
};

type AliasRecord = { newFamilyCode?: string; directSkuCode?: string };
type ReferenceDirectSku = {
  skuCode: string;
  name: string;
  categorySlug: string;
  categoryName: string;
  submenu: string;
  subcategory: string;
  brand: string;
  imageUrl: string | null;
  technicalSpecs: unknown[];
  priceSnapshot: Record<string, unknown>;
  sourceFamilyCode: string | null;
  vitrinCode: string | null;
  active: boolean;
};
export type ReferenceVisionImageManifestEntry = {
  fileName: string;
  label: string;
  targetKind: 'variant' | 'family' | 'unassigned';
};
type NavigationGroup = {
  id: string;
  title: string;
  iconKey?: string;
  imageUrl: string | null;
  categorySlugs: string[];
  sortOrder: number;
  active: boolean;
};
type Snapshot = {
  loadedAt: number;
  products: Product[];
  directSkus: ReferenceDirectSku[];
  categories: Category[];
  groups: NavigationGroup[];
  productByCode: Map<string, Product>;
  productByVariantCode: Map<string, Product>;
  aliasMap: Map<string, AliasRecord>;
  assignmentsByFamily: Map<string, { categorySlug: string; submenuName: string; leafName: string | null; method?: string }>;
  directSkuAssignments: Array<{ categorySlug: string; submenuName: string | null; leafName: string | null }>;
  sourceSha256: string | null;
  e869SourceSha256: string | null;
  linkedE869ImageCount: number;
  e869ImageManifest: ReferenceVisionImageManifestEntry[];
  importedAt: string | null;
  generatedAt: string | null;
  familyCount: number;
  skuCount: number;
  quarantinedSkuCount: number;
  rawDirectSkuCount: number;
  standaloneDirectSkuRows: number;
  verifiedFamilyImageCount: number;
  verifiedVariantImageCount: number;
};

let snapshotCache: Snapshot | null = null;
let snapshotInFlight: Promise<Snapshot> | null = null;

function normalizeCode(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

function asArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed as T[] : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toman(amount: unknown, currency: unknown): number {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return String(currency || '').toUpperCase() === 'IRR' ? Math.round(numeric / 10) : Math.round(numeric);
}

function isLegacyCatalogEUrl(url: string): boolean {
  return /\/storage\/products\/(catalog|thumbs)\/e\(\d+\)\.(png|webp)/i.test(url);
}

function isAuditedBeltProduct(product: Product): boolean {
  const slug = product.resolvedAssignment?.categorySlug || product.categorySlug;
  const audited = new Set(['excel-v2-1-1', 'excel-v2-1-2', 'excel-v2-1-3', 'excel-v2-1-5']);
  if (audited.has(slug)) return true;
  if (slug === 'excel-v2-1-4') {
    const identityText = String(product.name || '') + ' ' + String(product.resolvedAssignment?.submenuName || '');
    return !/دستگاه|قیچی|هویه|گیره/.test(identityText);
  }
  return false;
}

function makeGalleryImage(row: any): ProductGalleryImage {
  return {
    id: String(row.id),
    url: String(row.url || ''),
    fileName: String(row.file_name || ''),
    scope: row.scope === 'variant' ? 'variant' : 'family',
    familyCode: row.family_code ? String(row.family_code) : undefined,
    variantCode: row.variant_code ? String(row.variant_code) : undefined,
    identityVerified: row.identity_verified === true,
    title: String(row.title || ''),
    order: Number(row.sort_order) || 0,
  };
}

/**
 * The canonical e869 map binds each photo to one exact SKU. Expose those same
 * verified assignments as SKU-scoped gallery rows on product detail responses;
 * family artwork remains sourced only from the independently verified family
 * gallery rows above.
 */
export function materializeReferenceVariantGalleryRows(product: Product): ProductGalleryImage[] {
  const galleryImages = Array.isArray(product.galleryImages) ? [...product.galleryImages] : [];
  for (const variant of product.variants || []) {
    const variantCode = String(variant.code || '').trim();
    if (!variantCode) continue;
    for (const rawUrl of variant.images || []) {
      const url = String(rawUrl || '').trim();
      if (!url) continue;
      const exists = galleryImages.some((image) =>
        image.scope === 'variant' &&
        image.identityVerified === true &&
        String(image.familyCode || '') === String(product.code || '') &&
        String(image.variantCode || '') === variantCode &&
        String(image.url || '') === url,
      );
      if (exists) continue;
      galleryImages.push({
        id: 'e869-variant-' + encodeURIComponent(String(product.code || '')) + '-' +
          encodeURIComponent(variantCode) + '-' + encodeURIComponent(url),
        url,
        fileName: url.split('/').pop() || '',
        scope: 'variant',
        familyCode: String(product.code || ''),
        variantCode,
        identityVerified: true,
        title: 'تصویر اختصاصی SKU ' + variantCode,
        order: galleryImages.length,
      });
    }
  }
  return galleryImages;
}

async function loadSnapshot(): Promise<Snapshot> {
  if (!databaseEnabled()) throw new Error('PostgreSQL catalog backend is not enabled');

  const db = database();
  const [archiveRes, e869Res, groupRes, categoryRes, commercialRes, galleryRes] = await Promise.all([
    db.query(
      'select payload, sha256, imported_at from app_private.source_archives where source_path = $1 order by imported_at desc limit 1',
      [ENGINEERED_SOURCE_PATH],
    ),
    db.query(
      'select payload, sha256, imported_at from app_private.source_archives where source_path = $1 order by imported_at desc limit 1',
      [E869_SOURCE_PATH],
    ),
    db.query(
      'select id, title, icon_key as "iconKey", image_url as "imageUrl", category_slugs as "categorySlugs", sort_order as "sortOrder", is_active as active from public.catalog_navigation_groups where is_active = true order by sort_order, id',
    ),
    db.query(
      'select id, slug, name, icon, image_url as image, description, sort_order as "sortOrder", is_active as active, metadata from public.catalog_categories where is_active = true order by sort_order, name',
    ),
    db.query(
      'select variant_code, price, base_price, retail_price, wholesale_price, dealer_price, stock, stock_reserved, stock_known, inquiry_only, currency from public.variant_commercial_specs',
    ),
    db.query(
      `select
        gi.id,
        gi.family_code,
        gi.variant_code,
        gi.file_name,
        gi.url,
        gi.scope,
        gi.title,
        gi.sort_order,
        gi.identity_verified
      from public.catalog_gallery_images gi
      inner join public.catalog_image_audits ia
        on lower(ia.image_url) = lower(gi.url)
      where gi.scope = 'family-example'
        and gi.identity_verified = true
        and ia.review_status = 'approved'
        and ia.identity_status = 'verified'
        and ia.sku_verified = false
        and upper(ia.family_code) = upper(gi.family_code)
      order by gi.sort_order, gi.id`,
    ),
  ]);

  const archive = archiveRes.rows[0];
  if (!archive) throw new Error('The POPD engineered catalog archive is missing from app_private.source_archives');
  const payload = typeof archive.payload === 'string' ? JSON.parse(archive.payload) : archive.payload;
  if (!payload || !Array.isArray(payload.products)) throw new Error('The POPD engineered catalog archive has an invalid payload');

  const e869Archive = e869Res.rows[0];
  if (!e869Archive) throw new Error('The POPD e869 linked SKU image archive is missing from app_private.source_archives');
  const e869Payload = typeof e869Archive.payload === 'string' ? JSON.parse(e869Archive.payload) : e869Archive.payload;
  const e869Assignments = asArray<any>(e869Payload?.assignments);
  const e869ImageBySku = new Map<string, string>();
  const e869FamilyImageByUrl = new Map<string, string>();
  const e869ImageUrls = new Set<string>();
  const e869ImageManifest: ReferenceVisionImageManifestEntry[] = [];
  let unassignedE869ImageCount = 0;
  for (const assignment of e869Assignments) {
    const targetKind = String(assignment?.targetKind || '');
    const skuCode = normalizeCode(assignment?.skuCode);
    const familyCode = normalizeCode(assignment?.familyCode);
    const imageUrl = String(assignment?.url || '').trim();
    const imageNumberMatch = imageUrl.match(/^\/storage\/products\/catalog\/e\((\d+)\)\.png$/i);
    const imageNumber = imageNumberMatch ? Number(imageNumberMatch[1]) : 0;
    const fileName = imageNumber ? `e(${imageNumber}).png` : '';
    if (assignment?.fileName && String(assignment.fileName) !== fileName) {
      throw new Error('The POPD e869 image filename does not match its canonical URL: ' + String(assignment.fileName));
    }
    const isFamily = targetKind === 'family';
    const isUnassigned = targetKind === 'unassigned';
    if (
      (targetKind === 'variant' && !skuCode) ||
      (isFamily && (skuCode || !familyCode)) ||
      (isUnassigned && (skuCode || familyCode)) ||
      !['variant', 'family', 'unassigned'].includes(targetKind) ||
      !Number.isInteger(imageNumber) ||
      imageNumber < 1 ||
      imageNumber > 869
    ) {
      throw new Error('The POPD e869 image mapping contains an invalid SKU, family, or image URL');
    }
    const imageUrlKey = normalizeCode(imageUrl);
    if (
      e869ImageUrls.has(imageUrlKey) ||
      (targetKind === 'variant' && e869ImageBySku.has(skuCode)) ||
      (isFamily && e869FamilyImageByUrl.has(imageUrlKey))
    ) {
      throw new Error('The POPD e869 image mapping contains a duplicate owner or image URL: ' + (skuCode || familyCode || imageUrl));
    }
    e869ImageUrls.add(imageUrlKey);
    e869ImageManifest.push({
      fileName,
      label: String(assignment?.titleFa || assignment?.skuName || assignment?.familyName || fileName).trim().slice(0, 180) || fileName,
      targetKind: targetKind as ReferenceVisionImageManifestEntry['targetKind'],
    });
    if (isFamily) {
      e869FamilyImageByUrl.set(imageUrlKey, familyCode);
    } else if (isUnassigned) {
      unassignedE869ImageCount += 1;
    } else {
      e869ImageBySku.set(skuCode, imageUrl);
    }
  }
  const linkedE869Images = e869ImageBySku.size + e869FamilyImageByUrl.size;
  const manifestIds = new Set(e869ImageManifest.map(row => row.fileName));
  if (e869ImageManifest.length !== 869 || manifestIds.size !== 869 ||
      Array.from({length: 869}, (_, index) => `e(${index + 1}).png`).some(name => !manifestIds.has(name))) {
    throw new Error('The POPD e869 image manifest must contain every unique image from e(1).png to e(869).png');
  }
  e869ImageManifest.sort((a, b) => Number(a.fileName.replace(/\D/g, '')) - Number(b.fileName.replace(/\D/g, '')));
  if (
    Number(e869Payload?.totalImages) !== 869 ||
    Number(e869Payload?.linkedImages) !== linkedE869Images ||
    Number(e869Payload?.uniqueSkusLinked) !== e869ImageBySku.size ||
    Number(e869Payload?.variantSkusLinked) !== e869ImageBySku.size ||
    Number(e869Payload?.familyImagesLinked) !== e869FamilyImageByUrl.size ||
    Number(e869Payload?.unassignedImages) !== unassignedE869ImageCount ||
    e869Assignments.length !== 869 ||
    e869ImageUrls.size !== 869 ||
    linkedE869Images + unassignedE869ImageCount !== 869
  ) {
    throw new Error('The POPD e869 linked image mapping failed its 869-image ownership integrity check');
  }

  const fallbackCategories = APPROVED_MENU_CATEGORIES as unknown as Category[];
  const fallbackGroups = APPROVED_MENU_GROUPS as unknown as NavigationGroup[];
  const fallbackCategoriesBySlug = new Map(fallbackCategories.map((category) => [normalizeCode(category.slug), category]));
  const categoryRowsBySlug = new Map(categoryRes.rows.map((row: any) => [normalizeCode(row.slug), row]));
  const groupRowsById = new Map(groupRes.rows.map((row: any) => [String(row.id), row]));

  // The pinned POPD hierarchy is the sole authority for this reference API.
  // Legacy SCRIPT categories may remain active for historical product/order routes,
  // but they must not leak into the 40-category POPD navigation tree.
  const approvedCategorySlugs = fallbackCategories.map((category) => normalizeCode(category.slug)).filter(Boolean);
  const categorySlugs = new Set(approvedCategorySlugs);
  const groupedCategorySlugs = fallbackGroups.flatMap((group) => group.categorySlugs.map(normalizeCode));
  const groupedCategorySet = new Set(groupedCategorySlugs);
  const ungroupedApprovedCategories = approvedCategorySlugs.filter((slug) => !groupedCategorySet.has(slug));
  const unknownGroupCategories = groupedCategorySlugs.filter((slug) => !categorySlugs.has(slug));
  const duplicateGroupCategorySlugs = groupedCategorySlugs.filter((slug, index) => groupedCategorySlugs.indexOf(slug) !== index);
  if (
    fallbackCategories.length !== 40 ||
    fallbackGroups.length !== 14 ||
    groupedCategorySet.size !== 40 ||
    ungroupedApprovedCategories.length ||
    unknownGroupCategories.length ||
    duplicateGroupCategorySlugs.length
  ) {
    throw new Error('Pinned POPD menu taxonomy must contain exactly 40 categories across 14 unique groups');
  }

  const missingApprovedCategories = approvedCategorySlugs.filter((slug) => !categoryRowsBySlug.has(slug));
  if (categoryRes.rows.length && missingApprovedCategories.length) {
    throw new Error('Supabase is missing approved POPD categories: ' + JSON.stringify(missingApprovedCategories));
  }
  const missingApprovedGroups = fallbackGroups.filter((group) => !groupRowsById.has(group.id)).map((group) => group.id);
  if (groupRes.rows.length && missingApprovedGroups.length) {
    throw new Error('Supabase is missing approved POPD navigation groups: ' + JSON.stringify(missingApprovedGroups));
  }

  const productByCode = new Map<string, Product>();
  const productByVariantCode = new Map<string, Product>();
  const assignmentsByFamily = new Map<string, { categorySlug: string; submenuName: string; leafName: string | null; method?: string }>();
  const menuStats = new Map<string, { familyCount: number; skuCount: number }>();
  const skuCodes = new Set<string>();
  const products = payload.products as Product[];

  // resolvedAssignment is the page-level authority. catalog_targets.json is a prior audit projection
  // and differs for some SKUs after canonical family reclassification.
  for (const product of products) {
    const assignment = product.resolvedAssignment;
    const slug = normalizeCode(assignment?.categorySlug);
    if (!assignment || !product.code || !slug || !categorySlugs.has(slug)) {
      throw new Error('A canonical POPD family is missing a valid resolved category assignment: ' + String(product.code || 'unknown'));
    }
    product.categorySlug = slug;
    const category = fallbackCategoriesBySlug.get(slug) || categoryRowsBySlug.get(slug);
    if (category?.name) product.categoryName = String(category.name);
    product.submenu = assignment.submenuName || product.submenu;
    product.subcategory = assignment.leafName || product.subcategory;
    assignmentsByFamily.set(product.code, {
      categorySlug: slug,
      submenuName: assignment.submenuName || '',
      leafName: assignment.leafName || null,
      method: assignment.method || 'engineering_audited',
    });

    productByCode.set(normalizeCode(product.code), product);
    for (const variant of product.variants || []) {
      const code = normalizeCode(variant.code);
      if (!code) throw new Error('A canonical POPD variant has an empty code in family ' + product.code);
      if (skuCodes.has(code)) throw new Error('Duplicate SKU code in engineered POPD catalog: ' + code);
      skuCodes.add(code);
      productByVariantCode.set(code, product);
    }
    const stats = menuStats.get(slug) || { familyCount: 0, skuCount: 0 };
    stats.familyCount += 1;
    stats.skuCount += product.variants?.length || 0;
    menuStats.set(slug, stats);
  }

  const missingActiveE869Skus = Array.from(e869ImageBySku.keys()).filter((code) => !productByVariantCode.has(code));
  if (missingActiveE869Skus.length) {
    throw new Error('The POPD e869 image map contains SKUs missing from the active catalogue: ' + missingActiveE869Skus.slice(0, 20).join(', '));
  }

  const expectedSkuCount = Number(payload.stats?.validSkus || 0);
  if (expectedSkuCount && skuCodes.size !== expectedSkuCount) {
    throw new Error('Engineered POPD SKU integrity check failed: expected ' + expectedSkuCount + ', found ' + skuCodes.size);
  }
  const sourceSkuCount = Number(payload.stats?.sourceSkus || 0);
  const quarantinedSkuCount = Number(payload.stats?.quarantinedSkus || 0);
  const ownerAddedSkuCount = Number(payload.stats?.ownerAddedSkus || 0);
  if (sourceSkuCount && skuCodes.size + quarantinedSkuCount !== sourceSkuCount + ownerAddedSkuCount) {
    throw new Error('Engineered POPD source/quarantine/owner-addition totals do not reconcile');
  }

  const aliases = new Map<string, AliasRecord>();
  for (const entry of asArray<any>(payload.aliases)) {
    if (Array.isArray(entry) && entry.length >= 2) aliases.set(normalizeCode(entry[0]), entry[1] || {});
  }

  const commercialByVariant = new Map<string, {
    prices: { base: number; retail: number; wholesale: number; dealer: number };
    price: number;
    stock: number;
    stockKnown: boolean;
    inquiryOnly: boolean;
  }>();
  for (const row of commercialRes.rows) {
    const code = normalizeCode(row.variant_code);
    if (!code) continue;
    const retail = toman(row.retail_price || row.price, row.currency);
    commercialByVariant.set(code, {
      prices: {
        base: toman(row.base_price, row.currency),
        retail,
        wholesale: toman(row.wholesale_price, row.currency),
        dealer: toman(row.dealer_price, row.currency),
      },
      price: retail,
      stock: Math.max(0, Number(row.stock || 0) - Number(row.stock_reserved || 0)),
      stockKnown: row.stock_known === true,
      inquiryOnly: row.inquiry_only !== false,
    });
  }

  // Legacy family aliases are part of the pinned POPD engineered archive.
  // Do not make the reference API depend on a separately provisioned legacy SQL
  // projection: production databases may not carry catalog_family_aliases, while
  // the archive is already the canonical source for both family ownership and
  // its historical codes.
  const legacyCodesByCanonical = new Map<string, string[]>();
  for (const [legacyCode, alias] of aliases) {
    const oldCode = normalizeCode(legacyCode);
    const newCode = normalizeCode(alias.newFamilyCode);
    if (!oldCode || !newCode) continue;
    legacyCodesByCanonical.set(newCode, [
      ...(legacyCodesByCanonical.get(newCode) || []),
      oldCode,
    ]);
  }

  const galleryByFamily = new Map<string, ProductGalleryImage[]>();
  for (const row of galleryRes.rows) {
    const entry = makeGalleryImage(row);
    if (!entry.url || !row.family_code) continue;
    const key = normalizeCode(row.family_code);
    galleryByFamily.set(key, [...(galleryByFamily.get(key) || []), entry]);
  }

  // Build a canonical ownership map for family images. A URL shared by two
  // different canonical families is ambiguous and must not appear on either.
  const canonicalFamilyByCode = new Map<string, string>();
  for (const product of products) {
    const canonicalCode = normalizeCode(product.code);
    if (!canonicalCode) continue;
    canonicalFamilyByCode.set(canonicalCode, canonicalCode);
    for (const legacyCode of product.legacyFamilyCodes || []) {
      const legacyKey = normalizeCode(legacyCode);
      if (legacyKey) canonicalFamilyByCode.set(legacyKey, canonicalCode);
    }
  }
  for (const [canonicalCode, legacyCodes] of legacyCodesByCanonical) {
    for (const legacyCode of legacyCodes) {
      canonicalFamilyByCode.set(legacyCode, canonicalCode);
    }
  }

  const familyImageOwnersByUrl = new Map<string, Set<string>>();
  const addFamilyImageOwner = (url: unknown, familyCode: unknown, canonicalOverride?: string) => {
    const urlKey = normalizeCode(url);
    const familyKey = normalizeCode(familyCode);
    const canonicalCode = canonicalOverride || canonicalFamilyByCode.get(familyKey);
    if (!urlKey || !canonicalCode) return;
    const owners = familyImageOwnersByUrl.get(urlKey) || new Set<string>();
    owners.add(canonicalCode);
    familyImageOwnersByUrl.set(urlKey, owners);
  };

  // e869 URLs are exclusive to their explicit owner. Only the owner-confirmed
  // family assignment may be shown as family artwork; all other e869 URLs stay SKU-only.
  for (const row of galleryRes.rows) {
    const urlKey = normalizeCode(row.url);
    const familyKey = normalizeCode(row.family_code);
    const explicitE869FamilyOwner = e869FamilyImageByUrl.get(urlKey);
    if (
      row.scope === 'family-example' &&
      row.identity_verified === true &&
      (!e869ImageUrls.has(urlKey) || explicitE869FamilyOwner === familyKey)
    ) {
      addFamilyImageOwner(row.url, row.family_code);
    }
  }
  for (const product of products) {
    for (const image of product.galleryImages || []) {
      const urlKey = normalizeCode(image.url);
      const explicitE869FamilyOwner = e869FamilyImageByUrl.get(urlKey);
      if (
        image.scope === 'family' &&
        image.identityVerified === true &&
        Boolean(image.url) &&
        (!isLegacyCatalogEUrl(image.url) || explicitE869FamilyOwner === normalizeCode(product.code))
      ) {
        addFamilyImageOwner(image.url, product.code, normalizeCode(product.code));
      }
    }
  }

  const isUniqueFamilyImageFor = (image: ProductGalleryImage, canonicalCode: string) => {
    const owners = familyImageOwnersByUrl.get(normalizeCode(image.url));
    return Boolean(owners && owners.size === 1 && owners.has(canonicalCode));
  };

  for (const product of products) {
    const isBelt = isAuditedBeltProduct(product);
    const canonicalCode = normalizeCode(product.code);
    const matchedGallery: ProductGalleryImage[] = (product.galleryImages || []).filter(
      (image) =>
        !isBelt &&
        image.scope === 'family' &&
        image.identityVerified === true &&
        Boolean(image.url) &&
        (!isLegacyCatalogEUrl(image.url) || e869FamilyImageByUrl.get(normalizeCode(image.url)) === canonicalCode) &&
        isUniqueFamilyImageFor(image, canonicalCode),
    );
    const seenUrls = new Set(matchedGallery.map((image) => image.url));

    const attachGallery = (items?: ProductGalleryImage[]) => {
      for (const image of items || []) {
        if (!image.url || seenUrls.has(image.url)) continue;
        if (!image.identityVerified) continue;
        const imageUrlKey = normalizeCode(image.url);
        if (
          e869ImageUrls.has(imageUrlKey) &&
          e869FamilyImageByUrl.get(imageUrlKey) !== canonicalCode
        ) continue;
        if (image.scope === 'family' && !isUniqueFamilyImageFor(image, canonicalCode)) continue;
        seenUrls.add(image.url);
        matchedGallery.push(image);
      }
    };

    // Family image rows are keyed by their legacy family code. Look up those codes
    // directly; translating old -> new before the lookup loses the original row.
    const familyCandidates = new Set([
      normalizeCode(product.code),
      ...(product.legacyFamilyCodes || []).map(normalizeCode),
      ...(legacyCodesByCanonical.get(normalizeCode(product.code)) || []),
    ].filter(Boolean));
    for (const candidate of familyCandidates) {
      attachGallery(galleryByFamily.get(candidate));
    }

    const updatedVariants = (product.variants || []).map((variant) => {
      const variantKey = normalizeCode(variant.code);
      const commercial = commercialByVariant.get(variantKey);
      // POPD's e869 linked catalog is the authoritative one-to-one SKU image map.
      // Match only by the exact SKU code; a missing mapping intentionally remains image-free.
      const e869Image = e869ImageBySku.get(variantKey);
      const images = e869Image ? [e869Image] : [];
      return {
        ...variant,
        ...(exactSkuDisplayName(variant.code, variant.accountingCode)
          ? { name: exactSkuDisplayName(variant.code, variant.accountingCode) }
          : {}),
        ...(commercial ? {
          prices: commercial.prices,
          price: commercial.price,
          stock: commercial.stock,
          stockKnown: commercial.stockKnown,
          inquiryOnly: commercial.inquiryOnly,
        } : {}),
        images,
      } as ProductVariant;
    });

    // Never promote raw archive image fields to family artwork: the archive's
    // first image can be a variant/SKU image. Family artwork comes only from
    // identity-verified family-scope gallery rows.
    const familyImages = Array.from(new Set(
      matchedGallery
        .filter((image) => image.scope === 'family' && image.identityVerified === true && Boolean(image.url))
        .map((image) => image.url),
    ));
    const isBeltFamily = isAuditedBeltProduct(product);
    const skuPreviewImage = updatedVariants.find(variant =>
      variant.active !== false && variant.images?.some(Boolean),
    )?.images?.find(Boolean) || '';
    const displayImages = isBeltFamily || familyImages.length
      ? familyImages
      : skuPreviewImage ? [skuPreviewImage] : [];
    product.variants = updatedVariants;
    product.images = displayImages;
    product.image = displayImages[0] || '';
    product.imageScope = displayImages.length
      ? (familyImages.length ? 'family-example' : 'sku-verified')
      : undefined;
    product.hasCatalogueImage = displayImages.length > 0;
    product.galleryImages = materializeReferenceVariantGalleryRows({
      ...product,
      variants: updatedVariants,
      galleryImages: matchedGallery,
    });
    if (updatedVariants.length > 0) {
      product.prices = updatedVariants[0].prices || product.prices || { base: 0, retail: 0, wholesale: 0, dealer: 0 };
      product.stock = updatedVariants.reduce((sum, variant) => sum + (variant.stock || 0), 0);
      product.stockKnown = updatedVariants.every((variant) => variant.stockKnown === true);
      product.inquiryOnly = updatedVariants.every((variant) => variant.inquiryOnly !== false);
    }
  }

  // Independent SKUs must come from the pinned POPD archive, never from the
  // legacy catalog_direct_skus projection. That table contains family-variant
  // duplicates and stale/quarantined rows which can create phantom subcategories.
  const directSkuCodes = new Set<string>();
  const directSkus: ReferenceDirectSku[] = asArray<any>(payload.directSkus)
    .filter((row) => row && row.active !== false && row.is_active !== false)
    .map((row: any) => {
      const assignment = row.resolvedAssignment || row.assignment || row;
      const skuCode = String(row.skuCode || row.sku_code || row.code || '').trim();
      const codeKey = normalizeCode(skuCode);
      const categorySlug = normalizeCode(
        assignment.categorySlug || assignment.category_slug || row.categorySlug || row.category_slug,
      );
      if (!codeKey || !categorySlug || !categorySlugs.has(categorySlug)) {
        throw new Error('A POPD standalone SKU is missing its code or valid category assignment');
      }
      if (productByVariantCode.has(codeKey)) {
        throw new Error('A POPD standalone SKU duplicates a family variant: ' + skuCode);
      }
      if (directSkuCodes.has(codeKey)) {
        throw new Error('Duplicate standalone SKU code in POPD archive: ' + skuCode);
      }
      directSkuCodes.add(codeKey);
      const category = fallbackCategoriesBySlug.get(categorySlug) || categoryRowsBySlug.get(categorySlug);
      const rawImage = String(row.imageUrl || row.image_url || '').trim();
      const verifiedImage = e869ImageBySku.get(codeKey) ||
        (row.identityVerified === true || row.identity_verified === true ? rawImage : '');
      const technicalSpecs = Array.isArray(row.technicalSpecs)
        ? row.technicalSpecs
        : Array.isArray(row.technical_specs) ? row.technical_specs : [];
      return {
        skuCode,
        name: exactSkuDisplayName(skuCode, row.accountingCode, row.accounting_code) ||
          String(row.name || row.title || skuCode),
        categorySlug,
        categoryName: String(category?.name || row.categoryName || row.category_name || ''),
        submenu: String(assignment.submenuName || assignment.submenu_name || row.submenu || '').trim(),
        subcategory: String(assignment.leafName || assignment.leaf_name || row.subcategory || '').trim(),
        brand: String(row.brand || ''),
        imageUrl: verifiedImage || null,
        technicalSpecs,
        priceSnapshot: {},
        sourceFamilyCode: row.sourceFamilyCode || row.source_family_code
          ? String(row.sourceFamilyCode || row.source_family_code)
          : null,
        vitrinCode: row.vitrinCode || row.vitrin_code
          ? String(row.vitrinCode || row.vitrin_code)
          : null,
        active: true,
      };
    });
  const directSkuAssignments = directSkus.map((item) => ({
    categorySlug: normalizeCode(item.categorySlug),
    submenuName: item.submenu || null,
    leafName: item.subcategory || null,
  }));
  const directSkuCounts = new Map<string, number>();
  for (const direct of directSkuAssignments) {
    directSkuCounts.set(direct.categorySlug, (directSkuCounts.get(direct.categorySlug) || 0) + 1);
  }

  const categoryRows = categoryRes.rows.length
    ? categoryRes.rows.filter((row: any) => categorySlugs.has(normalizeCode(row.slug)))
    : fallbackCategories.map((category) => ({
        ...category,
        active: category.active !== false,
        metadata: {},
      }));

  const categories = categoryRows.map((dbCategory: any) => {
    const slug = normalizeCode(dbCategory.slug);
    const fallback = fallbackCategoriesBySlug.get(slug);
    const metadata = dbCategory.metadata && typeof dbCategory.metadata === 'object'
      ? dbCategory.metadata as Record<string, unknown>
      : {};
    const hasMetadataChildren = Array.isArray(metadata.children);
    const metadataChildren = hasMetadataChildren
      ? metadata.children as Category['children']
      : [];
    const children = fallback?.children || (hasMetadataChildren ? metadataChildren : []);
    const metadataSubcategoriesRaw = metadata.subcategories;
    const hasMetadataSubcategories = Array.isArray(metadataSubcategoriesRaw);
    const metadataSubcategories = hasMetadataSubcategories
      ? (metadataSubcategoriesRaw as unknown[]).map((value: unknown) => String(value))
      : [];
    const subcategories = fallback?.subcategories?.length
      ? fallback.subcategories
      : hasMetadataSubcategories
        ? metadataSubcategories
        : (children || []).map((node) => node.name);
    const stats = menuStats.get(slug) || { familyCount: 0, skuCount: 0 };
    const directSkuCount = directSkuCounts.get(slug) || 0;
    const rawId = Number(dbCategory.id);
    return {
      ...(fallback || {}),
      id: fallback?.id ?? (Number.isFinite(rawId) ? rawId : Number(dbCategory.sortOrder) || 0),
      slug,
      name: String(fallback?.name || dbCategory.name || slug),
      nameEn: fallback?.nameEn || '',
      description: (dbCategory.description && String(dbCategory.description).trim()) || fallback?.description || '',
      subcategories,
      icon: fallback?.icon || dbCategory.icon || 'Package',
      image: dbCategory.image || fallback?.image || undefined,
      children,
      menuSource: (typeof metadata.source === 'string' ? metadata.source : undefined) || fallback?.menuSource,
      sortOrder: Number(fallback?.sortOrder ?? dbCategory.sortOrder ?? 0),
      count: stats.familyCount,
      familyCount: stats.familyCount,
      directSkuCount,
      skuCount: stats.skuCount + directSkuCount,
      active: dbCategory.active !== false,
    } as Category;
  });

  const groups = fallbackGroups.map((group) => {
    const dbGroup = groupRowsById.get(group.id);
    return {
      ...group,
      title: group.title,
      iconKey: group.iconKey,
      imageUrl: dbGroup?.imageUrl || group.imageUrl || null,
      categorySlugs: [...group.categorySlugs],
      sortOrder: Number(group.sortOrder || 0),
      active: true,
    };
  });

  // Count only images that actually survive ownership checks and are attached to
  // active family/SKU records; audited-but-unassigned archive rows stay hidden.
  const activeVerifiedFamilyImageUrls = new Set<string>();
  const activeVerifiedVariantImageUrls = new Set<string>();
  for (const product of products) {
    // Product.images may intentionally contain one exact SKU image as a family-card
    // preview (imageScope=sku-verified). Count family artwork only from verified
    // family-scope gallery rows so preview thumbnails cannot inflate family totals.
    for (const image of product.galleryImages || []) {
      if (image.scope === 'family' && image.identityVerified === true && image.url) {
        activeVerifiedFamilyImageUrls.add(image.url);
      }
    }
    for (const variant of product.variants || []) {
      for (const url of variant.images || []) {
        if (url) activeVerifiedVariantImageUrls.add(url);
      }
    }
  }

  return {
    loadedAt: Date.now(),
    products,
    directSkus,
    categories,
    groups,
    productByCode,
    productByVariantCode,
    aliasMap: aliases,
    assignmentsByFamily,
    directSkuAssignments,
    sourceSha256: archive.sha256 ? String(archive.sha256) : null,
    e869SourceSha256: e869Archive.sha256 ? String(e869Archive.sha256) : null,
    linkedE869ImageCount: activeVerifiedVariantImageUrls.size,
    e869ImageManifest,
    importedAt: archive.imported_at ? new Date(archive.imported_at).toISOString() : null,
    generatedAt: payload.generatedAt ? String(payload.generatedAt) : null,
    familyCount: products.length,
    skuCount: skuCodes.size,
    quarantinedSkuCount,
    rawDirectSkuCount: Number(payload.stats?.directSkus || 0),
    standaloneDirectSkuRows: directSkus.length,
    verifiedFamilyImageCount: activeVerifiedFamilyImageUrls.size,
    verifiedVariantImageCount: activeVerifiedVariantImageUrls.size,
  };
}

function refreshSnapshot(): Promise<Snapshot> {
  if (!snapshotInFlight) {
    const pending = loadSnapshot()
      .then((snapshot) => { snapshotCache = snapshot; return snapshot; })
      .finally(() => { snapshotInFlight = null; });
    snapshotInFlight = pending;
  }
  return snapshotInFlight!;
}

async function getSnapshot(): Promise<Snapshot> {
  if (snapshotCache && Date.now() - snapshotCache.loadedAt < CACHE_TTL_MS) return snapshotCache;
  return refreshSnapshot();
}

async function getCategorySnapshot(): Promise<Snapshot> {
  if (snapshotCache) {
    const age = Date.now() - snapshotCache.loadedAt;
    if (age < CACHE_TTL_MS) return snapshotCache;
    if (age < CATEGORY_STALE_SNAPSHOT_TTL_MS) {
      if (!snapshotInFlight) {
        void refreshSnapshot().catch((error) => {
          console.warn('[catalog-reference-api] background category snapshot refresh failed', error);
        });
      }
      return snapshotCache;
    }
  }
  return refreshSnapshot();
}

function buildReferenceCategoryChildren(
  entries: Array<{ submenu: string | null; leaf: string | null }>,
): NonNullable<Category['children']> {
  const bySubmenu = new Map<string, { name: string; children: Array<{ name: string }> }>();
  for (const entry of entries) {
    const submenu = String(entry.submenu || entry.leaf || '').trim();
    if (!submenu) continue;
    let parent = bySubmenu.get(normalizeCode(submenu));
    if (!parent) {
      parent = { name: submenu, children: [] };
      bySubmenu.set(normalizeCode(submenu), parent);
    }
    const leaf = String(entry.leaf || '').trim();
    if (leaf && normalizeCode(leaf) !== normalizeCode(submenu) &&
        !parent.children.some((child) => normalizeCode(child.name) === normalizeCode(leaf))) {
      parent.children.push({ name: leaf });
    }
  }
  return Array.from(bySubmenu.values());
}

function referenceCategoryTaxonomy(snapshot: Snapshot, category: Category): Category {
  const familyAssignments = snapshot.products.flatMap((product) => {
    const assignment = snapshot.assignmentsByFamily.get(product.code);
    if (!assignment || assignment.categorySlug !== category.slug) return [];
    return [{
      submenu: assignment.submenuName || null,
      leaf: assignment.leafName || null,
    }];
  });
  const directSkuAssignments = snapshot.directSkuAssignments
    .filter((item) => item.categorySlug === category.slug)
    .map((item) => ({ submenu: item.submenuName, leaf: item.leafName }));
  const children = buildReferenceCategoryChildren([...familyAssignments, ...directSkuAssignments]);

  // The same resolved POPD assignments drive both the category index and its
  // detail page. An empty result is intentional: never resurrect stale DB nodes.
  return {
    ...category,
    children,
    subcategories: children.map((node) => node.name),
  };
}

function categoryPayload(snapshot: Snapshot, slug: string) {
  const category = snapshot.categories.find((item) => item.slug === slug);
  if (!category) return null;
  const matchedProducts: Product[] = [];
  const families: Array<{ code: string; name: string; brand: string; submenu: string | null; leaf: string | null; skuCount: number }> = [];
  for (const product of snapshot.products) {
    const assignment = snapshot.assignmentsByFamily.get(product.code);
    if (!assignment || assignment.categorySlug !== slug) continue;
    families.push({
      code: product.code,
      name: product.name,
      brand: String(product.brand || ''),
      submenu: assignment.submenuName || null,
      leaf: assignment.leafName || null,
      skuCount: product.variants?.length || 0,
    });
    matchedProducts.push({
      ...product,
      galleryImages: (product.galleryImages || []).slice(0, 4),
      variants: (product.variants || []).map((variant) => ({
        ...variant,
        images: variant.images?.slice(0, 1),
      })),
    });
  }
  const categoryWithReferenceTaxonomy = referenceCategoryTaxonomy(snapshot, category);
  return {
    category: categoryWithReferenceTaxonomy,
    families,
    products: matchedProducts,
    directSkus: snapshot.directSkus.filter((item) => item.categorySlug === slug),
  };
}

function legacyCategoryPayload(snapshot: Snapshot, slug: string) {
  const category = snapshot.categories.find((item) => item.slug === slug);
  if (!category) return null;
  const products = snapshot.products.filter(
    (product) => product.categorySlug === slug || product.resolvedAssignment?.categorySlug === slug,
  );
  return { category, products };
}


function directSkuVariant(row: ReferenceDirectSku): ProductVariant {
  const technicalSpecs = (Array.isArray(row.technicalSpecs) ? row.technicalSpecs : [])
    .filter((spec: unknown): spec is { key: string; value: string } => {
      if (!spec || typeof spec !== 'object') return false;
      const candidate = spec as { key?: unknown; value?: unknown };
      return typeof candidate.key === 'string' && typeof candidate.value === 'string';
    }) as NonNullable<ProductVariant['technicalSpecs']>;
  const sizeSpec = technicalSpecs.find((spec) =>
    /سایز|ابعاد|پروفیل|عمق|قطر|طول|عرض|ارتفاع|ضخامت|گام/i.test(String(spec.key)),
  );
  return {
    code: row.skuCode,
    accountingCode: row.skuCode,
    vitrinCode: row.vitrinCode || undefined,
    size: String(sizeSpec?.value || ''),
    name: row.name || row.skuCode,
    brand: row.brand || undefined,
    unit: 'عدد',
    inquiryOnly: true,
    stockKnown: false,
    technicalSpecs,
    images: row.imageUrl ? [row.imageUrl] : [],
    active: row.active,
  };
}

function directSkuProductPayload(snapshot: Snapshot, code: string): Product | null {
  const exactSku = snapshot.directSkus.find((row) => normalizeCode(row.skuCode) === code);
  const familySeed = exactSku || snapshot.directSkus.find(
    (row) => normalizeCode(row.sourceFamilyCode) === code,
  );
  if (!familySeed) return null;

  const sourceFamilyCode = normalizeCode(familySeed.sourceFamilyCode);
  const familyRows = sourceFamilyCode
    ? snapshot.directSkus.filter((row) =>
        normalizeCode(row.sourceFamilyCode) === sourceFamilyCode &&
        normalizeCode(row.categorySlug) === normalizeCode(familySeed.categorySlug),
      )
    : [familySeed];
  const candidateVariants = familyRows.map(directSkuVariant);
  const familyIdentity = {
    name: familySeed.name,
    categorySlug: familySeed.categorySlug,
    variants: candidateVariants,
  };
  const canGroup = familyRows.length > 1 && canShareNonBeltFamilyPhoto(familyIdentity);
  const requestedFamilyCode = !exactSku && sourceFamilyCode === code;
  if (requestedFamilyCode && !canGroup) return null;

  const rows = canGroup ? familyRows : [familySeed];
  const variants = rows.map(directSkuVariant);
  const images = [...new Set(rows.flatMap((row) => row.imageUrl ? [row.imageUrl] : []))];
  const galleryImages: ProductGalleryImage[] = rows.flatMap((row, index) => row.imageUrl ? [{
    id: 'direct-sku-' + row.skuCode + '-' + index,
    url: row.imageUrl,
    scope: 'variant' as const,
    identityVerified: true,
    variantCode: row.skuCode,
    title: row.name,
    order: index,
  }] : []);
  const firstVariantSpecs = variants[0]?.technicalSpecs || [];
  const sharedSpecs = canGroup
    ? firstVariantSpecs.filter((spec) => variants.every((variant) =>
        (variant.technicalSpecs || []).some((candidate) =>
          candidate.key === spec.key && candidate.value === spec.value,
        ),
      ))
    : [];

  return {
    code: canGroup && familySeed.sourceFamilyCode ? familySeed.sourceFamilyCode : familySeed.skuCode,
    name: familySeed.name || familySeed.skuCode,
    brand: familySeed.brand || '',
    categorySlug: familySeed.categorySlug,
    categoryName: familySeed.categoryName,
    category: familySeed.categoryName,
    submenu: familySeed.submenu,
    subcategory: familySeed.subcategory,
    technicalSpecs: sharedSpecs,
    prices: { base: 0, retail: 0, wholesale: 0, dealer: 0 },
    stock: 0,
    stockKnown: false,
    inquiryOnly: true,
    isInquiryOnly: true,
    images,
    image: images[0],
    galleryImages,
    imageScope: images.length > 1 ? 'mixed' : images.length === 1 ? 'sku-verified' : undefined,
    hasCatalogueImage: images.length > 0,
    tags: [],
    unit: 'عدد',
    minOrderQty: 1,
    active: familySeed.active,
    vitrinCode: familySeed.vitrinCode || undefined,
    variants,
    resolvedAssignment: {
      categorySlug: familySeed.categorySlug,
      submenuName: familySeed.submenu || undefined,
      leafName: familySeed.subcategory || undefined,
      method: 'owner_direct_sku',
    },
  };
}

function productPayload(snapshot: Snapshot, rawCode: string) {
  const code = normalizeCode(rawCode);
  let product = snapshot.productByCode.get(code) || snapshot.productByVariantCode.get(code);
  let directSkuLookupCode = code;
  if (!product) {
    const alias = snapshot.aliasMap.get(code);
    if (alias?.newFamilyCode) product = snapshot.productByCode.get(normalizeCode(alias.newFamilyCode));
    else if (alias?.directSkuCode) {
      directSkuLookupCode = normalizeCode(alias.directSkuCode);
      product = snapshot.productByVariantCode.get(directSkuLookupCode);
    }
  }
  if (!product) product = directSkuProductPayload(snapshot, directSkuLookupCode) || undefined;
  if (!product) return null;
  const targetSlug = product.resolvedAssignment?.categorySlug || product.categorySlug;
  const similarProducts = snapshot.products
    .filter((candidate) => candidate.code !== product!.code && (candidate.resolvedAssignment?.categorySlug || candidate.categorySlug) === targetSlug)
    .slice(0, 4)
    .map((candidate) => ({ ...candidate, variants: (candidate.variants || []).slice(0, 3) }));
  const approvedCategory = snapshot.categories.find((category) => category.slug === targetSlug);
  return {
    product,
    categoryMeta: approvedCategory
      ? { slug: approvedCategory.slug, name: approvedCategory.name }
      : { slug: product.categorySlug, name: product.categoryName },
    similarProducts,
  };
}

async function withSnapshot(
  res: Response,
  operation: (snapshot: Snapshot) => Record<string, unknown>,
): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const snapshot = await getSnapshot();
    res.json({ success: true, ...operation(snapshot), sourceRevision: snapshot.sourceSha256 });
  } catch (error) {
    console.error('[catalog-reference-api]', error);
    res.status(503).json({ success: false, message: 'داده مرجع کاتالوگ در Supabase در دسترس نیست.' });
  }
}

/** Reuse the same canonical product and exact SKU-image projection as the storefront. */
export async function readReferenceVisionProducts(): Promise<Product[]> {
  return (await getSnapshot()).products;
}

/** Full 869-photo source manifest. Its SKU heuristics are not trusted as Vision bindings. */
export async function readReferenceVisionImageManifest(): Promise<ReferenceVisionImageManifestEntry[]> {
  return (await getSnapshot()).e869ImageManifest;
}

export function registerCatalogReferenceApi(app: Express): void {
  // Warm the canonical snapshot while the HTTP server starts so the first visitor
  // does not pay the archive parsing and database hydration cost.
  if (databaseEnabled()) {
    void getSnapshot().catch((error) => {
      console.warn('[catalog-reference-api] startup snapshot warmup deferred', error);
    });
  }

  app.get('/api/catalog/reference/status', async (_req: Request, res: Response) => {
    await withSnapshot(res, (snapshot) => ({
      sourcePath: ENGINEERED_SOURCE_PATH,
      sourceSha256: snapshot.sourceSha256,
      e869SourcePath: E869_SOURCE_PATH,
      e869SourceSha256: snapshot.e869SourceSha256,
      linkedE869ImageCount: snapshot.linkedE869ImageCount,
      importedAt: snapshot.importedAt,
      generatedAt: snapshot.generatedAt,
      familyCount: snapshot.familyCount,
      skuCount: snapshot.skuCount,
      categoryCount: snapshot.categories.length,
      groupCount: snapshot.groups.length,
      quarantinedSkuCount: snapshot.quarantinedSkuCount,
      rawDirectSkuCount: snapshot.rawDirectSkuCount,
      standaloneDirectSkuRows: snapshot.standaloneDirectSkuRows,
      verifiedFamilyImageCount: snapshot.verifiedFamilyImageCount,
      verifiedVariantImageCount: snapshot.verifiedVariantImageCount,
    }));
  });

  app.get('/api/catalog/reference/navigation-groups', async (_req: Request, res: Response) => {
    await withSnapshot(res, (snapshot) => ({ groups: snapshot.groups }));
  });

  app.get('/api/catalog/reference/categories', async (_req: Request, res: Response) => {
    await withSnapshot(res, (snapshot) => ({
      categories: snapshot.categories.map((category) => referenceCategoryTaxonomy(snapshot, category)),
    }));
  });

  app.get('/api/catalog/reference/menu-category/:slug', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, max-age=10, stale-while-revalidate=30');
    try {
      const snapshot = await getCategorySnapshot();
      const payload = categoryPayload(snapshot, String(req.params.slug || ''));
      if (!payload) { res.status(404).json({ success: false, message: 'دسته‌بندی پیدا نشد.' }); return; }
      res.json({ success: true, ...payload, sourceRevision: snapshot.sourceSha256 });
    } catch (error) {
      console.error('[catalog-reference-api]', error);
      res.status(503).json({ success: false, message: 'داده مرجع کاتالوگ در Supabase در دسترس نیست.' });
    }
  });

  app.get('/api/catalog/reference/category/:slug', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      const snapshot = await getSnapshot();
      const payload = legacyCategoryPayload(snapshot, String(req.params.slug || ''));
      if (!payload) { res.status(404).json({ success: false, message: 'دسته‌بندی پیدا نشد.' }); return; }
      res.json({ success: true, ...payload, sourceRevision: snapshot.sourceSha256 });
    } catch (error) {
      console.error('[catalog-reference-api]', error);
      res.status(503).json({ success: false, message: 'داده مرجع کاتالوگ در Supabase در دسترس نیست.' });
    }
  });

  app.get('/api/catalog/reference/product/:code', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      const snapshot = await getSnapshot();
      const payload = productPayload(snapshot, String(req.params.code || ''));
      if (!payload) { res.status(404).json({ success: false, message: 'خانواده یا کد کالا پیدا نشد.' }); return; }
      res.json({ success: true, ...payload, sourceRevision: snapshot.sourceSha256 });
    } catch (error) {
      console.error('[catalog-reference-api]', error);
      res.status(503).json({ success: false, message: 'داده مرجع کاتالوگ در Supabase در دسترس نیست.' });
    }
  });
}
