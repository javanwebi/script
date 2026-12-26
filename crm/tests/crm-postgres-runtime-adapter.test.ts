import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { CrmDatabase } from '../server/db.ts';
import { crmRepo, installCrmRepositoryAdapter } from '../server/db.ts';
import { createPostgresCrmRuntime, CrmPostgresWriteConflict } from '../server/postgresRuntime.ts';

function makeRepository() {
  let state = {
    meta: { schemaVersion: '3.0.0', storageEngine: 'postgresql', supabaseCompatible: true, updatedAt: 'initial' },
    contacts: [{ id: 'contact-1', name: 'Original' }],
  } as unknown as CrmDatabase;
  let revision = 1;
  const webhookStatuses = new Map<string, 'processing' | 'processed' | 'failed'>();

  const repository = {
    async readVersioned() {
      return { snapshot: structuredClone(state), revision: String(revision) };
    },
    async update<T>(
      _roots: readonly (keyof CrmDatabase)[],
      mutator: (db: CrmDatabase) => T | readonly import('../server/db.ts').OutboxEvent[],
      options: { completeWebhookEventIds?: readonly string[]; outboxEvents?: readonly import('../server/db.ts').OutboxEvent[] } = {},
    ): Promise<T> {
      const next = structuredClone(state);
      const result = mutator(next);
      for (const eventId of options.completeWebhookEventIds || []) {
        if (webhookStatuses.get(eventId) !== 'processing') throw new Error('claim lost');
      }
      state = next;
      for (const eventId of options.completeWebhookEventIds || []) webhookStatuses.set(eventId, 'processed');
      if (_roots.length || options.completeWebhookEventIds?.length || options.outboxEvents?.length) revision += 1;
      return result as T;
    },
    async claimWebhookEventId(eventId: string): Promise<'claimed' | 'processed' | 'processing'> {
      const current = webhookStatuses.get(eventId);
      if (current === 'processed') return 'processed';
      if (current === 'processing') return 'processing';
      webhookStatuses.set(eventId, 'processing');
      revision += 1;
      return 'claimed';
    },
    async failWebhookEventIds(eventIds: readonly string[]) {
      for (const eventId of eventIds) {
        if (webhookStatuses.get(eventId) === 'processing') webhookStatuses.set(eventId, 'failed');
      }
      revision += 1;
    },
    async createBackup() {
      return { fileName: 'crm-test.dump', sizeBytes: 10, createdAt: new Date().toISOString() };
    },
    async listBackups() {
      return [];
    },
    async restoreBackup() {
      throw new Error('restore disabled in test');
    },
    getState() {
      return state;
    },
    replaceState(next: CrmDatabase) {
      state = structuredClone(next);
      revision += 1;
    },
    setWebhookStatus(eventId: string, status: 'processing' | 'processed' | 'failed') {
      webhookStatuses.set(eventId, status);
    },
  };
  return repository;
}

test('runtime retries aborted serialization transactions without repeating the domain operation', async () => {
  const repository = makeRepository();
  const originalUpdate = repository.update.bind(repository);
  let attempts = 0;
  let operations = 0;
  repository.update = async (...args: Parameters<typeof repository.update>) => {
    attempts++;
    if (attempts === 1) throw Object.assign(new Error('serialization failure'), { code: '40001' });
    return originalUpdate(...args);
  };
  const runtime = createPostgresCrmRuntime(repository);
  const restore = installCrmRepositoryAdapter(runtime.adapter);
  try {
    await runtime.runWithSnapshot(() => {
      operations++;
      crmRepo.update((db) => { db.contacts[0].name = 'Persisted'; });
    });
    assert.equal(attempts, 2);
    assert.equal(operations, 1);
    assert.equal(repository.getState().contacts[0].name, 'Persisted');
  } finally {
    restore();
  }
});

test('runtime does not retry an ambiguous connection failure', async () => {
  const repository = makeRepository();
  let attempts = 0;
  repository.update = async () => {
    attempts++;
    throw Object.assign(new Error('connection lost'), { code: '08006' });
  };
  const runtime = createPostgresCrmRuntime(repository);
  const restore = installCrmRepositoryAdapter(runtime.adapter);
  try {
    await assert.rejects(runtime.runWithSnapshot(() => {
      crmRepo.update((db) => { db.contacts[0].name = 'Persisted'; });
    }), /connection lost/);
    assert.equal(attempts, 1);
    assert.equal(repository.getState().contacts[0].name, 'Original');
  } finally {
    restore();
  }
});

test('PostgreSQL runtime commits legacy synchronous CRM mutations and forbids access outside a transaction', async () => {
  const repository = makeRepository();
  const runtime = createPostgresCrmRuntime(repository);
  const restore = installCrmRepositoryAdapter(runtime.adapter);
  try {
    assert.throws(() => crmRepo.read(), /CRM_POSTGRES_REQUEST_CONTEXT_REQUIRED/);
    await runtime.runWithSnapshot(() => {
      assert.equal(crmRepo.read().contacts[0].name, 'Original');
      crmRepo.update((db) => {
        db.contacts[0].name = 'Persisted';
      });
    });
    assert.equal(repository.getState().contacts[0].name, 'Persisted');

    await runtime.runWithSnapshot(() => {
      assert.equal(crmRepo.read().contacts[0].name, 'Persisted');
    });
  } finally {
    restore();
  }
});

test('PostgreSQL runtime rolls back a failed mutator and rejects stale writes instead of overwriting newer data', async () => {
  const repository = makeRepository();
  const runtime = createPostgresCrmRuntime(repository);
  const restore = installCrmRepositoryAdapter(runtime.adapter);
  try {
    await assert.rejects(
      runtime.runWithSnapshot(() => {
        crmRepo.update((db) => {
          db.contacts[0].name = 'Must roll back';
          throw new Error('mutator failed');
        });
      }),
      /mutator failed/,
    );
    assert.equal(repository.getState().contacts[0].name, 'Original');

    await assert.rejects(
      runtime.runWithSnapshot(() => {
        crmRepo.update((db) => {
          db.contacts[0].name = 'Local stale edit';
        });
        const newer = structuredClone(repository.getState());
        newer.contacts[0].name = 'Newer database value';
        repository.replaceState(newer);
      }),
      CrmPostgresWriteConflict,
    );
    assert.equal(repository.getState().contacts[0].name, 'Newer database value');
  } finally {
    restore();
  }
});

test('PostgreSQL HTTP middleware waits for the database commit before returning success', async () => {
  const repository = makeRepository();
  const runtime = createPostgresCrmRuntime(repository);
  const restore = installCrmRepositoryAdapter(runtime.adapter);
  const app = express();
  app.use(express.json());
  app.use(runtime.middleware);
  app.post('/api/crm/test-write', (req, res) => {
    crmRepo.update((db) => {
      db.contacts[0].name = String(req.body?.name || 'Updated');
    });
    res.json({ ok: true });
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address() as AddressInfo;
  try {
    const response = await fetch('http://127.0.0.1:' + address.port + '/api/crm/test-write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Committed before response' }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(repository.getState().contacts[0].name, 'Committed before response');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    restore();
  }
});

test('only adopted GET auth status and me bypass the full snapshot, without bypassing downstream guards', async () => {
  const previousSchema = process.env.DATABASE_SCHEMA;
  const previousApproval = process.env.CRM_SHARED_DATABASE_APPROVED;
  process.env.DATABASE_SCHEMA = 'adopted';
  process.env.CRM_SHARED_DATABASE_APPROVED = '1';
  const repository = makeRepository();
  let reads = 0;
  const readVersioned = repository.readVersioned.bind(repository);
  repository.readVersioned = async () => { reads++; return readVersioned(); };
  const runtime = createPostgresCrmRuntime(repository);
  const app = express();
  app.use(runtime.middleware);
  app.get('/api/crm/auth/status', (_req, res) => res.json({ ok: true }));
  app.get('/api/crm/auth/me', (_req, res) => res.status(401).json({ ok: false }));
  app.post('/api/crm/auth/status', (_req, res) => res.json({ ok: true }));
  app.get('/api/crm/modules/inquiries', (_req, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.equal((await fetch(base + '/api/crm/auth/status')).status, 200);
    assert.equal((await fetch(base + '/api/crm/auth/me')).status, 401);
    assert.equal(reads, 0);
    assert.equal((await fetch(base + '/api/crm/auth/status', { method: 'POST' })).status, 200);
    assert.equal(reads, 1);
    runtime.invalidate();
    assert.equal((await fetch(base + '/api/crm/modules/inquiries')).status, 200);
    assert.equal(reads, 2);
    process.env.DATABASE_SCHEMA = 'crm';
    runtime.invalidate();
    assert.equal((await fetch(base + '/api/crm/auth/status')).status, 200);
    assert.equal(reads, 3);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (previousSchema === undefined) delete process.env.DATABASE_SCHEMA; else process.env.DATABASE_SCHEMA = previousSchema;
    if (previousApproval === undefined) delete process.env.CRM_SHARED_DATABASE_APPROVED; else process.env.CRM_SHARED_DATABASE_APPROVED = previousApproval;
  }
});

test('PostgreSQL runtime discards staged mutations when the enclosing operation later throws', async () => {
  const repository = makeRepository();
  const runtime = createPostgresCrmRuntime(repository);
  await assert.rejects(runtime.runWithSnapshot(async () => {
    runtime.adapter.update(db => { db.contacts[0].name = 'Uncommitted'; });
    await Promise.resolve();
    throw new Error('operation failed after mutation');
  }), /operation failed after mutation/);
  assert.equal(repository.getState().contacts[0].name, 'Original');
  await runtime.runWithSnapshot(() => {
    assert.equal(runtime.adapter.read().contacts[0].name, 'Original');
  });
});

test('PostgreSQL HTTP middleware discards mutations for 400 and 500 responses', async () => {
  const repository = makeRepository();
  const runtime = createPostgresCrmRuntime(repository);
  const app = express();
  app.use(runtime.middleware);
  app.post('/api/crm/rejected/:status', (req, res) => {
    runtime.adapter.update(db => { db.contacts[0].name = 'Must not persist'; });
    res.status(Number(req.params.status)).json({ ok: false });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address() as AddressInfo;
    for (const status of [400, 500]) {
      const response = await fetch('http://127.0.0.1:' + address.port + '/api/crm/rejected/' + status, { method: 'POST' });
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), { ok: false });
      assert.equal(repository.getState().contacts[0].name, 'Original');
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('PostgreSQL webhook claims complete only with successful writes and are released after failed responses', async () => {
  const repository = makeRepository();
  const runtime = createPostgresCrmRuntime(repository);
  const app = express();
  app.use(runtime.middleware);
  app.post('/api/webhook/success', async (_req, res) => {
    assert.equal(await runtime.claimWebhookEventId('event-success'), 'claimed');
    res.json({ ok: true });
  });
  app.post('/api/webhook/duplicate', async (_req, res) => {
    res.json({ claimed: await runtime.claimWebhookEventId('event-success') });
  });
  app.post('/api/webhook/failure', async (_req, res) => {
    assert.equal(await runtime.claimWebhookEventId('event-failure'), 'claimed');
    res.status(500).json({ ok: false });
  });
  app.post('/api/webhook/retry', async (_req, res) => {
    res.json({ claimed: await runtime.claimWebhookEventId('event-failure') });
  });
  repository.setWebhookStatus('event-in-progress', 'processing');
  app.post('/api/webhook/in-progress', async (_req, res) => {
    res.json({ claimed: await runtime.claimWebhookEventId('event-in-progress') });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address() as AddressInfo;
    const success = await fetch('http://127.0.0.1:' + address.port + '/api/webhook/success', { method: 'POST' });
    assert.equal(success.status, 200);
    assert.deepEqual(await success.json(), { ok: true });
    const duplicate = await fetch('http://127.0.0.1:' + address.port + '/api/webhook/duplicate', { method: 'POST' });
    assert.deepEqual(await duplicate.json(), { claimed: 'processed' });

    const failure = await fetch('http://127.0.0.1:' + address.port + '/api/webhook/failure', { method: 'POST' });
    assert.equal(failure.status, 500);
    assert.deepEqual(await failure.json(), { ok: false });
    const retry = await fetch('http://127.0.0.1:' + address.port + '/api/webhook/retry', { method: 'POST' });
    assert.deepEqual(await retry.json(), { claimed: 'claimed' });
    const inProgress = await fetch('http://127.0.0.1:' + address.port + '/api/webhook/in-progress', { method: 'POST' });
    assert.deepEqual(await inProgress.json(), { claimed: 'processing' });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
