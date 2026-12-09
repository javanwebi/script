import crypto from 'node:crypto';
import type { Request, Response, NextFunction, RequestHandler } from 'express';

const ISSUER = 'sanatpish-crm';
const AUDIENCE = 'sanatpish-site';
const ALLOWED_SCOPES = ['catalog:read','prices:read','stock:read','documents:read','customers:read'];

function base64url(value: string | Buffer) {
  return Buffer.from(value).toString('base64url');
}

function constantTimeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a,b);
}

function credentials() {
  const clientId = String(process.env.SANATPISH_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.SANATPISH_CLIENT_SECRET || '');
  if (!clientId || clientSecret.length < 32) return null;
  return { clientId, clientSecret };
}

function sign(payload: Record<string, unknown>, secret: string) {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify(payload));
  const content = header + '.' + body;
  const signature = crypto.createHmac('sha256',secret).update(content).digest('base64url');
  return content + '.' + signature;
}

function verify(token: string, secret: string) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header,body,signature] = parts;
  const expected = crypto.createHmac('sha256',secret).update(header + '.' + body).digest('base64url');
  if (!constantTimeEqual(signature,expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(body,'base64url').toString('utf8'));
    if (claims.iss !== ISSUER || claims.aud !== AUDIENCE || claims.sub !== 'sanatpish-site') return null;
    if (!Number.isFinite(claims.exp) || claims.exp <= Math.floor(Date.now()/1000)) return null;
    if (!Array.isArray(claims.scope) || claims.scope.some((scope: unknown) => typeof scope !== 'string' || !ALLOWED_SCOPES.includes(scope))) return null;
    return claims as { scope: string[]; exp: number };
  } catch {
    return null;
  }
}

export function createSiteIntegrationTokenHandler(): RequestHandler {
  return (req: Request,res: Response) => {
    res.setHeader('Cache-Control','no-store');
    const config = credentials();
    if (!config) return res.status(503).json({ ok:false,code:'CRM_SITE_BRIDGE_NOT_CONFIGURED' });
    if (String(req.body?.grant_type || '') !== 'client_credentials') {
      return res.status(400).json({ ok:false,code:'UNSUPPORTED_GRANT_TYPE' });
    }
    const header = String(req.headers.authorization || '');
    if (!header.startsWith('Basic ')) return res.status(401).json({ ok:false,code:'CLIENT_AUTH_REQUIRED' });
    let decoded = '';
    try { decoded = Buffer.from(header.slice(6),'base64').toString('utf8'); } catch { /* invalid header */ }
    const separator = decoded.indexOf(':');
    if (separator < 1) return res.status(401).json({ ok:false,code:'CLIENT_AUTH_INVALID' });
    const clientId = decoded.slice(0,separator);
    const clientSecret = decoded.slice(separator+1);
    if (!constantTimeEqual(clientId,config.clientId) || !constantTimeEqual(clientSecret,config.clientSecret)) {
      return res.status(401).json({ ok:false,code:'CLIENT_AUTH_INVALID' });
    }
    const requested = String(req.body?.scope || ALLOWED_SCOPES.join(' ')).split(/\s+/).filter(Boolean);
    if (!requested.length || requested.some(scope => !ALLOWED_SCOPES.includes(scope))) {
      return res.status(400).json({ ok:false,code:'INVALID_SCOPE' });
    }
    const now = Math.floor(Date.now()/1000);
    const expiresIn = 900;
    const accessToken = sign({
      iss: ISSUER,
      aud: AUDIENCE,
      sub: 'sanatpish-site',
      scope: requested,
      iat: now,
      exp: now + expiresIn,
    },config.clientSecret);
    return res.json({ access_token:accessToken,token_type:'Bearer',expires_in:expiresIn,scope:requested.join(' ') });
  };
}

export function requireSiteIntegrationScope(scope: string): RequestHandler {
  return (req: Request,res: Response,next: NextFunction) => {
    res.setHeader('Cache-Control','private, no-store');
    const config = credentials();
    if (!config) return res.status(503).json({ ok:false,code:'CRM_SITE_BRIDGE_NOT_CONFIGURED' });
    const header = String(req.headers.authorization || '');
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const claims = token ? verify(token,config.clientSecret) : null;
    if (!claims) return res.status(401).json({ ok:false,code:'SITE_TOKEN_INVALID' });
    if (!claims.scope.includes(scope)) return res.status(403).json({ ok:false,code:'SITE_SCOPE_REQUIRED' });
    next();
  };
}
