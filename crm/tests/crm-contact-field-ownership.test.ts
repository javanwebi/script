import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CRM_OWNED_CONTACT_FIELDS,
  SEPIDAR_OWNED_CONTACT_FIELDS,
  SEPIDAR_SYNC_WRITABLE_COLUMNS,
  SERVER_OWNED_CONTACT_FIELDS,
} from '../server/contactFieldOwnership.ts';

const root = join(import.meta.dirname, '..');
const syncSource = readFileSync(join(root, 'server/sepidyarContactSync.ts'), 'utf8');

function sepidarUpdateColumns(): string[] {
  const match = syncSource.match(/UPDATE crm\.contacts SET([\s\S]*?)WHERE id=\$1/);
  assert.ok(match, 'Sepidar update statement must exist');
  // Match "column =" assignments; commas inside COALESCE(...) do not start new assignments.
  return [...match[1].matchAll(/(\w+)\s*=/g)].map((m) => m[1]);
}

test('Sepidar synchronization updates only Sepidar-owned columns', () => {
  const columns = sepidarUpdateColumns();
  for (const column of columns) {
    assert.ok(SEPIDAR_SYNC_WRITABLE_COLUMNS.includes(column), `unexpected sync write to ${column}`);
  }
});

test('Sepidar synchronization never writes CRM-owned description or notes', () => {
  assert.ok(!sepidarUpdateColumns().includes('description'));
  const insertColumns = syncSource.match(/INSERT INTO crm\.contacts \(([\s\S]*?)\) VALUES/)?.[1] || '';
  assert.ok(insertColumns.includes('source_description'), 'insert stores the source text separately');
});

test('field ownership sets are disjoint', () => {
  const sepidar = new Set<string>(SEPIDAR_OWNED_CONTACT_FIELDS as readonly string[]);
  const crm = new Set<string>(CRM_OWNED_CONTACT_FIELDS as readonly string[]);
  const server = new Set<string>(SERVER_OWNED_CONTACT_FIELDS as readonly string[]);
  for (const field of sepidar) {
    assert.ok(!crm.has(field), `${field} cannot be both Sepidar- and CRM-owned`);
    assert.ok(!server.has(field), `${field} cannot be both Sepidar- and server-owned`);
  }
  assert.ok(crm.has('description'), 'description is CRM-owned');
  assert.ok(!sepidar.has('description'), 'description is not Sepidar-owned');
  assert.ok(server.has('sourceDescription'), 'sourceDescription is server-owned');
});

test('migration 0023 adds source_description additively and does not clear description', () => {
  const sql = readFileSync(join(root, 'database/migrations/0023_crm_contact_source_description.sql'), 'utf8');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS source_description/);
  assert.doesNotMatch(sql, /DROP |DELETE |SET description\s*=\s*NULL/i);
});
