#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const checkNames = [
  'websiteBuild', 'crmBuild', 'portalRegression', 'staffSignIn', 'customerPersistAfterRelogin',
  'websiteProformaRoundTrip', 'denyOtherCustomer', 'mobileUsability', 'backupRestore', 'rollbackRehearsal',
];

const fullSha = /^[a-f0-9]{40}$/;
const sha256 = /^[a-f0-9]{64}$/;

/** Structure and same-release checks only. Evidence authenticity is reviewed separately. */
export function crmReleaseEvidenceProblems(evidence, expectedSha) {
  if (!fullSha.test(expectedSha || '')) return ['EXPECTED_RELEASE_SHA_INVALID'];
  if (!evidence || typeof evidence !== 'object' || evidence.version !== 1) return ['EVIDENCE_FORMAT_INVALID'];
  const issues = [];
  if (evidence.releaseSha !== expectedSha) issues.push('EVIDENCE_RELEASE_SHA_MISMATCH');
  if (evidence.staging?.releaseSha !== expectedSha || evidence.staging?.environment !== 'isolated-staging') {
    issues.push('STAGING_NOT_PINNED_TO_RELEASE');
  }
  for (const key of checkNames) {
    const check = evidence.checks?.[key];
    if (check?.status !== 'passed' || typeof check.proof !== 'string' || !check.proof.trim()) {
      issues.push('UNVERIFIED_' + key);
    }
  }
  if (!sha256.test(evidence.backup?.sha256 || '') || evidence.backup?.restoreVerified !== true) {
    issues.push('BACKUP_RESTORE_EVIDENCE_REQUIRED');
  }
  if (!['disabled', 'verified_get_only'].includes(evidence.sepidarMode)) {
    issues.push('SEPIDAR_MUST_BE_DISABLED_OR_VERIFIED_GET_ONLY');
  }
  if (!['disabled', 'verified'].includes(evidence.paymentMode)) issues.push('PAYMENT_MODE_UNVERIFIED');
  return issues;
}

async function main(args) {
  if (args.length !== 2 || !fullSha.test(args[0])) {
    process.stderr.write('Usage: node ops/check-crm-release-evidence.mjs EXACT_RELEASE_SHA EVIDENCE_FILE\n');
    return 2;
  }
  try {
    const raw = await readFile(args[1], 'utf8');
    const issues = crmReleaseEvidenceProblems(JSON.parse(raw), args[0]);
    if (issues.length) {
      process.stderr.write(issues.join('\n') + '\n');
      return 1;
    }
  } catch {
    process.stderr.write('EVIDENCE_UNREADABLE_OR_INVALID_JSON\n');
    return 1;
  }
  process.stdout.write('EVIDENCE_STRUCTURE_OK; authenticity and cutover authorization still required. No deployment performed.\n');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
