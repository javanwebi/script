import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRelationalSnapshot, SqlExecutor } from '../database/relational-snapshot.ts';

function parseMigrationMetadata(sql: string) {
  const columns: any[] = [];
  const primary: any[] = [];
  const foreign: any[] = [];
  for (const match of sql.matchAll(/CREATE TABLE crm\."([^"]+)" \(([\s\S]*?)\n\);/g)) {
    const table = match[1];
    const body = match[2];
    let ordinal = 0;
    for (const line of body.split('\n')) {
      const trimmed = line.trim();
      const column = trimmed.match(/^"([^"]+)"\s+(.+?)(?:,)?$/);
      if (column && !/^(CONSTRAINT|FOREIGN|UNIQUE|CHECK|PRIMARY)/i.test(column[1])) {
        const name = column[1];
        const definition = column[2];
        const type = definition.match(/^(?:character varying|double precision|timestamp with time zone|timestamp without time zone|[a-zA-Z]+)/)?.[0] || 'text';
        columns.push({
          table_name: table,
          column_name: name,
          is_nullable: /\bNOT NULL\b/i.test(definition) ? 'NO' : 'YES',
          column_default: /\bDEFAULT\b/i.test(definition) ? 'default' : null,
          is_identity: /\bIDENTITY\b/i.test(definition) ? 'YES' : 'NO',
          data_type: type,
          udt_name: type,
        });
        ordinal += 1;
        if (/\bPRIMARY KEY\b/i.test(definition)) {
          primary.push({ table_name: table, column_name: name, ordinal_position: 1 });
        }
      }
      const tablePk = trimmed.match(/PRIMARY KEY\s*\("([^"]+)"\)/i);
      if (tablePk && !primary.some((item) => item.table_name === table && item.column_name === tablePk[1])) {
        primary.push({ table_name: table, column_name: tablePk[1], ordinal_position: 1 });
      }
      const fk = trimmed.match(/FOREIGN KEY\s*\("([^"]+)"\)\s*REFERENCES\s+crm\."([^"]+)"\s*\("([^"]+)"\)/i);
      if (fk) foreign.push({
        table_name: table,
        column_name: fk[1],
        referenced_table: fk[2],
        referenced_column: fk[3],
      });
    }
  }
  return { columns, primary, foreign };
}

function makeClient(rowsByTable: Record<string, any[]> = {}): SqlExecutor {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const rootCandidates = [
    path.join(process.cwd(), 'crm/database/migrations/0001_crm_relational_foundation.sql'),
    path.join(process.cwd(), 'database/migrations/0001_crm_relational_foundation.sql'),
    path.join(dir, '..', 'database/migrations/0001_crm_relational_foundation.sql'),
  ];
  let sqlPath = rootCandidates[0];
  for (const candidate of rootCandidates) {
    try { fs.accessSync(candidate); sqlPath = candidate; break; } catch { /* try next */ }
  }
  const metadata = parseMigrationMetadata(fs.readFileSync(sqlPath, 'utf8'));
  return {
    async query(text: string): Promise<{ rows: any[] }> {
      if (text.includes('from crm.schema_metadata')) {
        return { rows: [{
          schema_version: '3.0.0',
          storage_engine: 'postgresql',
          supabase_compatible: true,
          updated_at: '2026-12-08T12:00:00.000Z',
          admin_claimed: false,
        }] };
      }
      if (text.includes('information_schema.columns')) return { rows: metadata.columns };
      if (text.includes('table_constraints') && text.includes('PRIMARY KEY')) return { rows: metadata.primary };
      if (text.includes('table_constraints') && text.includes('FOREIGN KEY')) return { rows: metadata.foreign };
      if (text.includes('UNION ALL') && text.includes('jsonb_agg(to_jsonb(t)')) {
        const matches = [...text.matchAll(/SELECT (\d+)::int AS table_index, COALESCE\(jsonb_agg\(to_jsonb\(t\)/g)];
        const tables = [...text.matchAll(/FROM crm\."([^"]+)" AS t/g)];
        return { rows: matches.map((match, index) => {
          const table = tables[index]?.[1];
          if (!table) throw new Error('Missing grouped CRM table in test SQL');
          const singleton = new Set([
            'schema_metadata', 'seller_profile', 'sanatpish_config', 'sync_state', 'settings_lists',
            'sms_gateway_config', 'system_settings', 'accounting_config', 'website_integration',
          ]);
          const rows = table === 'schema_metadata'
            ? [{ id: 1, schema_version: '3.0.0', storage_engine: 'postgresql', supabase_compatible: true, updated_at: '2026-12-08T12:00:00.000Z', admin_claimed: false }]
            : singleton.has(table) ? [{ id: 1 }] : (rowsByTable[table] || []);
          return { table_index: Number(match[1]), rows };
        }) };
      }
      const tableMatch = text.match(/FROM crm\."([^"]+)"/i);
      if (tableMatch) {
        const table = tableMatch[1];
        if (table === 'schema_metadata') {
          return { rows: [{
            id: 1,
            schema_version: '3.0.0',
            storage_engine: 'postgresql',
            supabase_compatible: true,
            updated_at: '2026-12-08T12:00:00.000Z',
            admin_claimed: false,
          }] };
        }
        const singleton = new Set([
          'seller_profile', 'sanatpish_config', 'sync_state', 'settings_lists',
          'sms_gateway_config', 'system_settings', 'accounting_config', 'website_integration',
        ]);
        if (singleton.has(table)) return { rows: [{ id: 1 }] };
        return { rows: rowsByTable[table] || [] };
      }
      throw new Error('Unexpected SQL in fake CRM database: ' + text.slice(0, 180));
    },
  };
}

test('hydrates all CRM singleton roots and initializes empty nested collections from normalized tables', async () => {
  const loaded = await loadRelationalSnapshot(makeClient());
  assert.equal(loaded.revision, '2026-12-08T12:00:00.000Z');
  assert.equal(loaded.snapshot.meta.storageEngine, 'postgresql');
  assert.ok(Array.isArray(loaded.snapshot.contacts));
  assert.ok(Array.isArray(loaded.snapshot.proformas));
  assert.ok(Array.isArray(loaded.snapshot.roles));
  assert.ok(Array.isArray(loaded.snapshot.settingsLists.salesReps));
  assert.deepEqual(loaded.snapshot.smsGatewayConfig.customHeadersJson, {});
  assert.equal(loaded.specs.size, 131);
  assert.equal(loaded.rowKeys.size, 9);
});

test('hydrates child records by their real parent key even when SQL parent order differs from CRM array order', async () => {
  const loaded = await loadRelationalSnapshot(makeClient({
    contacts: [
      { id: 'c2', position: 0, name: 'Customer Two', type: 'company', owner: 'sales', price_list_id: 'A', grade_code: 'A' },
      { id: 'c1', position: 1, name: 'Customer One', type: 'company', owner: 'sales', price_list_id: 'B', grade_code: 'B' },
    ],
    contacts_categories: [
      { row_id: 11, parent_id: 'c1', position: 0, value: 'textile' },
      { row_id: 12, parent_id: 'c2', position: 0, value: 'food' },
    ],
  }));

  assert.deepEqual(loaded.snapshot.contacts.map((contact: any) => [contact.id, contact.categories]), [
    ['c2', ['food']],
    ['c1', ['textile']],
  ]);
  assert.equal(loaded.rowKeys.size, 13);
  assert.ok([...loaded.rowKeys.keys()].some((key) => key.startsWith('contacts_categories|')));
});

test('preserves row identities and child ordering across many customers', async () => {
  const contacts = Array.from({ length: 600 }, (_, i) => ({
    id: `c${599 - i}`, position: i, name: `Customer ${i}`,
    type: 'company', owner: 'sales', price_list_id: 'A', grade_code: 'A',
  }));
  const categories = contacts.flatMap((contact, i) => [
    { row_id: i * 2 + 1, parent_id: contact.id, position: 0, value: `first-${i}` },
    { row_id: i * 2 + 2, parent_id: contact.id, position: 1, value: `second-${i}` },
  ]).sort((a, b) => a.parent_id.localeCompare(b.parent_id) || a.position - b.position);
  const loaded = await loadRelationalSnapshot(makeClient({ contacts, contacts_categories: categories }));
  assert.equal(loaded.snapshot.contacts.length, 600);
  loaded.snapshot.contacts.forEach((contact: any, i: number) => {
    assert.equal(contact.id, contacts[i].id);
    assert.deepEqual(contact.categories, [`first-${i}`, `second-${i}`]);
  });
  assert.equal(loaded.rowKeys.size, 9 + 600 + 1200);
});
