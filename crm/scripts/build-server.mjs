import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const mapping = readFileSync(new URL('../docs/POSTGRESQL_FIELD_MAPPING.md', import.meta.url), 'utf8');
if (!mapping.trim()) throw new Error('CRM_RELEASE_MAPPING_EMPTY');
await build({
  absWorkingDir: root, entryPoints: ['server.ts'], bundle: true,
  platform: 'node', format: 'cjs', packages: 'external', sourcemap: true,
  outfile: 'dist/server.cjs', define: { __CRM_RELEASE_MAPPING_TEXT__: JSON.stringify(mapping) },
});

await build({
  absWorkingDir: root,
  entryPoints: ['scripts/reset-primary-admin-password.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  sourcemap: false,
  outfile: 'dist/admin-reset.cjs',
  define: { __CRM_ADMIN_CREDENTIALS_MIGRATION__: JSON.stringify(readFileSync(new URL('../database/migrations/0009_crm_admin_credentials.sql', import.meta.url), 'utf8')) },
});
