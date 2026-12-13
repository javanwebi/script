function formatTechnicalSpecs(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (!Array.isArray(value)) return '';
  return value.flatMap((entry) => {
    if (typeof entry === 'string') return entry.trim() ? [entry.trim()] : [];
    if (!entry || typeof entry !== 'object') return [];
    const key = typeof entry.key === 'string' ? entry.key.trim() : '';
    const val = typeof entry.value === 'string' ? entry.value.trim() : '';
    return key && val ? [key + ': ' + val] : [];
  }).join(' · ');
}

export function mapRemoteInquiryItems(inq: any) {
  const rawItems: any[] = Array.isArray(inq?.items) && inq.items.length > 0
    ? inq.items
    : [
        {
          sku: inq.sku || inq.productCode || '',
          accountingCode: inq.accountingCode,
          vitrinCode: inq.vitrinCode,
          brand: inq.brand,
          size: inq.variantSize || inq.size,
          model: inq.model,
          technicalSpecs: inq.technicalSpecs || inq.specs,
          title: inq.productName || inq.title || inq.subject || 'کالای استعلام‌شده از سایت',
          quantity: Number(inq.requestedQty || inq.quantity) || 1,
          unit: inq.unit || 'عدد',
          note: inq.itemNote || inq.note || inq.notes,
        },
      ];

  return rawItems.map((it: any, idx: number) => {
    const specsParts = [
      formatTechnicalSpecs(it.technicalSpecs || it.specs),
      it.model ? `مدل: ${it.model}` : '',
    ].filter(Boolean);
    return {
      id: `pitem-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      sku: String(it.sku || it.productCode || it.code || '').trim(),
      accountingCode: it.accountingCode ? String(it.accountingCode).trim() : undefined,
      vitrinCode: it.vitrinCode ? String(it.vitrinCode).trim() : undefined,
      brand: it.brand || it.familyBrand ? String(it.brand || it.familyBrand).trim() : undefined,
      size: it.variantSize || it.size ? String(it.variantSize || it.size).trim() : undefined,
      model: it.model ? String(it.model).trim() : undefined,
      technicalSpecs: specsParts.length > 0 ? specsParts.join(' · ') : undefined,
      title: String(it.title || it.productName || it.name || 'کالای درخواستی').trim(),
      quantity: Math.max(1, Number(it.quantity || it.qty) || 1),
      unit: String(it.unit || 'عدد').trim() || 'عدد',
      // Website inquiries contain requested quantities only. Never trust
      // client-submitted prices, stock or discount as commercial truth.
      unitPrice: 0,
      discountPercent: 0,
      totalPrice: 0,
      priceSource: 'sepidar' as const,
      note: it.note || it.notes ? String(it.note || it.notes) : undefined,
    };
  });
}
