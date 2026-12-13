const text = (value: unknown, limit: number) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

export function serializeWebsiteInquiryItems(items: unknown) {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 100).map((item) => {
    const quantity = Number(item?.quantity);
    return {
      productCode: text(item?.productCode || item?.sku, 100),
      productName: text(item?.productName || item?.title, 200),
      quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0,
      unit: text(item?.unit, 40) || 'عدد',
      accountingCode: text(item?.accountingCode, 100) || undefined,
      vitrinCode: text(item?.vitrinCode, 100) || undefined,
      brand: text(item?.brand, 120) || undefined,
      variantSize: text(item?.variantSize || item?.size, 120) || undefined,
      notes: text(item?.notes || item?.note, 2000) || undefined,
      technicalSpecs: Array.isArray(item?.technicalSpecs) ? item.technicalSpecs.slice(0, 20).flatMap((spec: unknown): Array<string | { key: string; value: string }> => {
        if (typeof spec === 'string') return text(spec, 240) ? [text(spec, 240)] : [];
        if (!spec || typeof spec !== 'object') return [];
        const row = spec as Record<string, unknown>;
        const key = text(row.key, 100);
        const value = text(row.value, 240);
        return key && value ? [{ key, value }] : [];
      }) : text(item?.technicalSpecs, 2000) || undefined,
    };
  });
}
