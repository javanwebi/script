import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyWebsitePricePolicySchema,
  parseCrmMigrationTables,
  stripMigrationTransactionWrapper,
} from '../database/migrate-website-price-policy.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationDir = path.join(here, '../database/migrations');
const baseFiles = [
  '0001_crm_relational_foundation.sql',
  '0002_crm_shipping_catalog.sql',
  '0003_crm_quote_checkout.sql',
  '0004_crm_checkout_settlement.sql',
];
const baseTables = baseFiles.flatMap((file) =>
  parseCrmMigrationTables(fs.readFileSync(path.join(migrationDir, file), 'utf8'))
);
const targetTables = parseCrmMigrationTables(
  fs.readFileSync(path.join(migrationDir, '0005_crm_website_price_policy.sql'), 'utf8')
);

test('the existing CRM baseline is exactly 139 tables and migration 0005 adds only three private tables', () => {
  assert.equal(baseTables.length, 139);
  assert.equal(new Set(baseTables).size, 139);
  assert.deepEqual(targetTables.sort(), [
    'website_customer_price_grades',
    'website_price_grades',
    'website_sale_policy',
  ]);
});

test('the verified 139-table baseline plans only migration 0005', () => {
  assert.equal(classifyWebsitePricePolicySchema(baseTables, baseTables, targetTables), 'apply-0005-only');
});

test('an already complete 142-table schema is an idempotent no-op', () => {
  assert.equal(classifyWebsitePricePolicySchema([...baseTables, ...targetTables], baseTables, targetTables), 'already-applied');
});

test('partial migration, missing baseline tables and unexpected tables all fail closed', () => {
  assert.throws(
    () => classifyWebsitePricePolicySchema([...baseTables, targetTables[0]], baseTables, targetTables),
    /CRM_INCREMENTAL_MIGRATION_PARTIAL/,
  );
  assert.throws(
    () => classifyWebsitePricePolicySchema(baseTables.slice(1), baseTables, targetTables),
    /CRM_SCHEMA_BASELINE_MISMATCH/,
  );
  assert.throws(
    () => classifyWebsitePricePolicySchema([...baseTables, 'unexpected_table'], baseTables, targetTables),
    /CRM_SCHEMA_BASELINE_MISMATCH/,
  );
});

test('duplicate migration table declarations are rejected', () => {
  assert.throws(
    () => classifyWebsitePricePolicySchema(baseTables, [...baseTables, baseTables[0]], targetTables),
    /CRM_SCHEMA_TABLE_SET_HAS_DUPLICATES/,
  );
});

test('migration runner removes the SQL transaction wrapper before using its outer transaction', () => {
  const wrapped = '-- migration comment\nBEGIN;\nCREATE TABLE crm.example(id text);\nCOMMIT;\n';
  assert.equal(stripMigrationTransactionWrapper(wrapped), 'CREATE TABLE crm.example(id text);');
  const actualMigration = fs.readFileSync(path.join(migrationDir, '0005_crm_website_price_policy.sql'), 'utf8');
  const executable = stripMigrationTransactionWrapper(actualMigration);
  assert.match(executable, /CREATE TABLE crm\.website_sale_policy/);
  assert.doesNotMatch(executable, /^\s*BEGIN;\s*$/im);
  assert.doesNotMatch(executable, /^\s*COMMIT;\s*$/im);
});
