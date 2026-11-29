import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = (file: string) => readFileSync(file, 'utf8');

const categoryPage = source('src/pages/CategoryPage.tsx');
const mockGenerator = source('src/data/mockGenerator.ts');
const searchPage = source('src/pages/SearchPage.tsx');
const header = source('src/components/layout/Header.tsx');
const productPage = source('src/pages/PopdProductDetailPage.tsx');
const nonBeltGrid = source('src/components/product/NonBeltFamilyGrid.tsx');
const nonBeltDisplay = source('src/utils/nonBeltFamilyDisplay.ts');
const visionModal = source('src/components/search/AiVisualPartSearchModal.tsx');
const identificationPage = source('src/components/search/PartIdentificationProvider.tsx');
const bottomBar = source('src/components/layout/MobileBottomBar.tsx');
const imageReview = source('src/components/search/ImageRegionReview.tsx');
const automaticCrop = source('src/components/search/AutomaticImageCrop.tsx');
const cropStyles = source('src/components/search/automatic-image-crop.css');
const floatingButton = source('src/components/common/AiFloatingButton.tsx');
const categoryCards = source('src/pages/ExcelMenuCategoryPage.tsx');

test('legacy category URLs are retired and approved POPD category slugs remain available', () => {
  assert.match(categoryPage, /excel-v2-\[0-9\]\+-\[0-9\]\+/);
  assert.match(categoryPage, /Navigate to=\{\`\/categories/);
  assert.doesNotMatch(categoryPage, /LegacyCategoryPage|PulleyCatalogPage|PulleyCategoryRoute/);
});

test('family and SKU searches resolve to different canonical product routes', () => {
  assert.match(mockGenerator, /export function searchProductsBySkuCode/);
  assert.match(mockGenerator, /const skuCodeMatches = searchProductsBySkuCode\(query, 6\)/);
  assert.match(searchPage, /searchProductsBySkuCode\(queryParam, 240\)/);
  assert.match(searchPage, /exactSkuResults\.length > 0/);
  assert.match(searchPage, /normalizeSkuCodeForSearch\(item\.skuCode\)/);
  assert.match(header, /getInstantSearchResults, normalizeSkuCodeForSearch/);
  assert.match(header, /\/direct-product\//);
});

test('a variant-code URL opens a single non-belt SKU page while its family URL lists all SKUs', () => {
  assert.match(productPage, /pathMatchedVariant = visibleVariants\.find/);
  assert.match(productPage, /singleSkuMode=\{Boolean\(pathMatchedVariant\)\}/);
  assert.match(nonBeltGrid, /data-testid="nonbelt-sku-detail"/);
  assert.match(nonBeltGrid, /بازگشت به خانواده/);
  assert.match(nonBeltGrid, /تصویر اختصاصی برای این SKU ثبت نشده است/);
});

test('vision product navigation preserves the scan session and creates family then SKU history entries', () => {
  assert.match(visionModal, /saveVisionNavigationSnapshot/);
  assert.match(visionModal, /getVisionNavigationSnapshot/);
  assert.match(visionModal, /restoreVision: true/);
  assert.match(visionModal, /navigate\('\/product\/' \+ encodeURIComponent\(family\)/);
  assert.match(visionModal, /navigate\('\/product\/' \+ encodeURIComponent\(skuCode\)/);
  assert.match(visionModal, /navigate\('\/direct-product\/'/);
  assert.match(visionModal, /Boolean\(item\.code\)/);
  assert.match(identificationPage, /if \(routeState\.returnTo\) navigate\(routeState\.returnTo, \{ replace: true \}\)/);
});

test('the mobile scanner uses one dedicated camera route and does not reopen a second modal', () => {
  assert.match(bottomBar, /navigate\("\/identify-part\?camera=1"/);
  assert.match(bottomBar, /clearVisionNavigationSnapshot\(\)/);
  assert.doesNotMatch(bottomBar, /usePartIdentificationAction|open-mobile-support/);
  assert.match(identificationPage, /initialCamera=\{initialCamera\}/);
  assert.match(visionModal, /initialCameraStartedRef\.current/);
});

test('the image review opens at half height and keeps full-image fallback out of the error state', () => {
  assert.match(imageReview, /initialMobileSheetLevel = 'half'/);
  assert.match(imageReview, /useState<MobileSheetLevel>\(initialMobileSheetLevel\)/);
  assert.match(visionModal, /mobileSheetLevel/);
  assert.match(visionModal, /initialMobileSheetLevel=\{mobileSheetLevel\}/);
  assert.match(visionModal, /onMobileSheetLevelChange=\{setMobileSheetLevel\}/);
  assert.match(imageReview, /تصویر کامل با کاتالوگ تطبیق داده می‌شود/);
  assert.match(automaticCrop, /جست‌وجو با تصویر کامل/);
  assert.match(automaticCrop, /تصویر کامل بدون برش/);
  assert.match(cropStyles, /\.forza-auto-crop__image-stage[\s\S]*?align-items:\s*flex-start/);
  assert.match(cropStyles, /\.forza-auto-crop__proof\s*\{\s*order:\s*1/);
});

test('accounting and vitrin codes are displayed only for the selected SKU', () => {
  assert.match(productPage, /selectedVariant\.accountingCode \|\| \(selectedVariant\.code\.startsWith\('OWNER-'\) \? 'ثبت نشده' : selectedVariant\.code\)/);
  assert.match(productPage, /selectedVariant\.vitrinCode/);
  assert.match(productPage, /کد حسابداری/);
  assert.match(productPage, /کد ویترین/);
  assert.match(nonBeltGrid, /variant\.accountingCode \|\| variant\.code/);
  assert.match(nonBeltGrid, /variant\.vitrinCode/);
  assert.match(nonBeltDisplay, /variant\.vitrinCodeAliases/);
});

test('non-belt family thumbnails use one exact SKU image and never a text-based substitute', () => {
  assert.match(categoryCards, /const exactSkuPreviewImage = \(product\?: Product\)/);
  assert.match(categoryCards, /variant\.active !== false && variant\.images\?\.some\(Boolean\)/);
  assert.match(categoryCards, /const verifiedFamilyPreviewImage = \(product\?: Product\)/);
  assert.match(categoryCards, /productPreviewImage\(product, isBeltItem\)/);
  assert.match(categoryCards, /images: cardImage \? \[cardImage\] : \[\]/);
  assert.match(categoryCards, /disableSiteFallback/);
  assert.doesNotMatch(categoryCards, /resolveSiteFallbackByText/);
  assert.match(nonBeltGrid, /allItems\.find\(item => item\.hasRealPhoto && item\.uniqueImageUrl\)/);
  assert.doesNotMatch(nonBeltGrid, /product\.images\?\.find\(Boolean\)/);
});

test('the mobile purchase bar clears the bottom navigation and the obsolete support pop-up is removed', () => {
  assert.match(productPage, /bottom: 'calc\(88px \+ env\(safe-area-inset-bottom\)\)'/);
  assert.doesNotMatch(floatingButton, /store-help-launcher|LifeBuoy|open-mobile-support/);
});
