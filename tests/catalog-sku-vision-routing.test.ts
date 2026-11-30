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
  assert.match(source('server.ts'), /localVisionResult\\(strictHits,products,coverage,'',threshold,query,true\\)/);
  assert.match(source('server.ts'), /recognitionCorpus=corpus\\.filter\\(row=>approvedCandidates\\.skuIds\\.has\\(row\\.id\\)\\)/);
  assert.match(source('server.ts'), /retrievePartPhotos\\(observationKey,uploaded\\.buffer,recognitionCorpus,publishImage\\)/);
  assert.ok(source('server.ts').includes('scanEveryCatalogImage({query:uploaded.buffer,images:comparisonCorpus'));
  assert.match(source('server.ts'), /approvedCatalog\\.images\\.filter\\(image=>approvedCandidates\\.skuIds\\.has\\(image\\.id\\)\\)/);
  assert.match(source('server.ts'), /FORZA read-only agent requires exact SKU-owned photos only/);
});


test('legacy direct-product URLs and canonical SKU links both render the new product detail page', () => {
  assert.ok(app.includes('path="/direct-product/:code" element={<ProductDetailPage />}'));
  assert.doesNotMatch(app, /DirectSkuDetailPage/);
  assert.ok(routePreload.includes("'/product/:code': () => import('../../pages/PopdProductDetailPage')"));
  assert.ok(routePreload.includes("'/direct-product/:code': () => import('../../pages/PopdProductDetailPage')"));
});

test('non-belt SKU sibling cards are shown below the product specification panel', () => {
  assert.match(productPage, /isNonBeltSkuRoute && visibleVariants.length > 1/);
  assert.match(productPage, /id="related-sku-products"/);
  assert.ok(productPage.includes('visibleVariants.filter((variant) => variant.code !== activeSkuCode)'));
  assert.match(productPage, /SKU مستقل/);
  assert.doesNotMatch(productPage, /ابعاد دیگر همین قطعه/);
});

test('FORZA floating prompt and chat clear the mobile sticky purchase actions', () => {
  assert.match(productPage, /sanat-popd-product-detail-open/);
  assert.ok(floatingStyles.includes('body.sanat-popd-product-detail-open .storefront .store-ai-quick-actions'));
  assert.ok(floatingStyles.includes('inset-block-end: calc(172px + env(safe-area-inset-bottom))'));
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
  assert.doesNotMatch(productPage, /LegacyProductDetailPage/);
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
  assert.match(nonBeltGrid, /مشاهده محصول مستقل و مشخصات SKU/);
  assert.match(nonBeltDisplay, /familyReferenceImages/);
  assert.match(nonBeltDisplay, /canShareNonBeltFamilyPhoto/);
  assert.doesNotMatch(nonBeltGrid, /کد حسابداری/);
});

test('the mobile purchase bar clears the bottom navigation and the obsolete support pop-up is removed', () => {
  assert.match(productPage, /bottom: 'calc\(88px \+ env\(safe-area-inset-bottom\)\)'/);
  assert.doesNotMatch(floatingButton, /store-help-launcher|LifeBuoy|open-mobile-support/);
});

test('FORZA preview recognizes only 14 exact SKU photos while five family photos stay display-only', async () => {
  const {
    APPROVED_FORZA_VISION_FAMILIES,
    APPROVED_FORZA_VISION_IMAGES,
    APPROVED_FORZA_VISION_SKU_IMAGES,
    APPROVED_FORZA_VISION_FAMILY_IMAGES,
    filterApprovedForzaVisionImages,
    filterApprovedForzaVisionCatalogItems,
  } = await import('../src/utils/forzaVisionAllowlist');
  const expectedAll = new Set<string>([
    'e(164).png','e(236).png','e(237).png','e(276).png','e(283).png','e(291).png',
    'e(318).png','e(323).png','e(331).png','e(344).png','e(351).png','e(354).png',
    'e(356).png','e(359).png','e(385).png','e(393).png','e(397).png','e(414).png','e(417).png',
  ]);
  const expectedSku = new Set<string>(APPROVED_FORZA_VISION_SKU_IMAGES);
  const expectedFamily = new Set<string>(APPROVED_FORZA_VISION_FAMILY_IMAGES);
  assert.deepEqual(new Set(APPROVED_FORZA_VISION_IMAGES), expectedAll);
  assert.deepEqual(new Set([...expectedSku,...expectedFamily]),expectedAll);
  assert.equal(expectedAll.size,19);
  assert.equal(expectedSku.size,14);
  assert.equal(expectedFamily.size,5);
  assert.equal(APPROVED_FORZA_VISION_FAMILIES.length,14);
  assert.equal(APPROVED_FORZA_VISION_FAMILIES.flatMap(f=>f.variants).length,26);
  assert.equal(APPROVED_FORZA_VISION_FAMILIES.filter(f=>f.scope==='variant').length,9);
  assert.equal(APPROVED_FORZA_VISION_FAMILIES.filter(f=>f.scope==='family').length,5);
  const catalogItems=APPROVED_FORZA_VISION_FAMILIES.flatMap(f=>f.variants.map(v=>({
    code:v.code,familyCode:f.familyCode,name:v.name||f.familyName,
    image:'/storage/products/catalog/'+(f.scope==='variant' ? v.imageId : f.imageId),
  })));
  const recognitionItems=filterApprovedForzaVisionCatalogItems(catalogItems);
  assert.equal(recognitionItems.length,14);
  assert.ok(recognitionItems.every(item=>expectedSku.has(item.image.split('/').pop()||'')));

  type VisionRow = {
    id:string;url:string;label:string;revision:string;
    bindings:Array<{familyCode:string;code?:string;verified:boolean}>;
  };
  const rows:VisionRow[] = [];
  for (const f of APPROVED_FORZA_VISION_FAMILIES) {
    if (f.scope === 'family') {
      rows.push({
        id:f.imageId,url:'/storage/products/catalog/'+f.imageId,label:f.familyName,revision:'test',
        bindings:[{familyCode:f.familyCode,verified:false}],
      });
      continue;
    }
    for (const v of f.variants) {
      if (!v.imageId) continue;
      rows.push({
        id:v.imageId,url:'/storage/products/catalog/'+v.imageId,label:f.familyName,revision:'test',
        bindings:[{familyCode:f.familyCode,code:v.code,verified:true}],
      });
    }
  }
  assert.equal(rows.length,19);
  const accepted=filterApprovedForzaVisionImages(rows);
  assert.equal(accepted.length,14);
  assert.deepEqual(new Set(accepted.map(row=>row.id)),expectedSku);
  const bindingCode = (imageId: string) => accepted.find(row => row.id === imageId)?.bindings[0]?.code;
  assert.equal(bindingCode('e(164).png'),'10042');
  assert.equal(bindingCode('e(236).png'),'37180');
  assert.equal(bindingCode('e(237).png'),'40078');
  assert.equal(bindingCode('e(359).png'),'39585');
  assert.equal(bindingCode('e(397).png'),'39121');
  assert.equal(bindingCode('e(417).png'),'34724');
  assert.equal(bindingCode('e(276).png'),undefined);

  const exact=rows.find(row=>row.id==='e(359).png')!;
  assert.equal(filterApprovedForzaVisionImages([{...exact,bindings:[{...exact.bindings[0],code:'42396'}]}]).length,0);
  const family=rows.find(row=>row.id==='e(276).png')!;
  assert.equal(filterApprovedForzaVisionImages([family]).length,0);
  assert.equal(filterApprovedForzaVisionImages([{...family,bindings:[{...family.bindings[0],code:'33005'}]}]).length,0);
  const shared=rows.find(row=>row.id==='e(164).png')!;
  assert.equal(filterApprovedForzaVisionImages([{...shared,bindings:[...shared.bindings,{familyCode:'OTHER-FAMILY',code:'OTHER-SKU',verified:true}]}]).length,0);
});

test('each pillow-block SKU photo stays bound to one SKU and a match shows all three dimension-specific SKUs', async () => {
  const { localModelSuggestions } = await import('../src/services/localModelSuggestions');
  const { localVisionResult } = await import('../src/services/localVision');
  const { filterApprovedForzaVisionProducts } = await import('../src/utils/forzaVisionAllowlist');
  const familyCode = 'PFAM-کفی-یاتاقان-صن-GENERIC--PILLOW-BLOCK-279';
  const skuImages = [
    { code:'10042', id:'e(164).png', size:'10×16', model:'تلاویز' },
    { code:'37180', id:'e(236).png', size:'12×12', model:'تلویز' },
    { code:'40078', id:'e(237).png', size:'10×10', model:'تلاویز' },
  ];
  const family = {
    code: familyCode,
    name: 'کفی کامل یاتاقان',
    categorySlug: 'excel-v2-13-2',
    imageScope: 'mixed',
    active: true,
    image: '/storage/products/catalog/e(164).png',
    images: [],
    galleryImages: skuImages.map((item,index) => ({
      id:item.id,url:'/storage/products/catalog/'+item.id,scope:'variant',
      variantCode:item.code,identityVerified:true,order:index,
    })),
    variants: skuImages.map(item => ({
      code:item.code,name:'کفی کامل یاتاقان',size:item.size,model:item.model,active:true,
      images:['/storage/products/catalog/'+item.id],
      technicalSpecs:[{key:'ابعاد',value:item.size+' میلی‌متر'}],
    })),
  } as any;
  const approvedProducts = filterApprovedForzaVisionProducts([family as any]);
  assert.equal(approvedProducts.length,1);
  assert.deepEqual(approvedProducts[0].images,[]);
  assert.deepEqual((approvedProducts[0].galleryImages||[]).map(image=>image.scope),['variant','variant','variant']);
  assert.deepEqual((approvedProducts[0].galleryImages||[]).map(image=>image.variantCode),['10042','37180','40078']);
  assert.deepEqual(approvedProducts[0].variants?.map(variant=>variant.images?.[0]),skuImages.map(item=>'/storage/products/catalog/'+item.id));

  const hits = skuImages.map((item,index) => ({
    row:{
      id:item.id,url:'/storage/products/catalog/'+item.id,label:family.name,revision:'test',
      bindings:[{familyCode,code:item.code,verified:true}],
    },
    score:0.92-index*0.005,visualScore:0.92-index*0.005,
  }));
  for (const item of skuImages) {
    const hit = hits.find(candidate=>candidate.row.id===item.id)!;
    const one = localModelSuggestions([hit],approvedProducts as any,[],0.65);
    assert.deepEqual(one.map(result=>result.code).sort(),['10042','37180','40078']);
    const exact=one.find(result=>result.code===item.code)!;
    assert.equal(exact.size,item.size);
    assert.equal(exact.image,'/storage/products/catalog/'+item.id);
    assert.equal(exact.imageScope,'variant');
    assert.equal(exact.matchBasis,'visual');
    assert.ok(one.filter(result=>result.code!==item.code).every(result=>result.matchBasis==='family'));
  }
  const recognition = localVisionResult(
    hits as any,
    approvedProducts as any,
    { total:869,indexed:869,ready:true },
    '/customer-upload',
  );
  assert.deepEqual(recognition.modelSuggestions?.map(item=>item.code),['10042','37180','40078']);
  assert.deepEqual(recognition.modelSuggestions?.map(item=>item.size),['10×16','12×12','10×10']);
  assert.deepEqual(recognition.similarCandidates?.map(item=>item.code),['10042','37180','40078']);
  assert.ok(recognition.similarCandidates?.every(item=>item.imageScope==='variant'));
  assert.deepEqual(recognition.catalogImageMatches?.map(item=>item.bindings[0].code),['10042','37180','40078']);

  const familyOnlyRow = {
    id:'e(164).png',url:'/storage/products/catalog/e(164).png',label:family.name,revision:'test',
    bindings:[{familyCode,code:undefined,verified:true}],
  };
  assert.deepEqual(localModelSuggestions([{row:familyOnlyRow,score:0.99,visualScore:0.99}],[family],[],0.65),[]);
  const familyOnlyRecognition=localVisionResult(
    [{row:familyOnlyRow,score:0.99,visualScore:0.99}] as any,
    [family] as any,{total:869,indexed:869,ready:true},'/customer-upload',
  );
  assert.deepEqual(familyOnlyRecognition.modelSuggestions,[]);
  assert.deepEqual(familyOnlyRecognition.catalogImageMatches,[]);
});

test('owner-approved family photos return every active SKU without claiming exact dimension matches', async () => {
  const { canShareNonBeltFamilyPhoto } = await import('../src/utils/nonBeltFamilyDisplay');
  const { localModelSuggestions } = await import('../src/services/localModelSuggestions');
  const familyCode = 'PFAM-OWNER-IMAGE-276-UNDER-BELT-GUIDE-C';
  const family = {
    code: familyCode,
    name: 'ریل راهنما زیر تسمه c',
    categorySlug: 'excel-v2-6-1',
    imageScope: 'family-example',
    image: '/storage/products/catalog/e(276).png',
    images: ['/storage/products/catalog/e(276).png'],
    galleryImages: [{
      id:'family-e276',url:'/storage/products/catalog/e(276).png',scope:'family',
      identityVerified:true,familyCode,title:'ریل راهنما زیر تسمه c',order:0,
    }],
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
    bindings: [{ familyCode, code: undefined, verified: false }],
  };
  const results = localModelSuggestions([{ row, score: 0.92, visualScore: 0.92 }], [family], [], 0.65);
  assert.deepEqual(results.map(item=>item.code).sort(), ['10812','33005']);
  assert.ok(results.every(item=>item.matchBasis==='family'&&item.imageScope==='family'));
  assert.ok(results.every(item=>item.image==='/storage/products/catalog/e(276).png'));
  assert.ok(results.every(item=>!item.visualScore));
});

test('site access migration and anonymous lock probes are included before production promotion', () => {
  const deploy=source('ops/deploy-single-port-vps.sh');
  const canary=source('ops/verify-single-port-canary.mjs');
  assert.ok(deploy.indexOf('20261129150000_site_access_gate.sql')>0);
  assert.ok(deploy.indexOf('20261129150000_site_access_gate.sql')<deploy.indexOf('===== PRIVATE CANARY WITHOUT A HOST PORT ====='));
  assert.match(canary,/PRIVATE_SITE_ACCESS_GATE_OK/);
  assert.match(deploy,/PUBLIC_SITE_LOCK_BYPASS/);
  assert.match(deploy, /CANARY_FULL_CORPUS_OR_APPROVED_ONLY_POLICY_MISMATCH/);
});
