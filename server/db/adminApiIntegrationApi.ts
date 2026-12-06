import type { Express, Request, Response } from 'express';
import { createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { isIP } from 'node:net';
import { database } from './connection';
import { API_INTEGRATION_SCOPES, isApiIntegrationScope } from '../../src/services/apiIntegrationScopes';

type SecurityActor = { id: string; name: string; email: string; phone: string };
type AdminDependencies = {
  securityOwner: (req: Request) => Promise<SecurityActor>;
  securityAudit: (actor: SecurityActor, action: string, target: string, details: string) => Promise<void>;
  securityFailure: (res: Response, error: unknown) => unknown;
  securityError: (status: number, message: string) => Error;
};

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const cleanString = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function makeCredentials() {
  const clientId = 'spc_' + randomBytes(12).toString('base64url');
  const clientSecret = 'spc_sec_' + randomBytes(32).toString('base64url');
  const salt = randomBytes(16);
  const hash = scryptSync(clientSecret, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex');
  return { clientId, clientSecret, salt: salt.toString('base64url'), hash };
}

function parseScopes(value: unknown, error: AdminDependencies['securityError']): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > API_INTEGRATION_SCOPES.length) {
    throw error(400, 'حداقل یک و حداکثر تمام مجوزهای معتبر را انتخاب کنید.');
  }
  const scopes = [...new Set(value)];
  if (scopes.some(scope => !isApiIntegrationScope(scope))) throw error(400, 'یکی از مجوزهای انتخاب‌شده معتبر نیست.');
  return scopes as string[];
}

function parseAllowedIps(value: unknown, error: AdminDependencies['securityError']): string[] {
  if (value === undefined || value === null || value === '') return [];
  const input = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\s,;]+/) : null;
  if (!input || input.length > 50) throw error(400, 'فهرست IP مجاز معتبر نیست؛ حداکثر ۵۰ آدرس وارد کنید.');
  const ips = [...new Set(input.map(item => cleanString(item, 80)).filter(Boolean))];
  if (ips.some(ip => isIP(ip) === 0)) throw error(400, 'یکی از IPها معتبر نیست. فقط IPv4 یا IPv6 دقیق وارد کنید.');
  return ips;
}

function parseExpiry(value: unknown, error: AdminDependencies['securityError']): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw error(400, 'تاریخ انقضای کلید معتبر نیست.');
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp <= Date.now() || timestamp > Date.now() + 5 * 365 * 24 * 60 * 60 * 1000) {
    throw error(400, 'تاریخ انقضا باید در آینده و حداکثر تا پنج سال آینده باشد.');
  }
  return new Date(timestamp).toISOString();
}

function safeClient(row: Record<string, any>) {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    name: String(row.name),
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    allowedIps: Array.isArray(row.allowed_ips) ? row.allowed_ips : [],
    active: row.is_active === true,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  };
}

function sendFailure(res: Response, deps: AdminDependencies, error: unknown) {
  return deps.securityFailure(res, error);
}

export function registerAdminApiIntegrationRoutes(app: Express, deps: AdminDependencies) {
  app.get('/api/admin/api-integrations/clients', async (req, res) => {
    try {
      await deps.securityOwner(req);
      res.setHeader('Cache-Control', 'private,no-store');
      const result = await database().query(
        'select id,client_id,name,scopes,allowed_ips,is_active,expires_at,last_used_at,created_at from app_private.api_integration_clients order by created_at desc limit 200'
      );
      return res.json({ success: true, clients: result.rows.map(safeClient), scopes: API_INTEGRATION_SCOPES });
    } catch (error) {
      return sendFailure(res, deps, error);
    }
  });

  app.get('/api/admin/api-integrations/events', async (req, res) => {
    try {
      await deps.securityOwner(req);
      res.setHeader('Cache-Control', 'private,no-store');
      const limit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 30)));
      const result = await database().query(
        `select e.id,e.event_type,e.method,e.path,e.status_code,e.ip_address,e.created_at,
                c.name as client_name,c.client_id
           from app_private.api_integration_events e
           left join app_private.api_integration_clients c on c.id=e.client_pk
          order by e.created_at desc,e.id desc limit $1`,
        [limit]
      );
      return res.json({ success: true, events: result.rows });
    } catch (error) {
      return sendFailure(res, deps, error);
    }
  });

  app.post('/api/admin/api-integrations/clients', async (req, res) => {
    try {
      const actor = await deps.securityOwner(req);
      const name = cleanString(req.body?.name, 80);
      if (name.length < 2) throw deps.securityError(400, 'نام اتصال باید حداقل دو نویسه داشته باشد.');
      const scopes = parseScopes(req.body?.scopes, deps.securityError);
      const allowedIps = parseAllowedIps(req.body?.allowedIps, deps.securityError);
      const expiresAt = parseExpiry(req.body?.expiresAt, deps.securityError);
      const credentials = makeCredentials();
      const result = await database().query(
        `insert into app_private.api_integration_clients
          (id,client_id,name,secret_salt,secret_hash,scopes,allowed_ips,is_active,expires_at,created_by)
         values($1,$2,$3,$4,$5,$6,$7,true,$8,$9)
         returning id,client_id,name,scopes,allowed_ips,is_active,expires_at,last_used_at,created_at`,
        [randomUUID(), credentials.clientId, name, credentials.salt, credentials.hash, scopes, allowedIps, expiresAt, actor.id]
      );
      const client = safeClient(result.rows[0]);
      await deps.securityAudit(actor, 'ایجاد کلید API خصوصی', 'api_integration_client', client.clientId);
      return res.status(201).json({
        success: true,
        client,
        credentials: { clientId: credentials.clientId, clientSecret: credentials.clientSecret },
        secretShownOnce: true,
        tokenUrl: '/api/v1/auth/token',
      });
    } catch (error) {
      return sendFailure(res, deps, error);
    }
  });

  app.patch('/api/admin/api-integrations/clients/:id', async (req, res) => {
    try {
      const actor = await deps.securityOwner(req);
      const id = String(req.params.id || '');
      if (!uuidPattern.test(id)) throw deps.securityError(400, 'شناسه اتصال معتبر نیست.');
      const current = await database().query(
        'select id,name,scopes,allowed_ips,is_active,expires_at from app_private.api_integration_clients where id=$1 limit 1',
        [id]
      );
      if (!current.rows[0]) throw deps.securityError(404, 'اتصال موردنظر پیدا نشد.');
      const row = current.rows[0];
      const name = req.body?.name === undefined ? String(row.name) : cleanString(req.body.name, 80);
      if (name.length < 2) throw deps.securityError(400, 'نام اتصال باید حداقل دو نویسه داشته باشد.');
      const scopes = req.body?.scopes === undefined ? row.scopes as string[] : parseScopes(req.body.scopes, deps.securityError);
      const allowedIps = req.body?.allowedIps === undefined ? row.allowed_ips as string[] : parseAllowedIps(req.body.allowedIps, deps.securityError);
      const isActive = req.body?.isActive === undefined ? row.is_active === true : req.body.isActive;
      if (typeof isActive !== 'boolean') throw deps.securityError(400, 'وضعیت اتصال معتبر نیست.');
      const expiresAt = req.body?.expiresAt === undefined
        ? (row.expires_at ? new Date(row.expires_at).toISOString() : null)
        : parseExpiry(req.body.expiresAt, deps.securityError);
      const result = await database().query(
        `update app_private.api_integration_clients
            set name=$2,scopes=$3,allowed_ips=$4,is_active=$5,expires_at=$6,updated_at=now()
          where id=$1
          returning id,client_id,name,scopes,allowed_ips,is_active,expires_at,last_used_at,created_at`,
        [id, name, scopes, allowedIps, isActive, expiresAt]
      );
      await database().query('update app_private.api_integration_tokens set revoked_at=now() where client_pk=$1 and revoked_at is null', [id]);
      const client = safeClient(result.rows[0]);
      await deps.securityAudit(actor, 'ویرایش مجوز اتصال API', 'api_integration_client', client.clientId + '; active=' + isActive);
      return res.json({ success: true, client });
    } catch (error) {
      return sendFailure(res, deps, error);
    }
  });

  app.post('/api/admin/api-integrations/clients/:id/rotate', async (req, res) => {
    try {
      const actor = await deps.securityOwner(req);
      const id = String(req.params.id || '');
      if (!uuidPattern.test(id)) throw deps.securityError(400, 'شناسه اتصال معتبر نیست.');
      const credentials = makeCredentials();
      const result = await database().query(
        `update app_private.api_integration_clients
            set secret_salt=$2,secret_hash=$3,updated_at=now()
          where id=$1 and is_active=true
          returning id,client_id,name,scopes,allowed_ips,is_active,expires_at,last_used_at,created_at`,
        [id, credentials.salt, credentials.hash]
      );
      if (!result.rows[0]) throw deps.securityError(404, 'اتصال فعال موردنظر پیدا نشد.');
      await database().query('update app_private.api_integration_tokens set revoked_at=now() where client_pk=$1 and revoked_at is null', [id]);
      const client = safeClient(result.rows[0]);
      await deps.securityAudit(actor, 'تعویض رمز محرمانه API', 'api_integration_client', client.clientId);
      return res.json({
        success: true,
        client,
        credentials: { clientId: credentials.clientId, clientSecret: credentials.clientSecret },
        secretShownOnce: true,
        tokenUrl: '/api/v1/auth/token',
      });
    } catch (error) {
      return sendFailure(res, deps, error);
    }
  });

  app.delete('/api/admin/api-integrations/clients/:id', async (req, res) => {
    try {
      const actor = await deps.securityOwner(req);
      const id = String(req.params.id || '');
      if (!uuidPattern.test(id)) throw deps.securityError(400, 'شناسه اتصال معتبر نیست.');
      const result = await database().query(
        'update app_private.api_integration_clients set is_active=false,updated_at=now() where id=$1 returning client_id',
        [id]
      );
      if (!result.rows[0]) throw deps.securityError(404, 'اتصال موردنظر پیدا نشد.');
      await database().query('update app_private.api_integration_tokens set revoked_at=now() where client_pk=$1 and revoked_at is null', [id]);
      await deps.securityAudit(actor, 'لغو دسترسی API', 'api_integration_client', String(result.rows[0].client_id));
      return res.json({ success: true, revoked: true });
    } catch (error) {
      return sendFailure(res, deps, error);
    }
  });
}
