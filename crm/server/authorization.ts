import type { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import {
  appendSecurityAuditLogInDb,
  crmRepo,
  type CrmDatabase,
  type CrmModuleKey,
  type CrmActionKey,
} from './db.ts';
import {
  hasStaffPermission,
  requireStaffAuth,
  type EffectiveStaffContext,
} from './auth.ts';

type Grant = { module: CrmModuleKey; action: CrmActionKey };
type Policy = {
  method: string;
  path: string;
  grants: Grant[];
  special?: 'approval-decision' | 'dossier-read' | 'dossier-create' | 'dossier-edit' | 'dossier-delete' | 'catalog-read' | 'finance-payment-approval' | 'invoice-issue' | 'finance-data-read';
  record?: 'contact' | 'deal' | 'inquiry' | 'proforma' | 'order' | 'payment' | 'cheque' | 'supply' | 'shipment' | 'return' | 'activity' | 'task' | 'ticket' | 'attachment' | 'note' | 'staff' | 'approval';
};

const grant = (module: CrmModuleKey, action: CrmActionKey): Grant => ({ module, action });
const policy = (
  method: string,
  path: string,
  module: CrmModuleKey,
  action: CrmActionKey,
  options: Pick<Policy, 'special' | 'record'> = {},
): Policy => ({ method, path, grants: [grant(module, action)], ...options });
const anyPolicy = (
  method: string,
  path: string,
  grants: Grant[],
  options: Pick<Policy, 'special' | 'record'> = {},
): Policy => ({ method, path, grants, ...options });

/**
 * Exact Express route-template inventory for every staff-facing CRM endpoint.
 * New CRM routes are denied until their verb, module grant, and record scope are
 * explicitly added here. Public share links and service-to-service APIs use
 * their own token/signature guards and are intentionally outside this table.
 */
export const CRM_ENDPOINT_POLICIES: readonly Policy[] = [
  policy('GET', '/api/crm/bootstrap', 'workspace', 'view'),
  policy('GET', '/api/crm/supabase-schema', 'integrations', 'view'),
  policy('GET', '/api/crm/database-backup', 'settings', 'download'),

  policy('GET', '/api/crm/contacts', 'contacts', 'view'),
  policy('POST', '/api/crm/contacts', 'contacts', 'create'),
  policy('PATCH', '/api/crm/contacts/:id', 'contacts', 'edit', { record: 'contact' }),
  policy('DELETE', '/api/crm/contacts/:id', 'contacts', 'delete', { record: 'contact' }),
  policy('POST', '/api/crm/contacts/bulk-update', 'contacts', 'edit'),
  policy('POST', '/api/crm/contacts/bulk-delete', 'contacts', 'delete'),
  policy('POST', '/api/crm/contacts/:id/portal/provision', 'contacts', 'edit', { record: 'contact' }),
  policy('GET', '/api/crm/contacts/:id/portal/preview', 'contacts', 'view', { record: 'contact' }),
  policy('POST', '/api/crm/contacts/:id/sync-site', 'integrations', 'edit', { record: 'contact' }),
  policy('POST', '/api/crm/contacts/:id/events', 'contacts', 'edit', { record: 'contact' }),
  policy('POST', '/api/crm/import/contacts', 'contacts', 'create'),
  policy('GET', '/api/crm/contacts/duplicates', 'contacts', 'view'),
  policy('POST', '/api/crm/contacts/merge', 'contacts', 'edit'),
  policy('POST', '/api/crm/contacts/:id/addresses', 'contacts', 'edit', { record: 'contact' }),
  policy('POST', '/api/crm/contacts/:id/related-persons', 'contacts', 'edit', { record: 'contact' }),
  policy('PATCH', '/api/crm/contacts/:id/recurring-followup', 'contacts', 'edit', { record: 'contact' }),

  policy('GET', '/api/crm/price-lists', 'price_lists', 'view'),
  policy('POST', '/api/crm/price-lists', 'price_lists', 'create'),
  policy('PATCH', '/api/crm/price-lists/:id', 'price_lists', 'edit'),
  policy('POST', '/api/crm/price-lists/items', 'price_lists', 'edit_price'),
  policy('PATCH', '/api/crm/price-lists/items/:id', 'price_lists', 'edit_price'),
  policy('DELETE', '/api/crm/price-lists/items/:id', 'price_lists', 'delete'),
  policy('POST', '/api/crm/import/price-list', 'price_lists', 'edit_price'),

  policy('GET', '/api/crm/deals', 'deals', 'view'),
  policy('POST', '/api/crm/deals', 'deals', 'create'),
  policy('PATCH', '/api/crm/deals/:id', 'deals', 'edit', { record: 'deal' }),
  policy('DELETE', '/api/crm/deals/:id', 'deals', 'delete', { record: 'deal' }),
  policy('POST', '/api/crm/pipelines', 'deals', 'edit'),
  policy('DELETE', '/api/crm/pipelines/:id', 'deals', 'delete'),
  policy('POST', '/api/crm/export/log', 'deals', 'export_excel'),

  policy('PUT', '/api/integrations/accounting/config', 'integrations', 'edit'),
  policy('POST', '/api/integrations/accounting/test', 'integrations', 'view'),
  policy('POST', '/api/integrations/accounting/sync-prices', 'integrations', 'edit'),
  policy('POST', '/api/integrations/accounting/push-deal/:dealId', 'integrations', 'edit', { record: 'deal' }),
  policy('PUT', '/api/integrations/website/config', 'integrations', 'edit'),
  policy('POST', '/api/integrations/website/api-keys', 'integrations', 'edit'),
  policy('DELETE', '/api/integrations/website/api-keys/:id', 'integrations', 'delete'),
  policy('POST', '/api/integrations/website/test-webhook', 'integrations', 'view'),

  policy('PUT', '/api/crm/seller-profile', 'settings', 'edit'),
  policy('PUT', '/api/crm/sanatpish/config', 'integrations', 'edit'),
  policy('POST', '/api/crm/sanatpish/ping', 'integrations', 'view'),
  policy('POST', '/api/crm/sanatpish/polling/toggle', 'integrations', 'edit'),
  policy('GET', '/api/crm/audit-logs', 'staff', 'view'),
  policy('POST', '/api/crm/sanatpish/test', 'integrations', 'view'),
  policy('GET', '/api/crm/sanatpish/catalog', 'integrations', 'view', { special: 'catalog-read' }),
  policy('POST', '/api/crm/sanatpish/sync', 'integrations', 'edit'),
  policy('PUT', '/api/crm/settings/lists', 'settings', 'edit'),

  policy('GET', '/api/crm/proformas', 'proformas', 'view'),
  policy('GET', '/api/crm/final-invoices', 'invoices', 'view', { special: 'finance-data-read' }),
  policy('POST', '/api/crm/proformas', 'proformas', 'create'),
  policy('PUT', '/api/crm/proformas/:id', 'proformas', 'edit', { record: 'proforma' }),
  policy('DELETE', '/api/crm/proformas/:id', 'proformas', 'delete', { record: 'proforma' }),
  policy('POST', '/api/crm/proformas/:id/send', 'proformas', 'edit', { record: 'proforma' }),
  policy('POST', '/api/crm/proformas/:id/customer-action', 'proformas', 'edit', { record: 'proforma' }),
  policy('POST', '/api/crm/proformas/:id/confirm-payment', 'finance', 'approve_payment', { special: 'finance-payment-approval', record: 'proforma' }),
  policy('POST', '/api/crm/proformas/:id/issue-final-invoice', 'invoices', 'issue_final_invoice', { special: 'invoice-issue', record: 'proforma' }),

  policy('GET', '/api/crm/staff', 'staff', 'view'),
  policy('POST', '/api/crm/staff/users', 'staff', 'create'),
  policy('PATCH', '/api/crm/staff/users/:id', 'staff', 'edit'),
  policy('POST', '/api/crm/staff/roles', 'staff', 'create'),
  policy('PATCH', '/api/crm/staff/roles/:id', 'staff', 'edit'),
  policy('DELETE', '/api/crm/staff/roles/:id', 'staff', 'delete'),
  policy('POST', '/api/crm/staff/departments', 'staff', 'create'),
  policy('GET', '/api/crm/approvals', 'workspace', 'view'),
  anyPolicy('POST', '/api/crm/approvals/:id/decide', [
    grant('proformas', 'approve'), grant('deals', 'approve'), grant('finance', 'approve'),
  ], { special: 'approval-decision', record: 'approval' }),
  policy('GET', '/api/crm/security-audit-logs', 'staff', 'view'),

  policy('GET', '/api/crm/inquiries', 'inquiries', 'view'),
  policy('POST', '/api/crm/inquiries', 'inquiries', 'create'),
  policy('PATCH', '/api/crm/inquiries/:id', 'inquiries', 'edit', { record: 'inquiry' }),
  policy('POST', '/api/crm/inquiries/:id/convert', 'proformas', 'create', { record: 'inquiry' }),
  policy('POST', '/api/crm/quick-sale', 'orders', 'create'),
  policy('GET', '/api/crm/orders', 'orders', 'view'),
  policy('POST', '/api/crm/orders/from-proforma/:proformaId', 'orders', 'create', { record: 'proforma' }),
  policy('PATCH', '/api/crm/orders/:id', 'orders', 'edit', { record: 'order' }),
  policy('GET', '/api/crm/proformas/:id/versions', 'proformas', 'view', { record: 'proforma' }),
  policy('POST', '/api/crm/proformas/:id/revision', 'proformas', 'edit', { record: 'proforma' }),
  policy('POST', '/api/crm/proformas/:id/expire', 'proformas', 'edit', { record: 'proforma' }),
  policy('POST', '/api/crm/proformas/:id/convert-currency', 'proformas', 'edit', { record: 'proforma' }),

  policy('GET', '/api/crm/finance/overview', 'finance', 'view', { special: 'finance-data-read' }),
  anyPolicy('POST', '/api/crm/finance/payments', [
    grant('finance', 'create'), grant('orders', 'create'), grant('proformas', 'edit'),
  ]),
  policy('POST', '/api/crm/finance/payments/:id/verify', 'finance', 'approve_payment', { record: 'payment' }),
  policy('POST', '/api/crm/finance/cheques', 'finance', 'create'),
  policy('PATCH', '/api/crm/finance/cheques/:id', 'finance', 'approve', { record: 'cheque' }),
  policy('POST', '/api/crm/finance/credit-check', 'finance', 'view_financials'),
  policy('POST', '/api/crm/finance/credit-reservations', 'finance', 'approve_credit'),
  policy('POST', '/api/crm/orders/:id/issue-final-invoice', 'invoices', 'issue_final_invoice', { special: 'invoice-issue', record: 'order' }),
  policy('GET', '/api/crm/supply', 'supply', 'view'),
  policy('POST', '/api/crm/supply', 'supply', 'create'),
  policy('PATCH', '/api/crm/supply/:id', 'supply', 'edit', { record: 'supply' }),
  policy('GET', '/api/crm/shipments', 'shipping', 'view'),
  policy('POST', '/api/crm/shipments', 'shipping', 'create'),
  policy('PATCH', '/api/crm/shipments/:id', 'shipping', 'edit', { record: 'shipment' }),
  policy('GET', '/api/crm/returns', 'returns', 'view'),
  policy('POST', '/api/crm/returns', 'returns', 'create'),
  policy('PATCH', '/api/crm/returns/:id', 'returns', 'approve', { record: 'return' }),

  policy('GET', '/api/crm/activities', 'activities', 'view'),
  policy('POST', '/api/crm/activities', 'activities', 'create'),
  policy('PATCH', '/api/crm/activities/:id', 'activities', 'edit', { record: 'activity' }),
  policy('DELETE', '/api/crm/activities/:id', 'activities', 'delete', { record: 'activity' }),
  policy('GET', '/api/crm/notifications', 'workspace', 'view'),
  policy('POST', '/api/crm/notifications/read-all', 'workspace', 'edit'),
  anyPolicy('POST', '/api/crm/support/tickets', [grant('inquiries', 'create'), grant('contacts', 'edit')]),
  policy('GET', '/api/crm/sms/config', 'sms', 'view'),
  policy('PUT', '/api/crm/sms/config', 'sms', 'edit'),
  policy('POST', '/api/crm/sms/test-connection', 'sms', 'view'),
  policy('POST', '/api/crm/sms/send', 'sms', 'create'),
  policy('POST', '/api/crm/sms/lines', 'sms', 'create'),
  policy('PATCH', '/api/crm/sms/lines/:id', 'sms', 'edit'),
  policy('DELETE', '/api/crm/sms/lines/:id', 'sms', 'delete'),
  policy('POST', '/api/crm/sms/templates', 'sms', 'create'),
  policy('DELETE', '/api/crm/sms/templates/:id', 'sms', 'delete'),
  policy('POST', '/api/crm/sms/automations', 'sms', 'create'),
  policy('PATCH', '/api/crm/sms/automations/:id', 'sms', 'edit'),
  policy('DELETE', '/api/crm/sms/automations/:id', 'sms', 'delete'),
  policy('PATCH', '/api/crm/sms/received/:id/read', 'sms', 'edit'),
  policy('GET', '/api/crm/automations', 'automation', 'view'),
  policy('POST', '/api/crm/automations', 'automation', 'create'),
  policy('PATCH', '/api/crm/automations/:id', 'automation', 'edit'),
  policy('POST', '/api/crm/automations/run', 'automation', 'edit'),
  policy('GET', '/api/crm/goals', 'goals', 'view'),
  policy('POST', '/api/crm/goals', 'goals', 'create'),
  policy('POST', '/api/crm/commissions/rules', 'goals', 'create'),
  policy('POST', '/api/crm/commissions/calculate', 'goals', 'approve'),
  policy('PATCH', '/api/crm/commissions/:id', 'goals', 'approve'),
  policy('GET', '/api/crm/industrial/factories', 'industrial', 'view'),
  policy('POST', '/api/crm/industrial/factories', 'industrial', 'create'),
  policy('POST', '/api/crm/industrial/factories/:factoryId/machines', 'industrial', 'edit'),
  policy('POST', '/api/crm/industrial/factories/:factoryId/machines/:machineId/parts', 'industrial', 'edit'),
  policy('POST', '/api/crm/industrial/forza-records', 'industrial', 'create'),
  policy('GET', '/api/crm/industrial/periodic-purchase-list/:contactId', 'industrial', 'view', { record: 'contact' }),
  policy('GET', '/api/crm/insights', 'reports', 'view'),
  anyPolicy('GET', '/api/crm/catalog/search', [
    grant('price_lists', 'view'), grant('proformas', 'view'), grant('inquiries', 'view'), grant('orders', 'view'),
  ], { special: 'catalog-read' }),
  policy('GET', '/api/crm/system-settings', 'settings', 'view'),
  policy('PUT', '/api/crm/system-settings', 'settings', 'edit'),
  policy('GET', '/api/crm/backups', 'settings', 'view'),
  policy('POST', '/api/crm/backups', 'settings', 'edit'),
  policy('POST', '/api/crm/backups/restore', 'settings', 'approve'),
  policy('POST', '/api/crm/system/factory-reset', 'settings', 'approve'),
  policy('GET', '/api/crm/daily-tasks', 'staff', 'view'),
  policy('POST', '/api/crm/daily-tasks', 'staff', 'create'),
  policy('PATCH', '/api/crm/daily-tasks/:id', 'staff', 'edit', { record: 'task' }),
  policy('DELETE', '/api/crm/daily-tasks/:id', 'staff', 'delete', { record: 'task' }),
  policy('GET', '/api/crm/cards', 'deals', 'view'),
  policy('POST', '/api/crm/cards', 'deals', 'create'),
  policy('PATCH', '/api/crm/cards/:id', 'deals', 'edit'),
  policy('DELETE', '/api/crm/cards/:id', 'deals', 'delete'),
  policy('PUT', '/api/crm/card-pipelines/:id', 'deals', 'edit'),
  policy('POST', '/api/crm/proformas/:id/share-token', 'proformas', 'edit', { record: 'proforma' }),

  policy('GET', '/api/crm/pins', 'workspace', 'view'),
  policy('POST', '/api/crm/pins/toggle', 'workspace', 'edit'),
  policy('GET', '/api/crm/custom-fields', 'settings', 'view'),
  policy('POST', '/api/crm/custom-fields', 'settings', 'edit'),
  policy('DELETE', '/api/crm/custom-fields/:id', 'settings', 'edit'),
  anyPolicy('PATCH', '/api/crm/custom-fields/values/:entityType/:entityId', [
    grant('contacts', 'edit'), grant('deals', 'edit'), grant('orders', 'edit'), grant('proformas', 'edit'),
  ], { special: 'dossier-edit' }),
  policy('GET', '/api/crm/dossier-notes', 'workspace', 'view', { special: 'dossier-read' }),
  policy('POST', '/api/crm/dossier-notes', 'workspace', 'edit', { special: 'dossier-create' }),
  policy('PATCH', '/api/crm/dossier-notes/:id', 'workspace', 'edit', { special: 'dossier-edit', record: 'note' }),
  policy('DELETE', '/api/crm/dossier-notes/:id', 'workspace', 'edit', { special: 'dossier-delete', record: 'note' }),
  policy('GET', '/api/crm/attachments', 'workspace', 'view', { special: 'dossier-read' }),
  policy('POST', '/api/crm/attachments', 'workspace', 'edit', { special: 'dossier-create' }),
  policy('GET', '/api/crm/attachments/:id/download', 'workspace', 'view', { special: 'dossier-read', record: 'attachment' }),
  policy('DELETE', '/api/crm/attachments/:id', 'workspace', 'edit', { special: 'dossier-delete', record: 'attachment' }),
  policy('PATCH', '/api/crm/contacts/:id/recurring-followup', 'contacts', 'edit', { record: 'contact' }),
  policy('POST', '/api/crm/reorder', 'settings', 'edit'),

  policy('GET', '/api/didar/sms', 'sms', 'view'),
  policy('POST', '/api/didar/sms/send', 'sms', 'create'),
];

/** Non-staff CRM APIs with a distinct existing boundary: public health/auth,
 * website API-key routes, signed callbacks, and customer share-token portals. */
export const CRM_NON_STAFF_ENDPOINTS = [
  { method: 'GET', path: '/api/health', guard: 'public-health' },
  { method: 'GET', path: '/api/auth/status', guard: 'public-auth-status' },
  { method: 'POST', path: '/api/auth/setup-admin', guard: 'first-run-locked' },
  { method: 'POST', path: '/api/auth/login', guard: 'rate-limited-password-auth' },
  { method: 'GET', path: '/api/auth/me', guard: 'staff-session' },
  { method: 'POST', path: '/api/auth/logout', guard: 'staff-session' },
  { method: 'POST', path: '/api/auth/change-password', guard: 'staff-session' },
  { method: 'GET', path: '/api/auth/sessions', guard: 'staff-session' },
  { method: 'DELETE', path: '/api/auth/sessions/:id', guard: 'staff-session' },
  { method: 'POST', path: '/api/integrations/accounting/webhook/price-update', guard: 'signed-webhook' },
  { method: 'GET', path: '/api/v1/portal/customer/:identifier', guard: 'website-api-key' },
  { method: 'GET', path: '/api/v1/portal/prices/:identifier', guard: 'website-api-key' },
  { method: 'POST', path: '/api/v1/webhooks/website/order', guard: 'website-api-key' },
  { method: 'POST', path: '/api/v1/inquiries', guard: 'website-api-key' },
  { method: 'GET', path: '/api/v1/proformas', guard: 'website-api-key' },
  { method: 'GET', path: '/api/v1/proformas/:id', guard: 'website-api-key' },
  { method: 'POST', path: '/api/v1/proformas/:id/customer-action', guard: 'website-api-key' },
  { method: 'POST', path: '/api/v1/orders/payment-confirmed', guard: 'website-api-key' },
  { method: 'POST', path: '/api/v1/websites/sanatpish/events/customer-decision', guard: 'signed-webhook' },
  { method: 'POST', path: '/api/v1/websites/sanatpish/events/cart-checkout', guard: 'signed-webhook' },
  { method: 'POST', path: '/api/v1/websites/sanatpish/events/payment', guard: 'signed-webhook' },
  { method: 'POST', path: '/api/v1/websites/sanatpish/events/forza', guard: 'signed-webhook' },
  { method: 'POST', path: '/api/v1/websites/sanatpish/events/support', guard: 'signed-webhook' },
  { method: 'GET', path: '/api/public/proformas/:token', guard: 'public-share-token' },
  { method: 'POST', path: '/api/public/proformas/:token/decision', guard: 'public-share-token' },
  { method: 'POST', path: '/api/webhooks/sms/inbound', guard: 'sms-webhook-secret-or-staff-permission' },
  { method: 'GET', path: '/api/webhooks/sms/inbound', guard: 'sms-webhook-secret-or-staff-permission' },
] as const;

const routeRegexCache = new Map<string, RegExp>();
function routeMatches(template: string, path: string): boolean {
  let regex = routeRegexCache.get(template);
  if (!regex) {
    const escaped = template.split('/').map((part) => part.startsWith(':') ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/');
    regex = new RegExp(`^${escaped}/?$`);
    routeRegexCache.set(template, regex);
  }
  return regex.test(path);
}

export function resolveCrmEndpointPolicy(method: string, path: string): Policy | null {
  const normalizedMethod = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  return CRM_ENDPOINT_POLICIES.find((entry) => entry.method === normalizedMethod && routeMatches(entry.path, path)) || null;
}

export function resolveCrmNonStaffEndpoint(method: string, path: string) {
  const normalizedMethod = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  return CRM_NON_STAFF_ENDPOINTS.find((entry) => entry.method === normalizedMethod && routeMatches(entry.path, path)) || null;
}

export function isSmsWebhookSecretValid(expected: string, supplied: string): boolean {
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && crypto.timingSafeEqual(expectedBytes, suppliedBytes);
}

export type ScopeRecord = Record<string, any>;

function userScopeSets(ctx: EffectiveStaffContext, db: CrmDatabase) {
  const departmentUsers = ctx.dataScope === 'department' && ctx.user.departmentId
    ? db.users.filter((user) => user.departmentId === ctx.user.departmentId)
    : [];
  return {
    ids: new Set([ctx.user.id, ...departmentUsers.map((user) => user.id)]),
    names: new Set([ctx.user.fullName.trim(), ...departmentUsers.map((user) => user.fullName.trim())]),
  };
}

function assignedToScope(record: ScopeRecord, ctx: EffectiveStaffContext, db: CrmDatabase): boolean {
  if (ctx.isSuperAdmin || ctx.dataScope === 'all') return true;
  const { ids, names } = userScopeSets(ctx, db);
  const idFields = ['userId', 'assignedUserId', 'ownerUserId', 'createdByUserId', 'uploadedByUserId', 'requestedByUserId', 'assignedToUserId', 'assignedByUserId'];
  const nameFields = ['owner', 'assignedExpert', 'createdBy', 'uploadedByName', 'requestedBy', 'assignedToName', 'assignedByName', 'authorName'];
  const idsPresent = idFields.filter((field) => record[field] !== undefined && record[field] !== null && record[field] !== '');
  const namesPresent = nameFields.filter((field) => record[field] !== undefined && record[field] !== null && record[field] !== '');
  if (idsPresent.length || namesPresent.length) {
    return idsPresent.some((field) => ids.has(String(record[field]))) || namesPresent.some((field) => names.has(String(record[field]).trim()));
  }
  return false;
}

const RELATIONS: Array<{ field: string; collection: keyof CrmDatabase }> = [
  { field: 'contactId', collection: 'contacts' },
  { field: 'dealId', collection: 'deals' },
  { field: 'orderId', collection: 'orders' },
  { field: 'proformaId', collection: 'proformas' },
  { field: 'inquiryId', collection: 'inquiries' },
];

export function canAccessCrmRecord(
  record: ScopeRecord,
  ctx: EffectiveStaffContext,
  db: CrmDatabase,
  visited = new Set<string>(),
): boolean {
  if (ctx.isSuperAdmin || ctx.dataScope === 'all') return true;
  const key = `${record.id || ''}:${record.entityType || ''}:${record.entityId || ''}`;
  if (visited.has(key)) return false;
  visited.add(key);

  // A linked child inherits the parent's scope; a child's own owner/creator field
  // must never override an out-of-scope customer relationship.
  for (const relation of RELATIONS) {
    const id = record[relation.field];
    if (!id) continue;
    const parent = (db[relation.collection] as ScopeRecord[]).find((row) => row.id === String(id));
    return Boolean(parent && canAccessCrmRecord(parent, ctx, db, visited));
  }

  if (record.entityType && record.entityId) {
    const parentCollection: Partial<Record<string, keyof CrmDatabase>> = {
      contact: 'contacts', deal: 'deals', order: 'orders', proforma: 'proformas',
    };
    const collection = parentCollection[String(record.entityType)];
    if (collection) {
      const parent = (db[collection] as ScopeRecord[]).find((row) => row.id === String(record.entityId));
      return Boolean(parent && canAccessCrmRecord(parent, ctx, db, visited));
    }
  }
  return assignedToScope(record, ctx, db);
}

export function filterCrmRecordsByScope<T extends ScopeRecord>(records: T[], ctx: EffectiveStaffContext, db: CrmDatabase): T[] {
  if (ctx.isSuperAdmin || ctx.dataScope === 'all') return records;
  return records.filter((record) => canAccessCrmRecord(record, ctx, db));
}

function permissionGranted(ctx: EffectiveStaffContext, grants: Grant[]): boolean {
  return ctx.isSuperAdmin || grants.some(({ module, action }) => hasStaffPermission(ctx, module, action));
}

function specialPermissionGranted(entry: Policy, req: Request, ctx: EffectiveStaffContext, db: CrmDatabase): boolean {
  if (!entry.special) return permissionGranted(ctx, entry.grants);
  if (entry.special === 'catalog-read') return permissionGranted(ctx, entry.grants);
  if (entry.special === 'finance-data-read') return permissionGranted(ctx, entry.grants) && (ctx.isSuperAdmin || ctx.commercialLimits.canViewFinancials || hasStaffPermission(ctx, 'finance', 'view') || hasStaffPermission(ctx, 'finance', 'view_financials'));
  if (entry.special === 'finance-payment-approval') return ctx.isSuperAdmin || ctx.commercialLimits.canApprovePayment || hasStaffPermission(ctx, 'finance', 'approve_payment') || hasStaffPermission(ctx, 'finance', 'approve');
  if (entry.special === 'invoice-issue') return ctx.isSuperAdmin || ctx.commercialLimits.canIssueFinalInvoice || hasStaffPermission(ctx, 'invoices', 'issue_final_invoice');
  if (entry.special === 'approval-decision') {
    const approval = db.approvalRequests.find((row) => row.id === String(req.params?.id || ''));
    if (!approval) return false;
    const finance = ['credit_approval', 'payment_confirmation', 'final_invoice_request'].includes(approval.type);
    if (finance) return ctx.isSuperAdmin || ctx.commercialLimits.canApprovePayment || ctx.commercialLimits.canApproveCredit ||
      hasStaffPermission(ctx, 'finance', 'approve') || hasStaffPermission(ctx, 'finance', 'approve_payment') || hasStaffPermission(ctx, 'finance', 'approve_credit');
    return ctx.isSuperAdmin || hasStaffPermission(ctx, 'proformas', 'approve') || hasStaffPermission(ctx, 'deals', 'approve');
  }
  if (entry.special.startsWith('dossier-')) {
    const kind = String(req.params?.entityType || req.body?.entityType || req.query?.entityType || '');
    const entityId = String(req.params?.entityId || req.body?.entityId || req.query?.entityId || '');
    const noteOrAttachmentId = String(req.params?.id || '');
    let entityType = kind;
    let parentId = entityId;
    if (noteOrAttachmentId && (entry.record === 'note' || entry.record === 'attachment')) {
      const source = entry.record === 'note' ? db.dossierNotes : db.attachments;
      const record = source.find((row) => row.id === noteOrAttachmentId);
      if (!record) return false;
      entityType = record.entityType;
      parentId = record.entityId;
    }
    const targetModule: Partial<Record<string, CrmModuleKey>> = {
      contact: 'contacts', deal: 'deals', order: 'orders', proforma: 'proformas',
    };
    const module = targetModule[entityType];
    if (!module || !parentId) {
      if (entry.special === 'dossier-read') return ['contacts', 'deals', 'orders', 'proformas'].some((key) => hasStaffPermission(ctx, key as CrmModuleKey, 'view'));
      return false;
    }
    const action = entry.special === 'dossier-read' ? 'view' : 'edit';
    if (!hasStaffPermission(ctx, module, action) && !ctx.isSuperAdmin) return false;
    const collection: Partial<Record<string, keyof CrmDatabase>> = {
      contact: 'contacts', deal: 'deals', order: 'orders', proforma: 'proformas',
    };
    const parent = (db[collection[entityType]!] as ScopeRecord[]).find((row) => row.id === parentId);
    return Boolean(parent && canAccessCrmRecord(parent, ctx, db));
  }
  return false;
}

export function authorizeCrmEndpoint(
  method: string,
  path: string,
  ctx: EffectiveStaffContext,
  req?: Request,
  db: CrmDatabase = crmRepo.read(),
): { allowed: boolean; reason?: 'unclassified' | 'permission' | 'scope'; policy: Policy | null } {
  const entry = resolveCrmEndpointPolicy(method, path);
  if (!entry) return { allowed: false, reason: 'unclassified', policy: null };
  const requestLike = req || ({ params: {}, query: {}, body: {} } as Request);
  if (!specialPermissionGranted(entry, requestLike, ctx, db)) return { allowed: false, reason: 'permission', policy: entry };

  if (entry.record) {
    const routeId = String(requestLike.params?.id || requestLike.params?.contactId || requestLike.params?.proformaId || requestLike.params?.dealId || '');
    if (routeId) {
      const listByType: Record<string, ScopeRecord[]> = {
        contact: db.contacts, deal: db.deals, inquiry: db.inquiries, proforma: db.proformas, order: db.orders,
        payment: db.payments, cheque: db.cheques, supply: db.supplyRequests, shipment: db.shipments,
        return: db.returns, activity: db.activities, task: db.dailyTasks || [], ticket: db.supportTickets,
        attachment: db.attachments, note: db.dossierNotes, staff: db.users, approval: db.approvalRequests,
      };
      const item = listByType[entry.record]?.find((record) => record.id === routeId);
      if (!item || !canAccessCrmRecord(item, ctx, db)) return { allowed: false, reason: 'scope', policy: entry };
    }
  }

  return { allowed: true, policy: entry };
}

function resolveRequiredReferenceIds(req: Request): Array<{ type: string; id: string }> {
  const body = req.body || {};
  const query = req.query || {};
  const refs: Array<{ type: string; id: string }> = [];
  const add = (type: string, value: unknown) => { if (typeof value === 'string' && value.trim()) refs.push({ type, id: value.trim() }); };
  add('contact', body.contactId || query.contactId);
  add('deal', body.dealId || query.dealId);
  add('order', body.orderId || query.orderId);
  add('proforma', body.proformaId || query.proformaId);
  add('inquiry', body.inquiryId || query.inquiryId);
  add('contact', body.primaryId);
  add('contact', body.duplicateId);
  if (Array.isArray(body.ids)) for (const id of body.ids) add('contact', id);
  if (body.entityType && body.entityId) add(String(body.entityType), body.entityId);
  const refFields: Record<string, string> = {
    contactId: 'contact', dealId: 'deal', orderId: 'order', proformaId: 'proforma', inquiryId: 'inquiry',
  };
  const pending: unknown[] = [body];
  const visited = new Set<object>();
  while (pending.length) {
    const current = pending.pop();
    if (!current || typeof current !== 'object' || visited.has(current as object)) continue;
    visited.add(current as object);
    if (Array.isArray(current)) { pending.push(...current); continue; }
    for (const [key, value] of Object.entries(current as Record<string, unknown>)) {
      if (refFields[key]) add(refFields[key], value);
      if (value && typeof value === 'object') pending.push(value);
    }
  }
  return refs.filter((ref, index) => refs.findIndex((candidate) => candidate.type === ref.type && candidate.id === ref.id) === index);
}

function referenceAllowed(type: string, id: string, ctx: EffectiveStaffContext, db: CrmDatabase): boolean {
  const collections: Record<string, ScopeRecord[]> = {
    contact: db.contacts, deal: db.deals, order: db.orders, proforma: db.proformas, inquiry: db.inquiries,
  };
  const target = collections[type]?.find((record) => record.id === id);
  return Boolean(target && canAccessCrmRecord(target, ctx, db));
}

export function enforceCrmDataScope(req: Request, ctx: EffectiveStaffContext, db: CrmDatabase = crmRepo.read()): { allowed: boolean; reason?: 'reference-scope' | 'assignment-scope' } {
  if (ctx.isSuperAdmin || ctx.dataScope === 'all') return { allowed: true };
  for (const ref of resolveRequiredReferenceIds(req)) {
    if (!referenceAllowed(ref.type, ref.id, ctx, db)) return { allowed: false, reason: 'reference-scope' };
  }
  const actorIds = userScopeSets(ctx, db).ids;
  const actorNames = userScopeSets(ctx, db).names;
  const assignedIdKeys = new Set(['assignedUserId', 'assignedToUserId', 'ownerUserId', 'assignedByUserId', 'createdByUserId', 'uploadedByUserId']);
  const assignedNameKeys = new Set(['owner', 'assignedExpert', 'assignedToName', 'assignedByName', 'createdBy', 'uploadedByName']);
  const pending: unknown[] = [req.body || {}];
  const visited = new Set<object>();
  while (pending.length) {
    const current = pending.pop();
    if (!current || typeof current !== 'object' || visited.has(current as object)) continue;
    visited.add(current as object);
    if (Array.isArray(current)) { pending.push(...current); continue; }
    for (const [key, value] of Object.entries(current as Record<string, unknown>)) {
      if (assignedIdKeys.has(key) && value && !actorIds.has(String(value))) return { allowed: false, reason: 'assignment-scope' };
      if (assignedNameKeys.has(key) && value && !actorNames.has(String(value).trim())) return { allowed: false, reason: 'assignment-scope' };
      if (value && typeof value === 'object') pending.push(value);
    }
  }
  return { allowed: true };
}

const RESPONSE_COLLECTIONS: Record<string, string[]> = {
  '/api/crm/contacts': ['data'], '/api/crm/deals': ['data'], '/api/crm/inquiries': ['data'],
  '/api/crm/orders': ['data'], '/api/crm/proformas': ['data'], '/api/crm/final-invoices': ['data'],
  '/api/didar/sms': ['data'],
  '/api/crm/supply': ['data'], '/api/crm/shipments': ['data'], '/api/crm/returns': ['data'],
  '/api/crm/activities': ['data'], '/api/crm/daily-tasks': ['data'], '/api/crm/support/tickets': ['data'],
  '/api/crm/attachments': ['data'], '/api/crm/dossier-notes': ['data'], '/api/crm/finance/overview': ['data'],
};

function scopeNestedResponse(value: any, ctx: EffectiveStaffContext, db: CrmDatabase, parentKey = ''): any {
  if (Array.isArray(value)) {
    if (parentKey === 'customerMergeLogs') {
      return value.filter((entry) => {
        const primary = db.contacts.find((contact) => contact.id === entry.primaryContactId);
        const merged = db.contacts.find((contact) => contact.id === entry.mergedContactId);
        return Boolean(primary && merged && canAccessCrmRecord(primary, ctx, db) && canAccessCrmRecord(merged, ctx, db));
      }).map((entry) => scopeNestedResponse(entry, ctx, db));
    }
    const collectionKeys: Record<string, ScopeRecord[]> = {
      customerAddresses: db.customerAddresses,
      customerRelatedPersons: db.customerRelatedPersons,
      supplyRequests: db.supplyRequests,
      shipments: db.shipments,
      returns: db.returns,
      supportTickets: db.supportTickets,
      smsMessages: db.smsMessages,
      smsReceived: db.smsReceived || [],
      attachments: db.attachments,
      dossierNotes: db.dossierNotes,
      payments: db.payments,
      cheques: db.cheques,
      creditReservations: db.creditReservations,
      activities: db.activities,
      inquiries: db.inquiries,
      orders: db.orders,
      proformas: db.proformas,
      deals: db.deals,
      contacts: db.contacts,
      dailyTasks: db.dailyTasks || [],
      cards: db.cards || [],
      customerEvents: db.customerEvents,
      proformaVersions: db.proformaVersions,
      goals: db.salesGoals,
      finalInvoices: db.finalInvoices,
      customerSpecialPrices: db.customerSpecialPrices,
      commissionRecords: db.commissionRecords,
      factories: db.factories,
      forzaRecords: db.forzaRecords,
    };
    if (collectionKeys[parentKey]) {
      const allowedIds = new Set(filterCrmRecordsByScope(collectionKeys[parentKey], ctx, db).map((row) => row.id));
      return value.filter((record) => record && (allowedIds.has(record.id) || canAccessCrmRecord(record, ctx, db))).map((record) => scopeNestedResponse(record, ctx, db));
    }
    return value.map((item) => scopeNestedResponse(item, ctx, db));
  }
  if (!value || typeof value !== 'object') return value;
  const next: Record<string, any> = {};
  for (const [key, item] of Object.entries(value)) next[key] = scopeNestedResponse(item, ctx, db, key);
  return next;
}

export function scopeCrmResponse(path: string, body: any, ctx: EffectiveStaffContext, db: CrmDatabase = crmRepo.read()): any {
  if (ctx.isSuperAdmin) return body;
  let scoped = scopeNestedResponse(body, ctx, db);
  if (path === '/api/crm/bootstrap' && scoped && typeof scoped === 'object') {
    const moduleCollections: Array<[CrmModuleKey, string[]]> = [
      ['contacts', ['contacts', 'customerAddresses', 'customerRelatedPersons', 'customerEvents', 'customerMergeLogs']],
      ['deals', ['deals', 'pipelines', 'cards', 'cardPipelines']],
      ['inquiries', ['inquiries']],
      ['proformas', ['proformas', 'proformaVersions']],
      ['orders', ['orders']],
      ['price_lists', ['priceLists', 'priceListItems', 'customerSpecialPrices']],
      ['supply', ['supplyRequests']],
      ['shipping', ['shipments']],
      ['returns', ['returns']],
      ['activities', ['activities']],
      ['industrial', ['factories', 'forzaRecords']],
      ['goals', ['salesGoals', 'commissionRules', 'commissionRecords']],
      ['automation', ['automationRules', 'automationRuns']],
      ['staff', ['dailyTasks', 'departments', 'roles', 'staffUsers', 'auditLogs', 'securityAuditLogs']],
    ];
    for (const [module, keys] of moduleCollections) {
      if (!hasStaffPermission(ctx, module, 'view')) for (const key of keys) scoped[key] = [];
    }
    if (!hasStaffPermission(ctx, 'contacts', 'view') && !hasStaffPermission(ctx, 'deals', 'view') && !hasStaffPermission(ctx, 'orders', 'view') && !hasStaffPermission(ctx, 'proformas', 'view')) {
      scoped.attachments = [];
      scoped.dossierNotes = [];
    }
    if (!hasStaffPermission(ctx, 'inquiries', 'view') && !hasStaffPermission(ctx, 'contacts', 'view')) scoped.supportTickets = [];
    if (!hasStaffPermission(ctx, 'workspace', 'view')) for (const key of ['notifications', 'pinnedRecords']) scoped[key] = [];
    const canViewFinance = ctx.commercialLimits.canViewFinancials || hasStaffPermission(ctx, 'finance', 'view') || hasStaffPermission(ctx, 'finance', 'view_financials');
    const canViewIntegrations = hasStaffPermission(ctx, 'integrations', 'view');
    const canViewStaff = hasStaffPermission(ctx, 'staff', 'view');
    const canViewSms = hasStaffPermission(ctx, 'sms', 'view');
    const canViewSettings = hasStaffPermission(ctx, 'settings', 'view');
    const canViewAutomation = hasStaffPermission(ctx, 'automation', 'view');
    if (!canViewFinance) for (const key of ['finalInvoices', 'payments', 'cheques', 'creditReservations', 'commissionRecords', 'accountingLogs']) scoped[key] = [];
    if (!canViewIntegrations) for (const key of ['sanatpishConfig', 'accountingConfig', 'websiteIntegration', 'accountingLogs', 'apiAuditLogs']) scoped[key] = undefined;
    if (!canViewStaff) for (const key of ['staffUsers', 'departments', 'roles', 'auditLogs', 'securityAuditLogs']) scoped[key] = [];
    if (!canViewSms) {
      for (const key of ['smsMessages', 'smsReceived', 'smsTemplates', 'smsLines', 'smsAutomationRules']) scoped[key] = [];
      scoped.smsGatewayConfig = undefined;
    }
    if (!canViewSettings) for (const key of ['systemSettings', 'settingsLists', 'customFieldDefinitions']) scoped[key] = undefined;
    if (!canViewAutomation) for (const key of ['automationRules', 'automationRuns']) scoped[key] = [];
  }
  if (path === '/api/crm/contacts/duplicates' && Array.isArray(scoped?.data)) {
    scoped.data = scoped.data.filter((group: any) => Array.isArray(group.contacts) && group.contacts.length > 1);
  }
  if (path === '/api/crm/goals' && scoped?.data && !(
    ctx.isSuperAdmin || ctx.commercialLimits.canViewFinancials || hasStaffPermission(ctx, 'finance', 'view') || hasStaffPermission(ctx, 'finance', 'view_financials')
  )) scoped.data.commissionRecords = [];
  const keys = RESPONSE_COLLECTIONS[path];
  if (keys && scoped && typeof scoped === 'object') {
    for (const key of keys) {
      if (Array.isArray(scoped[key])) scoped[key] = scoped[key].filter((record: ScopeRecord) => canAccessCrmRecord(record, ctx, db));
      if (scoped[key] && typeof scoped[key] === 'object' && !Array.isArray(scoped[key])) {
        for (const nestedKey of ['payments', 'cheques', 'creditReservations']) {
          if (Array.isArray(scoped[key][nestedKey])) scoped[key][nestedKey] = scoped[key][nestedKey].filter((record: ScopeRecord) => canAccessCrmRecord(record, ctx, db));
        }
      }
    }
  }
  return scoped;
}

export function crmAuthorizationMiddleware(req: Request, res: Response, next: NextFunction) {
  const path = req.path;
  const method = req.method.toUpperCase();
  if (!path.startsWith('/api/')) return next();
  const nonStaffEndpoint = resolveCrmNonStaffEndpoint(method, path);
  if (nonStaffEndpoint) {
    if (nonStaffEndpoint.guard === 'sms-webhook-secret-or-staff-permission' && String(req.headers.authorization || '').startsWith('Bearer ')) {
      return requireStaffAuth(req, res, next);
    }
    return next();
  }
  const internal = path.startsWith('/api/crm/') || path.startsWith('/api/didar/') ||
    (path.startsWith('/api/integrations/') && !path.includes('/webhook/'));
  if (!internal) return res.status(403).json({ ok: false, code: 'ENDPOINT_NOT_CLASSIFIED', error: 'API endpoint is not classified.' });

  const runPolicy = () => {
    const ctx = req.staffAuth;
    if (!ctx) return res.status(401).json({ ok: false, code: 'AUTH_REQUIRED' });
    const db = crmRepo.read();
    const result = authorizeCrmEndpoint(method, path, ctx, req, db);
    const scope = result.allowed ? enforceCrmDataScope(req, ctx, db) : { allowed: false as const };
    if (!result.allowed || !scope.allowed) {
      try {
        crmRepo.update((state) => appendSecurityAuditLogInDb(state, {
          userId: ctx.user.id,
          userName: ctx.user.fullName,
          action: `${method} ${path}`,
          module: result.policy?.grants[0]?.module || 'authorization',
          entityId: String(req.params?.id || '') || undefined,
          status: 'denied',
          ipAddress: String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').slice(0, 120),
          reason: result.reason || scope.reason || 'unclassified_endpoint',
        }));
      } catch { /* Authorization remains fail-closed if audit persistence is unavailable. */ }
      return res.status(result.reason === 'unclassified' ? 403 : 403).json({
        ok: false,
        code: result.reason === 'unclassified' ? 'ENDPOINT_NOT_CLASSIFIED' : 'FORBIDDEN',
        error: 'شما مجوز انجام این عملیات را ندارید.',
      });
    }

    if (req.method.toUpperCase() === 'GET' || req.method.toUpperCase() === 'HEAD') {
      const sendJson = res.json.bind(res);
      res.json = ((body: any) => sendJson(scopeCrmResponse(path, body, ctx, db))) as Response['json'];
    }
    next();
  };

  if (req.staffAuth) return runPolicy();
  return requireStaffAuth(req, res, runPolicy);
}
