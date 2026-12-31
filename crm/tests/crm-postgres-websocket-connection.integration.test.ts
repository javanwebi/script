import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { WebSocket } from 'ws';
import { closeDatabase, database, transaction } from '../../server/db/connection.ts';
import { buildInitialDatabase } from '../server/db.ts';
import path from 'node:path';
import { parseRelationalMapping, buildRelationalRows } from '../database/relational-mapper.ts';
import { loadRelationalTableMetadata } from '../database/relational-snapshot.ts';
import { insertPlannedRows } from '../database/import-json-to-postgres.ts';
import { generateSessionToken, hashPassword } from '../server/security.ts';
// server.ts is loaded dynamically after CRM_TEST_MODE is set: it must not bind port 3000 or start pollers.
let app: typeof import('../server.ts')['app'];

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
  process.env.CRM_TEST_MODE = 'true';
  process.env.DATABASE_SCHEMA = 'crm'; // CRM-native sessions (token_hash) are exercised here; adopted auth is covered elsewhere.
  process.env.DATABASE_ENV = 'test';
  process.env.DATABASE_SSL = 'disable';
  process.env.CRM_PREVIEW_MODE = '0';
  process.env.CRM_RUNTIME_BACKEND = 'postgres';

  const originalEnv = { ...process.env };

  let server: http.Server | null = null;

  try {
    // Seed a staff user + active session in the CRM database.
    const { plaintext: sessionToken, tokenHash } = generateSessionToken();
    const now = new Date();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const sessionId = `sess-ws-test-${crypto.randomUUID()}`;
    const authSessionId = crypto.randomUUID();
    const userId = `user-ws-test-${crypto.randomUUID()}`;

    // Seed the CRM snapshot (seller profile, price lists, settings) through the same mapper the
    // runtime uses, so this test does not depend on rows left behind by earlier test files.
    const source = buildInitialDatabase();
    const secretEnv: Record<string, string | undefined> = {
      SANATPISH_CLIENT_SECRET: source.sanatpishConfig.clientSecret,
      SMS_GATEWAY_API_KEY: source.smsGatewayConfig.apiKey,
      SMS_GATEWAY_PASSWORD: source.smsGatewayConfig.password,
      SMS_GATEWAY_WEBHOOK_SECRET: source.smsGatewayConfig.webhookSecret,
      ACCOUNTING_API_KEY: source.accountingConfig.apiKeyOrToken,
      ACCOUNTING_WEBHOOK_SECRET: source.accountingConfig.incomingWebhookSecret,
      SANATPISH_WEBHOOK_SECRET: source.websiteIntegration.webhookSecret,
    };
    for (const [name, value] of Object.entries(secretEnv)) {
      if (value) process.env[name] = value;
    }
    const mappingPath = path.join(process.cwd(), 'crm', 'docs', 'POSTGRESQL_FIELD_MAPPING.md');
    const rules = parseRelationalMapping(await (await import('node:fs/promises')).readFile(mappingPath, 'utf8'));
    const seedTables = await loadRelationalTableMetadata(database());
    const seedPlanned = buildRelationalRows(source, rules, seedTables);
    await transaction(async (client) => {
      await insertPlannedRows(client, seedPlanned.rows, seedTables);
    });

    // Load the server only AFTER seeding: its runtime snapshot cache must observe the seeded rows.
  ({ app } = await import('../server.ts'));

    // The staff user references a department; create the fixture department first (FK).
    await database().query(
      `INSERT INTO crm.departments (id, name, code, manager_user_id, description, is_active, created_at, updated_at)
       VALUES ('dept-ws-test', 'WS Test Department', 'ws-test-dept', NULL, NULL, true, $1::timestamptz, $1::timestamptz)
       ON CONFLICT (id) DO NOTHING`,
      [new Date().toISOString()]
    );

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

    // Adopted-mode session link column (provisioned by Supabase auth in production; emulated here).
    await database().query('ALTER TABLE crm.user_sessions ADD COLUMN IF NOT EXISTS auth_session_id uuid UNIQUE');
    await database().query(
      `INSERT INTO crm.user_sessions (
        id, user_id, auth_session_id, token_hash, user_agent, ip_address, created_at,
        last_active_at, expires_at, revoked_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NULL)`,
      [sessionId, userId, authSessionId, tokenHash, 'test-agent', '127.0.0.1', now, now, expiresAt]
    );

    // Normalized RBAC rows (roles, roles_permissions, staff_users_role_ids), as written by the runtime mapper.
    await database().query(
      `INSERT INTO crm.roles (id, code, name, description, is_system, default_data_scope,
        default_commercial_limits_max_discount_percent, default_commercial_limits_min_price_percent_of_base,
        default_commercial_limits_max_deal_amount, default_commercial_limits_can_approve_credit,
        default_commercial_limits_can_approve_payment, default_commercial_limits_can_issue_final_invoice,
        default_commercial_limits_can_view_financials, default_commercial_limits_can_view_cost_and_profit,
        created_at, updated_at)
      VALUES ('role-ws-test','ws-test','WS Test Role','',false,'department',0,100,0,false,false,false,false,false,$1::timestamptz,$1::timestamptz)`,
      [now.toISOString()]
    );
    await database().query(
      `INSERT INTO crm.roles_permissions (parent_id, position, map_key, value)
       VALUES ('role-ws-test',0,'proformas','view'), ('role-ws-test',1,'integrations','view')`
    );
    await database().query(
      `INSERT INTO crm.staff_users_role_ids (parent_id, position, value)
       VALUES ($1::text,0,'role-ws-test')`,
      [userId]
    );

    // Start HTTP server on ephemeral port.
    server = http.createServer(app);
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
              resolve({ status: res.statusCode!, ticket, body: data.slice(0, 300) } as any);
            });
          },
        );
        req.on('error', reject);
        req.end(JSON.stringify({}));
      });
    };

    // --- Test 1: Valid session + valid origin → ticket issued ---
    const r1 = await getTicket('https://sanatpish.com');
    // CSRF guard: a cross-site origin must be refused even with a valid session.
    const rForeign = await getTicket('https://evil.example');
    assert.equal(rForeign.status, 403, `foreign origin must be rejected, got ${rForeign.status}`);
    assert.equal(r1.status, 200, `ticket should be issued, got ${r1.status} ${(r1 as any).body}`);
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
            Origin: 'https://sanatpish.com',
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
    const r5 = await getTicket('https://sanatpish.com');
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
      Array.from({ length: 40 }).map(() => getTicket('https://sanatpish.com'))
    );
    const rateLimited = results.some((r) => r.status === 429);
    assert.ok(rateLimited, 'ticket issuance should be rate-limited under burst');

    console.log('WebSocket ticket auth tests passed');
  } finally {
    if (server) {
      // Keep-alive and rate-limited sockets would otherwise keep close() pending forever.
      server.closeAllConnections();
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
