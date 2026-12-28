import { lstat, readFile } from 'node:fs/promises';
import { fetchAllSepidyarCustomers } from './sepidyarLoginClient.ts';
import { transaction } from '../../server/db/connection.ts';
import { applySepidyarContactSync, planSepidyarContactSync } from './sepidyarContactSync.ts';

type LoginTestConfig = { origin: string; username: string; password: string; intervalSeconds?: number; allowInsecureHttpForTesting?: boolean; applyEnabled?: boolean };
type LoginTestStatus = {
  enabled: boolean;
  state: 'idle' | 'running' | 'ok' | 'failed' | 'disabled';
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  customerCount: number | null;
  nextRetrySeconds: number;
  lastErrorCode: string | null;
};

const CONFIG_PATH = '/workspace/.sepidar-login-test.json';
let status: LoginTestStatus = {
  enabled: false, state: 'idle', lastAttemptAt: null, lastSuccessAt: null,
  customerCount: null, nextRetrySeconds: 30, lastErrorCode: null,
};
let started = false;

export function sepidyarLoginTestWorkerStatus(): Readonly<LoginTestStatus> {
  return { ...status };
}

async function readConfig(): Promise<LoginTestConfig | null> {
  let info;
  try { info = await lstat(CONFIG_PATH); } catch { return null; }
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0) {
    throw new Error('SEPIDYAR_TEST_CONFIG_PERMISSIONS_INVALID');
  }
  const raw = await readFile(CONFIG_PATH, 'utf8');
  if (raw.length > 16_384) throw new Error('SEPIDYAR_TEST_CONFIG_TOO_LARGE');
  const value = JSON.parse(raw) as Partial<LoginTestConfig>;
  if (value.origin !== 'http://78.39.83.109:8585' ||
      typeof value.username !== 'string' || !value.username.trim() || value.username.length > 200 ||
      typeof value.password !== 'string' || !value.password || value.password.length > 500 || value.allowInsecureHttpForTesting !== true) {
    throw new Error('SEPIDYAR_TEST_CONFIG_INVALID');
  }
  const intervalSeconds = value.intervalSeconds ?? 60;
  if (!Number.isInteger(intervalSeconds) || intervalSeconds < 30 || intervalSeconds > 300) {
    throw new Error('SEPIDYAR_TEST_INTERVAL_INVALID');
  }
  return { origin: value.origin, username: value.username, password: value.password, intervalSeconds, applyEnabled: value.applyEnabled === true };
}

/**
 * Temporary read-only connector validation. It authenticates and reads customer
 * pages, but deliberately does not write customer PII or credentials to PostgreSQL.
 * HTTP is restricted to the single operator-approved Sepidyar host and must be
 * explicitly enabled in the server environment.
 */
export function startSepidyarLoginTestWorker(env: NodeJS.ProcessEnv = process.env) {
  const skipReason = started ? 'ALREADY_STARTED'
    : env.CRM_RUNTIME_BACKEND !== 'postgres' ? 'POSTGRES_RUNTIME_REQUIRED'
    : env.CRM_PREVIEW_MODE === '1' ? 'PREVIEW_MODE'
    : env.NODE_ENV !== 'production' ? 'PRODUCTION_MODE_REQUIRED' : null;
  if (skipReason) {
    console.info(JSON.stringify({ event: 'SEPIDYAR_LOGIN_TEST_WORKER_SKIPPED', reason: skipReason }));
    return;
  }
  started = true;
  console.info(JSON.stringify({ event: 'SEPIDYAR_LOGIN_TEST_WORKER_STARTED', runtime: 'postgres', mode: 'production' }));
  let delay = 30_000;

  const tick = async () => {
    console.info(JSON.stringify({ event: 'SEPIDYAR_LOGIN_TEST_SYNC_ATTEMPT', at: new Date().toISOString() }));
    try {
      const config = await readConfig();
      if (!config) {
        console.warn(JSON.stringify({ event: 'SEPIDYAR_LOGIN_TEST_CONFIG_UNAVAILABLE', code: 'CONFIG_NOT_FOUND' }));
        status = { ...status, enabled: false, state: 'disabled', lastErrorCode: 'CONFIG_NOT_FOUND' };
        delay = 60_000;
      } else if (config.allowInsecureHttpForTesting !== true) {
        status = { ...status, enabled: true, state: 'failed', lastErrorCode: 'INSECURE_HTTP_TEST_FLAG_REQUIRED' };
        delay = 300_000;
      } else {
        status = { ...status, enabled: true, state: 'running', lastAttemptAt: new Date().toISOString(), lastErrorCode: null };
        const rows = await fetchAllSepidyarCustomers({
          origin: config.origin,
          username: config.username,
          password: config.password,
          allowInsecureHttpForTesting: true,
        });
        let persistence = 'read_only';
        let imported: { created: number; updated: number; total: number; syncedAt: string } | null = null;
        if (config.applyEnabled) {
          imported = await transaction(async client => {
            const plan = await planSepidyarContactSync(client, rows, config.origin, config.username);
            if (plan.conflict > 0) throw new Error('SEPIDYAR_IMPORT_CONFLICTS_REQUIRE_REVIEW');
            return applySepidyarContactSync(client, rows, config.origin, config.username, plan.digest);
          });
          persistence = 'crm_postgres';
        }
        status = {
          enabled: true, state: 'ok', lastAttemptAt: status.lastAttemptAt,
          lastSuccessAt: new Date().toISOString(), customerCount: rows.length,
          nextRetrySeconds: config.intervalSeconds!, lastErrorCode: null,
        };
        delay = config.intervalSeconds! * 1000;
        // Never log customer names, codes, tokens, credentials, or response bodies.
        process.stdout.write(JSON.stringify({
          event: 'SEPIDYAR_LOGIN_TEST_SYNC_OK',
          customerCount: rows.length,
          at: status.lastSuccessAt,
          persistence,
          created: imported?.created ?? 0,
          updated: imported?.updated ?? 0,
        }) + '\\n');
      }
    } catch (error) {
      const code = error instanceof Error && /^SEPIDYAR_[A-Z0-9_]+$/.test(error.message)
        ? error.message : 'SEPIDYAR_LOGIN_TEST_READ_FAILED';
      status = { ...status, enabled: true, state: 'failed', lastErrorCode: code, nextRetrySeconds: 300 };
      delay = Math.min(Math.max(delay * 2, 60_000), 300_000);
      process.stderr.write(JSON.stringify({ event: 'SEPIDYAR_LOGIN_TEST_SYNC_FAILED', code, at: new Date().toISOString() }) + '\\n');
    }
    status.nextRetrySeconds = Math.round(delay / 1000);
    const timer = setTimeout(() => void tick(), delay);
    timer.unref();
  };

  void tick();
}
