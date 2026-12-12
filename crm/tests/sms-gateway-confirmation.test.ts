import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchRealSmsViaGateway } from '../server/smsGateway';
import { buildDefaultSmsGatewayConfig, type SmsGatewayConfigRecord } from '../server/schemaV3';

test('SMS send only returns sent with provider-specific confirmation and a real provider reference', async t => {
  const cases: Array<[SmsGatewayConfigRecord['provider'],unknown,unknown]> = [
    ['kavenegar', {return:{status:200},entries:[]}, {return:{status:200},entries:[{messageid:12345}]}],
    ['smsir', {status:1,data:{}}, {status:1,data:{messageIds:[12345]}}],
    ['farazsms', {message:'request received'}, {data:{message_id:12345}}],
    ['melipayamak', {RetStatus:1,Value:'-4'}, {RetStatus:1,Value:'12345'}],
    ['custom_http', {id:12345}, {success:true,id:12345}],
  ];
  let response = new Response();
  t.mock.method(globalThis, 'fetch', async () => response);
  for (const [provider, missingProof, accepted] of cases) {
    const config = { ...buildDefaultSmsGatewayConfig(new Date().toISOString(), 'fixture'),
      provider, apiKey:'fixture', defaultSenderLine:'10000', customSendUrlTemplate:'https://example.test/sms' };
    const send = () => dispatchRealSmsViaGateway(config, {to:'09120000000',message:'fixture'});
    for (const body of [null, {}, missingProof]) {
      response = body === null ? new Response('', {status:200}) : Response.json(body);
      const result = await send();
      assert.equal(result.ok, false, provider);
      assert.notEqual(result.status, 'sent', provider);
      assert.equal(result.providerMessageId, undefined, provider);
    }
    response = Response.json(accepted, {status:502});
    assert.notEqual((await send()).status,'sent',provider);
    response = Response.json(accepted);
    const result = await send();
    assert.equal(result.ok,true,provider);
    assert.equal(result.status,'sent',provider);
    assert.equal(result.providerMessageId,'12345',provider);
  }
  const kavenegar = { ...buildDefaultSmsGatewayConfig(new Date().toISOString(), 'fixture'),
    provider:'kavenegar' as const, apiKey:'fixture', defaultSenderLine:'10000' };
  for (const body of [
    { entries:[{messageid:12345}] },
    { return:{status:400}, entries:[{messageid:12345}] },
  ]) {
    response = Response.json(body);
    const result = await dispatchRealSmsViaGateway(kavenegar,{to:'09120000000',message:'fixture'});
    assert.equal(result.ok,false);
    assert.notEqual(result.status,'sent');
    assert.equal(result.providerMessageId,undefined);
  }
  assert.equal((globalThis.fetch as any).mock.callCount(),27);
});
