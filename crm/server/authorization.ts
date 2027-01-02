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
  special?: 'approval-decision' | 'dossier-read' | 'dossier-create' | 'dossier-edit' | 'dossier-delete' | 'catalog-read' | 'finance-payment-approval' | 'invoice-issue' | 'finance-data-read' | 'super-admin';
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
  policy('GET', '/api/crm/bootstrap/version', 'workspace', 'view'),
  anyPolicy('GET', '/api/crm/global-search', [
    grant('contacts', 'view'), grant('proformas', 'view'), grant('orders', 'view'),
    grant('inquiries', 'view'), grant('deals', 'view'),
  ]),
  policy('GET', '/api/crm/modules/contacts', 'contacts', 'view'),
  policy('GET', '/api/crm/modules/inquiries', 'inquiries', 'view'),
  policy('GET', '/api/crm/modules/deals', 'deals', 'view'),
  policy('GET', '/api/crm/modules/proformas', 'proformas', 'view'),
  policy('GET', '/api/crm/modules/orders', 'orders', 'view'),
  policy('GET', '/api/crm/modules/payments', 'finance', 'view', { special: 'finance-data-read' }),
  policy('GET', '/api/crm/modules/activities', 'activities', 'view'),
  policy('GET', '/api/crm/supabase-schema', 'integrations', 'view'),
  policy('GET', '/api/crm/database-backup', 'settings', 'download'),

  policy('GET', '/api/crm/contacts', 'contacts', 'view'),
  policy('POST', '/api/crm/contacts', 'contacts', 'create'),
  policy('PATCH', '/api/crm/contacts/:id', 'contacts', 'edit', { record: 'contact' }),
  policy('DELETE', '/api/crm/contacts/:id', 'contacts', 'delete', { record: 'contact' }),
  policy('POST', '/api/crm/contacts/bulk-update', 'contacts', 'edit'),
  policy('POST', '/api/crm/contacts/bulk-delete', 'contacts', 'delete'),
  policy('POST', '/api/crm/contacts/:id/portal/provision', 'contacts', 'edit', { record: 'contact' }),
  policy('GET', '/api/crm/contacts/:id/sepidar', 'contacts', 'view', { record: 'contact', special: 'finance-data-read' }),
  policy('GET', '/api/crm/contacts/:id/sepidyar-documents', 'contacts', 'view', { record: 'contact' }),
  policy('GET', '/api/crm/contacts/:id/sepidyar-profile', 'contacts', 'view', { record: 'contact' }),
  policy('GET', '/api/crm/contacts/:id/sepidar-documents', 'contacts', 'view', { record: 'contact' }),
  policy('GET', '/api/crm/contacts/:id/forza-summary', 'contacts', 'view', { record: 'contact' }),
  policy('POST', '/api/crm/contacts/:id/sepidar/link', 'integrations', 'edit', { record: 'contact', special: 'super-admin' }),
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
  policy('GET', '/api/crm/sepidar/resources/:resource', 'integrations', 'view', { special: 'super-admin' }),
  policy('GET', '/api/crm/sepidar/products', 'price_lists', 'view'),
  policy('GET', '/api/crm/sepidar/prices', 'price_lists', 'view'),
  policy('GET', '/api/crm/sepidar/proforma-queue', 'proformas', 'view'),
  policy('POST', '/api/crm/sepidar/proforma-queue/:id/ready', 'proformas', 'edit'),
  policy('POST', '/api/crm/sepidar/proforma-queue/:id/send', 'proformas', 'edit'),
  policy('GET', '/api/crm/sepidar/stock', 'supply', 'view'),
  policy('GET', '/api/crm/inventory/reservable-orders', 'supply', 'view'),
  policy('GET', '/api/crm/inventory/reservations', 'supply', 'view'),
  policy('GET', '/api/crm/inventory/stock-summary', 'supply', 'view'),
  policy('GET', '/api/crm/inventory/official-stock', 'supply', 'view'),
  policy('GET', '/api/crm/inventory/reconciliation', 'supply', 'view'),
  policy('GET', '/api/crm/inventory/official-commitments', 'supply', 'view'),
  policy('POST', '/api/crm/inventory/official-commitments', 'supply', 'create'),
  policy('PATCH', '/api/crm/inventory/official-commitments/:id/release', 'supply', 'edit'),
  policy('POST', '/api/crm/inventory/official-commitments/:id/link-invoice', 'supply', 'edit'),
  policy('POST', '/api/crm/inventory/reservations', 'supply', 'create'),
  policy('PATCH', '/api/crm/inventory/reservations/:id', 'supply', 'edit'),
  // Warehouse fulfillment, receipts, locations, discrepancies and exit controls (declared per route in inventoryFulfillmentRoutes).
  policy('GET', '/api/crm/inventory/locations', 'supply', 'view'),
  policy('POST', '/api/crm/inventory/locations', 'supply', 'create'),
  policy('GET', '/api/crm/inventory/ledger', 'supply', 'view'),
  policy('POST', '/api/crm/inventory/ledger/adjust', 'supply', 'edit'),
  policy('GET', '/api/crm/inventory/receipts', 'supply', 'view'),
  policy('GET', '/api/crm/inventory/sepidar-products', 'supply', 'view'),
  policy('POST', '/api/crm/inventory/receipts', 'supply', 'create'),
  policy('GET', '/api/crm/fulfillment/tasks', 'shipping', 'view'),
  policy('POST', '/api/crm/fulfillment/tasks', 'shipping', 'create'),
  policy('PATCH', '/api/crm/fulfillment/tasks/:id', 'shipping', 'edit'),
  policy('GET', '/api/crm/fulfillment/tasks/:taskId/items', 'shipping', 'view'),
  policy('PATCH', '/api/crm/fulfillment/tasks/:taskId/items/:itemId', 'shipping', 'edit'),
  policy('GET', '/api/crm/products/requests', 'settings', 'view'),
  policy('POST', '/api/crm/products/requests', 'settings', 'create'),
  policy('PATCH', '/api/crm/products/requests/:id', 'settings', 'edit'),
  policy('GET', '/api/crm/inventory/discrepancies', 'supply', 'view'),
  policy('POST', '/api/crm/inventory/discrepancies', 'supply', 'create'),
  policy('GET', '/api/crm/inventory/quarantine', 'supply', 'view'),
  policy('POST', '/api/crm/inventory/quarantine', 'supply', 'create'),
  policy('PATCH', '/api/crm/inventory/quarantine/:id', 'supply', 'edit'),
  policy('GET', '/api/crm/warehouse/exit-checks', 'shipping', 'view'),
  policy('GET', '/api/crm/warehouse/exit-checks/shipments/:shipmentId/lines', 'shipping', 'view'),
  policy('POST', '/api/crm/warehouse/exit-checks', 'shipping', 'create'),
  policy('PATCH', '/api/crm/warehouse/exit-checks/:id', 'shipping', 'edit'),
  policy('GET', '/api/crm/sepidar/customer-import', 'integrations', 'view'),
  policy('POST', '/api/crm/sepidar/login-import', 'integrations', 'edit', { special: 'super-admin' }),
  policy('GET', '/api/crm/sepidar/resource-preview', 'integrations', 'view'),
  policy('POST', '/api/crm/sepidar/resource-preview', 'integrations', 'view'),
  policy('GET', '/api/crm/sepidyar-v1/sales-documents', 'contacts', 'view'),
  policy('GET', '/api/crm/sepidyar-v1/catalog-mapping', 'price_lists', 'view'),
  policy('GET', '/api/crm/sepidyar-v1/status', 'integrations', 'view', { special: 'super-admin' }),
  policy('POST', '/api/crm/sepidyar-v1/configure', 'integrations', 'edit', { special: 'super-admin' }),
  policy('POST', '/api/crm/sepidyar-v1/sync', 'integrations', 'edit', { special: 'super-admin' }),
  anyPolicy('GET', '/api/crm/sepidyar-v1/resources/:resource', [
    grant('price_lists', 'view'), grant('supply', 'view'),
  ]),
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
  policy('PATCH', '/api/crm/staff/users/:id', 'staff', 'edit', { record: 'staff' }),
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
  policy('POST', '/api/crm/finance/payments/:id/verify', 'finance', 'approve_payment', { special: 'finance-payment-approval', record: 'payment' }),
  policy('POST', '/api/crm/finance/cheques', 'finance', 'create'),
  policy('PATCH', '/api/crm/finance/cheques/:id', 'finance', 'approve', { record: 'cheque' }),
  policy('POST', '/api/crm/finance/credit-check', 'finance', 'view_financials'),
  policy('POST', '/api/crm/finance/credit-reservations', 'finance', 'approve_credit'),
  policy('PATCH', '/api/crm/finance/credit-reservations/:id/release', 'finance', 'approve_credit'),
  policy('POST', '/api/crm/orders/:id/issue-final-invoice', 'invoices', 'issue_final_invoice', { special: 'invoice-issue', record: 'order' }),
  policy('GET', '/api/crm/supply', 'supply', 'view'),
  policy('POST', '/api/crm/supply', 'supply', 'create'),
  policy('PATCH', '/api/crm/supply/:id', 'supply', 'edit', { record: 'supply' }),
  policy('GET', '/api/crm/shipments', 'shipping', 'view'),
  policy('POST', '/api/crm/shipments', 'shipping', 'create'),
  policy('PATCH', '/api/crm/shipments/:id', 'shipping', 'edit', { record: 'shipment' }),
  policy('POST', '/api/crm/warehouse/shipments/:id/dispatch', 'shipping', 'edit', { record: 'shipment' }),
  policy('POST', '/api/crm/warehouse/shipments/:id/deliveries', 'shipping', 'edit', { record: 'shipment' }),
  policy('GET', '/api/crm/returns', 'returns', 'view'),
  policy('POST', '/api/crm/returns', 'returns', 'create'),
  policy('PATCH', '/api/crm/returns/:id', 'returns', 'approve', { record: 'return' }),
  policy('POST', '/api/crm/returns/:id/warehouse-receipt', 'returns', 'edit', { record: 'return' }),

  policy('GET', '/api/crm/activities', 'activities', 'view'),
  policy('POST', '/api/crm/activities', 'activities', 'create'),
  policy('PATCH', '/api/crm/activities/:id', 'activities', 'edit', { record: 'activity' }),
  policy('DELETE', '/api/crm/activities/:id', 'activities', 'delete', { record: 'activity' }),
  policy('GET', '/api/crm/notifications', 'workspace', 'view'),
  policy('POST', '/api/crm/notifications/read-all', 'workspace', 'edit'),
  anyPolicy('POST', '/api/crm/support/tickets', [grant('inquiries', 'create'), grant('contacts', 'edit')]),
  // Realtime is part of the authenticated workspace, not an integration-management action.
  // Ticket scope and event filtering remain bound to the caller's staff permissions.
  policy('POST', '/api/crm/realtime/ticket', 'workspace', 'view'),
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
  policy('POST', '/api/crm/reorder', 'settings', 'edit'),

  policy('GET', '/api/didar/sms', 'sms', 'view'),
  policy('POST', '/api/didar/sms/send', 'sms', 'create'),
];

/** Non-staff CRM APIs with a distinct existing boundary: public health/auth,
 * website API-key routes, signed callbacks, and customer share-token portals. */
export const CRM_NON_STAFF_ENDPOINTS = [
  { method: 'GET', path: '/api/health', guard: 'public-health' },
  { method: 'GET', path: '/healthz', guard: 'public-health' },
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
  { method: 'GET', path: '/api/v1/portal/customer/:identifier/operations', guard: 'website-api-key' },
  { method: 'GET', path: '/api/v1/portal/customer/:identifier/sepidar-proformas', guard: 'website-api-key' },
  { method: 'GET', path: '/api/v1/portal/customer/:identifier/sepidar-sales-documents', guard: 'website-api-key' },
  { method: 'POST', path: '/api/v1/portal/customer/:identifier/realtime-ticket', guard: 'website-api-key' },
  { method: 'POST', path: '/api/v1/portal/customer/:identifier/sepidar-proformas/:id/viewed', guard: 'website-api-key' },
  { method: 'POST', path: '/api/v1/portal/customer/:identifier/sepidar-proformas/:id/action', guard: 'website-api-key' },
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

export function resolveCrmRouteParams(template: string, path: string): Record<string, string> | null {
  const expected = template.replace(/\/$/, '').split('/');
  const actual = path.replace(/\/$/, '').split('/');
  if (expected.length !== actual.length) return null;
  const params: Record<string, string> = {};
  for (let index = 0; index < expected.length; index += 1) {
    const segment = expected[index];
    const value = actual[index];
    if (segment.startsWith(':')) {
      let decoded: string;
      try { decoded = decodeURIComponent(value); } catch { return null; }
      // IDs are opaque route components: reject separator, control, dot-segment,
      // and double-encoding tricks before they can disagree with Express routing.
      if (!decoded || decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\') ||
          decoded.includes('%') || /[\u0000-\u001f\u007f]/.test(decoded)) return null;
      params[segment.slice(1)] = decoded;
    } else if (segment.toLocaleLowerCase() !== value.toLocaleLowerCase()) return null;
  }
  return params;
}

function routeMatches(template: string, path: string): boolean {
  return resolveCrmRouteParams(template, path) !== null;
}

export function resolveCrmEndpointPolicy(method: string, path: string): Policy | null {
  const normalizedMethod = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  return CRM_ENDPOINT_POLICIES.find((entry) => entry.method === normalizedMethod && routeMatches(entry.path, path)) || null;
}

export function resolveCrmNonStaffEndpoint(method: string, path: string) {
  const normalizedMethod = method.toUpperCase() === 'HEAD' ? 'GET' : method.toUpperCase();
  const canonicalPath = path.replace(/^\/api\/crm\/auth(?=\/|$)/i, '/api/auth');
  return CRM_NON_STAFF_ENDPOINTS.find((entry) => entry.method === normalizedMethod && routeMatches(entry.path, canonicalPath)) || null;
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
  return new Set([ctx.user.id, ...departmentUsers.map((user) => user.id)]);
}

function resolveUniqueStaffName(name: unknown, db: CrmDatabase): string | null {
  const normalized = String(name || '').trim().toLocaleLowerCase();
  if (!normalized) return null;
  const matches = db.users.filter((user) =>
    String(user.fullName || '').trim().toLocaleLowerCase() === normalized ||
    String(user.username || '').trim().toLocaleLowerCase() === normalized
  );
  return matches.length === 1 ? matches[0].id : null;
}

function assignedToScope(record: ScopeRecord, ctx: EffectiveStaffContext, db: CrmDatabase): boolean {
  if (ctx.isSuperAdmin || ctx.dataScope === 'all') return true;
  const ids = userScopeSets(ctx, db);
  const primaryIds = ['ownerUserId', 'assignedUserId', 'userId', 'assignedToUserId'];
  const legacyIds = ['createdByUserId', 'uploadedByUserId', 'requestedByUserId', 'assignedByUserId'];
  const presentIds = (fields: string[]) => fields
    .filter((field) => record[field] !== undefined && record[field] !== null && record[field] !== '')
    .map((field) => String(record[field]));
  const primary = presentIds(primaryIds);
  const canonical = primary.length ? primary : presentIds(legacyIds);
  // Canonical IDs are authoritative: a conflicting ID denies access and names
  // never grant access when any ID is present.
  if (canonical.length) return canonical.every((id) => ids.has(id));

  const primaryNames = ['owner', 'assignedExpert', 'assignedToName'];
  const names = primaryNames.filter((field) => record[field] !== undefined && record[field] !== null && record[field] !== '');
  if (!names.length) return false;
  const resolved = names.map((field) => resolveUniqueStaffName(record[field], db));
  if (resolved.some((id) => id === null)) return false;
  return (resolved as string[]).every((id) => ids.has(id));
}

const RELATIONS: Array<{ field: string; collection: keyof CrmDatabase }> = [
  { field: 'contactId', collection: 'contacts' },
  { field: 'dealId', collection: 'deals' },
  { field: 'orderId', collection: 'orders' },
  { field: 'proformaId', collection: 'proformas' },
  { field: 'inquiryId', collection: 'inquiries' },
];

type ParentLookup = (collection: keyof CrmDatabase, id: string) => ScopeRecord | undefined;

// The index lives only for one filtering operation; no authorization decision is
// cached across users, requests, or mutable database revisions.
function createParentLookup(db: CrmDatabase): ParentLookup {
  const indexes = new Map<keyof CrmDatabase, Map<string, ScopeRecord>>();
  return (collection, id) => {
    let index = indexes.get(collection);
    if (!index) {
      index = new Map<string, ScopeRecord>();
      for (const row of db[collection] as ScopeRecord[]) {
        // Preserve the exact string-ID/first-match behavior of Array.find.
        if (typeof row.id === 'string' && !index.has(row.id)) index.set(row.id, row);
      }
      indexes.set(collection, index);
    }
    return index.get(id);
  };
}

export function canAccessCrmRecord(
  record: ScopeRecord,
  ctx: EffectiveStaffContext,
  db: CrmDatabase,
  visited = new Set<string>(),
  lookup?: ParentLookup,
): boolean {
  if (ctx.isSuperAdmin || ctx.dataScope === 'all') return true;
  const key = `${record.id || ''}:${record.entityType || ''}:${record.entityId || ''}`;
  if (visited.has(key)) return false;
  visited.add(key);

  // Every supplied relation must resolve and remain in scope. Checking only the
  // first populated field lets a forged second parent bypass child isolation.
  const linkedParents: ScopeRecord[] = [];
  for (const relation of RELATIONS) {
    const id = record[relation.field];
    if (id === undefined || id === null || id === '') continue;
    const parent = lookup ? lookup(relation.collection, String(id)) : (db[relation.collection] as ScopeRecord[]).find((row) => row.id === String(id));
    if (!parent) return false;
    linkedParents.push(parent);
  }
  if (record.entityType !== undefined || record.entityId !== undefined) {
    if (!record.entityType || !record.entityId) return false;
    const parentCollection: Partial<Record<string, keyof CrmDatabase>> = {
      contact: 'contacts', deal: 'deals', order: 'orders', proforma: 'proformas',
    };
    const collection = parentCollection[String(record.entityType)];
    if (!collection) return false;
    const parent = lookup ? lookup(collection, String(record.entityId)) : (db[collection] as ScopeRecord[]).find((row) => row.id === String(record.entityId));
    if (!parent) return false;
    linkedParents.push(parent);
  }
  if (linkedParents.length) return linkedParents.every((parent) => canAccessCrmRecord(parent, ctx, db, new Set(visited), lookup));
  return assignedToScope(record, ctx, db);
}

export function filterCrmRecordsByScope<T extends ScopeRecord>(records: T[], ctx: EffectiveStaffContext, db: CrmDatabase): T[] {
  if (ctx.isSuperAdmin || ctx.dataScope === 'all') return records;
  const lookup = createParentLookup(db);
  return records.filter((record) => canAccessCrmRecord(record, ctx, db, new Set(), lookup));
}

function permissionGranted(ctx: EffectiveStaffContext, grants: Grant[]): boolean {
  return ctx.isSuperAdmin || grants.some(({ module, action }) => hasStaffPermission(ctx, module, action));
}

function specialPermissionGranted(entry: Policy, req: Request, ctx: EffectiveStaffContext, db: CrmDatabase): boolean {
  if (!entry.special) return permissionGranted(ctx, entry.grants);
  if (entry.special === 'super-admin') return ctx.isSuperAdmin;
  if (entry.special === 'catalog-read') return permissionGranted(ctx, entry.grants);
  if (entry.special === 'finance-data-read') return permissionGranted(ctx, entry.grants) && (ctx.isSuperAdmin || ctx.commercialLimits?.canViewFinancials || hasStaffPermission(ctx, 'finance', 'view') || hasStaffPermission(ctx, 'finance', 'view_financials'));
  if (entry.special === 'finance-payment-approval') return ctx.isSuperAdmin || ctx.commercialLimits?.canApprovePayment || hasStaffPermission(ctx, 'finance', 'approve_payment') || hasStaffPermission(ctx, 'finance', 'approve');
  if (entry.special === 'invoice-issue') return ctx.isSuperAdmin || ctx.commercialLimits.canIssueFinalInvoice || hasStaffPermission(ctx, 'invoices', 'issue_final_invoice');
  if (entry.special === 'approval-decision') {
    const approval = db.approvalRequests.find((row) => row.id === String(req.params?.id || ''));
    if (!approval) return false;
    const finance = ['credit_approval', 'payment_confirmation', 'final_invoice_request'].includes(approval.type);
    if (finance) return ctx.isSuperAdmin || ctx.commercialLimits?.canApprovePayment || ctx.commercialLimits.canApproveCredit ||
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
    const routeIdByType: Record<string, string> = {
      contact: requestLike.params?.contactId || requestLike.params?.id,
      deal: requestLike.params?.dealId || requestLike.params?.id,
      inquiry: requestLike.params?.id,
      proforma: requestLike.params?.proformaId || requestLike.params?.id,
      order: requestLike.params?.id,
      payment: requestLike.params?.id,
      cheque: requestLike.params?.id,
      supply: requestLike.params?.id,
      shipment: requestLike.params?.id,
      return: requestLike.params?.id,
      activity: requestLike.params?.id,
      task: requestLike.params?.id,
      ticket: requestLike.params?.id,
      attachment: requestLike.params?.id,
      note: requestLike.params?.id,
      staff: requestLike.params?.id,
      approval: requestLike.params?.id,
    };
    const routeId = String(routeIdByType[entry.record] || '').trim();
    // A route with a record policy must never degrade to collection-level access
    // simply because Express has not populated req.params yet or the ID is absent.
    if (!routeId) return { allowed: false, reason: 'scope', policy: entry };
    const listByType: Record<string, ScopeRecord[]> = {
      contact: db.contacts, deal: db.deals, inquiry: db.inquiries, proforma: db.proformas, order: db.orders,
      payment: db.payments, cheque: db.cheques, supply: db.supplyRequests, shipment: db.shipments,
      return: db.returns, activity: db.activities, task: db.dailyTasks || [], ticket: db.supportTickets,
      attachment: db.attachments, note: db.dossierNotes, staff: db.users, approval: db.approvalRequests,
    };
    const item = listByType[entry.record]?.find((record) => record.id === routeId);
    if (!item || !canAccessCrmRecord(item, ctx, db)) return { allowed: false, reason: 'scope', policy: entry };
  }

  return { allowed: true, policy: entry };
}

function resolveRequiredReferenceIds(req: Request): Array<{ type: string; id: string }> {
  const body = req.body || {};
  const query = req.query || {};
  const refs: Array<{ type: string; id: string }> = [];
  const add = (type: string, value: unknown) => {
    if (value === undefined || value === null || value === '') return;
    refs.push({ type, id: typeof value === 'string' ? value.trim() : '' });
  };
  const refFields: Record<string, string> = {
    contactId: 'contact', dealId: 'deal', orderId: 'order', proformaId: 'proforma', inquiryId: 'inquiry',
  };
  for (const source of [body, query]) {
    for (const [field, type] of Object.entries(refFields)) if (field in source) add(type, source[field]);
    add('contact', source.primaryId);
    add('contact', source.duplicateId);
    if (Array.isArray(source.ids)) for (const id of source.ids) add('contact', id);
    if (source.entityType || source.entityId) add(String(source.entityType || ''), source.entityId);
  }
  for (const [field, type] of Object.entries(refFields)) if (field in (req.params || {})) add(type, req.params[field]);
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
  const actorIds = userScopeSets(ctx, db);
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
      if (assignedNameKeys.has(key) && value) {
        const resolvedId = resolveUniqueStaffName(value, db);
        if (!resolvedId || !actorIds.has(resolvedId)) return { allowed: false, reason: 'assignment-scope' };
      }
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

const BOOTSTRAP_RESPONSE_FIELDS = new Set([
  'meta', 'sellerProfile', 'systemSettings', 'sanatpishConfig', 'syncState', 'proformas',
  'proformaVersions', 'finalInvoices', 'customerEvents', 'apiAuditLogs', 'settingsLists', 'priceLists',
  'priceListItems', 'customerSpecialPrices', 'contacts', 'customerAddresses', 'customerRelatedPersons',
  'customerMergeLogs', 'pipelines', 'deals', 'inquiries', 'orders', 'payments', 'cheques',
  'creditReservations', 'supplyRequests', 'shipments', 'returns', 'activities', 'notifications',
  'supportTickets', 'smsMessages', 'smsReceived', 'smsTemplates', 'smsLines', 'smsAutomationRules',
  'smsGatewayConfig', 'dailyTasks', 'cards', 'cardPipelines', 'automationRules', 'automationRuns',
  'salesGoals', 'commissionRules', 'commissionRecords', 'factories', 'forzaRecords', 'departments',
  'roles', 'staffUsers', 'approvalRequests', 'auditLogs', 'accountingConfig', 'accountingLogs',
  'websiteIntegration', 'importLogs', 'exportLogs', 'customFieldDefinitions', 'attachments',
  'dossierNotes', 'pinnedRecords',
]);

const STAFF_PROFILE_FIELDS = new Set([
  'id', 'fullName', 'username', 'email', 'mobile', 'jobTitle', 'departmentId', 'roleIds',
  'permissionOverrides', 'dataScope', 'commercialLimits', 'isActive', 'isPrimaryAdmin',
  'lastLoginAt', 'createdAt', 'updatedAt', 'revision',
]);
const PORTAL_ACCOUNT_FIELDS = new Set([
  'enabled', 'siteUrl', 'username', 'portalUserId', 'status', 'activatedAt', 'lastSyncedAt',
]);
const PAYMENT_FIELDS = new Set([
  'id', 'code', 'contactId', 'customerName', 'orderId', 'proformaId', 'invoiceId', 'method',
  'legs', 'amount', 'currency', 'referenceNumber', 'bankName', 'paidDateJalali', 'dataSource',
  'verificationStatus', 'verifiedByUserId', 'verifiedByName', 'verifiedAt', 'decisionReason',
  'notes', 'createdBy', 'createdAt', 'updatedAt', 'revision',
]);
const ATTACHMENT_FIELDS = new Set([
  'id', 'entityType', 'entityId', 'fileName', 'mimeType', 'sizeBytes', 'category', 'note',
  'uploadedByUserId', 'uploadedByName', 'createdAt',
]);
const CONTACT_FIELDS = new Set([
  'id', 'sourceSystem', 'externalId', 'externalRevision', 'approvedB2B', 'approvalStatus',
  'currentDebt', 'lastExternalSyncAt', 'name', 'type', 'companyName', 'mobile', 'email', 'phone',
  'customerCode', 'accountingCode', 'nationalOrEconomicId', 'city', 'address', 'description', 'role',
  'fieldOfActivity', 'owner', 'visibilityPermission', 'categories', 'priceListId', 'gradeCode',
  'paymentProfile', 'portalAccount', 'createdAtDate', 'rawDate', 'updatedAt', 'accentColor',
  'isStarred', 'isArchived', 'archivedAt', 'archivedBy', 'archiveReason', 'sourceDescription', 'customFields', 'recurringFollowup',
]);
const PROFORMA_FIELDS = new Set([
  'id', 'sourceSystem', 'externalId', 'externalRevision', 'proformaSerial', 'finalInvoiceId',
  'finalInvoiceSerial', 'externalInquiryId', 'externalQuoteId', 'externalOrderId', 'dealId', 'contactId',
  'externalCustomerId', 'assignedExpert', 'source', 'status', 'issueDateJalali', 'validUntilJalali',
  'priceValidityDate', 'validityDays', 'buyer', 'items', 'subtotal', 'additions', 'discount', 'taxEnabled', 'taxPercent',
  'taxAmount', 'payableAmount', 'currency', 'salesTermMode', 'allowedPaymentMethods',
  'selectedPaymentMethod', 'paymentReference', 'paidAmount', 'paidAt', 'notes', 'customerRequestNote',
  'includeStampOnFinalInvoice', 'siteResponseSubmittedAt', 'siteResponseStatus', 'siteResponseMessage',
  'timeline', 'sharedAt', 'customerDecisionNote', 'customerDecidedAt', 'createdAt', 'updatedAt',
  'sentAt', 'approvedAt', 'finalizedAt',
]);
const ORDER_FIELDS = new Set([
  'id', 'orderNumber', 'sourceSystem', 'externalOrderId', 'channel', 'contactId', 'customerName',
  'companyName', 'phone', 'dealId', 'proformaId', 'proformaSerial', 'finalInvoiceId', 'assignedUserId',
  'assignedExpert', 'items', 'currency', 'subtotal', 'discount', 'taxEnabled', 'taxPercent', 'taxAmount',
  'shippingCost', 'payableAmount', 'paymentTermsSummary', 'paymentMethod', 'paymentLegs', 'financialStatus',
  'supplyStatus', 'shippingStatus', 'status', 'priceLocked', 'requestedDeliveryDate', 'agreedDeliveryDate',
  'actualDeliveryDate', 'recipientName', 'recipientPhone', 'deliveryAddress', 'deliveryLocation', 'notes',
  'history', 'createdBy', 'createdAt', 'updatedAt', 'revision',
]);
const FINAL_INVOICE_FIELDS = new Set([
  'id', 'invoiceSerial', 'proformaId', 'proformaSerial', 'externalInquiryId', 'externalOrderId',
  'contactId', 'externalCustomerId', 'dealId', 'assignedExpert', 'source', 'issueDateJalali', 'buyer',
  'items', 'subtotal', 'additions', 'discount', 'taxEnabled', 'taxPercent', 'taxAmount', 'payableAmount',
  'currency', 'paymentMethod', 'paymentReference', 'paidAmount', 'paidAt', 'includeStamp', 'notes',
  'publishedToSiteStatus', 'accountingStatus', 'accountingDocumentNo', 'orderId', 'voidedReason',
  'createdAt', 'updatedAt',
]);
const CHEQUE_FIELDS = new Set([
  'id', 'kind', 'contactId', 'customerName', 'orderId', 'paymentId', 'chequeNumber', 'sayyadId',
  'bankName', 'amount', 'currency', 'dueDateJalali', 'dueDateIso', 'status', 'dataSource', 'notes',
  'createdBy', 'createdAt', 'updatedAt', 'verifiedByUserId', 'verifiedByName', 'verifiedAt',
]);
const PAYMENT_PROFILE_FIELDS = new Set([
  'allowedMethods', 'defaultMethod', 'cashDiscountPercent', 'creditLimit', 'creditUsed', 'creditTermDays',
  'checkLimit', 'checkMaxDays', 'activeChecksCount', 'activeChecksAmount', 'notes',
]);
const NEVER_RETURN_FIELDS = new Set([
  'passwordHash', 'tokenHash', 'clientSecret', 'apiKey', 'apiKeyOrToken', 'webhookSecret',
  'incomingWebhookSecret', 'privateKey', 'privateKeyPem', 'inviteToken', 'inviteUrl', 'storedFileName',
]);

function sanitizeResponseFields(value: any, parentKey = '', allowShareToken = false): any {
  if (Array.isArray(value)) return value.map((item) => sanitizeResponseFields(item, parentKey, allowShareToken));
  if (!value || typeof value !== 'object') return value;
  const entries = Object.entries(value as Record<string, any>);
  const isStaffProfile = 'passwordHash' in value || ('roleIds' in value && 'username' in value && 'isActive' in value);
  const isPayment = 'verificationStatus' in value && 'dataSource' in value && 'amount' in value && 'legs' in value;
  const isAttachment = 'storedFileName' in value && 'mimeType' in value && 'entityType' in value;
  const isContact = 'paymentProfile' in value && 'portalAccount' in value;
  const isProforma = 'proformaSerial' in value && 'validUntilJalali' in value && 'buyer' in value && 'timeline' in value;
  const isOrder = 'orderNumber' in value && 'financialStatus' in value && 'shippingStatus' in value;
  const isFinalInvoice = 'invoiceSerial' in value && 'publishedToSiteStatus' in value && 'accountingStatus' in value;
  const isCheque = 'kind' in value && 'dueDateJalali' in value && 'paymentId' in value;
  const allow = isStaffProfile ? STAFF_PROFILE_FIELDS : isPayment ? PAYMENT_FIELDS : isAttachment ? ATTACHMENT_FIELDS :
    isContact ? CONTACT_FIELDS : isProforma ? PROFORMA_FIELDS : isOrder ? ORDER_FIELDS :
    isFinalInvoice ? FINAL_INVOICE_FIELDS : isCheque ? CHEQUE_FIELDS :
    parentKey === 'portalAccount' ? PORTAL_ACCOUNT_FIELDS : parentKey === 'paymentProfile' ? PAYMENT_PROFILE_FIELDS : null;
  const output: Record<string, any> = {};
  for (const [key, item] of entries) {
    if (NEVER_RETURN_FIELDS.has(key) || (key === 'shareToken' && !allowShareToken)) continue;
    if (allow && !allow.has(key)) continue;
    output[key] = sanitizeResponseFields(item, key, allowShareToken);
  }
  return output;
}

export function scopeCrmResponse(path: string, body: any, ctx: EffectiveStaffContext, db: CrmDatabase = crmRepo.read()): any {
  let scoped = ctx.isSuperAdmin ? body : scopeNestedResponse(body, ctx, db);
  const isEnvelope = Boolean(scoped && typeof scoped === 'object' && !Array.isArray(scoped) &&
    Object.prototype.hasOwnProperty.call(scoped, 'data') && Object.prototype.hasOwnProperty.call(scoped, 'ok'));
  const dataRoot = isEnvelope ? scoped.data : scoped;
  if (path === '/api/crm/bootstrap' && dataRoot && typeof dataRoot === 'object') {
    const filteredRoot = Object.fromEntries(Object.entries(dataRoot).filter(([key]) => BOOTSTRAP_RESPONSE_FIELDS.has(key)));
    if (isEnvelope) scoped.data = filteredRoot;
    else scoped = filteredRoot;
    const root = filteredRoot;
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
      if (!hasStaffPermission(ctx, module, 'view')) for (const key of keys) root[key] = [];
    }
    if (!hasStaffPermission(ctx, 'contacts', 'view') && !hasStaffPermission(ctx, 'deals', 'view') && !hasStaffPermission(ctx, 'orders', 'view') && !hasStaffPermission(ctx, 'proformas', 'view')) {
      root.attachments = [];
      root.dossierNotes = [];
    }
    if (!hasStaffPermission(ctx, 'inquiries', 'view') && !hasStaffPermission(ctx, 'contacts', 'view')) root.supportTickets = [];
    if (!hasStaffPermission(ctx, 'workspace', 'view')) for (const key of ['notifications', 'pinnedRecords']) root[key] = [];
    const canViewFinance = ctx.isSuperAdmin || ctx.commercialLimits?.canViewFinancials || hasStaffPermission(ctx, 'finance', 'view') || hasStaffPermission(ctx, 'finance', 'view_financials');
    const canViewIntegrations = hasStaffPermission(ctx, 'integrations', 'view');
    const canViewStaff = hasStaffPermission(ctx, 'staff', 'view');
    const canViewSms = hasStaffPermission(ctx, 'sms', 'view');
    const canViewSettings = hasStaffPermission(ctx, 'settings', 'view');
    const canViewAutomation = hasStaffPermission(ctx, 'automation', 'view');
    if (!canViewFinance) for (const key of ['finalInvoices', 'payments', 'cheques', 'creditReservations', 'commissionRecords', 'accountingLogs']) root[key] = [];
    if (!canViewIntegrations) for (const key of ['sanatpishConfig', 'accountingConfig', 'websiteIntegration', 'accountingLogs', 'apiAuditLogs']) root[key] = undefined;
    if (!canViewStaff) for (const key of ['staffUsers', 'departments', 'roles', 'auditLogs', 'securityAuditLogs']) root[key] = [];
    if (!canViewSms) {
      for (const key of ['smsMessages', 'smsReceived', 'smsTemplates', 'smsLines', 'smsAutomationRules']) root[key] = [];
      root.smsGatewayConfig = undefined;
    }
    if (!canViewSettings) for (const key of ['systemSettings', 'settingsLists', 'customFieldDefinitions']) root[key] = undefined;
    if (!canViewFinance && root.settingsLists && typeof root.settingsLists === 'object') {
      delete (root.settingsLists as Record<string, unknown>).paymentSettings;
    }
    if (!canViewAutomation) for (const key of ['automationRules', 'automationRuns']) root[key] = [];
  }
  if (path === '/api/crm/contacts/duplicates' && Array.isArray(scoped?.data)) {
    scoped.data = scoped.data.filter((group: any) => Array.isArray(group.contacts) && group.contacts.length > 1);
  }
  if (path === '/api/crm/goals' && scoped?.data && !(
    ctx.isSuperAdmin || ctx.commercialLimits?.canViewFinancials || hasStaffPermission(ctx, 'finance', 'view') || hasStaffPermission(ctx, 'finance', 'view_financials')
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
  return sanitizeResponseFields(scoped);
}
export function crmAuthorizationMiddleware(req: Request, res: Response, next: NextFunction) {
  const path = req.path;
  const method = req.method.toUpperCase();
  const lowerPath = path.toLocaleLowerCase();
  const firstSegment = path.split('/')[1] || '';
  let decodedFirstSegment = firstSegment;
  try { decodedFirstSegment = decodeURIComponent(firstSegment); } catch { /* malformed paths are denied below */ }
  const apiLike = decodedFirstSegment.toLocaleLowerCase() === 'api' || /^\/api(?:\/|%2f)/i.test(path);
  if (!apiLike) return next();
  // Encoded API prefixes/separators and malformed paths are never forwarded to
  // Express routers where decoding could produce a different authorization target.
  if (firstSegment.toLocaleLowerCase() !== 'api' || /%2f|%5c/i.test(path)) {
    return res.status(403).json({ ok: false, code: 'INVALID_API_PATH' });
  }
  const nonStaffEndpoint = resolveCrmNonStaffEndpoint(method, path);
  if (nonStaffEndpoint) {
    if (nonStaffEndpoint.guard === 'sms-webhook-secret-or-staff-permission' && String(req.headers.authorization || '').startsWith('Bearer ')) {
      return requireStaffAuth(req, res, next);
    }
    return next();
  }
  const internal = /^\/api\/(?:crm|didar|integrations)(?:\/|$)/i.test(path) &&
    !(lowerPath.startsWith('/api/integrations/') && lowerPath.includes('/webhook/'));
  if (!internal) return res.status(403).json({ ok: false, code: 'ENDPOINT_NOT_CLASSIFIED', error: 'API endpoint is not classified.' });

  const matchedPolicy = resolveCrmEndpointPolicy(method, path);
  const matchedParams = matchedPolicy ? resolveCrmRouteParams(matchedPolicy.path, path) || {} : {};
  // The policy middleware is mounted before the route routers, so Express has not
  // populated req.params. Resolve route-template captures here before any auth check.
  const policyRequest = {
    params: { ...matchedParams, ...(req.params || {}) },
    body: req.body,
    query: req.query,
    headers: req.headers,
    socket: req.socket,
  } as Request;
  const runPolicy = () => {
    const ctx = req.staffAuth;
    if (!ctx) return res.status(401).json({ ok: false, code: 'AUTH_REQUIRED' });
    const canonicalPath = matchedPolicy?.path || '';
    const privilegeManagement =
      (method === 'POST' && canonicalPath === '/api/crm/staff/users') ||
      (method === 'POST' && canonicalPath === '/api/crm/staff/roles') ||
      (method === 'PATCH' && canonicalPath === '/api/crm/staff/roles/:id') ||
      (method === 'DELETE' && canonicalPath === '/api/crm/staff/roles/:id');
    const changesPrivileges = method === 'PATCH' && canonicalPath === '/api/crm/staff/users/:id' &&
      ['departmentId', 'roleIds', 'permissionOverrides', 'commercialLimits', 'dataScope', 'isActive', 'newPassword']
        .some((field) => Object.prototype.hasOwnProperty.call(req.body || {}, field));
    if ((privilegeManagement || changesPrivileges) && !ctx.isSuperAdmin) {
      return res.status(403).json({
        ok: false,
        code: 'PRIVILEGE_DELEGATION_FORBIDDEN',
        error: 'ایجاد کاربر یا تغییر نقش، مجوزها و حدود اختیارات فقط برای مدیر ارشد مجاز است.',
      });
    }
    const db = crmRepo.read();
    const result = authorizeCrmEndpoint(method, path, ctx, policyRequest, db);
    const scope = result.allowed ? enforceCrmDataScope(policyRequest, ctx, db) : { allowed: false as const };
    if (!result.allowed || !scope.allowed) {
      try {
        crmRepo.update((state) => appendSecurityAuditLogInDb(state, {
          userId: ctx.user.id,
          userName: ctx.user.fullName,
          action: `${method} ${path}`,
          module: result.policy?.grants[0]?.module || 'authorization',
          entityId: String(policyRequest.params?.id || policyRequest.params?.proformaId || policyRequest.params?.dealId || '') || undefined,
          status: 'denied',
          ipAddress: String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').slice(0, 120),
          reason: result.reason || scope.reason || 'unclassified_endpoint',
        }));
      } catch { /* Authorization remains fail-closed if audit persistence is unavailable. */ }
      return res.status(403).json({
        ok: false,
        code: result.reason === 'unclassified' ? 'ENDPOINT_NOT_CLASSIFIED' : 'FORBIDDEN',
        error: 'شما مجوز انجام این عملیات را ندارید.',
      });
    }

    const sendJson = res.json.bind(res);
    const isRead = req.method.toUpperCase() === 'GET' || req.method.toUpperCase() === 'HEAD';
    const isExplicitShareTokenIssue = method === 'POST' && Boolean(
      matchedPolicy?.path === '/api/crm/proformas/:id/share-token'
    );
    res.json = ((body: any) => sendJson(
      isRead
        ? scopeCrmResponse(matchedPolicy?.path || path, body, ctx, db)
        : sanitizeResponseFields(body, '', isExplicitShareTokenIssue)
    )) as Response['json'];
    next();
  };

  if (req.staffAuth) return runPolicy();
  return requireStaffAuth(req, res, runPolicy);
}
