import { crmAuthBase } from '../authPaths.ts';
import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import {
  CommercialLimits,
  CrmActionKey,
  CrmDatabase,
  CrmModuleKey,
  DataScopeType,
  ModulePermissionMap,
  StaffUserRecord,
  buildDefaultDepartments,
  buildDefaultRoles,
} from './db.ts';
import { checkApiRateLimit, checkLoginRateLimit, clearLoginFailures, recordLoginFailure } from './security.ts';
import { database, transaction } from '../../server/db/connection.ts';
import { createSupabaseAuthUser, deleteSupabaseAuthUser, refreshAuth, setSupabaseAuthCookies, signInSupabaseWithPassword, signOutSupabaseSession, updateSupabaseAuthUserById, updateSupabasePassword, verifySupabaseAccessToken } from '../../server/db/supabaseAuth.ts';

type DbRow = Record<string, any>;
type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

export interface EffectiveStaffContext {
  user: StaffUserRecord & { authUserId: string };
  sessionId: string;
  roleCodes: string[];
  roleNames: string[];
  isSuperAdmin: boolean;
  permissions: ModulePermissionMap;
  dataScope: DataScopeType;
  commercialLimits: CommercialLimits;
  departmentUserIds: string[];
  departmentUserNames: string[];
}

declare global {
  namespace Express {
    interface Request {
      staffAuth?: EffectiveStaffContext;
    }
  }
}

class CrmAuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Session = any;
type User = { id: string };

function cookieValue(req: Request, name: string): string {
  const prefix = name + '=';
  const part = String(req.headers.cookie || '').split(';').map((item) => item.trim()).find((item) => item.startsWith(prefix));
  return part ? part.slice(prefix.length) : '';
}

function jwtClaims(token: string): { sub?: string; session_id?: string; exp?: number } {
  const parts = token.split('.');
  if (parts.length !== 3) throw new CrmAuthError(401, 'توکن نشست معتبر نیست.');
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new CrmAuthError(401, 'ساختار توکن نشست معتبر نیست.');
  }
}

function requireSessionId(token: string): { sessionId: string; expiresAt: string } {
  const claims = jwtClaims(token);
  if (!claims.session_id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.session_id)) {
    throw new CrmAuthError(401, 'شناسه نشست Supabase در توکن موجود نیست.');
  }
  if (!claims.exp || claims.exp * 1000 <= Date.now()) {
    throw new CrmAuthError(401, 'نشست ورود منقضی شده است.');
  }
  return { sessionId: claims.session_id, expiresAt: new Date(claims.exp * 1000).toISOString() };
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

export function isAllowedBrowserOrigin(req: Request): boolean {
  const origin = String(req.headers.origin || '').trim();
  if (!origin) return false;
  try {
    const actual = new URL(origin).origin;
    const configured = new URL(process.env.APP_URL || 'https://sanatpish.com').origin;
    if (actual === configured) return true;
    if (process.env.NODE_ENV !== 'production') {
      return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(actual);
    }
    return false;
  } catch {
    return false;
  }
}

function requireSameOriginMutation(req: Request, res: Response, next: NextFunction) {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !isAllowedBrowserOrigin(req)) {
    return res.status(403).json({ ok: false, code: 'CSRF_ORIGIN_REJECTED', error: 'مبدأ درخواست معتبر نیست؛ صفحه را تازه‌سازی کنید.' });
  }
  return next();
}

function mapCommercialLimits(row: DbRow, prefix = 'commercial_limits_'): CommercialLimits {
  return {
    maxDiscountPercent: Number(row[prefix + 'max_discount_percent'] ?? 0),
    minPricePercentOfBase: Number(row[prefix + 'min_price_percent_of_base'] ?? 100),
    maxDealAmount: Number(row[prefix + 'max_deal_amount'] ?? 0),
    canApproveCredit: Boolean(row[prefix + 'can_approve_credit']),
    canApprovePayment: Boolean(row[prefix + 'can_approve_payment']),
    canIssueFinalInvoice: Boolean(row[prefix + 'can_issue_final_invoice']),
    canViewFinancials: Boolean(row[prefix + 'can_view_financials']),
    canViewCostAndProfit: Boolean(row[prefix + 'can_view_cost_and_profit']),
  };
}

function mapPermissionObject(value: unknown): ModulePermissionMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const output: ModulePermissionMap = {};
  for (const [moduleKey, actions] of Object.entries(value as Record<string, unknown>)) {
    if (Array.isArray(actions)) output[moduleKey as CrmModuleKey] = actions.map(String) as CrmActionKey[];
  }
  return output;
}

function mapStaffRow(row: DbRow): StaffUserRecord & { authUserId: string } {
  return {
    id: String(row.id),
    authUserId: String(row.auth_user_id),
    fullName: String(row.full_name || ''),
    username: String(row.username || ''),
    email: String(row.email || ''),
    mobile: row.mobile ? String(row.mobile) : '',
    jobTitle: row.job_title ? String(row.job_title) : '',
    departmentId: row.department_id ? String(row.department_id) : undefined,
    roleIds: Array.isArray(row.role_ids) ? row.role_ids.map(String) : [],
    permissionOverrides: mapPermissionObject(row.permission_overrides),
    dataScope: (row.data_scope || 'own') as DataScopeType,
    commercialLimits: mapCommercialLimits(row),
    isActive: Boolean(row.is_active),
    isPrimaryAdmin: Boolean(row.is_primary_admin),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : undefined,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
    revision: Number(row.revision || 1),
  };
}

function mapRoleRow(row: DbRow) {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    description: String(row.description || ''),
    isSystem: Boolean(row.is_system),
    defaultDataScope: (row.default_data_scope || 'own') as DataScopeType,
    permissions: mapPermissionObject(row.permissions),
    defaultCommercialLimits: mapCommercialLimits(row, 'default_commercial_limits_'),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapDepartmentRow(row: DbRow) {
  return {
    id: String(row.id),
    name: String(row.name),
    code: String(row.code),
    managerUserId: row.manager_user_id ? String(row.manager_user_id) : undefined,
    description: row.description ? String(row.description) : '',
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function sanitizeStaffUserForClient(user: StaffUserRecord) {
  return {
    id: user.id,
    fullName: user.fullName,
    username: user.username,
    email: user.email,
    mobile: user.mobile,
    jobTitle: user.jobTitle,
    departmentId: user.departmentId,
    roleIds: user.roleIds,
    permissionOverrides: user.permissionOverrides || {},
    dataScope: user.dataScope,
    commercialLimits: user.commercialLimits,
    isActive: user.isActive,
    isPrimaryAdmin: Boolean(user.isPrimaryAdmin),
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    revision: user.revision,
  };
}

async function staffSelect(where: string, values: unknown[]) {
  const result = await database().query(
    'SELECT su.*, ' +
      "COALESCE((SELECT jsonb_agg(value ORDER BY position) FROM crm.staff_users_role_ids WHERE parent_id=su.id), '[]'::jsonb) AS role_ids, " +
      "COALESCE((SELECT jsonb_object_agg(p.map_key,p.actions) FROM (SELECT map_key,jsonb_agg(value ORDER BY position) AS actions FROM crm.staff_users_permission_overrides WHERE parent_id=su.id GROUP BY map_key) p), '{}'::jsonb) AS permission_overrides " +
      'FROM crm.staff_users su WHERE ' + where,
    values
  );
  return result.rows;
}

async function loadStaffRecordByAuthId(authUserId: string) {
  const rows = await staffSelect('su.auth_user_id=$1 LIMIT 1', [authUserId]);
  return rows[0] ? mapStaffRow(rows[0]) : undefined;
}

async function loadStaffRecordById(staffId: string) {
  const rows = await staffSelect('su.id=$1 LIMIT 1', [staffId]);
  return rows[0] ? mapStaffRow(rows[0]) : undefined;
}

async function loadRolesForStaff(staffId: string) {
  const result = await database().query(
    "SELECT r.*, COALESCE((SELECT jsonb_object_agg(p.map_key,p.actions) FROM (SELECT map_key,jsonb_agg(value ORDER BY position) AS actions FROM crm.roles_permissions WHERE parent_id=r.id GROUP BY map_key) p), '{}'::jsonb) AS permissions " +
      'FROM crm.roles r JOIN crm.staff_users_role_ids sr ON sr.value=r.id WHERE sr.parent_id=$1 ORDER BY sr.position',
    [staffId]
  );
  return result.rows.map(mapRoleRow);
}

async function loadRoleById(roleId: string) {
  const result = await database().query(
    "SELECT r.*, COALESCE((SELECT jsonb_object_agg(p.map_key,p.actions) FROM (SELECT map_key,jsonb_agg(value ORDER BY position) AS actions FROM crm.roles_permissions WHERE parent_id=r.id GROUP BY map_key) p), '{}'::jsonb) AS permissions FROM crm.roles r WHERE r.id=$1 LIMIT 1",
    [roleId]
  );
  return result.rows[0] ? mapRoleRow(result.rows[0]) : undefined;
}

async function loadAllRoles() {
  const result = await database().query(
    "SELECT r.*, COALESCE((SELECT jsonb_object_agg(p.map_key,p.actions) FROM (SELECT map_key,jsonb_agg(value ORDER BY position) AS actions FROM crm.roles_permissions WHERE parent_id=r.id GROUP BY map_key) p), '{}'::jsonb) AS permissions FROM crm.roles r ORDER BY r.name"
  );
  return result.rows.map(mapRoleRow);
}

async function loadAllDepartments() {
  const result = await database().query('SELECT * FROM crm.departments ORDER BY name');
  return result.rows.map(mapDepartmentRow);
}

export async function loadStaffBootstrapData(context?: EffectiveStaffContext) {
  if (process.env.CRM_PREVIEW_MODE === '1') {
    const now = new Date().toISOString();
    const users = context ? [context.user] : [];
    return {
      staffUsers: users.map(sanitizeStaffUserForClient),
      roles: buildDefaultRoles(now),
      departments: buildDefaultDepartments(now),
      approvalRequests: [],
      auditLogs: [],
      activeStaffNames: users.filter((user) => user.isActive).map((user) => user.fullName),
    };
  }
  const canViewStaff = !context || context.isSuperAdmin || hasStaffPermission(context, 'staff', 'view');
  const canApproveAny = !context || context.isSuperAdmin ||
    hasStaffPermission(context, 'proformas', 'approve') ||
    hasStaffPermission(context, 'finance', 'approve');
  const [staffRows, roles, departments, approvals, audit] = await Promise.all([
    staffSelect('true ORDER BY su.full_name', []),
    canViewStaff ? loadAllRoles() : Promise.resolve([]),
    canViewStaff ? loadAllDepartments() : Promise.resolve([]),
    database().query(
      'SELECT * FROM crm.approval_requests WHERE ($1::boolean OR requested_by_user_id=$2) ORDER BY created_at DESC LIMIT 500',
      [canApproveAny, context?.user.id || '']
    ),
    canViewStaff
      ? database().query('SELECT * FROM crm.audit_logs ORDER BY created_at DESC LIMIT 120')
      : Promise.resolve({ rows: [] as DbRow[] }),
  ]);
  const users = staffRows.map(mapStaffRow);
  const approvalRequests = approvals.rows.map((row: DbRow) => ({
    id: String(row.id), type: row.type, status: row.status, entityType: row.entity_type, entityId: row.entity_id,
    entityTitle: row.entity_title, requestedByUserId: row.requested_by_user_id, requestedByName: row.requested_by_name,
    reason: row.reason, requestedValue: row.requested_value === null ? undefined : Number(row.requested_value),
    allowedLimit: row.allowed_limit === null ? undefined : Number(row.allowed_limit), decisionByUserId: row.decision_by_user_id,
    decisionByName: row.decision_by_name, decisionNote: row.decision_note, decidedAt: row.decided_at,
    createdAt: row.created_at, updatedAt: row.updated_at,
  }));
  const auditLogs = audit.rows.map((row: DbRow) => ({
    id: row.id, timestamp: row.timestamp, createdAt: row.created_at, userId: row.user_id, userName: row.user_name,
    action: row.action, module: row.module, entityType: row.entity_type, entityId: row.entity_id, status: row.status,
    ipAddress: row.ip_address, reason: row.reason, details: row.details,
  }));
  return {
    staffUsers: canViewStaff
      ? users.map(sanitizeStaffUserForClient)
      : users.map((user) => ({ id: user.id, fullName: user.fullName, jobTitle: user.jobTitle, departmentId: user.departmentId, isActive: user.isActive })),
    roles,
    departments,
    approvalRequests,
    auditLogs,
    activeStaffNames: users.filter((user) => user.isActive).map((user) => user.fullName),
  };
}

async function loadStaffContext(authUserId: string, sessionId: string): Promise<EffectiveStaffContext | undefined> {
  const user = await loadStaffRecordByAuthId(authUserId);
  if (!user || !user.isActive) return undefined;
  const roles = await loadRolesForStaff(user.id);
  const roleCodes = roles.map((role) => role.code);
  const roleNames = roles.map((role) => role.name);
  const isSuperAdmin = Boolean(user.isPrimaryAdmin) || roleCodes.includes('super_admin');
  const permissions: ModulePermissionMap = {};
  const addPermissions = (source?: ModulePermissionMap) => {
    if (!source) return;
    for (const [moduleKey, actions] of Object.entries(source) as [CrmModuleKey, CrmActionKey[]][]) {
      const current = new Set<CrmActionKey>(permissions[moduleKey] || []);
      for (const action of actions) current.add(action);
      permissions[moduleKey] = Array.from(current);
    }
  };
  for (const role of roles) addPermissions(role.permissions);
  addPermissions(user.permissionOverrides);
  const commercialLimits: CommercialLimits = {
    ...user.commercialLimits,
    canApproveCredit: Boolean(user.commercialLimits.canApproveCredit || isSuperAdmin),
    canApprovePayment: Boolean(user.commercialLimits.canApprovePayment || isSuperAdmin),
    canIssueFinalInvoice: Boolean(user.commercialLimits.canIssueFinalInvoice || isSuperAdmin),
    canViewFinancials: Boolean(user.commercialLimits.canViewFinancials || isSuperAdmin),
    canViewCostAndProfit: Boolean(user.commercialLimits.canViewCostAndProfit || isSuperAdmin),
  };
  const departmentRows = user.departmentId
    ? await database().query('SELECT id,full_name FROM crm.staff_users WHERE department_id=$1 AND is_active=true', [user.departmentId])
    : { rows: [] as DbRow[] };
  return {
    user,
    sessionId,
    roleCodes,
    roleNames,
    isSuperAdmin,
    permissions,
    dataScope: isSuperAdmin ? 'all' : user.dataScope || 'own',
    commercialLimits,
    departmentUserIds: departmentRows.rows.map((row: DbRow) => String(row.id)),
    departmentUserNames: departmentRows.rows.map((row: DbRow) => String(row.full_name || '').trim()),
  };
}

export function computeEffectiveStaffContext(db: CrmDatabase, user: StaffUserRecord, sessionId: string): EffectiveStaffContext {
  const userRoles = db.roles.filter((role) => user.roleIds.includes(role.id));
  const roleCodes = userRoles.map((role) => role.code);
  const roleNames = userRoles.map((role) => role.name);
  const isSuperAdmin = Boolean(user.isPrimaryAdmin) || roleCodes.includes('super_admin');
  const permissions: ModulePermissionMap = {};
  const addPermissions = (source?: ModulePermissionMap) => {
    if (!source) return;
    for (const [moduleKey, actions] of Object.entries(source) as [CrmModuleKey, CrmActionKey[]][]) {
      const current = new Set<CrmActionKey>(permissions[moduleKey] || []);
      for (const action of actions) current.add(action);
      permissions[moduleKey] = Array.from(current);
    }
  };
  for (const role of userRoles) addPermissions(role.permissions);
  addPermissions(user.permissionOverrides);
  const commercialLimits: CommercialLimits = {
    ...user.commercialLimits,
    canApproveCredit: Boolean(user.commercialLimits.canApproveCredit || isSuperAdmin),
    canApprovePayment: Boolean(user.commercialLimits.canApprovePayment || isSuperAdmin),
    canIssueFinalInvoice: Boolean(user.commercialLimits.canIssueFinalInvoice || isSuperAdmin),
    canViewFinancials: Boolean(user.commercialLimits.canViewFinancials || isSuperAdmin),
    canViewCostAndProfit: Boolean(user.commercialLimits.canViewCostAndProfit || isSuperAdmin),
  };
  const departmentUsers = db.users.filter((item) => item.departmentId === user.departmentId && item.isActive);
  return {
    user: user as StaffUserRecord & { authUserId: string },
    sessionId,
    roleCodes,
    roleNames,
    isSuperAdmin,
    permissions,
    dataScope: isSuperAdmin ? 'all' : user.dataScope || 'own',
    commercialLimits,
    departmentUserIds: departmentUsers.map((item) => item.id),
    departmentUserNames: departmentUsers.map((item) => item.fullName.trim()),
  };
}

export function hasStaffPermission(ctx: EffectiveStaffContext | undefined, moduleKey: CrmModuleKey, action: CrmActionKey): boolean {
  if (!ctx) return false;
  if (ctx.isSuperAdmin) return true;
  return (ctx.permissions[moduleKey] || []).includes(action);
}

export function checkCommercialAuthority(
  ctx: EffectiveStaffContext,
  opts: { discountPercent?: number; dealAmount?: number }
): { allowed: boolean; violationType?: 'discount_limit' | 'deal_amount_limit'; allowedLimit?: number; requestedValue?: number; message?: string } {
  if (ctx.isSuperAdmin) return { allowed: true };
  const maxDiscount = ctx.commercialLimits.maxDiscountPercent ?? 0;
  if (opts.discountPercent !== undefined && opts.discountPercent > maxDiscount) {
    return {
      allowed: false,
      violationType: 'discount_limit',
      allowedLimit: maxDiscount,
      requestedValue: opts.discountPercent,
      message: 'درصد تخفیف از سقف مجاز شما بیشتر است و نیازمند تأیید مدیر است.',
    };
  }
  const maxAmount = ctx.commercialLimits.maxDealAmount ?? 0;
  if (maxAmount > 0 && opts.dealAmount !== undefined && opts.dealAmount > maxAmount) {
    return {
      allowed: false,
      violationType: 'deal_amount_limit',
      allowedLimit: maxAmount,
      requestedValue: opts.dealAmount,
      message: 'مبلغ معامله از سقف اختیار تجاری شما بیشتر است و نیازمند تأیید مدیر است.',
    };
  }
  return { allowed: true };
}

export function filterRecordsByDataScope<T extends { owner?: string; assignedExpert?: string; assignedUserId?: string; createdBy?: string }>(
  ctx: EffectiveStaffContext,
  records: T[],
  _db: CrmDatabase
): T[] {
  if (ctx.isSuperAdmin || ctx.dataScope === 'all') return records;
  const myName = ctx.user.fullName.trim();
  const myId = ctx.user.id;
  if (ctx.dataScope === 'department' && ctx.user.departmentId) {
    const ids = new Set(ctx.departmentUserIds);
    const names = new Set(ctx.departmentUserNames);
    return records.filter((record) =>
      (record.assignedUserId && ids.has(record.assignedUserId)) ||
      (record.owner && names.has(record.owner.trim())) ||
      (record.assignedExpert && names.has(record.assignedExpert.trim())) ||
      (record.createdBy && names.has(record.createdBy.trim()))
    );
  }
  return records.filter((record) =>
    record.assignedUserId === myId ||
    record.owner?.trim() === myName ||
    record.assignedExpert?.trim() === myName ||
    record.createdBy?.trim() === myName
  );
}

function asyncRoute(handler: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    void handler(req, res, next).catch((error: any) => {
      const status = Number(error?.status) || 500;
      if (res.headersSent) return next(error);
      res.status(status).json({
        ok: false,
        error: status >= 500 && status !== 503 ? 'خطای داخلی سرور رخ داد.' : String(error?.message || 'درخواست انجام نشد.'),
      });
    });
  };
}

async function writeAudit(input: {
  userId?: string;
  userName: string;
  action: string;
  module: string;
  status: 'success' | 'denied' | 'failed';
  ipAddress?: string;
  entityType?: string;
  entityId?: string;
  reason?: string;
  details?: string;
}) {
  await database().query(
    'INSERT INTO crm.audit_logs (id,timestamp,created_at,user_id,user_name,action,module,entity_type,entity_id,status,ip_address,reason,details) ' +
      'VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
    [
      'audit-' + crypto.randomUUID(),
      new Date().toISOString(),
      input.userId || null,
      input.userName,
      input.action,
      input.module,
      input.entityType || null,
      input.entityId || null,
      input.status,
      input.ipAddress || null,
      input.reason || null,
      input.details || null,
    ]
  );
}

async function ensureCrmSchemaReady() {
  const result = await database().query("SELECT to_regclass('crm.staff_users') IS NOT NULL AS ready");
  if (result.rows[0]?.ready !== true) {
    throw new CrmAuthError(503, 'ساختار دیتابیس CRM هنوز روی Supabase نصب نشده است؛ ابتدا Migration تأییدشده باید اجرا شود.');
  }
}

export async function isFirstRunSetupRequired(): Promise<boolean> {
  await ensureCrmSchemaReady();
  const result = await database().query('SELECT count(*)::int AS total FROM crm.staff_users');
  return Number(result.rows[0]?.total || 0) === 0;
}

async function saveSessionMetadata(user: StaffUserRecord & { authUserId: string }, session: Session, req: Request) {
  const claims = requireSessionId(session.access_token);
  const now = new Date().toISOString();
  await transaction(async (client) => {
    await client.query(
      'INSERT INTO crm.user_sessions (id,user_id,auth_session_id,user_agent,ip_address,created_at,last_active_at,expires_at,revoked_at) ' +
        'VALUES ($1,$2,$3,$4,$5,$6,$6,$7,NULL) ' +
        'ON CONFLICT (auth_session_id) DO UPDATE SET user_id=EXCLUDED.user_id,user_agent=EXCLUDED.user_agent,ip_address=EXCLUDED.ip_address,last_active_at=EXCLUDED.last_active_at,expires_at=EXCLUDED.expires_at,revoked_at=NULL',
      [
        'crm-session-' + claims.sessionId,
        user.id,
        claims.sessionId,
        String(req.headers['user-agent'] || '').slice(0, 180),
        getClientIp(req),
        now,
        claims.expiresAt,
      ]
    );
    await client.query('UPDATE crm.staff_users SET last_login_at=$2,updated_at=$2 WHERE id=$1', [user.id, now]);
    await client.query(
      'INSERT INTO crm.audit_logs (id,timestamp,created_at,user_id,user_name,action,module,status,ip_address) VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8)',
      ['audit-' + crypto.randomUUID(), now, user.id, user.fullName, 'login_success', 'auth', 'success', getClientIp(req)]
    );
  });
}

async function saveSessionForExistingStaff(authUser: User, session: Session, req: Request) {
  const staff = await loadStaffRecordByAuthId(authUser.id);
  if (!staff || !staff.isActive) throw new CrmAuthError(403, 'حساب کارکنان در CRM فعال نیست.');
  await saveSessionMetadata(staff, session, req);
  return staff;
}

export async function requireStaffAuth(req: Request, res: Response, next: NextFunction) {
  try {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !isAllowedBrowserOrigin(req)) {
      return res.status(403).json({ ok: false, code: 'CSRF_ORIGIN_REJECTED', error: 'مبدأ درخواست معتبر نیست؛ صفحه را تازه‌سازی کنید.' });
    }
    const rate = checkApiRateLimit('crm-api:' + getClientIp(req), 600, 60_000);
    if (!rate.allowed) return res.status(429).json({ ok: false, error: 'تعداد درخواست‌ها بیش از حد مجاز است.' });

    if (process.env.CRM_PREVIEW_MODE === '1') {
      await refreshAuth(req, res);
      const previewToken = cookieValue(req, 'sp_access');
      if (!previewToken) return res.status(401).json({ ok: false, code: 'AUTH_REQUIRED', error: 'برای مشاهده پیش‌نمایش، ابتدا از پنل مدیریت وارد شوید.' });
      const previewIdentity = await verifySupabaseAccessToken(previewToken);
      if (previewIdentity.error || !previewIdentity.data.user) {
        return res.status(401).json({ ok: false, code: 'SESSION_INVALID', error: 'نشست پنل مدیریت معتبر نیست؛ دوباره وارد پنل شوید.' });
      }
      const siteProfile = await database().query(
        "SELECT id,email,phone,full_name,role::text AS role,status::text AS status FROM public.user_profiles WHERE id=$1 LIMIT 1",
        [previewIdentity.data.user.id]
      );
      const profile = siteProfile.rows[0];
      if (!profile || profile.role !== 'super_admin' || profile.status !== 'active') {
        return res.status(403).json({ ok: false, code: 'PREVIEW_ADMIN_ONLY', error: 'پیش‌نمایش CRM فعلاً فقط برای مدیر ارشد فعال است.' });
      }
      const now = new Date().toISOString();
      const commercialLimits: CommercialLimits = {
        maxDiscountPercent: 100,
        minPricePercentOfBase: 0,
        maxDealAmount: 0,
        canApproveCredit: true,
        canApprovePayment: true,
        canIssueFinalInvoice: true,
        canViewFinancials: true,
        canViewCostAndProfit: true,
      };
      const previewUser = {
        id: 'preview-super-admin',
        authUserId: String(previewIdentity.data.user.id),
        fullName: String(profile.full_name || 'مدیر مجموعه'),
        username: 'preview-admin',
        email: String(profile.email || ''),
        mobile: String(profile.phone || ''),
        jobTitle: 'مدیر مجموعه',
        departmentId: 'dept-management',
        roleIds: ['role-super-admin'],
        permissionOverrides: {},
        dataScope: 'all' as DataScopeType,
        commercialLimits,
        isActive: true,
        isPrimaryAdmin: true,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      req.staffAuth = {
        user: previewUser,
        sessionId: requireSessionId(previewToken).sessionId,
        roleCodes: ['super_admin'],
        roleNames: ['مدیر ارشد'],
        isSuperAdmin: true,
        permissions: {},
        dataScope: 'all',
        commercialLimits,
        departmentUserIds: [],
        departmentUserNames: [],
      };
      return next();
    }

    await ensureCrmSchemaReady();
    await refreshAuth(req, res);
    const accessToken = cookieValue(req, 'sp_access');
    if (!accessToken) return res.status(401).json({ ok: false, code: 'AUTH_REQUIRED', requiresSetup: false, error: 'برای دسترسی به CRM وارد حساب کاربری شوید.' });
    const verified = await verifySupabaseAccessToken(accessToken);
    if (verified.error || !verified.data.user) return res.status(401).json({ ok: false, code: 'SESSION_INVALID', error: 'نشست مشترک سایت معتبر نیست؛ دوباره وارد شوید.' });
    const claims = requireSessionId(accessToken);
    const context = await loadStaffContext(verified.data.user.id, claims.sessionId);
    if (!context) return res.status(403).json({ ok: false, code: 'ACCOUNT_DISABLED', error: 'حساب کارمند در CRM وجود ندارد یا غیرفعال است.' });
    const session = await database().query(
      'SELECT id FROM crm.user_sessions WHERE auth_session_id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at::timestamptz > now() LIMIT 1',
      [claims.sessionId, context.user.id]
    );
    if (!session.rowCount) return res.status(401).json({ ok: false, code: 'SESSION_REVOKED', error: 'دسترسی این نشست CRM لغو شده است؛ دوباره وارد شوید.' });
    await database().query(
      "UPDATE crm.user_sessions SET last_active_at=$3 WHERE auth_session_id=$1 AND user_id=$2 AND revoked_at IS NULL AND last_active_at::timestamptz < now() - interval '1 minute'",
      [claims.sessionId, context.user.id, new Date().toISOString()]
    );
    req.staffAuth = context;
    return next();
  } catch (error: any) {
    const status = Number(error?.status) || 503;
    return res.status(status).json({
      ok: false,
      error: status >= 500 ? 'سرویس احراز هویت یا دیتابیس CRM در دسترس نیست.' : String(error?.message || 'احراز هویت انجام نشد.'),
    });
  }
}

export function requirePermission(moduleKey: CrmModuleKey, action: CrmActionKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    const context = req.staffAuth;
    if (!context) return res.status(401).json({ ok: false, error: 'احراز هویت انجام نشده است.' });
    if (!hasStaffPermission(context, moduleKey, action)) {
      void writeAudit({
        userId: context.user.id,
        userName: context.user.fullName,
        action: moduleKey + ':' + action,
        module: moduleKey,
        status: 'denied',
        ipAddress: getClientIp(req),
        reason: 'عدم وجود مجوز در نقش یا دسترسی کاربر',
      }).catch(() => undefined);
      return res.status(403).json({ ok: false, code: 'FORBIDDEN', error: 'مجوز انجام این عملیات را ندارید.' });
    }
    return next();
  };
}

async function loadSessionUser(authUserId: string, sessionId: string) {
  const context = await loadStaffContext(authUserId, sessionId);
  if (!context) throw new CrmAuthError(403, 'حساب کارمند در CRM فعال نیست.');
  return context;
}

function effectivePayload(context: EffectiveStaffContext) {
  return {
    roleCodes: context.roleCodes,
    roleNames: context.roleNames,
    isSuperAdmin: context.isSuperAdmin,
    permissions: context.permissions,
    dataScope: context.dataScope,
    commercialLimits: context.commercialLimits,
  };
}

async function insertRolePermissions(client: any, roleId: string, permissions: ModulePermissionMap) {
  let position = 0;
  for (const [moduleKey, actions] of Object.entries(permissions) as [CrmModuleKey, CrmActionKey[]][]) {
    for (const action of Array.from(new Set(actions || []))) {
      await client.query(
        'INSERT INTO crm.roles_permissions (parent_id,position,map_key,value) VALUES ($1,$2,$3,$4) ON CONFLICT (parent_id,map_key,value) DO NOTHING',
        [roleId, position++, moduleKey, action]
      );
    }
  }
}

async function insertStaffOverrides(client: any, staffId: string, permissions: ModulePermissionMap) {
  let position = 0;
  for (const [moduleKey, actions] of Object.entries(permissions) as [CrmModuleKey, CrmActionKey[]][]) {
    for (const action of Array.from(new Set(actions || []))) {
      await client.query(
        'INSERT INTO crm.staff_users_permission_overrides (parent_id,position,map_key,value) VALUES ($1,$2,$3,$4) ON CONFLICT (parent_id,map_key,value) DO NOTHING',
        [staffId, position++, moduleKey, action]
      );
    }
  }
}

async function replaceStaffRoles(client: any, staffId: string, roleIds: string[]) {
  const uniqueRoleIds = Array.from(new Set(roleIds));
  const valid = await client.query('SELECT id FROM crm.roles WHERE id = ANY($1::text[])', [uniqueRoleIds]);
  if (valid.rowCount !== uniqueRoleIds.length) throw new CrmAuthError(400, 'یکی از نقش‌های انتخاب‌شده وجود ندارد.');
  await client.query('DELETE FROM crm.staff_users_role_ids WHERE parent_id=$1', [staffId]);
  for (let index = 0; index < uniqueRoleIds.length; index++) {
    await client.query(
      'INSERT INTO crm.staff_users_role_ids (parent_id,position,value) VALUES ($1,$2,$3)',
      [staffId, index, uniqueRoleIds[index]]
    );
  }
}

async function replaceStaffOverrides(client: any, staffId: string, permissions: ModulePermissionMap) {
  await client.query('DELETE FROM crm.staff_users_permission_overrides WHERE parent_id=$1', [staffId]);
  await insertStaffOverrides(client, staffId, permissions);
}

function cleanDataScope(value: unknown): DataScopeType {
  const scope = String(value || 'own');
  if (!['own', 'department', 'assigned', 'all'].includes(scope)) throw new CrmAuthError(400, 'محدوده دسترسی داده معتبر نیست.');
  return scope as DataScopeType;
}

export function createAuthRouter(): Router {
  const router = Router();
  const authBase = crmAuthBase(process.env.CRM_PREVIEW_MODE === '1');
  router.use(requireSameOriginMutation);

  router.get(`${authBase}/status`, asyncRoute(async (_req, res) => {
    if (process.env.CRM_PREVIEW_MODE === '1') {
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, requiresSetup: false, envAdminConfigured: true, preview: true, companyName: 'صنعت‌پیش / قطعه سرام' });
    }
    await ensureCrmSchemaReady();
    const required = await isFirstRunSetupRequired();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, requiresSetup: required, envAdminConfigured: false, companyName: 'صنعت‌پیش / قطعه سرام' });
  }));

  router.post(`${authBase}/setup-admin`, asyncRoute(async (req, res) => {
    const { fullName, username, email, password } = req.body || {};
    const cleanName = String(fullName || '').trim();
    const cleanUsername = String(username || '').trim().toLowerCase();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    if (!cleanName || !/^[a-z][a-z0-9_]{3,31}$/.test(cleanUsername) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new CrmAuthError(400, 'نام، نام کاربری معتبر و ایمیل مدیر سایت الزامی است.');
    }
    if (!cleanPassword || cleanPassword.length > 128) throw new CrmAuthError(400, 'رمز عبور فعلی حساب مدیر سایت را وارد کنید.');
    await ensureCrmSchemaReady();
    if (!(await isFirstRunSetupRequired())) throw new CrmAuthError(409, 'مدیر CRM قبلاً متصل شده است؛ از فرم ورود استفاده کنید.');
    const signed = await signInSupabaseWithPassword(cleanEmail, cleanPassword);
    if (signed.error || !signed.data.user || !signed.data.session) throw new CrmAuthError(401, 'ورود به حساب مدیر موجود سایت ناموفق بود.');
    const profile = await database().query(
      "SELECT id,email,phone,full_name,role::text AS role,status::text AS status FROM public.user_profiles WHERE id=$1 LIMIT 1",
      [signed.data.user.id]
    );
    const siteProfile = profile.rows[0];
    if (!siteProfile || siteProfile.role !== 'super_admin' || siteProfile.status !== 'active' || String(siteProfile.email || '').toLowerCase() !== cleanEmail) {
      await signOutSupabaseSession(signed.data.session.access_token, signed.data.session.refresh_token);
      throw new CrmAuthError(403, 'این حساب، مدیر ارشد فعال سایت صنعت پیش نیست؛ حساب جدیدی در CRM ساخته نشد.');
    }
    const now = new Date().toISOString();
    const staffId = 'usr-primary-admin';
    const sessionClaims = requireSessionId(signed.data.session.access_token);
    await transaction(async (client) => {
      const count = await client.query('SELECT count(*)::int AS total FROM crm.staff_users');
      if (Number(count.rows[0]?.total || 0) !== 0) throw new CrmAuthError(409, 'مدیر CRM هم‌زمان توسط کاربر دیگری راه‌اندازی شده است.');
      for (const roleSeed of buildDefaultRoles(now)) {
        const insertedRole = await client.query(
          'INSERT INTO crm.roles (id,code,name,description,is_system,default_data_scope,default_commercial_limits_max_discount_percent,default_commercial_limits_min_price_percent_of_base,default_commercial_limits_max_deal_amount,default_commercial_limits_can_approve_credit,default_commercial_limits_can_approve_payment,default_commercial_limits_can_issue_final_invoice,default_commercial_limits_can_view_financials,default_commercial_limits_can_view_cost_and_profit,created_at,updated_at) ' +
            'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15) ON CONFLICT (code) DO NOTHING RETURNING id',
          [roleSeed.id, roleSeed.code, roleSeed.name, roleSeed.description, roleSeed.isSystem, roleSeed.defaultDataScope,
            roleSeed.defaultCommercialLimits.maxDiscountPercent, roleSeed.defaultCommercialLimits.minPricePercentOfBase,
            roleSeed.defaultCommercialLimits.maxDealAmount, roleSeed.defaultCommercialLimits.canApproveCredit,
            roleSeed.defaultCommercialLimits.canApprovePayment, roleSeed.defaultCommercialLimits.canIssueFinalInvoice,
            roleSeed.defaultCommercialLimits.canViewFinancials, roleSeed.defaultCommercialLimits.canViewCostAndProfit, now]
        );
        if (insertedRole.rowCount) await insertRolePermissions(client, roleSeed.id, roleSeed.permissions);
      }
      for (const departmentSeed of buildDefaultDepartments(now)) {
        await client.query(
          'INSERT INTO crm.departments (id,name,code,manager_user_id,description,is_active,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$7) ON CONFLICT (code) DO NOTHING',
          [departmentSeed.id, departmentSeed.name, departmentSeed.code, departmentSeed.managerUserId || null, departmentSeed.description || null, departmentSeed.isActive, now]
        );
      }
      const role = await client.query("SELECT id FROM crm.roles WHERE code='super_admin' LIMIT 1");
      if (!role.rowCount) throw new CrmAuthError(500, 'نقش مدیر ارشد CRM ایجاد نشد.');
      await client.query(
        'INSERT INTO crm.staff_users (id,auth_user_id,full_name,username,email,mobile,job_title,department_id,data_scope,commercial_limits_max_discount_percent,commercial_limits_min_price_percent_of_base,commercial_limits_max_deal_amount,commercial_limits_can_approve_credit,commercial_limits_can_approve_payment,commercial_limits_can_issue_final_invoice,commercial_limits_can_view_financials,commercial_limits_can_view_cost_and_profit,is_active,is_primary_admin,last_login_at,created_at,updated_at,revision) ' +
          "VALUES ($1,$2,$3,$4,$5,$6,'مدیر مجموعه','dept-management','all',100,0,0,true,true,true,true,true,true,true,$7,$7,$7,1)",
        [staffId, signed.data.user.id, cleanName, cleanUsername, cleanEmail, siteProfile.phone || '', now]
      );
      await client.query('INSERT INTO crm.staff_users_role_ids (parent_id,position,value) VALUES ($1,0,$2)', [staffId, String(role.rows[0].id)]);
      await client.query(
        'INSERT INTO crm.user_sessions (id,user_id,auth_session_id,user_agent,ip_address,created_at,last_active_at,expires_at,revoked_at) VALUES ($1,$2,$3,$4,$5,$6,$6,$7,NULL) ON CONFLICT (auth_session_id) DO NOTHING',
        ['crm-session-' + sessionClaims.sessionId, staffId, sessionClaims.sessionId, String(req.headers['user-agent'] || '').slice(0, 180), getClientIp(req), now, sessionClaims.expiresAt]
      );
      await client.query(
        'INSERT INTO crm.audit_logs (id,timestamp,created_at,user_id,user_name,action,module,status,ip_address,details) VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9)',
        ['audit-' + crypto.randomUUID(), now, staffId, cleanName, 'admin_first_run_linked', 'auth', 'success', getClientIp(req), 'حساب مدیر ارشد موجود سایت به CRM متصل شد.']
      );
    });
    setSupabaseAuthCookies(req, res, signed.data.session);
    const context = await loadSessionUser(signed.data.user.id, sessionClaims.sessionId);
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ ok: true, expiresAt: sessionClaims.expiresAt, user: sanitizeStaffUserForClient(context.user), effective: effectivePayload(context) });
  }));

  router.post(`${authBase}/login`, asyncRoute(async (req, res) => {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const ip = getClientIp(req);
    const rateKey = ip + ':' + (identifier || 'empty');
    const rate = checkLoginRateLimit(rateKey);
    if (!rate.allowed) throw new CrmAuthError(429, 'تلاش‌های ناموفق بیش از حد مجاز بوده است؛ کمی بعد دوباره تلاش کنید.');
    if (!identifier || !password) throw new CrmAuthError(400, 'نام کاربری یا ایمیل و رمز عبور الزامی است.');
    await ensureCrmSchemaReady();
    const lookup = await database().query(
      'SELECT id,auth_user_id,email,is_active FROM crm.staff_users WHERE lower(username)=$1 OR lower(email)=$1 LIMIT 1',
      [identifier]
    );
    const staffRow = lookup.rows[0];
    if (!staffRow || staffRow.is_active !== true) {
      recordLoginFailure(rateKey);
      throw new CrmAuthError(401, 'نام کاربری یا رمز عبور معتبر نیست.');
    }
    const signed = await signInSupabaseWithPassword(String(staffRow.email), password);
    if (signed.error || !signed.data.user || !signed.data.session || signed.data.user.id !== staffRow.auth_user_id) {
      const failure = recordLoginFailure(rateKey);
      await writeAudit({ userId: String(staffRow.id), userName: identifier, action: 'login_failed', module: 'auth', status: 'failed', ipAddress: ip, reason: 'اعتبارنامه نامعتبر یا عدم تطابق شناسه Supabase' }).catch(() => undefined);
      if (signed.error?.status === 429) throw new CrmAuthError(429, 'تعداد تلاش‌ها بیش از حد مجاز است.');
      throw new CrmAuthError(401, failure.locked ? 'حساب به دلیل تلاش‌های ناموفق موقتاً محدود شد.' : 'نام کاربری یا رمز عبور معتبر نیست.');
    }
    clearLoginFailures(rateKey);
    const staff = await saveSessionForExistingStaff(signed.data.user, signed.data.session, req);
    setSupabaseAuthCookies(req, res, signed.data.session);
    const claims = requireSessionId(signed.data.session.access_token);
    const context = await loadSessionUser(signed.data.user.id, claims.sessionId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, expiresAt: claims.expiresAt, user: sanitizeStaffUserForClient(staff), effective: effectivePayload(context) });
  }));

  router.get(`${authBase}/me`, requireStaffAuth, asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const claims = requireSessionId(cookieValue(req, 'sp_access'));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, expiresAt: claims.expiresAt, user: sanitizeStaffUserForClient(context.user), sessionId: context.sessionId, effective: effectivePayload(context) });
  }));

  router.post(`${authBase}/logout`, requireStaffAuth, asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const accessToken = cookieValue(req, 'sp_access');
    const refreshToken = cookieValue(req, 'sp_refresh');
    await database().query('UPDATE crm.user_sessions SET revoked_at=$3 WHERE auth_session_id=$1 AND user_id=$2 AND revoked_at IS NULL', [context.sessionId, context.user.id, new Date().toISOString()]);
    if (accessToken && refreshToken) {
      await signOutSupabaseSession(accessToken, refreshToken).catch(() => undefined);
    }
    setSupabaseAuthCookies(req, res, null);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  }));

  router.post(`${authBase}/change-password`, requireStaffAuth, asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 12 || newPassword.length > 128) throw new CrmAuthError(400, 'رمز جدید باید حداقل ۱۲ نویسه باشد.');
    const verified = await signInSupabaseWithPassword(context.user.email, currentPassword);
    if (verified.error || !verified.data.session || verified.data.user?.id !== context.user.authUserId) throw new CrmAuthError(400, 'رمز عبور فعلی معتبر نیست.');
    const updated = await updateSupabasePassword(verified.data.session.access_token, verified.data.session.refresh_token, newPassword);
    if (updated.error) throw new CrmAuthError(400, 'تغییر رمز در Supabase Auth انجام نشد.');
    await database().query('UPDATE crm.user_sessions SET revoked_at=$2 WHERE user_id=$1 AND auth_session_id<>$3 AND revoked_at IS NULL', [context.user.id, new Date().toISOString(), context.sessionId]);
    setSupabaseAuthCookies(req, res, verified.data.session);
    const claims = requireSessionId(verified.data.session.access_token);
    await saveSessionMetadata(context.user, verified.data.session, req);
    res.json({ ok: true, expiresAt: claims.expiresAt });
  }));

  router.get(`${authBase}/sessions`, requireStaffAuth, asyncRoute(async (req, res) => {
    if (process.env.CRM_PREVIEW_MODE === '1') return res.json({ ok: true, data: [] });
    const context = req.staffAuth!;
    const canManageAll = context.isSuperAdmin || hasStaffPermission(context, 'staff', 'edit');
    const result = await database().query(
      'SELECT s.id,s.user_id,u.full_name,u.username,s.user_agent,s.ip_address,s.created_at,s.last_active_at,s.expires_at,s.auth_session_id ' +
        'FROM crm.user_sessions s JOIN crm.staff_users u ON u.id=s.user_id ' +
        'WHERE s.revoked_at IS NULL AND s.expires_at::timestamptz > now() AND ($1::boolean OR s.user_id=$2) ORDER BY s.last_active_at DESC',
      [canManageAll, context.user.id]
    );
    res.json({ ok: true, data: result.rows.map((row: DbRow) => ({
      id: String(row.id), userId: String(row.user_id), userName: String(row.full_name), username: String(row.username),
      userAgent: row.user_agent, ipAddress: row.ip_address, createdAt: row.created_at, lastActiveAt: row.last_active_at,
      expiresAt: row.expires_at, isCurrent: String(row.auth_session_id) === context.sessionId,
    })) });
  }));

  router.delete(`${authBase}/sessions/:id`, requireStaffAuth, asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const target = await database().query('SELECT id,user_id,auth_session_id FROM crm.user_sessions WHERE id=$1 LIMIT 1', [req.params.id]);
    if (!target.rowCount) throw new CrmAuthError(404, 'نشست یافت نشد.');
    const row = target.rows[0];
    const canManageAll = context.isSuperAdmin || hasStaffPermission(context, 'staff', 'edit');
    if (!canManageAll && String(row.user_id) !== context.user.id) throw new CrmAuthError(403, 'مجوز لغو نشست کاربر دیگر را ندارید.');
    await database().query('UPDATE crm.user_sessions SET revoked_at=$2 WHERE id=$1 AND revoked_at IS NULL', [req.params.id, new Date().toISOString()]);
    if (String(row.auth_session_id) === context.sessionId) {
      setSupabaseAuthCookies(req, res, null);
    }
    await writeAudit({ userId: context.user.id, userName: context.user.fullName, action: 'session_revoked', module: 'staff', status: 'success', ipAddress: getClientIp(req), entityId: String(req.params.id) });
    res.json({ ok: true });
  }));

  router.get('/api/crm/staff', requireStaffAuth, requirePermission('staff', 'view'), asyncRoute(async (req, res) => {
    if (process.env.CRM_PREVIEW_MODE === '1') {
      const preview = await loadStaffBootstrapData(req.staffAuth);
      return res.json({ ok: true, data: { users: preview.staffUsers, roles: preview.roles, departments: preview.departments } });
    }
    const staffRows = await staffSelect('true ORDER BY su.full_name', []);
    const users = staffRows.map(mapStaffRow);
    const [roles, departments] = await Promise.all([loadAllRoles(), loadAllDepartments()]);
    res.json({ ok: true, data: { users: users.map(sanitizeStaffUserForClient), roles, departments } });
  }));

  router.post('/api/crm/staff/users', requireStaffAuth, requirePermission('staff', 'create'), asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const body = req.body || {};
    const fullName = String(body.fullName || '').trim();
    const username = String(body.username || '').trim().toLowerCase();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!fullName || !/^[a-z][a-z0-9_]{3,31}$/.test(username) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new CrmAuthError(400, 'نام، نام کاربری معتبر و ایمیل الزامی است.');
    if (password.length < 12 || password.length > 128) throw new CrmAuthError(400, 'رمز اولیه کارمند باید حداقل ۱۲ نویسه باشد.');
    const roleIds = Array.isArray(body.roleIds) ? body.roleIds.map(String) : [];
    if (!roleIds.length) throw new CrmAuthError(400, 'حداقل یک نقش برای کارمند انتخاب کنید.');
    const roleResult = await database().query('SELECT * FROM crm.roles WHERE id=ANY($1::text[]) ORDER BY name', [roleIds]);
    if (roleResult.rowCount !== roleIds.length) throw new CrmAuthError(400, 'یکی از نقش‌های انتخاب‌شده وجود ندارد.');
    const firstRole = roleResult.rows[0];
    const created = await createSupabaseAuthUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, crm_username: username },
    });
    if (created.error || !created.data.user) throw new CrmAuthError(created.error?.status === 422 ? 409 : 400, 'ساخت حساب کارمند در Supabase Auth انجام نشد.');
    const now = new Date().toISOString();
    const id = 'usr-' + crypto.randomUUID();
    const limits = {
      maxDiscountPercent: Number(body.commercialLimits?.maxDiscountPercent ?? firstRole.default_commercial_limits_max_discount_percent ?? 5),
      minPricePercentOfBase: Number(body.commercialLimits?.minPricePercentOfBase ?? firstRole.default_commercial_limits_min_price_percent_of_base ?? 90),
      maxDealAmount: Number(body.commercialLimits?.maxDealAmount ?? firstRole.default_commercial_limits_max_deal_amount ?? 300000000),
      canApproveCredit: Boolean(body.commercialLimits?.canApproveCredit ?? firstRole.default_commercial_limits_can_approve_credit),
      canApprovePayment: Boolean(body.commercialLimits?.canApprovePayment ?? firstRole.default_commercial_limits_can_approve_payment),
      canIssueFinalInvoice: Boolean(body.commercialLimits?.canIssueFinalInvoice ?? firstRole.default_commercial_limits_can_issue_final_invoice),
      canViewFinancials: Boolean(body.commercialLimits?.canViewFinancials ?? firstRole.default_commercial_limits_can_view_financials),
      canViewCostAndProfit: Boolean(body.commercialLimits?.canViewCostAndProfit ?? firstRole.default_commercial_limits_can_view_cost_and_profit),
    };
    try {
      await transaction(async (client) => {
        await client.query(
          'INSERT INTO crm.staff_users (id,auth_user_id,full_name,username,email,mobile,job_title,department_id,data_scope,commercial_limits_max_discount_percent,commercial_limits_min_price_percent_of_base,commercial_limits_max_deal_amount,commercial_limits_can_approve_credit,commercial_limits_can_approve_payment,commercial_limits_can_issue_final_invoice,commercial_limits_can_view_financials,commercial_limits_can_view_cost_and_profit,is_active,is_primary_admin,created_at,updated_at,revision) ' +
            'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,true,false,$18,$18,1)',
          [id, created.data.user.id, fullName, username, email, String(body.mobile || ''), String(body.jobTitle || firstRole.name), body.departmentId || null, cleanDataScope(body.dataScope || firstRole.default_data_scope), limits.maxDiscountPercent, limits.minPricePercentOfBase, limits.maxDealAmount, limits.canApproveCredit, limits.canApprovePayment, limits.canIssueFinalInvoice, limits.canViewFinancials, limits.canViewCostAndProfit, now]
        );
        await replaceStaffRoles(client, id, roleIds);
        await insertStaffOverrides(client, id, mapPermissionObject(body.permissionOverrides));
        await client.query(
          'INSERT INTO crm.audit_logs (id,timestamp,created_at,user_id,user_name,action,module,entity_type,entity_id,status,ip_address,details) VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
          ['audit-' + crypto.randomUUID(), now, context.user.id, context.user.fullName, 'staff_user_created', 'staff', 'user', id, 'success', getClientIp(req), 'کارمند جدید در Supabase Auth و CRM ثبت شد.']
        );
      });
    } catch (error) {
      await deleteSupabaseAuthUser(created.data.user.id).catch(() => undefined);
      throw error;
    }
    const user = await loadStaffRecordById(id);
    res.status(201).json({ ok: true, data: user ? sanitizeStaffUserForClient(user) : null });
  }));

  router.patch('/api/crm/staff/users/:id', requireStaffAuth, requirePermission('staff', 'edit'), asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const target = await loadStaffRecordById(String(req.params.id));
    if (!target) throw new CrmAuthError(404, 'کارمند یافت نشد.');
    const body = req.body || {};
    if (target.isPrimaryAdmin && body.isActive === false) throw new CrmAuthError(400, 'امکان غیرفعال کردن مدیر ارشد مجموعه وجود ندارد.');
    if (body.email !== undefined) {
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new CrmAuthError(400, 'ایمیل معتبر نیست.');
      const updatedAuth = await updateSupabaseAuthUserById(target.authUserId, { email, email_confirm: true });
      if (updatedAuth.error) throw new CrmAuthError(400, 'تغییر ایمیل در Supabase Auth انجام نشد.');
    }
    if (body.newPassword) {
      const newPassword = String(body.newPassword);
      if (newPassword.length < 12 || newPassword.length > 128) throw new CrmAuthError(400, 'رمز جدید باید حداقل ۱۲ نویسه باشد.');
      const updatedAuth = await updateSupabaseAuthUserById(target.authUserId, { password: newPassword });
      if (updatedAuth.error) throw new CrmAuthError(400, 'تغییر رمز در Supabase Auth انجام نشد.');
    }
    const now = new Date().toISOString();
    await transaction(async (client) => {
      await client.query(
        'UPDATE crm.staff_users SET full_name=COALESCE($2,full_name),email=COALESCE($3,email),mobile=COALESCE($4,mobile),job_title=COALESCE($5,job_title),department_id=CASE WHEN $6::boolean THEN $7 ELSE department_id END,data_scope=COALESCE($8,data_scope),commercial_limits_max_discount_percent=COALESCE($9,commercial_limits_max_discount_percent),commercial_limits_min_price_percent_of_base=COALESCE($10,commercial_limits_min_price_percent_of_base),commercial_limits_max_deal_amount=COALESCE($11,commercial_limits_max_deal_amount),commercial_limits_can_approve_credit=COALESCE($12,commercial_limits_can_approve_credit),commercial_limits_can_approve_payment=COALESCE($13,commercial_limits_can_approve_payment),commercial_limits_can_issue_final_invoice=COALESCE($14,commercial_limits_can_issue_final_invoice),commercial_limits_can_view_financials=COALESCE($15,commercial_limits_can_view_financials),commercial_limits_can_view_cost_and_profit=COALESCE($16,commercial_limits_can_view_cost_and_profit),is_active=COALESCE($17,is_active),updated_at=$18,revision=revision+1 WHERE id=$1',
        [target.id, body.fullName !== undefined ? String(body.fullName).trim() : null, body.email !== undefined ? String(body.email).trim().toLowerCase() : null, body.mobile !== undefined ? String(body.mobile).trim() : null, body.jobTitle !== undefined ? String(body.jobTitle).trim() : null, body.departmentId !== undefined, body.departmentId || null, body.dataScope !== undefined ? cleanDataScope(body.dataScope) : null, body.commercialLimits?.maxDiscountPercent ?? null, body.commercialLimits?.minPricePercentOfBase ?? null, body.commercialLimits?.maxDealAmount ?? null, body.commercialLimits?.canApproveCredit ?? null, body.commercialLimits?.canApprovePayment ?? null, body.commercialLimits?.canIssueFinalInvoice ?? null, body.commercialLimits?.canViewFinancials ?? null, body.commercialLimits?.canViewCostAndProfit ?? null, body.isActive !== undefined && !target.isPrimaryAdmin ? Boolean(body.isActive) : null, now]
      );
      if (Array.isArray(body.roleIds) && body.roleIds.length && !target.isPrimaryAdmin) await replaceStaffRoles(client, target.id, body.roleIds.map(String));
      if (body.permissionOverrides !== undefined) await replaceStaffOverrides(client, target.id, mapPermissionObject(body.permissionOverrides));
      if (body.isActive === false) await client.query('UPDATE crm.user_sessions SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL', [target.id, now]);
      await client.query(
        'INSERT INTO crm.audit_logs (id,timestamp,created_at,user_id,user_name,action,module,entity_type,entity_id,status,ip_address,details) VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        ['audit-' + crypto.randomUUID(), now, context.user.id, context.user.fullName, 'staff_user_updated', 'staff', 'user', target.id, 'success', getClientIp(req), 'اطلاعات و مجوزهای کارمند بروزرسانی شد.']
      );
    });
    const updated = await loadStaffRecordById(target.id);
    res.json({ ok: true, data: updated ? sanitizeStaffUserForClient(updated) : null });
  }));

  router.post('/api/crm/staff/roles', requireStaffAuth, requirePermission('staff', 'create'), asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (!name) throw new CrmAuthError(400, 'نام نقش الزامی است.');
    const code = String(body.code || name).trim().toLowerCase().replace(/\s+/g, '_').slice(0, 64);
    const id = 'role-' + crypto.randomUUID();
    const now = new Date().toISOString();
    const limits = body.defaultCommercialLimits || {};
    await transaction(async (client) => {
      await client.query(
        'INSERT INTO crm.roles (id,code,name,description,is_system,default_data_scope,default_commercial_limits_max_discount_percent,default_commercial_limits_min_price_percent_of_base,default_commercial_limits_max_deal_amount,default_commercial_limits_can_approve_credit,default_commercial_limits_can_approve_payment,default_commercial_limits_can_issue_final_invoice,default_commercial_limits_can_view_financials,default_commercial_limits_can_view_cost_and_profit,created_at,updated_at) VALUES ($1,$2,$3,$4,false,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)',
        [id, code, name, String(body.description || ''), cleanDataScope(body.defaultDataScope), Number(limits.maxDiscountPercent ?? 5), Number(limits.minPricePercentOfBase ?? 90), Number(limits.maxDealAmount ?? 300000000), Boolean(limits.canApproveCredit), Boolean(limits.canApprovePayment), Boolean(limits.canIssueFinalInvoice), Boolean(limits.canViewFinancials), Boolean(limits.canViewCostAndProfit), now]
      );
      await insertRolePermissions(client, id, mapPermissionObject(body.permissions));
      await client.query(
        'INSERT INTO crm.audit_logs (id,timestamp,created_at,user_id,user_name,action,module,status,ip_address,details) VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9)',
        ['audit-' + crypto.randomUUID(), now, context.user.id, context.user.fullName, 'role_created', 'staff', 'success', getClientIp(req), 'نقش جدید «' + name + '» ایجاد شد.']
      );
    });
    const role = await loadRoleById(id);
    res.status(201).json({ ok: true, data: role });
  }));

  router.patch('/api/crm/staff/roles/:id', requireStaffAuth, requirePermission('staff', 'edit'), asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const role = await loadRoleById(String(req.params.id));
    if (!role) throw new CrmAuthError(404, 'نقش یافت نشد.');
    if (role.code === 'super_admin') throw new CrmAuthError(400, 'مجوزهای نقش مدیر مجموعه قابل محدودسازی نیست.');
    const body = req.body || {};
    const limits = body.defaultCommercialLimits || {};
    const now = new Date().toISOString();
    await transaction(async (client) => {
      await client.query(
        'UPDATE crm.roles SET name=COALESCE($2,name),description=COALESCE($3,description),default_data_scope=COALESCE($4,default_data_scope),default_commercial_limits_max_discount_percent=COALESCE($5,default_commercial_limits_max_discount_percent),default_commercial_limits_min_price_percent_of_base=COALESCE($6,default_commercial_limits_min_price_percent_of_base),default_commercial_limits_max_deal_amount=COALESCE($7,default_commercial_limits_max_deal_amount),default_commercial_limits_can_approve_credit=COALESCE($8,default_commercial_limits_can_approve_credit),default_commercial_limits_can_approve_payment=COALESCE($9,default_commercial_limits_can_approve_payment),default_commercial_limits_can_issue_final_invoice=COALESCE($10,default_commercial_limits_can_issue_final_invoice),default_commercial_limits_can_view_financials=COALESCE($11,default_commercial_limits_can_view_financials),default_commercial_limits_can_view_cost_and_profit=COALESCE($12,default_commercial_limits_can_view_cost_and_profit),updated_at=$13 WHERE id=$1',
        [role.id, body.name !== undefined ? String(body.name).trim() : null, body.description !== undefined ? String(body.description) : null, body.defaultDataScope !== undefined ? cleanDataScope(body.defaultDataScope) : null, limits.maxDiscountPercent ?? null, limits.minPricePercentOfBase ?? null, limits.maxDealAmount ?? null, limits.canApproveCredit ?? null, limits.canApprovePayment ?? null, limits.canIssueFinalInvoice ?? null, limits.canViewFinancials ?? null, limits.canViewCostAndProfit ?? null, now]
      );
      if (body.permissions !== undefined) {
        await client.query('DELETE FROM crm.roles_permissions WHERE parent_id=$1', [role.id]);
        await insertRolePermissions(client, role.id, mapPermissionObject(body.permissions));
      }
      await client.query(
        'INSERT INTO crm.audit_logs (id,timestamp,created_at,user_id,user_name,action,module,status,ip_address,details) VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9)',
        ['audit-' + crypto.randomUUID(), now, context.user.id, context.user.fullName, 'role_updated', 'staff', 'success', getClientIp(req), 'نقش «' + role.name + '» بروزرسانی شد.']
      );
    });
    res.json({ ok: true, data: await loadRoleById(role.id) });
  }));

  router.delete('/api/crm/staff/roles/:id', requireStaffAuth, requirePermission('staff', 'delete'), asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const role = await loadRoleById(String(req.params.id));
    if (!role) throw new CrmAuthError(404, 'نقش یافت نشد.');
    if (role.isSystem || role.code === 'super_admin') throw new CrmAuthError(400, 'نقش سیستمی قابل حذف نیست.');
    const assigned = await database().query('SELECT count(*)::int AS total FROM crm.staff_users_role_ids WHERE value=$1', [role.id]);
    if (Number(assigned.rows[0]?.total || 0) > 0) throw new CrmAuthError(409, 'این نقش به کارکنان اختصاص دارد؛ ابتدا نقش آن‌ها را تغییر دهید.');
    await database().query('DELETE FROM crm.roles WHERE id=$1', [role.id]);
    await writeAudit({ userId: context.user.id, userName: context.user.fullName, action: 'role_deleted', module: 'staff', status: 'success', ipAddress: getClientIp(req), entityId: role.id, details: 'نقش سفارشی حذف شد.' });
    res.json({ ok: true });
  }));

  router.post('/api/crm/staff/departments', requireStaffAuth, requirePermission('staff', 'create'), asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const body = req.body || {};
    const name = String(body.name || '').trim();
    if (!name) throw new CrmAuthError(400, 'نام واحد سازمانی الزامی است.');
    const now = new Date().toISOString();
    const department = {
      id: 'dept-' + crypto.randomUUID(),
      name,
      code: String(body.code || name).trim().toUpperCase().slice(0, 12),
      description: String(body.description || '').trim(),
    };
    await database().query(
      'INSERT INTO crm.departments (id,name,code,description,is_active,created_at,updated_at) VALUES ($1,$2,$3,$4,true,$5,$5)',
      [department.id, department.name, department.code, department.description, now]
    );
    await writeAudit({ userId: context.user.id, userName: context.user.fullName, action: 'department_created', module: 'staff', status: 'success', ipAddress: getClientIp(req), entityId: department.id });
    res.status(201).json({ ok: true, data: { ...department, isActive: true, createdAt: now, updatedAt: now } });
  }));

  router.get('/api/crm/approvals', requireStaffAuth, asyncRoute(async (req, res) => {
    if (process.env.CRM_PREVIEW_MODE === '1') return res.json({ ok: true, data: [] });
    const context = req.staffAuth!;
    const canApproveAny = context.isSuperAdmin || hasStaffPermission(context, 'proformas', 'approve') || hasStaffPermission(context, 'finance', 'approve');
    const result = await database().query(
      'SELECT * FROM crm.approval_requests WHERE ($1::boolean OR requested_by_user_id=$2) ORDER BY created_at DESC LIMIT 500',
      [canApproveAny, context.user.id]
    );
    res.json({ ok: true, data: result.rows.map((row: DbRow) => ({
      id: String(row.id), type: row.type, status: row.status, entityType: row.entity_type, entityId: row.entity_id,
      entityTitle: row.entity_title, requestedByUserId: row.requested_by_user_id, requestedByName: row.requested_by_name,
      reason: row.reason, requestedValue: row.requested_value === null ? undefined : Number(row.requested_value),
      allowedLimit: row.allowed_limit === null ? undefined : Number(row.allowed_limit), decisionByUserId: row.decision_by_user_id,
      decisionByName: row.decision_by_name, decisionNote: row.decision_note, decidedAt: row.decided_at,
      createdAt: row.created_at, updatedAt: row.updated_at,
    })) });
  }));

  router.post('/api/crm/approvals/:id/decide', requireStaffAuth, asyncRoute(async (req, res) => {
    const context = req.staffAuth!;
    const decision = req.body?.decision;
    if (decision !== 'approved' && decision !== 'rejected') throw new CrmAuthError(400, 'تصمیم باید approved یا rejected باشد.');
    const target = await database().query('SELECT * FROM crm.approval_requests WHERE id=$1 LIMIT 1', [req.params.id]);
    if (!target.rowCount) throw new CrmAuthError(404, 'درخواست تأیید یافت نشد.');
    const row = target.rows[0];
    const needsFinance = ['credit_approval', 'payment_confirmation', 'final_invoice_request'].includes(String(row.type));
    const allowed = needsFinance
      ? context.isSuperAdmin || context.commercialLimits.canApprovePayment || context.commercialLimits.canApproveCredit || hasStaffPermission(context, 'finance', 'approve')
      : context.isSuperAdmin || hasStaffPermission(context, 'proformas', 'approve') || hasStaffPermission(context, 'deals', 'approve');
    if (!allowed) throw new CrmAuthError(403, 'شما مجوز تأیید یا رد این درخواست را ندارید.');
    const now = new Date().toISOString();
    const result = await database().query(
      "UPDATE crm.approval_requests SET status=$2,decision_by_user_id=$3,decision_by_name=$4,decision_note=$5,decided_at=$6,updated_at=$6 WHERE id=$1 AND status='pending' RETURNING *",
      [req.params.id, decision, context.user.id, context.user.fullName, String(req.body?.note || '').trim(), now]
    );
    if (!result.rowCount) throw new CrmAuthError(409, 'این درخواست قبلاً تعیین تکلیف شده است.');
    await writeAudit({ userId: context.user.id, userName: context.user.fullName, action: 'approval_' + decision, module: 'approvals', status: 'success', ipAddress: getClientIp(req), entityType: String(row.entity_type), entityId: String(row.entity_id), reason: String(req.body?.note || '') });
    res.json({ ok: true, data: result.rows[0] });
  }));

  router.get('/api/crm/security-audit-logs', requireStaffAuth, requirePermission('staff', 'view'), asyncRoute(async (_req, res) => {
    if (process.env.CRM_PREVIEW_MODE === '1') return res.json({ ok: true, data: [] });
    const result = await database().query('SELECT * FROM crm.audit_logs ORDER BY created_at DESC LIMIT 200');
    res.json({ ok: true, data: result.rows.map((row: DbRow) => ({
      id: row.id, timestamp: row.timestamp, createdAt: row.created_at, userId: row.user_id, userName: row.user_name,
      action: row.action, module: row.module, entityType: row.entity_type, entityId: row.entity_id, status: row.status,
      ipAddress: row.ip_address, reason: row.reason, details: row.details,
    })) });
  }));

  return router;
}
