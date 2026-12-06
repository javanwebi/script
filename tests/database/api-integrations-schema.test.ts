import test from 'node:test';
import assert from 'node:assert/strict';
import { adoptedDatabase } from './adopted.fixture';

test('private API integration tables are additive, isolated and support revocable client tokens', async () => {
  const db = await adoptedDatabase();
  try {
    const tables = (await db.query<{ relname: string; relrowsecurity: boolean }>(`
      select c.relname,c.relrowsecurity
        from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='app_private'
         and c.relname in ('api_integration_clients','api_integration_tokens','api_integration_events')
       order by c.relname
    `)).rows;
    assert.deepEqual(tables.map(row => row.relname), [
      'api_integration_clients',
      'api_integration_events',
      'api_integration_tokens',
    ]);
    assert.ok(tables.every(row => row.relrowsecurity), 'all private API tables must have RLS enabled');

    const clientColumns = (await db.query<{ column_name: string }>(`
      select column_name from information_schema.columns
       where table_schema='app_private' and table_name='api_integration_clients'
    `)).rows.map(row => row.column_name);
    for (const column of ['client_id','secret_salt','secret_hash','scopes','allowed_ips','is_active','expires_at'])
      assert.ok(clientColumns.includes(column), 'missing API client column: ' + column);

    const client = (await db.query<{ id: string }>(`
      insert into app_private.api_integration_clients
        (client_id,name,secret_salt,secret_hash,scopes)
      values ('spc_fixture_001','Fixture integration','fixture-salt','fixture-hash',array['integration:health:read'])
      returning id
    `)).rows[0];
    assert.ok(client.id);

    await db.query(`
      insert into app_private.api_integration_tokens(client_pk,token_hash,scopes,expires_at)
      values ($1,$2,array['integration:health:read'],now()+interval '15 minutes')
    `, [client.id, 'a'.repeat(64)]);

    const tokenCount = Number((await db.query<{ count: string }>(
      'select count(*)::text as count from app_private.api_integration_tokens where client_pk=$1',
      [client.id]
    )).rows[0].count);
    assert.equal(tokenCount, 1);

    await db.query('update app_private.api_integration_tokens set revoked_at=now() where client_pk=$1', [client.id]);
    const revokedCount = Number((await db.query<{ count: string }>(
      'select count(*)::text as count from app_private.api_integration_tokens where client_pk=$1 and revoked_at is not null',
      [client.id]
    )).rows[0].count);
    assert.equal(revokedCount, 1);

    await db.exec('set role authenticated');
    await assert.rejects(db.query('select * from app_private.api_integration_clients'));
    await assert.rejects(db.query('select * from app_private.api_integration_tokens'));
    await assert.rejects(db.query('select * from app_private.api_integration_events'));
    await db.exec('reset role');
  } finally {
    await db.close();
  }
});
