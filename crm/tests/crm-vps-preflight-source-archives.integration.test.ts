import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

function extractQuery(source: string, variable: string): string {
  const start = source.indexOf(`report.${variable} = (await client.query(`);
  assert.ok(start >= 0, variable + ' query must exist');
  const quoteStart = source.indexOf('"', start);
  const quoteEnd = source.indexOf('"\n      )).rows;', quoteStart + 1);
  assert.ok(quoteStart > start && quoteEnd > quoteStart, variable + ' SQL string must be extractable');
  return source.slice(quoteStart + 1, quoteEnd);
}

test('VPS archive inventory SQL reports safe structure metadata without leaking archive values or record keys', async () => {
  const url = new URL(process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL || 'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/sanatpish_crm_roundtrip_ci');

  const source = await fs.readFile(path.resolve(process.cwd(), 'ops/crm-readonly-vps-preflight.sh'), 'utf8');
  const knownPathQuery = extractQuery(source, 'sourceArchiveOperationalCandidates');
  const unclassifiedQuery = extractQuery(source, 'sourceArchiveUnclassifiedMetadata');
  const pool = new Pool({ connectionString: url.toString(), ssl: false });

  try {
    await pool.query('CREATE SCHEMA IF NOT EXISTS app_private');
    await pool.query('DROP TABLE IF EXISTS app_private.source_archives');
    await pool.query(
      'CREATE TABLE app_private.source_archives (source_path text PRIMARY KEY, sha256 text NOT NULL, imported_at timestamptz NOT NULL, payload jsonb NOT NULL)'
    );
    const fixtures = [
      ['history/global/crm-snapshot.json', 'hash-known', {
        contacts: [{ id: 'secret-contact-id', name: 'SECRET CUSTOMER NAME' }],
        orders: [{ id: 'secret-order-id', total: 123 }],
      }],
      ['volume-images/catalog.json', 'hash-images', {
        images: [{ id: 'secret-image-id', path: 'private/image.png' }],
      }],
      ['history/scoped/private-tenant-scope-id-secret/events.json', 'hash-scoped', [
        { contactId: 'scoped-secret-contact-id', customerName: 'SCOPED SECRET CUSTOMER', phone: 'SCOPED SECRET PHONE', createdAt: '2026-12-01T00:00:00Z' },
      ]],
      ['legacy/export.json', 'hash-nested', {
        data: {
          contacts: [{ id: 'nested-secret-contact-id', phone: 'SECRET PHONE' }],
          orders: [{ id: 'nested-secret-order-id', total: 456 }],
        },
        'arbitrary-record-id-secret': { name: 'DO NOT EMIT THIS VALUE' },
      }],
      ['legacy/id-map.json', 'hash-id-map', {
        'customer-record-id-secret': { name: 'ANOTHER PRIVATE VALUE' },
      }],
      ['legacy/array.json', 'hash-array', [
        { id: 'array-record-id-secret', name: 'ARRAY PRIVATE VALUE' },
      ]],
    ];
    for (const [sourcePath, sha, payload] of fixtures) {
      await pool.query(
        'INSERT INTO app_private.source_archives(source_path,sha256,imported_at,payload) VALUES($1,$2,now(),$3::jsonb)',
        [sourcePath, sha, JSON.stringify(payload)]
      );
    }

    const known = await pool.query(knownPathQuery);
    const unclassified = await pool.query(unclassifiedQuery);
    assert.equal(known.rowCount, 2);
    assert.equal(unclassified.rowCount, 4);

    const global = known.rows.find((row: any) => row.source_group === 'history/global');
    assert.ok(global.recognized_top_level_keys.includes('contacts'));
    assert.ok(global.recognized_top_level_keys.includes('orders'));
    assert.equal(Number(global.top_level_key_count), 2);

    const scoped = unclassified.rows.find((row: any) => row.source_group === 'history/scoped');
    assert.ok(scoped.recognized_array_item_keys.includes('contactId'));
    assert.ok(scoped.recognized_array_item_keys.includes('customerName'));
    assert.ok(scoped.recognized_array_item_keys.includes('phone'));
    assert.equal(Number(scoped.first_array_item_key_count), 4);

    const nested = unclassified.rows.find((row: any) => row.source_group === 'other' && row.top_level_value_metadata?.data);
    assert.ok(nested.recognized_top_level_keys.includes('data'));
    assert.ok(nested.top_level_value_metadata.data.recognized_nested_keys.includes('contacts'));
    assert.equal(nested.top_level_value_metadata.data.nested_collection_metadata.contacts.item_count, 1);
    assert.equal(nested.top_level_value_metadata.data.nested_collection_metadata.orders.item_count, 1);

    const idMap = unclassified.rows.find((row: any) => row.source_group === 'other' && Number(row.top_level_key_count) === 1 && row.top_level_value_metadata === null);
    assert.equal(Number(idMap.top_level_key_count), 1);
    assert.equal(idMap.recognized_top_level_keys, null);

    const array = unclassified.rows.find((row: any) => row.source_group === 'other' && row.payload_type === 'array');
    assert.equal(array.contained_items, 1);
    assert.equal(Number(array.first_array_item_key_count), 2);
    assert.ok(array.recognized_array_item_keys.includes('id'));
    assert.ok(array.recognized_array_item_keys.includes('name'));

    const serialized = JSON.stringify({ known: known.rows, unclassified: unclassified.rows });
    for (const secret of [
      'history/global/crm-snapshot.json', 'volume-images/catalog.json',
      'history/scoped/private-tenant-scope-id-secret/events.json', 'legacy/export.json',
      'legacy/id-map.json', 'legacy/array.json',
      'secret-contact-id', 'SECRET CUSTOMER NAME', 'secret-order-id',
      'secret-image-id', 'private/image.png', 'private-tenant-scope-id-secret',
      'scoped-secret-contact-id', 'SCOPED SECRET CUSTOMER', 'SCOPED SECRET PHONE',
      'nested-secret-contact-id', 'SECRET PHONE', 'nested-secret-order-id',
      'arbitrary-record-id-secret', 'DO NOT EMIT THIS VALUE',
      'customer-record-id-secret', 'ANOTHER PRIVATE VALUE',
      'array-record-id-secret', 'ARRAY PRIVATE VALUE',
    ]) {
      assert.equal(serialized.includes(secret), false, 'archive payload value, source path or arbitrary record key leaked: ' + secret);
    }
  } finally {
    await pool.query('DROP TABLE IF EXISTS app_private.source_archives').catch(() => undefined);
    await pool.end();
  }
});
