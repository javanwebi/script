import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import test from 'node:test';
import { isSepidarInLegacyAccounting, readSepidarProbeSettings, runSepidarGetProbe } from '../server/sepidarGetProbe.ts';

const env = {
  CRM_SEPIDAR_GET_TEST: '1',
  CRM_SEPIDAR_GET_TEST_URL: 'https://accounting.example.test/items?limit=1',
  CRM_SEPIDAR_API_KEY_HEADER: 'X-API-Key',
  CRM_SEPIDAR_LOGIN_TOKEN_HEADER: 'Authorization',
  CRM_SEPIDAR_LOGIN_TOKEN_SCHEME: 'bearer',
};

test('probe is off by default and rejects unsafe endpoint/header configurations', () => {
  for (const overrides of [
    { CRM_SEPIDAR_GET_TEST: '0' },
    { CRM_SEPIDAR_GET_TEST_URL: 'http://accounting.example.test/items' },
    { CRM_SEPIDAR_GET_TEST_URL: 'https://secret@accounting.example.test/items' },
    { CRM_SEPIDAR_GET_TEST_URL: 'https://accounting.example.test/items?token=secret' },
    { CRM_SEPIDAR_API_KEY_HEADER: 'Cookie' },
    { CRM_SEPIDAR_API_KEY_HEADER: 'X-HTTP-Method-Override' },
    { CRM_SEPIDAR_API_KEY_HEADER: 'authorization' },
    { CRM_SEPIDAR_LOGIN_TOKEN_SCHEME: '' },
  ]) assert.equal(readSepidarProbeSettings({ ...env, ...overrides }), null);
  assert.ok(readSepidarProbeSettings(env));
});

test('one GET uses only server-configured route and headers; response does not return customer records or secrets', async () => {
  const mock: typeof fetch = async (target, options) => {
    assert.equal(target, env.CRM_SEPIDAR_GET_TEST_URL);
    assert.equal(options?.method, 'GET');
    assert.equal(options?.body, undefined);
    assert.equal(options?.redirect, 'manual');
    assert.equal(new Headers(options?.headers).get('X-API-Key'), 'test-key');
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer test-token');
    return Response.json({ customerName: 'a private fixture' });
  };
  assert.deepEqual(await runSepidarGetProbe(readSepidarProbeSettings(env), {
    apiKey: 'test-key', loginToken: 'test-token', url: 'https://unexpected.test/',
  }, mock), { outcome: 'json_read', httpStatus: 200 });
});

test('both credentials may be required; missing credentials never cause a request', async () => {
  let calls = 0;
  const mock: typeof fetch = async () => { calls++; return Response.json({}); };
  for (const input of [{ apiKey: 'test' }, { loginToken: 't' }, { apiKey: 'x\nAuthorization:x', loginToken: 't' }]) {
    assert.deepEqual(await runSepidarGetProbe(readSepidarProbeSettings(env), input, mock), { outcome: 'invalid_credentials' });
  }
  assert.equal(calls, 0);
});

test('redirects are not followed and invalid, huge or unexpected bodies do not pass', async () => {
  const cfg = readSepidarProbeSettings(env);
  const credentials = { apiKey: 'key', loginToken: 'tok' };
  const mk = (r: Response): typeof fetch => async () => r;
  assert.deepEqual(await runSepidarGetProbe(cfg, credentials, mk(new Response(null, {
    status: 302, headers: { Location: 'https://unexpected.test' },
  }))), { outcome: 'http_rejected', httpStatus: 302 });
  for (const obj of [
    new Response('<html/>', { headers: { 'Content-Type': 'text/html' } }),
    new Response('{bad', { headers: { 'Content-Type': 'application/json' } }),
    Response.json({ content: 'a'.repeat(70000) }),
  ]) assert.deepEqual(await runSepidarGetProbe(cfg, credentials, mk(obj)), { outcome: 'unexpected_response', httpStatus: 200 });
});

test('legacy push rejects Sepidar identity and the pinned hostname', () => {
  assert.equal(isSepidarInLegacyAccounting('سپي‌دار', 'https://not-pinned.test/', env), true);
  assert.equal(isSepidarInLegacyAccounting('ERP', 'https://accounting.example.test/v2', env), true);
  assert.equal(isSepidarInLegacyAccounting('another accounting provider', 'https://not-pinned.test/', env), false);
  const source = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
  const route = source.slice(source.indexOf("app.post('/api/integrations/accounting/push-deal"));
  assert.ok(route.indexOf('isSepidarInLegacyAccounting') < route.indexOf('await fetch'));
  assert.match(route, /redirect: 'error'/);
});
