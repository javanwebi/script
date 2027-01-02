import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { ContactRecord, CrmDatabase } from '../server/db.ts';
import { crmRepo, installCrmRepositoryAdapter } from '../server/db.ts';
import { createPostgresCrmRuntime, CrmPostgresWriteConflict } from '../server/postgresRuntime.ts';

function makeContact(id: string, name: string, email?: string): ContactRecord {
  return {
    id, name, email, type: 'person', owner: 'runtime-test-owner', gradeCode: 'A',
    paymentProfile: { allowedMethods: ['cash'], defaultMethod: 'cash', cashDiscountPercent: 0, creditLimit: 0, creditUsed: 0, creditTermDays: 0, checkLimit: 0, checkMaxDays: 0, activeChecksCount: 0, activeChecksAmount: 0 },
    portalAccount: { enabled: false, siteUrl: '', username: '', status: 'not_created' },
    createdAtDate: '2027-01-02', rawDate: '2027-01-02', updatedAt: '2027-01-02',
  };
}
function makeRepository() {
  let state = {
    meta: { schemaVersion: '3.0.0', storageEngine: 'postgresql', supabaseCompatible: true, updatedAt: 'initial' },
    contacts: [{ id: 'contact-1', name: 'Original' }],
  } as unknown as CrmDatabase;
  let revision = 1;
  const webhookStatuses = new Map<string, 'processing' | 'processed' | 'failed'>();

  const repository = {
    async readRevision() { return String(revision); },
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

test('PostgreSQL runtime merges concurrent changes to separate CRM fields and preserves new records', async () => {
  const repository = makeRepository();
  const initial = structuredClone(repository.getState());
  initial.contacts.push(makeContact('contact-2', 'Second', 'second@example.com'));
  repository.replaceState(initial);
  const runtime = createPostgresCrmRuntime(repository);
  const restore = installCrmRepositoryAdapter(runtime.adapter);
  try {
    await runtime.runWithSnapshot(() => {
      crmRepo.update((db) => {
        db.contacts.find(contact => contact.id === 'contact-1')!.name = 'Local name';
        db.contacts.find(contact => contact.id === 'contact-2')!.name = 'Local second name';
      });
      const concurrent = structuredClone(repository.getState());
      concurrent.contacts.find(contact => contact.id === 'contact-1')!.email = 'external@example.com';
      concurrent.contacts.push(makeContact('contact-3', 'Concurrent insert'));
      repository.replaceState(concurrent);
    });
    const contacts = repository.getState().contacts;
    assert.equal(contacts.find(contact => contact.id === 'contact-1')?.name, 'Local name');
    assert.equal(contacts.find(contact => contact.id === 'contact-1')?.email, 'external@example.com');
    assert.equal(contacts.find(contact => contact.id === 'contact-2')?.name, 'Local second name');
    assert.equal(contacts.find(contact => contact.id === 'contact-3')?.name, 'Concurrent insert');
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


test('unchanged PostgreSQL revision does not reload the whole snapshot after cache TTL', async () => {
  const repository = makeRepository();
  const originalRead = repository.readVersioned.bind(repository);
  let fullReads = 0;
  repository.readVersioned = async () => { fullReads++; return originalRead(); };
  const runtime = createPostgresCrmRuntime(repository);
  await runtime.warm();
  assert.equal(fullReads, 1);
  await new Promise(resolve => setTimeout(resolve, 1050));
  await runtime.warm();
  assert.equal(fullReads, 1);
  const updated = structuredClone(repository.getState());
  updated.contacts[0].name = 'External committed change';
  repository.replaceState(updated);
  await new Promise(resolve => setTimeout(resolve, 1050));
  await runtime.runWithSnapshot(() => {
    assert.equal(runtime.adapter.read().contacts[0].name, 'External committed change');
  });
  assert.equal(fullReads, 2);
});
