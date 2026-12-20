import { createHash } from 'node:crypto';

// Hash only the payload that has already passed the normal RBAC sanitization.
// An unchanged section is omitted, never a record newly hidden by permissions.
export function makeBootstrapDelta(data: Record<string, unknown>, knownHeader: string | undefined) {
  let known: Record<string, unknown> = {};
  if (knownHeader && knownHeader.length <= 8_000) {
    try {
      const parsed = JSON.parse(knownHeader);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) known = parsed;
    } catch { /* Invalid hints are harmless; return full authorized data. */ }
  }
  const hashes: Record<string, string> = {};
  const changed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) continue;
    const hash = createHash('sha256').update(serialized).digest('base64url');
    hashes[key] = hash;
    if (!Object.hasOwn(known, key) || known[key] !== hash) changed[key] = value;
  }
  return { data: changed, hashes };
}
