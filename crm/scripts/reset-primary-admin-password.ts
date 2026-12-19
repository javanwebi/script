import { StringDecoder } from 'node:string_decoder';
import fs from 'node:fs/promises';
import path from 'node:path';
import { database, transaction } from '../../server/db/connection.ts';
import { hashPassword } from '../server/security.ts';
import { assertAdoptedCrmDatabase, assertCrmRuntimeDatabase } from '../server/postgresConfig.ts';

declare const __CRM_ADMIN_CREDENTIALS_MIGRATION__: string | undefined;

function readHidden(prompt: string): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('این فرمان باید در ترمینال تعاملی اجرا شود؛ ورودی رمز از pipe پذیرفته نمی‌شود.');
  }
  return new Promise((resolve, reject) => {
    const decoder = new StringDecoder('utf8');
    let value = '';
    let finished = false;
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      input.removeListener('data', onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: Buffer) => {
      for (const char of decoder.write(chunk)) {
        if (char === '\u0003') return finish(new Error('عملیات توسط کاربر لغو شد.'));
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u007f' || char === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        if (char >= ' ' && char !== '\u007f') value += char;
      }
    };
    process.stdout.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

async function main() {
  const first = await readHidden('رمز جدید برای مدیر admin (حداقل ۱۰ کاراکتر): ');
  const second = await readHidden('تکرار رمز جدید: ');
  if (first !== second) throw new Error('رمزها یکسان نیستند.');
  if (first.trim().length === 0 || first.length < 10 || first.length > 128) {
    throw new Error('رمز باید حداقل ۱۰ و حداکثر ۱۲۸ کاراکتر و غیرخالی باشد.');
  }

  const identity = assertCrmRuntimeDatabase();
  if (identity.mode === 'adopted') {
    const client = await database().connect();
    try {
      await assertAdoptedCrmDatabase(client);
    } finally {
      client.release();
    }
  }

  const cwd = path.resolve(process.cwd());
  const crmRoot = path.basename(cwd) === 'crm' ? cwd : path.join(cwd, 'crm');
  const migrationPath = path.join(crmRoot, 'database/migrations/0009_crm_admin_credentials.sql');
  const migrationSql = typeof __CRM_ADMIN_CREDENTIALS_MIGRATION__ !== 'undefined'
    ? __CRM_ADMIN_CREDENTIALS_MIGRATION__
    : await fs.readFile(migrationPath, 'utf8');
  await database().query(migrationSql);

  const passwordHash = hashPassword(first);
  const now = new Date().toISOString();
  const result = await transaction(async (client) => {
    const admins = await client.query(
      'SELECT id, username, is_active FROM crm.staff_users WHERE username = $1 AND is_primary_admin IS TRUE FOR UPDATE',
      ['admin'],
    );
    if (admins.rows.length !== 1) {
      throw new Error('باید دقیقاً یک مدیر اصلی با نام کاربری admin وجود داشته باشد؛ هیچ حسابی تغییر نکرد.');
    }
    const admin = admins.rows[0];
    if (admin.is_active !== true) throw new Error('حساب مدیر اصلی admin غیرفعال است؛ هیچ تغییری انجام نشد.');

    const updated = await client.query(
      'UPDATE crm.staff_users SET password_hash = $1, password_reset_token_hash = NULL, password_reset_expires_at = NULL, updated_at = $2, revision = revision + 1 WHERE id = $3 AND username = $4 AND is_primary_admin IS TRUE RETURNING id, username',
      [passwordHash, now, admin.id, 'admin'],
    );
    if (updated.rowCount !== 1) throw new Error('به‌روزرسانی حساب مدیر اصلی دقیقاً یک ردیف را تغییر نداد.');

    const revoked = await client.query(
      'UPDATE crm.user_sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL',
      [now, admin.id],
    );
    return { username: updated.rows[0].username, revokedSessions: revoked.rowCount || 0 };
  });

  console.log('ADMIN_PASSWORD_RESET_SUCCESS');
  console.log('USERNAME=' + result.username);
  console.log('REVOKED_CRM_SESSIONS=' + result.revokedSessions);
  console.log('DATABASE=' + identity.databaseName);
  console.log('اکنون با نام کاربری admin و رمز جدید وارد شوید.');
}

main().catch((error: unknown) => {
  console.error('ADMIN_PASSWORD_RESET_FAILED:', error instanceof Error ? error.message : 'خطای ناشناخته');
  process.exitCode = 1;
});
