import type { Product, ProductVariant } from '../types';

export interface NonBeltGridItem {
  variant: ProductVariant;
  uniqueImageUrl: string | null;
  imageScope: 'variant' | 'family' | 'none';
  hasRealPhoto: boolean;
  displayTitle: string;
  specSummary: string | null;
  unitPrice: number;
}

const REAL_UNIQUE_PHOTO_RE =
  /(\/storage\/products\/catalog\/e\(\d+\)\.(png|webp|jpg|jpeg)|\/assets\/nonbelt-real\/|\/images\/nonbelt\/)/i;

export function normalizeSearchFa(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim();
}

export function isNonBeltFamilyProduct(
  product?: Partial<Product> | null,
  categorySlugOverride?: string,
): boolean {
  const slug = String(
    categorySlugOverride ||
      product?.resolvedAssignment?.categorySlug ||
      product?.categorySlug ||
      '',
  ).trim();
  if (!slug) return false;
  if (slug.startsWith('excel-v2-1-')) return false;
  return true;
}

export function isUniqueRealPartPhoto(url?: string | null): boolean {
  if (!url) return false;
  return REAL_UNIQUE_PHOTO_RE.test(String(url).trim());
}

const NOISE_SPEC_VALUE_RE =
  /NOT_APPLICABLE|UNKNOWN|UNSPECIFIED|N\/A|NONE|NULL|ثبت نشده|نامشخص|STANDARD_INDUSTRIAL/i;
const DIMENSION_SPEC_KEY =
  /سایز|ابعاد|طول|عرض|ارتفاع|قطر|ضخامت|گام|pitch|size|dimension|length|width|height|diameter|thickness|code|کد|مدل|model/i;

function normalizeEngineeringIdentity(value: string): string {
  return String(value || '').toLowerCase()
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک')
    .replace(/\d+\s*(?:x|×|\*|by)\s*\d+(?:\s*(?:x|×|\*|by)\s*\d+)?/gi, ' ')
    .replace(/\d+(?:[.,/]\d+)?/g, ' ')
    .replace(/میلی\s*متر|میلیمتر|mm\b/gi, ' ')
    .replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/** Only share a verified sibling photo when the non-belt SKUs are the same
 * engineering item and differ by dimensions, not material or construction.
 */
export function canShareNonBeltFamilyPhoto(product: Partial<Product> | null | undefined): boolean {
  if (!isNonBeltFamilyProduct(product)) return false;
  const variants = (product?.variants || []).filter(variant => variant && variant.active !== false);
  if (variants.length < 2) return false;
  const names = new Set(variants
    .map(variant => normalizeEngineeringIdentity(
      variant.name && variant.name !== variant.code ? variant.name : String(product?.name || ''),
    ))
    .filter(Boolean));
  if (names.size !== 1) return false;
  const signatures = variants.map(variant => (variant.technicalSpecs || [])
    .filter(spec => spec?.key && !DIMENSION_SPEC_KEY.test(String(spec.key)))
    .map(spec => normalizeEngineeringIdentity(String(spec.key) + ' ' + String(spec.value || '')))
    .filter(Boolean).sort().join('|')).filter(Boolean);
  return new Set(signatures).size <= 1;
}

export function getNonBeltFamilyReferenceImages(product: Partial<Product> | null | undefined): string[] {
  const verifiedGallery = (product?.galleryImages || [])
    .filter(image => image.scope === 'family' && image.identityVerified === true && isUniqueRealPartPhoto(image.url))
    .map(image => String(image.url));
  if (verifiedGallery.length) return [...new Set(verifiedGallery)];
  if (product?.imageScope === 'family-example') {
    const familyImages = (product.images || []).filter(isUniqueRealPartPhoto);
    if (familyImages.length) return [...new Set(familyImages)];
  }
  if (!canShareNonBeltFamilyPhoto(product)) return [];
  const siblingImages = (product?.variants || [])
    .filter(variant => variant.active !== false)
    .flatMap(variant => variant.images || [])
    .filter(isUniqueRealPartPhoto);
  return [...new Set(siblingImages)];
}

export function getCleanVariantSpecs(
  variant: ProductVariant,
): Array<{ key: string; value: string }> {
  return (variant.technicalSpecs || []).filter((s) => {
    if (!s?.key || !s?.value) return false;
    const key = String(s.key).trim();
    const val = String(s.value).trim();
    if (!key || !val) return false;
    if (/توضیح|کد|خانواده|پروفیل/i.test(key)) return false;
    if (NOISE_SPEC_VALUE_RE.test(val)) return false;
    if (/^[A-Z0-9_]{4,}$/.test(val)) return false;
    return true;
  });
}

/**
 * Builds one separate card for every active non-belt SKU. Verified sibling
 * photos may repeat across cards when the engineering identity is the same.
 */
export function buildNonBeltGridItems(
  variants: ProductVariant[],
  familyName: string,
  fallbackPrice = 0,
  familyReferenceImages: string[] = [],
  allowSiblingPhotoFallback = false,
): NonBeltGridItem[] {
  const active = (variants || []).filter((v) => v && v.active !== false);
  const safeFamilyImages = [...new Set((familyReferenceImages || []).filter(isUniqueRealPartPhoto))];
  const safeSiblingImage = allowSiblingPhotoFallback
    ? active.flatMap(variant => variant.images || []).find(isUniqueRealPartPhoto)
    : undefined;

  const mapped = active.map((variant, originalIndex) => {
    const rawCandidate = (variant.images || []).find((u) => Boolean(u && String(u).trim())) || '';
    const exactImage = rawCandidate.trim() && isUniqueRealPartPhoto(rawCandidate.trim())
      ? rawCandidate.trim()
      : '';
    const sharedImage = safeFamilyImages[0] || safeSiblingImage || '';
    const uniqueImageUrl = exactImage || sharedImage || null;
    const imageScope: NonBeltGridItem['imageScope'] = exactImage
      ? 'variant'
      : sharedImage ? 'family' : 'none';

    const rawTitle = String(variant.name || '').trim();
    const displayTitle =
      rawTitle && rawTitle !== variant.code
        ? rawTitle
        : `${familyName} — ${variant.size || variant.code}`;

    const dimSpecs = getCleanVariantSpecs(variant)
      .slice(0, 2)
      .map((s) => `${s.key}: ${s.value}`);
    const specSummary =
      dimSpecs.length > 0
        ? dimSpecs.join(' · ')
        : variant.size &&
            !NOISE_SPEC_VALUE_RE.test(variant.size) &&
            !displayTitle.includes(variant.size)
          ? `سایز ${variant.size}`
          : null;

    const unitPrice =
      Number(variant.price ?? variant.prices?.retail ?? fallbackPrice ?? 0) || 0;

    return {
      originalIndex,
      item: {
        variant,
        uniqueImageUrl,
        imageScope,
        hasRealPhoto: Boolean(uniqueImageUrl),
        displayTitle,
        specSummary,
        unitPrice,
      } satisfies NonBeltGridItem,
    };
  });

  // Keep exact-photo SKUs first; shared family photos remain visible on every
  // dimension card instead of being removed as duplicates.
  mapped.sort((a, b) => {
    if (a.item.imageScope !== b.item.imageScope) {
      return a.item.imageScope === 'variant' ? -1 : b.item.imageScope === 'variant' ? 1 : 0;
    }
    return a.originalIndex - b.originalIndex;
  });

  return mapped.map((m) => m.item);
}

export function filterNonBeltGridItems(
  items: NonBeltGridItem[],
  query: string,
): NonBeltGridItem[] {
  const q = normalizeSearchFa(query);
  if (!q) return items;
  const tokens = q.split(' ').filter(Boolean);
  return items.filter(({ variant, displayTitle, specSummary }) => {
    const hay = normalizeSearchFa(
      [
        variant.code,
        variant.accountingCode,
        variant.vitrinCode,
        ...(variant.vitrinCodeAliases || []),
        displayTitle,
        variant.size,
        variant.model,
        variant.brand,
        specSummary,
        ...(variant.technicalSpecs || []).map((s) => `${s.key} ${s.value}`),
      ]
        .filter(Boolean)
        .join(' '),
    );
    return tokens.every((t) => hay.includes(t));
  });
}
