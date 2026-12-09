import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setSupabaseAuthCookies } from '../server/db/supabaseAuth';

function mockResponse() {
  const headers: Record<string, unknown> = {};
  return {
    headers,
    setHeader(name: string, value: unknown) {
      headers[name] = value;
    },
  } as any;
}

test('Supabase refresh cookie is available to portal and CRM APIs', () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const req = {
      headers: {
        cookie: 'theme=dark; sp_access=old-access; sp_refresh=old-refresh',
      },
    } as any;
    const res = mockResponse();

    setSupabaseAuthCookies(req, res, {
      access_token: 'new-access',
      refresh_token: 'new-refresh',
      expires_in: 3600,
    } as any);

    const cookies = res.headers['Set-Cookie'] as string[];
    assert.equal(cookies.length, 3);
    assert.match(cookies[0], /sp_access=new-access; Path=\//);
    assert.match(cookies[1], /sp_refresh=new-refresh; Path=\/api;/);
    assert.match(cookies[2], /sp_refresh=; Path=\/api\/portal;.*Max-Age=0/);
    assert.ok(cookies.every((cookie) => cookie.includes('HttpOnly')));
    assert.ok(cookies.every((cookie) => cookie.includes('SameSite=Lax')));
    assert.ok(cookies.every((cookie) => cookie.includes('Secure')));

    assert.match(req.headers.cookie, /theme=dark/);
    assert.match(req.headers.cookie, /sp_access=new-access/);
    assert.match(req.headers.cookie, /sp_refresh=new-refresh/);
    assert.doesNotMatch(req.headers.cookie, /old-access|old-refresh/);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test('logout expires both current and legacy refresh-cookie paths', () => {
  const req = { headers: { cookie: 'sp_access=old; sp_refresh=old' } } as any;
  const res = mockResponse();

  setSupabaseAuthCookies(req, res, null);

  const cookies = res.headers['Set-Cookie'] as string[];
  assert.equal(cookies.length, 3);
  assert.match(cookies[0], /sp_access=; Path=\/;.*Max-Age=0/);
  assert.match(cookies[1], /sp_refresh=; Path=\/api;.*Max-Age=0/);
  assert.match(cookies[2], /sp_refresh=; Path=\/api\/portal;.*Max-Age=0/);
});
