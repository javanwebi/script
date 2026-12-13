export type WebsiteSaleMode = 'quote_only' | 'display_price';
export type WebsiteGradeCode = 'A' | 'B' | 'C' | 'D' | 'E';

export type WebsitePriceGrade = {
  code: WebsiteGradeCode;
  adjustmentBasisPoints: number;
  active: boolean;
};

export type WebsiteBasePrice = {
  source: 'sepidar';
  sku: string;
  amount: number;
  currency: 'IRR' | 'TOMAN';
  /** Server-side evidence expires at a verified boundary; never supplied by a browser. */
  validUntil: number;
};

const gradeCodes = new Set(['A','B','C','D','E']);

export function parseWebsitePriceGrade(value: unknown): WebsitePriceGrade | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (Object.keys(item).some(key => !['code','adjustmentBasisPoints','active'].includes(key))) return null;
  if (typeof item.code !== 'string' || !gradeCodes.has(item.code) ||
      typeof item.adjustmentBasisPoints !== 'number' || !Number.isInteger(item.adjustmentBasisPoints) ||
      item.adjustmentBasisPoints < -9999 || item.adjustmentBasisPoints > 10000 ||
      typeof item.active !== 'boolean') return null;
  return {code:item.code as WebsiteGradeCode,adjustmentBasisPoints:item.adjustmentBasisPoints,active:item.active};
}

export function effectiveWebsiteSaleMode(requestedMode: unknown, sepidarPriceSourceVerified: boolean): WebsiteSaleMode {
  return requestedMode === 'display_price' && sepidarPriceSourceVerified === true ? 'display_price' : 'quote_only';
}

export function resolveGradedWebsitePrice(input: {
  requestedMode: WebsiteSaleMode;
  sepidarPriceSourceVerified: boolean;
  canSeePrice: boolean;
  sku: string;
  assignedGrade: WebsiteGradeCode | null;
  grade: WebsitePriceGrade | null;
  base: WebsiteBasePrice | null;
  now: number;
}): { sku: string; amount: number; currency: 'IRR' | 'TOMAN' } | null {
  const { base } = input;
  const grade = parseWebsitePriceGrade(input.grade);
  if (effectiveWebsiteSaleMode(input.requestedMode,input.sepidarPriceSourceVerified) !== 'display_price' ||
      input.canSeePrice !== true || !input.sku.trim() || !grade?.active || grade.code !== input.assignedGrade ||
      !base || base.source !== 'sepidar' || base.sku !== input.sku ||
      !Number.isSafeInteger(base.amount) || base.amount <= 0 ||
      !['IRR','TOMAN'].includes(base.currency) || !Number.isFinite(input.now) ||
      !Number.isFinite(base.validUntil) || base.validUntil <= input.now) return null;
  // Integer arithmetic preserves exact units and rounds half up without floating-point ties.
  const amount = (BigInt(base.amount) * BigInt(10000 + grade.adjustmentBasisPoints) + 5000n) / 10000n;
  if (amount <= 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return {sku:base.sku,amount:Number(amount),currency:base.currency};
}
