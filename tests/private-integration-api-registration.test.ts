import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const serverSource = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');

test('private integration API is registered after JSON parsing and before the site access gate', () => {
  const jsonParser = serverSource.indexOf("app.use(express.json");
  const registration = serverSource.indexOf('registerPrivateIntegrationApi(app);');
  const accessGate = serverSource.indexOf('app.use(siteAccessGateMiddleware());');

  assert.match(serverSource, /import \{registerPrivateIntegrationApi\} from '\.\/server\/db\/privateIntegrationApi';/);
  assert.ok(jsonParser >= 0, 'JSON body parser must be registered');
  assert.ok(registration >= 0, 'private integration API must be registered');
  assert.ok(accessGate >= 0, 'site access gate must be registered');
  assert.ok(jsonParser < registration, 'JSON parser must run before integration API routes');
  assert.ok(registration < accessGate, 'integration API must bypass the storefront gate and enforce its own credentials');
});
