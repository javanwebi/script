#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const migrationsDir = 'crm/database/migrations';
const migrationName = /^(\d{4})_[a-z0-9_]+\.sql$/;
const releaseId = /^[a-f0-9]{40}$/;
const sha256 = contents => createHash('sha256').update(contents).digest('hex');
const git = (root, args) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] });

/** Read-only. Verify a pinned checkout's migration bytes before review or packaging. */
export async function reviewCrmMigrations(root, releaseSha) {
  if (!releaseId.test(releaseSha || '')) throw new Error('EXPECTED_RELEASE_SHA_INVALID');
  if (git(root, ['rev-parse', 'HEAD']).toString().trim() !== releaseSha) {
    throw new Error('CHECKOUT_RELEASE_SHA_MISMATCH');
  }
  const lines = git(root, ['ls-tree', '-z', releaseSha + ':' + migrationsDir]).toString().split('\0').filter(Boolean);
  const files = [];
  for (const line of lines) {
    const name = line.slice(line.indexOf('\t') + 1);
    if (!name.endsWith('.sql')) continue;
    const match = migrationName.exec(name);
    if (!match || !/^100644 blob /.test(line)) throw new Error('INVALID_TRACKED_MIGRATION: ' + name);
    files.push({ name, number: Number(match[1]) });
  }
  files.sort((a, b) => a.number - b.number);
  if (!files.length || files.some((file, i) => file.number !== i + 1)) {
    throw new Error('MIGRATION_NUMBER_GAP_OR_DUPLICATE');
  }
  const expected = new Set(files.map(item => item.name));
  const disk = await readdir(join(root, migrationsDir), { withFileTypes: true });
  for (const entry of disk) {
    if (entry.name.endsWith('.sql') && (!expected.has(entry.name) || !entry.isFile())) {
      throw new Error('UNEXPECTED_WORKTREE_MIGRATION: ' + entry.name);
    }
  }
  const actual = new Set(disk.map(entry => entry.name));
  const migrations = [];
  for (const { name } of files) {
    if (!actual.has(name)) throw new Error('WORKTREE_MIGRATION_MISSING: ' + name);
    const path = migrationsDir + '/' + name;
    const pinned = git(root, ['show', releaseSha + ':' + path]);
    if (!pinned.equals(await readFile(join(root, path)))) {
      throw new Error('WORKTREE_MIGRATION_DIFFERS_FROM_RELEASE: ' + name);
    }
    migrations.push({ path, sha256: sha256(pinned) });
  }
  return { mode: 'review_only', releaseSha, migrations };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error('EXPECTED_EXACT_RELEASE_SHA_ARGUMENT');
    const result = await reviewCrmMigrations(process.cwd(), process.argv[2]);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } catch (error) {
    process.stderr.write((error instanceof Error ? error.message : 'MIGRATION_BUNDLE_REVIEW_FAILED') + '\n');
    process.exitCode = 1;
  }
}
