import crypto from 'node:crypto';
import { database, transaction } from '../../server/db/connection.ts';

const ENCRYPTION_KEY_ENV = 'CRM_SEPIDAR_CREDENTIALS_ENCRYPTION_KEY';
const FORBIDDEN_HEADERS = new Set(['connection', 'content-length', 'cookie', 'host', 'set-cookie', 'transfer-encoding']);

export interface SepidarCredentialBundle {
  apiKey: string;
  loginToken: string;
}
export interface SepidarCredentialSettingsInput {
  baseUrl: string;
  apiKeyHeaderName: string;
  loginTokenHeaderName: string;
  loginTokenPrefix: string;
  apiKey?: string;
  loginToken?: string;
}
export interface SepidarCredentialSettingsView {
  configured: boolean;
  baseUrl: string;
  apiKeyHeaderName: string;
  loginTokenHeaderName: string;
  loginTokenPrefix: string;
  apiKeyConfigured: boolean;
  loginTokenConfigured: boolean;
  encryptionReady: boolean;
  updatedAt: string | null;
}

export class SepidarCredentialError extends Error {
  constructor(readonly statusCode: number, readonly code: string, message: string) {
    super(message);
    this.name = 'SepidarCredentialError';
  }
}

export function parseSepidarEncryptionKey(value = process.env[ENCRYPTION_KEY_ENV] || ''): Buffer {
  const encoded = String(value).trim();
  if (!encoded) {
    throw new SepidarCredentialError(503, 'SEPIDAR_ENCRYPTION_KEY_REQUIRED', 'کلید رمزنگاری امن سپیدار روی سرور تنظیم نشده است.');
  }
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== encoded.replace(/=+$/, '')) {
    throw new SepidarCredentialError(503, 'SEPIDAR_ENCRYPTION_KEY_INVALID', 'کلید رمزنگاری سپیدار باید یک مقدار Base64 معتبر با ۳۲ بایت باشد.');
  }
  return key;
}

export function isSepidarEncryptionReady(): boolean {
  try {
    parseSepidarEncryptionKey();
    return true;
  } catch {
    return false;
  }
}

export function encryptSepidarCredentialBundle(
  bundle: SepidarCredentialBundle,
  key: Buffer,
): { ciphertext: Buffer; iv: Buffer; authTag: Buffer } {
  if (key.length !== 32) throw new Error('SEPIDAR_AES256_KEY_LENGTH_INVALID');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(bundle), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
}

export function decryptSepidarCredentialBundle(
  encrypted: { ciphertext: Buffer; iv: Buffer; authTag: Buffer },
  key: Buffer,
): SepidarCredentialBundle {
  if (key.length !== 32 || encrypted.iv.length !== 12 || encrypted.authTag.length !== 16) {
    throw new SepidarCredentialError(503, 'SEPIDAR_CREDENTIALS_ENCRYPTION_INVALID', 'ساختار اطلاعات رمزگذاری‌شده سپیدار معتبر نیست.');
  }
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, encrypted.iv);
    decipher.setAuthTag(encrypted.authTag);
    const plaintext = Buffer.concat([decipher.update(encrypted.ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext);
    if (!parsed || typeof parsed.apiKey !== 'string' || typeof parsed.loginToken !== 'string') {
      throw new Error('INVALID_CREDENTIAL_PAYLOAD');
    }
    return { apiKey: parsed.apiKey, loginToken: parsed.loginToken };
  } catch {
    throw new SepidarCredentialError(503, 'SEPIDAR_CREDENTIALS_DECRYPT_FAILED', 'رمزگشایی اطلاعات سپیدار ممکن نشد؛ کلید رمزنگاری سرور را بررسی کنید.');
  }
}

export function validateSepidarCredentialSettings(input: SepidarCredentialSettingsInput) {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(String(input.baseUrl || '').trim());
  } catch {
    throw new SepidarCredentialError(400, 'SEPIDAR_BASE_URL_INVALID', 'آدرس API سپیدار معتبر نیست.');
  }
  if (!['https:', 'http:'].includes(parsedUrl.protocol) || !parsedUrl.hostname || parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw new SepidarCredentialError(400, 'SEPIDAR_BASE_URL_INVALID', 'آدرس API سپیدار باید یک URL معتبر HTTP(S) بدون اطلاعات ورود یا Query باشد.');
  }

  const validateHeader = (value: string, field: string) => {
    const header = String(value || '').trim();
    if (!/^[!#$%&'*+.^_|~0-9A-Za-z-]{1,80}$/.test(header) || FORBIDDEN_HEADERS.has(header.toLowerCase())) {
      throw new SepidarCredentialError(400, field, 'نام هدر احراز هویت معتبر نیست.');
    }
    return header;
  };
  const apiKeyHeaderName = validateHeader(input.apiKeyHeaderName, 'SEPIDAR_API_KEY_HEADER_INVALID');
  const loginTokenHeaderName = validateHeader(input.loginTokenHeaderName, 'SEPIDAR_TOKEN_HEADER_INVALID');
  if (apiKeyHeaderName.toLowerCase() === loginTokenHeaderName.toLowerCase()) {
    throw new SepidarCredentialError(400, 'SEPIDAR_AUTH_HEADERS_MUST_DIFFER', 'هدر API Key و هدر توکن باید متفاوت باشند.');
  }
  const loginTokenPrefix = String(input.loginTokenPrefix ?? '').trim();
  if (!/^[A-Za-z0-9._-]{0,32}$/.test(loginTokenPrefix)) {
    throw new SepidarCredentialError(400, 'SEPIDAR_TOKEN_PREFIX_INVALID', 'پیشوند توکن معتبر نیست.');
  }
  return {
    baseUrl: parsedUrl.toString().replace(/\/+$/, ''),
    apiKeyHeaderName,
    loginTokenHeaderName,
    loginTokenPrefix,
  };
}

function publicView(row: any): SepidarCredentialSettingsView {
  const configured = Boolean(row);
  return {
    configured,
    baseUrl: configured ? String(row.base_url || '') : '',
    apiKeyHeaderName: configured ? String(row.api_key_header_name || '') : 'X-API-Key',
    loginTokenHeaderName: configured ? String(row.login_token_header_name || '') : 'Authorization',
    loginTokenPrefix: configured ? String(row.login_token_prefix ?? '') : 'Bearer',
    apiKeyConfigured: configured,
    loginTokenConfigured: configured,
    encryptionReady: isSepidarEncryptionReady(),
    updatedAt: configured && row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export async function getSepidarCredentialSettings(): Promise<SepidarCredentialSettingsView> {
  const result = await database().query(
    'SELECT base_url,api_key_header_name,login_token_header_name,login_token_prefix,credentials_ciphertext,updated_at ' +
      'FROM crm.sepidar_connection_settings WHERE id=1 LIMIT 1',
  );
  return publicView(result.rows[0]);
}

export async function loadSepidarCredentialBundle() {
  const result = await database().query(
    'SELECT base_url,api_key_header_name,login_token_header_name,login_token_prefix,credentials_ciphertext,credentials_iv,credentials_auth_tag ' +
      'FROM crm.sepidar_connection_settings WHERE id=1 LIMIT 1',
  );
  const row = result.rows[0];
  if (!row) {
    throw new SepidarCredentialError(503, 'SEPIDAR_CREDENTIALS_NOT_CONFIGURED', 'مشخصات دسترسی سپیدار هنوز ذخیره نشده است.');
  }
  const credentials = decryptSepidarCredentialBundle(
    {
      ciphertext: Buffer.from(row.credentials_ciphertext),
      iv: Buffer.from(row.credentials_iv),
      authTag: Buffer.from(row.credentials_auth_tag),
    },
    parseSepidarEncryptionKey(),
  );
  return {
    baseUrl: String(row.base_url),
    apiKeyHeaderName: String(row.api_key_header_name),
    loginTokenHeaderName: String(row.login_token_header_name),
    loginTokenPrefix: String(row.login_token_prefix ?? ''),
    ...credentials,
  };
}

export async function saveSepidarCredentialSettings(
  input: SepidarCredentialSettingsInput,
  actorStaffId: string,
): Promise<SepidarCredentialSettingsView> {
  const settings = validateSepidarCredentialSettings(input);
  const key = parseSepidarEncryptionKey();
  const apiKeyInput = String(input.apiKey || '').trim();
  const loginTokenInput = String(input.loginToken || '').trim();
  if (apiKeyInput.length > 4096 || loginTokenInput.length > 8192) {
    throw new SepidarCredentialError(400, 'SEPIDAR_CREDENTIAL_TOO_LONG', 'طول کلید یا توکن سپیدار بیش از حد مجاز است.');
  }

  await transaction(async (client) => {
    const existing = await client.query(
      'SELECT credentials_ciphertext,credentials_iv,credentials_auth_tag FROM crm.sepidar_connection_settings WHERE id=1 FOR UPDATE',
    );
    let bundle: SepidarCredentialBundle = { apiKey: '', loginToken: '' };
    if (existing.rowCount) {
      const row = existing.rows[0];
      bundle = decryptSepidarCredentialBundle(
        {
          ciphertext: Buffer.from(row.credentials_ciphertext),
          iv: Buffer.from(row.credentials_iv),
          authTag: Buffer.from(row.credentials_auth_tag),
        },
        key,
      );
    }
    if (apiKeyInput) bundle.apiKey = apiKeyInput;
    if (loginTokenInput) bundle.loginToken = loginTokenInput;
    if (!bundle.apiKey || !bundle.loginToken) {
      throw new SepidarCredentialError(400, 'SEPIDAR_BOTH_CREDENTIALS_REQUIRED', 'برای اولین ذخیره، هم API Key و هم توکن ورود از پیش صادرشده لازم است.');
    }

    const encrypted = encryptSepidarCredentialBundle(bundle, key);
    const now = new Date().toISOString();
    await client.query(
      'INSERT INTO crm.sepidar_connection_settings ' +
        '(id,base_url,api_key_header_name,login_token_header_name,login_token_prefix,credentials_ciphertext,credentials_iv,credentials_auth_tag,updated_by,created_at,updated_at) ' +
        'VALUES (1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$9) ' +
        'ON CONFLICT (id) DO UPDATE SET base_url=EXCLUDED.base_url,api_key_header_name=EXCLUDED.api_key_header_name,' +
        'login_token_header_name=EXCLUDED.login_token_header_name,login_token_prefix=EXCLUDED.login_token_prefix,' +
        'credentials_ciphertext=EXCLUDED.credentials_ciphertext,credentials_iv=EXCLUDED.credentials_iv,' +
        'credentials_auth_tag=EXCLUDED.credentials_auth_tag,updated_by=EXCLUDED.updated_by,updated_at=EXCLUDED.updated_at',
      [
        settings.baseUrl,
        settings.apiKeyHeaderName,
        settings.loginTokenHeaderName,
        settings.loginTokenPrefix,
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.authTag,
        actorStaffId,
        now,
      ],
    );
  });
  return getSepidarCredentialSettings();
}
