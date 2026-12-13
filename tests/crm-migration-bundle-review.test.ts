import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reviewCrmMigrations } from '../ops/review-crm-migration-bundle.mjs';

test('migration review pins order and exact bytes with no database access', async t => {
  const root = await mkdtemp(join(tmpdir(), 'crm-migrations-review-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
  const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
  const dir = join(root, 'crm/database/migrations');
  const alpha = join(dir, '0001_alpha.sql');
  const beta = join(dir, '0002_beta.sql');
  const extra = join(dir, '0003_extra.sql');
  await mkdir(dir, { recursive: true });
  git('init', '-q');
  await writeFile(beta, 'select 2;\n');
  await writeFile(alpha, 'select 1;\n');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'Fixture');
  const sha = git('rev-parse', 'HEAD');

  assert.deepEqual(await reviewCrmMigrations(root, sha), {
    mode: 'review_only', releaseSha: sha, migrations: [
      { path: 'crm/database/migrations/0001_alpha.sql', sha256: sha256('select 1;\n') },
      { path: 'crm/database/migrations/0002_beta.sql', sha256: sha256('select 2;\n') },
    ],
  });
  await assert.rejects(reviewCrmMigrations(root, 'main'), /EXPECTED_RELEASE_SHA_INVALID/);
  await assert.rejects(reviewCrmMigrations(root, 'a'.repeat(40)), /CHECKOUT_RELEASE_SHA_MISMATCH/);
  await writeFile(alpha, 'select 9;\n');
  await assert.rejects(reviewCrmMigrations(root, sha), /WORKTREE_MIGRATION_DIFFERS_FROM_RELEASE/);
  await rm(alpha);
  await assert.rejects(reviewCrmMigrations(root, sha), /WORKTREE_MIGRATION_MISSING/);
  await symlink(beta, alpha);
  await assert.rejects(reviewCrmMigrations(root, sha), /UNEXPECTED_WORKTREE_MIGRATION/);
  await rm(alpha);
  await writeFile(alpha, 'select 1;\n');
  await writeFile(extra, 'select 3;\n');
  await assert.rejects(reviewCrmMigrations(root, sha), /UNEXPECTED_WORKTREE_MIGRATION/);
  await rm(beta);
  git('add', '-A');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'Missing sequence');
  await assert.rejects(reviewCrmMigrations(root, git('rev-parse', 'HEAD')), /MIGRATION_NUMBER_GAP_OR_DUPLICATE/);
});
