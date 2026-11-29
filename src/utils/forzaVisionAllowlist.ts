import type { Product, ProductVariant } from '../types';

export const APPROVED_FORZA_VISION_IMAGES = ['e(236).png', 'e(276).png'] as const;

type ApprovedVariant = {
  code: string;
  accountingCode: string;
  vitrinCode?: string;
  size: string;
  model?: string;
};

export type ApprovedForzaVisionFamily = {
  imageId: typeof APPROVED_FORZA_VISION_IMAGES[number];
  familyCode: string;
  familyName: string;
  variants: readonly ApprovedVariant[];
};

/**
 * Owner-confirmed image-identification scope for the current private preview.
 * All other catalog photographs remain unavailable to FORZA image matching
 * until their engineering identity and specifications are reviewed.
 */
export const APPROVED_FORZA_VISION_FAMILIES: readonly ApprovedForzaVisionFamily[] = [
  {
    imageId: 'e(236).png',
    familyCode: 'PFAM-کفی-یاتاقان-صن-GENERIC--PILLOW-BLOCK-279',
    familyName: 'کفی کامل یاتاقان',
    variants: [
      { code: '10042', accountingCode: '10042', vitrinCode: '1056', size: '10×16', model: 'تلاویز' },
      { code: '37180', accountingCode: '37180', size: '12×12', model: 'تلویز' },
      { code: '40078', accountingCode: '40078', size: '10×10', model: 'تلاویز' },
    ],
  },
  {
    imageId: 'e(276).png',
    familyCode: 'PFAM-OWNER-IMAGE-276-UNDER-BELT-GUIDE-C',
    familyName: 'ریل راهنما زیر تسمه c',
    variants: [
      { code: '33005', accountingCode: '33005', size: 'عمق زیر تسمه زیاد · ضخامت 1.5 میلی‌متر' },
      { code: '10812', accountingCode: '10812', size: 'عمق زیر تسمه کم · ضخامت 1.5 میلی‌متر' },
    ],
  },
] as const;

const imageIdFrom = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const match = value.trim().match(/e\((\d+)\)\.png(?:$|[?#])/i);
  if (!match) return undefined;
  return `e(${Number(match[1])}).png`;
};

export function approvedForzaVisionFamilyForImage(value: unknown) {
  const imageId = imageIdFrom(value);
  return APPROVED_FORZA_VISION_FAMILIES.find((family) => family.imageId === imageId);
}

export function isApprovedForzaVisionImage(value: unknown): boolean {
  return Boolean(approvedForzaVisionFamilyForImage(value));
}

export function approvedForzaVisionFamilyForSku(code: unknown) {
  const sku = String(code ?? '').trim();
  return APPROVED_FORZA_VISION_FAMILIES.find((family) =>
    family.variants.some((variant) => variant.code === sku)
  );
}

export function filterApprovedForzaVisionProducts(products: Product[]): Product[] {
  return APPROVED_FORZA_VISION_FAMILIES.flatMap((rule) => {
    const source = products.find((product) => product.code === rule.familyCode && product.active !== false);
    if (!source) return [];

    const imageUrls = [...new Set([
      ...(source.image ? [source.image] : []),
      ...(source.images || []),
      ...(source.galleryImages || []).filter((image) => image.scope === 'family').map((image) => image.url),
    ].filter((url) => imageIdFrom(url) === rule.imageId))];
    if (!imageUrls.length) return [];

    const sourceVariants = new Map((source.variants || []).map((variant) => [variant.code, variant]));
    const variants: ProductVariant[] = [];
    for (const approved of rule.variants) {
      const variant = sourceVariants.get(approved.code);
      if (!variant || variant.active === false) return [];
      variants.push({
        ...variant,
        name: rule.familyName,
        accountingCode: approved.accountingCode,
        vitrinCode: approved.vitrinCode,
        vitrinCodeAliases: approved.vitrinCode ? ['1056/1'] : [],
        size: approved.size,
        model: approved.model,
        images: [],
      });
    }

    const familyImage = imageUrls[0];
    return [{
      ...source,
      name: rule.familyName,
      image: familyImage,
      images: [familyImage],
      imageScope: 'family-example' as const,
      hasCatalogueImage: true,
      galleryImages: [{
        id: `forza-approved-${rule.imageId.replace(/[^a-z0-9]/gi, '-')}`,
        url: familyImage,
        fileName: rule.imageId,
        scope: 'family' as const,
        identityVerified: true,
        title: rule.familyName,
        order: 0,
        familyCode: rule.familyCode,
      }],
      variants,
    }];
  });
}

export function filterApprovedForzaVisionImages<T extends {
  id: string;
  url: string;
  label: string;
  revision: string;
  bindings: Array<{ familyCode: string; code?: string; verified: boolean }>;
}>(images: T[]): T[] {
  return images.flatMap((image) => {
    const rule = approvedForzaVisionFamilyForImage(image.id) || approvedForzaVisionFamilyForImage(image.url);
    if (!rule) return [];
    const belongsToApprovedFamily = image.bindings.some((binding) =>
      binding.familyCode === rule.familyCode &&
      (!binding.code || rule.variants.some((variant) => variant.code === binding.code))
    );
    if (!belongsToApprovedFamily) return [];
    // These two owner-approved photographs identify a family, not one dimension.
    // SKU selection remains a separate, explicit step in the product detail page.
    return [{
      ...image,
      id: rule.imageId,
      label: rule.familyName,
      bindings: [{ familyCode: rule.familyCode, verified: false }],
    }];
  });
}

export function filterApprovedForzaVisionCatalogItems<T extends {
  code: string;
  familyCode?: string;
  name?: string;
  image?: string;
}>(items: T[]): T[] {
  return items.flatMap((item) => {
    const rule = approvedForzaVisionFamilyForSku(item.code);
    if (!rule || item.familyCode !== rule.familyCode) return [];
    return [{
      ...item,
      name: rule.familyName,
    }];
  });
}
