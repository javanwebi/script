import type {SepidarStock,SepidarStockQuery} from './sepidarReadOnly.ts';

export const STOCK_REFRESH_MS=15_000;
export const STOCK_MAX_AGE_MS=60_000;
const invalid=(code:string)=>Object.assign(new Error(code),{code,status:502});
export function validateStockQuery(query:SepidarStockQuery):SepidarStockQuery{
 const valid=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=120&&v===v.trim()&&!/[\x00-\x1f]/.test(v);
 if(!query||!valid(query.sku)||(query.warehouseCode!==undefined&&!valid(query.warehouseCode)))throw Object.assign(new Error('کد کالا یا انبار معتبر نیست.'),{code:'SEPIDAR_STOCK_QUERY_INVALID',status:400});
 return {sku:query.sku,...(query.warehouseCode===undefined?{}:{warehouseCode:query.warehouseCode})};
}
export function validateStockSnapshot(query:SepidarStockQuery,value:SepidarStock,now=Date.now()):SepidarStock{
 const amount=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER;
 if(!value||value.sku!==query.sku||value.warehouseCode!==query.warehouseCode||
 !amount(value.quantity)||!amount(value.availableQuantity)||value.availableQuantity>value.quantity||
 (value.reservedQuantity!==undefined&&(!amount(value.reservedQuantity)||value.reservedQuantity>value.quantity))||
 typeof value.asOf!=='string')throw invalid('SEPIDAR_STOCK_UNVERIFIED');
 const ts=Date.parse(value.asOf);
 if(!Number.isFinite(ts)||ts>now+5_000||now-ts>STOCK_MAX_AGE_MS)throw invalid('SEPIDAR_STOCK_STALE');
 return {sku:value.sku,warehouseCode:value.warehouseCode,quantity:value.quantity,availableQuantity:value.availableQuantity,reservedQuantity:value.reservedQuantity,asOf:value.asOf};
}
/** Short-lived, bounded read coalescing; no local inventory authority or stale fallback.
 * A warehouse-specific response must not be relabelled as aggregate stock. */
export function createStockReader(read:(q:SepidarStockQuery)=>Promise<SepidarStock>,clock=Date.now){
 const cache=new Map<string,{value:SepidarStock;until:number}>();
 const pending=new Map<string,Promise<SepidarStock>>();
 return async (query:SepidarStockQuery)=>{
  const q=validateStockQuery(query),key=JSON.stringify([q.sku,q.warehouseCode??null]),now=clock();
  const cached=cache.get(key);
  if(cached&&cached.until>now)return structuredClone(validateStockSnapshot(q,cached.value,now));
  cache.delete(key);
  let task=pending.get(key);
  if(!task){
   if(pending.size>=32)throw Object.assign(new Error('SEPIDAR_STOCK_BUSY'),{code:'SEPIDAR_STOCK_BUSY',status:503});
   task=(async()=>{
    const result=validateStockSnapshot(q,await read(q),clock());
    if(cache.size>=1000){const oldest=cache.keys().next().value;if(oldest!==undefined)cache.delete(oldest);}
    cache.set(key,{value:result,until:Math.min(clock()+STOCK_REFRESH_MS,Date.parse(result.asOf)+STOCK_MAX_AGE_MS)});
    return result;
   })();
   pending.set(key,task);
   void task.finally(()=>pending.delete(key)).catch(()=>undefined);
  }
  return structuredClone(await task);
 };
}
