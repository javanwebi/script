import type { Express, Request, Response } from 'express';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { database, databaseEnabled, adoptedSchema } from './connection';

type IntegrationClient = {
  id: string;
  client_id: string;
  name: string;
  scopes: string[];
  allowed_ips: string[];
  expires_at: string | null;
  is_active: boolean;
};

type AuthenticatedIntegration = {
  id: string;
  clientId: string;
  name: string;
  scopes: string[];
  expiresAt: string;
};

const TOKEN_TTL_SECONDS = 900;
const TOKEN_PREFIX = 'spat_';
const tokenAttempts = new Map<string, { count: number; resetAt: number }>();

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const normalizeIp = (value: string) => value.startsWith('::ffff:') ? value.slice(7) : value;
const requestIp = (req: Request) => normalizeIp(String(req.ip || req.socket.remoteAddress || 'unknown'));

function apiError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function databaseReady() {
  if (!databaseEnabled() || !adoptedSchema()) throw apiError(503, 'پایگاه داده اصلی صنعت پیش آماده نیست.');
}

function responseError(res: Response, error: unknown) {
  const item = error as { status?: number; message?: string };
  const status = Number.isInteger(item?.status) ? Number(item.status) : 503;
  if (status >= 500) console.error('[Private API]', error instanceof Error ? error.name : 'service-unavailable');
  if (res.headersSent) return res.destroy();
  return res.status(status).json({
    success: false,
    code: status === 401 ? 'INVALID_API_CREDENTIALS' : status === 403 ? 'API_SCOPE_FORBIDDEN' : 'API_REQUEST_FAILED',
    message: status < 500 ? String(item?.message || 'درخواست معتبر نیست.') : 'سرویس API موقتاً در دسترس نیست.',
  });
}

function verifyClientSecret(secret: string, saltText: string, expectedHex: string): boolean {
  try {
    const salt = Buffer.from(saltText, 'base64url');
    const expected = Buffer.from(expectedHex, 'hex');
    if (salt.length < 16 || expected.length !== 64) return false;
    const actual = scryptSync(secret, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function allowlistedIp(client: IntegrationClient, ip: string): boolean {
  const allowed = Array.isArray(client.allowed_ips) ? client.allowed_ips : [];
  return allowed.length === 0 || allowed.includes(ip);
}

function rateLimitToken(req: Request, res: Response): boolean {
  const key = requestIp(req);
  const now = Date.now();
  for (const [ip, entry] of tokenAttempts) if (entry.resetAt <= now) tokenAttempts.delete(ip);
  const current = tokenAttempts.get(key);
  if (!current || current.resetAt <= now) {
    tokenAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  current.count += 1;
  if (current.count <= 12) return true;
  res.setHeader('Retry-After', String(Math.max(1, Math.ceil((current.resetAt - now) / 1000))));
  res.status(429).json({ success: false, code: 'TOKEN_RATE_LIMITED', message: 'تعداد تلاش دریافت توکن بیش از حد مجاز است.' });
  return false;
}

async function writeEvent(clientPk: string | null, eventType: string, method: string, path: string, statusCode: number, ip: string) {
  try {
    await database().query(
      'insert into app_private.api_integration_events(client_pk,event_type,method,path,status_code,ip_address) values($1,$2,$3,$4,$5,$6)',
      [clientPk, eventType, method.slice(0, 12), path.slice(0, 180), statusCode, ip.slice(0, 100)]
    );
  } catch {
    console.warn('[Private API] Audit event could not be stored');
  }
}

async function exchangeCredentials(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  if (!rateLimitToken(req, res)) return;
  try {
    databaseReady();
    const grantType = typeof req.body?.grant_type === 'string' ? req.body.grant_type : '';
    const clientId = typeof req.body?.client_id === 'string' ? req.body.client_id.trim() : '';
    const clientSecret = typeof req.body?.client_secret === 'string' ? req.body.client_secret : '';
    if (grantType !== 'client_credentials' || !/^spc_[A-Za-z0-9_-]{8,80}$/.test(clientId) ||
        clientSecret.length < 24 || clientSecret.length > 180) {
      throw apiError(400, 'مشخصات احراز هویت معتبر نیست.');
    }

    const result = await database().query(
      'select id,client_id,name,secret_salt,secret_hash,scopes,allowed_ips,expires_at,is_active from app_private.api_integration_clients where client_id=$1 limit 1',
      [clientId]
    );
    const client = result.rows[0] as (IntegrationClient & { secret_salt: string; secret_hash: string }) | undefined;
    if (!client || client.is_active !== true ||
        (client.expires_at && new Date(client.expires_at).getTime() <= Date.now()) ||
        !verifyClientSecret(clientSecret, client.secret_salt, client.secret_hash)) {
      throw apiError(401, 'شناسه یا رمز محرمانه اتصال صحیح نیست.');
    }

    const ip = requestIp(req);
    if (!allowlistedIp(client, ip)) throw apiError(403, 'IP این سرور در فهرست مجاز این اتصال نیست.');

    const accessToken = TOKEN_PREFIX + randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);
    await database().query(
      'insert into app_private.api_integration_tokens(client_pk,token_hash,scopes,expires_at,created_ip) values($1,$2,$3,$4,$5)',
      [client.id, sha256(accessToken), client.scopes, expiresAt.toISOString(), ip]
    );
    await database().query('update app_private.api_integration_clients set last_used_at=now() where id=$1', [client.id]);
    await writeEvent(client.id, 'token_issued', req.method, '/api/v1/auth/token', 200, ip);

    return res.status(200).json({
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: TOKEN_TTL_SECONDS,
      scope: client.scopes.join(' '),
      created_at: new Date().toISOString(),
    });
  } catch (error) {
    const status = Number((error as { status?: number })?.status || 503);
    await writeEvent(null, 'token_failed', req.method, '/api/v1/auth/token', status, requestIp(req));
    return responseError(res, error);
  }
}

async function authenticateIntegration(req: Request): Promise<AuthenticatedIntegration> {
  databaseReady();
  const header = String(req.get('authorization') || '');
  const match = /^Bearer\s+(spat_[A-Za-z0-9_-]{35,100})$/.exec(header);
  if (!match) throw apiError(401, 'توکن دسترسی معتبر ارسال نشده است.');

  const result = await database().query(
    `select t.id as token_id,t.scopes,t.expires_at as token_expires_at,
            c.id,c.client_id,c.name,c.allowed_ips,c.is_active,c.expires_at as client_expires_at
       from app_private.api_integration_tokens t
       join app_private.api_integration_clients c on c.id=t.client_pk
      where t.token_hash=$1 and t.revoked_at is null and t.expires_at>now()
      limit 1`,
    [sha256(match[1])]
  );
  const row = result.rows[0];
  if (!row || row.is_active !== true ||
      (row.client_expires_at && new Date(row.client_expires_at).getTime() <= Date.now())) {
    throw apiError(401, 'توکن دسترسی منقضی یا غیرفعال شده است.');
  }

  const client = row as IntegrationClient;
  const ip = requestIp(req);
  if (!allowlistedIp(client, ip)) throw apiError(403, 'IP این سرور در فهرست مجاز این اتصال نیست.');

  await database().query('update app_private.api_integration_tokens set last_used_at=now() where id=$1', [row.token_id]);
  await database().query('update app_private.api_integration_clients set last_used_at=now() where id=$1', [row.id]);
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    name: String(row.name),
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    expiresAt: new Date(row.token_expires_at).toISOString(),
  };
}

function requireScope(identity: AuthenticatedIntegration, scope: string) {
  if (!identity.scopes.includes(scope)) throw apiError(403, 'این کلید مجوز لازم برای این عملیات را ندارد: ' + scope);
}

export function registerPrivateIntegrationApi(app: Express) {
  app.post('/api/v1/auth/token', (req, res) => { void exchangeCredentials(req, res); });

  app.get('/api/v1/integrations/me', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const identity = await authenticateIntegration(req);
      await writeEvent(identity.id, 'identity_read', req.method, req.path, 200, requestIp(req));
      return res.json({
        success: true,
        client: { clientId: identity.clientId, name: identity.name, scopes: identity.scopes },
        tokenExpiresAt: identity.expiresAt,
      });
    } catch (error) {
      const status = Number((error as { status?: number })?.status || 503);
      return responseError(res, error);
    }
  });

  app.get('/api/v1/integrations/ping', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const identity = await authenticateIntegration(req);
      requireScope(identity, 'integration:health:read');
      await writeEvent(identity.id, 'health_check', req.method, req.path, 200, requestIp(req));
      return res.json({ success: true, status: 'ok', apiVersion: 'v1', time: new Date().toISOString() });
    } catch (error) {
      const status = Number((error as { status?: number })?.status || 503);
      await writeEvent(null, 'request_failed', req.method, req.path, status, requestIp(req));
      return responseError(res, error);
    }
  });

  // Keep the private namespace closed by default: every unimplemented route is a 404,
  // never a fall-through into the storefront preview gate or another API handler.
  app.use('/api/v1', (_req, res) => res.status(404).json({
    success: false,
    code: 'API_ENDPOINT_NOT_FOUND',
    message: 'این مسیر API هنوز پیاده‌سازی نشده است.',
  }));
}
