import test from 'node:test';
import assert from 'node:assert/strict';
import {readProformaAmountIntegrity} from '../server/sepidarProformaAmountIntegrity';

const binding='a'.repeat(64),id='123';
function client(row:any){return {query:async(sql:string,values:unknown[])=>{assert.match(sql,/SUM\(i\.net_price\)/);assert.deepEqual(values,[binding,id]);return {rows:row?[row]:[]};}};}

test('official proforma amount is valid only when positive, currency-resolved, complete and exactly matched',async()=>{
  const result=await readProformaAmountIntegrity(client({net_price:'1500.00',currency_ref:'1',currency_title:'ریال',item_count:2,invalid_item_count:0,item_net_total:'1500.00',line_total_matches:true}),binding,id);
  assert.equal(result.valid,true);assert.equal(result.issue,null);assert.equal(result.netPrice,'1500.00');
});

test('zero or missing official amount is blocked without falling back to gross price',async()=>{
  const zero=await readProformaAmountIntegrity(client({net_price:'0',currency_ref:'1',currency_title:'ریال',item_count:1,invalid_item_count:0,item_net_total:'0',line_total_matches:true}),binding,id);
  assert.equal(zero.valid,false);assert.equal(zero.issue,'AMOUNT_MISSING_OR_ZERO');
  const missing=await readProformaAmountIntegrity(client(null),binding,id);
  assert.equal(missing.valid,false);assert.equal(missing.issue,'AMOUNT_MISSING_OR_ZERO');
});

test('missing currency, invalid lines and header-line mismatch each fail closed',async()=>{
  const base={net_price:'100',currency_ref:'1',currency_title:'ریال',item_count:1,invalid_item_count:0,item_net_total:'100',line_total_matches:true};
  assert.equal((await readProformaAmountIntegrity(client({...base,currency_title:null}),binding,id)).issue,'CURRENCY_UNVERIFIED');
  assert.equal((await readProformaAmountIntegrity(client({...base,invalid_item_count:1}),binding,id)).issue,'LINES_MISSING_OR_INVALID');
  assert.equal((await readProformaAmountIntegrity(client({...base,line_total_matches:false}),binding,id)).issue,'LINE_TOTAL_MISMATCH');
});
