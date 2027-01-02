import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { crmRuntimeDatabaseMode } from './postgresConfig.ts';
import { requireStaffAuth as requireAdoptedStaffAuth, createAuthRouter as createAdoptedAuthRouter } from './adoptedAuth.ts';
export const usesAdoptedAuth = () => crmRuntimeDatabaseMode(process.env) === 'adopted';
import {
  appendSecurityAuditLogInDb,
  CommercialLimits,
  CrmActionKey,
  CrmDatabase,
  CrmModuleKey,
  crmRepo,
  DataScopeType,
  ModulePermissionMap,
  StaffUserRecord,
} from './db.ts';
import {
  checkApiRateLimit,
  checkLoginRateLimit,
  clearLoginFailures,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  recordLoginFailure,
  verifyPassword,
} from './security.ts';

export interface EffectiveStaffContext {
  user: StaffUserRecord;
  sessionId: string;
  roleCodes: string[];
  roleNames: string[];
  isSuperAdmin: boolean;
  permissions: ModulePermissionMap;
  dataScope: DataScopeType;
  commercialLimits: CommercialLimits;
}

declare global {
  namespace Express {
    interface Request {
      staffAuth?: EffectiveStaffContext;
    }
  }
}

export function computeEffectiveStaffContext(
  db: CrmDatabase,
  user: StaffUserRecord,
  sessionId: string
): EffectiveStaffContext {
  const userRoles = db.roles.filter((r) => user.roleIds.includes(r.id));
  const roleCodes = userRoles.map((r) => r.code);
  const roleNames = userRoles.map((r) => r.name);
  const isSuperAdmin = Boolean(user.isPrimaryAdmin) || roleCodes.includes('super_admin');

  const mergedPermissions: ModulePermissionMap = {};
  const addActions = (map?: ModulePermissionMap) => {
    if (!map) return;
    for (const [mod, acts] of Object.entries(map) as [CrmModuleKey, CrmActionKey[]][]) {
      if (!Array.isArray(acts)) continue;
      const existing = new Set<CrmActionKey>(mergedPermissions[mod] || []);
      for (const a of acts) existing.add(a);
      mergedPermissions[mod] = Array.from(existing);
    }
  };

  for (const r of userRoles) addActions(r.permissions);
  addActions(user.permissionOverrides);

  const limits: CommercialLimits = {
    maxDiscountPercent: user.commercialLimits?.maxDiscountPercent ?? 0,
    minPricePercentOfBase: user.commercialLimits?.minPricePercentOfBase ?? 100,
    maxDealAmount: user.commercialLimits?.maxDealAmount ?? 0,
    canApproveCredit: Boolean(user.commercialLimits?.canApproveCredit || isSuperAdmin),
    canApprovePayment: Boolean(user.commercialLimits?.canApprovePayment || isSuperAdmin),
    canIssueFinalInvoice: Boolean(user.commercialLimits?.canIssueFinalInvoice || isSuperAdmin),
    canViewFinancials: Boolean(user.commercialLimits?.canViewFinancials || isSuperAdmin),
    canViewCostAndProfit: Boolean(user.commercialLimits?.canViewCostAndProfit || isSuperAdmin),
  };

  return {
    user,
    sessionId,
    roleCodes,
    roleNames,
    isSuperAdmin,
    permissions: mergedPermissions,
    dataScope: isSuperAdmin ? 'all' : user.dataScope || 'own',
    commercialLimits: limits,
  };
}

export function hasStaffPermission(
  ctx: EffectiveStaffContext | undefined,
  moduleKey: CrmModuleKey,
  action: CrmActionKey
): boolean {
  if (!ctx) return false;
  if (ctx.isSuperAdmin) return true;
  const actions = ctx.permissions[moduleKey] || [];
  return actions.includes(action);
}

export function canEditFinanceSettings(ctx: EffectiveStaffContext | undefined): boolean {
  return hasStaffPermission(ctx, 'finance', 'edit');
}

export function sanitizeStaffUserForClient(u: StaffUserRecord) {
  return {
    id: u.id,
    fullName: u.fullName,
    username: u.username,
    email: u.email,
    mobile: u.mobile,
    jobTitle: u.jobTitle,
    departmentId: u.departmentId,
    roleIds: u.roleIds,
    permissionOverrides: u.permissionOverrides || {},
    dataScope: u.dataScope,
    commercialLimits: u.commercialLimits,
    isActive: u.isActive,
    isPrimaryAdmin: Boolean(u.isPrimaryAdmin),
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    revision: u.revision,
  };
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function ensureEnvAdminIfConfigured() {
  const envPass = (process.env.CRM_ADMIN_INITIAL_PASSWORD || '').trim();
  if (!envPass) return;
  const db = crmRepo.read();
  const existingAdmin = db.users.find((u) => u.isPrimaryAdmin || u.username === 'admin');
  if (!existingAdmin) {
    const now = new Date().toISOString();
    crmRepo.update((d) => {
      d.users.push({
        id: 'usr-primary-admin',
        fullName: 'مدیر مجموعه (صنعت‌پیش)',
        username: 'admin',
        email: 'admin@sanatpish.com',
        mobile: d.sellerProfile.phone || '',
        jobTitle: 'مدیر مجموعه',
        departmentId: 'dept-management',
        roleIds: ['role-super-admin'],
        dataScope: 'all',
        commercialLimits: {
          maxDiscountPercent: 100,
          minPricePercentOfBase: 0,
          maxDealAmount: 0,
          canApproveCredit: true,
          canApprovePayment: true,
          canIssueFinalInvoice: true,
          canViewFinancials: true,
          canViewCostAndProfit: true,
        },
        passwordHash: hashPassword(envPass),
        isActive: true,
        isPrimaryAdmin: true,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      });
      d.meta.adminClaimed = true;
    });
  }
}

export function isFirstRunSetupRequired(): boolean {
  ensureEnvAdminIfConfigured();
  const db = crmRepo.read();
  if ((process.env.CRM_ADMIN_INITIAL_PASSWORD || '').trim()) {
    return false;
  }
  return db.users.length === 0;
}

export function requireStaffAuth(req: Request, res: Response, next: NextFunction) {
  if (usesAdoptedAuth()) return requireAdoptedStaffAuth(req,res,next);
  ensureEnvAdminIfConfigured();

  const ip = getClientIp(req);
  const rate = checkApiRateLimit(`api:${ip}`, 360, 60_000);
  if (!rate.allowed) {
    return res.status(429).json({
      ok: false,
      error: 'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی صبر کنید.',
    });
  }

  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      ok: false,
      code: 'AUTH_REQUIRED',
      requiresSetup: isFirstRunSetupRequired(),
      error: 'برای دسترسی به سامانه CRM ابتدا وارد حساب کاربری خود شوید.',
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ ok: false, code: 'AUTH_REQUIRED', error: 'توکن نشست نامعتبر است.' });
  }

  const tokenHash = hashSessionToken(token);
  const db = crmRepo.read();
  const session = db.userSessions.find(
    (s) => s.tokenHash === tokenHash && !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now()
  );

  if (!session) {
    return res.status(401).json({
      ok: false,
      code: 'SESSION_INVALID',
      error: 'نشست شما منقضی یا لغو شده است. لطفاً مجدداً وارد شوید.',
    });
  }

  const user = db.users.find((u) => u.id === session.userId);
  if (!user || !user.isActive) {
    return res.status(403).json({
      ok: false,
      code: 'ACCOUNT_DISABLED',
      error: 'حساب کاربری غیرفعال است. با مدیر مجموعه تماس بگیرید.',
    });
  }

  // lastActiveAt is written at login/session renewal, not on every API read.
  // Mutating the shared userSessions snapshot for every GET turns harmless
  // parallel bootstrap/notification requests into conflicting PostgreSQL writes.
  req.staffAuth = computeEffectiveStaffContext(db, user, session.id);
  next();
}

export function requirePermission(moduleKey: CrmModuleKey, action: CrmActionKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ctx = req.staffAuth;
    if (!ctx) {
      return res.status(401).json({ ok: false, error: 'احراز هویت انجام نشده است.' });
    }
    if (!hasStaffPermission(ctx, moduleKey, action)) {
      crmRepo.update((d) => {
        appendSecurityAuditLogInDb(d, {
          userId: ctx.user.id,
          userName: ctx.user.fullName,
          action: `${moduleKey}:${action}`,
          module: moduleKey,
          status: 'denied',
          ipAddress: getClientIp(req),
          reason: 'عدم وجود مجوز در نقش یا دسترسی کاربر',
        });
      });
      return res.status(403).json({
        ok: false,
        code: 'FORBIDDEN',
        error: `شما مجوز انجام این عملیات (${moduleKey} / ${action}) را ندارید.`,
      });
    }
    next();
  };
}

export function checkCommercialAuthority(
  ctx: EffectiveStaffContext,
  opts: { discountPercent?: number; dealAmount?: number }
): { allowed: boolean; violationType?: 'discount_limit' | 'deal_amount_limit'; allowedLimit?: number; requestedValue?: number; message?: string } {
  if (ctx.isSuperAdmin) return { allowed: true };
  const maxDisc = ctx.commercialLimits.maxDiscountPercent ?? 0;
  if (opts.discountPercent !== undefined && opts.discountPercent > maxDisc) {
    return {
      allowed: false,
      violationType: 'discount_limit',
      allowedLimit: maxDisc,
      requestedValue: opts.discountPercent,
      message: `درصد تخفیف (${opts.discountPercent}%) از سقف مجاز شما (${maxDisc}%) بیشتر است و نیازمند تایید مدیر است.`,
    };
  }
  const maxAmt = ctx.commercialLimits.maxDealAmount ?? 0;
  if (maxAmt > 0 && opts.dealAmount !== undefined && opts.dealAmount > maxAmt) {
    return {
      allowed: false,
      violationType: 'deal_amount_limit',
      allowedLimit: maxAmt,
      requestedValue: opts.dealAmount,
      message: `مبلغ معامله از سقف اختیار تجاری شما بیشتر است و نیازمند تایید مدیر است.`,
    };
  }
  return { allowed: true };
}

export function filterRecordsByDataScope<T extends { owner?: string; assignedExpert?: string; assignedUserId?: string; createdBy?: string }>(
  ctx: EffectiveStaffContext,
  records: T[],
  db: CrmDatabase
): T[] {
  if (ctx.isSuperAdmin || ctx.dataScope === 'all') return records;
  const myName = ctx.user.fullName.trim();
  const myId = ctx.user.id;

  if (ctx.dataScope === 'department' && ctx.user.departmentId) {
    const deptUsers = db.users.filter((u) => u.departmentId === ctx.user.departmentId);
    const deptIds = new Set(deptUsers.map((u) => u.id));
    const deptNames = new Set(deptUsers.map((u) => u.fullName.trim()));
    return records.filter(
      (r) =>
        (r.assignedUserId && deptIds.has(r.assignedUserId)) ||
        (r.owner && deptNames.has(r.owner.trim())) ||
        (r.assignedExpert && deptNames.has(r.assignedExpert.trim())) ||
        (r.createdBy && deptNames.has(r.createdBy.trim()))
    );
  }

  return records.filter(
    (r) =>
      r.assignedUserId === myId ||
      r.owner?.trim() === myName ||
      r.assignedExpert?.trim() === myName ||
      r.createdBy?.trim() === myName
  );
}

export function createAuthRouter(): Router {
  const router = Router();
  const requireSuperAdminMutation = (req: Request, res: Response): boolean => {
    if (req.staffAuth?.isSuperAdmin) return true;
    res.status(403).json({
      ok: false,
      code: 'PRIVILEGE_DELEGATION_FORBIDDEN',
      error: 'ایجاد کاربر یا تغییر نقش، مجوزها، واحد سازمانی و حدود اختیارات فقط برای مدیر ارشد مجاز است.',
    });
    return false;
  };

  if (usesAdoptedAuth()) {
    router.use(createAdoptedAuthRouter());
  } else {
  // Public auth status check
  router.get('/api/auth/status', (_req, res) => {
    const requiresSetup = isFirstRunSetupRequired();
    const db = crmRepo.read();
    res.json({
      ok: true,
      requiresSetup,
      envAdminConfigured: Boolean((process.env.CRM_ADMIN_INITIAL_PASSWORD || '').trim()),
      companyName: db.systemSettings?.companyName || 'صنعت‌پیش / قطعه سرام',
    });
  });

  // One-time first-run admin setup/claim route (locks permanently once claimed or env secret is set)
  router.post('/api/auth/setup-admin', (req, res) => {
    if (!isFirstRunSetupRequired()) {
      return res.status(409).json({
        ok: false,
        error: 'حساب مدیر ارشد قبلاً راه‌اندازی شده است. لطفاً از صفحه ورود استفاده کنید.',
      });
    }

    const { fullName, username, email, password } = req.body || {};
    const cleanName = String(fullName || 'حامد ریسمانیان').trim();
    const cleanUsername = String(username || 'admin').trim().toLowerCase();
    const cleanEmail = String(email || 'admin@sanatpish.com').trim().toLowerCase();
    const cleanPassword = String(password || '');

    if (cleanPassword.length < 8) {
      return res.status(400).json({
        ok: false,
        error: 'رمز عبور مدیر باید حداقل ۸ کاراکتر باشد.',
      });
    }

    const now = new Date().toISOString();
    const { plaintext, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    let createdUser!: StaffUserRecord;
    let sessionId = `sess-${crypto.randomUUID()}`;

    crmRepo.update((d) => {
      if (d.users.length > 0) {
        throw new Error('حساب مدیر قبلاً ایجاد شده است.');
      }
      createdUser = {
        id: 'usr-primary-admin',
        fullName: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        mobile: d.sellerProfile.phone || '',
        jobTitle: 'مدیر مجموعه',
        departmentId: 'dept-management',
        roleIds: ['role-super-admin'],
        dataScope: 'all',
        commercialLimits: {
          maxDiscountPercent: 100,
          minPricePercentOfBase: 0,
          maxDealAmount: 0,
          canApproveCredit: true,
          canApprovePayment: true,
          canIssueFinalInvoice: true,
          canViewFinancials: true,
          canViewCostAndProfit: true,
        },
        passwordHash: hashPassword(cleanPassword),
        isActive: true,
        isPrimaryAdmin: true,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      d.users.push(createdUser);
      if (!d.settingsLists.salesReps.includes(cleanName)) {
        d.settingsLists.salesReps.unshift(cleanName);
      }
      d.meta.adminClaimed = true;
      d.userSessions.unshift({
        id: sessionId,
        userId: createdUser.id,
        tokenHash,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 180),
        ipAddress: getClientIp(req),
        createdAt: now,
        lastActiveAt: now,
        expiresAt,
      });
      appendSecurityAuditLogInDb(d, {
        userId: createdUser.id,
        userName: createdUser.fullName,
        action: 'admin_first_run_setup',
        module: 'auth',
        status: 'success',
        ipAddress: getClientIp(req),
        details: `حساب مدیر ارشد (${cleanUsername}) با موفقیت ایجاد و فعال شد.`,
      });
    });

    const db = crmRepo.read();
    const ctx = computeEffectiveStaffContext(db, createdUser, sessionId);
    res.status(201).json({
      ok: true,
      token: plaintext,
      expiresAt,
      user: sanitizeStaffUserForClient(createdUser),
      effective: {
        roleCodes: ctx.roleCodes,
        roleNames: ctx.roleNames,
        isSuperAdmin: ctx.isSuperAdmin,
        permissions: ctx.permissions,
        dataScope: ctx.dataScope,
        commercialLimits: ctx.commercialLimits,
      },
    });
  });

  // Login
  router.post('/api/auth/login', (req, res) => {
    ensureEnvAdminIfConfigured();
    const { identifier, password } = req.body || {};
    const cleanId = String(identifier || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    const ip = getClientIp(req);
    const rateKey = `${ip}:${cleanId || 'empty'}`;

    const rateCheck = checkLoginRateLimit(rateKey);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        ok: false,
        error: `تلاش‌های ناموفق بیش از حد مجاز بوده است. لطفاً ${rateCheck.retryAfterSec} ثانیه دیگر مجدداً تلاش کنید.`,
      });
    }

    if (!cleanId || !cleanPass) {
      return res.status(400).json({ ok: false, error: 'نام کاربری/ایمیل و رمز عبور الزامی است.' });
    }

    const db = crmRepo.read();
    const user = db.users.find(
      (u) => u.username.toLowerCase() === cleanId || u.email.toLowerCase() === cleanId
    );

    const envPass = (process.env.CRM_ADMIN_INITIAL_PASSWORD || '').trim();
    const isEnvOverrideMatch =
      Boolean(user?.isPrimaryAdmin) && Boolean(envPass) && cleanPass === envPass;
    const isHashMatch = user ? verifyPassword(cleanPass, user.passwordHash) : false;

    if (!user || (!isHashMatch && !isEnvOverrideMatch)) {
      const fail = recordLoginFailure(rateKey);
      crmRepo.update((d) => {
        appendSecurityAuditLogInDb(d, {
          userId: user?.id,
          userName: user?.fullName || cleanId,
          action: 'login_failed',
          module: 'auth',
          status: 'failed',
          ipAddress: ip,
          reason: fail.locked ? 'قفل موقت به دلیل تلاش‌های ناموفق متوالی' : 'رمز عبور یا نام کاربری نادرست',
        });
      });
      return res.status(401).json({
        ok: false,
        error: fail.locked
          ? 'حساب به دلیل ۵ تلاش ناموفق به مدت ۱۵ دقیقه محدود شد.'
          : `نام کاربری یا رمز عبور نادرست است (${fail.attemptsLeft} تلاش باقی‌مانده).`,
      });
    }

    if (!user.isActive) {
      return res.status(403).json({ ok: false, error: 'حساب کاربری غیرفعال است.' });
    }

    clearLoginFailures(rateKey);
    const now = new Date().toISOString();
    const { plaintext, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const sessionId = `sess-${crypto.randomUUID()}`;

    crmRepo.update((d) => {
      const target = d.users.find((u) => u.id === user.id);
      if (target) target.lastLoginAt = now;
      d.userSessions.unshift({
        id: sessionId,
        userId: user.id,
        tokenHash,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 180),
        ipAddress: ip,
        createdAt: now,
        lastActiveAt: now,
        expiresAt,
      });
      if (d.userSessions.length > 200) {
        d.userSessions = d.userSessions.slice(0, 200);
      }
      appendSecurityAuditLogInDb(d, {
        userId: user.id,
        userName: user.fullName,
        action: 'login_success',
        module: 'auth',
        status: 'success',
        ipAddress: ip,
      });
    });

    const freshDb = crmRepo.read();
    const ctx = computeEffectiveStaffContext(freshDb, user, sessionId);
    res.json({
      ok: true,
      token: plaintext,
      expiresAt,
      user: sanitizeStaffUserForClient(user),
      effective: {
        roleCodes: ctx.roleCodes,
        roleNames: ctx.roleNames,
        isSuperAdmin: ctx.isSuperAdmin,
        permissions: ctx.permissions,
        dataScope: ctx.dataScope,
        commercialLimits: ctx.commercialLimits,
      },
    });
  });

  // Current authenticated profile
  router.get('/api/auth/me', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    res.json({
      ok: true,
      user: sanitizeStaffUserForClient(ctx.user),
      sessionId: ctx.sessionId,
      effective: {
        roleCodes: ctx.roleCodes,
        roleNames: ctx.roleNames,
        isSuperAdmin: ctx.isSuperAdmin,
        permissions: ctx.permissions,
        dataScope: ctx.dataScope,
        commercialLimits: ctx.commercialLimits,
      },
    });
  });

  // Logout current session
  router.post('/api/auth/logout', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    crmRepo.update((d) => {
      const s = d.userSessions.find((item) => item.id === ctx.sessionId);
      if (s) s.revokedAt = new Date().toISOString();
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'logout',
        module: 'auth',
        status: 'success',
        ipAddress: getClientIp(req),
      });
    });
    res.json({ ok: true });
  });

  // Change own password
  router.post('/api/auth/change-password', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const { currentPassword, newPassword } = req.body || {};
    if (!verifyPassword(String(currentPassword || ''), ctx.user.passwordHash)) {
      return res.status(400).json({ ok: false, error: 'رمز عبور فعلی نادرست است.' });
    }
    if (String(newPassword || '').length < 8) {
      return res.status(400).json({ ok: false, error: 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد.' });
    }
    crmRepo.update((d) => {
      const u = d.users.find((item) => item.id === ctx.user.id);
      if (u) {
        u.passwordHash = hashPassword(String(newPassword));
        u.updatedAt = new Date().toISOString();
        u.revision = (u.revision || 1) + 1;
      }
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'password_changed',
        module: 'auth',
        status: 'success',
        ipAddress: getClientIp(req),
      });
    });
    res.json({ ok: true });
  });

  // List active sessions (admin sees all, user sees own)
  router.get('/api/auth/sessions', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const canManageAll = ctx.isSuperAdmin || hasStaffPermission(ctx, 'staff', 'edit');
    const sessions = db.userSessions
      .filter((s) => !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now())
      .filter((s) => canManageAll || s.userId === ctx.user.id)
      .map((s) => {
        const owner = db.users.find((u) => u.id === s.userId);
        return {
          id: s.id,
          userId: s.userId,
          userName: owner?.fullName || 'نامشخص',
          username: owner?.username || '',
          userAgent: s.userAgent,
          ipAddress: s.ipAddress,
          createdAt: s.createdAt,
          lastActiveAt: s.lastActiveAt,
          expiresAt: s.expiresAt,
          isCurrent: s.id === ctx.sessionId,
        };
      });
    res.json({ ok: true, data: sessions });
  });

  // Revoke session
  router.delete('/api/auth/sessions/:id', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.userSessions.find((s) => s.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'نشست یافت نشد.' });
    const canManageAll = ctx.isSuperAdmin || hasStaffPermission(ctx, 'staff', 'edit');
    if (!canManageAll && target.userId !== ctx.user.id) {
      return res.status(403).json({ ok: false, error: 'مجوز لغو نشست کاربر دیگر را ندارید.' });
    }
    crmRepo.update((d) => {
      const s = d.userSessions.find((item) => item.id === req.params.id);
      if (s) s.revokedAt = new Date().toISOString();
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'session_revoked',
        module: 'staff',
        entityId: target.id,
        status: 'success',
        ipAddress: getClientIp(req),
      });
    });
    res.json({ ok: true });
  });

  // ==================== STAFF, ROLES & DEPARTMENTS ====================
  router.get('/api/crm/staff', requireStaffAuth, requirePermission('staff', 'view'), (_req, res) => {
    const db = crmRepo.read();
    res.json({
      ok: true,
      data: {
        users: db.users.map(sanitizeStaffUserForClient),
        roles: db.roles,
        departments: db.departments,
      },
    });
  });

  router.post('/api/crm/staff/users', requireStaffAuth, requirePermission('staff', 'create'), (req, res) => {
    if (!requireSuperAdminMutation(req, res)) return;
    const ctx = req.staffAuth!;
    const {
      fullName,
      username,
      email,
      mobile,
      jobTitle,
      departmentId,
      roleIds,
      permissionOverrides,
      dataScope,
      commercialLimits,
      password,
    } = req.body || {};

    const cleanName = String(fullName || '').trim();
    const cleanUsername = String(username || '').trim().toLowerCase();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '');

    if (!cleanName || !cleanUsername || !cleanEmail) {
      return res.status(400).json({ ok: false, error: 'نام، نام کاربری و ایمیل الزامی است.' });
    }
    if (cleanPass.length < 8) {
      return res.status(400).json({ ok: false, error: 'رمز عبور کارمند باید حداقل ۸ کاراکتر باشد.' });
    }

    const db = crmRepo.read();
    if (
      db.users.some(
        (u) => u.username.toLowerCase() === cleanUsername || u.email.toLowerCase() === cleanEmail
      )
    ) {
      return res.status(409).json({ ok: false, error: 'نام کاربری یا ایمیل قبلاً ثبت شده است.' });
    }

    const selectedRoles = Array.isArray(roleIds) && roleIds.length > 0 ? roleIds : ['role-inperson-sales'];
    const firstRole = db.roles.find((r) => r.id === selectedRoles[0]);
    const now = new Date().toISOString();

    const newUser: StaffUserRecord = {
      id: `usr-${crypto.randomUUID()}`,
      fullName: cleanName,
      username: cleanUsername,
      email: cleanEmail,
      mobile: mobile ? String(mobile).trim() : '',
      jobTitle: jobTitle ? String(jobTitle).trim() : firstRole?.name || 'کارشناس',
      departmentId: departmentId || 'dept-sales-inperson',
      roleIds: selectedRoles,
      permissionOverrides: permissionOverrides || {},
      dataScope: dataScope || firstRole?.defaultDataScope || 'own',
      commercialLimits: {
        ...(firstRole?.defaultCommercialLimits || {
          maxDiscountPercent: 5,
          minPricePercentOfBase: 90,
          maxDealAmount: 500_000_000,
          canApproveCredit: false,
          canApprovePayment: false,
          canIssueFinalInvoice: false,
          canViewFinancials: false,
          canViewCostAndProfit: false,
        }),
        ...(commercialLimits || {}),
      },
      passwordHash: hashPassword(cleanPass),
      isActive: true,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };

    crmRepo.update((d) => {
      d.users.push(newUser);
      if (!d.settingsLists.salesReps.includes(cleanName)) {
        d.settingsLists.salesReps.push(cleanName);
      }
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'staff_user_created',
        module: 'staff',
        entityType: 'user',
        entityId: newUser.id,
        status: 'success',
        ipAddress: getClientIp(req),
        details: `کاربر ${cleanName} (${cleanUsername}) با نقش‌های ${selectedRoles.join(', ')} ایجاد شد.`,
      });
    });

    res.status(201).json({ ok: true, data: sanitizeStaffUserForClient(newUser) });
  });

  router.patch('/api/crm/staff/users/:id', requireStaffAuth, requirePermission('staff', 'edit'), (req, res) => {
    const privilegeFields = ['departmentId', 'roleIds', 'permissionOverrides', 'commercialLimits', 'dataScope', 'isActive', 'newPassword'];
    if (privilegeFields.some((field) => Object.prototype.hasOwnProperty.call(req.body || {}, field)) && !requireSuperAdminMutation(req, res)) return;
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'کارمند یافت نشد.' });

    const {
      fullName,
      email,
      mobile,
      jobTitle,
      departmentId,
      roleIds,
      permissionOverrides,
      dataScope,
      commercialLimits,
      isActive,
      newPassword,
    } = req.body || {};

    if (target.isPrimaryAdmin && isActive === false) {
      return res.status(400).json({ ok: false, error: 'امکان غیرفعال کردن مدیر ارشد مجموعه وجود ندارد.' });
    }

    let updated!: StaffUserRecord;
    crmRepo.update((d) => {
      const u = d.users.find((item) => item.id === req.params.id)!;
      if (fullName !== undefined) u.fullName = String(fullName).trim() || u.fullName;
      if (email !== undefined) u.email = String(email).trim().toLowerCase() || u.email;
      if (mobile !== undefined) u.mobile = String(mobile).trim();
      if (jobTitle !== undefined) u.jobTitle = String(jobTitle).trim();
      if (departmentId !== undefined) u.departmentId = String(departmentId);
      if (Array.isArray(roleIds) && roleIds.length > 0 && !u.isPrimaryAdmin) {
        u.roleIds = roleIds;
      }
      if (permissionOverrides !== undefined) u.permissionOverrides = permissionOverrides;
      if (dataScope !== undefined && !u.isPrimaryAdmin) u.dataScope = dataScope;
      if (commercialLimits !== undefined) {
        u.commercialLimits = { ...u.commercialLimits, ...commercialLimits };
      }
      if (isActive !== undefined && !u.isPrimaryAdmin) {
        u.isActive = Boolean(isActive);
        if (!u.isActive) {
          for (const s of d.userSessions) {
            if (s.userId === u.id && !s.revokedAt) s.revokedAt = new Date().toISOString();
          }
        }
      }
      if (newPassword && String(newPassword).length >= 8) {
        u.passwordHash = hashPassword(String(newPassword));
      }
      u.updatedAt = new Date().toISOString();
      u.revision = (u.revision || 1) + 1;
      updated = u;

      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'staff_user_updated',
        module: 'staff',
        entityType: 'user',
        entityId: u.id,
        status: 'success',
        ipAddress: getClientIp(req),
        details: `اطلاعات/دسترسی کاربر ${u.fullName} بروزرسانی شد.`,
      });
    });

    res.json({ ok: true, data: sanitizeStaffUserForClient(updated) });
  });

  // Roles CRUD
  router.post('/api/crm/staff/roles', requireStaffAuth, requirePermission('staff', 'create'), (req, res) => {
    if (!requireSuperAdminMutation(req, res)) return;
    const ctx = req.staffAuth!;
    const { name, code, description, defaultDataScope, permissions, defaultCommercialLimits } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ ok: false, error: 'نام نقش الزامی است.' });
    }
    const now = new Date().toISOString();
    const role = {
      id: `role-${crypto.randomUUID()}`,
      code: String(code || name).trim().toLowerCase().replace(/\s+/g, '_'),
      name: String(name).trim(),
      description: String(description || '').trim(),
      isSystem: false,
      defaultDataScope: (defaultDataScope || 'own') as DataScopeType,
      permissions: permissions || { workspace: ['view'] },
      defaultCommercialLimits: {
        maxDiscountPercent: 5,
        minPricePercentOfBase: 90,
        maxDealAmount: 300_000_000,
        canApproveCredit: false,
        canApprovePayment: false,
        canIssueFinalInvoice: false,
        canViewFinancials: false,
        canViewCostAndProfit: false,
        ...(defaultCommercialLimits || {}),
      },
      createdAt: now,
      updatedAt: now,
    };
    crmRepo.update((d) => {
      d.roles.push(role);
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'role_created',
        module: 'staff',
        entityId: role.id,
        status: 'success',
        details: `نقش جدید «${role.name}» ایجاد شد.`,
      });
    });
    res.status(201).json({ ok: true, data: role });
  });

  router.patch('/api/crm/staff/roles/:id', requireStaffAuth, requirePermission('staff', 'edit'), (req, res) => {
    if (!requireSuperAdminMutation(req, res)) return;
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.roles.find((r) => r.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'نقش یافت نشد.' });
    if (target.code === 'super_admin') {
      return res.status(400).json({ ok: false, error: 'مجوزهای نقش مدیر مجموعه قابل محدودسازی نیست.' });
    }
    let updated: any;
    crmRepo.update((d) => {
      const r = d.roles.find((item) => item.id === req.params.id)!;
      if (req.body.name !== undefined) r.name = String(req.body.name).trim() || r.name;
      if (req.body.description !== undefined) r.description = String(req.body.description);
      if (req.body.defaultDataScope !== undefined) r.defaultDataScope = req.body.defaultDataScope;
      if (req.body.permissions !== undefined) r.permissions = req.body.permissions;
      if (req.body.defaultCommercialLimits !== undefined) {
        r.defaultCommercialLimits = { ...r.defaultCommercialLimits, ...req.body.defaultCommercialLimits };
      }
      r.updatedAt = new Date().toISOString();
      updated = r;
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'role_updated',
        module: 'staff',
        entityId: r.id,
        status: 'success',
        details: `نقش «${r.name}» بروزرسانی شد.`,
      });
    });
    res.json({ ok: true, data: updated });
  });

  router.delete('/api/crm/staff/roles/:id', requireStaffAuth, requirePermission('staff', 'delete'), (req, res) => {
    if (!requireSuperAdminMutation(req, res)) return;
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.roles.find((r) => r.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'نقش یافت نشد.' });
    if (target.isSystem || target.code === 'super_admin') {
      return res.status(400).json({ ok: false, error: 'نقش‌های پایه سیستمی قابل حذف نیستند (می‌توانید مجوزهای آن‌ها را ویرایش کنید).' });
    }
    const assignedUsers = db.users.filter((u) => (u.roleIds || []).includes(target.id));
    if (assignedUsers.length > 0) {
      return res.status(400).json({
        ok: false,
        error: `این نقش به ${assignedUsers.length} کارمند اختصاص دارد. ابتدا نقش آن کارکنان را تغییر دهید.`,
      });
    }
    crmRepo.update((d) => {
      d.roles = d.roles.filter((r) => r.id !== req.params.id);
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'role_deleted',
        module: 'staff',
        entityId: target.id,
        status: 'success',
        details: `نقش سفارشی «${target.name}» حذف شد.`,
      });
    });
    res.json({ ok: true });
  });

  // Departments CRUD
  router.post('/api/crm/staff/departments', requireStaffAuth, requirePermission('staff', 'create'), (req, res) => {
    if (!requireSuperAdminMutation(req, res)) return;
    const { name, code, description } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ ok: false, error: 'نام واحد سازمانی الزامی است.' });
    }
    const now = new Date().toISOString();
    const dept = {
      id: `dept-${crypto.randomUUID()}`,
      name: String(name).trim(),
      code: String(code || name).trim().toUpperCase().slice(0, 12),
      description: description ? String(description).trim() : '',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    crmRepo.update((d) => {
      d.departments.push(dept);
    });
    res.status(201).json({ ok: true, data: dept });
  });

  // Approval Requests Queue
  }

  router.get('/api/crm/approvals', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const canApproveAny =
      ctx.isSuperAdmin ||
      hasStaffPermission(ctx, 'proformas', 'approve') ||
      hasStaffPermission(ctx, 'finance', 'approve');
    const list = canApproveAny
      ? db.approvalRequests
      : db.approvalRequests.filter((a) => a.requestedByUserId === ctx.user.id);
    res.json({ ok: true, data: list });
  });

  router.post('/api/crm/approvals/:id/decide', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const { decision, note } = req.body || {};
    if (decision !== 'approved' && decision !== 'rejected') {
      return res.status(400).json({ ok: false, error: 'تصمیم باید approved یا rejected باشد.' });
    }

    const db = crmRepo.read();
    const target = db.approvalRequests.find((a) => a.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'درخواست تایید یافت نشد.' });

    const needsFinance =
      target.type === 'credit_approval' ||
      target.type === 'payment_confirmation' ||
      target.type === 'final_invoice_request';

    const allowed = needsFinance
      ? ctx.isSuperAdmin || ctx.commercialLimits.canApprovePayment || ctx.commercialLimits.canApproveCredit || hasStaffPermission(ctx, 'finance', 'approve')
      : ctx.isSuperAdmin || hasStaffPermission(ctx, 'proformas', 'approve') || hasStaffPermission(ctx, 'deals', 'approve');

    if (!allowed) {
      return res.status(403).json({ ok: false, error: 'شما مجوز تایید یا رد این درخواست را ندارید.' });
    }

    let updated: any;
    crmRepo.update((d) => {
      const item = d.approvalRequests.find((a) => a.id === req.params.id)!;
      item.status = decision;
      item.decisionByUserId = ctx.user.id;
      item.decisionByName = ctx.user.fullName;
      item.decisionNote = note ? String(note).trim() : '';
      item.decidedAt = new Date().toISOString();
      item.updatedAt = item.decidedAt;
      updated = item;

      d.notifications.unshift({
        id: `ntf-${crypto.randomUUID()}`,
        userId: item.requestedByUserId,
        title: `درخواست «${item.entityTitle}» ${decision === 'approved' ? 'تایید شد' : 'رد شد'}`,
        body: item.decisionNote || undefined,
        severity: decision === 'approved' ? 'info' : 'warning',
        targetModule: 'staff',
        relatedEntityId: item.entityId,
        isRead: false,
        createdAt: new Date().toISOString(),
      });

      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: `approval_${decision}`,
        module: 'approvals',
        entityType: item.entityType,
        entityId: item.entityId,
        status: 'success',
        ipAddress: getClientIp(req),
        reason: item.decisionNote,
      });
    });

    res.json({ ok: true, data: updated });
  });

  // Security Audit Logs
  router.get('/api/crm/security-audit-logs', requireStaffAuth, requirePermission('staff', 'view'), (_req, res) => {
    const db = crmRepo.read();
    res.json({ ok: true, data: db.auditLogs.slice(0, 200) });
  });

  return router;
}
