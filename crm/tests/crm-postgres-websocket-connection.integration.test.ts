import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type http from 'node:http';
import type { Socket } from 'node:net';
import { WebSocket } from 'ws';

// Use the foundation database's standalone session schema, not the adopted
// Supabase identity schema (which requires a separate identity provider).
// All application imports must follow configuration to prevent background
// workers, Vite, and the default production listener from starting.
test('WebSocket ticket auth: CSRF guard, session auth, revocation, rate limit', { timeout: 120_000 }, async () => {
  const url = new URL(process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL || 'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/sanatpish_crm');
  const originalEnv = { ...process.env };
  Object.assign(process.env, {
    DATABASE_URL: url.toString(), DATA_BACKEND: 'postgres', DATABASE_SCHEMA: 'crm',
    DATABASE_ENV: 'test', DATABASE_SSL: 'disable', CRM_PREVIEW_MODE: '0',
    CRM_RUNTIME_BACKEND: 'postgres', CRM_TEST_MODE: 'true', NODE_ENV: 'test',
  });
  delete process.env.CRM_ADMIN_INITIAL_PASSWORD;

  const { database, closeDatabase } = await import('../../server/db/connection.ts');
  let server: http.Server | undefined;
  const sockets = new Set<Socket>();
  const userId = 'user-ws-' + crypto.randomUUID();
  const sessionId = 'sess-ws-' + crypto.randomUUID();
  try {
    // The adopted runtime snapshot requires its singleton configuration rows; seed them (idempotent).
    const { seedRuntimeSingletons } = await import('./support/seed-runtime-singletons.ts');
    await seedRuntimeSingletons(database());
    const { generateSessionToken, hashPassword } = await import('../server/security.ts');
    const { plaintext: sessionToken, tokenHash } = generateSessionToken();
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 3600_000).toISOString();
    // Own-scope staff user with only normal workspace access. Realtime delivery
    // must not require permission to administer external integrations.
    await database().query(
      `INSERT INTO crm.staff_users (
        id, full_name, username, email, data_scope,
        commercial_limits_max_discount_percent, commercial_limits_min_price_percent_of_base,
        commercial_limits_max_deal_amount, commercial_limits_can_approve_credit,
        commercial_limits_can_approve_payment, commercial_limits_can_issue_final_invoice,
        commercial_limits_can_view_financials, commercial_limits_can_view_cost_and_profit,
        password_hash, is_active, is_primary_admin, created_at, updated_at, revision
      ) VALUES ($1,'WS Tester',$1,$2,'own',0,100,0,false,false,false,false,false,$3,true,false,$4,$4,1)`,
      [userId, userId + '@example.invalid', hashPassword('isolated-unused-password'), now],
    );
    await database().query(
      "INSERT INTO crm.staff_users_permission_overrides(parent_id,position,map_key,value) VALUES ($1,0,'workspace','view')",
      [userId],
    );
    await database().query(
      `INSERT INTO crm.user_sessions(id,user_id,token_hash,created_at,last_active_at,expires_at)
       VALUES ($1,$2,$3,$4,$4,$5)`, [sessionId,userId,tokenHash,now,expiresAt],
    );

    const { createCrmHttpServer } = await import('../server.ts');
    server = createCrmHttpServer();
    server.on('connection', socket => {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
    });
    await new Promise<void>((resolve, reject) => {
      server!.once('error', reject);
      server!.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const origin = 'http://127.0.0.1:' + address.port;
    const wsBase = origin.replace('http:', 'ws:') + '/api/crm/realtime';
    process.env.APP_URL = origin;
    const getTicket = async (requestOrigin = origin, authenticated = true) => {
      const response = await fetch(origin + '/api/crm/realtime/ticket', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', Origin: requestOrigin,
          ...(authenticated ? { Authorization: 'Bearer ' + sessionToken } : {}),
        },
        body: '{}', signal: AbortSignal.timeout(10_000),
      });
      const body = await response.json() as { ticket?: string; code?: string };
      return { status: response.status, ...body };
    };
    const rejectUpgrade = async (suffix: string, expected: number, requestOrigin = origin) => {
      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(wsBase + suffix, { origin: requestOrigin, handshakeTimeout: 5000 });
        ws.once('unexpected-response', (_req, response) => {
          response.resume();
          try { assert.equal(response.statusCode, expected); resolve(); } catch (error) { reject(error); }
          ws.terminate();
        });
        ws.on('error', reject);
        ws.once('open', () => { ws.terminate(); reject(new Error('Unauthorized WebSocket upgrade accepted')); });
      });
    };

    const beforeTicket = (await database().query('SELECT last_active_at FROM crm.user_sessions WHERE id=$1',[sessionId])).rows[0].last_active_at;
    const valid = await getTicket();
    assert.equal(valid.status, 200);
    assert.ok(valid.ticket?.startsWith('ws-'));
    const afterTicket = (await database().query('SELECT last_active_at FROM crm.user_sessions WHERE id=$1',[sessionId])).rows[0].last_active_at;
    assert.equal(afterTicket,beforeTicket,'read-only realtime ticket requests must not rewrite the shared session snapshot');
    assert.equal((await getTicket('https://evil.example')).status, 403);
    assert.equal((await getTicket(origin, false)).status, 401);
    await rejectUpgrade('', 401);
    await rejectUpgrade('?ticket=' + encodeURIComponent(sessionToken), 401);
    await rejectUpgrade('?ticket=' + encodeURIComponent(valid.ticket!), 403, 'https://evil.example');

    // Exercise the same upgrade handler as production and wait for its hello,
    // proving that a valid ticket actually registers a realtime connection.
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsBase + '?ticket=' + encodeURIComponent(valid.ticket!), { origin, handshakeTimeout: 5000 });
      const timer = setTimeout(() => { ws.terminate(); reject(new Error('No realtime hello')); }, 5000);
      ws.on('error', error => { clearTimeout(timer); reject(error); });
      let receivedHello = false;
      ws.once('message', raw => {
        try {
          assert.equal(JSON.parse(raw.toString()).type, 'hello');
          receivedHello = true;
          ws.close();
        } catch (error) { clearTimeout(timer); ws.terminate(); reject(error); }
      });
      ws.once('close', () => { clearTimeout(timer); if (receivedHello) resolve(); else reject(new Error('WebSocket closed before hello')); });
    });
    await rejectUpgrade('?ticket=' + encodeURIComponent(valid.ticket!), 401);

    await database().query('UPDATE crm.user_sessions SET revoked_at=$1 WHERE id=$2', [new Date().toISOString(), sessionId]);
    await database().query('UPDATE crm.schema_metadata SET updated_at=$1 WHERE id=1', [new Date().toISOString()]);
    assert.equal((await getTicket()).status, 401);
    await database().query('UPDATE crm.user_sessions SET revoked_at=NULL WHERE id=$1', [sessionId]);
    await database().query('UPDATE crm.schema_metadata SET updated_at=$1 WHERE id=1', [new Date().toISOString()]);

    // Sequential requests prevent unrelated optimistic session-write conflicts
    // from masking the endpoint's rate limiter.
    let limited = false;
    for (let i=0; i<35; i++) {
      const response = await getTicket();
      if (response.status === 429) { limited = true; break; }
      assert.equal(response.status, 200);
    }
    assert.ok(limited, 'ticket issuance must be rate-limited');
  } finally {
    if (server?.listening) {
      await new Promise<void>((resolve, reject) => {
        server!.close(error => error ? reject(error) : resolve());
        server!.closeAllConnections();
        for (const socket of sockets) socket.destroy();
      });
    }
    await closeDatabase();
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  }
});
