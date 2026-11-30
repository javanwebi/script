import type { QueryEvidence } from './localVision';
import type { ImageRegion } from '../utils/imageRegion';

export interface LocalVisionDetectionEntry {
  imageFingerprint: string;
  model: string;
  query: QueryEvidence;
  queryRegions: ImageRegion[];
  selectedRegion?: ImageRegion;
  createdAt: number;
}

/** Short-lived, bounded cache so customers can switch between detected object
 * proposals without paying for another encoder inference. Entries are bound to
 * the exact uploaded image and model namespace and expire quickly.
 */
export class LocalVisionDetectionCache {
  private readonly entries = new Map<string, LocalVisionDetectionEntry>();

  constructor(
    private readonly ttlMs = 3 * 60 * 1000,
    private readonly maxEntries = 40,
  ) {}

  set(id: string, entry: Omit<LocalVisionDetectionEntry, 'createdAt'>, now = Date.now()) {
    this.prune(now);
    this.entries.delete(id);
    this.entries.set(id, { ...entry, createdAt: now });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  get(id: string, imageFingerprint: string, model: string, now = Date.now()): LocalVisionDetectionEntry | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    if (now - entry.createdAt > this.ttlMs || entry.imageFingerprint !== imageFingerprint || entry.model !== model) {
      this.entries.delete(id);
      return undefined;
    }
    // Refresh insertion order for bounded LRU-like eviction.
    this.entries.delete(id);
    this.entries.set(id, entry);
    return entry;
  }

  delete(id: string) {
    this.entries.delete(id);
  }

  clear() {
    this.entries.clear();
  }

  private prune(now: number) {
    for (const [id, entry] of this.entries) {
      if (now - entry.createdAt > this.ttlMs) this.entries.delete(id);
    }
  }
}

/** A selected proposal reuses every cached orientation of that exact crop,
 * never vectors from another proposal. Full-frame selection remains the original
 * full image only and keeps its OCR evidence.
 */
export function selectCachedLocalQuery(query:QueryEvidence,region?:ImageRegion,fullImage=false):QueryEvidence|undefined{
 if(!region && !fullImage)return query;
 const matches=fullImage?[0]:(query.viewRegions || []).flatMap((box,index)=>
  box!==null &&
  Math.abs(box.x-region!.x)<0.002 && Math.abs(box.y-region!.y)<0.002 &&
  Math.abs(box.width-region!.width)<0.002 && Math.abs(box.height-region!.height)<0.002
   ?[index]:[]);
 if(!matches.length || matches.some(index=>!query.vectors[index]))return undefined;
 return {...query,vectors:matches.map(index=>query.vectors[index]),region:null,
  viewRegions:matches.map(()=>null),markings:fullImage?query.markings:[],
  ocrAvailable:fullImage && query.ocrAvailable};
}
