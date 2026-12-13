import { SepidarResourcesPreviewPanel } from './SepidarResourcesPreviewPanel';
import {useEffect,useState} from 'react';
import {crmApi} from '../services/crmApi';
import type {SepidarStock} from '../types';

export default function InventoryLookupView(){
 const [sku,setSku]=useState(''),[warehouse,setWarehouse]=useState('');
 const [query,setQuery]=useState<{sku:string;warehouse:string;version:number}|null>(null);
 const [stock,setStock]=useState<SepidarStock|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 useEffect(()=>{
  if(!query)return;
  let active=true,busy=false;
  setStock(null);setError('');setLoading(true);
  async function load(){
   if(busy||!active||!query)return;
   busy=true;
   try{const response=await crmApi.getSepidarStock(query.sku,query.warehouse||undefined);
    if(active){setStock(response.data);setError('');}
   }catch(e){if(active){setStock(null);setError((e as Error).message||'موجودی قابل تأیید نیست.');}}
   finally{busy=false;if(active)setLoading(false);}
  }
  void load();
  const timer=setInterval(()=>{if(document.visibilityState==='visible')void load();},15000);
  const expire=setInterval(()=>{if(active)setStock(old=>old&&Date.now()-Date.parse(old.asOf)>60000?null:old);},1000);
  return()=>{active=false;clearInterval(timer);clearInterval(expire);};
 },[query]);
 const fmt=(n:number)=>n.toLocaleString('fa-IR');
 return <section dir="rtl" className="rounded-xl border bg-white p-4 space-y-3">
 <header><h2 className="font-bold text-sm">موجودی انبار سپیدار</h2><p className="text-xs text-slate-500">فقط خواندنی؛ استعلام دقیق کد کالا و انبار. بدون ثبت ورود، خروج یا اصلاح موجودی.</p></header>
 <SepidarResourcesPreviewPanel kinds={['warehouses','stock']} />
 <form onSubmit={e=>{e.preventDefault();setQuery({sku:sku.trim(),warehouse:warehouse.trim(),version:Date.now()});}} className="grid gap-2 sm:grid-cols-3">
 <label className="text-xs">کد کالا در سپیدار<input required maxLength={120} value={sku} onChange={e=>setSku(e.target.value)} className="block border rounded-lg p-2 w-full" dir="ltr"/></label>
 <label className="text-xs">کد انبار (اختیاری)<input maxLength={120} value={warehouse} onChange={e=>setWarehouse(e.target.value)} className="block border rounded-lg p-2 w-full" dir="ltr"/></label>
 <button type="submit" disabled={!sku.trim()||loading} className="self-end bg-teal-700 rounded-lg text-white p-2 text-sm disabled:opacity-40">استعلام موجودی</button>
 </form>
 {query&&<p className="text-xs text-slate-600">کد: {query.sku} · {query.warehouse||'مجموع انبارها (در صورت پشتیبانی API)'}</p>}
 {loading?<p className="text-xs">در حال استعلام…</p>:stock?<div className="grid gap-2 sm:grid-cols-3 text-xs">
 <div className="rounded-lg bg-slate-50 p-3">موجودی کل<strong className="block text-lg">{fmt(stock.quantity)}</strong></div>
 <div className="rounded-lg bg-slate-50 p-3">قابل تأمین<strong className="block text-lg">{fmt(stock.availableQuantity)}</strong></div>
 <div className="rounded-lg bg-slate-50 p-3">رزرو اعلام‌شده<strong className="block text-lg">{stock.reservedQuantity===undefined?'نامشخص':fmt(stock.reservedQuantity)}</strong></div>
 <p className="sm:col-span-3 text-slate-500">زمان داده منبع: {new Date(stock.asOf).toLocaleString('fa-IR')} · بازخوانی پیشنهادی هر ۱۵ ثانیه</p>
 </div>:query?<p role="status" className="bg-amber-50 rounded-lg p-3 text-xs text-amber-900">موجودی نامشخص است؛ صفر یا ناموجود محسوب نمی‌شود. {error}</p>:<p className="text-xs text-slate-500">برای مشاهده موجودی، کد دقیق کالا را وارد کنید.</p>}
 </section>;
}
