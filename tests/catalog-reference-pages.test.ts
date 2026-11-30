import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

test('catalog reference API reads the engineered POPD archive without mutating catalog tables', () => {
  const api = read('server/catalogReferenceApi.ts');
  assert.match(api, /app_private\.source_archives/);
  assert.match(api, /github\/javanwebi\/POPD\/server\/data\/engineeredCatalog\.json/);
  assert.match(api, /resolvedAssignment/);
  assert.match(api, /identity_verified/);
  assert.doesNotMatch(api, /\b(?:INSERT\s+INTO|UPDATE\s+public\.catalog_|DELETE\s+FROM|ALTER\s+TABLE|DROP\s+TABLE)\b/i);
});

test('approved product display names stay exact for pillow base and C under-belt guide rail SKUs', () => {
  const api = read('server/catalogReferenceApi.ts');
  assert.match(api, /'33005': 'ریل راهنما زیر تسمه c'/);
  assert.match(api, /'10812': 'ریل راهنما زیر تسمه c'/);
  assert.match(api, /exactSkuDisplayName\(variant\.code, variant\.accountingCode\)/);
  assert.match(api, /exactSkuDisplayName\(skuCode, row\.accountingCode, row\.accounting_code\)/);
  const override = read('scripts/sync-popd-reference-archives.mjs');
  assert.match(override, /target\.name = String\(override\.newFamilyName\)/);
  const archiveTest = read('tests/portal-popd-reference-archive-sync.test.ts');
  assert.match(archiveTest, /newFamilyName: 'کفی کامل یاتاقان'/);
  assert.match(archiveTest, /assert\.equal\(target\.name, 'کفی کامل یاتاقان'\)/);
});

test('standalone engineered SKUs resolve through verified archive images and compatible family identity', () => {
  const api = read('server/catalogReferenceApi.ts');
  assert.match(api, /function directSkuVariant/);
  assert.match(api, /function directSkuProductPayload/);
  assert.ok(api.includes('const exactSku = snapshot.directSkus.find'));
  assert.ok(api.includes('canShareNonBeltFamilyPhoto(familyIdentity)'));
  assert.match(api, /scope: 'variant'/);
});

test('legacy family image aliases come from the pinned POPD archive, not a separate SQL table', () => {
  const api = read('server/catalogReferenceApi.ts');
  assert.match(api, /payload\.aliases/);
  assert.match(api, /for \(const \[legacyCode, alias\] of aliases\)/);
  assert.match(api, /normalizeCode\(alias\.newFamilyCode\)/);
  assert.doesNotMatch(api, /public\.catalog_family_aliases/);
});

test('POPD reference API is used for family detail while category appearance remains in SCRIPT', () => {
  const detail = read('src/pages/PopdProductDetailPage.tsx');
  const category = read('src/pages/CategoryPage.tsx');
  assert.match(detail, /\/api\/catalog\/reference\/product\//);
  assert.doesNotMatch(detail, /useCatalog\s*\(|CatalogContext/);
  assert.match(category, /from '\.\/ExcelMenuCategoryPage'/);
  assert.doesNotMatch(category, /PopdExcelMenuCategoryPage/);
});

test('category appearance stays in SCRIPT while every SKU detail route uses the unified POPD page', () => {
  const app = read('src/App.tsx');
  const wrapper = read('src/pages/CategoryPage.tsx');
  assert.match(app, /pages\/AllCategoriesPage/);
  assert.ok(app.includes('path="/direct-product/:code" element={<ProductDetailPage />}'));
  assert.doesNotMatch(app, /DirectSkuDetailPage/);
  assert.match(app, /pages\/PopdProductDetailPage/);
  assert.doesNotMatch(app, /PopdAllCategoriesPage/);
  assert.match(wrapper, /ExcelMenuCategoryPage/);
  assert.doesNotMatch(wrapper, /PopdExcelMenuCategoryPage/);
});

test('catalog price panel keeps POPD default-on persisted panel mode', () => {
  const hook = read('src/hooks/useCatalogPanelMode.ts');
  assert.match(hook, /sanatpish_panel_mode_v1/);
  assert.match(hook, /getItem\(PANEL_MODE_KEY\) !== '0'/);
});

test('belt family media can resolve canonical families through legacy family codes', () => {
  const media = read('src/utils/beltCatalogMedia.ts');
  assert.match(media, /legacyFamilyCodes/);
  assert.match(media, /hasVerifiedRealPhoto/);
});


test('POPD e869 SKU images are attached by exact SKU code while family artwork stays identity-verified', () => {
  const api = read('server/catalogReferenceApi.ts');
  const category = read('src/pages/PopdExcelMenuCategoryPage.tsx');
  const detail = read('src/pages/PopdProductDetailPage.tsx');
  const media = read('src/utils/beltCatalogMedia.ts');

  assert.match(api, /e869_linked_catalog\.json/);
  assert.match(api, /const isFamily = targetKind === 'family'/);
  assert.match(api, /const isUnassigned = targetKind === 'unassigned'/);
  assert.match(api, /e869ImageBySku\.get\(variantKey\)/);
  assert.match(api, /!e869ImageUrls\.has\(urlKey\) \|\| explicitE869FamilyOwner === familyKey/);
  assert.match(api, /e869ImageUrls\.has\(imageUrlKey\)/);
  assert.match(api, /const images = e869Image \? \[e869Image\] : \[\]/);
  assert.match(api, /e869Assignments\.length !== 869/);
  assert.match(api, /Number\(e869Payload\?\.unassignedImages\) !== unassignedE869ImageCount/);
  assert.doesNotMatch(api, /unassignedE869ImageCount !== 1/);
  assert.match(api, /Number\(e869Payload\?\.variantSkusLinked\) !== e869ImageBySku\.size/);
  assert.match(api, /Number\(e869Payload\?\.familyImagesLinked\) !== e869FamilyImageByUrl\.size/);
  assert.match(api, /e869FamilyImageByUrl\.get\(urlKey\)/);
  assert.match(api, /missingActiveE869Skus/);
  assert.match(api, /image\.scope === 'family'/);
  assert.match(api, /image\.identityVerified === true/);
  assert.match(api, /const isBeltFamily = isAuditedBeltProduct\(product\)/);
  assert.match(api, /const skuPreviewImage = updatedVariants\.find/);
  assert.match(api, /const displayImages = isBeltFamily/);
  assert.match(api, /product\.images = displayImages/);
  assert.match(api, /product\.image = displayImages\[0\] \|\| ''/);
  assert.match(api, /function materializeReferenceVariantGalleryRows\\(product: Product\\)/);
  assert.match(api, /product\\.galleryImages = materializeReferenceVariantGalleryRows\\(/);
  assert.match(api, /scope: 'variant'/);
  assert.match(api, /identityVerified: true/);
  assert.match(api, /variantCode,/);
  const card = read('src/components/product/ProductCard.tsx');
  assert.match(card, /isPopdCatalogProduct/);
  assert.match(card, /!rawPrimaryImage && !beltFamilyMedia\?\.primaryThumbnail/);
  assert.match(card, /disableFallback=\{disableImageFallback\}/);
  assert.match(api, /familyImageOwnersByUrl/);
  assert.match(api, /owners\.size === 1/);
  assert.doesNotMatch(api, /galleryByVariant/);
  assert.doesNotMatch(api, /product\.image = familyImages\[0\] \|\| product\.image/);
  assert.doesNotMatch(category, /resolveSiteProductImage/);
  assert.match(category, /تصویر معتبر ثبت نشده/);
  assert.doesNotMatch(detail, /resolveSiteProductImage/);
  assert.match(detail, /تصویر مرجع خانواده/);
  assert.match(detail, /disableFallback=\{true\}/);
  assert.match(detail, /image\.scope === 'variant'/);
  assert.match(detail, /String\(image\.variantCode \|\| ''\)\.toLowerCase\(\) === activeSkuCode\.toLowerCase\(\)/);
  // Family artwork is sourced from the pinned POPD media manifest, never a DB thumbnail.
  assert.match(media, /popdMedia\.families\[clean\]/);
  assert.match(media, /const hasVerifiedRealPhoto = familyPhotos\.length > 0/);
  assert.match(media, /existingDbImage: null/);
  assert.match(media, /familyPhotos,/);
  assert.match(media, /hasVerifiedSpecSheet: hasVerifiedRealPhoto/);
  assert.match(media, /familyMedia\.familyPhotos\.forEach/);
  assert.match(media, /activeSkuMedia\?\.realProductImage && activeSkuMedia\.profileDrawingWebp/);
  const nonBelt = read('src/components/product/NonBeltFamilyGrid.tsx');
  assert.match(nonBelt, /images: uniqueImageUrl \? \[uniqueImageUrl\] : \[\]/);
  assert.match(nonBelt, /image: uniqueImageUrl \|\| undefined/);
  assert.doesNotMatch(nonBelt, /product\.images\?\.slice\(0, 1\)/);
});

test('exact e869 SKU images are exposed as variant-scoped detail gallery rows without becoming family artwork', async () => {
  const { materializeReferenceVariantGalleryRows } = await import('../server/catalogReferenceApi.ts');
  const product = {
    code: 'PFAM-PILLOW-TEST',
    images: ['/storage/products/catalog/e(164).png'],
    galleryImages: [],
    variants: [
      { code: '10042', images: ['/storage/products/catalog/e(164).png'] },
      { code: '37180', images: ['/storage/products/catalog/e(236).png'] },
      { code: '40078', images: ['/storage/products/catalog/e(237).png'] },
    ],
  } as any;
  const gallery = materializeReferenceVariantGalleryRows(product);
  assert.deepEqual(
    gallery.map((image) => [image.scope, image.variantCode, image.url, image.identityVerified]),
    [
      ['variant', '10042', '/storage/products/catalog/e(164).png', true],
      ['variant', '37180', '/storage/products/catalog/e(236).png', true],
      ['variant', '40078', '/storage/products/catalog/e(237).png', true],
    ],
  );
  assert.deepEqual(product.images, ['/storage/products/catalog/e(164).png']);
  assert.ok(gallery.every((image) => image.scope === 'variant'));
  assert.equal(
    materializeReferenceVariantGalleryRows({ ...product, galleryImages: gallery }).length,
    3,
    'rebuilding the same snapshot must not duplicate exact SKU gallery rows',
  );
});

test('legacy family image rows are attached by their original family code', () => {
  const api = read('server/catalogReferenceApi.ts');
  assert.match(api, /legacyCodesByCanonical/);
  assert.match(api, /attachGallery\(galleryByFamily\.get\(candidate\)\)/);
  assert.doesNotMatch(api, /familyByOldCode\.get\(directKey\)/);
});



test('category artwork mapping remains the existing SCRIPT design', () => {
  const artwork = read('src/utils/excelCategoryCatalog.ts');
  assert.match(artwork, /excel-v2-1-1.*timingBeltHero/);
  assert.match(artwork, /excel-v2-2-1.*categories\.conveyor/);
  assert.doesNotMatch(artwork, /excel-v2-1-5/);
});

test('POPD reference API exposes only the exact 40-category, 14-group hierarchy and ignores legacy active categories', () => {
  const api = read('server/catalogReferenceApi.ts');
  assert.match(api, /const approvedCategorySlugs = fallbackCategories\.map/);
  assert.match(api, /categoryRes\.rows\.filter/);
  assert.match(api, /fallbackGroups\.flatMap/);
  assert.match(api, /categorySlugs: \[\.\.\.group\.categorySlugs\]/);
  assert.doesNotMatch(api, /activeCategorySlugs/);
  assert.doesNotMatch(api, /dbGroup\?\.categorySlugs/);
  assert.match(api, /fallbackCategories\.length !== 40/);
  assert.match(api, /fallbackGroups\.length !== 14/);
  assert.match(api, /metadata\.children/);
  assert.match(api, /hasMetadataChildren \? metadataChildren/);
  assert.match(api, /hasMetadataSubcategories/);
  assert.match(api, /categoryRowsBySlug\.get\(slug\)/);
  assert.match(api, /activeVerifiedVariantImageUrls/);
  assert.match(api, /verifiedVariantImageCount: activeVerifiedVariantImageUrls\.size/);
  assert.match(api, /categoryRows\.map\(\(dbCategory: any\)/);
});

test('reference catalog reports only attached artwork and preserves legacy product routes', () => {
  const api = read('server/catalogReferenceApi.ts');
  const detail = read('src/pages/PopdProductDetailPage.tsx');
  assert.match(api, /activeVerifiedFamilyImageUrls/);
  assert.match(api, /for \(const image of product\.galleryImages \|\| \[\]\)/);
  assert.match(api, /image\.scope === 'family' && image\.identityVerified === true && image\.url/);
  assert.match(api, /verifiedFamilyImageCount: activeVerifiedFamilyImageUrls\.size/);
  assert.doesNotMatch(api, /for \(const url of product\.images \|\| \[\]\) \{\s*if \(url\) activeVerifiedFamilyImageUrls\.add\(url\)/);
  assert.doesNotMatch(detail, /LegacyProductDetailPage/);
  assert.match(detail, /export const ProductDetailPage/);
  assert.match(detail, /setStatus\('not-found'\)/);
});


test('POPD 869-image release is staged for canary and used by both product and vision image readers', () => {
  const storage = read('server/productImageStorage.ts');
  const server = read('server.ts');
  const sync = read('scripts/sync-popd-catalog-images.mjs');
  const deploy = read('ops/deploy-single-port-vps.sh');
  assert.match(storage, /CATALOG_IMAGE_READ_DIR/);
  assert.match(storage, /CATALOG_IMAGE_READ_DIR_MISSING/);
  assert.ok(server.includes('activeCatalogDirectory(productStorageDirectory())'));
  assert.ok(sync.includes('CATALOG_IMAGE_RELEASE_ID'));
  assert.ok(sync.includes('CATALOG_IMAGE_ACTIVATE !== "false"'));
  assert.ok(deploy.includes('node scripts/sync-popd-catalog-images.mjs'));
  assert.ok(deploy.includes('CATALOG_IMAGE_READ_DIR=$POPD_CATALOG_IMAGE_RELEASE_DIR'));
  assert.ok(deploy.includes('CATALOG_IMAGE_ACTIVATE=false'));
  const imageStageStart = deploy.indexOf('STAGE AND VERIFY PINNED POPD');
  const imageStageEnd = deploy.indexOf('echo "POPD_CATALOG_IMAGE_RELEASE_STAGED=', imageStageStart);
  const imageStage = deploy.slice(imageStageStart, imageStageEnd);
  assert.ok(imageStage.includes('PRODUCT_STORAGE_DIR=$POPD_CATALOG_STORAGE_ROOT'));
  assert.ok(!imageStage.includes('--env-file "$ENV_FILE"'), 'image-only staging must not receive application secrets');
});


test('missing verified POPD family photos are synced from the pinned source before builds', () => {
  const pkg = JSON.parse(read('package.json'));
  const sync = read('scripts/sync-popd-family-images.mjs');
  assert.ok(pkg.scripts.prebuild.includes('scripts/sync-popd-family-images.mjs'));
  assert.ok(pkg.scripts.predev.includes('scripts/sync-popd-family-images.mjs'));
  assert.ok(pkg.scripts['pretest:portal'].includes('scripts/sync-popd-family-images.mjs'));
  assert.match(sync, /7ef864ad5832da7266b92f73f4e1b172ca7df44f/);
  assert.ok(sync.includes('images=${ASSETS.length}'));
  assert.match(sync, /gitBlobSha/);
  assert.match(sync, /POPD_FAMILY_IMAGE_SHA_MISMATCH/);
});


test('Excel menu category pages use the authoritative POPD reference payload for families and products', () => {
  const page = read('src/pages/ExcelMenuCategoryPage.tsx');
  const api = read('server/catalogReferenceApi.ts');
  assert.match(page, /\/api\/catalog\/reference\/menu-category\//);
  assert.match(page, /isValidMenuResponse\(body, slug\)/);
  assert.match(page, /Array\.isArray\(response\.products\)/);
  assert.match(page, /\(activeData\?\.products \|\| \[\]\)/);
  assert.doesNotMatch(page, /getAllProducts\(\)/);
  assert.doesNotMatch(page, /\/api\/catalog\/menu-category\//);
  assert.match(api, /function categoryPayload\(snapshot: Snapshot, slug: string\)/);
  assert.match(api, /matchedProducts\.push\(/);
  assert.match(api, /products: matchedProducts/);
  assert.match(api, /snapshot\.assignmentsByFamily\.get\(product\.code\)/);
});


test('all category surfaces derive subnavigation only from POPD family assignments and archive-owned direct SKUs', () => {
  const api = read('server/catalogReferenceApi.ts');
  const detail = read('src/pages/ExcelMenuCategoryPage.tsx');
  const directory = read('src/pages/AllCategoriesPage.tsx');
  const megaMenu = read('src/components/catalog/ReferenceMegaMenu.tsx');

  assert.match(api, /function buildReferenceCategoryChildren\(/);
  assert.match(api, /function referenceCategoryTaxonomy\(snapshot: Snapshot, category: Category\)/);
  assert.match(api, /snapshot\.products\.flatMap/);
  assert.match(api, /snapshot\.directSkuAssignments/);
  assert.match(api, /payload\.directSkus/);
  assert.doesNotMatch(api, /from public\.catalog_direct_skus/);
  assert.match(api, /const children = buildReferenceCategoryChildren\(\[\.\.\.familyAssignments, \.\.\.directSkuAssignments\]\)/);
  assert.match(api, /children,\s*subcategories: children\.map\(\(node\) => node\.name\)/);
  assert.doesNotMatch(api, /referenceChildren\.length\s*\?/);
  assert.match(api, /categories: snapshot\.categories\.map\(\(category\) => referenceCategoryTaxonomy\(snapshot, category\)\)/);
  assert.match(api, /standaloneDirectSkuRows: directSkus\.length/);
  assert.match(api, /directSkus: snapshot\.directSkus\.filter/);
  assert.match(detail, /const directSkus = activeData\?\.directSkus \|\| \[\]/);
  assert.doesNotMatch(detail, /useDirectSkus\(slug\)/);

  assert.match(detail, /\/api\/catalog\/reference\/menu-category\//);
  assert.match(directory, /\/api\/catalog\/reference\/categories/);
  assert.match(directory, /\/api\/catalog\/reference\/navigation-groups/);
  assert.match(megaMenu, /\/api\/catalog\/reference\/categories/);
  assert.match(megaMenu, /\/api\/catalog\/reference\/navigation-groups/);
});
