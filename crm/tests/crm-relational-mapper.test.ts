import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildRelationalRows,
  buildRelationalTableSpecs,
  parseRelationalMapping,
  RelationalTableMeta,
} from '../database/relational-mapper.ts';

function table(
  name: string,
  columns: Array<[string, boolean?, boolean?, boolean?]>,
  primaryKey: string[],
  foreignKeys: Array<{ column: string; referencedTable: string; referencedColumn: string }> = [],
): RelationalTableMeta {
  return {
    name,
    columns: new Map(columns.map(([column, nullable = false, hasDefault = false, identity = false]) => [
      column,
      { nullable, hasDefault, identity },
    ])),
    primaryKey,
    foreignKeys,
  };
}

test('maps root records and scalar/custom-field child collections without JSON columns', () => {
  const snapshot = {
    contacts: [{
      id: 'contact-1',
      name: 'Factory A',
      categories: ['textile', 'food'],
      customFields: { industry: 'textile', machines: 12, approved: true },
    }],
  };
  const mapping = [
    '- contacts[].name -> contacts.name',
    '- contacts[].categories -> contacts_categories',
    '- contacts[].customFields -> contacts_custom_fields (typed custom field values)',
  ].join('\n');
  const tables = new Map<string, RelationalTableMeta>([
    ['contacts', table('contacts', [['id'], ['name']], ['id'])],
    ['contacts_categories', table('contacts_categories', [['row_id', false, true, true], ['parent_id'], ['position'], ['value']], ['row_id'], [
      { column: 'parent_id', referencedTable: 'contacts', referencedColumn: 'id' },
    ])],
    ['contacts_custom_fields', table('contacts_custom_fields', [
      ['row_id', false, true, true], ['parent_id'], ['position'], ['field_key'],
      ['text_value', true], ['number_value', true], ['date_value', true], ['boolean_value', true],
    ], ['row_id'], [
      { column: 'parent_id', referencedTable: 'contacts', referencedColumn: 'id' },
    ])],
  ]);
  const rules = parseRelationalMapping(mapping);
  const result = buildRelationalRows(snapshot, rules, tables, {});
  const contact = result.rows.find((row) => row.table === 'contacts');
  const categories = result.rows.filter((row) => row.table === 'contacts_categories');
  const customFields = result.rows.filter((row) => row.table === 'contacts_custom_fields');

  assert.deepEqual(contact?.row, { name: 'Factory A', id: 'contact-1' });
  assert.equal(categories.length, 2);
  assert.deepEqual(categories.map((row) => [row.row.value, row.row.position]), [['textile', 0], ['food', 1]]);
  assert.ok(categories.every((row) => row.parentTable === 'contacts' && row.parentSourceKey === contact?.sourceKey));
  assert.equal(customFields.length, 3);
  assert.deepEqual(
    customFields.map((row) => [row.row.field_key, row.row.text_value, row.row.number_value, row.row.boolean_value]),
    [['industry', 'textile', undefined, undefined], ['machines', undefined, 12, undefined], ['approved', undefined, undefined, true]],
  );
});

test('maps nested arrays through generated row_id parent keys', () => {
  const snapshot = {
    websiteIntegration: {
      siteName: 'Sanat Pish',
      apiKeys: [{ id: 'key-1', name: 'Website', scopes: ['portal:read', 'orders:write'] }],
    },
  };
  const mapping = [
    '- websiteIntegration.siteName -> website_integration.site_name',
    '- websiteIntegration.apiKeys -> website_integration_api_keys',
    '- websiteIntegration.apiKeys[].id -> website_integration_api_keys.id',
    '- websiteIntegration.apiKeys[].name -> website_integration_api_keys.name',
    '- websiteIntegration.apiKeys[].scopes -> website_integration_api_keys_scopes',
  ].join('\n');
  const tables = new Map<string, RelationalTableMeta>([
    ['website_integration', table('website_integration', [['id', false, true], ['site_name']], ['id'])],
    ['website_integration_api_keys', table('website_integration_api_keys', [
      ['row_id', false, true, true], ['parent_id'], ['position'], ['id'], ['name'],
    ], ['row_id'], [
      { column: 'parent_id', referencedTable: 'website_integration', referencedColumn: 'id' },
    ])],
    ['website_integration_api_keys_scopes', table('website_integration_api_keys_scopes', [
      ['row_id', false, true, true], ['parent_id'], ['position'], ['value'],
    ], ['row_id'], [
      { column: 'parent_id', referencedTable: 'website_integration_api_keys', referencedColumn: 'row_id' },
    ])],
  ]);
  const result = buildRelationalRows(snapshot, parseRelationalMapping(mapping), tables, {});
  const apiKey = result.rows.find((row) => row.table === 'website_integration_api_keys');
  const scopes = result.rows.filter((row) => row.table === 'website_integration_api_keys_scopes');

  assert.equal(apiKey?.row.id, 'key-1');
  assert.equal(apiKey?.parentTable, 'website_integration');
  assert.equal(scopes.length, 2);
  assert.ok(scopes.every((row) => row.parentTable === 'website_integration_api_keys'));
  assert.ok(scopes.every((row) => row.parentSourceKey === apiKey?.sourceKey));
  assert.deepEqual(scopes.map((row) => row.row.value), ['portal:read', 'orders:write']);
});

test('hashes one-time tokens and stores secret references, never raw values', () => {
  const snapshot = {
    proformas: [{ id: 'pf-1', shareToken: 'one-time-share-token' }],
    sanatpishConfig: { clientSecret: 'not-persisted-secret' },
  };
  const mapping = [
    '- proformas[].shareToken -> proformas.share_token_hash (hash, never raw token)',
    '- sanatpishConfig.clientSecret -> sanatpish_config.client_secret_ref (external secret reference; no plaintext)',
  ].join('\n');
  const tables = new Map<string, RelationalTableMeta>([
    ['proformas', table('proformas', [['id'], ['share_token_hash', true]], ['id'])],
    ['sanatpish_config', table('sanatpish_config', [['id', false, true], ['client_secret_ref', true]], ['id'])],
  ]);
  const result = buildRelationalRows(snapshot, parseRelationalMapping(mapping), tables, {
    SANATPISH_CLIENT_SECRET: 'not-persisted-secret',
  });
  const proforma = result.rows.find((row) => row.table === 'proformas');
  const config = result.rows.find((row) => row.table === 'sanatpish_config');

  assert.equal(proforma?.row.share_token_hash, crypto.createHash('sha256').update('one-time-share-token').digest('hex'));
  assert.notEqual(proforma?.row.share_token_hash, 'one-time-share-token');
  assert.equal(config?.row.client_secret_ref, 'env:SANATPISH_CLIENT_SECRET');
  assert.notEqual(config?.row.client_secret_ref, 'not-persisted-secret');
});

test('stores sensitive header templates without mistaking placeholders for raw credentials', () => {
  const snapshot = {
    smsGatewayConfig: {
      provider: 'kavenegar',
      customHeadersJson: '{"Authorization":"Bearer {apiKey}"}',
    },
  };
  const mapping = [
    '- smsGatewayConfig.provider -> sms_gateway_config.provider',
    '- smsGatewayConfig.customHeadersJson -> sms_gateway_config_custom_headers_json_headers (parsed headers; secret refs)',
  ].join('\n');
  const tables = new Map<string, RelationalTableMeta>([
    ['sms_gateway_config', table('sms_gateway_config', [['id', false, true], ['provider']], ['id'])],
    ['sms_gateway_config_custom_headers_json_headers', table('sms_gateway_config_custom_headers_json_headers', [
      ['row_id', false, true, true], ['parent_id'], ['position'], ['header_name'], ['value_template', true], ['secret_ref', true],
    ], ['row_id'], [{ column: 'parent_id', referencedTable: 'sms_gateway_config', referencedColumn: 'id' }])],
  ]);
  const rules = parseRelationalMapping(mapping);
  const templateRows = buildRelationalRows(snapshot, rules, tables, {});
  const template = templateRows.rows.find(row => row.table === 'sms_gateway_config_custom_headers_json_headers');
  assert.equal(template?.row.value_template, 'Bearer {apiKey}');
  assert.equal(template?.row.secret_ref, undefined);

  const literalSnapshot = {
    smsGatewayConfig: { provider: 'kavenegar', customHeadersJson: '{"Authorization":"Bearer live-secret"}' },
  };
  const secretRows = buildRelationalRows(literalSnapshot, rules, tables, {
    SMS_CUSTOM_HEADER_AUTHORIZATION: 'Bearer live-secret',
  });
  const secret = secretRows.rows.find(row => row.table === 'sms_gateway_config_custom_headers_json_headers');
  assert.equal(secret?.row.secret_ref, 'env:SMS_CUSTOM_HEADER_AUTHORIZATION');
  assert.notEqual(secret?.row.secret_ref, 'Bearer live-secret');
});

test('rejects missing mapped parent rows and unsupported nested arrays instead of silently dropping data', () => {
  const snapshot = { contacts: [{ id: 'c1', categories: 'not-an-array' }] };
  const mapping = '- contacts[].categories -> contacts_categories';
  const tables = new Map<string, RelationalTableMeta>([
    ['contacts', table('contacts', [['id']], ['id'])],
    ['contacts_categories', table('contacts_categories', [['row_id', false, true, true], ['parent_id'], ['position'], ['value']], ['row_id'], [
      { column: 'parent_id', referencedTable: 'contacts', referencedColumn: 'id' },
    ])],
  ]);
  assert.throws(
    () => buildRelationalRows(snapshot, parseRelationalMapping(mapping), tables, {}),
    /فیلد آرایه‌ای در منبع، آرایه نیست/,
  );
});

test('expands role permission maps into one relational row per module action', () => {
  const snapshot = { roles: [{ id: 'sales', permissions: { contacts: ['view', 'create'], proformas: ['view', 'approve'] } }] };
  const mapping = [
    '- roles[].permissions -> roles_permissions',
  ].join('\n');
  const tables = new Map<string, RelationalTableMeta>([
    ['roles', table('roles', [['id']], ['id'])],
    ['roles_permissions', table('roles_permissions', [
      ['row_id', false, true, true], ['parent_id'], ['position'], ['map_key'], ['value'],
    ], ['row_id'], [
      { column: 'parent_id', referencedTable: 'roles', referencedColumn: 'id' },
    ])],
  ]);
  const result = buildRelationalRows(snapshot, parseRelationalMapping(mapping), tables, {});
  const permissions = result.rows.filter((row) => row.table === 'roles_permissions');
  assert.deepEqual(permissions.map((row) => [row.row.map_key, row.row.value, row.row.position]), [
    ['contacts', 'view', 0],
    ['contacts', 'create', 1],
    ['proformas', 'view', 2],
    ['proformas', 'approve', 3],
  ]);

  const roles = [
    { id: 'sales', permissions: { contacts: ['view', 'create'], proformas: ['view', 'approve'] } },
    { id: 'warehouse', permissions: { orders: ['view', 'edit'] } },
  ];
  const beforeReorder = buildRelationalRows({ roles }, parseRelationalMapping(mapping), tables, {}).rows
    .filter((row) => row.table === 'roles_permissions').map((row) => row.sourceKey).sort();
  const afterReorder = buildRelationalRows({ roles: [...roles].reverse() }, parseRelationalMapping(mapping), tables, {}).rows
    .filter((row) => row.table === 'roles_permissions').map((row) => row.sourceKey).sort();
  assert.deepEqual(afterReorder, beforeReorder, 'child map identity must not depend on parent array position');
});


test('the complete 148-table migration and field map resolve without orphaned parent paths', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const migrationDir = path.join(here, '../database/migrations');
  const migration = ['0001_crm_relational_foundation.sql', '0019_crm_inventory_reservation.sql', '0020_crm_order_fulfillment.sql']
    .map((name) => fs.readFileSync(path.join(migrationDir, name), 'utf8'))
    .join('\n');
  const mapping = fs.readFileSync(path.join(here, '../docs/POSTGRESQL_FIELD_MAPPING.md'), 'utf8');
  const rules = parseRelationalMapping(mapping);
  const tables = new Map<string, RelationalTableMeta>();
  const blocks = [...migration.matchAll(/CREATE TABLE(?: IF NOT EXISTS)? crm\.(?:"([^"]+)"|([a-zA-Z0-9_]+)) \(([\s\S]*?)\n\);/g)];
  for (const match of blocks) {
    const name = match[1] || match[2];
    const body = match[3];
    const columns = new Map<string, { nullable: boolean; hasDefault: boolean; identity: boolean }>();
    const primaryKey: string[] = [];
    const foreignKeys: Array<{ column: string; referencedTable: string; referencedColumn: string }> = [];
    for (const line of body.split('\n')) {
      const column = line.trim().match(/^(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s+(.+?)(?:,)?$/);
      const columnName = column?.[1] || column?.[2];
      if (column && columnName && !/^(CONSTRAINT|FOREIGN|UNIQUE|CHECK|PRIMARY)/i.test(columnName)) {
        const definition = column[3];
        columns.set(columnName, {
          nullable: !/\bNOT NULL\b/i.test(definition),
          hasDefault: /\bDEFAULT\b/i.test(definition),
          identity: /\bIDENTITY\b/i.test(definition),
        });
        if (/\bPRIMARY KEY\b/i.test(definition)) primaryKey.push(columnName);
      }
      const fk = line.match(/FOREIGN KEY\s*\("([^"]+)"\)\s*REFERENCES\s+crm\."([^"]+)"\s*\("([^"]+)"\)/i);
      if (fk) foreignKeys.push({ column: fk[1], referencedTable: fk[2], referencedColumn: fk[3] });
      const pk = line.match(/PRIMARY KEY\s*\("([^"]+)"\)/i);
      if (pk && !primaryKey.includes(pk[1])) primaryKey.push(pk[1]);
    }
    tables.set(name, { name, columns, primaryKey, foreignKeys });
  }
  const snapshot: Record<string, any> = {};
  for (const rule of rules) {
    const root = rule.tokens[0];
    if (!root) continue;
    if (snapshot[root.key] === undefined) snapshot[root.key] = root.each ? [] : {};
  }
  const specs = buildRelationalTableSpecs(rules, tables, snapshot);
  assert.equal(blocks.length, 148);
  assert.equal(specs.size, 145);
  for (const spec of specs.values()) {
    if (spec.parent) assert.ok(specs.has(spec.parent.referencedTable), 'missing mapped parent table for ' + spec.name);
  }
});

test('processed webhook IDs are individual rows with processed status', () => {
  const rules = parseRelationalMapping('- processedWebhookEventIds -> webhook_inbox.id');
  const tables = new Map([['webhook_inbox', table('webhook_inbox', [['id'], ['position', false, true], ['status', false, true]], ['id'])]]);
  const result = buildRelationalRows({ processedWebhookEventIds: ['event-z', 'event-a'] }, rules, tables, {});
  assert.deepEqual(result.rows.map(r => r.row), [
    { id: 'event-z', position: 0, status: 'processed' },
    { id: 'event-a', position: 1, status: 'processed' },
  ]);
});

test('raw hex tokens are hashed but explicitly stored hashes are preserved', () => {
  const raw = 'a'.repeat(64);
  const rules = parseRelationalMapping('- proformas[].shareToken -> proformas.share_token_hash (hash, never raw token)');
  const tables = new Map([['proformas', table('proformas', [['id'], ['share_token_hash', true]], ['id'])]]);
  const result = buildRelationalRows({ proformas: [{ id: 'raw', shareToken: raw }, { id: 'stored', shareTokenHash: raw }] }, rules, tables, {});
  assert.equal(result.rows[0].row.share_token_hash, crypto.createHash('sha256').update(raw).digest('hex'));
  assert.equal(result.rows[1].row.share_token_hash, raw);
});
