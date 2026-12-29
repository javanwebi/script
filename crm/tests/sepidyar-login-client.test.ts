import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAllSepidyarCustomers } from '../server/sepidyarLoginClient.ts';

test('uses proven Login then paginated Party/Get Bearer flow and keeps only customers', async () => {
  const calls: Array<{url:string;init:RequestInit}> = [];
  const firstPage = Array.from({length:100},(_,i)=>({
    partyId:i+1,code:'C'+(i+1),name:'Customer '+(i+1),lastName:'Test',
    phone:'123',address:'Yazd',maximumCredit:500,isCustomer:true
  }));
  const request: typeof fetch = async (input, init: RequestInit = {}) => {
    const url = String(input); calls.push({url,init});
    if (url.endsWith('/api/auth/Authentication/Login')) {
      assert.equal(init.method, 'POST');
      assert.deepEqual(JSON.parse(String(init.body)), {username:'test-user',password:'test-pass'});
      return Response.json({success:true,data:{token:'header.payload.signature-long-enough'}});
    }
    assert.equal(url, 'https://sepidyar.example.test/api/v1/Party/Get');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer header.payload.signature-long-enough');
    const body=JSON.parse(String(init.body));
    if(body.skip===0) {
      assert.deepEqual(body,{take:100,skip:0});
      return Response.json({success:true,data:{party:firstPage}});
    }
    assert.deepEqual(body,{take:100,skip:100});
    return Response.json({success:true,data:{party:[
      {partyId:101,code:'C101',name:'Customer 101',lastName:'Test',isCustomer:true},
      {partyId:102,code:'V102',name:'Vendor',lastName:'Test',isCustomer:false}
    ]}});
  };
  const rows = await fetchAllSepidyarCustomers({origin:'https://sepidyar.example.test',username:'test-user',password:'test-pass',request});
  assert.equal(calls.length,3);
  assert.equal(rows.length,101);
  assert.equal(rows[0].partyId,1);
  assert.equal(rows[100].partyId,101);
});

test('refuses to send Sepidyar credentials over plaintext HTTP', async () => {
  await assert.rejects(
    fetchAllSepidyarCustomers({origin:'http://78.39.83.109:8585',username:'test-user',password:'test-pass',request:fetch}),
    {code:'SEPIDYAR_ORIGIN_NOT_ALLOWED'}
  );
});

test('permits HTTP only for the exact verified gateway when test opt-in is explicit', async () => {
  const calls: string[] = [];
  const request: typeof fetch = async (input) => {
    const url=String(input); calls.push(url);
    if(url.endsWith('/api/auth/Authentication/Login'))
      return Response.json({success:true,data:{token:'header.payload.signature-long-enough'}});
    return Response.json({success:true,data:{party:[
      {partyId:1,code:'C1',name:'Test customer',isCustomer:true}
    ]}});
  };
  const rows=await fetchAllSepidyarCustomers({
    origin:'http://78.39.83.109:8585',username:'test-user',password:'test-pass',
    allowInsecureHttpForTesting:true,request
  });
  assert.equal(rows.length,1);
  assert.equal(calls[0],'http://78.39.83.109:8585/api/auth/Authentication/Login');
  assert.equal(calls[1],'http://78.39.83.109:8585/api/v1/Party/Get');
});

test('does not permit HTTP test opt-in for any other host', async () => {
  await assert.rejects(
    fetchAllSepidyarCustomers({
      origin:'http://example.com',username:'test-user',password:'test-pass',
      allowInsecureHttpForTesting:true,request:fetch
    }),
    {code:'SEPIDYAR_ORIGIN_NOT_ALLOWED'}
  );
});
