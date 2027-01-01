import type {CrmDatabase} from './db.ts';
import {databaseEnabled,transaction} from '../../server/db/connection.ts';
import {readOfficialInventory} from './officialQuotationStock.ts';

type SaleInput={
  items?:readonly {sku?:unknown;quantity?:unknown;unitPrice?:unknown}[];
  resources?:readonly ('prices'|'stock')[];
  creditContactId?:string;
  requireCredit?:boolean;
  creditAmount?:number;
  creditCurrency?:string;
};
type GateResult={ok:true}|{ok:false;code:string;error:string};
const fail=(code:string,error:string):GateResult=>({ok:false,code,error});
const positive=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>0;
// Match the source stock projection's fixed six-decimal quantity precision,
// rather than rounding each line or comparing floating-point sums.
function stockUnits(value:unknown):bigint|null{
  const match=String(value??'').match(/^(\d{1,16})(?:\.(\d{1,6}))?$/);
  return match?BigInt(match[1])*1000000n+BigInt((match[2]||'').padEnd(6,'0')):null;
}

/** Legacy environment switch retained for compatibility; it never selects V101.
 * All stock evidence below is read from the canonical Sepidyar V1 mirror. */
export function sepidarSalesRequired(env:NodeJS.ProcessEnv) {
  return env.CRM_SEPIDAR_SALES_REQUIRED==='1'||env.CRM_SEPIDAR_SYNC_ENABLED==='1'||env.CRM_SEPIDYAR_V1_SYNC_REQUIRED==='1';
}

export async function checkSepidarSale(_db:CrmDatabase,input:SaleInput,env:NodeJS.ProcessEnv=process.env):Promise<GateResult>{
  const items=input.items||[];
  if(input.resources?.includes('prices')){
    for(const item of items){
      if(!positive(Number(item.unitPrice))||!positive(Number(item.quantity))){
        return fail('GRADE_PRICE_UNAVAILABLE','قیمت گرید اختصاصی مشتری یا تعداد معتبر نیست؛ قیمت پایه و گرید دیگر جایگزین نمی‌شوند.');
      }
    }
  }
  if(input.requireCredit&&sepidarSalesRequired(env)){
    // V1's currently verified resource set does not expose a complete, auditable
    // customer credit remainder. Do not silently fall back to the legacy V101 cache.
    return fail('SEPIDAR_CREDIT_V1_UNVERIFIED','مانده اعتبار مشتری از منابع فعال و قابل‌راستی‌آزمایی سپیدار V1 تأیید نشده است؛ فروش اعتباری متوقف شد.');
  }
  if(!input.resources?.includes('stock'))return {ok:true};
  if(!databaseEnabled())return fail('SEPIDAR_V1_STOCK_DATABASE_REQUIRED','دریافت موجودی رسمی سپیدار V1 از پایگاه داده در دسترس نیست.');
  const codes=[...new Set(items.map(item=>String(item.sku||'').trim()).filter(Boolean))];
  if(!items.length||items.some(item=>!String(item.sku||'').trim())||codes.length===0)return fail('SEPIDAR_ITEM_MAPPING_REQUIRED','کد کالای یکتای هر قلم برای تطبیق با سپیدار الزامی است.');
  try{
    return await transaction(async client=>{
      const config=await client.query('SELECT source_binding,generation FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
      if(!config.rows.length)return fail('SEPIDAR_V1_STOCK_NOT_CONFIGURED','اتصال موجودی سپیدار V1 فعال نیست.');
      const binding=String(config.rows[0].source_binding);
      const products=await client.query(`
        SELECT external_id::text AS item_ref,code,is_active,sellable
          FROM crm.sepidyar_v1_products
         WHERE source_binding=$1 AND code=ANY($2::text[]) AND generation=$3
      `,[binding,codes,config.rows[0].generation]);
      const byCode=new Map<string,Record<string,unknown>[]>();
      for(const row of products.rows){const key=String(row.code);const list=byCode.get(key)||[];list.push(row);byCode.set(key,list);}
      const snapshot=await readOfficialInventory(client,binding);
      if(!snapshot.fresh)return fail('SEPIDAR_V1_STOCK_STALE','snapshot موجودی سپیدار V1 تازه و کامل نیست؛ فروش قطعی متوقف شد.');
      const demand=new Map<string,bigint>();
      for(const item of items){
        const sku=String(item.sku||'').trim(),matches=byCode.get(sku)||[];
        if(matches.length!==1||matches[0].is_active!==true||matches[0].sellable!==true){
          return fail('SEPIDAR_ITEM_MAPPING_REQUIRED','کالای انتخاب‌شده با یک کالای فعال و قابل فروش در سپیدار V1 تطبیق یکتا ندارد.');
        }
        const quantity=stockUnits(item.quantity);
        if(quantity===null||quantity<=0n)return fail('SEPIDAR_ITEM_QUANTITY_INVALID','تعداد قلم باید عدد مثبت و معتبر با حداکثر شش رقم اعشار باشد.');
        const itemRef=String(matches[0].item_ref);
        demand.set(itemRef,(demand.get(itemRef)||0n)+quantity);
      }
      for(const [itemRef,quantity] of demand){
        const rows=snapshot.rows.filter(row=>row.itemRef===itemRef&&row.status==='verified');
        // A quantity from different fiscal periods or stock units is not
        // interchangeable evidence of physical stock. Require exact allocation
        // when these dimensions differ; don't silently sum incomparable rows.
        const dimensions=new Set(rows.map(row=>JSON.stringify([row.fiscalYearRef,row.unit])));
        if(dimensions.size>1)return fail('SEPIDAR_STOCK_DIMENSION_REQUIRED','سال مالی یا واحد موجودی کالا متفاوت است؛ تخصیص دقیق انبار الزامی است.');
        let available=0n;
        for(const row of rows){
          const remaining=stockUnits(row.remaining);
          if(remaining===null)return fail('SEPIDAR_V1_STOCK_UNAVAILABLE','مقدار قابل فروش سپیدار معتبر نیست.');
          available+=remaining;
        }
        if(available<quantity){
          return fail('SEPIDAR_INSUFFICIENT_SELLABLE_STOCK','موجودی قابل فروش رسمی سپیدار برای مجموع اقلام این کالا کافی نیست.');
        }
      }
      return {ok:true};
    });
  }catch{
    return fail('SEPIDAR_V1_STOCK_UNAVAILABLE','دریافت snapshot معتبر موجودی سپیدار V1 ناموفق بود؛ عملیات قطعی انجام نشد.');
  }
}
