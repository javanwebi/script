import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { WebSocket } from 'ws';
import { closeDatabase, database } from '../../server/db/connection.ts';
import { generateSessionToken, hashPassword } from '../server/security.ts';


/**
 * Integration test for WebSocket real-time connection security.
 *
 * Verifies:
 *  - WebSocket upgrade requires ?ticket=... (session token NOT accepted)
 *  - Ticket obtained via authenticated HTTP POST (Authorization: Bearer)
 *  - CSRF origin guard on ticket issuance
 *  - Session revocation prevents new ticket issuance
 *  - Rate limiting on ticket issuance
 */
test('WebSocket ticket auth: CSRF guard, session auth, revocation, rate limit', async (t) => {
  const url = new URL(
    process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL ||
      process.env.CRM_WEBSITE_RECOVERY_TEST_DATABASE_URL ||
      'postgresql://invalid/invalid'
  );
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.ok(url.pathname.startsWith('/sanatpish_crm'));
  process.env.DATABASE_URL = url.toString();
  process.env.DATA_BACKEND = 'postgres';
  process.env.DATABASE_SCHEMA = 'crm';
  process.env.CRM_TEST_MODE = 'true';
  process.env.DATABASE_ENV = 'test';
  process.env.DATABASE_SSL = 'disable';
  process.env.CRM_PREVIEW_MODE = '0';
  process.env.CRM_RUNTIME_BACKEND = 'postgres';

  const originalEnv = { ...process.env };

  let server: http.Server | null = null;

  try {
    // Use the normalized staff/role fixture created by the full round-trip test.
    // Seed an actual hashed bearer session, not an adopted auth session ID.
    const { plaintext: sessionToken, tokenHash } = generateSessionToken();
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const sessionId = `sess-ws-test-${crypto.randomUUID()}`;
    const userId = 'ci-postgres-staff';
    await database().query(
      `INSERT INTO crm.user_sessions
        (id, user_id, token_hash, user_agent, ip_address, created_at, last_active_at, expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [sessionId, userId, tokenHash, 'test-agent', '127.0.0.1', now, now, expiresAt]
    );
    // The global policy requires integrations:view to issue a ticket.
    await database().query(
      `INSERT INTO crm.staff_users_permission_overrides(parent_id,position,map_key,value)
        VALUES ($1,0,'integrations','view') ON CONFLICT DO NOTHING`, [userId]
    );

    const { app, attachCrmRealtimeWebSocket } = await import('../server.ts');
    server = http.createServer(app);
    attachCrmRealtimeWebSocket(server);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const port = (server!.address() as any).port;
    const validOrigin = `http://127.0.0.1:${port}`;

    // Helper: obtain a WS ticket via authenticated HTTP.
    const getTicket = async (origin: string): Promise<{ status: number; ticket?: string }> => {
      return new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: '/api/crm/realtime/ticket',
            method: 'POST',
            headers: {
              Authorization: `Bearer ${sessionToken}`,
              'Content-Type': 'application/json',
              Origin: origin,
            },
          },
          (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => {
              let ticket: string | undefined;
              try { ticket = JSON.parse(data).ticket; } catch {}
              resolve({ status: res.statusCode!, ticket });
            });
          },
        );
        req.on('error', reject);
        req.end(JSON.stringify({}));
      });
    };

    // --- Test 1: Valid session + valid origin → ticket issued ---
    const r1 = await getTicket(validOrigin);
    assert.equal(r1.status, 200, `ticket should be issued, got ${r1.status}`);
    assert.ok(r1.ticket, 'ticket must be present');
    assert.ok(r1.ticket!.startsWith('ws-'), 'ticket must have ws- prefix');

    // --- Test 2: Valid session + evil origin → 403 CSRF ---
    const r2 = await getTicket('http://evil-site.com');
    assert.equal(r2.status, 403, `CSRF should reject evil origin, got ${r2.status}`);

    // --- Test 3: No session token → 401 ---
    const r3 = await new Promise<{ status: number }>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/crm/realtime/ticket',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: validOrigin,
          },
        },
        (res) => {
          let data = '';
          res.on('data', (c) => (data += c));
          res.on('end', () => resolve({ status: res.statusCode! }));
        },
      );
      req.on('error', reject);
      req.end(JSON.stringify({}));
    });
    assert.equal(r3.status, 401, `no session should be 401, got ${r3.status}`);

    // Upgrade the actual production handler with a valid one-use ticket.
    const connect = (query: string) => new WebSocket(`ws://127.0.0.1:${port}/api/crm/realtime${query}`, { origin: validOrigin });
    const successful = connect('?ticket=' + encodeURIComponent(r1.ticket!));
    await new Promise<void>((resolve, reject) => {
      successful.once('open', () => successful.close());
      successful.once('close', () => resolve());
      successful.once('error', reject);
    });
    for (const query of ['', '?ticket=' + encodeURIComponent(r1.ticket!), '?token=' + encodeURIComponent(sessionToken)]) {
      await new Promise<void>((resolve, reject) => {
        const ws = connect(query);
        const timer = setTimeout(() => { ws.terminate(); reject(new Error('Upgrade did not return a rejection')); }, 3000);
        ws.once('unexpected-response', (_request, response) => {
          clearTimeout(timer);
          response.resume();
          try { assert.equal(response.statusCode, 401); resolve(); } catch (error) { reject(error); }
        });
        ws.once('error', error => { clearTimeout(timer); reject(error); });
        ws.once('open', () => { clearTimeout(timer); ws.close(); reject(new Error('Unauthorized upgrade accepted')); });
      });
    }

    // --- Test 5: Session revocation → ticket issuance rejected ---
    await database().query(
      `UPDATE crm.user_sessions SET revoked_at = $1 WHERE id = $2`,
      [new Date().toISOString(), sessionId]
    );
    const r5 = await getTicket(validOrigin);
    assert.ok(
      [401, 403].includes(r5.status),
      `revoked session should be rejected, got ${r5.status}`
    );

    // --- Test 6: Rate limiting on ticket issuance ---
    // First, un-revoke to test rate limiting.
    await database().query(
      `UPDATE crm.user_sessions SET revoked_at = NULL WHERE id = $1`,
      [sessionId]
    );
    // Fire many requests quickly; some should be rate-limited.
    const results = await Promise.all(
      Array.from({ length: 40 }).map(() => getTicket(validOrigin))
    );
    const rateLimited = results.some((r) => r.status === 429);
    assert.ok(rateLimited, 'ticket issuance should be rate-limited under burst');

    console.log('WebSocket ticket auth tests passed');
  } finally {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }
    await closeDatabase().catch(() => undefined);
    for (const k of Object.keys(process.env)) if (!(k in originalEnv)) delete process.env[k];
    Object.assign(process.env, originalEnv);
  }
});
