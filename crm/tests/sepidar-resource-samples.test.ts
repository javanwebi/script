import { strict as assert } from 'node:assert';
import test from 'node:test';
import { configuredSepidarSamples, readSepidarProbeSettings, runSepidarGetProbe } from '../server/sepidarGetProbe.ts';

const env = { CRM_SEPIDAR_GET_TEST: '1', CRM_SEPIDAR_GET_TEST_URL: 'https://sepidar.example.test/connection',
  CRM_SEPIDAR_API_KEY_HEADER: 'X-API-Key', CRM_SEPIDAR_LOGIN_TOKEN_HEADER: 'Authorization',
  CRM_SEPIDAR_LOGIN_TOKEN_SCHEME: 'bearer' };
const credentials = { apiKey: 'fixture-key', loginToken: 'fixture-token' };
function config(path = '/customer-sample?limit=2', listPath = 'data.rows', identityField = 'id') {
  return readSepidarProbeSettings({ ...env,
    CRM_SEPIDAR_SAMPLE_READS_JSON: JSON.stringify({ customers: { path, listPath, identityField } }) });
}
const json = (v: unknown) => Response.json(v);
test('reads only the configured customer sample via GET and exposes counts, not records', async () => {
  const settings = config();
  assert.deepEqual(configuredSepidarSamples(settings), ['customers']);
  const result = await runSepidarGetProbe(settings, { ...credentials, dataset: 'customers' }, async (url, init) => {
    assert.equal(url, 'https://sepidar.example.test/customer-sample?limit=2');
    assert.equal(init?.method, 'GET');
    assert.equal(init?.body, undefined);
    assert.equal(init?.redirect, 'manual');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer fixture-token');
    assert.equal(new Headers(init?.headers).get('X-API-Key'), 'fixture-key');
    return json({ data: { rows: [{ id: 'secret-id', name: 'private' }, { id: 2 }] } });
  });
  assert.deepEqual(result, { outcome: 'sample_read', httpStatus: 200, sampleCount: 2 });
});
test('rejects unknown resources, untrusted target URLs, and unsafe JSON paths', async () => {
  for (const path of ['//example.evil/customers', '/\\example.evil', 'http://example.evil/a', '/items?_method=DELETE', '/items?api-key=abc', '/items#fragment']) assert.equal(config(path), null, path);
  assert.equal(config('/safe', 'data.constructor.items'), null);
  assert.equal(config('/safe', 'data', 'prototype'), null);
  const never: typeof fetch = async () => { throw Error('unexpected network request'); };
  for (const dataset of ['invoices', 'constructor', 'https://example.evil', {}]) {
    assert.deepEqual(await runSepidarGetProbe(config(), { ...credentials, dataset }, never), { outcome: 'not_configured' });
  }
});
test('blocks unrecognized or duplicate records, validates empty samples, and caps a sample at 100', async () => {
  const input = { ...credentials, dataset: 'customers' };
  const invalid = [[{ name: 'missing id' }], [{ id: 2 }, { id: '2' }], Array.from({ length: 101 }, (_, id) => ({ id }))];
  for (const rows of invalid) {
    assert.equal((await runSepidarGetProbe(config(), input, async () => json({ data: { rows } }))).outcome, 'sample_shape_mismatch');
  }
  assert.equal((await runSepidarGetProbe(config('/sample', ''), input, async () => json([]))).sampleCount, 0);
});
