import type {Product,ProductVariant} from '../types';
import type {CatalogImageRecord} from './catalogImageCorpus';
import type {CatalogModelSuggestion} from './aiVisualSearchService';
import {getProductImageUrl} from '../assets/imagesproducts';
import {approvedForzaVisionFamilyForImage,approvedForzaVisionFamilyForSku} from '../utils/forzaVisionAllowlist';

type Hit={row:CatalogImageRecord;score:number;visualScore?:number;eligible?:boolean};
type Ranked={item:CatalogModelSuggestion;score:number;tieScore:number;priority:number;order:number};
const codeKey=(code:string)=>code.toUpperCase().replace(/[^A-Z0-9]/g,'');
const usable=(value:string|undefined)=>value && !/^(blob:|data:)/i.test(value)?getProductImageUrl(value):'';
const ownImages=(family:Product,variant:ProductVariant)=>
 [...(family.galleryImages || []).filter(image=>image.scope==='variant'&&image.variantCode===variant.code).map(image=>usable(image.url)),
  ...(variant.images || []).map(usable)].filter((url,index,all)=>!!url&&all.indexOf(url)===index);
const familyImages=(family:Product)=>
 [...(family.galleryImages || []).filter(image=>image.scope==='family'&&image.identityVerified===true).map(image=>usable(image.url)),
  ...(family.imageScope==='family-example' ? (family.images || []).map(usable) : [])]
  .filter((url,index,all)=>!!url&&all.indexOf(url)===index);

export function isSkuOwnedPhoto(family:Product,variant:ProductVariant,photoUrl:string):boolean {
 const candidate=usable(photoUrl);
 return !!candidate&&ownImages(family,variant).includes(candidate);
}

/** Family references are allowed only for the exact five owner-approved family photos. */
export function isFamilyOwnedPhoto(family:Product,photoUrl:string):boolean {
 const candidate=usable(photoUrl);
 const rule=approvedForzaVisionFamilyForImage(photoUrl);
 return !!candidate&&rule?.scope==='family'&&rule.familyCode===family.code&&familyImages(family).includes(candidate);
}

/**
 * A SKU photo identifies that SKU first and exposes its active siblings as family
 * alternatives. A family photo exposes every active SKU in that family, without
 * claiming that the family-level photo proves any individual dimension.
 */
export function localModelSuggestions(hits:Hit[],products:Product[],markings:{text:string;confidence:number}[]=[],minSimilarity=0.65,limit=48):CatalogModelSuggestion[]{
 const families=new Map(products.filter(p=>p.active!==false).map(p=>[p.code,p]));
 const variants=new Map<string,{family:Product;variant:ProductVariant}>();
 for(const family of families.values())for(const variant of family.variants || [])
  if(variant.active!==false && variant.code?.trim())variants.set(family.code+':'+variant.code,{family,variant});
 const cards=new Map<string,Ranked>();
 let order=0;
 const upsert=(item:CatalogModelSuggestion,score:number,tieScore:number,priority:number)=>{
  const key=item.familyCode+':'+String(item.code||'');
  const previous=cards.get(key);
  if(!previous||priority>previous.priority||
    (priority===previous.priority&&(score>previous.score||(score===previous.score&&tieScore>previous.tieScore)))){
   cards.set(key,{item,score,tieScore,priority,order:previous?.order??order++});
  }
 };
 const addFamilyVariants=(family:Product,sourceImage:string,matchedSkuCode:string|undefined,visualRank:number,tieScore:number,expandFamily:boolean)=>{
  const familyReference=familyImages(family)[0];
  const familyVariants=family.variants||[];
  const candidateVariants=expandFamily?familyVariants:familyVariants.filter(variant=>variant.code===matchedSkuCode);
  for(const variant of candidateVariants){
   if(variant.active===false||!variant.code?.trim())continue;
   const exact=matchedSkuCode===variant.code;
   const siblingImage=matchedSkuCode ? ownImages(family,variant)[0] : undefined;
   const image=exact ? sourceImage : matchedSkuCode ? (siblingImage||familyReference) : familyReference;
   const imageScope:CatalogModelSuggestion['imageScope']=exact||siblingImage?'variant':familyReference?'family':'none';
   const matchBasis:CatalogModelSuggestion['matchBasis']=exact?'visual':'family';
   const reason=exact
    ? 'تصویر اختصاصی همین SKU با عکس شما تطبیق تصویری دارد؛ کد، ابعاد و سازگاری فنی را کنترل کنید.'
    : matchedSkuCode
      ? 'این SKU در همان خانوادهٔ قطعهٔ شناسایی‌شده قرار دارد؛ تطبیق تصویری مستقل این مدل تأیید نشده است. ابعاد را بررسی کنید.'
      : 'تصویر مرجع خانواده با عکس شما تطبیق دارد؛ همهٔ SKUهای فعال این خانواده نمایش داده شده‌اند. این تطبیق ابعاد هر SKU را به‌تنهایی تأیید نمی‌کند.';
   upsert({
    code:variant.code,name:variant.name||family.name,familyCode:family.code,familyName:family.name,
    model:variant.model,size:variant.size,brand:variant.brand||family.brand,...(image?{image}:{}),imageScope,matchBasis,
    ...(exact?{visualScore:Math.round(Math.max(0,Math.min(1,visualRank))*100)}:{}),
    specs:(variant.technicalSpecs||[]).slice(0,6),reason,
   },visualRank,tieScore,exact?3:matchedSkuCode?2:1);
  }
 };

 for(const hit of hits){
  const visualRank=hit.visualScore??hit.score;
  if(hit.eligible===false||!Number.isFinite(visualRank)||visualRank<minSimilarity)continue;
  if(hit.row.bindings.length!==1)continue;
  const binding=hit.row.bindings[0];
  const family=families.get(binding.familyCode);
  const image=usable(hit.row.url);
  if(!family||!image)continue;
  if(binding.code){
   const owner=variants.get(family.code+':'+binding.code);
   if(!owner||!isSkuOwnedPhoto(family,owner.variant,hit.row.url))continue;
   const approvedFamily=approvedForzaVisionFamilyForSku(owner.variant.code);
   addFamilyVariants(family,image,owner.variant.code,visualRank,hit.score,approvedFamily?.familyCode===family.code);
  }else{
   if(!isFamilyOwnedPhoto(family,hit.row.url))continue;
   addFamilyVariants(family,image,undefined,visualRank,hit.score,true);
  }
 }
 // OCR only corroborates a visually matched exact SKU; it never creates a result.
 for(const marking of markings.filter(m=>m.confidence>=85)){
  const key=codeKey(marking.text);
  const matches=[...variants.entries()].filter(([,owner])=>codeKey(owner.variant.code)===key);
  if(matches.length!==1)continue;
  const [ownerKey]=matches[0];
  const ranked=cards.get(ownerKey);
  if(!ranked||ranked.item.matchBasis!=='visual')continue;
  ranked.item.reason+=' کد خوانده‌شده نیز با همین SKU تطبیق دارد.';
 }
 return [...cards.values()]
  .sort((a,b)=>b.priority-a.priority||b.score-a.score||b.tieScore-a.tieScore||a.order-b.order)
  .slice(0,limit)
  .map(row=>row.item);
}
