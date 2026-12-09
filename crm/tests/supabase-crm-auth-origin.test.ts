import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedBrowserOrigin } from '../server/auth.ts';

function requestWithOrigin(origin?: string) {
  return { headers: origin ? { origin } : {} } as any;
}

test('CRM accepts the configured same-origin website', () => {
  const previousAppUrl = process.env.APP_URL;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.APP_URL = 'https://sanatpish.com';
  process.env.NODE_ENV = 'production';
  try {
    assert.equal(isAllowedBrowserOrigin(requestWithOrigin('https://sanatpish.com')), true);
    assert.equal(isAllowedBrowserOrigin(requestWithOrigin('https://evil.example')), false);
    assert.equal(isAllowedBrowserOrigin(requestWithOrigin()), false);
  } finally {
    if (previousAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previousAppUrl;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test('CRM permits localhost origins only outside production', () => {
  const previousAppUrl = process.env.APP_URL;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.APP_URL = 'https://sanatpish.com';
  try {
    process.env.NODE_ENV = 'development';
    assert.equal(isAllowedBrowserOrigin(requestWithOrigin('http://localhost:5173')), true);
    process.env.NODE_ENV = 'production';
    assert.equal(isAllowedBrowserOrigin(requestWithOrigin('http://localhost:5173')), false);
  } finally {
    if (previousAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previousAppUrl;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});
