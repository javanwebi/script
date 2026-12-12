import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const page = readFileSync('src/pages/ProductsPage.tsx', 'utf8');
const pulleyPage = readFileSync('src/pages/PulleyCatalogPage.tsx', 'utf8');
const styles = readFileSync('src/pages/products-page-premium.css', 'utf8');
const routes = readFileSync('src/App.tsx', 'utf8');

test('products page keeps its canonical route and the homepage/customer panels remain separate', () => {
  assert.match(routes, /<Route path="\/products" element={<ProductsPage \/>} \/>/);
  assert.match(routes, /<Route path="\/" element={<HomePage \/>} \/>/);
  assert.match(routes, /path="\/consumer-dashboard/);
  assert.match(routes, /path="\/account/);
});

test('catalogue hero uses an existing industrial asset and real catalogue counts', () => {
  assert.match(page, /STORE_ASSETS\.heroBanner/);
  assert.match(page, /CATALOGUE_SKU_COUNT/);
  assert.match(page, /allProducts\.length/);
  assert.match(page, /to="\/identify-part"/);
  assert.match(page, /to="\/ai-consult"/);
});

test('search and advanced filters remain shareable through URL query parameters', () => {
  assert.match(page, /nextParams\.set\("q", e\.target\.value\)/);
  assert.match(page, /updateSearchParam\("brand"/);
  assert.match(page, /updateSearchParam\("stock"/);
  assert.match(page, /updateSearchParam\("image"/);
  assert.match(page, /updateSearchParam\("q", null\)/);
});

test('catalogue never claims stock before a verified read-only Sepidar stock record is available', () => {
  assert.match(page, /فیلتر موجودی در دسترس نیست/);
  assert.match(page, /موجودی فقط از سپیدار/);
  assert.match(pulleyPage, /const inStock = \(_p: Product\) => false; \/\/ Stock is read from Sepidar only\./);
  assert.match(pulleyPage, /availableOnly && !inStock\(p\)/);
  assert.match(pulleyPage, /knownStockCount > 0/);
});

test('mobile filter sheet exposes a modal dialog, escape handling and focus containment', () => {
  assert.match(page, /role="dialog" aria-modal="true"/);
  assert.match(page, /event\.key === "Escape"/);
  assert.match(page, /event\.key !== "Tab"/);
  assert.match(page, /previousFocus\?\.focus\(\)/);
  assert.match(page, /document\.body\.style\.overflow = "hidden"/);
});

test('category controls expose selected state and use local category artwork where available', () => {
  assert.match(page, /aria-pressed=\{isSelected\}/);
  assert.match(page, /getManagedCategories\(\)/);
  assert.match(page, /resolveExcelCategoryArtwork\(cat\.slug, cat\.name, cat\.image\)/);
  assert.match(page, /loading="lazy" decoding="async"/);
});

test('catalogue styling has deliberate desktop, tablet, mobile and reduced-motion rules', () => {
  assert.match(styles, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(styles, /@media \(max-width: 900px\)/);
  assert.match(styles, /@media \(max-width: 640px\)/);
  assert.match(styles, /@media \(max-width: 380px\)/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /overflow: hidden/);
});

test('all-products results use live family-to-subcategory assignments and include direct SKU records in the same grid', () => {
  assert.match(page, /\/api\/catalog\/menu-family-index/);
  assert.match(page, /const allCatalogProducts = useMemo/);
  assert.match(page, /const categoryScopedProducts = useMemo/);
  assert.match(page, /matchesProductMenuSelection/);
  assert.match(page, /directSkuCodeSet\.has\(product\.code\)/);
  assert.match(page, /detailPath=\{directSkuCodeSet\.has/);
});

test('all-products brand options and filtering are scoped to real family and SKU manufacturer fields', () => {
  assert.match(page, /getProductDisplayBrands\(product\)/);
  assert.match(page, /productHasDisplayBrand\(product, selectedBrand\)/);
  assert.doesNotMatch(page, /p\.brand === selectedBrand/);
});

test('cinematic catalogue layout keeps real product filters and dedicated service entry points', () => {
  assert.match(page, /catalogue-service-rail/);
  assert.match(page, /catalogue-desktop-filters/);
  assert.match(page, /catalogue-filter-brand-panel/);
  assert.match(page, /catalogue-forza-cta/);
  assert.match(page, /STORE_ASSETS\.productsCatalogHero \|\| STORE_ASSETS\.heroBanner/);
  assert.match(styles, /catalogue-hero--cinematic/);
  assert.match(styles, /@media \(max-width: 640px\)/);
});
