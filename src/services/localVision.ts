import {localModelSuggestions} from './localModelSuggestions';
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
export async function embedLocalImages(buffers:Buffer[],env=process.env):Promise<number[][]>{
 return validVectors(await localRequest('/embed',{images:buffers.map(b=>b.toString('base64'))},env),buffers.length,env);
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
/** Moderate cross-domain resemblance needs distinct catalogue photographs agreeing
 * on one active family. A lone similar texture is insufficient. Never raise scores.
 */
export function bestBoundQueryViewScores(hits:LocalVisualHit[],products:Product[]):number[]{
 const families=new Set(products.filter(product=>product.active!==false).map(product=>product.code));
 // Every indexed photo is a separate catalogue view. Do not take the view scores
 // from only the first ranked photo: its full-frame score can hide a better crop
 // match found in another approved angle of the same active catalogue.
 const boundHits=hits.filter(hit=>hit.row.bindings.some(binding=>families.has(binding.familyCode)));
 const viewCount=boundHits.reduce((count,hit)=>Math.max(count,hit.viewScores?.length || 0),0);
 if(!viewCount)return [];
 const bestScores=Array.from({length:viewCount},()=>Number.NEGATIVE_INFINITY);
 for(const hit of boundHits){
  for(let index=0;index<Math.min(viewCount,hit.viewScores?.length || 0);index++){
   const score=hit.viewScores?.[index];
   if(Number.isFinite(score))bestScores[index]=Math.max(bestScores[index],score!);
  }
 }
 return bestScores.map(score=>Number.isFinite(score)?score:Number.NaN);
}
export function corroborateLocalFamilies(hits:LocalVisualHit[],products:Product[],minimum:number){
 const active=new Set(products.filter(p=>p.active!==false).map(p=>p.code));
 const familyOf=(hit:LocalVisualHit)=>[...new Set(hit.row.bindings.map(b=>b.familyCode).filter(code=>active.has(code)))];
 const supporting=new Map<string,Set<string>>();
 for(const hit of hits){
  const families=familyOf(hit),score=hit.visualScore ?? hit.score;
  if(!Number.isFinite(score)||score<minimum||families.length!==1)continue;
  const photos=supporting.get(families[0]) || new Set<string>();photos.add(hit.row.url.split(/[?#]/,1)[0]);supporting.set(families[0],photos);
 }
 return hits.map(hit=>{
  const score=hit.visualScore ?? hit.score,families=familyOf(hit);
  const eligible=Number.isFinite(score)&&score>=minimum&&(score>=Math.max(0.65,minimum)||(families.length===1&&(supporting.get(families[0])?.size || 0)>=2));
  return {...hit,eligible};
 });
}
/** Similarity is a ranking signal, not a calibrated probability or identity proof. */
export function localVisionResult(hits:LocalVisualHit[],products:Product[],coverage:{total:number;indexed:number;ready:boolean},customerImageUrl:string,minSimilarity=0.65,query?:QueryEvidence,includeNearest=false):AiPartAnalysisResult {
 if(query?.model===localVisionProfile({LOCAL_VISION_ENCODER:'mobileclip2-s0'}).model)hits=corroborateLocalFamilies(hits,products,minSimilarity);
 const families=new Map(products.filter(p=>p.active!==false).map(p=>[p.code,p]));
 const familyCounts=new Map<string,number>();
 const eligible=hits.filter(hit=>hit.eligible!==false&&Number.isFinite(hit.score)&&(hit.visualScore ?? hit.score)>=minSimilarity&&hit.row.bindings.some(binding=>families.has(binding.familyCode)));
 const diversified=eligible.filter(hit=>{const key=[...new Set(hit.row.bindings.map(b=>b.familyCode).filter(code=>families.has(code)))].sort().join('|') || hit.row.id;const n=familyCounts.get(key)||0;if(n>=2)return false;familyCounts.set(key,n+1);return true;});
 const photoMatches=diversified.slice(0,8).map(({row,score})=>({
  imageId:row.id,image:row.url,label:row.label,score:Math.round(Math.max(0,Math.min(1,score))*100),
  reason:scoreReason(hits.find(h=>h.row.id===row.id)!),
  relation:'very_similar' as const,
  familyNames:[...new Set(row.bindings.flatMap(b=>families.has(b.familyCode)?[families.get(b.familyCode)!.name]:[]))],
  bindings:row.bindings.filter(b=>{const p=families.get(b.familyCode);return !!p && (!b.code || p.variants?.some(v=>v.code===b.code && v.active!==false));})
 }));
 const seen=new Set<string>();
 // A catalogue photograph can identify a SKU only when it has exactly one
 // active SKU binding across the image. Shared photos remain family-level.
 const similarCandidates:NonNullable<AiPartAnalysisResult['similarCandidates']>=photoMatches.flatMap(photo=>{
  const owners=new Set(photo.bindings.flatMap(binding=>binding.code?[binding.familyCode+':'+binding.code]:[]));
  const boundFamilies=new Set(photo.bindings.map(binding=>binding.familyCode));
  if(owners.size!==1 || boundFamilies.size!==1)return [];
  const ownerKey=[...owners][0];
  const binding=photo.bindings.find(item=>item.code && item.familyCode+':'+item.code===ownerKey);
  if(!binding || seen.has(binding.code!))return [];
  const family=families.get(binding.familyCode),variant=family?.variants?.find(v=>v.code===binding.code && v.active!==false);
  if(!family || !variant)return [];
  seen.add(variant.code);
  return [{code:variant.code,name:variant.name || family.name,brand:variant.brand || family.brand || '',type:family.name,
   image:photo.image,imageScope:'variant' as const,similarityScore:photo.score,matchReason:photo.reason,matchType:'visual' as const,
   visualVerdict:'very_similar' as const,isVisualMatch:true,specs:variant.technicalSpecs || [],
   distinction:'تصویر اختصاصی متصل به این کد مشابه است؛ یکسان‌بودن سایز و سازگاری فنی هنوز تأیید نشده است.'}];
 }).slice(0,12);
 // A readable code can suggest a real SKU within a visually retrieved family;
 // it is not an invented photo binding and never becomes an exact identity claim.
 for(const marking of query?.markings || []){
  const matching=[...families.values()].flatMap(family=>(family.variants || []).filter(v=>v.active!==false && normalizeCode(v.code)===normalizeCode(marking.text)).map(variant=>({family,variant})));
  if(matching.length!==1)continue;
  const {family,variant}=matching[0];
  const photo=photoMatches.find(p=>p.bindings.some(b=>b.familyCode===family.code));
  if(!photo || seen.has(variant.code))continue;seen.add(variant.code);
  const ownVariantImage=variant.images?.[0] || family.galleryImages?.find(image=>image.scope==='variant'&&image.variantCode===variant.code)?.url;
  const familyPhoto=family.galleryImages?.find(image=>image.scope==='family')?.url || family.images?.[0];
  similarCandidates.unshift({code:variant.code,name:variant.name || family.name,brand:variant.brand || family.brand || '',type:family.name,
   image:ownVariantImage || familyPhoto, imageScope:ownVariantImage?'variant':familyPhoto?'family':'none',similarityScore:photo.score,
   matchReason:'کد خوانده‌شده از عکس با این کد کاتالوگ تطبیق دارد و خانواده نیز شباهت تصویری دارد؛ نوشته را کنترل کنید.',
   matchType:'combined',visualVerdict:'very_similar',isVisualMatch:false,specs:variant.technicalSpecs || [],
   distinction:'پیشنهاد بر پایهٔ OCR و شباهت خانواده؛ خواندن کد، اندازه و سازگاری نیاز به تأیید دارند.'});
 }
 const familyBest=new Map<string,number>();
 for(const hit of eligible)for(const binding of hit.row.bindings)familyBest.set(binding.familyCode,Math.max(familyBest.get(binding.familyCode) || -1,hit.score));
 const scores=[...familyBest.values()].sort((a,b)=>b-a);const ambiguous=scores.length>1 && scores[0]-scores[1]<0.025;
 const scopeNote='در نسخه فعلی فقط ۱۷ تصویر تأییدشده مالک فعال‌اند؛ سایر تصاویر تا تکمیل اطلاعات مهندسی در شناسایی بسته هستند.';
  const description=photoMatches.length
   ? 'تصاویر نزدیک به عکس شما در مجموعه تأییدشده پیدا شد. برای انتخاب دقیق، مشخصات و کد قطعه را بررسی کنید.'
   : 'در تصاویر تأییدشده فعلی شباهت کافی پیدا نشد؛ این نتیجه به معنی نبود قطعه در کل کاتالوگ نیست. لطفاً عکس واضح‌تر و در صورت امکان کد قطعه را ارسال کنید.';
 const modelSuggestions=localModelSuggestions(hits,products,query?.markings || [],minSimilarity);
 const acceptedKeys=new Set(modelSuggestions.map(item=>item.code || 'family:'+item.familyCode));
 const alternatives=includeNearest ? nearestLocalSuggestions(hits,products).filter(item=>!acceptedKeys.has(item.code || 'family:'+item.familyCode)).slice(0,8) : [];
 const nearest=alternatives.length ? alternatives : undefined;
 return {success:true,isAiGenerated:true,stage:'quick',model:query?.model || LOCAL_VISION_MODEL,observationOnly:false,
  nearestCatalogSuggestions:nearest,
  summary:{whatYouSee:description,readableMarkings:query?.markings.map(m=>m.text),detectedPartType:ambiguous?'چند خانوادهٔ نزدیک؛ نیاز به تأیید':photoMatches[0]?.familyNames[0] || 'جست‌وجوی تصویری کاتالوگ',
   detectedProfile:'مدل و ابعاد از تصویر به‌تنهایی تأیید نشده است',visualAnalysis:description,confidence:0,exactVisualMatch:false,
   catalogAvailability:{status:photoMatches.length?'similar_in_catalog':'custom_order_available',statusFarsiTitle:photoMatches.length?'گزینه‌های مشابه تصویری':'تطبیق در تصاویر تأییدشده پیدا نشد',statusFarsiMessage:description+' '+scopeNote}},
  modelSuggestions,
  matchedProducts:[],similarCandidates:similarCandidates.slice(0,12),catalogImageMatches:photoMatches,
  retrieval:{mode:'local-embedding',...coverage,verifiedPool:0},
  scanCoverage:{total:coverage.total,compared:coverage.indexed,failed:coverage.total-coverage.indexed,complete:coverage.ready,providerAvailable:true,failedImageIds:[]},
  technicalAdvice:'نتایج بر اساس شباهت تصویر هستند. نوشتهٔ روی قطعه و ابعاد را با مشخصات ثبت‌شده مقایسه کنید.',
  catalogSearchWarning:[ambiguous?'چند خانواده امتیاز نزدیک دارند؛ عکس واضح‌تر و کد قطعه برای انتخاب لازم است.':'',query?.ocrAvailable?'نوشته‌ها به‌صورت محلی خوانده شده‌اند و ممکن است خطا داشته باشند.':'خواندن نوشته در این درخواست کامل نشد.','امتیاز شباهت، درصد اطمینان یا تأیید سازگاری فنی نیست.',scopeNote].filter(Boolean).join(' '),customerImageUrl};
}

/** Browsable nearest neighbours, explicitly outside the accepted match lists. */
export function nearestLocalSuggestions(hits:LocalVisualHit[],products:Product[]){
 // Keep weak candidates separate from matches; retain the existing 0.31 regression
 // while excluding extremely weak resemblance. This is not a calibrated confidence.
 const explorationFloor=0.30;
 const ordered=hits.filter(h=>Number.isFinite(h.score)&&(h.visualScore ?? h.score)>=explorationFloor);
 return localModelSuggestions(ordered.map(h=>({...h,eligible:true})),products,[],explorationFloor,32)
  .map(item=>({...item,matchBasis:'explore' as const,visualScore:undefined,reason:'از نزدیک‌ترین گزینه‌های کاتالوگ برای بررسی شماست؛ تشخیص نوع قطعه، مدل، سایز و سازگاری تأیید نشده است.'}));
}

function scoreReason(hit:LocalVisualHit){
 return [hit.geometry?.supported?'هم‌ترازی جزئیات تصویر نیز مشاهده شد.':'شباهت ویژگی‌های تصویری.',hit.codeHint?'نوشتهٔ خوانده‌شده با یکی از کدهای ثبت‌شدهٔ این خانواده تطبیق دارد.':'', 'مدل، ابعاد و سازگاری فنی هنوز تأیید نشده است.'].filter(Boolean).join(' ');
}
const normalizeCode=(text:string)=>text.toUpperCase().replace(/[^A-Z0-9]/g,'');
export function rankLocalEvidence(hits:LocalVisualHit[],products:Product[],markings:QueryEvidence['markings']){
 const codeFamilies=new Map<string,Set<string>>();
 for(const p of products.filter(p=>p.active!==false))for(const v of p.variants || [])if(v.active!==false){const code=normalizeCode(v.code);const owners=codeFamilies.get(code)||new Set<string>();owners.add(p.code);codeFamilies.set(code,owners);}
 const families=new Set(markings.filter(m=>m.confidence>=85).flatMap(m=>{const owners=codeFamilies.get(normalizeCode(m.text));return owners?.size===1?[...owners]:[];}));
 return hits.map(hit=>{const codeHint=hit.row.bindings.some(b=>families.has(b.familyCode));return {...hit,visualScore:hit.score,codeHint,score:Math.min(0.999,hit.score+(hit.geometry?.supported?0.06:0)+(codeHint?0.04:0))};}).sort((a,b)=>b.score-a.score || a.row.id.localeCompare(b.row.id));
}
