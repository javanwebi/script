import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readCrmReleaseRevision(distDirectory: string | null, readFile=readFileSync): string | null {
  if (!distDirectory) return null;
  try {
    const raw=readFile(join(distDirectory,'release-revision.json'),'utf8') as string;
    if(raw.length>256)return null;
    const value=JSON.parse(raw);
    return value?.scope==='sanatpish-crm' && typeof value.revision==='string' && /^[a-f0-9]{40}$/.test(value.revision)
      ? value.revision : null;
  } catch { return null; }
}
