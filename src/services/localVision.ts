import {isFamilyOwnedPhoto,isSkuOwnedPhoto,localModelSuggestions} from './localModelSuggestions';
import {validImageRegion} from '../utils/imageRegion';
import type {CatalogImageRecord} from './catalogImageCorpus';
import type {AiPartAnalysisResult} from './aiVisualSearchService';
import type {Product} from '../types';

// Versioned namespaces prevent mixing different embedding spaces or preprocessing.
export const LOCAL_VISION_MODEL='dinov2-small-ed25f3a3-fp32-cls-224-v1';
export const LOCAL_VISION_DIMENSIONS=384;
/** Explicit opt-in keeps existing DINO indexes readable during a staged upgrade. */
export function localVisionProfile(env:Record<string,string|undefined>=process.env){
 if(env.LOCAL_VISION_ENCODER==='mobileclip2-s0')return {model:'mobileclip2-s0-095906d2-fp32-pad-256-v1',dimensions:512,pipeline:'local-lens-v3',minSimilarity:0.55,maxViews:4};
 if(env.LOCAL_VISION_ENCODER && env.LOCAL_VISION_ENCODER!=='dinov2-small')throw new Error('Unsupported local vision encoder');
 return {model:LOCAL_VISION_MODEL,dimensions:LOCAL_VISION_DIMENSIONS,pipeline:'local-lens-v2',minSimilarity:0.65,maxViews:4};
}
async function localRequest(route:string,body:unknown,env=process.env,timeout=4500):Promise<any>{
 const endpoint=new URL(env.LOCAL_VISION_URL || 'http://sanatpish-local-vision-lens-v2:8091');
 if(!['http:','https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password)throw new Error('Invalid local vision endpoint');
 const token=env.LOCAL_VISION_TOKEN;
 if(!token)throw new Error('Local vision authentication is not configured');
 const response=await fetch(new URL(route,endpoint),{
  method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},
  body:JSON.stringify(body),signal:AbortSignal.timeout(timeout)
 });
 if(!response.ok)throw new Error(response.status===429 ? 'Local vision busy' : 'Local vision unavailable');
 const data=await response.json();
 if(data.model!==localVisionProfile(env).model)throw new Error('Local vision model/vector mismatch');
 return data;
}
function validVectors(data:any,count?:number,env=process.env){
 const profile=localVisionProfile(env);
 if(data.model!==profile.model || !Array.isArray(data.vectors) || (count!==undefined && data.vectors.length!==count) ||
  data.vectors.some((v:unknown)=>!Array.isArray(v)||v.length!==profile.dimensions||v.some(n=>typeof n!=='number'||!Number.isFinite(n))))throw new Error('Local vision model/vector mismatch');
 return data.vectors as number[][];
}
export async function embedLocalImages(buffers:Buffer[],env=process.env,timeoutMs=4500):Promise<number[][]>{
 if(!buffers.length || buffers.length>12)throw new Error('Invalid local image batch');
 return validVectors(await localRequest('/embed',{images:buffers.map(b=>b.toString('base64'))},env,timeoutMs),buffers.length,env);
}
export const LOCAL_VISION_PIPELINE='local-lens-v2';
type Region={x:number;y:number;width:number;height:number};
export function selectBestQueryRegion(viewRegions:(Region|null)[]|undefined,viewScores:number[],fallback?:Region|null):Region|undefined{
 let best:Region|undefined,bestScore=-Infinity;
 for(let i=0;i<(viewRegions?.length || 0);i++){
  const region=viewRegions![i],score=viewScores[i];
  if(region && Number.isFinite(score) && score>bestScore){best=region;bestScore=score;}
 }
 return best || fallback || viewRegions?.find((region):region is Region=>region!==null) || undefined;
}

/** Only show/use an automatic crop when a catalog-backed crop view clears the configured similarity floor. */
export function selectConfidentQueryRegion(viewRegions:(Region|null)[]|undefined,viewScores:number[],minimum:number):Region|undefined{
 const threshold=Number.isFinite(minimum)?Math.max(0,Math.min(1,minimum)):0.65;
 const cropScores=viewScores.slice(1).filter(Number.isFinite);
 if(!cropScores.length || Math.max(...cropScores)<threshold)return undefined;
 return selectBestQueryRegion(viewRegions,viewScores);
}
export type QueryEvidence={model?:string;vectors:number[][];region?:Region|null;viewRegions?:(Region|null)[];markings:{text:string;confidence:number}[];ocrAvailable:boolean;};
export async function describeLocalQuery(image:Buffer,env=process.env):Promise<QueryEvidence>{
 // DINOv2 inference can exceed the generic 4.5s transport budget on a cold CPU worker.
 // Keep the browser responsive with a bounded 12s request and an automatic full-image fallback.
 const data=await localRequest('/query',{image:image.toString('base64')},env,12000);
 const profile=localVisionProfile(env),vectors=validVectors(data,undefined,env);
 if((data.region!==null && data.region!==undefined && !validImageRegion(data.region)) || data.pipeline!==profile.pipeline || vectors.length<1 || vectors.length>profile.maxViews || !Array.isArray(data.markings))throw new Error('Invalid local query');
 if(data.viewRegions!==undefined && (!Array.isArray(data.viewRegions)||data.viewRegions.length!==vectors.length||data.viewRegions[0]!==null||data.viewRegions.some((box:any)=>box!==null&&!validImageRegion(box))))throw new Error('Invalid query regions');
 // The original DINO worker returned full-frame + optional region vectors,
 // before per-view metadata was introduced. Accept only that bounded contract;
 // never guess coordinates for newer multi-region workers or another encoder.
 if(data.viewRegions===undefined){
  if(profile.model!==LOCAL_VISION_MODEL || vectors.length>2 || (vectors.length===2&&!data.region))throw new Error('Missing query regions');
  data.viewRegions=vectors.length===1?[null]:[null,data.region];
 }
 const markings=data.markings.filter((m:any)=>typeof m.text==='string'&&m.text.length<=32&&Number.isFinite(m.confidence)&&m.confidence>=85&&m.confidence<=100).slice(0,12);
 return {model:data.model,vectors,region:data.region,viewRegions:data.viewRegions,markings,ocrAvailable:data.ocrAvailable===true};
}
export async function geometricEvidence(image:Buffer,candidates:Buffer[],env=process.env){
 const data=await localRequest('/rerank',{image:image.toString('base64'),images:candidates.map(b=>b.toString('base64'))},env,1200);
 if(data.pipeline!==localVisionProfile(env).pipeline || !Array.isArray(data.evidence) || data.evidence.length!==candidates.length || data.evidence.some((e:any)=>typeof e.supported!=='boolean'||!Number.isInteger(e.inliers)||e.inliers<0||!Number.isFinite(e.coverage)||e.coverage<0||e.coverage>1))throw new Error('Invalid geometric evidence');
 return data.evidence as {supported:boolean;inliers:number;coverage:number}[];
}
export type LocalVisualHit={row:CatalogImageRecord;score:number;visualScore?:number;viewScores?:number[];eligible?:boolean;geometry?:{supported:boolean;inliers:number;coverage:number};codeHint?:boolean;};
function activeSkuBinding(hit:LocalVisualHit,families:Map<string,Product>){
 if(hit.row.bindings.length!==1)return undefined;
 const binding=hit.row.bindings[0];
 if(!binding.code)return undefined;
 const family=families.get(binding.familyCode);
 const variant=family?.variants?.find(item=>item.code===binding.code&&item.active!==false);
 if(!family||!variant||!isSkuOwnedPhoto(family,variant,hit.row.url))return undefined;
 return {binding,family,variant,key:family.code+':'+variant.code};
}
function activeFamilyBinding(hit:LocalVisualHit,families:Map<string,Product>){
 if(hit.row.bindings.length!==1)return undefined;
 const binding=hit.row.bindings[0];
 if(binding.code)return undefined;
 const family=families.get(binding.familyCode);
 if(!family||!isFamilyOwnedPhoto(family,hit.row.url))return undefined;
 return {binding,family,key:'family:'+family.code};
}
/** Crop selection accepts only one owner-confirmed SKU or family reference. */
export function bestBoundQueryViewScores(hits:LocalVisualHit[],products:Product[]):number[]{
 const families=new Map(products.filter(product=>product.active!==false).map(product=>[product.code,product]));
 const best=hits.filter(hit=>activeSkuBinding(hit,families)||activeFamilyBinding(hit,families))
  .sort((a,b)=>b.score-a.score)[0];
 return best?.viewScores||[];
}
/** Moderate MobileCLIP SKU evidence needs corroboration; a family reference must clear the strong floor. */
export function corroborateLocalFamilies(hits:LocalVisualHit[],products:Product[],minimum:number){
 const families=new Map(products.filter(product=>product.active!==false).map(product=>[product.code,product]));
 const supporting=new Map<string,Set<string>>();
 for(const hit of hits){
  const owner=activeSkuBinding(hit,families),score=hit.visualScore??hit.score;
  if(!owner||!Number.isFinite(score)||score<minimum)continue;
  const photos=supporting.get(owner.key)||new Set<string>();
  photos.add(hit.row.url.split(/[?#]/,1)[0]);supporting.set(owner.key,photos);
 }
 return hits.map(hit=>{
  const skuOwner=activeSkuBinding(hit,families),familyOwner=activeFamilyBinding(hit,families);
  const score=hit.visualScore??hit.score;
  const eligible=Number.isFinite(score)&&(
   skuOwner ? score>=minimum&&(score>=Math.max(0.65,minimum)||(supporting.get(skuOwner.key)?.size||0)>=2)
    : !!familyOwner&&score>=Math.max(0.65,minimum)
  );
  return {...hit,eligible};
 });
}
/** Similarity is a ranking signal, not a calibrated probability or identity proof. */
export function localVisionResult(hits:LocalVisualHit[],products:Product[],coverage:{total:number;indexed:number;ready:boolean},customerImageUrl:string,minSimilarity=0.65,query?:QueryEvidence,includeNearest=false):AiPartAnalysisResult {
 const families=new Map(products.filter(p=>p.active!==false).map(p=>[p.code,p]));
 // Only the 19 owner-approved SKU and family references can create a customer result.
 const ownedHits=hits.filter(hit=>!!activeSkuBinding(hit,families)||!!activeFamilyBinding(hit,families));
 const corroborated=query?.model===localVisionProfile({LOCAL_VISION_ENCODER:'mobileclip2-s0'}).model
  ? corroborateLocalFamilies(ownedHits,products,minSimilarity)
  : ownedHits;
 const eligible=corroborated.filter(hit=>hit.eligible!==false&&Number.isFinite(hit.score)&&
  (hit.visualScore??hit.score)>=minSimilarity&&
  (!!activeSkuBinding(hit,families)||!!activeFamilyBinding(hit,families)));
 const ownerCounts=new Map<string,number>();
 const diversified=eligible.filter(hit=>{
  const owner=activeSkuBinding(hit,families)||activeFamilyBinding(hit,families);
  if(!owner)return false;
  const count=ownerCounts.get(owner.key)||0;
  if(count>=2)return false;
  ownerCounts.set(owner.key,count+1);return true;
 });
 const photoMatches=diversified.slice(0,19).map(({row,score})=>{
  const skuOwner=activeSkuBinding({row,score},families);
  const familyOwner=activeFamilyBinding({row,score},families);
  const owner=skuOwner||familyOwner;
  if(!owner)return null;
  const code=skuOwner?.variant.code;
  const family=owner.family;
  return {
   imageId:row.id,image:row.url,label:row.label,score:Math.round(Math.max(0,Math.min(1,score))*100),
   reason:code?scoreReason({row,score}):'تصویر مرجع خانواده با عکس شما شباهت دارد؛ تطبیق ابعاد هر SKU باید جداگانه بررسی شود.',
   relation:code?'very_similar' as const:'related' as const,
   familyNames:[family.name],
   bindings:[{familyCode:family.code,...(code?{code}:{}),verified:!!code&&row.bindings[0].verified===true}]
  };
 }).filter((item):item is NonNullable<typeof item>=>item!==null);
 const confidentModelSuggestions=localModelSuggestions(eligible,products,query?.markings||[],minSimilarity,48);
 // If no reference clears the match threshold, show only the closest approved
 // family/SKU options, explicitly marked as exploratory rather than confirmed.
 const acceptedKeys=new Set(confidentModelSuggestions.map(item=>item.code||''));
 const acceptedFamilies=new Set(confidentModelSuggestions.map(item=>item.familyCode));
 const alternatives=includeNearest
  ? nearestLocalSuggestions(ownedHits,products,acceptedFamilies)
    .filter(item=>!acceptedKeys.has(item.code||'')).slice(0,8)
  : [];
 const isExploring=!confidentModelSuggestions.length&&alternatives.length>0;
 const modelSuggestions=confidentModelSuggestions.length?confidentModelSuggestions:alternatives;
 const seen=new Set<string>();
 const similarCandidates:NonNullable<AiPartAnalysisResult['similarCandidates']>=photoMatches.flatMap(photo=>{
  const binding=photo.bindings[0];
  if(!binding?.code||seen.has(binding.code))return [];
  const family=families.get(binding.familyCode);
  const variant=family?.variants?.find(v=>v.code===binding.code&&v.active!==false);
  if(!family||!variant)return [];
  seen.add(variant.code);
  return [{
   code:variant.code,name:variant.name||family.name,brand:variant.brand||family.brand||'',type:family.name,
   image:photo.image,imageScope:'variant' as const,similarityScore:photo.score,matchReason:photo.reason,
   matchType:'visual' as const,visualVerdict:'very_similar' as const,isVisualMatch:true,
   specs:variant.technicalSpecs||[],
   distinction:'تصویر اختصاصی همین SKU با عکس شما مقایسه شده است؛ ابعاد و سازگاری فنی را کنترل کنید.'
  }];
 }).slice(0,12);
 const familyBest=new Map<string,number>();
 for(const hit of eligible){
  const binding=hit.row.bindings[0];
  familyBest.set(binding.familyCode,Math.max(familyBest.get(binding.familyCode)||-1,hit.visualScore??hit.score));
 }
 const scores=[...familyBest.values()].sort((a,b)=>b-a);
 const ambiguous=scores.length>1&&scores[0]-scores[1]<0.025;
 const familyMatchCount=photoMatches.filter(photo=>!photo.bindings[0]?.code).length;
 const scopeNote='از میان ۸۶۹ تصویر آرشیو، فقط ۱۹ تصویر مهندسی‌شده وارد شناسایی مشتری می‌شوند: ۱۴ عکس اختصاصی SKU و ۵ عکس مرجع خانواده، متعلق به ۱۴ خانواده و ۲۶ SKU. تصاویر دیگر فقط برای جست‌وجوی عمومی آرشیو هستند و نتیجه محصول تولید نمی‌کنند.';
 const description=confidentModelSuggestions.length
  ? familyMatchCount
    ? 'تصویر با مرجع خانواده تطبیق دارد؛ تمام SKUهای فعال همان خانواده با کد و ابعاد جداگانه نمایش داده شده‌اند. تطبیق خانواده به‌تنهایی ابعاد هر SKU را تأیید نمی‌کند.'
    : 'تصویر اختصاصی SKU با عکس شما شباهت دارد؛ تمام مدل‌های فعال همان خانواده نیز برای انتخاب ابعاد نمایش داده شده‌اند.'
  : isExploring
    ? 'تطبیق قابل اتکا پیدا نشد؛ نزدیک‌ترین گزینه‌ها از میان ۱۹ تصویر مهندسی‌شده برای بررسی نمایش داده شده‌اند. این گزینه‌ها تأیید هویت قطعه نیستند؛ کد و ابعاد را بررسی کنید.'
    : 'در میان ۱۹ تصویر مهندسی‌شده گزینهٔ قابل اتکایی پیدا نشد. تصویر برش‌خورده و نمای کامل بررسی شدند؛ لطفاً عکس واضح‌تر یا زاویه دیگری ارسال کنید.';
 const verifiedPool=new Set(eligible.map(hit=>hit.row.id)).size;
 const nearest=alternatives.length?alternatives:undefined;
 return {
  success:true,isAiGenerated:true,stage:'quick',model:query?.model||LOCAL_VISION_MODEL,observationOnly:false,
  nearestCatalogSuggestions:nearest,
  summary:{
   whatYouSee:description,readableMarkings:query?.markings.map(m=>m.text),
   detectedPartType:ambiguous?'چند خانوادهٔ نزدیک؛ نیاز به تأیید':modelSuggestions[0]?.familyName||'جست‌وجوی ۱۹ تصویر مهندسی‌شده',
   detectedProfile:'مدل و ابعاد از تصویر به‌تنهایی تأیید نشده است',
   visualAnalysis:description,confidence:0,exactVisualMatch:false,
   catalogAvailability:{
    status:confidentModelSuggestions.length||isExploring?'similar_in_catalog':'custom_order_available',
    statusFarsiTitle:confidentModelSuggestions.length?'مدل‌های خانواده در کاتالوگ پیدا شد':isExploring?'نزدیک‌ترین گزینه‌ها برای بررسی':'تطبیق قابل اتکا پیدا نشد',
    statusFarsiMessage:description+' '+scopeNote
   }
  },
  modelSuggestions,matchedProducts:[],similarCandidates:similarCandidates.slice(0,12),catalogImageMatches:photoMatches,
  retrieval:{mode:'local-embedding',...coverage,verifiedPool},
  scanCoverage:{total:coverage.total,compared:coverage.indexed,failed:coverage.total-coverage.indexed,complete:coverage.ready,providerAvailable:true,failedImageIds:[]},
  technicalAdvice:'تمام SKUهای خانواده با کد و ابعاد مستقل نمایش داده می‌شوند؛ تصویر مرجع خانواده، سازگاری یا ابعاد هر SKU را به‌تنهایی تأیید نمی‌کند.',
  catalogSearchWarning:[ambiguous?'چند خانواده امتیاز نزدیک دارند؛ کد و ابعاد SKU را کنترل کنید.':'',isExploring?'هیچ گزینه‌ای از آستانهٔ تطبیق قابل اتکا عبور نکرد؛ نتایج فقط نزدیک‌ترین گزینه‌ها برای بررسی هستند.':'',query?.ocrAvailable?'نوشته‌ها به‌صورت محلی خوانده شده‌اند و ممکن است خطا داشته باشند.':'خواندن نوشته در این درخواست کامل نشد.','امتیاز شباهت، درصد اطمینان یا تأیید سازگاری فنی نیست.',scopeNote].filter(Boolean).join(' '),
  customerImageUrl
 };
}

/** Browsable nearest neighbours are limited to owner-bound SKU/family references outside accepted families. */
export function nearestLocalSuggestions(hits:LocalVisualHit[],products:Product[],excludeFamilies:ReadonlySet<string>=new Set()){
 const explorationFloor=0.30;
 const families=new Map(products.filter(product=>product.active!==false).map(product=>[product.code,product]));
 const candidates=hits.filter(hit=>{
  const score=hit.visualScore??hit.score;
  return Number.isFinite(score)&&score>=explorationFloor&&
   !excludeFamilies.has(hit.row.bindings[0]?.familyCode||'')&&
   (activeSkuBinding(hit,families)||activeFamilyBinding(hit,families));
 });
 const familyScores=new Map<string,number>();
 for(const hit of candidates){
  const familyCode=hit.row.bindings[0].familyCode;
  const score=hit.visualScore??hit.score;
  familyScores.set(familyCode,Math.max(familyScores.get(familyCode)||-1,score));
 }
 const rankedFamilies=[...familyScores.entries()].sort((a,b)=>b[1]-a[1]);
 if(!rankedFamilies.length)return [];
 // Keep one weaker, genuinely bound second family in the optional exploratory lane.
 const selectedFamilies=new Set(rankedFamilies.slice(0,2).map(([code])=>code));
 const ordered=candidates.filter(hit=>selectedFamilies.has(hit.row.bindings[0].familyCode));
 return localModelSuggestions(ordered.map(hit=>({...hit,eligible:true})),products,[],explorationFloor,48)
  .map(item=>({...item,matchBasis:'explore' as const,visualScore:undefined,
   reason:'نزدیک‌ترین مرجع مهندسی‌شده برای بررسی است؛ تطبیق و سازگاری فنی هنوز تأیید نشده است.'}));
}
function scoreReason(hit:LocalVisualHit){
 return [hit.geometry?.supported?'هم‌ترازی جزئیات تصویر نیز مشاهده شد.':'شباهت ویژگی‌های تصویری.',hit.codeHint?'نوشتهٔ خوانده‌شده با یکی از کدهای ثبت‌شدهٔ این خانواده تطبیق دارد.':'', 'مدل، ابعاد و سازگاری فنی هنوز تأیید نشده است.'].filter(Boolean).join(' ');
}
const normalizeCode=(text:string)=>text.toUpperCase().replace(/[^A-Z0-9]/g,'');
export function rankLocalEvidence(hits:LocalVisualHit[],products:Product[],markings:QueryEvidence['markings']){
 const skuOwners=new Map<string,Set<string>>();
 for(const family of products.filter(p=>p.active!==false))for(const variant of family.variants||[]){
  if(variant.active===false)continue;
  const code=normalizeCode(variant.code),owners=skuOwners.get(code)||new Set<string>();
  owners.add(family.code+':'+variant.code);skuOwners.set(code,owners);
 }
 return hits.map(hit=>{
  const binding=hit.row.bindings.length===1?hit.row.bindings[0]:undefined;
  const ownerKey=binding?.code?binding.familyCode+':'+binding.code:'';
  const codeHint=!!ownerKey&&markings.some(marking=>marking.confidence>=85&&
   (skuOwners.get(normalizeCode(marking.text))?.size||0)===1&&
   skuOwners.get(normalizeCode(marking.text))?.has(ownerKey));
  return {...hit,visualScore:hit.score,codeHint,score:Math.min(0.999,hit.score+(hit.geometry?.supported?0.06:0)+(codeHint?0.04:0))};
 }).sort((a,b)=>b.score-a.score||a.row.id.localeCompare(b.row.id));
}
