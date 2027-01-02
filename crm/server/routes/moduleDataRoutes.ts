import { Router, Request, Response } from 'express';
import {
  filterCrmRecordsByScope,
} from '../authorization.ts';
import { hasStaffPermission, requireStaffAuth } from '../auth.ts';
import { crmRepo, type CrmDatabase, type CrmModuleKey } from '../db.ts';
import { isInquiryChannelGroup, matchesInquiryChannelGroup } from '../../shared/inquiryChannels.ts';

type ModuleSpec = {
  path: string;
  collection: keyof CrmDatabase;
  permission: CrmModuleKey;
  search: string[];
  filters: string[];
  sort: string[];
  sensitiveFinancial?: boolean;
};

// Short-lived, revision-keyed cache for identical authorized list requests.
// The cache is deliberately small and per-session: permission changes, user scope,
// filters, and every committed CRM revision produce a different key.
const MODULE_RESPONSE_CACHE_TTL_MS = 10_000;
const MODULE_RESPONSE_CACHE_MAX = 400;
const moduleResponseCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

function moduleResponseCacheKey(
  req: Request,
  db: CrmDatabase,
  ctx: NonNullable<Request['staffAuth']>,
  revision: string,
): string {
  return JSON.stringify([
    revision,
    ctx.user.id,
    ctx.sessionId,
    ctx.dataScope,
    ctx.user.departmentId || '',
    ctx.isSuperAdmin,
    ctx.permissions,
    ctx.commercialLimits,
    req.originalUrl,
  ]);
}

const MODULES: Record<string, ModuleSpec> = {
  contacts: {
    path: '/api/crm/modules/contacts', collection: 'contacts', permission: 'contacts',
    search: ['id', 'name', 'companyName', 'mobile', 'phone', 'email', 'city', 'customerCode', 'accountingCode'],
    filters: ['type', 'ownerUserId', 'priceListId', 'isStarred', 'paymentMethod', 'portalStatus', 'initial'], sort: ['name', 'createdAtDate', 'updatedAt', 'customerCode'],
  },
  inquiries: {
    path: '/api/crm/modules/inquiries', collection: 'inquiries', permission: 'inquiries',
    search: ['id', 'code', 'title', 'customerName', 'companyName', 'mobile', 'phone', 'assignedExpert'],
    filters: ['status', 'assignedUserId', 'assignedExpert', 'contactId', 'source', 'channel'], sort: ['createdAt', 'updatedAt', 'status', 'customerName'],
  },
  deals: {
    path: '/api/crm/modules/deals', collection: 'deals', permission: 'deals',
    search: ['id', 'title', 'customerName', 'companyName', 'owner', 'assignedUserId'],
    filters: ['status', 'stage', 'ownerUserId', 'contactId'], sort: ['createdAt', 'updatedAt', 'title', 'amount'],
  },
  proformas: {
    path: '/api/crm/modules/proformas', collection: 'proformas', permission: 'proformas',
    search: ['id', 'proformaSerial', 'customerName', 'contactId', 'status'],
    filters: ['status', 'contactId', 'ownerUserId', 'source'], sort: ['createdAt', 'updatedAt', 'proformaSerial', 'payableAmount'],
  },
  orders: {
    path: '/api/crm/modules/orders', collection: 'orders', permission: 'orders',
    search: ['id', 'orderNumber', 'customerName', 'contactId', 'status', 'proformaId'],
    filters: ['status', 'contactId', 'ownerUserId', 'proformaId'], sort: ['createdAt', 'updatedAt', 'orderNumber', 'payableAmount'],
  },
  payments: {
    path: '/api/crm/modules/payments', collection: 'payments', permission: 'finance',
    search: ['id', 'code', 'customerName', 'referenceNumber', 'orderId', 'proformaId'],
    filters: ['verificationStatus', 'method', 'contactId', 'orderId', 'proformaId'], sort: ['createdAt', 'paidDateJalali', 'amount', 'verificationStatus'], sensitiveFinancial: true,
  },
  activities: {
    path: '/api/crm/modules/activities', collection: 'activities', permission: 'activities',
    search: ['id', 'title', 'description', 'entityName', 'assignedToName', 'createdBy'],
    filters: ['type', 'status', 'isDone', 'assignedUserId', 'entityType', 'entityId'], sort: ['createdAt', 'dueDate', 'updatedAt', 'title'],
  },
  supply: {
    path: '/api/crm/modules/supply', collection: 'supplyRequests', permission: 'supply',
    search: ['id', 'code', 'sku', 'title', 'orderNumber', 'orderId', 'inquiryId'],
    filters: ['status', 'orderId', 'inquiryId'], sort: ['createdAt', 'updatedAt', 'sku', 'title'],
  },
  shipments: {
    path: '/api/crm/modules/shipments', collection: 'shipments', permission: 'shipping',
    search: ['id', 'code', 'orderNumber', 'customerName', 'trackingCode', 'carrierName', 'recipientName'],
    filters: ['status', 'orderId', 'contactId', 'method'], sort: ['createdAt', 'updatedAt', 'code', 'orderNumber'],
  },
  returns: {
    path: '/api/crm/modules/returns', collection: 'returns', permission: 'returns',
    search: ['id', 'code', 'orderNumber', 'customerName', 'reasonDetails'],
    filters: ['status', 'resolution', 'type', 'contactId', 'orderId'], sort: ['createdAt', 'updatedAt', 'code', 'status'],
  },
  cheques: {
    path: '/api/crm/modules/cheques', collection: 'cheques', permission: 'finance', sensitiveFinancial: true,
    search: ['id', 'customerName', 'chequeNumber', 'sayyadId', 'bankName', 'orderId'],
    filters: ['status', 'kind', 'contactId', 'orderId'], sort: ['dueDateIso', 'createdAt', 'amount', 'status'],
  },
  inventory_locations: {
    path: '/api/crm/modules/inventory-locations', collection: 'inventoryLocations', permission: 'supply',
    search: ['id', 'location_code', 'warehouse_name', 'zone_name', 'aisle_name', 'shelf_name', 'bin_name'],
    filters: ['is_active', 'warehouse_name'], sort: ['location_code', 'warehouse_name', 'created_at'],
  },
  inventory_receipts: {
    path: '/api/crm/modules/inventory-receipts', collection: 'inventoryReceipts', permission: 'supply',
    search: ['id', 'receipt_code', 'supplier_name', 'purchase_reference', 'warehouse_name'],
    filters: ['status', 'warehouse_name', 'receipt_date'], sort: ['created_at', 'receipt_code', 'status'],
  },
  inventory_reservations: {
    path: '/api/crm/modules/inventory-reservations', collection: 'inventoryReservations', permission: 'supply',
    search: ['id', 'reservation_code', 'sku', 'order_id', 'contact_id'],
    filters: ['status', 'sku', 'order_id', 'contact_id'], sort: ['reserved_at', 'expires_at', 'status'],
  },
  inventory_discrepancies: {
    path: '/api/crm/modules/inventory-discrepancies', collection: 'inventoryDiscrepancies', permission: 'supply',
    search: ['id', 'discrepancy_code', 'sku', 'reason_details'],
    filters: ['status', 'reason_category', 'sku'], sort: ['reported_at', 'discrepancy_code', 'status'],
  },
  order_fulfillment_tasks: {
    path: '/api/crm/modules/fulfillment-tasks', collection: 'orderFulfillmentTasks', permission: 'shipping',
    search: ['id', 'task_code', 'order_id', 'assigned_to_name'],
    filters: ['status', 'priority', 'order_id', 'assigned_to_user_id'], sort: ['created_at', 'task_code', 'status'],
  },
  product_creation_requests: {
    path: '/api/crm/modules/product-creation-requests', collection: 'productCreationRequests', permission: 'settings',
    search: ['id', 'request_code', 'proposed_name', 'brand', 'category', 'supplier_name'],
    filters: ['status', 'category', 'requested_by_user_id'], sort: ['requested_at', 'request_code', 'status'],
  },
  warehouse_exit_checks: {
    path: '/api/crm/modules/warehouse-exit-checks', collection: 'warehouseExitChecks', permission: 'shipping',
    search: ['id', 'check_code', 'order_id', 'shipment_id'],
    filters: ['status', 'order_id', 'shipment_id'], sort: ['checked_at', 'check_code', 'status'],
  },
};

function parsePositiveInt(value: unknown, fallback: number, max: number): number {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
}

function normalizeSearch(value: unknown): string {
  return String(value || '').trim().toLocaleLowerCase();
}

function compareValues(left: unknown, right: unknown): number {
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  if (typeof left === 'boolean' && typeof right === 'boolean') return Number(left) - Number(right);
  return String(left ?? '').localeCompare(String(right ?? ''), undefined, { numeric: true, sensitivity: 'base' });
}

function canReadFinancials(req: Request): boolean {
  const ctx = req.staffAuth;
  return Boolean(ctx && (ctx.isSuperAdmin || ctx.commercialLimits?.canViewFinancials ||
    hasStaffPermission(ctx, 'finance', 'view') || hasStaffPermission(ctx, 'finance', 'view_financials')));
}

async function listModule(req: Request, res: Response, spec: ModuleSpec) {
  const requestStartedAt = performance.now();
  const timings: string[] = [];
  let phaseStartedAt = requestStartedAt;
  const mark = (name: string) => {
    timings.push(`${name};dur=${(performance.now() - phaseStartedAt).toFixed(1)}`);
    phaseStartedAt = performance.now();
  };
  const finishTiming = () => {
    mark('module_total');
    res.setHeader('Server-Timing', timings.join(', '));
  };
  const ctx = req.staffAuth;
  if (!ctx) return res.status(401).json({ ok: false, code: 'AUTH_REQUIRED' });
  if (spec.sensitiveFinancial) {
    if (!canReadFinancials(req)) return res.status(403).json({ ok: false, code: 'FORBIDDEN' });
  } else if (!hasStaffPermission(ctx, spec.permission, 'view')) {
    return res.status(403).json({ ok: false, code: 'FORBIDDEN' });
  }

  const db = crmRepo.read();
  mark('repo_read');
  const revision = await crmRepo.readRevision?.() || String(db.meta?.updatedAt || '');
  const cacheKey = moduleResponseCacheKey(req, db, ctx, revision);
  const cached = moduleResponseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    // Refresh insertion order for bounded LRU eviction.
    moduleResponseCache.delete(cacheKey);
    moduleResponseCache.set(cacheKey, cached);
    res.setHeader('Server-Timing', 'module_cache;desc="revision-keyed response cache", module_total;dur=0');
    return res.json(cached.payload);
  }
  if (cached) moduleResponseCache.delete(cacheKey);

  const source = (db[spec.collection] || []) as Array<Record<string, any>>;
  let records = [...filterCrmRecordsByScope(source, ctx, db)];
  // Website requests enter the existing CRM as website-sourced proformas. Project
  // those same records into the sales inbox; never synthesize or fuzzy-match IDs.
  if (spec.collection === 'inquiries' && hasStaffPermission(ctx, 'proformas', 'view')) {
    const websiteProformas = filterCrmRecordsByScope(db.proformas, ctx, db)
      .filter((record) => record.source === 'website_sanatpish');
    const replacedInquiryIds = new Set<string>();
    const inquiriesByExternalId = new Map<string, Record<string, any>[]>();
    for (const inquiry of records) {
      if (inquiry.channel !== 'website_sanatpish') continue;
      const externalId = String(inquiry.externalInquiryId || inquiry.externalId || '');
      if (!externalId) continue;
      const matches = inquiriesByExternalId.get(externalId) || [];
      matches.push(inquiry);
      inquiriesByExternalId.set(externalId, matches);
    }
    const projected = websiteProformas.map((record) => {
      const externalInquiryId = String(record.externalInquiryId || record.externalId || '');
      const exactMatches = externalInquiryId
        ? (inquiriesByExternalId.get(externalInquiryId) || [])
        : [];
      // Collapse a mirrored website inquiry only when its external identifier matches
      // one CRM inquiry uniquely. Ambiguous IDs stay separate; never guess by name/phone.
      const linkedInquiry = exactMatches.length === 1 ? exactMatches[0] : undefined;
      if (linkedInquiry) replacedInquiryIds.add(String(linkedInquiry.id));
      const status = String(record.status || '').toLowerCase();
      return {
        ...(linkedInquiry || {}),
        id: `website:${record.id}`,
        sourceRecordId: record.id,
        sourceRecordType: 'website_proforma',
        sourceInquiryId: linkedInquiry && linkedInquiry.contactId === (record.contactId || linkedInquiry.contactId) ? linkedInquiry.id : undefined,
        sourceProformaHasContact: Boolean(record.contactId),
        code: externalInquiryId || `PF-${record.proformaSerial}`,
        title: `درخواست وب‌سایت ${externalInquiryId || record.proformaSerial}`,
        channel: 'website_sanatpish',
        source: 'website_sanatpish',
        customerName: record.buyer?.name || linkedInquiry?.customerName || '',
        companyName: record.buyer?.companyName || linkedInquiry?.companyName || '',
        phone: record.buyer?.phone || record.buyer?.mobile || linkedInquiry?.phone || '',
        contactId: record.contactId || linkedInquiry?.contactId,
        assignedUserId: linkedInquiry?.assignedUserId,
        assignedExpert: record.assignedExpert ?? linkedInquiry?.assignedExpert ?? '',
        priority: linkedInquiry?.priority,
        slaDeadlineAt: linkedInquiry?.slaDeadlineAt,
        status: status === 'inquiry_new' ? 'new'
          : status === 'proforma_draft' ? 'pricing'
            : status === 'proforma_sent' ? 'waiting_customer'
              : status === 'revision_requested' ? 'revision_requested'
                : status === 'customer_approved' ? 'proforma_ready'
                  : ['payment_completed', 'final_invoice_issued'].includes(status) ? 'converted'
                    : status === 'expired' ? 'expired'
                      : status === 'rejected' ? 'rejected' : status,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        items: (record.items || []).map((item: Record<string, any>) => ({
          sku: item.sku,
          title: item.title,
          quantity: item.quantity,
          unit: item.unit,
          unitPrice: item.unitPrice,
        })),
        notes: record.customerRequestNote || record.notes || linkedInquiry?.notes || '',
        proformaId: record.id,
        amount: Number(record.payableAmount) > 0 ? Number(record.payableAmount) : undefined,
      };
    });
    records = [...records.filter((record) => !replacedInquiryIds.has(String(record.id))), ...projected];
  }

  const q = normalizeSearch(req.query.q);
  if (q) records = records.filter((record) => spec.search.some((key) => normalizeSearch(record[key]).includes(q)) ||
    (spec.collection === 'proformas' && [record.buyer?.name, record.buyer?.companyName, record.buyer?.phone, record.buyer?.mobile, record.externalInquiryId].some(value => normalizeSearch(value).includes(q))) ||
    (spec.collection === 'orders' && (
      (record.items||[]).some((item:Record<string,any>)=>[item.sku,item.title,item.accountingCode,item.vitrinCode].some(value=>normalizeSearch(value).includes(q))) ||
      (db.shipments||[]).some((shipment:any)=>String(shipment.orderId)===String(record.id)&&[shipment.code,shipment.trackingCode,shipment.parcelNumber,shipment.trackingNumber].some(value=>normalizeSearch(value).includes(q)))
    )));

  for (const field of spec.filters) {
    const requested = req.query[field];
    if (requested === undefined) continue;
    const expected = normalizeSearch(requested);
    if (spec.collection === 'contacts' && field === 'paymentMethod') {
      records = records.filter(record => Array.isArray(record.paymentProfile?.allowedMethods) && record.paymentProfile.allowedMethods.some((method: unknown) => normalizeSearch(method) === expected));
    } else if (spec.collection === 'contacts' && field === 'portalStatus') {
      if (expected === 'active' || expected === 'inactive') records = records.filter(record => Boolean(record.portalAccount?.enabled) === (expected === 'active'));
    } else if (spec.collection === 'contacts' && field === 'initial') {
      records = records.filter(record => { const first = normalizeSearch(record.name).charAt(0); return expected === 'الف' ? ['ا','آ','أ','إ'].includes(first) : first === expected; });
    } else if (spec.collection === 'inquiries' && field === 'status' && expected === 'open') {
      records = records.filter((record) => !['converted', 'cancelled', 'closed_lost', 'rejected', 'expired'].includes(normalizeSearch(record.status)));
    } else if (spec.collection === 'inquiries' && field === 'status' && expected === 'needs_action') {
      const actionable = new Set(['new', 'reviewing', 'technical_check', 'supply_check', 'pricing', 'proforma_ready', 'revision_requested']);
      records = records.filter((record) => actionable.has(normalizeSearch(record.status)));
    } else if (spec.collection === 'inquiries' && field === 'status' && expected === 'overdue') {
      records = records.filter((record) => {
        const deadline = Date.parse(String(record.slaDeadlineAt || ''));
        return !['converted', 'cancelled', 'closed_lost', 'rejected', 'expired', 'waiting_customer'].includes(normalizeSearch(record.status)) && Number.isFinite(deadline) && deadline < Date.now();
      });
    } else if (spec.collection === 'inquiries' && field === 'status' && expected === 'unassigned') {
      records = records.filter((record) => !String(record.assignedExpert || '').trim() && !String(record.assignedUserId || '').trim());
    } else {
      records = records.filter((record) => normalizeSearch(record[field]) === expected);
    }
  }

  if (spec.collection === 'orders' && isInquiryChannelGroup(req.query.channelGroup)) {
    const group = req.query.channelGroup;
    records = records.filter(record => matchesInquiryChannelGroup(record.channel, group));
  }

  if (spec.collection === 'inquiries') {
    if (isInquiryChannelGroup(req.query.channelGroup)) {
      const group = req.query.channelGroup;
      records = records.filter(record => matchesInquiryChannelGroup(record.channel, group));
    }
    const from = typeof req.query.dateFrom === 'string' ? Date.parse(`${req.query.dateFrom}T00:00:00.000Z`) : NaN;
    const to = typeof req.query.dateTo === 'string' ? Date.parse(`${req.query.dateTo}T23:59:59.999Z`) : NaN;
    if (Number.isFinite(from)) records = records.filter((record) => Date.parse(String(record.createdAt || '')) >= from);
    if (Number.isFinite(to)) records = records.filter((record) => Date.parse(String(record.createdAt || '')) <= to);
  }

  const sortField = typeof req.query.sort === 'string' && spec.sort.includes(req.query.sort) ? req.query.sort : 'id';
  const direction = req.query.direction === 'desc' ? -1 : 1;
  records.sort((a, b) => direction * compareValues(a[sortField], b[sortField]) || String(a.id).localeCompare(String(b.id)));
  const total = records.length;
  const page = parsePositiveInt(req.query.page, 1, 1_000_000);
  const pageSize = parsePositiveInt(req.query.pageSize, 25, 500);
  const start = (page - 1) * pageSize;
  const data = records.slice(start, start + pageSize);
  const payload = {
    ok: true,
    version: revision,
    data,
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
    sort: sortField,
    direction: direction === 1 ? 'asc' : 'desc',
  };
  moduleResponseCache.set(cacheKey, { expiresAt: Date.now() + (spec.collection === 'inquiries' && req.query.status === 'overdue' ? 300 : MODULE_RESPONSE_CACHE_TTL_MS), payload });
  while (moduleResponseCache.size > MODULE_RESPONSE_CACHE_MAX) {
    const oldest = moduleResponseCache.keys().next().value;
    if (oldest === undefined) break;
    moduleResponseCache.delete(oldest);
  }
  mark('filter_sort_page_serialize');
  finishTiming();
  return res.json(payload);
}

// ISS-012: Cross-module global search API.
// Searches contacts, proformas, orders, inquiries, and deals in parallel.
// Returns combined results with module labels so the frontend can render
// a unified search results page without being tied to any single module filter.
function globalSearch(req: Request, res: Response): void {
  const ctx = req.staffAuth;
  if (!ctx) { res.status(401).json({ ok: false, code: 'AUTH_REQUIRED' }); return; }
  const q = String(req.query.q || '').trim();
  if (!q) { res.status(400).json({ ok: false, code: 'QUERY_REQUIRED' }); return; }
  const limit = parsePositiveInt(req.query.limit, 20, 100);
  const db = crmRepo.read();
  const qLower = q.toLocaleLowerCase();
  const results: Array<{ module: string; id: string; title: string; subtitle?: string; url: string }> = [];

  const addResults = (module: string, records: any[], titleField: string, urlPrefix: string, subtitleField?: string) => {
    for (const record of records) {
      const title = String(record[titleField] || record.id || '');
      const subtitle = subtitleField ? String(record[subtitleField] || '') : undefined;
      if (title.toLocaleLowerCase().includes(qLower) || (subtitle && subtitle.toLocaleLowerCase().includes(qLower))) {
        results.push({ module, id: record.id, title, subtitle, url: `${urlPrefix}/${record.id}` });
      }
    }
  };

  const contactScope = hasStaffPermission(ctx, 'contacts', 'view') ? filterCrmRecordsByScope(db.contacts || [], ctx, db) : [];
  addResults('contacts', contactScope, 'name', '/crm/contacts', 'companyName');

  const proformaScope = hasStaffPermission(ctx, 'proformas', 'view') ? filterCrmRecordsByScope(db.proformas || [], ctx, db) : [];
  addResults('proformas', proformaScope, 'proformaSerial', '/crm/proformas', 'customerName');

  const orderScope = hasStaffPermission(ctx, 'orders', 'view') ? filterCrmRecordsByScope(db.orders || [], ctx, db) : [];
  addResults('orders', orderScope, 'orderNumber', '/crm/orders', 'customerName');

  const inquiryScope = hasStaffPermission(ctx, 'inquiries', 'view') ? filterCrmRecordsByScope(db.inquiries || [], ctx, db) : [];
  addResults('inquiries', inquiryScope, 'title', '/crm/inquiries', 'customerName');

  const dealScope = hasStaffPermission(ctx, 'deals', 'view') ? filterCrmRecordsByScope(db.deals || [], ctx, db) : [];
  addResults('deals', dealScope, 'title', '/crm/deals', 'customerName');

  results.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  res.json({ ok: true, query: q, total: results.length, data: results.slice(0, limit) });
}

export function createModuleDataRouter(): Router {
  const router = Router();
  for (const spec of Object.values(MODULES)) {
    router.get(spec.path, requireStaffAuth, (req: Request, res: Response, next) => { void listModule(req, res, spec).catch(next); });
  }
  router.get('/api/crm/global-search', requireStaffAuth, globalSearch);
  return router;
}

export const CRM_PAGINATED_MODULES = Object.keys(MODULES);
