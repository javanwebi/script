import assert from 'node:assert/strict';
import test from 'node:test';
import {generateKeyPairSync} from 'node:crypto';
import {createSepidarSyncWorker, type SepidarSnapshot} from '../server/sepidarSync.ts';

const {publicKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
const env = {
  CRM_SEPIDAR_CUSTOMER_PROTOCOL: 'v101',
  CRM_SEPIDAR_V101_ORIGIN: 'https://sepidar.example.test',
  CRM_SEPIDAR_V101_INTEGRATION_ID: '1001',
  CRM_SEPIDAR_V101_AUTH_SCHEME: 'bearer',
  CRM_SEPIDAR_V101_PUBLIC_KEY_PEM: publicKey.export({type: 'spki', format: 'pem'}).toString(),
  CRM_SEPIDAR_V101_RESOURCES_PREVIEW: '1',
};
const credentials = {loginToken: 'aaa.bbb.ccc'};
const json = (value: unknown, status=200) =>
  new Response(JSON.stringify(value), {status, headers: {'content-type': 'application/json'}});

test('GET polling reads updates, preserves last good snapshot and coalesces overlapping cycles', async () => {
  let quantity=3, fail=false, auth=true;
  const requests: string[]=[];
  const snapshots: SepidarSnapshot[]=[];
  const request: typeof fetch = async (input, init) => {
    assert.equal(init?.method,'GET');
    const url = new URL(String(input));
    assert.equal(url.origin,'https://sepidar.example.test');
    requests.push(url.pathname);
    if(url.pathname==='/api/General/GenerationVersion') return json({GenerationVersion:'101', LockNumber:'fixture'});
    if(url.pathname==='/api/IsAuthorized') return json(auth);
    if(url.pathname==='/api/Items/Inventories/') return fail ? json({},502) : json([{ItemRef:1,StockeRef:2,TracingRef:null,Quantity:quantity}]);
    throw Error('unexpected path');
  };
  const worker=createSepidarSyncWorker({
    connection: async()=>({env, credentials, resources:['stock']}),
    sink: {commit:async snapshot=>{ snapshots.push(snapshot); }},
    request,
  });
  const first=worker.runOnce();
  assert.equal(first,worker.runOnce());
  assert.equal((await first).status,'ok');
  assert.deepEqual(snapshots[0].rows,[{itemId:1,warehouseId:2,tracingId:null,quantity:3}]);
  assert.deepEqual(requests,['/api/General/GenerationVersion','/api/IsAuthorized','/api/Items/Inventories/']);
  quantity=9;
  assert.equal((await worker.runOnce()).status,'ok');
  assert.deepEqual(snapshots[1].rows,[{itemId:1,warehouseId:2,tracingId:null,quantity:9}]);
  fail=true;
  assert.equal((await worker.runOnce()).status,'failed');
  assert.equal(snapshots.length,2);
  auth=false;
  assert.equal((await worker.runOnce()).status,'authorization_required');
  assert.equal(snapshots.length,2);
});

test('rejects aggressive intervals',()=>{
  assert.throws(()=>createSepidarSyncWorker({
    intervalMs:1000, connection:async()=>({env,credentials,resources:['stock']}),
    sink:{commit:async()=>{}},
  }), /SEPIDAR_SYNC_INTERVAL_INVALID/);
});
