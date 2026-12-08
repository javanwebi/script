import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migration = fs.readFileSync(path.join(here, '../database/migrations/0001_crm_relational_foundation.sql'), 'utf8');
const runner = fs.readFileSync(path.join(here, '../database/migrate-schema.ts'), 'utf8');

test('CRM foundation migration is additive and isolated to the private crm schema', () => {
  assert.match(migration, /CREATE SCHEMA crm\s*;/i);
  assert.match(migration, /REVOKE ALL ON SCHEMA crm FROM PUBLIC/i);
  assert.doesNotMatch(migration, /\bREFERENCES\s+(?:public|auth)\s*\./i, 'CRM must not use website-owned foreign keys');
  assert.match(migration, /"auth_user_id"\s+uuid\s+NOT NULL UNIQUE,/i, 'Auth identity link is validated by backend code, not a cross-schema FK');
  assert.match(runner, /externalReferenceSchemas/);
  assert.doesNotMatch(migration, /(?:CREATE|ALTER|DROP|TRUNCATE)\s+(?:TABLE|SCHEMA)\s+public\./i);
  assert.doesNotMatch(migration, /\bjsonb?\s*(?:,|\)|NOT NULL|DEFAULT)/i);
  const tables = [...migration.matchAll(/CREATE TABLE crm\."([^"]+)"/g)].map((match) => match[1]);
  assert.ok(tables.length > 100, 'CRM schema should include the complete normalized table set');
  assert.equal(new Set(tables).size, tables.length, 'CRM migration table names must be unique');
});

test('CRM schema apply is blocked without reviewed plan, owner approval and verified backup', () => {
  assert.match(runner, /CRM_SCHEMA_MIGRATION_APPROVED !== 'yes'/);
  assert.match(runner, /REVIEWED_PLAN_SHA256/);
  assert.match(runner, /VERIFIED_BACKUP_PATH/);
  assert.match(runner, /VERIFIED_BACKUP_SHA256/);
  assert.match(runner, /pg_advisory_xact_lock/);
  assert.match(runner, /await transaction\(/);
});
