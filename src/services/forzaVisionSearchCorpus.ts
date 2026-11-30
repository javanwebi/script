import { getProductImageUrl } from '../assets/imagesproducts';
import { officialImageFile, type CatalogImageRecord } from './catalogImageCorpus';
import { APPROVED_FORZA_VISION_SKU_IMAGES } from '../utils/forzaVisionAllowlist';

export const FORZA_VISION_SEARCH_IMAGE_COUNT = 869;

export interface ForzaVisionImageManifestEntry {
  fileName: string;
  label?: string;
}

/**
 * Build a full 869-photo retrieval corpus without trusting the heuristic SKU
 * assignments in the source archive. Only owner-approved SKU image IDs retain
 * product bindings; family reference photos remain display-only and unbound.
 */
export function buildForzaVisionSearchCorpus(
  manifest: readonly ForzaVisionImageManifestEntry[],
  approvedImages: readonly CatalogImageRecord[],
  revisions: ReadonlyMap<string, string>,
): CatalogImageRecord[] {
  if (manifest.length !== FORZA_VISION_SEARCH_IMAGE_COUNT) {
    throw new Error(`FORZA vision manifest must contain ${FORZA_VISION_SEARCH_IMAGE_COUNT} images; found ${manifest.length}`);
  }
  if (approvedImages.length !== APPROVED_FORZA_VISION_SKU_IMAGES.length) {
    throw new Error('FORZA owner-approved image set is incomplete');
  }

  const approvedById = new Map<string, CatalogImageRecord>();
  for (const image of approvedImages) {
    const id = officialImageFile(image.id) || officialImageFile(image.url);
    if (!id || !APPROVED_FORZA_VISION_SKU_IMAGES.includes(id as typeof APPROVED_FORZA_VISION_SKU_IMAGES[number])) {
      throw new Error('FORZA approved image is outside the owner allowlist');
    }
    if (approvedById.has(id)) throw new Error('Duplicate owner-approved FORZA image: ' + id);
    if (!image.bindings.length) throw new Error('Owner-approved FORZA SKU image has no exact SKU binding: ' + id);
    approvedById.set(id, image);
  }

  const seen = new Set<string>();
  const corpus = manifest.map((entry) => {
    const id = officialImageFile(entry.fileName);
    if (!id) throw new Error('Invalid official image filename in FORZA manifest');
    if (seen.has(id)) throw new Error('Duplicate official image in FORZA manifest: ' + id);
    seen.add(id);

    const revision = revisions.get(id);
    if (!revision || !/^[a-f0-9]{64}$/i.test(revision)) {
      throw new Error('Missing SHA-256 revision for FORZA image: ' + id);
    }
    const url = getProductImageUrl(id);
    if (!url) throw new Error('Unable to resolve persistent image URL for FORZA image: ' + id);

    const approved = approvedById.get(id);
    if (approved && officialImageFile(approved.url) !== id) {
      throw new Error('Owner-approved FORZA image URL does not match its canonical ID: ' + id);
    }
    return {
      id,
      url,
      label: approved?.label || String(entry.label || id).trim().slice(0, 180) || id,
      revision,
      bindings: approved ? approved.bindings.map(binding => ({ ...binding })) : [],
    };
  });

  if (seen.size !== FORZA_VISION_SEARCH_IMAGE_COUNT) {
    throw new Error('FORZA vision manifest does not contain 869 unique image IDs');
  }
  for (let index = 1; index <= FORZA_VISION_SEARCH_IMAGE_COUNT; index++) {
    const id = `e(${index}).png`;
    if (!seen.has(id)) throw new Error('FORZA vision manifest is missing ' + id);
  }
  for (const id of approvedById.keys()) {
    if (!seen.has(id)) throw new Error('Owner-approved FORZA image is missing from the 869-image manifest: ' + id);
  }

  const boundCount = corpus.filter(image => image.bindings.length > 0).length;
  if (boundCount !== APPROVED_FORZA_VISION_SKU_IMAGES.length ||
      corpus.length - boundCount !== FORZA_VISION_SEARCH_IMAGE_COUNT - APPROVED_FORZA_VISION_SKU_IMAGES.length) {
    throw new Error('FORZA vision search-only / owner-approved image counts do not reconcile');
  }
  return corpus;
}
