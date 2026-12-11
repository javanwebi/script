import test from 'node:test';
import assert from 'node:assert/strict';
import { crmReleaseEvidenceProblems } from '../ops/check-crm-release-evidence.mjs';

const releaseSha = 'a'.repeat(40);
const checks = Object.fromEntries([
  'websiteBuild', 'crmBuild', 'portalRegression', 'staffSignIn', 'customerPersistAfterRelogin',
  'websiteProformaRoundTrip', 'denyOtherCustomer', 'mobileUsability', 'backupRestore', 'rollbackRehearsal',
].map((check) => [check, { status: 'passed', proof: 'synthetic-test-proof' }]));
const valid = {
  version: 1, releaseSha, staging: { releaseSha, environment: 'isolated-staging' }, checks,
  backup: { sha256: 'b'.repeat(64), restoreVerified: true }, sepidarMode: 'disabled', paymentMode: 'disabled',
};

test('a same-release evidence record accepts independent CRM with payment and Sepidar disabled', () => {
  assert.deepEqual(crmReleaseEvidenceProblems(valid, releaseSha), []);
});

test('wrong revision, production-as-staging, missing workflow check, and unverified external services block readiness', () => {
  assert.deepEqual(crmReleaseEvidenceProblems({
    ...valid, releaseSha: 'b'.repeat(40), staging: { releaseSha, environment: 'production' },
    checks: { ...checks, websiteProformaRoundTrip: { status: 'passed', proof: '   ' } },
    backup: { ...valid.backup, restoreVerified: false }, sepidarMode: 'read_write', paymentMode: 'mock',
  }, releaseSha), [
    'EVIDENCE_RELEASE_SHA_MISMATCH', 'STAGING_NOT_PINNED_TO_RELEASE', 'UNVERIFIED_websiteProformaRoundTrip',
    'BACKUP_RESTORE_EVIDENCE_REQUIRED', 'SEPIDAR_MUST_BE_DISABLED_OR_VERIFIED_GET_ONLY', 'PAYMENT_MODE_UNVERIFIED',
  ]);
});
