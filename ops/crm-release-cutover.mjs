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
    // Old releases keep serving until cutover, and must remain usable after rollback.
    await ops.assertPreviousRoutesCompatibleWithMigrations(previous, releaseSha);
    await ops.applyOrderedMigrations(releaseSha);
    await ops.checkCandidate(candidate);
    try {
      // Treat the switch as started even if the adapter throws halfway through.
      await ops.switchBothRoutes(candidate);
      await ops.checkLiveRoutes(candidate);
    } catch (releaseError) {
      try {
        await ops.restorePreviousRouting(previous);
        await ops.checkLiveRoutes(previous);
      } catch (rollbackError) {
        throw new AggregateError([releaseError, rollbackError], 'RELEASE_FAILED_AND_ROUTING_ROLLBACK_NOT_VERIFIED');
      }
      // Never restore the whole database automatically: that can lose new writes.
      throw new Error('RELEASE_FAILED_PREVIOUS_ROUTING_RESTORED', { cause: releaseError });
    }
    return { status: 'verified_cutover', releaseSha, backupRef: backup.ref };
  });
}
