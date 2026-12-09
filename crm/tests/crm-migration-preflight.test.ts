import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseMappingDocument, REQUIRED_ARRAYS, validateCrmSnapshot } from '../database/preflight-json-migration.ts';

function validSnapshot() {
  const snapshot: Record<string, any> = {};
  for (const key of REQUIRED_ARRAYS) snapshot[key] = [];
  for (const key of ['sellerProfile', 'sanatpishConfig', 'syncState', 'settingsLists', 'smsGatewayConfig', 'systemSettings', 'accountingConfig', 'websiteIntegration']) snapshot[key] = {};
  snapshot.meta = { schemaVersion: '3.0.0' };
  return snapshot;
}

test('CRM mapping parser reads table/column mappings and excludes Supabase-owned credentials', () => {
  const rules = parseMappingDocument([
    '- contacts[].name -> contacts.name',
    '- contacts[].categories -> contacts_categories',
    '- users[].passwordHash -> NOT MIGRATED; Supabase Auth owns credentials',
    '- proformas[].shareToken -> proformas.share_token_hash (hash, never raw token)',
  ].join('\n'));
  assert.equal(rules.length, 3);
  assert.deepEqual(rules[0], { source: 'contacts[].name', table: 'contacts', column: 'name', annotation: undefined });
  assert.deepEqual(rules[1], { source: 'contacts[].categories', table: 'contacts_categories', column: undefined, annotation: undefined });
  assert.equal(rules[2].annotation, 'hash, never raw token');
});

test('CRM snapshot preflight accepts complete empty collections and counts them', () => {
  const snapshot = validSnapshot();
  snapshot.contacts = [{ id: 'c1', name: 'Customer One', priceListId: 'pl1' }];
  snapshot.priceLists = [{ id: 'pl1', code: 'A' }];
  snapshot.pipelines = [{ id: 'pipe1' }];
  snapshot.deals = [{ id: 'd1', contactId: 'c1', pipelineId: 'pipe1' }];
  const rules = parseMappingDocument('- contacts[].name -> contacts.name\n- priceLists[].code -> price_lists.code');
  const result = validateCrmSnapshot(snapshot, rules);
  assert.deepEqual(result.errors, []);
  assert.equal(result.counts.contacts, 1);
  assert.equal(result.counts.priceLists, 1);
});

test('CRM snapshot preflight blocks duplicate IDs and broken customer references', () => {
  const snapshot = validSnapshot();
  snapshot.contacts = [{ id: 'c1', name: 'One' }];
  snapshot.deals = [
    { id: 'd1', contactId: 'missing', pipelineId: 'pipe1' },
    { id: 'd1', contactId: 'c1', pipelineId: 'pipe1' },
  ];
  snapshot.pipelines = [{ id: 'pipe1' }];
  const rules = parseMappingDocument('- contacts[].name -> contacts.name');
  const result = validateCrmSnapshot(snapshot, rules);
  assert.ok(result.errors.some((error) => error.includes('شناسه تکراری')));
  assert.ok(result.errors.some((error) => error.includes('ارجاع به پرونده مشتری ناموجود')));
});

test('CRM snapshot preflight warns about secrets without exposing their values', () => {
  const snapshot = validSnapshot();
  snapshot.sanatpishConfig.clientSecret = 'never-print-this-secret';
  const rules = parseMappingDocument('- sanatpishConfig.clientSecret -> sanatpish_config.client_secret_ref (external secret reference; no plaintext)');
  const result = validateCrmSnapshot(snapshot, rules);
  assert.ok(result.warnings.some((warning) => warning.includes('secret manager')));
  assert.equal(JSON.stringify(result).includes('never-print-this-secret'), false);
});

test('CRM production import preflight rejects preview customers and sample catalog rows', () => {
  const snapshot = validSnapshot();
  snapshot.meta.storageEngine = 'preview_read_only';
  snapshot.contacts = [{ id: 'preview-customer-1', name: 'Factory sample' }];
  snapshot.priceListItems = [{ id: 'preview-sku-hs-100', sku: 'HS-100' }];
  const result = validateCrmSnapshot(snapshot, parseMappingDocument('- contacts[].name -> contacts.name'));
  assert.ok(result.errors.some(error => error.includes('داده‌های پیش‌نمایش CRM')));
});


test('VPS read-only preflight never emits arbitrary keys from known-path archive objects', () => {
  const scriptPath = path.resolve(process.cwd(), 'ops/crm-readonly-vps-preflight.sh');
  const source = readFileSync(scriptPath, 'utf8');
  const start = source.indexOf('report.sourceArchiveOperationalCandidates = (await client.query(');
  const end = source.indexOf('      )).rows;', start);
  assert.ok(start >= 0 && end > start, 'known-path archive metadata query must be present');
  const querySection = source.slice(start, end);
  assert.match(querySection, /top_level_key_count/);
  assert.match(querySection, /source_group/);
  assert.match(querySection, /WHERE k = ANY\\(ARRAY\\[/);
  assert.doesNotMatch(querySection, /AS safe_source_path/);
  assert.match(querySection, /recognized_top_level_keys/);
  assert.doesNotMatch(querySection, /AS top_level_keys/);
  assert.doesNotMatch(querySection, /SELECT\s+payload\s*(?:,|FROM)/i, 'raw archive payload must never be selected');
});

test('VPS read-only preflight inspects scoped and other archives without exposing payload values or source paths', () => {
  const scriptPath = path.resolve(process.cwd(), 'ops/crm-readonly-vps-preflight.sh');
  const source = readFileSync(scriptPath, 'utf8');
  const start = source.indexOf('report.sourceArchiveUnclassifiedMetadata = (await client.query(');
  const end = source.indexOf('      )).rows;', start);
  assert.ok(start >= 0 && end > start, 'unclassified archive metadata query must be present');
  const querySection = source.slice(start, end);
  assert.match(querySection, /source_group/);
  assert.match(querySection, /archive\.source_path NOT LIKE 'history\/global\/%' AND archive\.source_path NOT LIKE 'volume-images\/%'/);
  assert.match(querySection, /jsonb_object_keys\(archive\.payload\)/);
  assert.match(querySection, /jsonb_each\(archive\.payload\)/);
  assert.match(querySection, /jsonb_each\(v\)/);
  assert.match(querySection, /recognized_top_level_keys/);
  assert.match(querySection, /recognized_array_item_keys/);
  assert.match(querySection, /recognized_nested_keys/);
  assert.match(querySection, /nested_collection_metadata/);
  assert.match(querySection, /first_array_item_key_count/);
  assert.match(querySection, /WHERE k = ANY\(allowed\.collection_keys\)/);
  assert.match(querySection, /WHERE nk = ANY\(allowed\.collection_keys\)/);
  assert.match(querySection, /WHERE fk = ANY\(allowed\.field_keys\)/);
  assert.doesNotMatch(querySection, /SELECT\s+archive\.source_path\s*(?:,|FROM)/i, 'raw archive source paths must never be selected');
  assert.doesNotMatch(querySection, /SELECT\s+archive\.payload\s*(?:,|FROM)/i, 'raw archive payload must never be selected');
});
