import './catalogFixtures';
import test from 'node:test';
import assert from 'node:assert/strict';
import { USER_PRODUCTS } from '../src/data/userProducts';
import { getImageAssignmentAudit, imageFileName } from '../src/data/imageAssignments';
import { INDUSTRIAL_PRESET_SAMPLES } from '../src/data/recognitionSamples';
import review from '../docs/product-image-review.json';
import research from './fixtures/imageResearch.json';
import owner from './fixtures/ownerCataloguePhotos.json';

// Historical fixtures validate parity. Production UI fetches source records from PostgreSQL.
const byResearch=new Map(research.items.map(item=>[item.file,item]));
const byOwner=new Map(owner.items.map(item=>[item.file,item]));
const fixtures=review.items.map(item=>{
 const r=byResearch.get(item.file),p=byOwner.get(item.file);
 return {file:item.file,sha256:item.sha256,observed:item.observed,reason:item.reason,
  research:r?{visualType:p?.catalogueGroup||r.visualType,visibleFeatures:String(r.visibleFeatures||''),requiredChecks:r.requiredChecks||[],sourceSha256:r.sourceSha256,exactSku:r.exactSku,standardStatus:r.standardStatus}:undefined,
  ownerCatalogue:p?{catalogueGroup:p.catalogueGroup,page:p.page,pdfPage:p.page,matchRatio:0}:undefined
 };
});
test('all image assets have review status without turning sequential filenames into warehouse SKUs',()=>{
 const audit=getImageAssignmentAudit(USER_PRODUCTS,fixtures);
 assert.equal(audit.length,869);
 assert.equal(audit.filter(x=>x.status==='family-example').length,463);
 assert.equal(audit.filter(x=>x.status==='unassigned').length,406);
 assert.ok(audit.every(x=>x.requiresCodeEvidence));
 assert.ok(audit.every(x=>x.families.every(f=>f.skus.length===0)));
});
test('visually incompatible associations are removed, even when a family has a single SKU',()=>{
 const audit=getImageAssignmentAudit(USER_PRODUCTS,fixtures);
 for(const file of ['e(54).png','e(52).png'])assert.equal(audit.find(x=>x.file===file)?.status,'unassigned');
 const single=audit.find(x=>x.families.some(f=>f.candidateSkuCount===1));
 assert.ok(single);assert.equal(single.status,'family-example');assert.equal(single.requiresCodeEvidence,true);
});
test('actual valid SKU bindings are reported and unknown SKU references are rejected',()=>{
 const base=USER_PRODUCTS.find(p=>p.variants?.length)!;const code=base.variants![0].code;
 const product={...base,images:[],variants:base.variants!.map(v=>({...v,images:[]})),galleryImages:[{id:'x',url:'https://raw.githubusercontent.com/javanweb/imagesatlas/main/e(1).png',scope:'variant' as const,variantCode:code}]};
 const row=getImageAssignmentAudit([product],fixtures)[0];assert.equal(row.status,'sku-linked');assert.equal(row.families[0].skus[0].code,code);
 const invalid={...product,galleryImages:[{...product.galleryImages[0],variantCode:'NOT-IN-FAMILY'}]};assert.equal(getImageAssignmentAudit([invalid],fixtures)[0].status,'family-example');
});
test('filename parsing handles encoded URLs but does not accept legacy product IDs',()=>{
 assert.equal(imageFileName('https://raw.githubusercontent.com/javanweb/imagesatlas/main/e%28383%29.png'),'e(383).png');
 assert.equal(imageFileName('/storage/products/catalog/e(383).png'),'e(383).png');
 assert.equal(imageFileName('AT-E383'),'');
 assert.equal(imageFileName('https://unrelated.example/e(1).png'),'');
});
test('recognition examples never populate fabricated technical dimensions',()=>{
 for(const sample of INDUSTRIAL_PRESET_SAMPLES){assert.equal(sample.length,0);assert.equal(sample.width,0);assert.equal(sample.features,'');}
 assert.equal(INDUSTRIAL_PRESET_SAMPLES.length,4);
 for(const image of ['e(164).png','e(236).png','e(237).png']){
  assert.equal(INDUSTRIAL_PRESET_SAMPLES.find(x=>x.imageUrl.includes(image))?.title,'کفی کامل یاتاقان');
 }
 assert.equal(INDUSTRIAL_PRESET_SAMPLES.find(x=>x.imageUrl.includes('e(276).png'))?.title,'ریل راهنما زیر تسمه c');
 assert.equal(INDUSTRIAL_PRESET_SAMPLES.some(x=>x.imageUrl.includes('e(695).png')),false);
});

test('all unresolved images have detailed visual research without fabricated SKU or standard',()=>{
 const audit=getImageAssignmentAudit(USER_PRODUCTS,fixtures).filter(row=>row.status==='unassigned');
 assert.equal(audit.length,406);
 const researched=audit.filter(row=>row.research);
 assert.equal(researched.length,405,'historical visual research covers exactly 405 unresolved images');
 assert.equal(audit.filter(row=>!row.research).length,1,'one additional photo is unassigned without verified research');
 for(const row of researched){assert.equal(row.research!.sourceSha256,row.sha256);assert.equal(row.research!.exactSku,null);assert.equal(row.research!.standardStatus,'not-established');assert.ok(row.research!.requiredChecks.length>=3);}
});

test('direct SKU image assignments count as linked without requiring a family row',()=>{
 const record={file:'e(900).png',sha256:'direct-image-hash',observed:'تصویر کد مستقیم',reason:''};
 const direct=[{
  skuCode:'DIRECT-900',name:'کالای مستقیم',imageUrl:'/storage/products/catalog/e(900).png',
  categorySlug:'excel-v2-1-1',categoryName:'تسمه تایمینگ',submenu:'لاستیکی فابریک',
  subcategory:'لاستیکی فابریک ساده و دنده‌دار',sourceFamilyCode:null,active:true
 }];
 const row=getImageAssignmentAudit([], [record], direct)[0];
 assert.equal(row.status,'sku-linked');
 assert.equal(row.directSkus.length,1);
 assert.equal(row.directSkus[0].skuCode,'DIRECT-900');
 assert.equal(row.families.length,0);
 assert.equal(row.requiresCodeEvidence,false);
});


test('newly uploaded family and SKU images appear in the audit with their exact persisted URL',()=>{
 const base=USER_PRODUCTS.find(product=>product.variants?.length)!;
 const skuCode=base.variants![0].code;
 const familyUrl='/storage/products/assigned-family-image.webp';
 const skuUrl='/storage/products/assigned-sku-image.webp';
 const family={...base,images:[familyUrl],galleryImages:[{
  id:'family-upload',url:familyUrl,fileName:'assigned-family-image.webp',scope:'family' as const,identityVerified:false
 }]};
 const skuProduct={...base,images:[],galleryImages:[{
  id:'sku-upload',url:skuUrl,fileName:'assigned-sku-image.webp',scope:'variant' as const,variantCode:skuCode,identityVerified:false
 }],variants:base.variants!.map(variant=>({...variant,images:variant.code===skuCode?[skuUrl]:[]}))};
 const familyRow=getImageAssignmentAudit([family],[]).find(row=>row.file==='assigned-family-image.webp');
 const skuRow=getImageAssignmentAudit([skuProduct],[]).find(row=>row.file==='assigned-sku-image.webp');
 assert.equal(familyRow?.imageUrl,familyUrl);
 assert.equal(familyRow?.status,'family-example');
 assert.equal(skuRow?.imageUrl,skuUrl);
 assert.equal(skuRow?.status,'sku-linked');
 assert.equal(skuRow?.families[0].skus[0].code,skuCode);
});

test('new direct-SKU uploads appear in the audit as connected to their exact product code',()=>{
 const imageUrl='/storage/categories/direct-sku-upload.webp';
 const rows=getImageAssignmentAudit([],[],[{
  skuCode:'DIRECT-UPLOAD-01',name:'کد مستقیم آپلودشده',imageUrl,categorySlug:'excel-v2-1-1',active:true
 }]);
 assert.equal(rows.length,1);
 assert.equal(rows[0].imageUrl,imageUrl);
 assert.equal(rows[0].status,'sku-linked');
 assert.equal(rows[0].directSkus[0].skuCode,'DIRECT-UPLOAD-01');
});
