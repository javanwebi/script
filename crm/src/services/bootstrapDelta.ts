// The response hashes enumerate the entire currently authorized snapshot.
// Removed sections cannot survive a permission or schema change.
export function mergeBootstrapSections<T extends object>(
  previous: T | null,
  data: Partial<T> | Record<string, unknown>,
  hashes?: Record<string, string>,
): T {
  if (!hashes) return data as T;
  const merged: Record<string, unknown> = {};
  for (const key of Object.keys(hashes)) {
    if (Object.hasOwn(data, key)) merged[key] = (data as Record<string, unknown>)[key];
    else if (previous && Object.hasOwn(previous, key)) merged[key] = (previous as Record<string, unknown>)[key];
    else throw new Error('CRM bootstrap delta requires a complete baseline');
  }
  return merged as T;
}
