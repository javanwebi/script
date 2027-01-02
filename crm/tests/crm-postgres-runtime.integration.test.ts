import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { database, closeDatabase } from '../../server/db/connection.ts';
import { PostgresCrmRepository } from '../server/postgresRepository.ts';

test('PostgreSQL CRM commits scoped mutations, preserves child identity and rolls back failures', async () => {
  const url = new URL(process.env.CRM_RUNTIME_TEST_DATABASE_URL || 'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1','localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/sanatpish_crm_runtime_ci');
  process.env.DATABASE_URL = url.toString();
  process.env.DATA_BACKEND = 'postgres';
  process.env.DATABASE_SCHEMA = 'crm';
  process.env.DATABASE_ENV = 'test';
  process.env.DATABASE_SSL = 'disable';
  process.env.CRM_PREVIEW_MODE = '0';

  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'crm-runtime-test-'));
  const mappingPath = path.join(directory, 'map.md');
  await fs.writeFile(mappingPath, [
    '- meta.schemaVersion -> schema_metadata.schema_version',
    '- meta.storageEngine -> schema_metadata.storage_engine',
    '- meta.supabaseCompatible -> schema_metadata.supabase_compatible',
    '- meta.updatedAt -> schema_metadata.updated_at',
    '- meta.adminClaimed -> schema_metadata.admin_claimed',
    '- contacts[].name -> contacts.name',
    '- contacts[].categories -> contacts_categories',
    '- deals[].title -> deals.title',
    '- processedWebhookEventIds -> webhook_inbox.id',
  ].join('\n'));
  try {
    await database().query(
      "CREATE SCHEMA crm; " +
      "CREATE TABLE crm.schema_metadata(id smallint PRIMARY KEY, schema_version text NOT NULL, storage_engine text NOT NULL, supabase_compatible boolean NOT NULL, updated_at text NOT NULL, admin_claimed boolean); " +
      "CREATE TABLE crm.contacts(id text PRIMARY KEY, position int NOT NULL, name text NOT NULL); " +
      "CREATE TABLE crm.contacts_categories(row_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, parent_id text NOT NULL REFERENCES crm.contacts(id), position int NOT NULL, value text NOT NULL, UNIQUE(parent_id,position)); " +
      "CREATE TABLE crm.deals(id text PRIMARY KEY, position int NOT NULL, title text NOT NULL); " +
      "CREATE TABLE crm.webhook_inbox(id text PRIMARY KEY, position int NOT NULL, status text NOT NULL); " +
      "INSERT INTO crm.schema_metadata VALUES(1,'3.0.0','postgresql',true,'initial',false); " +
      "INSERT INTO crm.contacts VALUES('z',0,'Z'),('a',1,'A'),('empty',2,'Empty'); " +
      "INSERT INTO crm.contacts_categories(parent_id,position,value) VALUES('a',0,'food'),('z',0,'textile'); " +
      "INSERT INTO crm.deals VALUES('d',0,'Original'); " +
      "INSERT INTO crm.webhook_inbox VALUES('done',0,'processed'),('pending',1,'received');"
    );
    // Adopted mode shares the database with website tables, not a separate database.
    await database().query("CREATE TABLE public.website_runtime_sentinel(id int PRIMARY KEY, label text NOT NULL); INSERT INTO public.website_runtime_sentinel VALUES(1,'unchanged')");
    process.env.DATABASE_SCHEMA = 'adopted';
    process.env.CRM_SHARED_DATABASE_APPROVED = '1';
    process.env.CRM_DATABASE_NAME = 'sanatpish_crm_runtime_ci';
    const repo = new PostgresCrmRepository({mappingPath});
    process.env.CRM_DATABASE_NAME = 'wrong_database';
    await assert.rejects(repo.read(), /CRM_DATABASE_IDENTITY_INVALID/);
    process.env.CRM_DATABASE_NAME = 'sanatpish_crm_runtime_ci';
    // An adopted production database without Supabase identity/session links is not deployable.
    await assert.rejects(repo.read(), /CRM_ADOPTED_AUTH_SCHEMA_MISMATCH/);
    await database().query(
      "CREATE TABLE crm.staff_users(id text PRIMARY KEY, position int NOT NULL, auth_user_id uuid NOT NULL UNIQUE); " +
      "CREATE TABLE crm.user_sessions(id text PRIMARY KEY, position int NOT NULL, auth_session_id uuid NOT NULL UNIQUE); " +
      "INSERT INTO crm.staff_users VALUES('staff-1',0,'b50bcdf1-20d3-4f2e-90e8-28ab3b2b1f1f'); " +
      "INSERT INTO crm.user_sessions VALUES('session-1',0,'004c1e19-6814-4628-b38c-1672dc246d67')"
    );
    const initial = await repo.read();
    assert.equal((initial.users[0] as any).authUserId,'b50bcdf1-20d3-4f2e-90e8-28ab3b2b1f1f');
    assert.equal((initial.userSessions[0] as any).authSessionId,'004c1e19-6814-4628-b38c-1672dc246d67');
    assert.equal(initial.users[0].passwordHash,undefined);
    assert.equal(initial.userSessions[0].tokenHash,undefined);
    const initialRevision = (await repo.readVersioned()).revision;
    assert.deepEqual(initial.contacts.map(c=>[c.id,c.categories]), [['z',['textile']],['a',['food']],['empty',[]]]);
    assert.deepEqual(initial.processedWebhookEventIds,['done']);
    await repo.update(['contacts'], d => {
      d.contacts[0].name='Changed';
      d.contacts[0].categories![0]='steel';
    });
    assert.notEqual((await repo.readVersioned()).revision, initialRevision);
    const children = await database().query('SELECT parent_id,value FROM crm.contacts_categories ORDER BY parent_id');
    assert.deepEqual(children.rows,[{parent_id:'a',value:'food'},{parent_id:'z',value:'steel'}]);
    assert.equal((await repo.read()).contacts[0].name,'Changed');
    assert.equal(((await repo.read()).users[0] as any).authUserId,'b50bcdf1-20d3-4f2e-90e8-28ab3b2b1f1f');
    await repo.update(['processedWebhookEventIds'], d => {
      d.processedWebhookEventIds.unshift('new-event');
    });
    assert.deepEqual((await repo.read()).processedWebhookEventIds,['new-event','done']);
    await assert.rejects(repo.update(['contacts'], d=>{
      d.contacts[0].name='Should not persist';
      d.deals[0].title='Outside scope';
    }), /outside declared scope/);
    await assert.rejects(repo.update(['contacts'], d=>{
      d.contacts[0].name='Should not persist';
      d.contacts[1].name=null as any;
    }));
    assert.equal((await repo.read()).contacts[0].name,'Changed');
    assert.equal((await repo.read()).deals[0].title,'Original');
    assert.equal((await database().query("SELECT status FROM crm.webhook_inbox WHERE id='pending'")).rows[0].status,'received');
    // Concurrent independent writers must serialize before taking their
    // SERIALIZABLE snapshots; neither writer may fail with a stale snapshot
    // after waiting on the CRM runtime write gate.
    await Promise.all([
      repo.update(['contacts'], d => {
        const row = d.contacts.find(c => c.id === 'z');
        assert.ok(row);
        row.name = 'Concurrent Z';
      }),
      repo.update(['contacts'], d => {
        const row = d.contacts.find(c => c.id === 'a');
        assert.ok(row);
        row.name = 'Concurrent A';
      }),
    ]);
    const concurrent = await repo.read();
    assert.equal(concurrent.contacts.find(c => c.id === 'z')?.name, 'Concurrent Z');
    assert.equal(concurrent.contacts.find(c => c.id === 'a')?.name, 'Concurrent A');

    // A callback exception must roll back and return a reusable, unlocked
    // pooled connection. A later successful write proves pool recovery.
    await assert.rejects(repo.update(['contacts'], () => {
      throw new Error('CRM_RUNTIME_CALLBACK_FAILURE_FIXTURE');
    }), /CRM_RUNTIME_CALLBACK_FAILURE_FIXTURE/);
    await repo.update(['contacts'], d => {
      const row = d.contacts.find(c => c.id === 'z');
      assert.ok(row);
      row.name = 'After callback rollback';
    });
    assert.equal((await repo.read()).contacts.find(c => c.id === 'z')?.name, 'After callback rollback');

    // If ROLLBACK itself fails, release(error) must destroy the connection so
    // the server releases its open transaction and session advisory lock.
    const pool = database() as any;
    const originalConnect = pool.connect.bind(pool);
    pool.connect = async (...args: any[]) => {
      const client = await originalConnect(...args);
      const query = client.query.bind(client);
      client.query = (sql: any, ...values: any[]) => {
        if (String(sql).trim().toUpperCase() === 'ROLLBACK')
          return Promise.reject(new Error('CRM_RUNTIME_ROLLBACK_FAILURE_FIXTURE'));
        return query(sql, ...values);
      };
      return client;
    };
    try {
      await assert.rejects(repo.update(['contacts'], () => {
        throw new Error('CRM_RUNTIME_CALLBACK_BEFORE_ROLLBACK_FIXTURE');
      }), /CRM_RUNTIME_CALLBACK_BEFORE_ROLLBACK_FIXTURE/);
    } finally {
      pool.connect = originalConnect;
    }
    await repo.update(['contacts'], d => {
      const row = d.contacts.find(c => c.id === 'z');
      assert.ok(row);
      row.name = 'After destroyed rollback connection';
    });
    assert.equal((await repo.read()).contacts.find(c => c.id === 'z')?.name, 'After destroyed rollback connection');

    // A false unlock result is treated as an uncertain pooled session: destroy
    // that connection, then prove a subsequent writer can acquire the same lock.
    pool.connect = async (...args: any[]) => {
      const client = await originalConnect(...args);
      const query = client.query.bind(client);
      client.query = (sql: any, ...values: any[]) => {
        if (String(sql).includes('pg_advisory_unlock'))
          return Promise.resolve({ rows: [{ unlocked: false }], rowCount: 1 });
        return query(sql, ...values);
      };
      return client;
    };
    try {
      await repo.update(['contacts'], d => {
        const row = d.contacts.find(c => c.id === 'a');
        assert.ok(row);
        row.name = 'Committed before false unlock';
      });
    } finally {
      pool.connect = originalConnect;
    }
    await repo.update(['contacts'], d => {
      const row = d.contacts.find(c => c.id === 'a');
      assert.ok(row);
      row.name = 'After destroyed false-unlock connection';
    });
    assert.equal((await repo.read()).contacts.find(c => c.id === 'a')?.name, 'After destroyed false-unlock connection');

    // A lock timeout is bounded and must not strand the connection or a
    // session advisory lock. Releasing the blocker allows the next writer.
    const blocker = await database().connect();
    const previousLockTimeout = process.env.CRM_RUNTIME_WRITE_LOCK_TIMEOUT_MS;
    try {
      await blocker.query("SELECT pg_advisory_lock(hashtextextended('sanatpish:crm_runtime_write',0))");
      process.env.CRM_RUNTIME_WRITE_LOCK_TIMEOUT_MS = '80';
      await assert.rejects(repo.update(['contacts'], d => {
        const row = d.contacts.find(c => c.id === 'a');
        assert.ok(row);
        row.name = 'Must not commit while lock is held';
      }), error => (error as Error & { code?: string }).code === 'CRM_RUNTIME_WRITE_LOCK_TIMEOUT');
    } finally {
      if (previousLockTimeout === undefined) delete process.env.CRM_RUNTIME_WRITE_LOCK_TIMEOUT_MS;
      else process.env.CRM_RUNTIME_WRITE_LOCK_TIMEOUT_MS = previousLockTimeout;
      await blocker.query("SELECT pg_advisory_unlock(hashtextextended('sanatpish:crm_runtime_write',0))");
      blocker.release();
    }
    await repo.update(['contacts'], d => {
      const row = d.contacts.find(c => c.id === 'a');
      assert.ok(row);
      row.name = 'After lock timeout';
    });
    assert.equal((await repo.read()).contacts.find(c => c.id === 'a')?.name, 'After lock timeout');

    await repo.update(['contacts'], d=>{
      d.contacts.push({id:'new',name:'New',categories:['industrial']} as any);
    });
    assert.equal((await repo.read()).contacts.at(-1)?.name,'New');
    await repo.update(['contacts'], d=>{d.contacts=d.contacts.filter(c=>c.id!=='new');});
    assert.equal((await repo.read()).contacts.length,3);
    assert.deepEqual((await database().query('SELECT * FROM public.website_runtime_sentinel')).rows,[{id:1,label:'unchanged'}]);
  } finally {
    await closeDatabase();
    await fs.rm(directory,{recursive:true,force:true});
  }
});
