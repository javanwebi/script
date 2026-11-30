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
const layout = source('src/components/layout/Layout.tsx');
const app = source('src/App.tsx');
const routePreload = source('src/components/layout/RouteIntentPreload.tsx');
const floatingStyles = source('src/components/common/floating-quick-actions.css');
const productVariants = source('src/components/product/PopdProductVariants.tsx');
const directSkuPage = source('src/pages/DirectSkuDetailPage.tsx');
const legacyProductPage = source('src/pages/ProductDetailPage.tsx');
const categoryCards = source('src/pages/ExcelMenuCategoryPage.tsx');

test('legacy category URLs are retired and approved POPD category slugs remain available', () => {
  assert.match(categoryPage, /excel-v2-\[0-9\]\+-\[0-9\]\+/);
  assert.match(categoryPage, /Navigate to=\{\`\/categories/);
  assert.doesNotMatch(categoryPage, /LegacyCategoryPage|PulleyCatalogPage|PulleyCategoryRoute/);
});

test('family and SKU searches use one canonical product route', () => {
  assert.match(mockGenerator, /export function searchProductsBySkuCode/);
  assert.match(mockGenerator, /const skuCodeMatches = searchProductsBySkuCode\(query, 6\)/);
  assert.match(searchPage, /searchProductsBySkuCode\(queryParam, 240\)/);
  assert.match(searchPage, /exactSkuResults\.length > 0/);
  assert.match(searchPage, /normalizeSkuCodeForSearch\(item\.skuCode\)/);
  assert.match(header, /getInstantSearchResults, normalizeSkuCodeForSearch/);
  assert.match(header, /\/product\//);
  assert.doesNotMatch(header, /\/direct-product\//);
});

test('non-belt parts use the same family detail shell and exact SKU gallery as belts', () => {
  assert.doesNotMatch(productPage, /data-testid="nonbelt-modern-detail"/);
  assert.match(productPage, /data-testid="popd-product-detail"/);
  assert.match(productPage, /const nonBelt = isNonBeltFamilyProduct/);
  assert.match(productPage, /const isNonBeltSkuRoute = nonBelt/);
  assert.match(productPage, /data-testid="nonbelt-related-sku-links"/);
  assert.match(productPage, /id="related-sku-products"/);
  assert.match(productPage, /محصولات مشابه/);
  assert.doesNotMatch(productPage, /ابعاد دیگر همین قطعه/);
  assert.match(productPage, /<NonBeltFamilyGrid/);
  assert.match(productPage, /const isNonBeltProduct = isNonBeltFamilyProduct/);
  assert.match(productPage, /image\.scope === 'family' && image\.identityVerified === true/);
  assert.match(productPage, /const skuImages: ProductGalleryImage\[\] = \(selected\?\.images \|\| \[\]\)/);
  assert.match(productPage, /showAccountingCodes=\{!nonBelt\}/);
  assert.match(productVariants, /showAccountingCodes\?: boolean/);
  assert.match(productVariants, /showAccountingCodes = true/);
});

test('vision family and SKU navigation preserves the scan and uses a single canonical product route', () => {
  assert.match(visionModal, /saveVisionNavigationSnapshot/);
  assert.match(visionModal, /getVisionNavigationSnapshot/);
  assert.ok(visionModal.includes('restoreVision: true'));
  assert.ok(visionModal.includes("const target = skuCode || family"));
  assert.ok(visionModal.includes("navigate('/product/' + encodeURIComponent(target)"));
  assert.ok(visionModal.includes('Boolean(item.code || item.familyCode)'));
  assert.ok(visionModal.includes('includeNearest: false'));
});


test('legacy direct-product URLs and canonical SKU links both render the new product detail page', () => {
  assert.match(app, /path="\\/direct-product\\/:code" element={<ProductDetailPage \/>}/);
  assert.doesNotMatch(app, /DirectSkuDetailPage/);
  assert.match(routePreload, /'\\/product\\/:code': \\(\\) => import\\('..\\/..\\/pages\\/PopdProductDetailPage'\\)/);
  assert.match(routePreload, /'\\/direct-product\\/:code': \\(\\) => import\\('..\\/..\\/pages\\/PopdProductDetailPage'\\)/);
});

test('non-belt SKU sibling cards are shown below the product specification panel', () => {
  assert.match(productPage, /isNonBeltSkuRoute && visibleVariants.length > 1/);
  assert.match(productPage, /id="related-sku-products"/);
  assert.match(productPage, /visibleVariants\\.filter\\(\\(variant\\) => variant\\.code !== activeSkuCode\\)/);
  assert.match(productPage, /SKU مستقل/);
  assert.doesNotMatch(productPage, /ابعاد دیگر همین قطعه/);
});

test('FORZA floating prompt and chat clear the mobile sticky purchase actions', () => {
  assert.match(productPage, /sanat-popd-product-detail-open/);
  assert.match(floatingStyles, /body\\.sanat-popd-product-detail-open \\.storefront \\.store-ai-quick-actions/);
  assert.match(floatingStyles, /inset-block-end: calc\\(172px \\+ env\\(safe-area-inset-bottom\\)\\)/);
});

test('product routes render the storefront shell and a contextual FORZA popup with the supplied logo', () => {
  assert.match(layout, /isPortalProductDetailRoute/);
  assert.match(layout, /ForzaProductAssistantProvider/);
  assert.match(layout, /AiFloatingButton showAssistant=\{!location\.pathname\.startsWith\("\/cart"\)\}/);
  assert.match(floatingButton, /ForzaProductAssistantContext/);
  assert.match(floatingButton, /data-testid="forza-product-nudge"/);
  assert.match(floatingButton, /api\/ai\/consult-stream/);
  assert.match(floatingButton, /forza-logo-mark\.webp/);
  assert.doesNotMatch(productPage, /مشاوره تخصصی این محصول با FORZA/);
  assert.doesNotMatch(legacyProductPage, /مشاوره فنی با FORZA/);
  assert.doesNotMatch(directSkuPage, /استعلام و مشاوره با FORZA/);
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

test('non-belt customer UI hides accounting identifiers while quote payload retains them', () => {
  assert.match(productPage, /const displaySkuCode = nonBelt \? String\(selectedVariant\?\.vitrinCode \|\| ''\) : activeSkuCode/);
  assert.match(productPage, /showAccountingCodes=\{!nonBelt\}/);
  assert.match(productPage, /accountingCode: selectedVariant\?\.accountingCode/);
  assert.match(productVariants, /showAccountingCodes\s*\?\s*`کد حسابداری/);
  assert.doesNotMatch(productPage, /data-testid="part-forza-consult"/);
  assert.doesNotMatch(productPage, /data-testid="product-forza-consult"/);
});

test('non-belt family thumbnails use one exact SKU image and never a text-based substitute', () => {
  assert.match(categoryCards, /const exactSkuPreviewImage = \(product\?: Product\)/);
  assert.match(categoryCards, /variant\.active !== false && variant\.images\?\.some\(Boolean\)/);
  assert.match(categoryCards, /const verifiedFamilyPreviewImage = \(product\?: Product\)/);
  assert.match(categoryCards, /productPreviewImage\(product, isBeltItem\)/);
  assert.match(categoryCards, /images: cardImage \? \[cardImage\] : \[\]/);
  assert.match(categoryCards, /disableSiteFallback/);
  assert.doesNotMatch(categoryCards, /resolveSiteFallbackByText/);
  assert.match(nonBeltGrid, /buildNonBeltGridItems/);
  assert.match(nonBeltGrid, /مشاهده محصول و مشخصات این بُعد/);
  assert.match(nonBeltDisplay, /familyReferenceImages/);
  assert.match(nonBeltDisplay, /canShareNonBeltFamilyPhoto/);
  assert.doesNotMatch(nonBeltGrid, /کد حسابداری/);
});

test('the mobile purchase bar clears the bottom navigation and the obsolete support pop-up is removed', () => {
  assert.match(productPage, /bottom: 'calc\(88px \+ env\(safe-area-inset-bottom\)\)'/);
  assert.doesNotMatch(floatingButton, /store-help-launcher|LifeBuoy|open-mobile-support/);
});

test('FORZA preview contains exactly the owner-approved photo mappings, excluding other images', async () => {
  const {APPROVED_FORZA_VISION_FAMILIES, APPROVED_FORZA_VISION_IMAGES, filterApprovedForzaVisionImages} = await import('../src/utils/forzaVisionAllowlist');
  const manifest = JSON.parse(source('scripts/owner-catalog-corrections.json')).corrections;
  const expected = new Set<string>(['e(164).png','e(236).png','e(237).png']);
  for (const group of manifest) {
    if (group.imageScope === 'family') expected.add('e('+group.imageNumber+').png');
    else for (const v of group.variants) expected.add('e('+v.imageNumber+').png');
  }
  assert.deepEqual(new Set(APPROVED_FORZA_VISION_IMAGES), expected);
  assert.equal(expected.size, 19);
  assert.equal(APPROVED_FORZA_VISION_FAMILIES.length, 14);
  assert.equal(APPROVED_FORZA_VISION_FAMILIES.flatMap(f=>f.variants).length, 26);
  for(const group of manifest){
    const approved=APPROVED_FORZA_VISION_FAMILIES.find(f=>f.familyCode===group.familyCode);
    assert.ok(approved,'missing owner-confirmed family '+group.familyCode);
    for(const expected of group.variants){
      const variant: (typeof approved.variants)[number] | undefined = approved.variants.find(v=>v.code===expected.code);
      assert.ok(variant,'missing owner-confirmed SKU '+expected.code);
      assert.equal(variant.name||approved.familyName,expected.name,'exact SKU title '+expected.code);
    }
  }
  const rows = APPROVED_FORZA_VISION_FAMILIES.flatMap(f=>
    (f.scope==='family'
      ? [f.imageId,...(f.additionalImageIds||[])].map(imageId=>({imageId,code:undefined}))
      : f.variants.map(v=>({imageId:v.imageId!,code:v.code}))).map(v=>({
        id:v.imageId,url:'/storage/products/catalog/'+v.imageId,label:f.familyName,revision:'test',
        bindings:[{familyCode:f.familyCode,code:v.code,verified:true}]
      })));
  const accepted=filterApprovedForzaVisionImages([...rows,{
    id:'e(695).png' as typeof rows[number]['id'],url:'/storage/products/catalog/e(695).png',label:'not approved',revision:'test',
    bindings:[{familyCode:rows[0].bindings[0].familyCode,code:undefined,verified:true}]
  }]);
  assert.equal(accepted.length,19);
  assert.ok(accepted.every(row=>expected.has(row.id)));
  assert.equal(accepted.find(row=>row.id==='e(164).png')?.bindings[0].code,undefined);
  assert.equal(accepted.find(row=>row.id==='e(236).png')?.bindings[0].code,undefined);
  assert.equal(accepted.find(row=>row.id==='e(237).png')?.bindings[0].code,undefined);
  assert.equal(accepted.find(row=>row.id==='e(359).png')?.bindings[0].code,'39585');
  assert.equal(accepted.find(row=>row.id==='e(397).png')?.bindings[0].code,'39121');
  assert.equal(accepted.find(row=>row.id==='e(417).png')?.bindings[0].code,'34724');
  const exact=rows.find(row=>row.id==='e(359).png')!;
  assert.equal(filterApprovedForzaVisionImages([{...exact,bindings:[{...exact.bindings[0],code:'42396'}]}]).length,0);
});

test('three owner-confirmed pillow-block references map to one family and each dimension remains a separate SKU result', async () => {
  const { localModelSuggestions } = await import('../src/services/localModelSuggestions');
  const { localVisionResult } = await import('../src/services/localVision');
  const { filterApprovedForzaVisionProducts } = await import('../src/utils/forzaVisionAllowlist');
  const familyCode = 'PFAM-کفی-یاتاقان-صن-GENERIC--PILLOW-BLOCK-279';
  const familyImages = ['e(164).png', 'e(236).png', 'e(237).png'];
  const family = {
    code: familyCode,
    name: 'کفی کامل یاتاقان',
    categorySlug: 'excel-v2-13-2',
    imageScope: 'family-example',
    active: true,
    image: '/storage/products/catalog/e(236).png',
    images: familyImages.map(id => '/storage/products/catalog/' + id),
    galleryImages: familyImages.map((id, index) => ({
      id, url: '/storage/products/catalog/' + id, scope: 'family', identityVerified: true, order: index,
    })),
    variants: [
      { code: '10042', name: 'کفی کامل یاتاقان', size: '10×16', active: true, technicalSpecs: [{ key: 'ابعاد', value: '10×16 میلی‌متر' }] },
      { code: '37180', name: 'کفی کامل یاتاقان', size: '12×12', active: true, technicalSpecs: [{ key: 'ابعاد', value: '12×12 میلی‌متر' }] },
      { code: '40078', name: 'کفی کامل یاتاقان', size: '10×10', active: true, technicalSpecs: [{ key: 'ابعاد', value: '10×10 میلی‌متر' }] },
    ],
  } as any;
  const approvedProducts = filterApprovedForzaVisionProducts([family as any]);
  assert.equal(approvedProducts.length, 1);
  const expectedFamilyImageUrls = familyImages.map(id => '/storage/products/catalog/' + id).sort();
  assert.deepEqual([...approvedProducts[0].images].sort(), expectedFamilyImageUrls);
  assert.deepEqual((approvedProducts[0].galleryImages || []).map(image => image.url).sort(), expectedFamilyImageUrls);
  assert.ok(approvedProducts[0].galleryImages?.every(image => image.scope === 'family' && image.identityVerified === true));

  const row = {
    id: 'e(236).png', url: '/storage/products/catalog/e(236).png', label: family.name, revision: 'test',
    bindings: [{ familyCode, code: undefined, verified: true }],
  };
  const results = localModelSuggestions([{ row, score: 0.92, visualScore: 0.92 }], approvedProducts as any, [], 0.65);
  assert.deepEqual(results.map(item => item.code), ['10042', '37180', '40078']);
  assert.deepEqual(results.map(item => item.size), ['10×16', '12×12', '10×10']);
  assert.ok(results.every(item => item.imageScope === 'family'));
  assert.ok(results.every(item => item.reason.includes('هر بُعد SKU مستقل دارد')));

  const recognition = localVisionResult(
    [{ row, score: 0.92, visualScore: 0.92 }],
    approvedProducts as any,
    { total: 19, indexed: 19, ready: true },
    '/customer-upload',
  );
  assert.deepEqual(recognition.modelSuggestions?.map(item => item.code), ['10042', '37180', '40078']);
  assert.deepEqual(recognition.modelSuggestions?.map(item => item.size), ['10×16', '12×12', '10×10']);
  assert.deepEqual(recognition.similarCandidates, []);
  assert.ok(recognition.modelSuggestions?.every(item => item.imageScope === 'family'));

  const exactRow = { ...row, bindings: [{ familyCode, code: '10042', verified: true }] };
  const exactAndSiblings = localModelSuggestions([{ row: exactRow, score: 0.94, visualScore: 0.94 }], [family], [], 0.65);
  assert.equal(exactAndSiblings.find(item => item.code === '10042')?.imageScope, 'variant');
  assert.equal(exactAndSiblings.find(item => item.code === '37180')?.imageScope, 'family');
  assert.equal(exactAndSiblings.find(item => item.code === '40078')?.imageScope, 'family');

  const conflictingMaterial = {
    ...family,
    variants: [
      ...family.variants.slice(0, 2),
      { ...family.variants[2], technicalSpecs: [{ key: 'جنس', value: 'فولاد متفاوت' }] },
    ],
  };
  const conservative = localModelSuggestions([{ row: exactRow, score: 0.94, visualScore: 0.94 }], [conflictingMaterial], [], 0.65);
  assert.deepEqual(conservative.map(item => item.code), ['10042']);
});

test('depth-only non-belt differences share the verified family photo and preserve owner SKU order', async () => {
  const { canShareNonBeltFamilyPhoto } = await import('../src/utils/nonBeltFamilyDisplay');
  const { localModelSuggestions } = await import('../src/services/localModelSuggestions');
  const familyCode = 'PFAM-OWNER-IMAGE-276-UNDER-BELT-GUIDE-C';
  const family = {
    code: familyCode,
    name: 'ریل راهنما زیر تسمه c',
    categorySlug: 'excel-v2-6-1',
    active: true,
    variants: [
      {
        code: '33005',
        name: 'ریل راهنما زیر تسمه c',
        size: 'عمق زیر تسمه زیاد · ضخامت 1.5 میلی‌متر',
        active: true,
        technicalSpecs: [
          { key: 'ضخامت', value: '1.5 میلی‌متر' },
          { key: 'عمق زیر تسمه', value: 'زیاد' },
        ],
      },
      {
        code: '10812',
        name: 'ریل راهنما زیر تسمه c',
        size: 'عمق زیر تسمه کم · ضخامت 1.5 میلی‌متر',
        active: true,
        technicalSpecs: [
          { key: 'ضخامت', value: '1.5 میلی‌متر' },
          { key: 'عمق زیر تسمه', value: 'کم' },
        ],
      },
    ],
  } as any;
  assert.equal(canShareNonBeltFamilyPhoto(family), true);
  const row = {
    id: 'e(276).png',
    url: '/storage/products/catalog/e(276).png',
    label: family.name,
    revision: 'test',
    bindings: [{ familyCode, code: undefined, verified: true }],
  };
  const results = localModelSuggestions([{ row, score: 0.92, visualScore: 0.92 }], [family], [], 0.65);
  assert.deepEqual(results.map(item => item.code), ['33005', '10812']);
  assert.deepEqual(results.map(item => item.size), [
    'عمق زیر تسمه زیاد · ضخامت 1.5 میلی‌متر',
    'عمق زیر تسمه کم · ضخامت 1.5 میلی‌متر',
  ]);
  assert.ok(results.every(item => item.imageScope === 'family' && item.image === row.url));
});

test('site access migration and anonymous lock probes are included before production promotion', () => {
  const deploy=source('ops/deploy-single-port-vps.sh');
  const canary=source('ops/verify-single-port-canary.mjs');
  assert.ok(deploy.indexOf('20261129150000_site_access_gate.sql')>0);
  assert.ok(deploy.indexOf('20261129150000_site_access_gate.sql')<deploy.indexOf('===== PRIVATE CANARY WITHOUT A HOST PORT ====='));
  assert.match(canary,/PRIVATE_SITE_ACCESS_GATE_OK/);
  assert.match(deploy,/PUBLIC_SITE_LOCK_BYPASS/);
  assert.match(deploy,/CANARY_APPROVED_VISION_IMAGE_COUNT_MISMATCH/);
});
