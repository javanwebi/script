# CRM Issue Matrix — SanatPish Industrial B2B CRM

Generated during Phase 01 — Full Project Engineering Audit
Branch: `arena/c060dca8-script-v2` (from `origin/main` at `29685158`)
PR #622 was merged/closed; new branch created from latest main

## Priority Legend
- **P0**: Security, data loss, financial errors
- **P1**: Architecture, API, operational workflow
- **P2**: Performance, stability, UX
- **P3**: Nice-to-have, cosmetic

---

| ID | File | Root Cause | Priority | Fix | Test |
|---|---|---|---|---|---|
| ISS-001 | `crm/src/App.tsx` | `setBootstrap(null)` called on session change, errors, and mutations causes tables/counters to temporarily disappear | P0 | Preserve previous bootstrap data during background refetch; only clear on explicit logout | Regression: page load, session refresh, mutation success |
| ISS-002 | `crm/src/hooks/useModuleDataPage.ts` | `sourceVersion` dependency resets query (page=1, result=null) on every version change, causing page flicker | P1 | Debounce sourceVersion; preserve data during version transitions | Regression: rapid source version changes, page navigation |
| ISS-003 | `crm/src/components/ProformasView.tsx` | Active edit record found via `proformas.find()` on paginated list — record may not be on current page | P1 | Track active record by ID in parent state, not by searching paginated list | Regression: edit proforma on page 2+, navigate pages |
| ISS-004 | `crm/src/components/SepidarResourcesPreviewPanel.tsx` | `data` state starts as `null` and is replaced with `null` on re-read; no preservation of previous valid data | P1 | Keep last valid `data` during background refetch; show skeleton only on first load | Regression: re-read Sepidar resource, background refresh |
| ISS-005 | Multiple files | Many mutations trigger full `refreshBootstrap()` instead of scoped cache invalidation | P1 | Implement scoped invalidation: only refresh affected module/section | Regression: update deal, verify contacts list unchanged |
| ISS-006 | `crm/src/App.tsx` | WebSocket events trigger `refreshBootstrap(true)` — full data reload on every real-time event | P1 | Scoped cache invalidation based on event type/aggregate | Regression: WS event for proforma, verify contacts not re-fetched |
| ISS-007 | `crm/src/components/OrdersShippingView.tsx` | `initialTab` only sets initial state; no sync with route/URL changes | P1 | Use URL query param or sync tab with route changes | Regression: navigate to orders-shipping, verify tab sync |
| ISS-008 | `crm/src/components/Sidebar.tsx` | Supply menu has `industrial`/`FORZA` sub-item that may connect to wrong module | P1 | Verify FORZA industrial route target; correct or remove | Regression: click FORZA sub-item, verify correct page |
| ISS-009 | `crm/src/components/Sidebar.tsx` | Finance sub-item `analytics` titled "تأییدهای مالی" (Financial Approvals) — wrong path/module | P1 | Move financial approvals to finance module; fix sub-item path | Regression: click financial approvals, verify finance page |
| ISS-010 | Multiple components | Local filters applied to current page only, not server-side | P2 | Move filtering to server API with proper pagination | Regression: filter on page 2, verify correct results |
| ISS-011 | Multiple components | Counters show page-size (25) instead of total count | P2 | Use `total` from paginated API response | Regression: verify counter shows actual total |
| ISS-012 | `crm/src/services/crmApi.ts` | Global search effectively tied to transaction filter | P2 | Implement true cross-module global search API | Regression: search by customer name, verify all modules |
| ISS-013 | `crm/server/sanatpishClient.ts` | Technical specs structured join may produce `[object Object]` | P2 | Proper serialization of spec objects in client output | Regression: display product specs, verify no `[object Object]` |
| ISS-014 | `crm/src/components/MyWorkspaceView.tsx` | Inquiry counter from `bootstrap.inquiries` may differ from inquiry inbox source | P2 | Use same data source for counter and inbox | Regression: verify counter matches inbox count |
| ISS-015 | `crm/src/components/MyWorkspaceView.tsx` | Product counter from `priceListItems` but new Sepidar products in other tables | P2 | Count products from unified product source | Regression: verify product count matches catalog |
| ISS-016 | `crm/server/sepidarSalesGate.ts` | Still depends on old price list and V101 logic | P1 | Update to V101-compatible Sepidar integration | Regression: sales gate with Sepidar data |
| ISS-017 | `crm/src/components/CustomerDossierPage.tsx` | Purchase calculations without full accounting document coverage | P2 | Include all Sepidar invoices in customer totals | Regression: verify customer total matches accounting docs |
| ISS-018 | Multiple files | Hardcoded `pl-grade-e` fallback in frontend price list selection | P0 | Remove hardcoded fallback; use optional priceListId, default from actual price lists | Regression: create contact with no price lists, verify no crash |
| ISS-019 | Multiple components | Convert-to-order button shown even when backend blocks it | P2 | Disable button based on backend permission/check | Regression: verify button state matches backend authorization |
| ISS-020 | `crm/src/components/AuthGate.tsx` | Session/Cookie/Bearer auth not synchronized with Realtime Ticket flow | P1 | Unify auth mode handling; ensure ticket endpoint receives consistent auth | Regression: login with cookie mode, connect WS via ticket |
| ISS-021 | `crm/src/App.tsx` | App-level Dirty State may conflict with independent forms and concurrent mutations | P2 | Scope dirty state per-form; isolate concurrent operations | Regression: edit two forms simultaneously |
| ISS-022 | `crm/src/components/Sidebar.tsx` | `transition-all` on sidebar width change causes layout shift | P2 | Use targeted transitions (width only) instead of `transition-all` | Regression: collapse/expand sidebar, verify no layout shift |
| ISS-023 | Multiple components | Loading state shown as zero records or "no data" message | P2 | Distinguish loading vs empty states with skeleton/loader | Regression: initial load shows skeleton, not empty state |
| ISS-024 | Data consistency | Proforma can be both "paid" and "pending pricing" simultaneously | P0 | Add state machine validation; prevent invalid status combinations | Regression: attempt invalid status transition, verify rejection |
| ISS-025 | `crm/src/App.tsx` | Setup/reset tools occupy main operational workspace | P3 | Move setup/reset tools to admin settings section | Regression: workspace doesn't show setup tools |

---

## Already Fixed (Committed)

| ID | File | Fix | Commit |
|---|---|---|---|
| FIX-001 | `crm/server/db.ts` | Restored `crypto.randomBytes()` for secret generation; removed hardcoded test secrets from production code | `4b015ce2` |
| FIX-002 | `.github/workflows/crm-postgres-isolated.yml` | Added `ACCOUNTING_WEBHOOK_SECRET` CI env var, synced with test Fixture | `4b015ce2` |
| FIX-003 | `crm/server/authorization.ts` | Registered `POST /api/crm/realtime/ticket` in `CRM_ENDPOINT_POLICIES` with `integrations/view` guard | `4b015ce2` |
| FIX-004 | `crm/server/db.ts` | `priceListId` made optional in `ContactRecord` type | `4b015ce2` |
| FIX-005 | `crm/database/migrations/0009_*.sql` | Made `crm.contacts.price_list_id` nullable, FK preserved | `4b015ce2` |
| FIX-006 | `crm/database/migrations/010_*.sql` | Created `crm.event_outbox` table + indexes | `4b015ce2` |
| FIX-007 | `crm/server.ts` | CSRF + rate-limit on ticket endpoint; departmentId in ticket flow; WS upgrade with PG client | `4b015ce2` |
| FIX-008 | `crm/server/realtimeEventService.ts` | Department-scoped auth; replay cursor; async replay with DB client | `4b015ce2` |
| FIX-009 | `crm/server/sanatpishClient.ts` | Outbox event publication for website inquiry auto-intake | `4b015ce2` |
| FIX-010 | `crm/tests/` | Added WebSocket ticket auth, outbox delivery, website inquiry recovery tests | `4b015ce2` |
| FIX-011 | `crm/src/components/ContactsView.tsx` | Removed `pl-grade-e` hardcoded fallback; use optional priceListId | `70022c91` |
| FIX-012 | `crm/src/components/CustomerDetailDrawer.tsx` | Removed `pl-grade-e` hardcoded fallback; use optional priceListId | `70022c91` |
| FIX-013 | `crm/src/components/dossier/CustomerDossierPage.tsx` | Removed `pl-grade-e` hardcoded fallback (2 instances); use optional priceListId | `70022c91` |
| FIX-014 | `crm/src/App.tsx` | Preserve previous bootstrap data during session refresh; no `setBootstrap(null)` flicker | `70022c91` |
| FIX-015 | `crm/server/db.ts` | Added `PROFORMA_STATUS_TRANSITIONS` state machine + `validateProformaStatusTransition()` | `70022c91` |
| FIX-016 | `crm/server/routes/crmModulesRoutes.ts` | Applied state machine validation to share-token and public decision routes | `70022c91` |
| FIX-017 | `crm/server/routes/operationsRoutes.ts` | Applied state machine validation to revision and expire routes | `70022c91` |
| FIX-018 | `crm/server/routes/financeSupplyRoutes.ts` | Applied state machine validation to confirm-payment route | `70022c91` |
| FIX-019 | `crm/server/sanatpishClient.ts` | Applied state machine validation to payment sync route | `70022c91` |
| FIX-020 | `crm/src/App.tsx` | Debounced real-time event refresh (1500ms) to batch multiple events | `03b642ec` |
| FIX-021 | `crm/src/hooks/useModuleDataPage.ts` | Debounced sourceVersion changes (300ms) to prevent page refetch flicker | `e1641b02` |
| FIX-022 | `crm/src/components/OrdersShippingView.tsx` | Synced tab state with initialTab prop on route changes | `e1641b02` |
| FIX-023 | `crm/src/components/Sidebar.tsx` | Fixed finance sub-item path: `analytics` → `finance-approvals` | `e1641b02` |
| FIX-024 | `crm/src/components/Sidebar.tsx` | Replaced `transition-all` with `transition-width` to prevent layout shift | `e1641b02` |

---

## Deployment Package

**ZIP:** `/home/user/script/sanatpish-crm-inquiry-fix.zip`
- Size: 216,528 bytes
- SHA256: `0f603fb3d34fea5ed8a80bfbabc1f78157ddd7b30ee725f4a0cc6d398cf4eb3c`
- Revision: `af15094e9254f1368d2a4ae125780f5364f32003`
- Contains: `dist/index.html`, `dist/server.cjs`, `dist/release-revision.json`
- Compatible with `deploy-crm-bundle.py --apply-crm-only`

**Branch:** `arena/c060dca8-script-v2` (new PR to be created)
**Base:** `origin/main` at `29685158`
**Status:** Not deployed — awaiting user approval

---

## Remaining Issues (P1/P2/P3)

ISS-003 through ISS-025 (excluding fixed items above) remain to be addressed in subsequent phases. Key remaining items:

- ISS-003: ProformasView active record lookup on paginated list
- ISS-004: SepidarResourcesPreviewPanel data null replacement
- ISS-005: Scoped cache invalidation instead of full refreshBootstrap
- ISS-006: Partially fixed — debounced, not yet scoped invalidation
- ISS-008: Sidebar industrial/FORZA route verification
- ISS-010: Server-side filtering instead of client-side
- ISS-013: `[object Object]` in technical specs serialization
- ISS-014: Workspace inquiry counter data source alignment
- ISS-016: Sepidar sales gate V101 compatibility
- ISS-020: AuthGate cookie/bearer consistency with Realtime Ticket
