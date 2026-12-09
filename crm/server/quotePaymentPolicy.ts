/** CRM's offer terms; never sent to or used to change Sepidar.
 * All money and document fields remain those of the official quotation.
 * Credit/check eligibility must be rechecked at checkout; this is not settlement. */
export type QuotePaymentMethod = 'online' | 'credit' | 'check';
export interface QuotePaymentPolicy {
  methods: QuotePaymentMethod[];
  creditDays: number | null;
  checkDays: number | null;
}
export function parseQuotePaymentPolicy(input: unknown): QuotePaymentPolicy | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const p = input as Record<string, unknown>;
  if (Object.keys(p).some(k => !['methods','creditDays','checkDays'].includes(k))) return null;
  if (!Array.isArray(p.methods) || !p.methods.length || p.methods.length > 3 ||
      p.methods.some(m => m !== 'online' && m !== 'credit' && m !== 'check') ||
      new Set(p.methods).size !== p.methods.length || !p.methods.includes('online')) return null;
  const methods: QuotePaymentMethod[] = ['online'];
  if (p.methods.includes('credit')) methods.push('credit');
  if (p.methods.includes('check')) methods.push('check');
  const validDays = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= 365;
  if (methods.includes('credit') ? !validDays(p.creditDays) : p.creditDays != null) return null;
  if (methods.includes('check') ? !validDays(p.checkDays) : p.checkDays != null) return null;
  return {methods, creditDays: methods.includes('credit') ? p.creditDays as number : null,
    checkDays: methods.includes('check') ? p.checkDays as number : null};
}
export function sameQuotePaymentPolicy(a: unknown, b: unknown): boolean {
  const x = parseQuotePaymentPolicy(a), y = parseQuotePaymentPolicy(b);
  return x !== null && y !== null && JSON.stringify(x) === JSON.stringify(y);
}
