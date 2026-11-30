import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL('../' + relative, import.meta.url)), 'utf8');

test('KIKI entry, camera, automatic region detection and inline results share one real identification flow', () => {
  const modal = source('src/components/search/AiVisualPartSearchModal.tsx');
  assert.ok(modal.includes('<VisionEntryPage'));
  assert.ok(modal.includes('full-screen-camera-experience'));
  assert.ok(modal.includes('<ImageRegionReview'));
  assert.ok(modal.includes('kiki-vision-results-shell'));
  assert.ok(modal.includes('forza-vision-catalog-sheet-header'));
  assert.ok(modal.includes('forza-vision-catalog-results'));
  assert.ok(modal.includes('src={selectedImage}'));
  assert.ok(modal.includes("void handleAnalyze('quick',region,localImageId,true)"));
  assert.ok(modal.includes('analysisComplete={Boolean(analysisResult)}'));
  assert.ok(modal.includes('aiVisualSearchService.analyzePartWithAi'));
});

test('browser segmentation utilities preserve aspect ratio but are not the authoritative crop selector', () => {
  const modal = source('src/components/search/AiVisualPartSearchModal.tsx');
  const segmentation = source('src/utils/clientAiSegmentation.ts');
  const segmentationWorker = source('src/utils/clientAiSegmentation.worker.ts');
  const foreground = source('src/utils/foregroundRegion.ts');
  assert.ok(segmentation.includes("new URL('./clientAiSegmentation.worker.ts', import.meta.url)"));
  assert.ok(segmentationWorker.includes('ort.env.wasm.proxy = false'));
  assert.ok(segmentationWorker.includes('session.run'));
  assert.ok(segmentationWorker.includes('getForegroundRegions'));
  assert.ok(segmentation.includes('const MAX_IMAGE_DIMENSION = 720'));
  assert.ok(segmentation.includes('const modelScale = Math.min(MODEL_INPUT_SIZE / width, MODEL_INPUT_SIZE / height)'));
  assert.ok(segmentation.includes('modelLeft'));
  assert.ok(segmentation.includes('modelTop'));
  assert.ok(segmentation.includes('modelRect'));
  assert.ok(foreground.includes('componentsAtThreshold'));
  assert.ok(foreground.includes('new Int32Array(total)'));
  assert.ok(foreground.includes('Eight-way connectivity'));
  assert.ok(modal.includes('aiVisualSearchService.detectImageRegions(imageUrl)'));
  assert.ok(modal.includes('segmentImageWithClientAi(imageUrl)'));
  assert.ok(modal.includes('aiVisualSearchService.detectImageRegions(imageUrl, segmentationRegions, detection.detectionId)'));
  assert.ok(!modal.includes('preloadClientAiSegmentation'));
});

test('server catalog-guided detection is authoritative before automatic catalogue analysis', () => {
  const modal = source('src/components/search/AiVisualPartSearchModal.tsx');
  const detection = modal.slice(
    modal.indexOf('const detectUploadedImageRegions'),
    modal.indexOf('const uploadAndPrepareImage'),
  );
  assert.ok(detection.includes('aiVisualSearchService.detectImageRegions(imageUrl)'));
  assert.ok(detection.includes('const bestDetectedRegion = detection.queryRegion'));
  assert.ok(detection.includes('const primaryRegion = bestDetectedRegion && (detection.queryRegionScore ?? 0) >= 0.78'));
  assert.ok(detection.includes('const detectedRegions = Array.isArray(detection.queryRegions)'));
  assert.ok(detection.includes('setQueryRegions(orderedRegions)'));
  assert.ok(detection.includes('setQueryRegion(primaryRegion ?? undefined)'));
  assert.ok(modal.includes('handleDetectedRegionSelect'));
  assert.ok(modal.includes('regionSelectionSequenceRef'));
  assert.ok(modal.includes('candidateRegions={queryRegions}'));
  assert.ok(detection.includes('setFullImageSelected(!primaryRegion)'));
  assert.ok(detection.indexOf('aiVisualSearchService.detectImageRegions(imageUrl)') < detection.indexOf("setRegionDetectionState('ready')"));
  assert.ok(modal.includes("void handleAnalyze('quick',region,localImageId,true)"));
  assert.ok(detection.includes('segmentImageWithClientAi(imageUrl)'));
  assert.ok(detection.includes('aiVisualSearchService.detectImageRegions(imageUrl, segmentationRegions, detection.detectionId)'));
  assert.ok(!detection.includes('...segmentationRegions.filter'));
  assert.ok(!detection.includes('Promise.race'));
  assert.ok(modal.includes('saveCustomerDeviceImage(blob'));
  assert.ok(modal.includes('customerImageBlobToDataUrl(blob)'));
  assert.ok(modal.includes('temporaryImageDataUrl || await customerImageBlobToDataUrl(localRecord.blob)'));
});

test('mobile KIKI result sheet stays draggable while only detected crop proposals are tappable', () => {
  const modal = source('src/components/search/AiVisualPartSearchModal.tsx');
  const review = source('src/components/search/ImageRegionReview.tsx');
  const css = source('src/components/search/vision-camera-design.css');
  assert.ok(modal.includes('resultsSwipeStartY'));
  assert.ok(modal.includes('data-sheet-expanded={mobileResultsExpanded}'));
  assert.ok(modal.includes('aria-expanded={mobileResultsExpanded}'));
  assert.ok(modal.includes('setMobileResultsExpanded(true)'));
  assert.ok(modal.includes('setMobileResultsExpanded(false)'));
  assert.ok(modal.includes('<AutomaticImageCrop'));
  assert.ok(review.includes('data-region-mode="automatic"'));
  assert.ok(review.includes('candidateRegions={candidateRegions}'));
  assert.ok(review.includes('onSelectRegion={onSelectRegion}'));
  assert.ok(!modal.includes('ImageRegionSelector'));
  assert.ok(!modal.includes('handleRegionSelection'));
  assert.ok(!modal.includes('onRegionChange'));
  assert.ok(!modal.includes('autoSelect'));
  assert.ok(css.includes('KIKI mobile results: swipe up to expand'));
  assert.ok(css.includes('data-sheet-expanded="true"'));
  assert.ok(css.includes('prefers-reduced-motion'));
});

test('new presentation remains isolated from FORZA voice and catalog data', () => {
  const styles = source('src/components/search/vision-camera-design.css');
  const reviewStyles = source('src/components/search/image-region-review.css');
  const service = source('src/services/aiVisualSearchService.ts');
  assert.ok(reviewStyles.includes('.kiki-vision-review-shell'));
  assert.ok(styles.includes('.fv-catalog-sheet__header'));
  assert.ok(service.includes('/api/ai/analyze-part'));
  assert.ok(service.includes('/api/ai/detect-regions'));
  assert.ok(service.includes('const interval = polls++ === 0 ? 450 : polls === 2 ? 850 : 1200;'));
  assert.ok(!styles.includes('body * {'));
});

test('VISION entry uses original KIKI portal layout while retaining real image handlers', () => {
  const entry = source('src/components/search/VisionEntryPage.tsx');
  assert.ok(entry.includes('data-testid="forza-vision-entry"'));
  assert.ok(entry.includes('data-testid="forza-vision-upload-panel"'));
  assert.ok(entry.includes('تشخیص خودکار کانتور و کد فنی'));
  assert.ok(entry.includes('قطعه را با یک عکس بشناسید و نمونه مشابه را پیدا کنید'));
  assert.ok(entry.includes('Photographic Optical Showcase'));
  assert.ok(entry.includes('/images/company/ai-search-mobile.webp'));
  assert.ok(entry.includes('onClick={onCamera}'));
  assert.ok(entry.includes('onClick={onUpload}'));
  assert.ok(entry.includes('onDropFile?.(f)'));
  assert.ok(entry.includes('disabled={isUploading}'));
  assert.ok(entry.includes('onRecentClick?.(item)'));
  assert.ok(!entry.includes('handleFile(f)'));
  assert.ok(!entry.includes('/src/assets/'));
});

test('server keeps one detection cache available for repeated object selection', () => {
  const server = source('server.ts');
  assert.ok(server.includes('localVisionDetectionCache.get(body.detectionId,imageFingerprint,localProfile.model)'));
  assert.ok(!server.includes('localVisionDetectionCache.delete(body.detectionId)'));
});

test('catalog-guided crop is applied automatically and product results open their detail page', () => {
  const modal = source('src/components/search/AiVisualPartSearchModal.tsx');
  const review = source('src/components/search/ImageRegionReview.tsx');
  const crop = source('src/components/search/AutomaticImageCrop.tsx');
  const styles = source('src/components/search/image-region-review.css');
  assert.ok(modal.includes('const bestDetectedRegion = detection.queryRegion'));
  assert.ok(modal.includes('const primaryRegion = bestDetectedRegion && (detection.queryRegionScore ?? 0) >= 0.78'));
  assert.ok(modal.includes('setQueryRegion(primaryRegion ?? undefined)'));
  assert.ok(modal.includes('setFullImageSelected(!primaryRegion)'));
  assert.ok(modal.includes("void handleAnalyze('quick',region,localImageId,true)"));
  assert.ok(!modal.includes('setCandidateRegions'));
  assert.ok(!modal.includes('ImageRegionSelector'));
  assert.ok(review.includes('<AutomaticImageCrop src={image} region={selectedRegion} candidateRegions={candidateRegions} onSelectRegion={onSelectRegion} status={status} />'));
  assert.ok(review.includes('data-region-mode="automatic"'));
  assert.ok(review.includes('candidateRegions={candidateRegions}'));
  assert.ok(review.includes('onSelectRegion={onSelectRegion}'));
  assert.ok(review.includes('onOpenProduct(item.id)'));
  assert.ok(review.includes('مشاهده صفحه محصول و مشخصات'));
  assert.ok(crop.includes('data-testid="forza-automatic-crop"'));
  assert.ok(crop.includes('data-testid="forza-automatic-crop-thumbnail"'));
  assert.ok(crop.includes('data-testid="forza-automatic-crop-frame"'));
  assert.ok(styles.includes('.kiki-image-workspace__catalog[data-sheet-level="half"]'));
  assert.ok(styles.includes('.kiki-image-workspace__result-card.is-selected'));
});

test('no-match catalogue view uses real custom-request actions and truthful privacy language', () => {
  const modal = source('src/components/search/AiVisualPartSearchModal.tsx');
  const style = source('src/components/search/vision-camera-design.css');
  assert.ok(modal.includes('data-testid="vision-kiki-no-match"'));
  assert.ok(modal.includes('onClick={() => void openCustomManufacturingRequest()}'));
  assert.ok(modal.includes('href="tel:03535254703"'));
  assert.ok(modal.includes('https://wa.me/989903427027'));
  assert.ok(modal.includes('محتوای لازم برای تحلیل به API شناسایی ارسال می‌شود'));
  assert.ok(!modal.includes('tel:02166700000'));
  assert.ok(!modal.includes('wa.me/989120000000'));
  assert.ok(style.includes('.fv-kiki-empty-state__rail'));
});

test('KIKI results header stays within the independently scrollable catalogue pane', () => {
  const modal = source('src/components/search/AiVisualPartSearchModal.tsx');
  const style = source('src/components/search/vision-camera-design.css');
  const layout = modal.indexOf('className="fv-catalog-sheet__layout"');
  const panel = modal.indexOf('className="fv-catalog-sheet__results"', layout);
  const header = modal.indexOf('className="fv-catalog-sheet__header"', layout);
  assert.ok(layout > 0 && panel > layout && header > panel);
  assert.ok(style.includes('.fv-catalog-sheet__results > .fv-catalog-sheet__header'));
  assert.ok(style.includes('.sp-vision-result-panel[data-sheet-expanded="true"]'));
});


test('desktop and mobile viewers allow taps only on server-detected crop proposals', () => {
  const modal = source('src/components/search/AiVisualPartSearchModal.tsx');
  const review = source('src/components/search/ImageRegionReview.tsx');
  const crop = source('src/components/search/AutomaticImageCrop.tsx');
  const cropStyles = source('src/components/search/automatic-image-crop.css');
  const styles = source('src/components/search/image-region-review.css');
  assert.ok(review.includes('<AutomaticImageCrop src={image} region={selectedRegion} candidateRegions={candidateRegions} onSelectRegion={onSelectRegion} status={status} />'));
  assert.ok(review.includes('data-region-mode="automatic"'));
  assert.ok(review.includes('candidateRegions={candidateRegions}'));
  assert.ok(review.includes('onSelectRegion={onSelectRegion}'));
  assert.ok(crop.includes('data-crop-ready={cropReady ? \'true\' : \'false\'}'));
  assert.ok(crop.includes('aria-label="تشخیص و برش خودکار قطعه"'));
  assert.ok(crop.includes('data-testid={\'forza-region-candidate-\' + (index + 1)}'));
  assert.ok(crop.includes('onClick={event => { framePointerDownRef.current = null; event.stopPropagation(); onSelectRegion?.(candidate); }}'));
  assert.ok(crop.includes('onPointerDown={handleFramePointerDown}'));
  assert.ok(crop.includes('Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 8'));
  assert.ok(crop.includes('aria-pressed={selected}'));
  assert.ok(crop.includes('کادر نارنجی و پیش‌نمایش'));
  assert.ok(crop.includes('جست‌وجو با تصویر کامل'));
  assert.ok(cropStyles.includes('pointer-events: none;'));
  assert.ok(cropStyles.includes('.forza-auto-crop__candidate'));
  assert.ok(cropStyles.includes('touch-action: manipulation'));
  assert.ok(cropStyles.includes('@media (max-width: 760px)'));
  assert.ok(styles.includes('data-sheet-level="half"'));
  assert.ok(!modal.includes('ImageRegionSelector'));
  assert.ok(!modal.includes('handleRegionSelection'));
  assert.ok(!modal.includes('onRegionChange'));
});


test('inline image workspace keeps exploratory family candidates visible when no confident match exists',()=>{
 const modal=source('src/components/search/AiVisualPartSearchModal.tsx');
 const review=source('src/components/search/ImageRegionReview.tsx');
 const start=modal.indexOf('const workspaceResults:VisionWorkspaceResult[]=');
 const end=modal.indexOf('const openVisionSku',start);
 const results=start>=0&&end>start?modal.slice(start,end):'';
 assert.ok(results.includes('(analysisResult?.modelSuggestions||[]).map(item=>({')));
 assert.ok(!results.includes("filter(item=>item.matchBasis!=='explore')"));
 assert.ok(review.includes("results.every(item=>item.matchBasis==='explore')"));
 assert.ok(review.includes('نزدیک‌ترین گزینه‌ها؛ تأیید نشده'));
});
