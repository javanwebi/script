/** Render structured source metadata without leaking JavaScript's default [object Object]. */
export function formatStructuredValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(formatStructuredValue).filter(Boolean).join(' · ');
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => {
        const rendered = formatStructuredValue(item);
        return rendered ? `${key}: ${rendered}` : '';
      })
      .filter(Boolean)
      .join(' · ');
  }
  return '';
}
