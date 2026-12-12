import test from 'node:test';
import assert from 'node:assert/strict';
import { cutoverCrmRelease } from '../ops/crm-release-cutover.mjs';

const releaseSha = 'a'.repeat(40);
const backup = { ref:'backup-fixture', sha256:'b'.repeat(64), restoreVerified:true };
const candidate = { websiteSha:releaseSha, crmSha:releaseSha, website:'new-site', crm:'new-crm' };
const previous = { website:'old-site', crm:'old-crm' };

function fixture(fail?: string, options: { badBackup?: boolean; differentCrmSha?: boolean } = {}) {
  const events: string[] = [];
  let live = { ...previous };
  const step = (name: string) => {
    events.push(name);
    if (fail === name) throw new Error(name);
  };
  return {
    events, get live() { return live; },
    ops: {
      async withReleaseLock(fn: () => Promise<unknown>) { step('lock'); try { return await fn(); } finally { step('unlock'); } },
      async verifyReleaseEvidence(actual: string) { assert.equal(actual, releaseSha); step('evidence'); },
      async captureLiveRouting() { step('capture'); return { ...live }; },
      async prepareArtifacts(actual:string) { assert.equal(actual, releaseSha); step('prepare'); return { ...candidate, ...(options.differentCrmSha ? {crmSha:'c'.repeat(40)} : {}) }; },
      async createVerifiedBackup() { step('backup'); return { ...backup, restoreVerified:!options.badBackup }; },
      async rehearseCandidateWithMigrations(next: typeof candidate, old: typeof previous, actual: string) { assert.deepEqual(next, candidate); assert.deepEqual(old, previous); assert.equal(actual, releaseSha); step('rehearsal'); },
      async assertPreviousRoutesCompatibleWithMigrations(old: typeof previous, actual:string) { assert.deepEqual(old, previous); assert.equal(actual,releaseSha); step('compatibility'); },
      async applyOrderedMigrations(actual:string) { assert.equal(actual, releaseSha); step('migrate'); },
      async checkCandidate() { step('candidate'); assert.deepEqual(live, previous); },
      async switchBothRoutes(next: typeof candidate) { live.website = next.website; step('switch'); live.crm = next.crm; },
      async checkLiveRoutes(route: typeof previous) { step(route.website === candidate.website ? 'live-new' : 'live-old'); assert.equal(live.website,route.website); assert.equal(live.crm,route.crm); },
      async restorePreviousRouting(old: typeof previous) { step('rollback'); live = { ...old }; },
    },
  };
}

test('pairs the website and CRM release and verifies with the lock held', async () => {
  const f = fixture();
  assert.deepEqual(await cutoverCrmRelease(f.ops, releaseSha), { status:'verified_cutover', releaseSha, backupRef:backup.ref });
  assert.deepEqual(f.events, ['lock','evidence','capture','prepare','backup','rehearsal','compatibility','migrate','candidate','switch','live-new','unlock']);
});

test('refuses mismatched artifacts or unverified backup before changing schema or routing', async () => {
  for (const [options, expected] of [[{ badBackup:true }, /VERIFIED_RESTORABLE_BACKUP_REQUIRED/],[{ differentCrmSha:true }, /CANDIDATE_ARTIFACT_SHA_MISMATCH/]] as const) {
    const f = fixture(undefined, options);
    await assert.rejects(cutoverCrmRelease(f.ops, releaseSha), expected);
    assert.deepEqual(f.live, previous);
    assert.ok(!f.events.includes('migrate') && !f.events.includes('switch'));
  }
  const f = fixture('rehearsal');
  await assert.rejects(cutoverCrmRelease(f.ops, releaseSha), /rehearsal/);
  assert.deepEqual(f.live, previous);
  assert.ok(!f.events.includes('migrate') && !f.events.includes('switch'));
});

test('restores both routes after a partial switch or post-switch health failure', async () => {
  for (const failure of ['switch', 'live-new']) {
    const f = fixture(failure);
    await assert.rejects(cutoverCrmRelease(f.ops, releaseSha), /PREVIOUS_ROUTING_RESTORED/);
    assert.deepEqual(f.live, previous);
    assert.deepEqual(f.events.slice(-3), ['rollback','live-old','unlock']);
  }
});

test('does not report successful rollback when old routes cannot be verified', async () => {
  const f = fixture('live-new');
  f.ops.restorePreviousRouting = async () => { throw new Error('rollback failed'); };
  await assert.rejects(cutoverCrmRelease(f.ops, releaseSha), /PREVIOUS_SERVICE_NOT_VERIFIED/);
});


test('rechecks old services after migration or candidate failure with no switch or automatic database restore', async () => {
  for (const failure of ['migrate', 'candidate']) {
    const f = fixture(failure);
    await assert.rejects(cutoverCrmRelease(f.ops, releaseSha), (error: Error & { backupRef?: string; databaseRollback?: string }) => {
      assert.match(error.message, /BEFORE_SWITCH_PREVIOUS_SERVICE_VERIFIED/);
      assert.equal(error.backupRef, backup.ref);
      assert.equal(error.databaseRollback, 'not_attempted');
      return true;
    });
    assert.deepEqual(f.live, previous);
    assert.deepEqual(f.events.slice(-2), ['live-old','unlock']);
    assert.ok(!f.events.includes('switch') && !f.events.includes('rollback'));
  }
});

test('escalates a failed old-service check even if no route was switched', async () => {
  const f = fixture('candidate');
  f.ops.checkLiveRoutes = async () => { throw new Error('previous services unhealthy'); };
  await assert.rejects(cutoverCrmRelease(f.ops, releaseSha), (error: AggregateError & { backupRef?: string; databaseRollback?: string }) => {
    assert.match(error.message, /PREVIOUS_SERVICE_NOT_VERIFIED/);
    assert.equal(error.backupRef,backup.ref);
    assert.equal(error.databaseRollback,'not_attempted');
    assert.equal(error.errors.length,2);
    return true;
  });
  assert.ok(!f.events.includes('switch'));
});
