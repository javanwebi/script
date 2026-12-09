import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { database, closeDatabase, transaction } from '../../server/db/connection.ts';
import { buildInitialDatabase } from '../server/db.ts';
import { buildRelationalRows, CRM_RUNTIME_MANAGED_TABLES, parseRelationalMapping } from '../database/relational-mapper.ts';
import { loadRelationalSnapshot, loadRelationalTableMetadata } from '../database/relational-snapshot.ts';
import { insertPlannedRows, verifyImportedBusinessData } from '../database/import-json-to-postgres.ts';

test('full CRM source snapshot imports and round-trips across every normalized PostgreSQL table', async () => {
  const url = new URL(process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL || 'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/sanatpish_crm_roundtrip_ci');
  process.env.DATABASE_URL = url.toString();
  process.env.DATA_BACKEND = 'postgres';
  process.env.DATABASE_SCHEMA = 'adopted';
  process.env.DATABASE_ENV = 'test';
  process.env.DATABASE_SSL = 'disable';
  process.env.CRM_PREVIEW_MODE = '0';

  try {
    const source = buildInitialDatabase();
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

    const root = process.cwd();
    const mappingPath = path.join(root, 'crm', 'docs', 'POSTGRESQL_FIELD_MAPPING.md');
    const rules = parseRelationalMapping(await fs.readFile(mappingPath, 'utf8'));
    const tables = await loadRelationalTableMetadata(database());
    const planned = buildRelationalRows(source, rules, tables);
    assert.equal(planned.orderedTables.length, 131);
    assert.equal(CRM_RUNTIME_MANAGED_TABLES.size, 3);
    assert.equal(planned.orderedTables.length + CRM_RUNTIME_MANAGED_TABLES.size, 134);
    assert.equal(tables.size, 134);
    const classifiedTables = new Set([...planned.orderedTables, ...CRM_RUNTIME_MANAGED_TABLES]);
    assert.deepEqual([...tables.keys()].filter(table => !classifiedTables.has(table)), []);
    const runtimeManagedRows: Record<string, number> = {};
    for (const table of CRM_RUNTIME_MANAGED_TABLES) {
      runtimeManagedRows[table] = Number((await database().query('select count(*)::int as n from crm."' + table + '"')).rows[0]?.n || 0);
      assert.equal(runtimeManagedRows[table], 0);
    }

    await transaction(async (client) => {
      await insertPlannedRows(client, planned.rows, tables);
      await verifyImportedBusinessData(client, source, planned.counts, rules, tables, mappingPath, runtimeManagedRows);
    });

    const reloaded = await loadRelationalSnapshot(database(), { mappingPath });
    assert.equal(reloaded.orderedSpecs.length + CRM_RUNTIME_MANAGED_TABLES.size, 134);
    assert.equal(reloaded.snapshot.contacts.length, source.contacts.length);
    assert.equal(reloaded.snapshot.priceLists.length, source.priceLists.length);
    assert.equal(reloaded.snapshot.priceListItems.length, source.priceListItems.length);
    assert.deepEqual(reloaded.snapshot.processedWebhookEventIds, source.processedWebhookEventIds);
  } finally {
    await closeDatabase().catch(() => undefined);
  }
});
