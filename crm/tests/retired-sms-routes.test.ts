import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createRetiredSmsRouter } from '../server/routes/retiredSmsRoutes';

test('legacy SMS routes are retired and do not reach any message access or provider operation', async t => {
  const app = express();
  let downstream = 0;
  app.use(createRetiredSmsRouter());
  app.use((_req, res) => { downstream++; res.sendStatus(404); });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  for (const [path, method] of [['/api/didar/sms','GET'],['/api/didar/sms/send','POST']]) {
    const response = await fetch(base + path, { method });
    assert.equal(response.status, 410);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await response.json()).code, 'LEGACY_SMS_ROUTE_RETIRED');
  }
  assert.equal(downstream, 0);
  assert.equal((await fetch(base + '/api/crm/sms/send', { method:'POST' })).status, 404);
  assert.equal(downstream, 1, 'guarded CRM route is not shadowed by the retirement router');
});
