/** Public catalog metadata must never carry commercial fields, including nested SKUs. */
const commercialKeys = new Set([
  "price",
  "prices",
  "retail",
  "wholesale",
  "dealer",
  "base",
  "stock",
  "stockKnown",
  "inquiryOnly",
  "unitPrice",
  "calculatedPrice",
  "discountPercent",
  "creditLimit",
]);
export function publicCatalog<T>(input: T): T {
  if (Array.isArray(input)) {
    const out = new Array(input.length);
    for (let i = 0; i < input.length; i++) out[i] = publicCatalog(input[i]);
    return out as T;
  }
  if (input && typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (!commercialKeys.has(key)) out[key] = publicCatalog(value);
    }
    return out as T;
  }
  return input;
}

/** Keep the public catalogue searchable but defer bulky per-SKU technical reports. */
export function compactCatalogReviews<T>(input: T): T {
  if (!Array.isArray(input)) return input;
  const out = new Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const family = input[i];
    if (!family || typeof family !== 'object' || !Array.isArray(family.variants)) {
      out[i] = family;
      continue;
    }
    const variants = new Array(family.variants.length);
    for (let j = 0; j < family.variants.length; j++) {
      const variant = family.variants[j];
      if (!variant || typeof variant !== 'object') {
        variants[j] = variant;
        continue;
      }
      const { technicalReview: _deferredReview, ...summary } = variant as Record<string, unknown>;
      variants[j] = summary;
    }
    out[i] = { ...family, variants };
  }
  return out as T;
}
