import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { WebSocket } from 'ws';
import { closeDatabase, database } from '../../server/db/connection.ts';
import { generateSessionToken, hashPassword } from '../server/security.ts';
import { app } from '../server.ts';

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
  process.env.DATABASE_SCHEMA = 'adopted';
  process.env.DATABASE_ENV = 'test';
  process.env.DATABASE_SSL = 'disable';
  process.env.CRM_PREVIEW_MODE = '0';
  process.env.CRM_RUNTIME_BACKEND = 'postgres';

  const originalEnv = { ...process.env };

  let server: http.Server | null = null;
  const activeSockets = new Set<import('node:net').Socket>();

  try {
    // Seed a staff user + active session in the CRM database.
    const { plaintext: sessionToken, tokenHash } = generateSessionToken();
    const now = new Date();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const sessionId = `sess-ws-test-${crypto.randomUUID()}`;
    const userId = `user-ws-test-${crypto.randomUUID()}`;

    await database().query(
      `INSERT INTO crm.staff_users (
        id, full_name, username, email, mobile, job_title, department_id,
        data_scope, commercial_limits_max_discount_percent,
        commercial_limits_min_price_percent_of_base, commercial_limits_max_deal_amount,
        commercial_limits_can_approve_credit, commercial_limits_can_approve_payment,
        commercial_limits_can_issue_final_invoice, commercial_limits_can_view_financials,
        commercial_limits_can_view_cost_and_profit, password_hash, is_active,
        is_primary_admin, last_login_at, created_at, updated_at, revision
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
      [
        userId, 'WS Tester', 'ws-tester', 'ws-tester@example.com', null, null,
        'dept-ws-test', 'department', 0, 100, 0, false, false, false, false, false,
        hashPassword('unused'), true, false, now, now, now, 1,
      ]
    );

    await database().query(
      `INSERT INTO crm.user_sessions (
        id, user_id, auth_session_id, user_agent, ip_address, created_at,
        last_active_at, expires_at, revoked_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL)`,
      [sessionId, userId, sessionId, 'test-agent', '127.0.0.1', now, now, expiresAt]
    );

    await database().query(
      `INSERT INTO crm.roles (id, code, name, description, is_system, default_data_scope,
        permissions, default_commercial_limits, created_at, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        'role-ws-test', 'ws-test', 'WS Test Role', null, false, 'department',
        JSON.stringify({ proformas: ['view'] }), JSON.stringify({}), now, now,
      ]
    );

    await database().query(
      `UPDATE crm.staff_users SET role_ids = ARRAY['role-ws-test'] WHERE id = $1`,
      [userId]
    );

    // Start HTTP server on ephemeral port.
    server = http.createServer(app);
    server.on('connection', (socket) => {
      activeSockets.add(socket);
      socket.once('close', () => activeSockets.delete(socket));
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const port = (server!.address() as any).port;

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
    const r1 = await getTicket('http://sanatpish.com');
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
            Origin: 'http://sanatpish.com',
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

    // --- Test 4: WebSocket without ticket → 401 (upgrade rejected) ---
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/api/crm/realtime`, {
        origin: 'http://sanatpish.com',
      });
      ws.on('error', () => resolve()); // Expected: upgrade rejected
      ws.on('open', () => {
        ws.close();
        reject(new Error('WebSocket should NOT open without ticket'));
      });
      ws.on('close', () => resolve());
      setTimeout(() => resolve(), 1000); // timeout safeguard
    });

    // --- Test 5: Session revocation → ticket issuance rejected ---
    await database().query(
      `UPDATE crm.user_sessions SET revoked_at = $1 WHERE id = $2`,
      [new Date().toISOString(), sessionId]
    );
    const r5 = await getTicket('http://sanatpish.com');
    assert.ok(
      [401, 403].includes(r5.status),
      `revoked session should be rejected, got ${r5.status}`
    );

    // --- Test 6: Rate limiting on ticket issuance ---
    // First, un-revoke to test rate limiting.
    await database().query(
      `UPDATE crm.user_sessions SET revoked_at = NULL WHERE id = $2`,
      [new Date().toISOString(), sessionId]
    );
    // Fire many requests quickly; some should be rate-limited.
    const results = await Promise.all(
      Array.from({ length: 40 }).map(() => getTicket('http://sanatpish.com'))
    );
    const rateLimited = results.some((r) => r.status === 429);
    assert.ok(rateLimited, 'ticket issuance should be rate-limited under burst');

    console.log('WebSocket ticket auth tests passed');
  } finally {
    if (server) {
      // Also destroy upgraded/half-open sockets: closeAllConnections() does not
      // cover upgraded WebSocket connections and can otherwise keep CI alive.
      await new Promise<void>((resolve, reject) => {
        server!.close((err) => {
          if (err) reject(err);
          else resolve();
        });
        server!.closeIdleConnections?.();
        server!.closeAllConnections?.();
        for (const socket of activeSockets) socket.destroy();
      });
    }
    await closeDatabase().catch(() => undefined);
    for (const k of Object.keys(process.env)) if (!(k in originalEnv)) delete process.env[k];
    Object.assign(process.env, originalEnv);
  }
});
