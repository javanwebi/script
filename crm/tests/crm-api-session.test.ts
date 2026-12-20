import test from 'node:test';
import assert from 'node:assert/strict';
import { crmApi, setAuthToken } from '../src/services/crmApi.ts';

test('switching staff sessions aborts and rejects a response initiated by the previous account', async () => {
  const originalFetch = globalThis.fetch;
  let resolveFetch!: (response: Response) => void;
  let capturedAuthorization = '';
  globalThis.fetch = ((_: RequestInfo | URL, init?: RequestInit) => {
    capturedAuthorization = new Headers(init?.headers).get('Authorization') || '';
    return new Promise<Response>((resolve) => { resolveFetch = resolve; });
  }) as typeof fetch;
  setAuthToken('session-account-a');
  try {
    const request = crmApi.bootstrapVersion();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(capturedAuthorization, 'Bearer session-account-a');
    setAuthToken('session-account-b');
    resolveFetch(new Response(JSON.stringify({ ok: true, version: 'old-account-version' }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    }));
    await assert.rejects(request, (error: any) => error?.name === 'AbortError');
  } finally {
    setAuthToken(null);
    globalThis.fetch = originalFetch;
  }
});

test('an explicitly aborted refresh signal cannot commit a late server response', async () => {
  const originalFetch = globalThis.fetch;
  let resolveFetch!: (response: Response) => void;
  globalThis.fetch = (() => new Promise<Response>((resolve) => { resolveFetch = resolve; })) as typeof fetch;
  setAuthToken('session-stable');
  const controller = new AbortController();
  try {
    const request = crmApi.bootstrap(controller.signal);
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort();
    resolveFetch(new Response(JSON.stringify({ ok: true, data: { meta: { updatedAt: 'late' } } }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    }));
    await assert.rejects(request, (error: any) => error?.name === 'AbortError');
  } finally {
    setAuthToken(null);
    globalThis.fetch = originalFetch;
  }
});


test('adopted cookie session uses same-origin cookies without leaking local session key as Bearer', async () => {
  const prior = globalThis.fetch;
  let request: RequestInit | undefined;
  globalThis.fetch = (async (_url, init) => { request=init; return new Response(JSON.stringify({ok:true}),{status:200}); }) as typeof fetch;
  setAuthToken('local-correlation-key', false);
  try {
    await crmApi.me();
    assert.equal(new Headers(request?.headers).get('Authorization'), null);
    assert.equal(request?.credentials, 'same-origin');
    assert.equal(request?.cache, 'no-store');
  } finally { setAuthToken(null); globalThis.fetch=prior; }
});
