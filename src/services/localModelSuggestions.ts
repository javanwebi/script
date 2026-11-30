import type {Product,ProductVariant} from '../types';
import type {CatalogImageRecord} from './catalogImageCorpus';
import type {CatalogModelSuggestion} from './aiVisualSearchService';
import {getProductImageUrl} from '../assets/imagesproducts';

type Hit={row:CatalogImageRecord;score:number;visualScore?:number;eligible?:boolean};
type Ranked={item:CatalogModelSuggestion;score:number;tieScore:number};
const codeKey=(code:string)=>code.toUpperCase().replace(/[^A-Z0-9]/g,'');
const usable=(value:string|undefined)=>value && !/^(blob:|data:)/i.test(value)?getProductImageUrl(value):'';
const ownImages=(family:Product,variant:ProductVariant)=>
 [...(family.galleryImages || []).filter(image=>image.scope==='variant'&&image.variantCode===variant.code).map(image=>usable(image.url)),
  ...(variant.images || []).map(usable)].filter((url,index,all)=>!!url&&all.indexOf(url)===index);
export function isSkuOwnedPhoto(family:Product,variant:ProductVariant,photoUrl:string):boolean {
 const candidate=usable(photoUrl);
 return !!candidate&&ownImages(family,variant).includes(candidate);
}

/**
 * Product identity is SKU-scoped: a visual hit is accepted only when its
 * catalogue photo has exactly one active SKU owner. Family photos, shared
 * photos and sibling-SKU image borrowing never create product suggestions.
 */
export function localModelSuggestions(hits:Hit[],products:Product[],markings:{text:string;confidence:number}[]=[],minSimilarity=0.65,limit=24):CatalogModelSuggestion[]{
 const families=new Map(products.filter(p=>p.active!==false).map(p=>[p.code,p]));
 const variants=new Map<string,{family:Product;variant:ProductVariant}>();
 for(const family of families.values())for(const variant of family.variants || [])
  if(variant.active!==false && variant.code?.trim())variants.set(family.code+':'+variant.code,{family,variant});
 const cards=new Map<string,Ranked>();
 for(const hit of hits){
  const visualRank=hit.visualScore ?? hit.score;
  if(hit.eligible===false || !Number.isFinite(visualRank) || visualRank<minSimilarity)continue;
  // Multiple bindings or a family-only binding are ambiguous: fail closed.
  if(hit.row.bindings.length!==1)continue;
  const binding=hit.row.bindings[0];
  if(!binding.code)continue;
  const owner=variants.get(binding.familyCode+':'+binding.code);
  if(!owner)continue;
  const {family,variant}=owner;
  const image=usable(hit.row.url);
  // The row URL itself must be listed on this exact SKU; a stale/incorrect
  // archive binding cannot borrow a sibling's registered image.
  if(!image||!ownImages(family,variant).includes(image))continue;
  const item:CatalogModelSuggestion={
   code:variant.code,name:variant.name||family.name,familyCode:family.code,familyName:family.name,
   model:variant.model,size:variant.size,brand:variant.brand||family.brand,image,imageScope:'variant',
   matchBasis:'visual',visualScore:Math.round(Math.max(0,Math.min(1,visualRank))*100),
   specs:(variant.technicalSpecs||[]).slice(0,6),
   reason:'فقط تصویر اختصاصی SKU '+variant.code+' با عکس شما مقایسه شده است؛ ابعاد و سازگاری فنی را کنترل کنید.'
  };
  const key=family.code+':'+variant.code,previous=cards.get(key);
  if(!previous||visualRank>previous.score||(visualRank===previous.score&&hit.score>previous.tieScore))
   cards.set(key,{item,score:visualRank,tieScore:hit.score});
 }
 // OCR can corroborate an already visually matched SKU; it cannot create a
 // candidate from a family photo or from a sibling SKU's image.
 for(const marking of markings.filter(m=>m.confidence>=85)){
  const key=codeKey(marking.text);
  const matches=[...variants.entries()].filter(([,owner])=>codeKey(owner.variant.code)===key);
  if(matches.length!==1)continue;
  const [ownerKey]=matches[0];
  const ranked=cards.get(ownerKey);
  if(!ranked)continue;
  ranked.item.reason+=' کد خوانده‌شده نیز با همین SKU تطبیق دارد.';
 }
 return [...cards.values()]
  .sort((a,b)=>b.score-a.score||b.tieScore-a.tieScore||String(a.item.code).localeCompare(String(b.item.code)))
  .slice(0,limit)
  .map(row=>row.item);
}
