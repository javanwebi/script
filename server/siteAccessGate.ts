import type { Express, Request, RequestHandler } from 'express';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { database, databaseEnabled } from './db/connection';
import { getPortalIdentity } from '../api/portal';
import {registerPrivateIntegrationApi} from './db/privateIntegrationApi';
import { registerCrmReadOnlyApi } from './db/crmReadOnlyApi';

const ACCESS_COOKIE = 'sanat_site_access';
const ACCESS_COOKIE_TTL_SECONDS = 7 * 24 * 60 * 60;
const SETTINGS_CACHE_MS = 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;

export type SiteAccessSettings = {
  enabled: boolean;
  passwordHash: string | null;
  passwordSalt: string | null;
  version: number;
  updatedAt: string | null;
};

type LoginAttempt = { count: number; resetAt: number };
const loginAttempts = new Map<string, LoginAttempt>();
let settingsCache: { expiresAt: number; value: SiteAccessSettings } | undefined;
const developmentSecret = randomBytes(48).toString('hex');

export function invalidateSiteAccessSettingsCache() {
  settingsCache = undefined;
}

export async function readSiteAccessSettings(force = false): Promise<SiteAccessSettings> {
  if (!databaseEnabled()) throw new Error('Site access settings require the production PostgreSQL database.');
  if (!force && settingsCache && Date.now() < settingsCache.expiresAt) return settingsCache.value;

  const result = await database().query(
    `select site_access_enabled,site_access_password_hash,site_access_password_salt,
            site_access_version,site_access_updated_at
       from public.system_settings order by id limit 1`
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  const value: SiteAccessSettings = row ? {
    enabled: row.site_access_enabled !== false,
    passwordHash: typeof row.site_access_password_hash === 'string' ? row.site_access_password_hash : null,
    passwordSalt: typeof row.site_access_password_salt === 'string' ? row.site_access_password_salt : null,
    version: Math.max(1, Number(row.site_access_version) || 1),
    updatedAt: row.site_access_updated_at ? new Date(String(row.site_access_updated_at)).toISOString() : null,
  } : {
    enabled: true,
    passwordHash: null,
    passwordSalt: null,
    version: 1,
    updatedAt: null,
  };
  settingsCache = { expiresAt: Date.now() + SETTINGS_CACHE_MS, value };
  return value;
}

export function hashSiteAccessPassword(password: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifySiteAccessPassword(password: string, salt: string, expectedHash: string): boolean {
  try {
    if (!password || !salt || !/^[a-f0-9]{32}$/i.test(salt) || !/^[a-f0-9]{128}$/i.test(expectedHash)) return false;
    const actual = scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function sessionSecret(): string {
  const configured = [process.env.SITE_ACCESS_SESSION_SECRET, process.env.PORTAL_SESSION_SECRET].map(value => String(value || '').trim()).find(value => value.length >= 32) || '';
  if (configured.length >= 32) return configured;
  if (process.env.NODE_ENV === 'production') throw new Error('SITE_ACCESS_SESSION_SECRET or PORTAL_SESSION_SECRET must contain at least 32 characters.');
  return developmentSecret;
}

function signPayload(payload: string): string {
  return createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
}

// Only a server-side deploy process can mint this short-lived, domain-separated
// proof. It is never issued by an HTTP route and does not authorize admin APIs.
export function createSiteAccessDeploymentProbe(now = Date.now()): string {
  const expires = Math.floor(now / 1000) + 600;
  return `${expires}.${signPayload('deployment-probe:' + expires)}`;
}
export function verifySiteAccessDeploymentProbe(token: string, now = Date.now()): boolean {
  try {
    const [expiry, signature, extra] = token.split('.');
    if (!expiry || !signature || extra || !/^\d+$/.test(expiry)) return false;
    const seconds = Math.floor(now / 1000), expires = Number(expiry);
    if (!Number.isSafeInteger(expires) || expires <= seconds || expires > seconds + 600) return false;
    const expected = Buffer.from(signPayload('deployment-probe:' + expiry));
    const provided = Buffer.from(signature);
    return expected.length === provided.length && timingSafeEqual(expected, provided);
  } catch { return false; }
}

function cookieFromHeader(header: string | undefined): string {
  if (!header) return '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === ACCESS_COOKIE) return rest.join('=');
  }
  return '';
}

export function createSiteAccessCookie(version: number, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({
    version,
    exp: Math.floor(now / 1000) + ACCESS_COOKIE_TTL_SECONDS,
  })).toString('base64url');
  return `${payload}.${signPayload(payload)}`;
}

export function verifySiteAccessCookie(token: string, version: number, now = Date.now()): boolean {
  try {
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra) return false;
    const expected = Buffer.from(signPayload(payload));
    const provided = Buffer.from(signature);
    if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return false;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { version?: unknown; exp?: unknown };
    return Number(claims.version) === version &&
      Number.isFinite(Number(claims.exp)) &&
      Number(claims.exp) > Math.floor(now / 1000);
  } catch {
    return false;
  }
}

export async function isSiteAccessRequestAuthorized(
  request: Pick<IncomingMessage, 'headers'>
): Promise<boolean> {
  if (process.env.NODE_ENV !== 'production' && process.env.SITE_ACCESS_GATE_DEV !== 'true') return true;
  const settings = await readSiteAccessSettings();
  if (!settings.enabled) return true;
  if (!settings.passwordHash || !settings.passwordSalt) return false;
  return verifySiteAccessCookie(cookieFromHeader(request.headers.cookie), settings.version);
}

function cookieOptions(maxAge: number): string {
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
}

function originIsSame(req: Request): boolean {
  const origin = req.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === String(req.get('host') || '').toLowerCase();
  } catch {
    return false;
  }
}

function renderAccessPage(options: { passwordConfigured: boolean; unavailable?: boolean }): string {
  const message = options.unavailable
    ? 'سرویس دسترسی موقتاً در دسترس نیست. لطفاً کمی بعد تلاش کنید.'
    : options.passwordConfigured
      ? 'برای ورود به نسخه آزمایشی صنعت پیش، رمز دسترسی را وارد کنید.'
      : 'مدیر سایت هنوز رمز مشترک را تنظیم نکرده است. برای فعال‌شدن ورود، مدیر باید از پنل مدیریت رمز را ثبت کند.';
  const form = options.passwordConfigured ? `
    <form id="site-access-form" class="form">
      <label for="site-password">رمز عبور دسترسی</label>
      <input id="site-password" name="password" type="password" autocomplete="current-password" required maxlength="128" autofocus>
      <button id="submit-button" type="submit">ورود به صنعت پیش</button>
      <p id="form-error" class="error" role="alert" aria-live="polite"></p>
    </form>
    <script>
      const form=document.getElementById('site-access-form');
      const button=document.getElementById('submit-button');
      const error=document.getElementById('form-error');
      form.addEventListener('submit',async event=>{
        event.preventDefault();error.textContent='';button.disabled=true;button.textContent='در حال بررسی…';
        try{
          const password=document.getElementById('site-password').value;
          const response=await fetch('/api/site-access/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});
          const data=await response.json();
          if(!response.ok)throw new Error(data.message||'رمز عبور صحیح نیست.');
          window.location.reload();
        }catch(reason){error.textContent=reason instanceof Error?reason.message:'ورود انجام نشد.';}
        finally{button.disabled=false;button.textContent='ورود به صنعت پیش';}
      });
    </script>` : `
    <div class="notice">${options.unavailable ? 'لطفاً بعداً دوباره تلاش کنید.' : 'دسترسی عمومی تا ثبت رمز توسط مدیر بسته باقی می‌ماند.'}</div>`;
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="theme-color" content="#f6f3ed">
<title>دسترسی محدود | صنعت پیش</title>
<style>
*{box-sizing:border-box}html,body{margin:0;min-height:100%;font-family:Vazirmatn,Tahoma,Arial,sans-serif}
body{min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at 85% 10%,rgba(229,107,30,.12),transparent 38%),#f6f3ed;color:#343b45}
.card{width:min(100%,440px);padding:36px 30px;border:1px solid #e7e2da;border-radius:26px;background:#fff;box-shadow:0 24px 70px rgba(40,45,52,.08)}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:28px}
.mark{width:44px;height:44px;display:grid;place-items:center;border-radius:14px;background:#e56b1e;color:#fff;font-weight:900;font-size:19px}
.brand strong{display:block;font-size:17px;font-weight:900}.brand small{display:block;margin-top:4px;color:#8c929a;font-size:10px;letter-spacing:1.4px}
h1{margin:0;font-size:22px;font-weight:900;line-height:1.8}
p.lead{margin:9px 0 25px;color:#7d858f;font-size:13px;line-height:2}
.form{display:grid;gap:11px}.form label{font-size:12px;font-weight:800;color:#555d67}
input{width:100%;height:50px;padding:0 14px;border:1px solid #dfe3e8;border-radius:12px;outline:none;font:inherit;direction:ltr;text-align:left}
input:focus{border-color:#e56b1e;box-shadow:0 0 0 4px rgba(229,107,30,.1)}
button{height:50px;margin-top:5px;border:0;border-radius:12px;background:#e56b1e;color:#fff;font:inherit;font-size:13px;font-weight:900;cursor:pointer}
button:disabled{opacity:.6;cursor:wait}.error{min-height:20px;margin:0;color:#b42318;font-size:12px}
.notice{padding:15px;border-radius:13px;background:#fff6ed;color:#8a4a1d;font-size:12px;line-height:2}
.foot{margin-top:27px;padding-top:17px;border-top:1px solid #f0f0f0;color:#a0a5ac;font-size:10px;text-align:center}
</style>
</head>
<body>
<main class="card">
<div class="brand"><span class="mark">ص</span><div><strong>صنعت پیش</strong><small>SANAT PISH · PRIVATE PREVIEW</small></div></div>
<h1>دسترسی به سایت محدود است</h1>
<p class="lead">${message}</p>
${form}
<div class="foot">نسخه آزمایشی صنعت پیش · دسترسی با تأیید مدیر سامانه</div>
</main>
</body>
</html>`;
}

function isAdminUiPath(path: string): boolean {
  return path === '/admin' || path.startsWith('/admin/');
}

function isAdminStaticPath(path: string): boolean {
  return path.startsWith('/assets/') || path.startsWith('/images/brand/') ||
    path === '/favicon.ico' || path === '/vite.svg';
}

async function isAdminOrStaff(req: Request): Promise<boolean> {
  try {
    const identity = await getPortalIdentity(req);
    return identity.admin === true || identity.staff === true;
  } catch {
    return false;
  }
}

function validWorkerToken(req: Request): boolean {
  const token = String(process.env.PART_RECOGNITION_WORKER_TOKEN || '').trim();
  if (!token || token.length < 16) return false;
  const expected = Buffer.from(`Bearer ${token}`);
  const provided = Buffer.from(String(req.get('authorization') || ''));
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

async function bypassForAdminBootstrap(req: Request): Promise<boolean> {
  if (req.path === '/api/portal') {
    if (req.method === 'GET') return true; // The portal handler returns only the current session's own safe view.
    if (req.method === 'POST' && req.body?.action === 'admin_login') return true;
    return isAdminOrStaff(req);
  }
  if (req.path === '/api/runtime') {
    if (req.method === 'GET' && String(req.query.includeProducts ?? '1') === '0') return true; // Admin shell bootstrap without catalog products.
    return isAdminOrStaff(req);
  }
  if (req.path.startsWith('/api/admin/')) return true; // Each admin endpoint performs its own server-side authorization.
  if (req.path.startsWith('/api/catalog/')) return isAdminOrStaff(req);
  if (req.path === '/api/ai/part-catalog-search' && req.method === 'POST') return validWorkerToken(req);
  return false;
}

export function siteAccessGateMiddleware(): RequestHandler {
  return (req, res, next) => {
    if (process.env.NODE_ENV !== 'production' && process.env.SITE_ACCESS_GATE_DEV !== 'true') return next();
    if (isAdminUiPath(req.path) || isAdminStaticPath(req.path) || req.path === '/api/health' ||
        req.path.startsWith('/api/site-access/')) return next();

    void (async () => {
      if (await bypassForAdminBootstrap(req)) return next();
      let settings: SiteAccessSettings;
      try {
        settings = await readSiteAccessSettings();
      } catch {
        res.setHeader('Cache-Control', 'no-store');
        if (req.path.startsWith('/api/')) {
          return res.status(503).json({ success: false, code: 'SITE_ACCESS_UNAVAILABLE', message: 'سرویس دسترسی موقتاً در دسترس نیست.' });
        }
        return res.status(503).type('html').send(renderAccessPage({ passwordConfigured: false, unavailable: true }));
      }
      if (!settings.enabled || verifySiteAccessDeploymentProbe(req.get('x-sanat-deploy-probe') || '') || await isSiteAccessRequestAuthorized(req)) return next();

      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      if (req.path.startsWith('/api/')) {
        return res.status(423).json({ success: false, code: 'SITE_ACCESS_REQUIRED', message: 'برای دسترسی به سایت، رمز ورود نسخه آزمایشی را وارد کنید.' });
      }
      return res.status(423).type('html').send(renderAccessPage({
        passwordConfigured: Boolean(settings.passwordHash && settings.passwordSalt),
      }));
    })().catch(() => {
      if (res.headersSent) return;
      res.setHeader('Cache-Control', 'no-store');
      if (req.path.startsWith('/api/')) return res.status(503).json({ success: false, code: 'SITE_ACCESS_UNAVAILABLE' });
      return res.status(503).type('html').send(renderAccessPage({ passwordConfigured: false, unavailable: true }));
    });
  };
}

export async function registerSiteAccessGateRoutes(app: Express) {
  // The private integration namespace authenticates its own bearer tokens and must
  // be registered before the storefront preview gate. It never disables that gate.
  registerPrivateIntegrationApi(app);
  registerCrmReadOnlyApi(app);
  app.get('/api/site-access/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const settings = await readSiteAccessSettings();
      return res.json({
        success: true,
        enabled: settings.enabled,
        passwordConfigured: Boolean(settings.passwordHash && settings.passwordSalt),
        authorized: !settings.enabled || await isSiteAccessRequestAuthorized(req),
      });
    } catch {
      return res.status(503).json({ success: false, code: 'SITE_ACCESS_UNAVAILABLE' });
    }
  });

  app.post('/api/site-access/login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!originIsSame(req)) return res.status(403).json({ success: false, message: 'مبدأ درخواست معتبر نیست.' });
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password || password.length > 128) return res.status(400).json({ success: false, message: 'رمز عبور معتبر نیست.' });

    const ip = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 100);
    const now = Date.now();
    for (const [key, value] of loginAttempts) if (value.resetAt <= now) loginAttempts.delete(key);
    const attempt = loginAttempts.get(ip);
    if (attempt && attempt.count >= LOGIN_MAX_ATTEMPTS && attempt.resetAt > now) {
      res.setHeader('Retry-After', String(Math.ceil((attempt.resetAt - now) / 1000)));
      return res.status(429).json({ success: false, message: 'تعداد تلاش‌ها بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید.' });
    }

    try {
      const settings = await readSiteAccessSettings();
      if (!settings.enabled) return res.json({ success: true, disabled: true });
      if (!settings.passwordHash || !settings.passwordSalt) {
        return res.status(503).json({ success: false, message: 'مدیر هنوز رمز دسترسی سایت را تنظیم نکرده است.' });
      }
      if (!verifySiteAccessPassword(password, settings.passwordSalt, settings.passwordHash)) {
        const current = attempt && attempt.resetAt > now ? attempt : { count: 0, resetAt: now + LOGIN_WINDOW_MS };
        current.count += 1;
        loginAttempts.set(ip, current);
        return res.status(401).json({ success: false, message: 'رمز عبور صحیح نیست.' });
      }
      loginAttempts.delete(ip);
      res.setHeader('Set-Cookie', `${ACCESS_COOKIE}=${createSiteAccessCookie(settings.version)}; ${cookieOptions(ACCESS_COOKIE_TTL_SECONDS)}`);
      return res.json({ success: true });
    } catch {
      return res.status(503).json({ success: false, message: 'سرویس دسترسی موقتاً در دسترس نیست.' });
    }
  });

  app.post('/api/site-access/logout', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Set-Cookie', `${ACCESS_COOKIE}=; ${cookieOptions(0)}`);
    return res.json({ success: true });
  });
}
