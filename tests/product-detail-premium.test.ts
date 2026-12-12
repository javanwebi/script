import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');
const page = read('src/pages/PopdProductDetailPage.tsx');
const familyGrid = read('src/components/product/NonBeltFamilyGrid.tsx');
const referenceApi = read('server/catalogReferenceApi.ts');
const styles = read('src/components/common/floating-quick-actions.css');
const routes = read('src/App.tsx');
const preload = read('src/components/layout/RouteIntentPreload.tsx');

test('public, account, consumer and legacy direct-SKU URLs use one product detail page', () => {
  const compactRoutes = routes.replace(/\s+/g, ' ');
  assert.ok(compactRoutes.includes('path="/product/:code" element={<ProductDetailPage />}'));
  assert.ok(compactRoutes.includes('path="/account/product/:code" element={ <ProtectedRoute portalType="high_volume"> <ProductDetailPage /> </ProtectedRoute> }'));
  assert.ok(compactRoutes.includes('path="/consumer-dashboard/product/:code" element={ <ProtectedRoute portalType="consumer"> <ProductDetailPage /> </ProtectedRoute> }'));
  assert.ok(compactRoutes.includes('path="/direct-product/:code" element={<ProductDetailPage />}'));
  assert.ok(preload.includes("'/product/:code': () => import('../../pages/PopdProductDetailPage')"));
  assert.ok(preload.includes("'/direct-product/:code': () => import('../../pages/PopdProductDetailPage')"));
  assert.ok(preload.includes("if (path.startsWith('/direct-product/')) return '/product/:code';"));
  assert.ok(!routes.includes('DirectSkuDetailPage'));
  assert.ok(!page.includes('LegacyProductDetailPage'));
});

test('direct engineered SKU codes and their verified family codes resolve in the new detail API', () => {
  assert.ok(referenceApi.includes('function directSkuVariant'));
  assert.ok(referenceApi.includes('function directSkuProductPayload'));
  assert.ok(referenceApi.includes('canShareNonBeltFamilyPhoto(familyIdentity)'));
  assert.ok(referenceApi.includes("scope: 'variant'"));
  assert.ok(page.includes("const legacyCatalog = await import('../data/mockGenerator')"));
});

test('non-belt dimensions are separate SKU pages and sibling products appear below specifications', () => {
  assert.ok(page.includes('isNonBeltSkuRoute && visibleVariants.length > 1'));
  assert.ok(page.includes('id="related-sku-products"'));
  assert.ok(page.includes('محصولات مشابه'));
  assert.ok(page.includes('visibleVariants.filter((variant) => variant.code !== activeSkuCode)'));
  assert.ok(!page.includes('ابعاد دیگر همین قطعه'));
  assert.ok(page.includes('!isNonBeltSkuRoute && ('));
  assert.ok(page.includes('<NonBeltFamilyGrid'));
  assert.ok(familyGrid.includes('مشاهده محصول مستقل و مشخصات SKU'));
});

test('belts retain their family size selector while non-belt SKU pages do not show a dimension switcher', () => {
  assert.ok(page.includes('<ProductVariants'));
  assert.ok(page.includes('!isNonBeltSkuRoute && ('));
  assert.ok(page.includes("nonBelt ? 'SKU مستقل' : 'سایز و کد کالا'"));
  assert.ok(page.includes("isNonBeltSkuRoute ? 'مشاهده محصولات مشابه' : 'تغییر سایز'"));
});

test('customer-specific prices and cart permissions are enforced in the unified product page', () => {
  assert.ok(page.includes('currentUser.canViewPrices === true'));
  assert.match(page, /currentUser\.canViewPrices === true && isPortalRoute/);
  assert.match(page, /canReadPrice \? read\('\/api\/portal\/sepidar\/products\//);
  assert.doesNotMatch(page, /getCurrentCustomerSkuPrice|getSkuPriceForList/);
  assert.ok(page.includes('data-testid="belt-request-quote"'));
  assert.ok(page.includes("ثبت درخواست پیش‌فاکتور"));
  assert.ok(page.includes('onClick={() => void handleQuoteRequest()}'));
  assert.ok(page.includes('window.location.pathname.startsWith("/account") ? "/account?tab=orders_pricelist&filter=quote_pending" : "/consumer-dashboard?tab=orders&filter=quote_pending"'));
  assert.doesNotMatch(page, /handleAddToCart/);
  assert.ok(page.includes('if (!currentUser) {'));
  assert.ok(page.includes('openAuthModal(window.location.pathname + window.location.search);'));
  assert.match(familyGrid, /const canShowPrices = false/);
  assert.ok(familyGrid.includes('submitInquiryItems'));
  assert.ok(familyGrid.includes('ثبت درخواست پیش‌فاکتور'));
  assert.ok(familyGrid.includes('quantityFor'));
  assert.doesNotMatch(familyGrid, /addToCart/);
});

test('customer-authenticated proforma request remains available without exposing public prices', () => {
  assert.ok(page.includes('درخواست پیش‌فاکتور'));
  assert.ok(page.includes('برای ثبت درخواست پیش‌فاکتور ابتدا وارد حساب کاربری شوید.'));
  assert.ok(page.includes("const showCommercial = panelMode && canViewCommercial;"));
  assert.ok(page.includes("disabled={quoteBusy}"));
});

test('FORZA floating prompt and chat are raised above the mobile purchase bar', () => {
  assert.ok(page.includes('sanat-popd-product-detail-open'));
  assert.ok(styles.includes('body.sanat-popd-product-detail-open .storefront .store-ai-quick-actions'));
  assert.ok(styles.includes('body.sanat-popd-product-detail-open .sp-forza-product-assistant'));
  assert.ok(styles.includes('inset-block-end: calc(172px + env(safe-area-inset-bottom))'));
  assert.ok(page.includes('data-testid="belt-mobile-request-quote"'));
  assert.ok(styles.includes('@media (max-width: 1023px)'));
});
