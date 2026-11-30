import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {localVisionResult,embedLocalImages,LOCAL_VISION_MODEL} from '../src/services/localVision';
import type {Product} from '../src/types';

const products=[{code:'family',name:'خانواده واقعی',active:true,variants:[{code:'sku',name:'کالای واقعی',active:true,images:['/storage/products/catalog/e(1).png','/storage/products/catalog/e(2).png'],technicalSpecs:[{key:'سایز',value:'20'}]},{code:'other-size',active:true,images:['/storage/products/catalog/e(3).png']},{code:'inactive',active:false,images:['/storage/products/catalog/e(4).png']}]}] as Product[];
const hit=(bindings:any[],score=0.9,url='/storage/products/catalog/e(1).png',id='photo')=>({score,row:{id,url,revision:'1',label:'قطعه',bindings}});
const coverage={total:1,indexed:1,ready:true};
test('family-only photos never create family cards or SKU suggestions',()=>{
 const result=localVisionResult([hit([{familyCode:'family',verified:false}])],products,coverage,'/customer');
 assert.deepEqual(result.catalogImageMatches,[]);
 assert.deepEqual(result.similarCandidates,[]);
 assert.deepEqual(result.modelSuggestions,[]);
 assert.deepEqual(result.matchedProducts,[]);
 assert.equal(result.summary.exactVisualMatch,false);
});
test('family-only photos remain excluded even when the family has active coded SKUs',()=>{
 const uncoded=[{...products[0],code:'uncoded',name:'قطعه بدون کد'}] as Product[];
 const result=localVisionResult([hit([{familyCode:'uncoded',verified:false}],0.99)],uncoded,coverage,'/customer');
 assert.deepEqual(result.catalogImageMatches,[]);
 assert.deepEqual(result.modelSuggestions,[]);
 assert.deepEqual(result.similarCandidates,[]);
});
test('only an exact active SKU binding whose own URL matches can be returned',()=>{
 const result=localVisionResult([hit([{familyCode:'family',code:'sku',verified:true}])],products,coverage,'/customer');
 assert.deepEqual(result.similarCandidates!.map(p=>p.code),['sku']);
 assert.equal(result.similarCandidates![0].imageScope,'variant');
 assert.equal(result.similarCandidates![0].image,'/storage/products/catalog/e(1).png');
 assert.deepEqual(result.similarCandidates![0].specs,[{key:'سایز',value:'20'}]);
 assert.equal(result.catalogImageMatches![0].bindings.length,1);
});
test('a photo shared by multiple SKU bindings is rejected instead of fanning out',()=>{
 const result=localVisionResult([hit([
  {familyCode:'family',code:'sku',verified:false},
  {familyCode:'family',code:'other-size',verified:false}
 ])],products,coverage,'/customer');
 assert.deepEqual(result.catalogImageMatches,[]);
 assert.deepEqual(result.similarCandidates,[]);
 assert.deepEqual(result.modelSuggestions,[]);
});
test('a photo shared across families is rejected as ambiguous',()=>{
 const second={code:'other-family',name:'خانواده دوم',active:true,variants:[{code:'second-sku',active:true,images:['/storage/products/catalog/e(5).png']}]};
 const result=localVisionResult([hit([
  {familyCode:'family',code:'sku',verified:false},
  {familyCode:'other-family',code:'second-sku',verified:false}
 ])],[...products,second] as Product[],coverage,'/customer');
 assert.deepEqual(result.catalogImageMatches,[]);
 assert.deepEqual(result.similarCandidates,[]);
 assert.deepEqual(result.modelSuggestions,[]);
});
test('weak or invalid similarity yields no invented nearest match or absence/stock claim',()=>{
 const result=localVisionResult([hit([],0.4),hit([],NaN)],products,coverage,'/customer');
 assert.deepEqual(result.catalogImageMatches,[]);assert.deepEqual(result.similarCandidates,[]);
 assert.match(result.summary.catalogAvailability!.statusFarsiMessage,/عکس واضح‌تر/);
});
test('local embedding HTTP transport sends private bytes only to configured local encoder and validates its space',async()=>{
 let bad=false,requests=0;
 const server=http.createServer(async(req,res)=>{
  requests++;assert.equal(req.url,'/embed');assert.equal(req.headers.authorization,'Bearer private-local-token');
  let raw='';for await(const chunk of req)raw+=chunk;
  assert.deepEqual(JSON.parse(raw).images,['cmVhbCBwaG90bw==']);
  res.setHeader('content-type','application/json');res.end(JSON.stringify({model:bad?'wrong-model':LOCAL_VISION_MODEL,vectors:[Array(384).fill(0.1)]}));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const env={LOCAL_VISION_URL:`http://127.0.0.1:${(server.address() as any).port}`,LOCAL_VISION_TOKEN:'private-local-token'};
  assert.equal((await embedLocalImages([Buffer.from('real photo')],env))[0].length,384);
  bad=true;await assert.rejects(()=>embedLocalImages([Buffer.from('real photo')],env),/mismatch/);
  await assert.rejects(()=>embedLocalImages([Buffer.from('real photo')],{...env,LOCAL_VISION_TOKEN:''}),/authentication/);
  assert.equal(requests,2);
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
test('OCR and geometric evidence can rerank but cannot rescue a weak SKU photo',async()=>{
 const {rankLocalEvidence}=await import('../src/services/localVision');
 const p=[{code:'family',active:true,variants:[{code:'sku',active:true,images:['/storage/products/catalog/e(1).png']}]}] as Product[];
 const weak={...hit([{familyCode:'family',code:'sku',verified:true}],0.56),geometry:{supported:true,inliers:30,coverage:0.4}};
 const ranked=rankLocalEvidence([weak],p,[{text:'sku',confidence:96}]);
 assert.equal(ranked[0].codeHint,true);
 assert.ok(ranked[0].score>0.65);
 const result=localVisionResult(ranked,p,coverage,'/customer');
 assert.deepEqual(result.catalogImageMatches,[]);
 const ambiguous=[...p,{code:'other',active:true,variants:[{code:'s-k-u',active:true,images:['/storage/products/catalog/e(3).png']}]}] as Product[];
 assert.equal(rankLocalEvidence([weak],ambiguous,[{text:'sku',confidence:96}])[0].codeHint,false);
});
test('SKU photo ranking is independent across families and dimensions',()=>{
 const second={code:'other',name:'خانواده دوم',active:true,variants:[{code:'second-sku',active:true,images:['/storage/products/catalog/e(5).png']}]};
 const hits=[
  hit([{familyCode:'family',code:'sku',verified:true}],0.97,'/storage/products/catalog/e(1).png','a'),
  hit([{familyCode:'family',code:'other-size',verified:true}],0.96,'/storage/products/catalog/e(3).png','b'),
  hit([{familyCode:'other',code:'second-sku',verified:true}],0.955,'/storage/products/catalog/e(5).png','c'),
 ];
 const result=localVisionResult(hits,[...products,second] as Product[],{total:4,indexed:4,ready:true},'/customer');
 assert.equal(result.catalogImageMatches!.length,3);
 assert.deepEqual(result.catalogImageMatches!.map(photo=>photo.bindings[0].code),['sku','other-size','second-sku']);
});
test('OCR only corroborates the same visually matched SKU and cannot create a family result',()=>{
 const p=[{code:'family',name:'بلبرینگ',active:true,variants:[{code:'6203ZZ',name:'بلبرینگ واقعی',active:true,images:['/storage/products/catalog/e(1).png']}]}] as Product[];
 const q={vectors:[],markings:[{text:'6203ZZ',confidence:96}],ocrAvailable:true};
 const result=localVisionResult([hit([{familyCode:'family',code:'6203ZZ',verified:true}],0.9)],p,coverage,'/customer',0.65,q);
 assert.equal(result.similarCandidates![0].code,'6203ZZ');
 assert.equal(result.similarCandidates![0].matchType,'visual');
 assert.deepEqual(result.matchedProducts,[]);
 const familyOnly=localVisionResult([hit([{familyCode:'family',verified:false}],0.9)],p,coverage,'/customer',0.65,q);
 assert.deepEqual(familyOnly.similarCandidates,[]);
});
test('query timeout falls back to a full-frame SKU embedding instead of failing recognition',async()=>{
 let queryRequests=0,embedRequests=0;
 const server=http.createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  res.setHeader('content-type','application/json');
  if(req.url==='/query'){
   queryRequests++;res.statusCode=503;res.end(JSON.stringify({error:'query temporarily unavailable'}));return;
  }
  assert.equal(req.url,'/embed');embedRequests++;
  assert.deepEqual(JSON.parse(raw).images,['cGhvdG8=']);
  res.end(JSON.stringify({model:LOCAL_VISION_MODEL,vectors:[Array(384).fill(0.1)]}));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const env={LOCAL_VISION_URL:`http://127.0.0.1:${(server.address() as any).port}`,LOCAL_VISION_TOKEN:'private-local-token'};
  const {describeLocalQuery}=await import('../src/services/localVision');
  const query=await describeLocalQuery(Buffer.from('photo'),env);
  assert.equal(query.model,LOCAL_VISION_MODEL);
  assert.equal(query.vectors.length,1);
  assert.equal(query.vectors[0].length,384);
  assert.deepEqual(query.viewRegions,[null]);
  assert.deepEqual(query.markings,[]);
  assert.equal(query.ocrAvailable,false);
  assert.equal(queryRequests,1);
  assert.equal(embedRequests,1);
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('extended local query transport validates protocol, crop and bounded geometric response',async()=>{
 const {describeLocalQuery,geometricEvidence,LOCAL_VISION_PIPELINE}=await import('../src/services/localVision');
 let broken=false;
 const server=http.createServer(async(req,res)=>{
  for await(const _chunk of req){};
  res.setHeader('content-type','application/json');
  res.end(JSON.stringify(req.url==='/query'?{model:LOCAL_VISION_MODEL,pipeline:LOCAL_VISION_PIPELINE,vectors:[Array(384).fill(0.1)],viewRegions:[null],region:broken?{x:-1,y:0,width:1,height:1}:null,markings:[{text:'6203ZZ',confidence:96}],ocrAvailable:true}:{model:LOCAL_VISION_MODEL,pipeline:LOCAL_VISION_PIPELINE,evidence:[{supported:true,inliers:20,coverage:0.3}]}));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const env={LOCAL_VISION_URL:`http://127.0.0.1:${(server.address() as any).port}`,LOCAL_VISION_TOKEN:'private-local-token'};
  assert.equal((await describeLocalQuery(Buffer.from('photo'),env)).markings[0].text,'6203ZZ');
  assert.equal((await geometricEvidence(Buffer.from('photo'),[Buffer.from('candidate')],env))[0].supported,true);
  broken=true;await assert.rejects(()=>describeLocalQuery(Buffer.from('photo'),env),/Invalid local query/);
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('MobileCLIP uses an isolated 512-dimensional space and validates bounded crop metadata',async()=>{
 const {localVisionProfile,describeLocalQuery}=await import('../src/services/localVision');
 assert.notEqual(localVisionProfile({LOCAL_VISION_ENCODER:'mobileclip2-s0'}).model,LOCAL_VISION_MODEL);
 assert.throws(()=>localVisionProfile({LOCAL_VISION_ENCODER:'unknown'}),/Unsupported/);
 let broken=false;
 const profile=localVisionProfile({LOCAL_VISION_ENCODER:'mobileclip2-s0'});
 const server=http.createServer(async(req,res)=>{
  for await(const _chunk of req){};
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({model:profile.model,pipeline:profile.pipeline,vectors:[Array(512).fill(0.1),Array(512).fill(0.1)],viewRegions:broken?[null]:[null,{x:0.4,y:0.3,width:0.2,height:0.3}],region:null,markings:[],ocrAvailable:false}));
 });
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 try{
  const env={LOCAL_VISION_ENCODER:'mobileclip2-s0',LOCAL_VISION_URL:`http://127.0.0.1:${(server.address() as any).port}`,LOCAL_VISION_TOKEN:'private-local-token'};
  assert.equal((await describeLocalQuery(Buffer.from('photo'),env)).vectors[0].length,512);
  await assert.rejects(()=>describeLocalQuery(Buffer.from('photo'),{...env,LOCAL_VISION_ENCODER:'dinov2-small'}),/mismatch/);
  broken=true;await assert.rejects(()=>describeLocalQuery(Buffer.from('photo'),env),/regions/);
 }finally{await new Promise<void>(r=>server.close(()=>r()));}
});

test('moderate MobileCLIP evidence requires two distinct photos of the same active SKU',async()=>{
 const {localVisionProfile}=await import('../src/services/localVision');
 const query={model:localVisionProfile({LOCAL_VISION_ENCODER:'mobileclip2-s0'}).model,vectors:[],markings:[],ocrAvailable:false};
 const bound=hit([{familyCode:'family',code:'sku',verified:false}],0.57,'/storage/products/catalog/e(1).png','photo-1');
 const lone=localVisionResult([bound],products,coverage,'/customer',0.55,query);
 assert.deepEqual(lone.catalogImageMatches,[]);
 assert.deepEqual(lone.modelSuggestions,[]);
 const duplicate=localVisionResult([bound,bound],products,coverage,'/customer',0.55,query);
 assert.deepEqual(duplicate.modelSuggestions,[]);
 const second={...hit([{familyCode:'family',code:'sku',verified:false}],0.56,'/storage/products/catalog/e(2).png','photo-2')};
 const supported=localVisionResult([bound,second],products,coverage,'/customer',0.55,query);
 assert.equal(supported.catalogImageMatches!.length,2);
 assert.equal(supported.modelSuggestions!.length,1);
 assert.equal(supported.modelSuggestions![0].code,'sku');
 assert.equal(supported.modelSuggestions![0].imageScope,'variant');
 const wrongSku=hit([{familyCode:'family',code:'other-size',verified:false}],0.57,'/storage/products/catalog/e(1).png','wrong-owner');
 assert.deepEqual(localVisionResult([wrongSku],products,coverage,'/customer',0.55,query).modelSuggestions,[]);
});
test('opt-in nearest suggestions are restricted to exact SKU-owned photos',()=>{
 const low=hit([{familyCode:'family',code:'sku',verified:false}],0.31,'/storage/products/catalog/e(1).png');
 const result=localVisionResult([low],products,coverage,'/customer',0.65,undefined,true);
 assert.deepEqual(result.catalogImageMatches,[]);
 assert.deepEqual(result.similarCandidates,[]);
 assert.equal(result.nearestCatalogSuggestions!.length,1);
 assert.equal(result.nearestCatalogSuggestions![0].code,'sku');
 assert.equal(result.nearestCatalogSuggestions![0].matchBasis,'explore');
 const familyOnly=localVisionResult([hit([{familyCode:'family',verified:false}],0.99)],products,coverage,'/customer',0.65,undefined,true);
 assert.equal(familyOnly.nearestCatalogSuggestions,undefined);
});
test('the retained DINOv2 profile supports a full frame plus three independent region proposals',async()=>{
 const {localVisionProfile}=await import('../src/services/localVision');
 assert.equal(localVisionProfile({}).maxViews,4);
});

test('high-scoring unbound photos are not exposed as catalogue products',()=>{
 const result=localVisionResult([hit([],0.98)],products,coverage,'/customer');
 assert.deepEqual(result.catalogImageMatches,[]);
 assert.deepEqual(result.similarCandidates,[]);
 assert.deepEqual(result.modelSuggestions,[]);
});

test('automatic crop defaults to the highest-scoring detected object, not the uncropped full frame',async()=>{
 const {selectBestQueryRegion}=await import('../src/services/localVision');
 const first={x:0.1,y:0.2,width:0.2,height:0.3};
 const second={x:0.62,y:0.3,width:0.25,height:0.35};
 assert.deepEqual(selectBestQueryRegion([null,first,second],[0.99,0.72,0.91],first),second);
 assert.deepEqual(selectBestQueryRegion([null,first,second],[0.99,Number.NaN,Number.NaN],first),first);
 assert.equal(selectBestQueryRegion([null],[0.99]),undefined);
});

test('automatic crop scores come only from exact SKU-owned photos',async()=>{
 const {bestBoundQueryViewScores}=await import('../src/services/localVision');
 const unbound={...hit([],0.99),viewScores:[0.99,0.12]};
 const familyOnly={...hit([{familyCode:'family',verified:false}],0.98),viewScores:[0.98,0.1]};
 const bound={...hit([{familyCode:'family',code:'sku',verified:false}],0.91),viewScores:[0.72,0.88]};
 assert.deepEqual(bestBoundQueryViewScores([unbound,familyOnly,bound],products),[0.72,0.88]);
 assert.deepEqual(bestBoundQueryViewScores([unbound,familyOnly],products),[]);
});
test('legacy DINO worker supports a full frame and one crop without inventing multi-region coordinates',async()=>{
 const {describeLocalQuery,LOCAL_VISION_PIPELINE}=await import('../src/services/localVision');
 const region={x:0.2,y:0.1,width:0.4,height:0.5};
 let count=2,box:typeof region|null=region;
 const server=http.createServer(async(req,res)=>{
  for await(const _chunk of req){}
  res.setHeader('content-type','application/json');
  res.end(JSON.stringify({model:LOCAL_VISION_MODEL,pipeline:LOCAL_VISION_PIPELINE,vectors:Array.from({length:count},()=>Array(384).fill(0.1)),region:box,markings:[],ocrAvailable:false}));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const env={LOCAL_VISION_URL:`http://127.0.0.1:${(server.address() as any).port}`,LOCAL_VISION_TOKEN:'test-token'};
  assert.deepEqual((await describeLocalQuery(Buffer.from('photo'),env)).viewRegions,[null,region]);
  count=1;box=null;
  assert.deepEqual((await describeLocalQuery(Buffer.from('photo'),env)).viewRegions,[null]);
  count=2;
  await assert.rejects(()=>describeLocalQuery(Buffer.from('photo'),env),/Missing query regions/);
  count=3;box=region;
  await assert.rejects(()=>describeLocalQuery(Buffer.from('photo'),env),/Missing query regions/);
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('automatic crop is displayed only when a catalog-bound crop view clears the confidence floor',async()=>{
 const {selectConfidentQueryRegion}=await import('../src/services/localVision');
 const first={x:0.1,y:0.2,width:0.2,height:0.3};
 const second={x:0.62,y:0.3,width:0.25,height:0.35};
 assert.deepEqual(selectConfidentQueryRegion([null,first,second],[0.99,0.72,0.91],0.65),second);
 assert.equal(selectConfidentQueryRegion([null,first],[0.99,0.58],0.65),undefined);
 assert.equal(selectConfidentQueryRegion([null,first],[0.99,Number.NaN],0.65),undefined);
 assert.equal(selectConfidentQueryRegion([null],[0.99],0.65),undefined);
 assert.equal(selectConfidentQueryRegion([null,first],[0.99,0.58],0.55)?.x,first.x);
});


test('one cached detection can serve repeated exact crops for multiple detected objects',async()=>{
 const {LocalVisionDetectionCache,selectCachedLocalQuery}=await import('../src/services/localVisionDetectionCache');
 const first={x:0.12,y:0.18,width:0.24,height:0.36};
 const second={x:0.64,y:0.2,width:0.25,height:0.4};
 const query={model:LOCAL_VISION_MODEL,vectors:[[1],[2],[3]],viewRegions:[null,first,second],markings:[{text:'A49',confidence:96}],ocrAvailable:true};
 const cache=new LocalVisionDetectionCache(180000,40);
 cache.set('multi-object',{imageFingerprint:'original-image-sha',model:LOCAL_VISION_MODEL,query,queryRegions:[first,second],selectedRegion:first},1000);
 const entry=cache.get('multi-object','original-image-sha',LOCAL_VISION_MODEL,1100);
 assert.ok(entry);
 assert.deepEqual(selectCachedLocalQuery(entry.query,first)?.vectors,[[2]]);
 assert.deepEqual(selectCachedLocalQuery(entry.query,second)?.vectors,[[3]]);
 assert.deepEqual(selectCachedLocalQuery(entry.query,second)?.markings,[]);
 assert.ok(cache.get('multi-object','original-image-sha',LOCAL_VISION_MODEL,1200),'selecting one crop must not consume the other proposals');
 assert.equal(cache.get('multi-object','different-image-sha',LOCAL_VISION_MODEL,1200),undefined);
});
