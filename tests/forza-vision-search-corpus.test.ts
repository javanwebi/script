import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Product } from '../src/types';
import { APPROVED_FORZA_VISION_FAMILIES, APPROVED_FORZA_VISION_IMAGES } from '../src/utils/forzaVisionAllowlist';
import { buildApprovedForzaVisionCatalog } from '../src/services/approvedForzaVisionCatalog';
import { buildForzaVisionSearchCorpus } from '../src/services/forzaVisionSearchCorpus';

const imageUrl=(id:string)=>'/storage/products/catalog/'+id;
const makeInputs=()=>{
 const manifest=Array.from({length:869},(_,index)=>({fileName:`e(${index+1}).png`,label:`Archive photo ${index+1}`}));
 const revisions=new Map(manifest.map(row=>[row.fileName,'a'.repeat(64)]));
 const sourceProducts=APPROVED_FORZA_VISION_FAMILIES.map(rule=>{
  const familyImageIds=rule.scope==='family'?[rule.imageId,...(rule.additionalImageIds||[])]:[];
  const galleryImages=[
   ...familyImageIds.map((id,index)=>({id:'family-'+id,url:imageUrl(id),scope:'family' as const,identityVerified:true,title:rule.familyName,order:index,familyCode:rule.familyCode})),
   ...rule.variants.flatMap((variant,index)=>variant.imageId?[{
    id:'sku-'+variant.code+'-'+variant.imageId,url:imageUrl(variant.imageId),scope:'variant' as const,
    identityVerified:true,variantCode:variant.code,title:variant.name||rule.familyName,order:familyImageIds.length+index,familyCode:rule.familyCode,
   }]:[]),
  ];
  return {
   code:rule.familyCode,name:rule.familyName,active:true,brand:'FORZA',categorySlug:'test',categoryName:'آزمون',
   subcategory:'قطعات صنعتی',technicalSpecs:[],prices:{base:0,retail:0,wholesale:0,dealer:0},stock:0,
   inquiryOnly:true,images:familyImageIds.map(imageUrl),image:familyImageIds[0]?imageUrl(familyImageIds[0]):undefined,
   tags:[],unit:'عدد',galleryImages,
   variants:rule.variants.map(variant=>({
    code:variant.code,name:variant.name||rule.familyName,size:variant.size,active:true,
    images:variant.imageId?[imageUrl(variant.imageId)]:[],technicalSpecs:[],
   })),
  };
 }) as Product[];
 const approved=buildApprovedForzaVisionCatalog(sourceProducts);
 return {manifest,revisions,approvedProducts:approved.products,approvedImages:approved.images};
};

test('FORZA indexes all 869 archive photos but binds only 19 owner-approved SKU and family references',()=>{
 const {manifest,revisions,approvedImages}=makeInputs();
 const corpus=buildForzaVisionSearchCorpus(manifest,approvedImages,revisions);
 assert.equal(corpus.length,869);
 assert.equal(new Set(corpus.map(row=>row.id)).size,869);
 assert.equal(corpus.filter(row=>row.bindings.length>0).length,19);
 assert.equal(corpus.filter(row=>row.bindings.length===0).length,850);
 assert.deepEqual(corpus.filter(row=>row.bindings.length>0).map(row=>row.id).sort(),[...APPROVED_FORZA_VISION_IMAGES].sort());
 assert.deepEqual(corpus.filter(row=>row.bindings.length===0).map(row=>row.id).sort(),
  manifest.map(row=>row.fileName).filter(id=>!APPROVED_FORZA_VISION_IMAGES.includes(id as typeof APPROVED_FORZA_VISION_IMAGES[number])).sort());
});

test('an unapproved archive photo cannot create a product suggestion; an exact SKU photo expands its complete family',async()=>{
 const {manifest,revisions,approvedProducts,approvedImages}=makeInputs();
 const corpus=buildForzaVisionSearchCorpus(manifest,approvedImages,revisions);
 const {localModelSuggestions}=await import('../src/services/localModelSuggestions');
 const {localVisionResult}=await import('../src/services/localVision');
 const pillow=approvedProducts.find(product=>product.code==='PFAM-کفی-یاتاقان-صن-GENERIC--PILLOW-BLOCK-279')!;
 const unapproved=corpus.find(row=>row.id==='e(1).png')!;
 const approved=corpus.find(row=>row.id==='e(236).png')!;
 assert.deepEqual(localModelSuggestions([{row:unapproved,score:0.99,visualScore:0.99}],approvedProducts,[],0.65),[]);
 const suggestions=localModelSuggestions([{row:approved,score:0.99,visualScore:0.99}],approvedProducts,[],0.65);
 assert.deepEqual(suggestions.map(item=>item.code).sort(),['10042','37180','40078']);
 assert.equal(suggestions.find(item=>item.code==='37180')?.matchBasis,'visual');
 assert.equal(suggestions.find(item=>item.code==='10042')?.imageScope,'variant');
 assert.equal(suggestions.find(item=>item.code==='40078')?.imageScope,'variant');
 assert.equal(pillow.variants?.length,3);

 const result=localVisionResult(
  corpus.map(row=>({row,score:0.99,visualScore:0.99})),
  approvedProducts,
  {total:869,indexed:869,ready:true},
  '/customer-upload',
 );
 const approvedIds=new Set<string>(APPROVED_FORZA_VISION_IMAGES);
 assert.ok(result.catalogImageMatches?.length);
 assert.ok(result.catalogImageMatches?.every(match=>approvedIds.has(match.imageId)));
 assert.equal(result.modelSuggestions?.length,26);
 assert.ok(result.similarCandidates?.every(item=>approvedProducts.some(product=>product.variants?.some(variant=>variant.code===item.code))));
});

test('when no image clears the confident threshold, show cautious closest family options instead of a blank result',async()=>{
 const {manifest,revisions,approvedProducts,approvedImages}=makeInputs();
 const corpus=buildForzaVisionSearchCorpus(manifest,approvedImages,revisions);
 const {localVisionResult}=await import('../src/services/localVision');
 const lowScoreSkuPhoto=corpus.find(row=>row.id==='e(236).png')!;
 const weakerOtherFamilyPhoto=corpus.find(row=>row.id==='e(276).png')!;
 const result=localVisionResult([
  {row:lowScoreSkuPhoto,score:0.42,visualScore:0.42},
  {row:weakerOtherFamilyPhoto,score:0.36,visualScore:0.36},
 ],approvedProducts,{total:869,indexed:869,ready:true},'/customer-upload',0.65,undefined,true);
 assert.deepEqual(result.modelSuggestions?.map(item=>item.code).sort(),['10042','37180','40078']);
 assert.ok(result.modelSuggestions?.every(item=>item.matchBasis==='explore'));
 assert.deepEqual(result.similarCandidates,[]);
 assert.match(result.summary.catalogAvailability?.statusFarsiTitle||'',/نزدیک‌ترین گزینه‌ها/);
 assert.match(result.catalogSearchWarning||'',/نزدیک‌ترین گزینه‌ها برای بررسی/);
});

test('a verified family reference returns every active family SKU without claiming an exact SKU match',async()=>{
 const {manifest,revisions,approvedProducts,approvedImages}=makeInputs();
 const corpus=buildForzaVisionSearchCorpus(manifest,approvedImages,revisions);
 const {localVisionResult}=await import('../src/services/localVision');
 const familyPhoto=corpus.find(row=>row.id==='e(276).png')!;
 const result=localVisionResult([{row:familyPhoto,score:0.94,visualScore:0.94}],approvedProducts,
  {total:869,indexed:869,ready:true},'/customer-upload');
 assert.deepEqual(result.modelSuggestions?.map(item=>item.code).sort(),['10812','33005']);
 assert.ok(result.modelSuggestions?.every(item=>item.matchBasis==='family'&&item.imageScope==='family'));
 assert.deepEqual(result.similarCandidates,[]);
 assert.equal(result.catalogImageMatches?.[0]?.bindings[0]?.code,undefined);
});

test('FORZA refuses an incomplete, duplicated, or unversioned 869-photo corpus',()=>{
 const {manifest,revisions,approvedImages}=makeInputs();
 assert.throws(()=>buildForzaVisionSearchCorpus(manifest.slice(1),approvedImages,revisions),/869/);
 const duplicated=[...manifest];
 duplicated[868]={...duplicated[868],fileName:duplicated[0].fileName};
 assert.throws(()=>buildForzaVisionSearchCorpus(duplicated,approvedImages,revisions),/Duplicate|869/);
 const missingRevision=new Map(revisions);
 missingRevision.delete('e(869).png');
 assert.throws(()=>buildForzaVisionSearchCorpus(manifest,approvedImages,missingRevision),/SHA-256/);
});
