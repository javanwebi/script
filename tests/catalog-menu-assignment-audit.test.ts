import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import type {Product} from '../src/types';
import {APPROVED_MENU_CATEGORIES} from '../src/data/approvedMenuFallback.ts';
import {CATALOG_FAMILY_MENU_ASSIGNMENTS} from '../src/data/catalogMenuAssignmentsData.ts';
import {getFamilyMenuAssignment,resolveMenuCategoryPayload} from '../src/services/catalogTaxonomyResolver.ts';

const reviewCodes=[
  'FAM-33416',
  'FAM-33126',
  'FAM-32711',
  'FAM-34280',
  'FAM-54569',
  'FAM-381961',
  'FAM-36858',
  'FAM-39853',
  'FAM-31520',
  'FAM-32174',
  'FAM-39782',
  'FAM-39852',
  'FAM-41065',
  'FAM-41498',
  'FAM-33163',
  'FAM-41601',
  'FAM-38800',
  'FAM-35310',
  'FAM-34854',
  'FAM-36750',
  'FAM-38283',
  'FAM-41326',
  'FAM-32735',
  'FAM-39005',
  'FAM-80151',
  'FAM-10111',
  'FAM-52319',
  'FAM-40462',
  'FAM-41253',
  'FAM-39130',
  'FAM-38906',
  'FAM-22751',
  'FAM-35525',
  'FAM-30',
  'FAM-37769',
  'FAM-51279',
  'FAM-40604',
  'FAM-10410',
  'FAM-40417',
  'FAM-38285',
  'FAM-38786',
  'FAM-35624',
  'FAM-40609',
  'FAM-52735',
  'FAM-31929',
  'FAM-38697',
  'FAM-35743',
  'FAM-33996',
  'FAM-32247',
  'FAM-32246',
  'FAM-321931',
  'FAM-39114',
  'FAM-40601',
  'FAM-10657',
  'FAM-34667',
  'FAM-34885',
  'FAM-34881',
  'FAM-34882',
  'FAM-37134',
  'FAM-32786',
  'FAM-39543',
  'FAM-35330',
  'FAM-33547',
  'FAM-31533',
  'FAM-90163',
  'FAM-90206',
  'FAM-40522',
  'FAM-40001',
  'FAM-34123',
  'FAM-34138',
  'FAM-40749',
  'FAM-40728',
  'FAM-34899',
  'FAM-35526',
  'FAM-36814',
  'FAM-32697',
  'FAM-41148',
  'FAM-38660',
  'FAM-39946',
  'FAM-34949',
  'FAM-33173',
  'FAM-32268',
  'FAM-37317',
  'FAM-33675',
  'FAM-35245',
  'FAM-13962',
  'FAM-13963',
  'FAM-33318',
  'FAM-34724',
  'FAM-37929',
  'FAM-36577',
  'FAM-33154',
  'FAM-37715',
  'FAM-10161',
  'FAM-90308',
  'FAM-38353',
  'FAM-35198',
];

const haulingReviewCodes = [
  'FAM-34280','FAM-54569','FAM-381961','FAM-36858','FAM-39853','FAM-31520','FAM-32174',
  'FAM-39782','FAM-39852','FAM-41065','FAM-41498','FAM-33163','FAM-41601','FAM-38800',
  'FAM-35310','FAM-35743','FAM-33996','FAM-32247','FAM-32246','FAM-39114','FAM-40601',
];

test('approved industrial menu retains exactly 67 technical leaf nodes',()=>{
 const leafCount=APPROVED_MENU_CATEGORIES.reduce(
  (total,category)=>total+(category.children||[]).reduce(
   (subTotal,submenu)=>subTotal+(submenu.children||[]).length,0
  ),0
 );
 assert.equal(APPROVED_MENU_CATEGORIES.length,34);
 assert.equal(leafCount,67);
});

test('every retained family assignment points to an approved category and valid named nodes',()=>{
 for(const [familyCode,assignment] of Object.entries(CATALOG_FAMILY_MENU_ASSIGNMENTS)){
  const category=APPROVED_MENU_CATEGORIES.find(item=>item.slug===assignment.categorySlug);
  assert.ok(category, familyCode+' has an unapproved category '+assignment.categorySlug);
  if(!assignment.submenuName) continue;
  const submenu=(category.children||[]).find(node=>node.name===assignment.submenuName);
  assert.ok(submenu,familyCode+' has an unapproved submenu '+assignment.submenuName);
  if(assignment.leafName){
   assert.ok((submenu.children||[]).some(node=>node.name===assignment.leafName),
    familyCode+' has an unapproved leaf '+assignment.leafName);
  }
 }
});

test('the three source-confirmed stainless guide families map to the stainless rail leaf only',()=>{
 for(const familyCode of ['FAM-35826','FAM-10105','FAM-52948']){
  assert.deepEqual(CATALOG_FAMILY_MENU_ASSIGNMENTS[familyCode],{
   categorySlug:'excel-v2-6-2',
   submenuName:'نرده استیل',
   leafName:'نرده استیل و متعلقات',
  });
 }
});

test('ambiguous and source-conflicting families are left for admin review',()=>{
 for(const familyCode of reviewCodes){
  assert.equal(CATALOG_FAMILY_MENU_ASSIGNMENTS[familyCode],undefined,familyCode+' must not have an automatic mapping');
  assert.equal(getFamilyMenuAssignment(familyCode),null,familyCode+' must not receive a heuristic fallback');
  assert.equal(getFamilyMenuAssignment({
   code:familyCode,
   categorySlug:'excel-v2-1-1',
   submenu:'سیم‌دار فابریک',
   subcategory:'پلی‌یورتان',
  } as any),null,familyCode+' must not fall back to legacy product metadata');
 }
 assert.equal(getFamilyMenuAssignment('FAM-999999'),null);
 const legacyProduct={
  code:'FAM-80151',
  categorySlug:'excel-v2-1-1',
  submenu:'سیم‌دار فابریک',
  subcategory:'پلی‌یورتان',
 } as unknown as Product;
 assert.equal(getFamilyMenuAssignment(legacyProduct),null,
  'legacy product category metadata must not bypass the explicit review map');
});

test('rubber-factory timing belts are not populated without material evidence in the source workbook',()=>{
 const timing=APPROVED_MENU_CATEGORIES.find(category=>category.slug==='excel-v2-1-1');
 const rubber=timing?.children?.find(submenu=>submenu.name==='لاستیکی فابریک');
 const leaf=rubber?.children?.find(node=>node.name==='لاستیکی فابریک ساده و دنده‌دار');
 assert.ok(leaf,'approved rubber-factory leaf must remain present');
 assert.equal(Object.values(CATALOG_FAMILY_MENU_ASSIGNMENTS).filter(
  assignment=>assignment.categorySlug==='excel-v2-1-1'
    &&assignment.submenuName==='لاستیکی فابریک'
    &&assignment.leafName===leaf.name
 ).length,0);
});

test('invalid menu routes do not fall through to the first approved category',()=>{
 assert.equal(resolveMenuCategoryPayload('not-a-real-category'),null);
});

test('the current family map has 1,286 retained rows and exposes incomplete assignments for review',()=>{
 assert.equal(Object.keys(CATALOG_FAMILY_MENU_ASSIGNMENTS).length,1286);
 assert.equal(Object.values(CATALOG_FAMILY_MENU_ASSIGNMENTS).filter(item=>!item.submenuName).length,55);
 assert.equal(Object.values(CATALOG_FAMILY_MENU_ASSIGNMENTS).filter(item=>!item.leafName).length,266);
});

test('21 approved menu leaves have no explicit family leaf mapping after this audit',()=>{
 const leaves=APPROVED_MENU_CATEGORIES.flatMap(category=>(category.children||[]).flatMap(submenu=>
  (submenu.children||[]).map(leaf=>({categorySlug:category.slug,submenuName:submenu.name,leafName:leaf.name}))
 ));
 const empty=leaves.filter(leaf=>!Object.values(CATALOG_FAMILY_MENU_ASSIGNMENTS).some(item=>
  item.categorySlug===leaf.categorySlug&&item.submenuName===leaf.submenuName&&item.leafName===leaf.leafName
 ));
 assert.equal(empty.length,21);
});

test('the resolver has no first-submenu or first-leaf defaulting rule',()=>{
 const source=readFileSync('src/services/catalogTaxonomyResolver.ts','utf8');
 assert.doesNotMatch(source,/defaultSubmenu|children\?\.\[0\]\?\.name/);
 assert.match(source,/if \(!assignment \|\| assignment\.categorySlug !== cleanSlug\) continue/);
});


test('the polyurethane timing-belt leaf has no families without explicit PU evidence',()=>{
 const falsePolyurethaneFamilies=[
  'FAM-30',
  'FAM-10111',
  'FAM-10410',
  'FAM-22751',
  'FAM-32711',
  'FAM-32735',
  'FAM-34854',
  'FAM-35525',
  'FAM-35624',
  'FAM-36750',
  'FAM-37769',
  'FAM-38283',
  'FAM-38285',
  'FAM-38697',
  'FAM-38786',
  'FAM-39005',
  'FAM-39130',
  'FAM-40417',
  'FAM-40462',
  'FAM-40604',
  'FAM-40609',
  'FAM-41253',
  'FAM-41326',
  'FAM-51279',
  'FAM-52319',
  'FAM-52735',
  'FAM-38906',

  'FAM-80151',
  'FAM-31929',];
 for(const familyCode of falsePolyurethaneFamilies){
  assert.equal(CATALOG_FAMILY_MENU_ASSIGNMENTS[familyCode],undefined);
 }
 assert.equal(Object.values(CATALOG_FAMILY_MENU_ASSIGNMENTS).filter(
  assignment=>assignment.categorySlug==='excel-v2-1-1'
   &&assignment.submenuName==='سیم‌دار فابریک'
   &&assignment.leafName==='پلی‌یورتان'
 ).length,0);
});

test('mixed conveyor family stays at parent level while rail/guide families map to approved leaves',()=>{
 assert.deepEqual(CATALOG_FAMILY_MENU_ASSIGNMENTS['FAM-52858'],{
  categorySlug:'excel-v2-2-1',submenuName:'بر اساس جنس',leafName:null
 });
 for(const familyCode of ['FAM-33201','FAM-90314','FAM-90251','FAM-90249','FAM-90037']){
  assert.deepEqual(CATALOG_FAMILY_MENU_ASSIGNMENTS[familyCode],{
   categorySlug:'excel-v2-6-1',submenuName:'بر اساس تیپ و کاربرد',leafName:'ریل تیپ B و تیپ C'
  });
 }
 for(const familyCode of ['FAM-33952','FAM-36235']){
  assert.deepEqual(CATALOG_FAMILY_MENU_ASSIGNMENTS[familyCode],{
   categorySlug:'excel-v2-6-1',submenuName:'بر اساس تیپ و کاربرد',leafName:'ریل تایمینگ، زنجیر و دنده شانه'
  });
 }
 assert.deepEqual(CATALOG_FAMILY_MENU_ASSIGNMENTS['FAM-40690'],{
  categorySlug:'excel-v2-6-1',submenuName:'بر اساس جنس',leafName:'ریل راهنما تفلون و متعلقات'
 });
 for(const familyCode of ['FAM-31443','FAM-36297','FAM-40689','FAM-38349']){
  assert.deepEqual(CATALOG_FAMILY_MENU_ASSIGNMENTS[familyCode],{
   categorySlug:'excel-v2-6-2',submenuName:'گاید تفلونی',leafName:'۲ لبه و متعلقات'
  });
 }
});

test('approved page family counts align to the audited source groups',()=>{
 const values=Object.values(CATALOG_FAMILY_MENU_ASSIGNMENTS);
 assert.equal(values.filter(item=>item.categorySlug==='excel-v2-6-2').length,73);
 assert.equal(values.filter(item=>item.categorySlug==='excel-v2-2-1').length,2);
 assert.equal(values.filter(item=>item.categorySlug==='excel-v2-2-2').length,0);
});

test('mixed-material families remain at parent level until SKU-level overrides are available',()=>{
 assert.deepEqual(CATALOG_FAMILY_MENU_ASSIGNMENTS['FAM-52858'],{
  categorySlug:'excel-v2-2-1',submenuName:'بر اساس جنس',leafName:null
 });
 assert.deepEqual(CATALOG_FAMILY_MENU_ASSIGNMENTS['FAM-33117'],{
  categorySlug:'excel-v2-6-1',submenuName:'بر اساس جنس',leafName:null
 });
});

test('direct SKU records are filtered into the same Excel category collection as family products',()=>{
 const source=readFileSync('src/pages/ProductsPage.tsx','utf8');
 assert.match(source,/directSkuCodeSet\.has\(product\.code\)[\s\S]*?matchesCatalogCategory\(product, selectedCategory, selectedSubcategory\)/);
 const allProductsIndex=source.indexOf('if (selectedCategory === "all" && selectedSubcategory === "all") return true;');
 const directSkuIndex=source.indexOf('if (directSkuCodeSet.has(product.code))');
 assert.ok(allProductsIndex>=0 && directSkuIndex>allProductsIndex,'all products must include direct SKU cards before category filtering');

 assert.match(source,/matchesProductMenuSelection\(product, selectedCategory, selectedSubcategory, liveFamilyMenuIndex, directSkuCodeSet\)/);
});

test('source-verified mixed-family SKU overrides populate the correct technical leaves',()=>{
 const skuSql=readFileSync('ops/sql/20261114_catalog_sku_level_menu_assignments.sql','utf8');
 const skuBlocks=[...skuSql.matchAll(/unnest\(ARRAY\[([\s\S]*?)\]::text\[\]\)/g)];
 const skuCodes=skuBlocks.flatMap(block=>[...block[1].matchAll(/'(\d+)'/g)].map(match=>match[1]));
 assert.equal(skuCodes.length,305);
 assert.equal(new Set(skuCodes).size,305);
 assert.match(skuSql,/ON CONFLICT \(sku_code\) DO UPDATE SET[\s\S]*?WHERE catalog_direct_skus\.sku_code='36431'[\s\S]*?catalog_direct_skus\.source_family_code IN/);
 assert.match(skuSql,/source_family_code/);
 assert.match(skuSql,/نوار نقاله PVC/);
 assert.match(skuSql,/مخصوص دستگاه بسته‌بندی/);
 assert.match(skuSql,/نوار نقاله پلی‌اورتان \(PU\)/);
 assert.match(skuSql,/انواع تسمه گرد جوشی/);
 assert.match(skuSql,/ریل راهنما استیل و متعلقات/);
 assert.match(skuSql,/ریل راهنما آهنی و متعلقات/);
 assert.match(skuSql,/ریل راهنما گالوانیزه و متعلقات/);
});

test('SKU 36431 menu projection follows the owner-approved image-323 family correction',()=>{
 const skuSql=readFileSync('ops/sql/20261114_catalog_sku_level_menu_assignments.sql','utf8');
 const ownerManifest=JSON.parse(readFileSync('scripts/owner-catalog-corrections.json','utf8'));
 const ownerFamily=ownerManifest.corrections.find((item:{familyName:string})=>item.familyName==='ریل آلومینیوم زیر تسمه B');
 assert.ok(ownerFamily,'owner-approved image 323 family must remain in the correction manifest');
 assert.equal(ownerFamily.familyCode,'PFAM-OWNER-IMAGE-323-UNDER-BELT-RAIL-B');
 const variant=ownerFamily.variants.find((item:{code:string|number})=>String(item.code)==='36431');
 assert.ok(variant,'SKU 36431 must remain in the owner-approved family');
 assert.equal(variant.accountingCode,'1052/13');
 const sourceRowStart=skuSql.indexOf("ARRAY['36431']");
 assert.ok(sourceRowStart>=0,'SKU 36431 must have a source-verified menu row');
 const sourceRow=skuSql.slice(sourceRowStart,sourceRowStart+300);
 assert.ok(sourceRow.includes("'FAM-90087'::text AS expected_family_code"),
  'source menu row must preserve its original Excel family identity');
 assert.ok(sourceRow.includes("'ریل راهنما گالوانیزه و متعلقات'::text AS subcategory"),
  'SKU 36431 must remain in the galvanized rail leaf');
 assert.ok(skuSql.includes("OR (s.sku_code='36431' AND v.family_code='PFAM-OWNER-IMAGE-323-UNDER-BELT-RAIL-B')"),
  'source validation must accept the already-applied owner family correction');
 assert.ok(skuSql.includes('ON CONFLICT (sku_code) DO UPDATE SET'));
 assert.ok(skuSql.includes("catalog_direct_skus.sku_code='36431'"),
  'only the exact legacy SKU 36431 projection may be reactivated before owner cleanup');
 assert.ok(skuSql.includes('d.source_family_code=v.family_code'),
  'the final audit must compare projection identity with the actual active SKU family');
});

test('reference direct SKUs are sourced from POPD and cannot duplicate a family variant',()=>{
  const api=readFileSync('server/catalogReferenceApi.ts','utf8');
  assert.match(api,/asArray<any>\(payload\.directSkus\)/);
  assert.match(api,/productByVariantCode\.has\(codeKey\)/);
  assert.match(api,/A POPD standalone SKU duplicates a family variant/);
  assert.match(api,/Duplicate standalone SKU code in POPD archive/);
  assert.doesNotMatch(api,/from public\.catalog_direct_skus/);
});

test('category pages merge only POPD-owned standalone SKU records into the family collection',()=>{
  const source=readFileSync('src/pages/ExcelMenuCategoryPage.tsx','utf8');
  assert.match(source,/const directSkus = activeData\?\.directSkus \|\| \[\]/);
  assert.doesNotMatch(source,/useDirectSkus/);
  assert.match(source,/filteredDirectSkus\.forEach\(sku => \{[\s\S]*?items\.push\(\{ kind: 'directSku', sku \}\)/);
});

test('category APIs and product filters prefer the audited map over legacy conservative assignments',()=>{
 const server=readFileSync('server/catalogNavigationApi.ts','utf8');
 const products=readFileSync('src/pages/ProductsPage.tsx','utf8');
 assert.match(server,/import \{[^}]*getFamilyMenuAssignment[^}]*\} from '..\/src\/services\/catalogTaxonomyResolver'/);
 assert.ok(server.includes("a.leaf_name as \"assignedLeaf\",a.method"));
 assert.ok(server.includes("getFamilyMenuAssignment(row.code||row.familyCode)"));
 assert.ok(server.includes("['admin_verified','excel_source_verified','engineering_audited','taxonomy_gap'].includes(assignmentMethod)"));
 assert.ok(products.includes("['admin_verified','excel_source_verified','engineering_audited','taxonomy_gap'].includes(String(liveAssignment?.method || ''))"));
});


test('the 90-type Excel audit matrix reconciles all source family and SKU totals',()=>{
 const report=readFileSync('docs/catalog-technical-type-audit-2026-11-14.md','utf8');
 const section=report.split('## ماتریس کامل ۹۰ نوع فنی')[1]?.split('## تفسیر و تصمیم‌های ایمنی')[0]||'';
 const rows=section.split(/\r?\n/).filter(line=>line.trim().startsWith('|')&&!line.includes('---'));
 const data=rows.slice(1).map(line=>line.split('|').slice(1,-1).map(cell=>cell.trim()));
 const sum=(column:number)=>data.reduce((total,row)=>total+Number(row[column]||0),0);
 assert.equal(data.length,90);
 assert.equal(new Set(data.map(row=>row[2])).size,90);
 assert.equal(sum(3),1383);
 assert.equal(sum(4),10435);
 assert.equal(sum(5),1286);
 assert.equal(sum(6),8872);
 assert.equal(sum(7),97);
 assert.equal(sum(8),1563);
 assert.equal(reviewCodes.length,97);
 assert.equal(new Set(reviewCodes).size,97);
 assert.equal(Object.keys(CATALOG_FAMILY_MENU_ASSIGNMENTS).length,1286);
 assert.ok(Object.keys(CATALOG_FAMILY_MENU_ASSIGNMENTS).every(code=>code.startsWith('FAM-')));
 assert.ok(haulingReviewCodes.every(code=>reviewCodes.includes(code)&&!(code in CATALOG_FAMILY_MENU_ASSIGNMENTS)));
 assert.equal(Object.keys(CATALOG_FAMILY_MENU_ASSIGNMENTS).length+reviewCodes.length,1383);
});


test('familyless industrial belt SKUs are exposed individually without synthetic families and PVC units restore from source backup',()=>{
 const migration=readFileSync('ops/sql/20261116_belt_orphan_direct_skus_and_restore_pvc_units.sql','utf8');
 const rollback=readFileSync('ops/sql/20261116_belt_orphan_direct_skus_and_restore_pvc_units_rollback.sql','utf8');
 const expected=['10077','10265','10695','32929','34483','34854','38910','41630','58288','58304'];
 for(const code of expected) assert.ok(migration.includes(code),`missing standalone SKU ${code}`);
 assert.ok(migration.includes('INSERT INTO public.catalog_direct_skus'));
 assert.ok(migration.includes('source_family_code'));
 assert.ok(migration.includes("'UNRESOLVED','نیازمند تعیین تکلیف'"));
 assert.ok(migration.includes('backup_20261116_catalog_variants'));
 assert.ok(migration.includes('catalog_variants_unit_restore_backup_20261116'));
 assert.ok(migration.includes('<> 10'));
 assert.ok(migration.includes('<> 14'));
 assert.match(rollback,/catalog_orphan_belt_direct_backup_20261116/);
 assert.match(rollback,/catalog_variants_unit_restore_backup_20261116/);
 assert.doesNotMatch(migration,/INSERT\s+INTO\s+public\.catalog_families/i);
 assert.doesNotMatch(migration,/UPDATE\s+public\.catalog_variants\s+v\s+SET\s+family_code/i);
});

test('reference direct SKUs are sourced from POPD and cannot duplicate a family variant',()=>{
  const api=readFileSync('server/catalogReferenceApi.ts','utf8');
  assert.match(api,/asArray<any>\(payload\.directSkus\)/);
  assert.match(api,/productByVariantCode\.has\(codeKey\)/);
  assert.match(api,/A POPD standalone SKU duplicates a family variant/);
  assert.match(api,/Duplicate standalone SKU code in POPD archive/);
  assert.doesNotMatch(api,/from public\.catalog_direct_skus/);
});

test('category pages merge only POPD-owned standalone SKU records into the family collection',()=>{
  const source=readFileSync('src/pages/ExcelMenuCategoryPage.tsx','utf8');
  assert.match(source,/const directSkus = activeData\?\.directSkus \|\| \[\]/);
  assert.doesNotMatch(source,/useDirectSkus/);
  assert.match(source,/filteredDirectSkus\.forEach\(sku => \{[\s\S]*?items\.push\(\{ kind: 'directSku', sku \}\)/);
});

test('category APIs and product filters prefer the audited map over legacy conservative assignments',()=>{
 const server=readFileSync('server/catalogNavigationApi.ts','utf8');
 const products=readFileSync('src/pages/ProductsPage.tsx','utf8');
 assert.match(server,/import \{[^}]*getFamilyMenuAssignment[^}]*\} from '..\/src\/services\/catalogTaxonomyResolver'/);
 assert.ok(server.includes("a.leaf_name as \"assignedLeaf\",a.method"));
 assert.ok(server.includes("getFamilyMenuAssignment(row.code||row.familyCode)"));
 assert.ok(server.includes("['admin_verified','excel_source_verified','engineering_audited','taxonomy_gap'].includes(assignmentMethod)"));
 assert.ok(products.includes("['admin_verified','excel_source_verified','engineering_audited','taxonomy_gap'].includes(String(liveAssignment?.method || ''))"));
});


test('the 90-type Excel audit matrix reconciles all source family and SKU totals',()=>{
 const report=readFileSync('docs/catalog-technical-type-audit-2026-11-14.md','utf8');
 const section=report.split('## ماتریس کامل ۹۰ نوع فنی')[1]?.split('## تفسیر و تصمیم‌های ایمنی')[0]||'';
 const rows=section.split(/\r?\n/).filter(line=>line.trim().startsWith('|')&&!line.includes('---'));
 const data=rows.slice(1).map(line=>line.split('|').slice(1,-1).map(cell=>cell.trim()));
 const sum=(column:number)=>data.reduce((total,row)=>total+Number(row[column]||0),0);
 assert.equal(data.length,90);
 assert.equal(new Set(data.map(row=>row[2])).size,90);
 assert.equal(sum(3),1383);
 assert.equal(sum(4),10435);
 assert.equal(sum(5),1286);
 assert.equal(sum(6),8872);
 assert.equal(sum(7),97);
 assert.equal(sum(8),1563);
 assert.equal(reviewCodes.length,97);
 assert.equal(new Set(reviewCodes).size,97);
 assert.equal(Object.keys(CATALOG_FAMILY_MENU_ASSIGNMENTS).length,1286);
 assert.ok(Object.keys(CATALOG_FAMILY_MENU_ASSIGNMENTS).every(code=>code.startsWith('FAM-')));
 assert.ok(haulingReviewCodes.every(code=>reviewCodes.includes(code)&&!(code in CATALOG_FAMILY_MENU_ASSIGNMENTS)));
 assert.equal(Object.keys(CATALOG_FAMILY_MENU_ASSIGNMENTS).length+reviewCodes.length,1383);
});


test('familyless industrial belt SKUs are exposed individually without synthetic families and PVC units restore from source backup',()=>{
 const migration=readFileSync('ops/sql/20261116_belt_orphan_direct_skus_and_restore_pvc_units.sql','utf8');
 const rollback=readFileSync('ops/sql/20261116_belt_orphan_direct_skus_and_restore_pvc_units_rollback.sql','utf8');
 const expected=['10077','10265','10695','32929','34483','34854','38910','41630','58288','58304'];
 for(const code of expected) assert.ok(migration.includes(code),`missing standalone SKU ${code}`);
 assert.ok(migration.includes('INSERT INTO public.catalog_direct_skus'));
 assert.ok(migration.includes('source_family_code'));
 assert.ok(migration.includes("'UNRESOLVED','نیازمند تعیین تکلیف'"));
 assert.ok(migration.includes('backup_20261116_catalog_variants'));
 assert.ok(migration.includes('catalog_variants_unit_restore_backup_20261116'));
 assert.ok(migration.includes('<> 10'));
 assert.ok(migration.includes('<> 14'));
 assert.match(rollback,/catalog_orphan_belt_direct_backup_20261116/);
 assert.match(rollback,/catalog_variants_unit_restore_backup_20261116/);
 assert.doesNotMatch(migration,/INSERT\s+INTO\s+public\.catalog_families/i);
 assert.doesNotMatch(migration,/UPDATE\s+public\.catalog_variants\s+v\s+SET\s+family_code/i);
});
