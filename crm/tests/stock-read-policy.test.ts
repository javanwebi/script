import test from 'node:test';
import assert from 'node:assert/strict';
import {createStockReader,validateStockSnapshot} from '../server/stockReadPolicy.ts';
const now=Date.parse('2026-12-09T12:00:00Z');
const q={sku:'SKU-1'};
const sample={sku:'SKU-1',quantity:10,availableQuantity:7,reservedQuantity:3,asOf:new Date(now).toISOString()};
test('stock validation distinguishes explicit zero from missing or stale stock',()=>{
 assert.equal(validateStockSnapshot(q,{...sample,quantity:0,availableQuantity:0,reservedQuantity:0},now).availableQuantity,0);
 for(const patch of [{sku:'other'},{warehouseCode:'A'},{availableQuantity:null},{availableQuantity:11},{quantity:-1},{asOf:new Date(now-61000).toISOString()},{asOf:'bad'},{asOf:new Date(now+10000).toISOString()}]){
  assert.throws(()=>validateStockSnapshot(q,{...sample,...patch} as any,now));
 }
 assert.throws(()=>validateStockSnapshot({...q,warehouseCode:'B'},sample,now));
});
test('parallel stock requests share a read; expired cache never replaces failed source',async()=>{
 let time=now,calls=0,fail=false;
 const read=createStockReader(async query=>{calls++;if(fail)throw Error('offline');return {...sample,...query,asOf:new Date(time).toISOString()};},()=>time);
 await Promise.all([read(q),read(q),read(q)]);
 assert.equal(calls,1);
 await read(q);assert.equal(calls,1);
 await read({...q,warehouseCode:'A'});assert.equal(calls,2);
 time+=15001;fail=true;
 await assert.rejects(read(q),/offline/);
 assert.equal(calls,3);
});
