import test from 'node:test';
import assert from 'node:assert/strict';
import {LocalVisionDetectionCache,selectCachedLocalQuery} from '../src/services/localVisionDetectionCache';

const query={model:'dinov2-test',vectors:[[0.1,0.2]],region:null,viewRegions:[null,{x:0.2,y:0.2,width:0.3,height:0.3}],markings:[],ocrAvailable:false};
const region={x:0.2,y:0.2,width:0.3,height:0.3};

test('detection cache reuses only the exact uploaded image and model',()=>{
 const cache=new LocalVisionDetectionCache(1000,4);
 cache.set('id',{imageFingerprint:'sha256:a',model:'dinov2-test',query,queryRegions:[region],selectedRegion:region},10);
 assert.equal(cache.get('id','sha256:a','dinov2-test',20)?.selectedRegion,region);
 assert.equal(cache.get('id','sha256:b','dinov2-test',20),undefined);
 assert.equal(cache.get('id','sha256:a','another-model',20),undefined);
});

test('detection cache expires stale entries and removes them',()=>{
 const cache=new LocalVisionDetectionCache(100,4);
 cache.set('id',{imageFingerprint:'sha256:a',model:'dinov2-test',query,queryRegions:[region]},10);
 assert.equal(cache.get('id','sha256:a','dinov2-test',111),undefined);
 assert.equal(cache.get('id','sha256:a','dinov2-test',112),undefined);
});

test('detection cache remains bounded and evicts the oldest entry',()=>{
 const cache=new LocalVisionDetectionCache(1000,2);
 cache.set('one',{imageFingerprint:'sha256:one',model:'m',query,queryRegions:[]},1);
 cache.set('two',{imageFingerprint:'sha256:two',model:'m',query,queryRegions:[]},2);
 cache.set('three',{imageFingerprint:'sha256:three',model:'m',query,queryRegions:[]},3);
 assert.equal(cache.get('one','sha256:one','m',4),undefined);
 assert.ok(cache.get('two','sha256:two','m',4));
 assert.ok(cache.get('three','sha256:three','m',4));
});

test('selected crop reuses all four rotation vectors and never another crop',()=>{
  const a={x:0.1,y:0.2,width:0.3,height:0.4},b={x:0.5,y:0.2,width:0.3,height:0.4};
  const query={
   model:'dinov2-test',
   vectors:[[1,0],[0,1],[-1,0],[0,-1],[0.5,0.5]],
   region:null,
   viewRegions:[a,a,a,a,b],
   markings:[{text:'41506',confidence:99}],
   ocrAvailable:true,
  };
  const crop=selectCachedLocalQuery(query,a)!;
  assert.deepEqual(crop.vectors,[[1,0],[0,1],[-1,0],[0,-1]]);
  assert.deepEqual(crop.viewRegions,[null,null,null,null]);
  assert.deepEqual(crop.markings,[]);
  assert.equal(crop.ocrAvailable,false);
});
