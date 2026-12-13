# Catalog Runtime Split — staged implementation

## Current baseline and motivation

The current storefront bootstrap still hydrates the complete public catalogue through `GET /api/runtime`. The previous live latency workflow recorded a 9.274-second response while returning approximately 1,391 families and 10,438 SKUs. That workflow probes the live production origin, not a pull-request candidate; the value is a signal to remeasure, not a benchmark of this branch.

The main branch already:
- Reads the authoritative catalogue from PostgreSQL.
- Omits per-SKU `technicalReview` from routine runtime hydration.
- Exposes a dedicated read-only `/api/catalog/variant-review/:code` endpoint for one SKU's technical report.
- Supports a lean `/api/runtime?includeProducts=0` response for routes that do not need the browser catalogue.

## Implemented in this review branch

1. **Transport compression for large JSON responses**
   - Adds asynchronous Brotli/Gzip using Node's built-in `zlib`.
   - Applies to GET runtime, admin-catalogue, single-SKU technical-review, and the new read-only catalogue endpoints.
   - Preserves existing `Cache-Control` and `Vary: Cookie` values and adds `Vary: Accept-Encoding`.
   - Honors explicit `q=0` values; does not compress small payloads.
   - Does not change the JSON payload contract.

2. **Read-only, SQL-paginated public catalogue API**
   - `GET /api/catalog/summary`: active family and SKU-variant counts plus active categories. It deliberately does not count rows in the legacy `catalog_direct_skus` projection, which can contain stale/quarantined rows; the canonical standalone-SKU count remains available from `/api/catalog/reference/status` as `standaloneDirectSkuRows`.
   - `GET /api/catalog/products?page=1&limit=24`: returns at most 100 families and their lightweight SKU identity fields.
   - `GET /api/catalog/search?q=...`: same bounded SQL path with family/SKU names and accounting/storefront code matching. Direct-SKU records remain on the existing direct-SKU endpoint.
   - `GET /api/catalog/products/:id`: resolves a family, internal SKU, accounting code, storefront code or exact storefront alias.
   - List/detail projections never read commercial pricing or stock tables. Detail technical reports remain on the existing single-SKU endpoint.

3. **Read-only measurement**
   - `scripts/tests/catalog-runtime-benchmark.mjs https://STAGING-HOST` compares full runtime, lean runtime, summary, paginated listing and search.
   - An optional `SANATPISH_BENCHMARK_COOKIE` can be supplied through the process environment for an access-gated staging host. The script never prints the cookie.

## Explicitly not enabled

- The current React storefront continues using its existing complete runtime catalogue. No route is switched to partial data in this PR.
- The category filter currently targets the stored `catalog_families.category_slug`; it is not yet a replacement for the audited multi-level menu resolver.
- Direct-SKU presentation and navigation remain on the existing direct-SKU API.
- No pagination UI, category-page migration, or global-search UI migration is included.
- No changes to FORZA, image recognition, cart, wishlist, customer pricing, stock visibility, admin editing, CRM, database schema, Nginx or VPS configuration.

## Required gates before any storefront cutover

- Reuse the audited menu/taxonomy resolver for category filters; do not rely on legacy `category_slug` when it conflicts with approved menu assignments.
- Inventory every consumer of the full in-memory catalogue: home cards, categories, all-products filters, search, product detail, similar products, header suggestions, cart/wishlist, AI FORZA, visual recognition and admin.
- Preserve exact SKU, accounting-code and vitrin-code lookup behavior, including Persian digits and aliases.
- Verify role-specific pricing and stock remain on their existing authenticated paths.
- Test against production-like staging at mobile and desktop widths; measure transferred bytes, TTFB, browser JSON parse/hydration, LCP and request count.
- Compare active family, variant, direct-SKU and gallery-image counts before/after. Require zero data writes and zero migrations.
- Do not merge or deploy until the owner explicitly approves after all checks pass.

## Safety

This branch is additive and read-only. It contains no database migration or write query. The existing storefront runtime remains the default and no production cutover is performed.
