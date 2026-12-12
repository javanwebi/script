import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import express from 'express';
import pg from 'pg';
import { adoptedDatabase } from './adopted.fixture';
import { closeDatabase } from '../../server/db/connection';
import { createAuthRouter } from '../../crm/server/auth';
import { crmAuthBase } from '../../crm/authPaths';
import { createWebsitePricePolicyRouter } from '../../crm/server/routes/websitePricePolicyRoutes';

test('CRM price settings authorize real HTTP requests and persist only manager-approved quote-only settings', async t => {
  const db = await adoptedDatabase();
  t.after(() => db.close());
  for (const migration of ['0001_crm_relational_foundation', '0005_crm_website_price_policy']) {
    await db.exec(await readFile('crm/database/migrations/' + migration + '.sql', 'utf8'));
  }
  const fixture = [
    { staff: 'manager', auth: '11111111-1111-4111-8111-111111111111', session: '33333333-3333-4333-8333-333333333333' },
    { staff: 'sales', auth: '22222222-2222-4222-8222-222222222222', session: '44444444-4444-4444-8444-444444444444' },
  ].map(user => ({ ...user, token: 'fixture.' + Buffer.from(JSON.stringify({
    sub: user.auth, session_id: user.session, exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString('base64url') + '.fixture' }));

  for (const user of fixture) {
    await db.query('INSERT INTO auth.users(id,email) VALUES ($1,$2)', [user.auth, user.staff + '@example.test']);
    await db.query(`INSERT INTO crm.staff_users (
      id,auth_user_id,full_name,username,email,data_scope,commercial_limits_max_discount_percent,
      commercial_limits_min_price_percent_of_base,commercial_limits_max_deal_amount,commercial_limits_can_approve_credit,
      commercial_limits_can_approve_payment,commercial_limits_can_issue_final_invoice,commercial_limits_can_view_financials,
      commercial_limits_can_view_cost_and_profit,is_active,is_primary_admin,created_at,updated_at,revision
    ) VALUES ($1,$2,$1,$1,$3,'own',0,100,0,false,false,false,false,false,true,$4,now()::text,now()::text,1)`,
      [user.staff, user.auth, user.staff + '@example.test', user.staff === 'manager']);
    await db.query(`INSERT INTO crm.user_sessions(id,user_id,auth_session_id,created_at,last_active_at,expires_at)
      VALUES($1,$1,$2,now()::text,now()::text,(now()+interval '1 hour')::text)`, [user.staff, user.session]);
  }
  await db.exec("INSERT INTO crm.staff_users_permission_overrides(parent_id,position,map_key,value) VALUES ('sales',0,'settings','edit')");
  await db.exec(`INSERT INTO crm.contacts(
      id,name,type,owner,payment_profile_cash_discount_percent,payment_profile_credit_limit,
      payment_profile_credit_used,payment_profile_credit_term_days,payment_profile_check_limit,payment_profile_check_max_days,
      payment_profile_active_checks_count,payment_profile_active_checks_amount,portal_account_enabled,portal_account_site_url,
      portal_account_username,portal_account_status,created_at_date,raw_date,updated_at)
    VALUES ('contact-fixture','Fixture customer','person','sales',0,0,0,0,0,0,0,0,false,'','','not_created','today','today','today')`);

  const sql = async (statement: string, values?: unknown[]) => {
    const result = await db.query(statement, values);
    return { ...result, rowCount: result.rows.length || result.affectedRows || 0 };
  };
  t.mock.method(pg.Pool.prototype, 'query', sql);
  t.mock.method(pg.Pool.prototype, 'connect', async () => ({ query: sql, release() {} }));
  const app = express();
  app.use(express.json());
  // Stub only the external identity provider. CRM session and role checks below
  // still run through the production middleware and relational fixtures.
  app.get('/auth/v1/user', (req, res) => {
    const user = fixture.find(item => req.get('authorization') === 'Bearer ' + item.token);
    if (!user) return res.status(401).json({ message: 'Unknown fixture session' });
    return res.json({ id: user.auth, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} });
  });
  app.use(createWebsitePricePolicyRouter());
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const origin = 'http://127.0.0.1:' + address.port;
  const settings = { DATA_BACKEND: 'postgres', DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/test',
    DATABASE_SSL: 'disable', APP_URL: origin, SUPABASE_URL: origin, SUPABASE_PUBLISHABLE_KEY: 'test-fixture',
    CRM_PREVIEW_MODE: '0' };
  const existing = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  app.use(createAuthRouter());
  t.after(async () => {
    await closeDatabase();
    for (const [key, value] of Object.entries(existing)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  async function request(user: typeof fixture[number] | null, path: string, expected: number, body?: object) {
    const response = await fetch(origin + '/api/crm/website-price-policy' + path, {
      method: body ? 'PUT' : 'GET',
      headers: { origin, ...(user ? { cookie: 'sp_access=' + user.token } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    if (user && expected !== 401) assert.equal(response.headers.get('cache-control'), 'private, no-store');
    return data.data;
  }

  assert.ok(crmAuthBase(false).startsWith('/api/crm/'));
  assert.equal(crmAuthBase(true), '/api/crm-preview/auth');
  const authStatus = await fetch(origin + crmAuthBase(false) + '/status');
  assert.equal(authStatus.status, 200);
  assert.equal((await authStatus.json()).requiresSetup, false);
  assert.equal((await fetch(origin + '/api/auth/status')).status, 404);
  assert.equal((await fetch(origin + crmAuthBase(true) + '/status')).status, 404);
  const [manager, sales] = fixture;
  const grade = { adjustmentBasisPoints: -500, active: true, expectedRevision: 0 };
  const assignment = { gradeCode: 'B', expectedRevision: 0 };
  await request(null, '', 401);
  await request(sales, '', 403);
  await request(sales, '/grades/B', 403, grade);
  await request(sales, '/customers/contact-fixture', 403, assignment);
  const initial = await request(manager, '', 200);
  assert.deepEqual(initial.grades, []);
  assert.equal(initial.effectiveMode, 'quote_only');
  await request(manager, '', 409, { requestedMode: 'display_price', expectedRevision: initial.revision });
  assert.equal((await request(manager, '', 200)).revision, initial.revision);
  const created = await request(manager, '/grades/B', 200, grade);
  assert.equal(created.adjustmentBasisPoints, -500);
  await request(manager, '/grades/B', 409, grade);
  const grades = (await request(manager, '', 200)).grades;
  assert.equal(grades[0].revision, 1);
  const assigned = await request(manager, '/customers/contact-fixture', 200, assignment);
  assert.equal(assigned.gradeCode, 'B');
  await request(manager, '/customers/contact-fixture', 409, assignment);
  const persisted = await request(manager, '/customers/contact-fixture', 200);
  assert.equal(persisted.gradeCode, 'B');
  const removed = await request(manager, '/customers/contact-fixture', 200, { gradeCode: null, expectedRevision: persisted.revision });
  assert.equal(removed.gradeCode, null);
  const updated = await request(manager, '/grades/B', 200, { ...grade, active: false, expectedRevision: created.revision });
  assert.equal(updated.active, false);
  await request(manager, '/customers/contact-fixture', 409, { ...assignment, expectedRevision: removed.revision });
  assert.equal((await request(manager, '/customers/contact-fixture', 200)).gradeCode, null);
  assert.equal((await request(manager, '', 200)).effectiveMode, 'quote_only');
});
