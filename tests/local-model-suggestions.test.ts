import test from 'node:test';
import assert from 'node:assert/strict';
import type {Product} from '../src/types';
import {localModelSuggestions} from '../src/services/localModelSuggestions';
import {localVisionResult} from '../src/services/localVision';

const family=(code:string,count=5)=>({
 code,name:code+' gear',active:true,brand:'real',images:[],
 variants:Array.from({length:count},(_,i)=>({
  code:code+'-'+i,name:'gear '+i,model:'model-'+i,size:String(i+10),active:true,
  images:[`/storage/products/catalog/e(${i+1}).png`],
  technicalSpecs:[{key:'دندانه',value:String(20+i)}]
 }))
}) as unknown as Product;
const hit=(familyCode:string,code:string|undefined,score:number,id=code||familyCode,url?:string)=>{
 const index=code ? Number(code.split('-').pop())+1 : 1;
 const photoUrl=url||'/storage/products/catalog/e('+index+').png';
 return {score,row:{id,url:photoUrl,label:id,revision:'1',bindings:[{familyCode,code,verified:true}]}};
};

test('independent SKU photographs from one family are returned separately and nearest first',()=>{
 const p=family('gear');
 const hits=[hit('gear','gear-0',0.8),hit('gear','gear-1',0.94),hit('gear','gear-2',0.88),hit('gear','gear-3',0.91),hit('gear','gear-4',0.84)];
 const list=localModelSuggestions(hits,[p]);
 assert.deepEqual(list.map(item=>item.code),['gear-1','gear-3','gear-2','gear-4','gear-0']);
 assert.ok(list.every(item=>item.matchBasis==='visual'&&item.imageScope==='variant'));
 assert.deepEqual(list[0].specs,[{key:'دندانه',value:'21'}]);
 const result=localVisionResult(hits,[p],{total:5,indexed:5,ready:true},'/customer');
 assert.equal(result.modelSuggestions!.length,5);
 assert.equal(result.similarCandidates!.length,5);
 assert.ok(result.catalogImageMatches!.every(photo=>photo.bindings.length===1&&!!photo.bindings[0].code));
});

test('the best photograph wins when one real SKU has multiple candidate photos',()=>{
 const p=family('gear',1);
 p.variants![0].images=['/storage/products/catalog/e(2).png','/storage/products/catalog/e(9).png'];
 const lower=hit('gear','gear-0',0.72,'lower','/storage/products/catalog/e(2).png');
 const best=hit('gear','gear-0',0.93,'best','/storage/products/catalog/e(9).png');
 const list=localModelSuggestions([lower,best],[p]);
 assert.equal(list.length,1);
 assert.equal(list[0].image,best.row.url);
 assert.equal(list[0].visualScore,93);
});

test('family-only photos never create family cards or SKU suggestions',()=>{
 const p=family('gear',3);
 const familyPhoto=hit('gear',undefined,0.9,'family-photo');
 const list=localModelSuggestions([familyPhoto],[p]);
 assert.deepEqual(list,[]);
 const result=localVisionResult([familyPhoto],[p],{total:1,indexed:1,ready:true},'/customer');
 assert.deepEqual(result.catalogImageMatches,[]);
 assert.deepEqual(result.modelSuggestions,[]);
 assert.deepEqual(result.similarCandidates,[]);
});

test('a photo bound to multiple SKUs or multiple families is rejected as ambiguous',()=>{
 const p=family('gear',2),other=family('other',1);
 const shared=hit('gear','gear-0',0.97,'shared');
 shared.row.bindings.push({familyCode:'gear',code:'gear-1',verified:true});
 assert.deepEqual(localModelSuggestions([shared],[p]),[]);
 const crossFamily=hit('gear','gear-0',0.95,'cross-family');
 crossFamily.row.bindings.push({familyCode:'other',code:undefined,verified:true});
 assert.deepEqual(localModelSuggestions([crossFamily],[p,other]),[]);
});

test('an exact SKU photo lists sibling dimensions as alternatives but visually matches only its owner',()=>{
 const p=family('gear',3);
 const exact=hit('gear','gear-0',0.97,'sku-photo','/storage/products/catalog/e(1).png');
 const list=localModelSuggestions([exact],[p]);
 assert.deepEqual(list.map(item=>item.code),['gear-0','gear-1','gear-2']);
 assert.equal(list[0].matchBasis,'visual');
 assert.equal(list[0].imageScope,'variant');
 assert.equal(list[0].image,exact.row.url);
 assert.ok(list.slice(1).every(item=>item.matchBasis==='family'&&item.imageScope==='variant'));
 assert.deepEqual(list.map(item=>item.image),[
  '/storage/products/catalog/e(1).png',
  '/storage/products/catalog/e(2).png',
  '/storage/products/catalog/e(3).png',
 ]);
 const result=localVisionResult([exact],[p],{total:3,indexed:3,ready:true},'/customer');
 assert.deepEqual(result.modelSuggestions?.map(item=>item.code),['gear-0','gear-1','gear-2']);
 assert.deepEqual(result.similarCandidates?.map(item=>item.code),['gear-0']);
 assert.deepEqual(result.catalogImageMatches?.[0]?.bindings.map(binding=>binding.code),['gear-0']);
});

test('OCR can corroborate an already matched SKU but cannot create a sibling or family candidate',()=>{
 const p=family('gear',3);
 const exact=hit('gear','gear-0',0.85,'sku-photo','/storage/products/catalog/e(1).png');
 const sameSku=localModelSuggestions([exact],[p],[{text:'gear-0',confidence:96}]);
 assert.deepEqual(sameSku.map(item=>item.code),['gear-0','gear-1','gear-2']);
 assert.ok(sameSku[0].reason.includes('کد خوانده‌شده'));
  assert.ok(sameSku.slice(1).every(item=>item.matchBasis==='family'&&!item.reason.includes('کد خوانده‌شده')));
 assert.ok(sameSku.slice(1).every(item=>item.matchBasis==='family'&&!item.reason.includes('کد خوانده‌شده')));
 const siblingOnly=localModelSuggestions([exact],[p],[{text:'gear-2',confidence:96}]);
 assert.deepEqual(siblingOnly.map(item=>item.code),['gear-0','gear-1','gear-2']);
 assert.equal(siblingOnly.find(item=>item.code==='gear-2')?.matchBasis,'family');
 const familyOnly=localModelSuggestions([hit('gear',undefined,0.95,'family-photo')],[p],[{text:'gear-2',confidence:96}]);
 assert.deepEqual(familyOnly,[]);
});

test('weak photos, inactive families and non-existent SKU bindings do not produce visual suggestions',()=>{
 const active=family('gear',2),inactive={...family('hidden'),active:false};
 assert.deepEqual(localModelSuggestions([hit('gear','gear-0',0.4)],[active]),[]);
 assert.deepEqual(localModelSuggestions([hit('hidden','hidden-0',0.99)],[inactive]),[]);
 assert.deepEqual(localModelSuggestions([hit('gear','invented',0.9)],[active]),[]);
});

test('low-scoring sibling photos are not promoted by a family-only photo',()=>{
 const p=family('gear',3);
 const list=localModelSuggestions([
  hit('gear',undefined,0.9,'family-photo'),
  hit('gear','gear-0',0.51,'sku-0'),
  hit('gear','gear-1',0.62,'sku-1'),
  hit('gear','gear-2',0.57,'sku-2')
 ],[p]);
 assert.deepEqual(list,[]);
});

test('unscoped family images cannot outrank or replace an exact SKU image',()=>{
 const coded=family('coded',1),uncoded=family('uncoded',0);
 const familyPhoto=hit('uncoded',undefined,0.96,'uncoded-family-photo');
 const skuPhoto=hit('coded','coded-0',0.84,'coded-sku-photo');
 const list=localModelSuggestions([skuPhoto,familyPhoto],[coded,uncoded]);
 assert.deepEqual(list.map(item=>item.code),['coded-0']);
 assert.equal(list[0].familyCode,'coded');
});
