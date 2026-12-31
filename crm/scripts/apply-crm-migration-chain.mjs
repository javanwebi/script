// Applies the ordered CRM migration chain to ONE disposable database.
// Usage: MIGRATION_DATABASE_URL=postgresql://... node scripts/apply-crm-migration-chain.mjs
// Refuses production targets. Prints the SHA-256 of each applied file for evidence.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const crmRoot = path.resolve(here, '..');
const url = process.env.MIGRATION_DATABASE_URL || '';
if (!url) throw new Error('MIGRATION_DATABASE_URL is required');
if (process.env.DATABASE_ENV === 'production' || process.env.NODE_ENV === 'production') {
  throw new Error('MIGRATION_CHAIN_REFUSED_PRODUCTION: this runner only prepares disposable fixtures');
}
const parsed = new URL(url);
const dbName = decodeURIComponent(parsed.pathname.slice(1));
// 0001 itself only runs on the independent CRM database; other fixtures are prepared separately.
if (dbName !== 'sanatpish_crm') {
  throw new Error('MIGRATION_CHAIN_REFUSED_DATABASE_NAME: ' + dbName);
}

const fullChain = (await readFile(path.join(crmRoot, 'database', 'migration-chain.txt'), 'utf8'))
  .split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));

// Optional staged application: --from <file> and/or --through <file> (inclusive).
// Stage boundaries let fixture verification scripts run at the schema state they assert.
const argv = process.argv.slice(2);
const argOf = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };
const fromFile = argOf('--from');
const throughFile = argOf('--through');
const fromIndex = fromFile ? fullChain.indexOf(fromFile) : 0;
const throughIndex = throughFile ? fullChain.indexOf(throughFile) : fullChain.length - 1;
if ((fromFile && fromIndex < 0) || (throughFile && throughIndex < 0)) {
  throw new Error('MIGRATION_CHAIN_UNKNOWN_STAGE_FILE');
}
const chain = fullChain.slice(fromIndex, throughIndex + 1);

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  for (const file of chain) {
    const sql = await readFile(path.join(crmRoot, 'database', 'migrations', file), 'utf8');
    const sha = createHash('sha256').update(sql).digest('hex');
    await client.query(sql);
    console.log(`MIGRATION_APPLIED ${file} sha256=${sha}`);
  }
  console.log(`MIGRATION_CHAIN_COMPLETE database=${dbName} files=${chain.length}`);
} finally {
  await client.end();
}
