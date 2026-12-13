const sha = /^[a-f0-9]{40}$/;
const hash = /^[a-f0-9]{64}$/;

/**
 * Coordinates a site + CRM release using explicit, verified operation adapters.
 * No CLI, credentials, SSH, or defaults to a live environment.
 * The caller supplies one exclusive release lock across all operations.
 */
export async function cutoverCrmRelease(ops, releaseSha) {
  if (!sha.test(releaseSha || '')) throw new Error('EXPECTED_EXACT_RELEASE_SHA');
  return ops.withReleaseLock(async () => {
    await ops.verifyReleaseEvidence(releaseSha);
    const previous = await ops.captureLiveRouting();
    if (!previous?.website || !previous?.crm) throw new Error('PREVIOUS_ROUTES_REQUIRED');
    // Build/stage both artifacts before making even a planned schema change.
    const candidate = await ops.prepareArtifacts(releaseSha);
    if (candidate?.websiteSha !== releaseSha || candidate.crmSha !== releaseSha) {
      throw new Error('CANDIDATE_ARTIFACT_SHA_MISMATCH');
    }
    const backup = await ops.createVerifiedBackup();
    if (typeof backup?.ref !== 'string' || !backup.ref || !hash.test(backup.sha256 || '') || backup.restoreVerified !== true) {
      throw new Error('VERIFIED_RESTORABLE_BACKUP_REQUIRED');
    }
    // Verify the exact candidate and old-build compatibility in an isolated
    // rehearsal before touching the database that the old routes still use.
    await ops.rehearseCandidateWithMigrations(candidate, previous, releaseSha);
    await ops.assertPreviousRoutesCompatibleWithMigrations(previous, releaseSha);
    let switchStarted = false;
    try {
      await ops.applyOrderedMigrations(releaseSha);
      await ops.checkCandidate(candidate);
      // Treat the switch as started even if the adapter throws halfway through.
      switchStarted = true;
      await ops.switchBothRoutes(candidate);
      await ops.checkLiveRoutes(candidate);
    } catch (releaseError) {
      // A failure before switching still needs a post-migration check of the
      // previous release, because some or all SQL could have been committed.
      try {
        if (switchStarted) await ops.restorePreviousRouting(previous);
        await ops.checkLiveRoutes(previous);
      } catch (rollbackError) {
        const error = new AggregateError([releaseError, rollbackError], 'RELEASE_FAILED_AND_PREVIOUS_SERVICE_NOT_VERIFIED');
        error.backupRef = backup.ref;
        error.databaseRollback = 'not_attempted';
        throw error;
      }
      // Never restore the whole database automatically: that can lose new writes.
      const error = new Error(switchStarted
        ? 'RELEASE_FAILED_PREVIOUS_ROUTING_RESTORED'
        : 'RELEASE_FAILED_BEFORE_SWITCH_PREVIOUS_SERVICE_VERIFIED', { cause: releaseError });
      error.backupRef = backup.ref;
      error.databaseRollback = 'not_attempted';
      throw error;
    }
    return { status: 'verified_cutover', releaseSha, backupRef: backup.ref };
  });
}
