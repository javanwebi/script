import type { Product, ProductVariant, ProductGalleryImage } from '../types';
import { officialImageFile } from '../services/catalogImageCorpus';

// Private preview: only owner-confirmed photo mappings. Never fall back to the full catalogue.
export const APPROVED_FORZA_VISION_IMAGES = ["e(164).png","e(236).png","e(237).png","e(276).png","e(283).png","e(291).png","e(318).png","e(323).png","e(331).png","e(344).png","e(351).png","e(354).png","e(356).png","e(359).png","e(385).png","e(393).png","e(397).png","e(414).png","e(417).png"] as const;
type ImageId = string;
type ApprovedVariant = { code:string; name?:string; accountingCode:string; vitrinCode?:string; size:string; model?:string; imageId?:ImageId };
export type ApprovedForzaVisionFamily = { imageId:ImageId; additionalImageIds?:readonly ImageId[]; scope:'family'|'variant'; familyCode:string; familyName:string; variants:readonly ApprovedVariant[] };
export const APPROVED_FORZA_VISION_FAMILIES: readonly ApprovedForzaVisionFamily[] = [
  {
    "imageId": "e(164).png",
    "scope": "variant",
    "familyCode": "PFAM-کفی-یاتاقان-صن-GENERIC--PILLOW-BLOCK-279",
    "familyName": "کفی کامل یاتاقان",
    "variants": [
      {
        "code": "10042",
        "accountingCode": "10042",
        "vitrinCode": "1056",
        "size": "10×16",
        "model": "تلاویز",
        "imageId": "e(164).png"
      },
      {
        "code": "37180",
        "accountingCode": "37180",
        "size": "12×12",
        "model": "تلویز",
        "imageId": "e(236).png"
      },
      {
        "code": "40078",
        "accountingCode": "40078",
        "size": "10×10",
        "model": "تلاویز",
        "imageId": "e(237).png"
      }
    ]
  },
  {
    "imageId": "e(276).png",
    "scope": "family",
    "familyCode": "PFAM-OWNER-IMAGE-276-UNDER-BELT-GUIDE-C",
    "familyName": "ریل راهنما زیر تسمه c",
    "variants": [
      {
        "code": "33005",
        "accountingCode": "33005",
        "size": "عمق زیر تسمه زیاد · ضخامت 1.5 میلی‌متر"
      },
      {
        "code": "10812",
        "accountingCode": "10812",
        "size": "عمق زیر تسمه کم · ضخامت 1.5 میلی‌متر"
      }
    ]
  },
  {
    "imageId": "e(283).png",
    "scope": "family",
    "familyCode": "PFAM-OWNER-IMAGE-283-TEFLON-GUIDE-RAIL",
    "familyName": "گاید نگهدارنده ریل تفلونی",
    "variants": [
      {
        "code": "32760",
        "accountingCode": "32760",
        "vitrinCode": "1023",
        "size": "ضخامت 1 · ارتفاع 12 · عرض 28 · شیار 15 میلی‌متر"
      },
      {
        "code": "36873",
        "accountingCode": "36873",
        "vitrinCode": "1023/3",
        "size": "ضخامت 2.5 · ارتفاع 20 · عرض 30 · شیار 11 میلی‌متر"
      },
      {
        "code": "44625",
        "accountingCode": "44625",
        "vitrinCode": "1023/2",
        "size": "ضخامت 2.5 · ارتفاع 13 · عرض 40 · شیار 22 میلی‌متر"
      }
    ]
  },
  {
    "imageId": "e(291).png",
    "scope": "family",
    "familyCode": "PFAM-OWNER-IMAGE-291-ALUMINUM-GUIDE-RAIL",
    "familyName": "پروفیل آلومینیوم راهنمای تسمه c",
    "variants": [
      {
        "code": "38351",
        "accountingCode": "38351",
        "vitrinCode": "1052/34",
        "size": "ارتفاع 46 · عرض 30 میلی‌متر · گاید فنری"
      },
      {
        "code": "39487",
        "accountingCode": "39487",
        "vitrinCode": "1052/35",
        "size": "ارتفاع 35 · عرض 27 میلی‌متر"
      },
      {
        "code": "32877",
        "name": "پروفیل آلومینیوم راهنمای تسمه B",
        "accountingCode": "32877",
        "vitrinCode": "1052/1",
        "size": "ارتفاع 46 · عرض 21 میلی‌متر · بدون گاید فنری"
      }
    ]
  },
  {
    "imageId": "e(318).png",
    "scope": "variant",
    "familyCode": "PFAM-OWNER-IMAGE-318-GROOVED-ALUMINUM-GUIDE",
    "familyName": "گاید شیارداری آلومینیوم",
    "variants": [
      {
        "code": "35510",
        "accountingCode": "35510",
        "vitrinCode": "1052/33",
        "size": "عرض 45 · طول 1800 میلی‌متر",
        "imageId": "e(318).png"
      }
    ]
  },
  {
    "imageId": "e(323).png",
    "scope": "family",
    "familyCode": "PFAM-OWNER-IMAGE-323-UNDER-BELT-RAIL-B",
    "familyName": "ریل آلومینیوم زیر تسمه B",
    "variants": [
      {
        "code": "36431",
        "accountingCode": "1052/13",
        "size": "جنس گالوانیزه · عرض 23 · ارتفاع 44 میلی‌متر"
      },
      {
        "code": "34411",
        "accountingCode": "34411",
        "size": "جنس آلومینیوم"
      }
    ]
  },
  {
    "imageId": "e(331).png",
    "scope": "variant",
    "familyCode": "PFAM-OWNER-IMAGE-331-3-LOBE-INGOOP-RUBBER",
    "familyName": "لاستیک اینگوپ 3 پره",
    "variants": [
      {
        "code": "32590",
        "accountingCode": "314/1",
        "size": "قطر 100 · شافت 20 · ضخامت 34 میلی‌متر",
        "imageId": "e(331).png"
      }
    ]
  },
  {
    "imageId": "e(344).png",
    "scope": "variant",
    "familyCode": "PFAM-OWNER-IMAGE-344-ROLLER-HOLDER-BASE",
    "familyName": "پایه نگهدارنده رولر",
    "variants": [
      {
        "code": "32142",
        "accountingCode": "32142",
        "vitrinCode": "1033",
        "size": "پین 12 · ارتفاع 77 · عرض 40 میلی‌متر",
        "imageId": "e(344).png"
      }
    ]
  },
  {
    "imageId": "e(351).png",
    "scope": "variant",
    "familyCode": "PFAM-OWNER-IMAGE-351-TILE-COLLECTOR-BASE",
    "familyName": "پایه کاشی جمع کن",
    "variants": [
      {
        "code": "32633",
        "accountingCode": "32633",
        "vitrinCode": "1007/1",
        "size": "قوا دهنده 34 · ارتفاع 118 · عرض 44 میلی‌متر",
        "imageId": "e(351).png"
      }
    ]
  },
  {
    "imageId": "e(354).png",
    "scope": "family",
    "familyCode": "PFAM-OWNER-IMAGE-354-ADJUSTABLE-TABLE-BASE",
    "familyName": "پایه ریگلاژی میز",
    "variants": [
      {
        "code": "35461",
        "name": "پایه ریگلاژی میز متحرک",
        "accountingCode": "35461",
        "vitrinCode": "1273/20",
        "size": "متحرک · فاصله بین دو سوراخ پایین 100 · ارتفاع 160 · پیچ 20 میلی‌متر"
      },
      {
        "code": "35274",
        "name": "پایه ریگلاژی میز ثابت",
        "accountingCode": "35274",
        "vitrinCode": "1273/20",
        "size": "ثابت · فاصله بین دو سوراخ پایین 100 · ارتفاع 160 · پیچ 20 میلی‌متر"
      }
    ]
  },
  {
    "imageId": "e(356).png",
    "scope": "variant",
    "familyCode": "PFAM-OWNER-IMAGE-356-KILN-ROTATING-ROLL-CUP",
    "familyName": "کاپ رول گردان کوره",
    "variants": [
      {
        "code": "39591",
        "accountingCode": "39591",
        "size": "ساخت طبق سفارش مشتری",
        "imageId": "e(356).png"
      }
    ]
  },
  {
    "imageId": "e(385).png",
    "scope": "variant",
    "familyCode": "PFAM-OWNER-IMAGE-385-ALUMINUM-PROFILE-RAIL-END",
    "familyName": "سر ریلی مخصوص پروفیل آلومینیوم",
    "variants": [
      {
        "code": "42396",
        "accountingCode": "42396",
        "vitrinCode": "1054/1",
        "size": "ضخامت 35 · عرض 20 میلی‌متر · دو بلبرینگی",
        "imageId": "e(385).png"
      },
      {
        "code": "39585",
        "accountingCode": "39585",
        "vitrinCode": "1054/2",
        "size": "ضخامت 35 · عرض 20 میلی‌متر · دو بلبرینگی",
        "imageId": "e(359).png"
      }
    ]
  },
  {
    "imageId": "e(393).png",
    "scope": "variant",
    "familyCode": "PFAM-OWNER-IMAGE-393-METAL-BUMPER",
    "familyName": "ضربه گیر فلزی",
    "variants": [
      {
        "code": "36276",
        "accountingCode": "36276",
        "vitrinCode": "64/1",
        "size": "آکس تا آکس 125 · پیچ 12 میلی‌متر",
        "imageId": "e(393).png"
      },
      {
        "code": "39121",
        "accountingCode": "39121",
        "vitrinCode": "64/7",
        "size": "آکس تا آکس 105 · پیچ 10 میلی‌متر",
        "imageId": "e(397).png"
      }
    ]
  },
  {
    "imageId": "e(414).png",
    "scope": "variant",
    "familyCode": "PFAM-OWNER-IMAGE-414-POLYURETHANE-WHEEL",
    "familyName": "چرخ پلی یورتان",
    "variants": [
      {
        "code": "33154",
        "name": "چرخ بدون بلبرینگ پلی یورتان",
        "accountingCode": "33154",
        "vitrinCode": "1396/1",
        "size": "قطر 70 · قطر بلبرینگ 37 · ارتفاع 42 میلی‌متر",
        "imageId": "e(414).png"
      },
      {
        "code": "34724",
        "accountingCode": "34724",
        "vitrinCode": "1396/8",
        "size": "قطر 100 · ضخامت 50 · جای خار 6 · شافت وسط 18 میلی‌متر",
        "imageId": "e(417).png"
      }
    ]
  }
] as const;

export const APPROVED_FORZA_VISION_SKU_IMAGES: readonly ImageId[] =
  APPROVED_FORZA_VISION_FAMILIES.flatMap(rule =>
    rule.scope === 'variant'
      ? rule.variants.flatMap(variant => variant.imageId ? [variant.imageId] : [])
      : [],
  );
export const APPROVED_FORZA_VISION_FAMILY_IMAGES: readonly ImageId[] =
  APPROVED_FORZA_VISION_FAMILIES.flatMap(rule =>
    rule.scope === 'family' ? [rule.imageId, ...(rule.additionalImageIds || [])] : [],
  );

function imageIdFrom(value:unknown): string | undefined {
  return typeof value==='string' ? officialImageFile(value) : undefined;
}
export function approvedForzaVisionFamilyForImage(value:unknown) {
  const id=imageIdFrom(value);
  return APPROVED_FORZA_VISION_FAMILIES.find(r=>r.scope==='family'
    ? [r.imageId,...(r.additionalImageIds||[])].includes(id as ImageId)
    : r.variants.some(v=>v.imageId===id));
}
export function isApprovedForzaVisionImage(value:unknown):boolean {return Boolean(approvedForzaVisionFamilyForImage(value));}
export function approvedForzaVisionFamilyForSku(code:unknown) {
  return APPROVED_FORZA_VISION_FAMILIES.find(r=>r.variants.some(v=>v.code===String(code??'').trim()));
}
export function filterApprovedForzaVisionProducts(products:Product[]):Product[] {
  return APPROVED_FORZA_VISION_FAMILIES.flatMap(rule=>{
    const source=products.find(p=>p.code===rule.familyCode && p.active!==false);
    if(!source)return [];
    const galleries:ProductGalleryImage[]=[];
    const variants:ProductVariant[]=[];
    const add=(id:ImageId,url:string,scope:'family'|'variant',code?:string,verified=false)=>{
      galleries.push({id:'forza-approved-'+id,fileName:id,url,scope,variantCode:code,identityVerified:verified,title:rule.familyName,order:galleries.length,familyCode:rule.familyCode});
    };
    if(rule.scope==='family'){
      const familyImageIds=[rule.imageId,...(rule.additionalImageIds||[])];
      for(const imageId of familyImageIds){
        const own=(source.galleryImages||[]).find(g=>g.scope==='family'&&imageIdFrom(g.url)===imageId&&g.identityVerified===true);
        const url=own?.url || (imageId===rule.imageId ? [source.image,...(source.images||[])].find(u=>imageIdFrom(u)===imageId) : undefined);
        if(!url)return [];
        add(imageId,url,'family',undefined,true);
      }
    }
    for(const v of rule.variants){
      const variant=source.variants?.find(s=>s.code===v.code && s.active!==false);
      if(!variant)return [];
      let images:string[]=[];
      if(rule.scope==='variant'){
        if(!v.imageId)return [];
        const own=(source.galleryImages||[]).find(g=>g.scope==='variant'&&g.variantCode===v.code&&imageIdFrom(g.url)===v.imageId);
        const url=own?.url || variant.images?.find(u=>imageIdFrom(u)===v.imageId);
        if(!url)return [];
        images=[url];add(v.imageId,url,'variant',v.code,own?.identityVerified===true);
      }
      variants.push({...variant,name:v.name||rule.familyName,accountingCode:v.accountingCode,vitrinCode:v.vitrinCode,
        vitrinCodeAliases:v.vitrinCode ? (variant.vitrinCodeAliases||[]) : [],size:v.size,model:v.model,images});
    }
    const familyImages=galleries.filter(g=>g.scope==='family').map(g=>g.url);
    return [{...source,name:rule.familyName,image:familyImages[0]||galleries[0]?.url,images:familyImages,
      imageScope:rule.scope==='family'?'family-example' as const:'mixed' as const,hasCatalogueImage:true,galleryImages:galleries,variants}];
  });
}
export function filterApprovedForzaVisionImages<T extends {id:string;url:string;label:string;revision:string;bindings:Array<{familyCode:string;code?:string;verified:boolean}>}>(images:T[]):T[]{
  return images.flatMap(image=>{
    const id=imageIdFrom(image.id);
    if(!id||imageIdFrom(image.url)!==id)return [];
    const rule=approvedForzaVisionFamilyForImage(id);
    // Family photos remain display-only. Customer recognition may rank only
    // exact SKU-owned references, never an image shared at family scope.
    if(!rule||rule.scope!=='variant')return [];
    const code=rule.variants.find(v=>v.imageId===id)?.code;
    if(!code)return [];
    // A supposedly approved image with multiple owners is ambiguous even if
    // one of those owners happens to match the allowlist entry.
    if(image.bindings.length!==1)return [];
    const binding=image.bindings[0];
    if(binding.familyCode!==rule.familyCode||binding.code!==code)return [];
    return [{...image,id,label:rule.familyName,bindings:[{familyCode:rule.familyCode,...(code?{code}:{}),verified:!!code&&binding.verified===true}]}];
  });
}
export function filterApprovedForzaVisionCatalogItems<T extends {code:string;familyCode?:string;name?:string;image?:string}>(items:T[]):T[]{
  return items.flatMap(item=>{
    const rule=approvedForzaVisionFamilyForSku(item.code);
    // A family photo is retained for catalogue display only. Recognition
    // candidates must have this exact SKU's own, allowlisted reference image.
    if(!rule||rule.scope!=='variant'||item.familyCode!==rule.familyCode)return [];
    const expectedImageId=rule.variants.find(v=>v.code===item.code)?.imageId;
    if(!expectedImageId||!item.image||imageIdFrom(item.image)!==expectedImageId)return [];
    return [{...item,name:rule.variants.find(v=>v.code===item.code)?.name||rule.familyName}];
  });
}
