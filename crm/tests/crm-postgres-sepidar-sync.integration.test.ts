import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {database,closeDatabase} from '../../server/db/connection.ts';
import {configureSepidarDurableSync,disableSepidarDurableSync,runSepidarDurableSyncCycle,sepidarDurableSyncStatus,readSepidarOperationalPage} from '../server/sepidarDurableSync.ts';

test('durable Sepidar GET sync encrypts keys, persists changed stock, fences overlapping/revoked workers and retains last good data',async()=>{
  const url=new URL(process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL||'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1','localhost'].includes(url.hostname));
  assert.equal(url.pathname,'/sanatpish_crm');
  Object.assign(process.env,{DATABASE_URL:url.toString(),DATA_BACKEND:'postgres',DATABASE_SCHEMA:'crm',DATABASE_ENV:'test',DATABASE_SSL:'disable',CRM_RUNTIME_BACKEND:'postgres',CRM_PREVIEW_MODE:'0',CRM_SEPIDAR_SYNC_ENABLED:'1',CRM_SEPIDAR_SYNC_KEY:'ab'.repeat(32)});
  const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const env={...process.env,CRM_SEPIDAR_CUSTOMER_PROTOCOL:'v101',CRM_SEPIDAR_V101_ORIGIN:'https://sepidar.example.test',
    CRM_SEPIDAR_V101_INTEGRATION_ID:'1001',CRM_SEPIDAR_V101_AUTH_SCHEME:'bearer',
    CRM_SEPIDAR_V101_PUBLIC_KEY_PEM:publicKey.export({type:'spki',format:'pem'}).toString(),
    CRM_SEPIDAR_V101_RESOURCES_PREVIEW:'1'};
  const credentials={loginToken:'aaa.bbb.ccc'};
  let quantity=3,authorized=true,fail=false;
  let entered:()=>void=()=>{},release:()=>void=()=>{};
  let block:Promise<void>|undefined;
  const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
  const request:typeof fetch=async(input,init)=>{
    assert.equal(init?.method,'GET');
    const url=new URL(String(input));assert.equal(url.origin,'https://sepidar.example.test');
    if(url.pathname==='/api/General/GenerationVersion')return json({GenerationVersion:'101',LockNumber:'fixture'});
    if(url.pathname==='/api/IsAuthorized')return json(authorized);
    if(url.pathname==='/api/Items')return json([{ItemID:1,Code:'P1',Title:'Fixture product',UnitID:1,IsActive:true}]);
    if(url.pathname==='/api/Stocks')return json([{StockID:2,Code:'W2',Title:'Fixture warehouse',IsActive:true}]);
    if(url.pathname==='/api/Items/Inventories/'){if(block){entered();await block;}return fail?json({},502):json([{ItemRef:1,StockeRef:2,TracingRef:null,Quantity:quantity}]);}
    throw new Error('unexpected path');
  };
  async function snapshot(){
    return (await database().query("SELECT rows,row_count FROM crm.sepidar_sync_snapshots WHERE resource='stock'")).rows[0];
  }
  try {
    await configureSepidarDurableSync(env,credentials,['stock','products','warehouses'],request);
    const sealed=(await database().query('SELECT encrypted_credentials FROM crm.sepidar_sync_config WHERE id=1')).rows[0].encrypted_credentials;
    assert.ok(typeof sealed==='string'&&!sealed.includes(credentials.loginToken));
    assert.equal((await sepidarDurableSyncStatus(env)).enabled,true);
    assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
    assert.equal((await snapshot()).rows[0].quantity,3);
    const page=await readSepidarOperationalPage(env,'stock');
    assert.equal(page.status,'recent');
    assert.equal(page.sourceRecords[0].quantity,3);
    assert.equal(page.sourceRecords[0].productLabel,'Fixture product');
    assert.equal(page.sourceRecords[0].warehouseLabel,'Fixture warehouse');
    assert.equal((await readSepidarOperationalPage(env,'stock',0,'999')).sourceRecords.length,0);
    assert.equal((await readSepidarOperationalPage(env,'prices')).status,'not_selected');
    quantity=8;
    assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
    assert.equal((await snapshot()).rows[0].quantity,8);
    assert.equal((await readSepidarOperationalPage(env,'stock')).sourceRecords[0].quantity,8);
    await configureSepidarDurableSync(env,credentials,['stock'],request);
    assert.equal(await runSepidarDurableSyncCycle(env,request),'ok');
    fail=true;
    assert.equal(await runSepidarDurableSyncCycle(env,request),'failed');
    assert.equal((await snapshot()).rows[0].quantity,8);
    assert.equal((await readSepidarOperationalPage(env,'stock')).status,'stale');
    fail=false;authorized=false;
    assert.equal(await runSepidarDurableSyncCycle(env,request),'authorization_required');
    assert.equal(await runSepidarDurableSyncCycle(env,request),'idle');
    authorized=true;
    await configureSepidarDurableSync(env,credentials,['stock'],request);
    assert.equal((await readSepidarOperationalPage(env,'stock')).status,'pending');
    quantity=20;
    const began=new Promise<void>(resolve=>{entered=resolve;});
    block=new Promise<void>(resolve=>{release=resolve;});
    const pending=runSepidarDurableSyncCycle(env,request);
    try {
      assert.equal(await Promise.race([began.then(()=>true),pending.then(()=>false)]),true);
      assert.equal(await runSepidarDurableSyncCycle(env,request),'idle');
      await disableSepidarDurableSync(env);
    } finally {release();}
    assert.equal(await pending,'failed');
    assert.equal((await snapshot()).rows[0].quantity,8);
    assert.equal((await sepidarDurableSyncStatus(env)).state,'disabled');
    assert.equal((await readSepidarOperationalPage(env,'stock')).sourceRecords.length,0);
    assert.equal((await database().query('SELECT encrypted_credentials FROM crm.sepidar_sync_config WHERE id=1')).rows[0].encrypted_credentials,null);
  } finally {release();await closeDatabase();}
});
