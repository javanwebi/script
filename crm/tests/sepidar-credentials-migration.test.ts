import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  classifySepidarCredentialSchema,
  parseCrmMigrationTables,
  stripMigrationTransactionWrapper,
} from '../database/migrate-sepidar-credentials.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationDir = path.join(here, '../database/migrations');
const baseFiles = [
  '0001_crm_relational_foundation.sql',
  '0002_crm_shipping_catalog.sql',
  '0003_crm_quote_checkout.sql',
  '0004_crm_checkout_settlement.sql',
  '0005_crm_website_price_policy.sql',
];
const baseTables = baseFiles.flatMap((file) =>
  parseCrmMigrationTables(fs.readFileSync(path.join(migrationDir, file), 'utf8')),
);
const targetSql = fs.readFileSync(path.join(migrationDir, '0006_crm_sepidar_credentials.sql'), 'utf8');
const targetTables = parseCrmMigrationTables(targetSql);

test('the existing CRM baseline is exactly 142 tables and 0006 adds one private table', () => {
  assert.equal(baseTables.length, 142);
  assert.equal(new Set(baseTables).size, 142);
  assert.deepEqual(targetTables, ['sepidar_connection_settings']);
});

test('an exact 142-table schema plans only the Sepidar credential migration', () => {
  assert.equal(classifySepidarCredentialSchema(baseTables, baseTables, targetTables), 'apply-0006-only');
});

test('an already complete 143-table schema is an idempotent no-op', () => {
  assert.equal(classifySepidarCredentialSchema([...baseTables, ...targetTables], baseTables, targetTables), 'already-applied');
});

test('partial, missing or unexpected schemas fail closed', () => {
  assert.throws(() => classifySepidarCredentialSchema([...baseTables, targetTables[0]], baseTables, []), /CRM_SCHEMA_BASELINE_MISMATCH/);
  assert.throws(() => classifySepidarCredentialSchema(baseTables.slice(1), baseTables, targetTables), /CRM_SCHEMA_BASELINE_MISMATCH/);
  assert.throws(() => classifySepidarCredentialSchema([...baseTables, 'unexpected_table'], baseTables, targetTables), /CRM_SCHEMA_BASELINE_MISMATCH/);
});

test('the migration wrapper is stripped for the runner transaction', () => {
  assert.equal(
    stripMigrationTransactionWrapper('-- comment\nBEGIN;\nCREATE TABLE crm.example(id text);\nCOMMIT;\n'),
    'CREATE TABLE crm.example(id text);',
  );
  const executable = stripMigrationTransactionWrapper(targetSql);
  assert.match(executable, /CREATE TABLE crm\.sepidar_connection_settings/);
  assert.doesNotMatch(executable, /^\s*BEGIN;\s*$/im);
  assert.doesNotMatch(executable, /^\s*COMMIT;\s*$/im);
});
