import test from 'node:test';
import assert from 'node:assert/strict';
import {
  effectiveWebsiteSaleMode, parseWebsitePriceGrade, resolveGradedWebsitePrice,
  type WebsiteBasePrice, type WebsitePriceGrade,
} from '../server/websitePricePolicy';

const valid = {
  sku:'SKU-44', requestedMode:'display_price', sepidarPriceSourceVerified:true,
  canSeePrice:true, assignedGrade:'B', now:1000,
  grade:{code:'B',adjustmentBasisPoints:-500,active:true} satisfies WebsitePriceGrade,
  base:{source:'sepidar',sku:'SKU-44',amount:10001,currency:'IRR',validUntil:1001} satisfies WebsiteBasePrice,
} as const;

test('quote-only is the default until both mode and source are verified',()=>{
  assert.equal(effectiveWebsiteSaleMode(undefined,true),'quote_only');
  assert.equal(effectiveWebsiteSaleMode('display_price',false),'quote_only');
  assert.equal(effectiveWebsiteSaleMode('display_price',true),'display_price');
});

test('grade performs an exact local signed adjustment without changing the source amount',()=>{
  assert.deepEqual(resolveGradedWebsitePrice(valid),{sku:'SKU-44',amount:9501,currency:'IRR'});
  assert.equal(resolveGradedWebsitePrice({...valid,grade:{...valid.grade,adjustmentBasisPoints:500}})?.amount,10501);
  assert.equal(valid.base.amount,10001);
  assert.equal(parseWebsitePriceGrade({...valid.grade,unitPrice:900}),null);
  assert.equal(parseWebsitePriceGrade({...valid.grade,adjustmentBasisPoints:-10000}),null);
});

test('missing permission, grade, expected SKU or valid price evidence never falls back to a visible price',()=>{
  assert.equal(resolveGradedWebsitePrice({...valid,canSeePrice:false}),null);
  assert.equal(resolveGradedWebsitePrice({...valid,assignedGrade:null}),null);
  assert.equal(resolveGradedWebsitePrice({...valid,assignedGrade:'C'}),null);
  assert.equal(resolveGradedWebsitePrice({...valid,grade:{...valid.grade,active:false}}),null);
  assert.equal(resolveGradedWebsitePrice({...valid,now:valid.base.validUntil}),null);
  assert.equal(resolveGradedWebsitePrice({...valid,sku:'other'}),null);
  assert.equal(resolveGradedWebsitePrice({...valid,base:{...valid.base,amount:0}}),null);
  assert.equal(resolveGradedWebsitePrice({...valid,grade:{...valid.grade,adjustmentBasisPoints:10000},base:{...valid.base,amount:Number.MAX_SAFE_INTEGER}}),null);
});
