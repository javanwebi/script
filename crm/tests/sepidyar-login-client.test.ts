import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAllSepidyarCustomers } from '../server/sepidyarLoginClient.ts';

test('uses proven Login then paginated Party/Get Bearer flow and keeps only customers', async () => {
  const calls: Array<{url:string;init:RequestInit}> = [];
  const request: typeof fetch = async (input, init: RequestInit = {}) => {
    const url = String(input); calls.push({url,init});
    if (url.endsWith('/api/auth/Authentication/Login')) {
      assert.equal(init.method, 'POST');
      assert.deepEqual(JSON.parse(String(init.body)), {username:'test-user',password:'test-pass'});
      return Response.json({success:true,data:{token:'header.payload.signature-long-enough'}});
    }
    assert.equal(url, 'http://78.39.83.109:8585/api/v1/Party/Get');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer header.payload.signature-long-enough');
    assert.deepEqual(JSON.parse(String(init.body)), {take:100,skip:0});
    return Response.json({success:true,data:{party:[
      {partyId:10,code:'C10',name:'Customer',lastName:'One',phone:'123',address:'Yazd',zipCode:'891',maximumCredit:500,isCustomer:true},
      {partyId:11,code:'V11',name:'Vendor',lastName:'Two',isCustomer:false}
    ]}});
  };
  const rows = await fetchAllSepidyarCustomers({origin:'http://78.39.83.109:8585',username:'test-user',password:'test-pass',request});
  assert.equal(calls.length,2);
  assert.equal(rows.length,1);
  assert.equal(rows[0].partyId,10);
  assert.equal(rows[0].maximumCredit,500);
});
