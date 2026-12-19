import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readCrmReleaseRevision(cwd = process.cwd()): string | null {
  try {
    const marker = JSON.parse(readFileSync(join(cwd, 'dist', 'release-revision.json'), 'utf8'));
    if (marker.scope !== 'sanatpish-crm' || typeof marker.revision !== 'string' || !/^[a-f0-9]{40}$/.test(marker.revision)) return null;
    return marker.revision;
  } catch {
    return null;
  }
}
