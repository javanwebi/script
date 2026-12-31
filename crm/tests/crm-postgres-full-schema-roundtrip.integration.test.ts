import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { database, closeDatabase, transaction } from '../../server/db/connection.ts';
import { buildInitialDatabase, crmRepo, installCrmRepositoryAdapter } from '../server/db.ts';
import { hashPassword, hashSecret } from '../server/security.ts';
import { PostgresCrmRepository } from '../server/postgresRepository.ts';
import { createPostgresCrmRuntime } from '../server/postgresRuntime.ts';
import { buildRelationalRows, CRM_DATABASE_NATIVE_TABLES, CRM_RUNTIME_MANAGED_TABLES, parseRelationalMapping } from '../database/relational-mapper.ts';
import { loadRelationalSnapshot, loadRelationalTableMetadata, invalidateRelationalTableMetadata } from '../database/relational-snapshot.ts';
import { insertPlannedRows, verifyImportedBusinessData } from '../database/import-json-to-postgres.ts';

test('full CRM source snapshot imports and round-trips across every normalized PostgreSQL table', async () => {
  const url = new URL(process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL || 'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.ok(['/sanatpish_crm', '/sanatpish_crm_roundtrip'].includes(url.pathname), 'round-trip tests must use an explicitly isolated CRM database');
  process.env.DATABASE_URL = url.toString();
  process.env.DATA_BACKEND = 'postgres';
  process.env.DATABASE_SCHEMA = 'crm';
  process.env.DATABASE_ENV = 'test';
  process.env.DATABASE_SSL = 'disable';
  process.env.CRM_PREVIEW_MODE = '0';

  try {
    const source = buildInitialDatabase();
    const now = new Date().toISOString();
    const role = source.roles[0];
    const staffId = 'ci-postgres-staff';
    source.users.push({
      id: staffId,
      fullName: 'PostgreSQL CI Staff',
      username: 'ci-postgres-staff',
      email: 'ci-staff@example.invalid',
      roleIds: [role.id],
      permissionOverrides: {},
      dataScope: role.defaultDataScope,
      commercialLimits: structuredClone(role.defaultCommercialLimits),
      passwordHash: hashPassword('ci-only-never-used'),
      isActive: true,
      isPrimaryAdmin: false,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
    source.userSessions.push({
      id: 'ci-postgres-session',
      userId: staffId,
      tokenHash: hashSecret('ci-only-never-used-token'),
      createdAt: now,
      lastActiveAt: now,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    assert.equal(source.contacts.some((row) => row.id.startsWith('preview-customer-')), false);
    assert.equal(source.priceListItems.some((row) => row.id.startsWith('preview-sku-')), false);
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

    await database().query(
      "INSERT INTO crm.schema_metadata(id,schema_version,storage_engine,supabase_compatible,updated_at,admin_claimed) VALUES(1,'3.0.0','postgresql',true,now()::text,false) ON CONFLICT(id) DO NOTHING"
    );
    // The foundation migration creates the other runtime-managed tables, while
    // the durable real-time outbox is an additive migration. Apply both before
    // asserting the complete 135-table runtime schema.
    await database().query(await fs.readFile(path.join(process.cwd(), 'crm', 'database', 'migrations', '010_crm_event_outbox_realtime.sql'), 'utf8'));
    await database().query(await fs.readFile(path.join(process.cwd(), 'crm', 'database', 'migrations', '011_crm_event_outbox_notify_trigger.sql'), 'utf8'));

    const root = process.cwd();
    const mappingPath = path.join(root, 'crm', 'docs', 'POSTGRESQL_FIELD_MAPPING.md');
    const rules = parseRelationalMapping(await fs.readFile(mappingPath, 'utf8'));
    // Production has a customer document ledger view which aggregates line
    // items, not a persistent JSON business column. Reproduce that exact shape.
    await database().query("CREATE VIEW crm.customer_sepidar_document_ledger_v1 AS SELECT 'fixture-doc'::text AS document_id, jsonb_build_array(jsonb_build_object('quantity', 1)) AS items");
    invalidateRelationalTableMetadata();
    const tables = await loadRelationalTableMetadata(database());
    assert.equal(tables.has('customer_sepidar_document_ledger_v1'), false);
    assert.deepEqual((await database().query('SELECT items FROM crm.customer_sepidar_document_ledger_v1')).rows[0].items, [{ quantity: 1 }]);
    const planned = buildRelationalRows(source, rules, tables);
    assert.equal(planned.orderedTables.length, 131);
    assert.equal(CRM_RUNTIME_MANAGED_TABLES.size, 4);
    assert.equal(planned.orderedTables.length + CRM_RUNTIME_MANAGED_TABLES.size, 135);
    // Every schema table must be explicitly classified: mapped, runtime-managed, or database-native.
    const classifiedTables = new Set([...planned.orderedTables, ...CRM_RUNTIME_MANAGED_TABLES, ...CRM_DATABASE_NATIVE_TABLES]);
    assert.deepEqual([...tables.keys()].filter(table => !classifiedTables.has(table)), []);
    // Native classification includes read-only views (not base tables); the loader counts base tables only.
    const nativeViews = new Set(['sepidyar_v1_sales_documents_active']);
    assert.equal(tables.size, 135 + CRM_DATABASE_NATIVE_TABLES.size - nativeViews.size);
    const runtimeManagedRows: Record<string, number> = {};
    for (const table of CRM_RUNTIME_MANAGED_TABLES) {
      // Earlier integration tests (website intake, outbox, realtime) may have written durable
      // runtime rows into this shared disposable database. Capture the baseline; the import
      // must preserve it rather than require empty tables.
      runtimeManagedRows[table] = Number((await database().query('select count(*)::int as n from crm."' + table + '"')).rows[0]?.n || 0);
    }

    await transaction(async (client) => {
      await insertPlannedRows(client, planned.rows, tables);
      await verifyImportedBusinessData(client, source, planned.counts, rules, tables, mappingPath, runtimeManagedRows);
    });

    const reloaded = await loadRelationalSnapshot(database(), { mappingPath });
    // The guard must still reject persistent JSON storage, not merely ignore
    // any column with the same name as a read-only projection.
    await database().query('CREATE TABLE crm.ci_invalid_json_storage (id int PRIMARY KEY, items jsonb)');
    invalidateRelationalTableMetadata();
    try {
      await assert.rejects(loadRelationalSnapshot(database(), { mappingPath }), /ci_invalid_json_storage\.items/);
    } finally {
      await database().query('DROP TABLE crm.ci_invalid_json_storage');
      invalidateRelationalTableMetadata();
    }

    let scopedSelects = 0;
    const scoped = await loadRelationalSnapshot({ query: async (sql, values) => {
      if (/^SELECT \* FROM crm\./i.test(sql)) scopedSelects++;
      return database().query(sql, values);
    } }, { mappingPath, roots: ['users', 'meta'] });
    assert.deepEqual(scoped.snapshot.users, reloaded.snapshot.users);
    assert.equal(scoped.snapshot.priceListItems.length, 0);
    assert.ok(scopedSelects < reloaded.orderedSpecs.length / 2, 'root replacement must not read unrelated CRM tables');
    assert.equal(await new PostgresCrmRepository().readRevision(), reloaded.revision);
    assert.equal(reloaded.orderedSpecs.length + CRM_RUNTIME_MANAGED_TABLES.size, 135);
    // Contact rows are normalized from the complete relational plan; use its
    // authoritative count rather than the legacy root-array length.
    assert.equal(reloaded.snapshot.contacts.length, planned.counts.contacts);
    assert.deepEqual(reloaded.snapshot.users, source.users);
    assert.deepEqual(reloaded.snapshot.userSessions, source.userSessions);
    assert.match(reloaded.snapshot.users[0].passwordHash, /^scrypt\$/);
    assert.equal(reloaded.snapshot.users[0].passwordHash.includes('ci-only-never-used'), false);
    assert.equal(reloaded.snapshot.priceLists.length, source.priceLists.length);
    assert.equal(reloaded.snapshot.priceListItems.length, source.priceListItems.length);
    assert.deepEqual(reloaded.snapshot.processedWebhookEventIds, source.processedWebhookEventIds);

    // Verify real PostgreSQL webhook claim states and retry semantics.
    const repository = new PostgresCrmRepository({ mappingPath });
    const eventId = 'crm-roundtrip-webhook-event';
    assert.equal(await repository.claimWebhookEventId(eventId), 'claimed');
    assert.equal(await repository.claimWebhookEventId(eventId), 'processing');
    await repository.failWebhookEventIds([eventId], 'integration test retry');
    assert.equal(await repository.claimWebhookEventId(eventId), 'claimed');
    await repository.update([], () => undefined, { completeWebhookEventIds: [eventId] });
    assert.equal(await repository.claimWebhookEventId(eventId), 'processed');

    // Exercise the actual request-scoped adapter against the complete CRM schema.
    const runtime = createPostgresCrmRuntime(repository);
    const restoreAdapter = installCrmRepositoryAdapter(runtime.adapter);
    const originalCompanyName = (await loadRelationalSnapshot(database(), { mappingPath })).snapshot.systemSettings.companyName;
    const app = express();
    app.use(express.json());
    app.use(runtime.middleware);
    app.patch('/api/crm/runtime-test', (req, res) => {
      crmRepo.update((db) => {
        db.systemSettings.companyName = String(req.body.companyName);
        db.users[0].jobTitle = String(req.body.staffJobTitle);
      });
      res.json({ ok: true });
    });
    app.post('/api/crm/runtime-test-failure', (_req, res) => {
      crmRepo.update((db) => { db.systemSettings.companyName = 'MUST_ROLL_BACK'; });
      res.status(500).json({ ok: false });
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address() as AddressInfo;
    try {
      const success = await fetch('http://127.0.0.1:' + address.port + '/api/crm/runtime-test', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyName: 'CRM PostgreSQL Runtime Test', staffJobTitle: 'Persistent Staff Edit' }),
      });
      assert.equal(success.status, 200);
      assert.deepEqual(await success.json(), { ok: true });
      let afterWrite = await loadRelationalSnapshot(database(), { mappingPath });
      assert.equal(afterWrite.snapshot.systemSettings.companyName, 'CRM PostgreSQL Runtime Test');
      assert.equal(afterWrite.snapshot.users[0].jobTitle, 'Persistent Staff Edit');

      const failure = await fetch('http://127.0.0.1:' + address.port + '/api/crm/runtime-test-failure', { method: 'POST' });
      assert.equal(failure.status, 500);
      assert.deepEqual(await failure.json(), { ok: false });
      afterWrite = await loadRelationalSnapshot(database(), { mappingPath });
      assert.equal(afterWrite.snapshot.systemSettings.companyName, 'CRM PostgreSQL Runtime Test');

      await repository.update(['systemSettings'], (db) => {
        db.systemSettings.companyName = originalCompanyName;
      });
    } finally {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      restoreAdapter();
    }
  } finally {
    await closeDatabase().catch(() => undefined);
  }
});
