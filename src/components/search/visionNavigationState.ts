import type { ImageRegion } from '../../utils/imageRegion';
import type { MobileSheetLevel, RegionPreparationState } from './ImageRegionReview';

export interface VisionNavigationSnapshot {
  image: string | null;
  temporaryImageDataUrl: string | null;
  localImageId: string | null;
  imageEventId: string | null;
  mimeType: string;
  queryRegion?: ImageRegion;
  queryRegions: ImageRegion[];
  regionDetectionState: RegionPreparationState;
  regionDetectionMessage: string;
  regionDetectionId: string | null;
  fullImageSelected: boolean;
  analysisResult: unknown | null;
  selectedProductId?: string;
  currentStep?: 1 | 2 | 3 | 'analyzing' | 'results';
  mobileSheetLevel?: MobileSheetLevel;
  length?: string;
  width?: string;
  pitch?: string;
  application?: string;
  features?: string;
  measurements?: Record<string, string>;
}

let currentSnapshot: VisionNavigationSnapshot | null = null;

/** Keep the last identification session alive while the user visits a family/SKU page. */
export function saveVisionNavigationSnapshot(snapshot: VisionNavigationSnapshot): void {
  currentSnapshot = snapshot;
}

/** Read without consuming: an intermediate route render must not lose the back-navigation state. */
export function getVisionNavigationSnapshot(): VisionNavigationSnapshot | null {
  return currentSnapshot;
}

/** A new scan or an explicit close starts a clean identification session. */
export function clearVisionNavigationSnapshot(): void {
  currentSnapshot = null;
}
