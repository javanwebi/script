import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSepidarReadOnlyService,
  SepidarReadOnlyUnavailableError,
  type SepidarReadOnlyGateway,
} from '../server/sepidarReadOnly.ts';

test('Sepidar never falls back to local CRM data when no API adapter exists',async()=>{
  const service=createSepidarReadOnlyService();
  const status=await service.status();
  assert.equal(status.provider,'sepidar');
  assert.equal(status.mode,'read_only');
  assert.equal(status.connected,false);
  assert.equal(status.state,'awaiting_api_contract');
  await assert.rejects(async()=>service.listProducts({}),e=>e instanceof SepidarReadOnlyUnavailableError&&e.code==='SEPIDAR_READ_ONLY_NOT_CONFIGURED');
  await assert.rejects(async()=>service.listCustomers({query:'مشتری'}),SepidarReadOnlyUnavailableError);
  await assert.rejects(async()=>service.listCustomerPrices({customerCode:'C-1'}),SepidarReadOnlyUnavailableError);
  await assert.rejects(async()=>service.getStock({sku:'SKU-1'}),SepidarReadOnlyUnavailableError);
  await assert.rejects(async()=>service.listProformas({customerCode:'C-1'}),SepidarReadOnlyUnavailableError);
  await assert.rejects(async()=>service.listInvoices({customerCode:'C-1'}),SepidarReadOnlyUnavailableError);
});

test('Sepidar adapter exposes read-only resources only',async()=>{
  const calls:string[]=[];
  const gateway:SepidarReadOnlyGateway={
    async status(){return {provider:'sepidar',mode:'read_only',connected:true,state:'connected',capabilities:{products:true,customers:true,customerPrices:true,stock:true,proformas:true,invoices:true},message:'connected'};},
    async listProducts(){calls.push('products');return {items:[]};},
    async listCustomers(){calls.push('customers');return {items:[]};},
    async listCustomerPrices(){calls.push('prices');return {items:[]};},
    async getStock(query){calls.push('stock');return {sku:query.sku,quantity:0,availableQuantity:0,asOf:new Date().toISOString()};},
    async listProformas(){calls.push('proformas');return {items:[]};},
    async listInvoices(){calls.push('invoices');return {items:[]};},
  };
  const service=createSepidarReadOnlyService(gateway);
  assert.equal((await service.status()).connected,true);
  assert.equal(service.statusSnapshot().connected,true);
  await service.listProducts({});
  await service.listCustomers({query:'مشتری'});
  await service.listCustomerPrices({customerCode:'C-1'});
  await service.getStock({sku:'SKU-1'});
  await service.listProformas({customerCode:'C-1'});
  await service.listInvoices({customerCode:'C-1'});
  assert.deepEqual(calls,['products','customers','prices','stock','proformas','invoices']);
});

test('Sepidar adapter cannot advertise a write-capable authority mode',async()=>{
  const gateway={status:async()=>({provider:'sepidar',mode:'read_write',connected:true,state:'connected',capabilities:{products:true,customerPrices:true,stock:true,proformas:true,invoices:true},message:'invalid'})} as unknown as SepidarReadOnlyGateway;
  await assert.rejects(createSepidarReadOnlyService(gateway).status(),/SEPIDAR_PROVIDER_MUST_BE_READ_ONLY/);
});
