import crypto from 'crypto';
import net from 'net';
import path from 'path';

const PRIVATE_HOSTNAME_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^169\.254\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /\.local$/i,
  /\.internal$/i,
  /^metadata\.google\.internal$/i,
];

export function validateExternalHttpUrl(rawUrl: string): { valid: boolean; error?: string; url?: URL } {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, error: 'آدرس URL وارد نشده است.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: 'فرمت آدرس URL نامعتبر است (باید با https:// شروع شود).' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'تنها پروتکل‌های HTTP و HTTPS مجاز هستند.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { valid: false, error: 'نام دامنه نامعتبر است.' };
  }

  for (const pattern of PRIVATE_HOSTNAME_PATTERNS) {
    if (pattern.test(host)) {
      return {
        valid: false,
        error: 'ارسال درخواست به آدرس‌های شبکه داخلی یا محلی به دلایل امنیتی مجاز نیست.',
      };
    }
  }

  if (net.isIP(host)) {
    if (
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host === '::1' ||
      host === '0.0.0.0' ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80')
    ) {
      return {
        valid: false,
        error: 'آدرس IP خصوصی یا داخلی مجاز نیست.',
      };
    }
  }

  return { valid: true, url: parsed };
}

export function generateUuid(): string {
  return crypto.randomUUID();
}

export function generateApiKey(prefix = 'sp_live'): { plaintext: string; hash: string; preview: string } {
  const token = crypto.randomBytes(24).toString('hex');
  const plaintext = `${prefix}_${token}`;
  const hash = hashSecret(plaintext);
  const preview = `${prefix}_${token.slice(0, 6)}••••${token.slice(-4)}`;
  return { plaintext, hash, preview };
}

export function generatePortalToken(): string {
  return `prt_${crypto.randomBytes(16).toString('hex')}`;
}

export function hashOneTimeToken(token: string): string {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

const RUNTIME_SESSION_SECRET =
  process.env.CRM_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export function generateSessionToken(): { plaintext: string; tokenHash: string } {
  const raw = crypto.randomBytes(32).toString('base64url');
  const plaintext = `sps_${raw}`;
  const tokenHash = hashSessionToken(plaintext);
  return { plaintext, tokenHash };
}

export function hashSessionToken(plaintext: string): string {
  return crypto
    .createHmac('sha256', RUNTIME_SESSION_SECRET)
    .update(plaintext)
    .digest('hex');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashSecret(secret: string): string {
  const salt = process.env.API_SECRET_SALT || 'sanatpish-crm-sha256-v1';
  return crypto.createHash('sha256').update(`${salt}:${secret}`).digest('hex');
}

export function verifySecretHash(candidate: string, expectedHash: string): boolean {
  if (!candidate || !expectedHash) return false;
  const candidateHash = hashSecret(candidate);
  const bufA = Buffer.from(candidateHash, 'utf8');
  const bufB = Buffer.from(expectedHash, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signWebhookPayload(payload: string, secret: string): string {
  const effectiveSecret = secret || process.env.SANATPISH_WEBHOOK_SECRET || 'sanatpish-default-hmac';
  return `sha256=${crypto.createHmac('sha256', effectiveSecret).update(payload).digest('hex')}`;
}

export function verifyWebhookSignature(
  payload: string,
  signatureHeader: string,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;
  const expected = signWebhookPayload(payload, secret);
  const bufA = Buffer.from(signatureHeader.trim(), 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function maskSecret(value?: string): string {
  if (!value) return '';
  if (value.length <= 8) return '••••••••';
  return `${value.slice(0, 4)}••••••••${value.slice(-4)}`;
}

export function normalizeDigits(input: string): string {
  if (!input) return '';
  const persian = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const arabic = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  let out = String(input);
  for (let i = 0; i < 10; i++) {
    out = out.replace(new RegExp(persian[i], 'g'), String(i));
    out = out.replace(new RegExp(arabic[i], 'g'), String(i));
  }
  return out.trim();
}

export function resolveSafeChildPath(baseDir: string, fileName: string): string | null {
  const cleanName = path.basename(String(fileName || '').trim());
  if (!cleanName || cleanName === '.' || cleanName === '..') return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleanName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;
  return resolvedTarget;
}

// In-memory sliding-window rate limiter for login and sensitive API endpoints
interface RateEntry {
  count: number;
  resetAt: number;
  lockedUntil?: number;
}

const loginAttempts = new Map<string, RateEntry>();
const apiRateBuckets = new Map<string, RateEntry>();

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry) return { allowed: true };
  if (entry.lockedUntil && entry.lockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  if (entry.resetAt < now) {
    loginAttempts.delete(key);
    return { allowed: true };
  }
  return { allowed: true };
}

export function recordLoginFailure(key: string): { locked: boolean; attemptsLeft: number } {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = 5;
  const existing = loginAttempts.get(key);
  if (!existing || existing.resetAt < now) {
    loginAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return { locked: false, attemptsLeft: maxAttempts - 1 };
  }
  existing.count += 1;
  if (existing.count >= maxAttempts) {
    existing.lockedUntil = now + windowMs;
    loginAttempts.set(key, existing);
    return { locked: true, attemptsLeft: 0 };
  }
  loginAttempts.set(key, existing);
  return { locked: false, attemptsLeft: maxAttempts - existing.count };
}

export function clearLoginFailures(key: string): void {
  loginAttempts.delete(key);
}

export function checkApiRateLimit(
  key: string,
  maxRequests = 180,
  windowMs = 60_000
): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const existing = apiRateBuckets.get(key);
  if (!existing || existing.resetAt < now) {
    apiRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: maxRequests - 1 };
  }
  existing.count += 1;
  apiRateBuckets.set(key, existing);
  if (existing.count > maxRequests) {
    return { allowed: false, remaining: 0 };
  }
  return { allowed: true, remaining: maxRequests - existing.count };
}
