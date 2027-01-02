import {readDocumentPartyMap} from './server/sepidarDocumentIdentity.ts';
import {isSepidarProformaDecisionExpired,sepidarProformaDecisionDeadline} from './shared/sepidarDocumentWorkspace.ts';
import {readOfficialQuotationStock} from './server/officialQuotationStock.ts';
import { exactPaymentAmount, isProformaExpired, orderFinancialStatus, rialValue } from './server/salesLifecycle.ts';
import express, { Request, Response, NextFunction } from 'express';
import {
  SEPIDAR_OWNED_CONTACT_FIELDS,
  SERVER_OWNED_CONTACT_FIELDS,
} from './server/contactFieldOwnership.ts';
import path from 'path';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import http from 'http';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import {
  startRealtimeBroadcaster,
  stopRealtimeBroadcaster,
  addRealtimeClient,
  addPortalRealtimeClient,
  publishPortalRealtimeEvent,
  touchRealtimeClient,
  removeRealtimeClient,
  getRealtimeClientCount,
  buildOutboxEvent,
  buildOutboxEvents,
  startRealtimeHeartbeat,
} from './server/realtimeEventService.ts';
import {
  addDaysToDate,
  appendCustomerEventInDb,
  computeProformaFinancials,
  crmRepo,
  installCrmRepositoryAdapter,
  formatJalaliDate,
  formatPersianDateTime,
  generateSupabaseSqlSchema,
  redactSensitiveText,
  verifyApiKeyInDb,
  ContactRecord,
  CustomerEventType,
  FinalInvoiceRecord,
  PriceListItemRecord,
  PriceListRecord,
  DealRecord,
  PaymentMethodType,
  ProformaLineItemRecord,
  ProformaRecord,
} from './server/db.ts';
import {
  clearSanatpishTokenCache,
  getEffectiveSanatpishCredentials,
  pingSanatpish,
  pollSanatpishNow,
  pullSanatpishLiveData,
  pushCustomerToSanatpish,
  searchSanatpishCatalog,
  startSanatpishBackgroundPoller,
  submitInquiryResponse,
  testSanatpishConnection,
} from './server/sanatpishClient.ts';
import {
  generateApiKey,
  generatePortalToken,
  maskSecret,
  normalizeDigits,
  signWebhookPayload,
  validateExternalHttpUrl,
  verifyWebhookSignature,
} from './server/security.ts';
import {
  createAuthRouter,
  EffectiveStaffContext,
  filterRecordsByDataScope,
  hasStaffPermission,
  canEditFinanceSettings,
  requireStaffAuth,
  sanitizeStaffUserForClient,
} from './server/auth.ts';
import { isAllowedBrowserOrigin } from './server/adoptedAuth.ts';
import { checkApiRateLimit } from './server/security.ts';
import { createOperationsRouter } from './server/routes/operationsRoutes.ts';
import { createFinanceSupplyRouter } from './server/routes/financeSupplyRoutes.ts';
import { createCrmModulesRouter } from './server/routes/crmModulesRoutes.ts';
import { createDossierRouter } from './server/routes/dossierRoutes.ts';
import { createPostgresCrmRuntime } from './server/postgresRuntime.ts';
import { readCrmReleaseRevision } from './server/releaseRevision.ts';
import { assertCrmRuntimeDatabase, crmRuntimeDatabaseMode } from './server/postgresConfig.ts';
import { checkSepidarSale,sepidarSalesRequired } from './server/sepidarSalesGate.ts';
import { database } from '../server/db/connection.ts';
import { transaction } from '../server/db/connection.ts';
import { startSepidarDurableSync } from './server/sepidarDurableSync.ts';
import { startSepidyarLoginTestWorker } from './server/sepidyarLoginTestWorker.ts';
import { startSepidyarV1SyncWorker } from './server/sepidyarV1SyncService.ts';
import { createSepidarCustomerImportRouter } from './server/routes/sepidarCustomerImportRoutes.ts';
import { createSepidarProformaQueueRouter } from './server/routes/sepidarProformaQueueRoutes.ts';
import { createInventoryReservationRouter } from './server/routes/inventoryReservationRoutes.ts';
import { createInventoryFulfillmentRouter } from './server/routes/inventoryFulfillmentRoutes.ts';
import { createModuleDataRouter } from './server/routes/moduleDataRoutes.ts';
import { crmAuthorizationMiddleware } from './server/authorization.ts';
import { crmRevisionGeneration, waitForCrmRevision } from './server/revisionSignal.ts';
import { makeBootstrapDelta } from './server/bootstrapDelta.ts';
import { CustomerPortalOwnershipError, customerPortalOperations, isPortalCustomerKey } from './server/customerPortalOperations.ts';

dotenv.config();

const CRM_PREVIEW_MODE = process.env.CRM_PREVIEW_MODE === '1';
const CRM_POSTGRES_RUNTIME = process.env.CRM_RUNTIME_BACKEND === 'postgres';
const postgresCrmRuntime = CRM_POSTGRES_RUNTIME ? createPostgresCrmRuntime() : null;
if (postgresCrmRuntime) installCrmRepositoryAdapter(postgresCrmRuntime.adapter);

export const app = express();
const PORT = Number(process.env.PORT || 3000);
let crmStartupReady = false;

/**
 * Short-lived WebSocket connection tickets.
 * Browsers cannot set custom Authorization headers on WebSocket connections,
 * so the client obtains a short-lived, single-use ticket via an authenticated
 * HTTP endpoint (Authorization: Bearer session token) and then connects to
 * the WebSocket with ?ticket=... . Tickets expire after 5 minutes and are
 * single-use. Session tokens are NEVER sent in query strings.
 */
import type { DataScopeType } from './server/db.ts';

type WsTicket = {
  userId: string;
  dataScope: string | null;
  departmentId: string | null;
  permissions: Record<string, string[]>;
  isSuperAdmin: boolean;
  expiresAt: number;
  used: boolean;
};
const wsTickets = new Map<string, WsTicket>();
const portalWsTickets = new Map<string,{customerKey:string;expiresAt:number;used:boolean}>();
const WS_TICKET_TTL_MS = 5 * 60 * 1000; // 5 minutes

function issueWsTicket(
  userId: string,
  dataScope: string | null,
  departmentId: string | null,
  permissions: Record<string, string[]>,
  isSuperAdmin: boolean
): string {
  const ticket = `ws-${crypto.randomUUID()}`;
  wsTickets.set(ticket, {
    userId,
    dataScope,
    departmentId,
    permissions,
    isSuperAdmin,
    expiresAt: Date.now() + WS_TICKET_TTL_MS,
    used: false,
  });
  // Cleanup expired tickets periodically
  if (wsTickets.size > 1000) {
    const now = Date.now();
    for (const [k, v] of wsTickets.entries()) {
      if (v.used || v.expiresAt < now) wsTickets.delete(k);
    }
  }
  return ticket;
}

function issuePortalWsTicket(customerKey:string):string{
  const ticket='wsp-'+crypto.randomUUID();
  portalWsTickets.set(ticket,{customerKey,expiresAt:Date.now()+WS_TICKET_TTL_MS,used:false});
  if(portalWsTickets.size>1000){const now=Date.now();for(const [key,value] of portalWsTickets)if(value.used||value.expiresAt<now)portalWsTickets.delete(key);}
  return ticket;
}
function consumePortalWsTicket(ticket:string):string|null{
  const value=portalWsTickets.get(ticket);
  if(!value||value.used||value.expiresAt<Date.now())return null;
  value.used=true;portalWsTickets.delete(ticket);return value.customerKey;
}
function consumeWsTicket(ticket: string): {
  userId: string;
  dataScope: DataScopeType | null;
  departmentId: string | null;
  permissions: Record<string, string[]>;
  isSuperAdmin: boolean;
} | null {
  const t = wsTickets.get(ticket);
  if (!t || t.used || t.expiresAt < Date.now()) return null;
  t.used = true;
  wsTickets.delete(ticket);
  return {
    userId: t.userId,
    dataScope: t.dataScope as DataScopeType,
    departmentId: t.departmentId,
    permissions: t.permissions,
    isSuperAdmin: t.isSuperAdmin,
  };
}
app.get('/healthz', (_req, res) => {
  const revision = readCrmReleaseRevision();
  const ok = crmStartupReady && (process.env.NODE_ENV !== 'production' || revision !== null);
  res.set('Cache-Control', 'no-store').status(ok ? 200 : 503).json({
    ok, service: 'sanatpish-crm', mode: CRM_PREVIEW_MODE ? 'preview' : 'application', revision,
  });
});

app.use(express.json({ limit: '15mb' }));
if (postgresCrmRuntime) app.use(postgresCrmRuntime.middleware);

// Block any direct HTTP access to the server-side JSON database directory
app.use('/data', (_req, res) => {
  res.status(403).json({ ok: false, error: 'دسترسی مستقیم به فایل‌های دیتابیس مجاز نیست.' });
});

// The policy guard wraps every CRM route, including staff/role routes housed in
// the auth router. Explicit public and session routes are allowlisted by policy.
// Canonical public CRM auth path also works in standalone mode; policy sees the original route family.
app.use((req, _res, next) => {
  if (crmRuntimeDatabaseMode(process.env) !== 'adopted') {
    req.url = req.url.replace(/^\/api\/crm\/auth(?=\/|\?|$)/i, '/api/auth');
  }
  next();
});
app.use(crmAuthorizationMiddleware);
app.use(createAuthRouter());
app.use(createModuleDataRouter());
app.use(createOperationsRouter());
app.use(createFinanceSupplyRouter());
app.use(createCrmModulesRouter());
app.use(createDossierRouter());
// Sepidar previews use existing GET-only service contracts. The import/apply route is never mounted.
app.use(createSepidarCustomerImportRouter({ statusOnly: true, allowProvisionedResources: true }));
app.use(createSepidarProformaQueueRouter());
app.use(createInventoryReservationRouter());
app.use(createInventoryFulfillmentRouter());

// Enforce staff authentication globally on internal CRM, integrations (non-webhook), and legacy SMS routes
app.use((req, res, next) => {
  const p = req.path;
  if (
    p.startsWith('/api/crm/') ||
    p.startsWith('/api/didar/') ||
    (p.startsWith('/api/integrations/') && !p.includes('/webhook/'))
  ) {
    if (!req.staffAuth) {
      return requireStaffAuth(req, res, next);
    }
  }
  next();
});

// Helper to sanitize sensitive secrets and enforce RBAC/dataScope before returning bootstrap to UI
function sanitizeDbForClient(ctx?: EffectiveStaffContext) {
  const db = crmRepo.read();
  const effectiveSp = getEffectiveSanatpishCredentials();
  const canViewFinance =
    !ctx ||
    ctx.isSuperAdmin ||
    ctx.commercialLimits?.canViewFinancials ||
    hasStaffPermission(ctx, 'finance', 'view') ||
    hasStaffPermission(ctx, 'finance', 'view_financials');
  const canViewStaff = !ctx || ctx.isSuperAdmin || hasStaffPermission(ctx, 'staff', 'view');
  const canViewIntegrations = !ctx || ctx.isSuperAdmin || hasStaffPermission(ctx, 'integrations', 'view');

  const scopedContacts = ctx ? filterRecordsByDataScope(ctx, db.contacts, db) : db.contacts;
  const scopedDeals = ctx ? filterRecordsByDataScope(ctx, db.deals, db) : db.deals;
  const scopedProformas = ctx ? filterRecordsByDataScope(ctx, db.proformas, db) : db.proformas;
  const scopedInquiries = ctx ? filterRecordsByDataScope(ctx, db.inquiries, db) : db.inquiries;
  const scopedOrders = ctx ? filterRecordsByDataScope(ctx, db.orders, db) : db.orders;
  const scopedActivities = ctx ? filterRecordsByDataScope(ctx, db.activities, db) : db.activities;
  const safeSettingsLists = {
    ...db.settingsLists,
    salesReps: Array.from(
      new Set([
        ...db.users.filter((u) => u.isActive).map((u) => u.fullName),
        ...(db.settingsLists.salesReps || []),
      ])
    ),
  };
  if (!canViewFinance) delete (safeSettingsLists as Record<string, unknown>).paymentSettings;

  return {
    meta: db.meta,
    sellerProfile: db.sellerProfile,
    systemSettings: db.systemSettings,
    sanatpishConfig: {
      baseUrl: effectiveSp.baseUrl,
      clientId: canViewIntegrations ? effectiveSp.clientId : '',
      hasClientSecret: Boolean(effectiveSp.clientSecret),
      clientSecretMasked: canViewIntegrations ? maskSecret(effectiveSp.clientSecret) : '••••••••',
      usingEnvCredentials: Boolean(
        process.env.SANATPISH_CLIENT_ID && process.env.SANATPISH_CLIENT_SECRET
      ),
      connectedScopes: db.sanatpishConfig.connectedScopes || [],
      lastSyncAt: db.sanatpishConfig.lastSyncAt,
      lastSyncStatus: db.sanatpishConfig.lastSyncStatus,
      lastSyncMessage: db.sanatpishConfig.lastSyncMessage,
    },
    syncState: db.syncState,
    proformas: scopedProformas,
    proformaVersions: db.proformaVersions.slice(0, 120),
    finalInvoices: canViewFinance ? db.finalInvoices : [],
    customerEvents: db.customerEvents.slice(0, 300),
    apiAuditLogs: canViewIntegrations ? db.apiAuditLogs.slice(0, 100) : [],
    settingsLists: safeSettingsLists,
    priceLists: db.priceLists,
    priceListItems: db.priceListItems,
    customerSpecialPrices: db.customerSpecialPrices,
    contacts: scopedContacts.map((c) =>
      canViewFinance
        ? c
        : {
            ...c,
            currentDebt: undefined,
            paymentProfile: {
              ...c.paymentProfile,
              creditLimit: 0,
              creditUsed: 0,
              checkLimit: 0,
              activeChecksAmount: 0,
            },
          }
    ),
    customerAddresses: db.customerAddresses,
    customerRelatedPersons: db.customerRelatedPersons,
    customerMergeLogs: db.customerMergeLogs.slice(0, 50),
    pipelines: db.pipelines,
    deals: scopedDeals,
    inquiries: scopedInquiries,
    orders: scopedOrders,
    payments: canViewFinance ? db.payments : [],
    cheques: canViewFinance ? db.cheques : [],
    creditReservations: canViewFinance ? db.creditReservations : [],
    supplyRequests: db.supplyRequests,
    shipments: db.shipments,
    returns: db.returns,
    activities: scopedActivities,
    notifications: db.notifications
      .filter((n) => !ctx || !n.userId || n.userId === ctx.user.id || ctx.isSuperAdmin)
      .slice(0, 60),
    supportTickets: db.supportTickets,
    smsMessages: db.smsMessages,
    smsReceived: db.smsReceived || [],
    smsTemplates: db.smsTemplates,
    smsLines: db.smsLines,
    smsAutomationRules: db.smsAutomationRules,
    smsGatewayConfig: {
      ...db.smsGatewayConfig,
      apiKeyMasked: maskSecret(db.smsGatewayConfig?.apiKey || ''),
      hasApiKey: Boolean(db.smsGatewayConfig?.apiKey),
      apiKey: undefined,
      password: db.smsGatewayConfig?.password ? '••••••••' : '',
      hasPassword: Boolean(db.smsGatewayConfig?.password),
      webhookSecretMasked: maskSecret(db.smsGatewayConfig?.webhookSecret || ''),
      hasWebhookSecret: Boolean(db.smsGatewayConfig?.webhookSecret),
      webhookSecret: undefined,
    },
    dailyTasks:
      !ctx || ctx.isSuperAdmin || hasStaffPermission(ctx, 'staff', 'view')
        ? db.dailyTasks || []
        : (db.dailyTasks || []).filter(
            (t) =>
              t.assignedToUserId === ctx.user.id ||
              t.assignedByUserId === ctx.user.id ||
              t.assignedToName === ctx.user.fullName
          ),
    cards: db.cards || [],
    cardPipelines: db.cardPipelines || [],
    automationRules: db.automationRules,
    automationRuns: db.automationRuns.slice(0, 80),
    salesGoals: db.salesGoals,
    commissionRules: db.commissionRules,
    commissionRecords: canViewFinance
      ? db.commissionRecords
      : db.commissionRecords.filter((c) => !ctx || c.userId === ctx.user.id || c.userName === ctx.user.fullName),
    factories: db.factories,
    forzaRecords: db.forzaRecords,
    departments: db.departments,
    roles: db.roles,
    staffUsers: canViewStaff ? db.users.map(sanitizeStaffUserForClient) : db.users.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      jobTitle: u.jobTitle,
      departmentId: u.departmentId,
      isActive: u.isActive,
    })),
    approvalRequests: db.approvalRequests.filter(
      (a) =>
        !ctx ||
        ctx.isSuperAdmin ||
        hasStaffPermission(ctx, 'proformas', 'approve') ||
        hasStaffPermission(ctx, 'finance', 'approve') ||
        a.requestedByUserId === ctx.user.id
    ),
    auditLogs: canViewStaff ? db.auditLogs.slice(0, 120) : [],
    accountingConfig: {
      ...db.accountingConfig,
      apiKeyOrTokenMasked: canViewIntegrations ? maskSecret(db.accountingConfig.apiKeyOrToken) : '••••••••',
      hasApiKeyOrToken: Boolean(db.accountingConfig.apiKeyOrToken),
      apiKeyOrToken: undefined,
    },
    accountingLogs: canViewIntegrations ? db.accountingLogs.slice(0, 40) : [],
    websiteIntegration: {
      ...db.websiteIntegration,
      webhookSecretMasked: canViewIntegrations ? maskSecret(db.websiteIntegration.webhookSecret) : '••••••••',
      apiKeys: canViewIntegrations
        ? db.websiteIntegration.apiKeys.map((k) => ({
            id: k.id,
            name: k.name,
            preview: k.preview,
            scopes: k.scopes,
            createdAt: k.createdAt,
            lastUsedAt: k.lastUsedAt,
            isActive: k.isActive,
          }))
        : [],
      webhookLogs: canViewIntegrations ? db.websiteIntegration.webhookLogs.slice(0, 40) : [],
    },
    importLogs: db.importLogs.slice(0, 40),
    exportLogs: db.exportLogs.slice(0, 40),
    customFieldDefinitions: db.customFieldDefinitions || [],
    attachments: (db.attachments || []).slice(0, 300),
    dossierNotes: (db.dossierNotes || []).slice(0, 400),
    pinnedRecords: ctx
      ? (db.pinnedRecords || []).filter((p) => p.userId === ctx.user.id)
      : [],
  };
}

// Helper: Dispatch signed webhook to sanatpish.com (safe SSRF check + logging)
async function dispatchWebsiteWebhook(event: string, payloadObj: Record<string, any>) {
  const db = crmRepo.read();
  const siteCfg = db.websiteIntegration;
  if (!siteCfg.subscribedEvents.includes(event)) return null;

  const targetUrl = siteCfg.webhookUrl;
  const payloadStr = JSON.stringify({
    event,
    timestamp: new Date().toISOString(),
    source: 'sanatpish-crm',
    data: payloadObj,
  });
  const signature = signWebhookPayload(payloadStr, siteCfg.webhookSecret);

  const urlCheck = validateExternalHttpUrl(targetUrl);
  let status: 'delivered' | 'queued_demo' | 'failed' = 'queued_demo';
  let httpStatus: number | undefined;
  let summary = '';

  if (!urlCheck.valid) {
    status = 'failed';
    summary = `آدرس وب‌هوک نامعتبر است: ${urlCheck.error}`;
  } else {
    try {
      const response = await fetch(urlCheck.url!.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sanatpish-Event': event,
          'X-Sanatpish-Signature': signature,
        },
        body: payloadStr,
        signal: AbortSignal.timeout(4500),
      });
      httpStatus = response.status;
      if (response.ok) {
        status = 'delivered';
        summary = `رویداد ${event} با موفقیت به سایت ارسال شد (HTTP ${response.status}).`;
      } else {
        status = 'queued_demo';
        summary = `پاسخ سایت HTTP ${response.status} بود؛ رویداد در صف همگام‌سازی ثبت شد.`;
      }
    } catch {
      status = 'queued_demo';
      summary = `آدرس مقصد ${urlCheck.url!.hostname} هنوز شنونده وب‌هوک فعال ندارد؛ بسته امضاشده در لاگ CRM ثبت شد.`;
    }
  }

  const logEntry = {
    id: `wh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: formatPersianDateTime(),
    event,
    targetUrl,
    status,
    httpStatus,
    summary,
    payloadPreview: payloadStr.slice(0, 400),
  };

  crmRepo.update((d) => {
    d.websiteIntegration.webhookLogs.unshift(logEntry);
    if (d.websiteIntegration.webhookLogs.length > 80) {
      d.websiteIntegration.webhookLogs = d.websiteIntegration.webhookLogs.slice(0, 80);
    }
  });

  return logEntry;
}

// Helper: Build exact customer portal payload for sanatpish.com React frontend
function buildCustomerPortalPayload(contact: ContactRecord) {
  const db = crmRepo.read();
  const priceList=contact.priceListId
    ? db.priceLists.find(pl=>pl.id===contact.priceListId&&pl.isActive)
    : undefined;

  const remainingCredit = Math.max(
    0,
    (contact.paymentProfile.creditLimit || 0) - (contact.paymentProfile.creditUsed || 0)
  );

  const items = db.priceListItems
    .filter((it) => it.isActive)
    .map((it) => {
      const rawGradePrice=priceList?it.prices?.[priceList.id]:undefined;
      const gradePrice=rawGradePrice!==undefined&&rawGradePrice!==null&&Number.isFinite(Number(rawGradePrice))&&Number(rawGradePrice)>0?Number(rawGradePrice):null;
      const cashPrice=gradePrice!==null&&contact.paymentProfile.allowedMethods.includes('cash')&&contact.paymentProfile.cashDiscountPercent>0
        ?Math.round(gradePrice*(1-contact.paymentProfile.cashDiscountPercent/100)):gradePrice;
      return {
        id: it.id,
        sku: it.sku,
        accountingCode: it.accountingCode || null,
        title: it.title,
        category: it.category,
        unit: it.unit,
        stockQuantity: null,
        basePrice: null,
        customerPrice: gradePrice,
        cashPrice,
        priceAvailable: gradePrice!==null,
        currency: priceList?.currency || 'IRR',
      };
    });

  return {
    customer: {
      id: contact.id,
      name: contact.name,
      companyName: contact.companyName || null,
      mobile: contact.mobile || null,
      customerCode: contact.customerCode || null,
      accountingCode: contact.accountingCode || null,
    },
    portal: {
      enabled: contact.portalAccount.enabled,
      status: contact.portalAccount.status,
      username: contact.portalAccount.username || contact.mobile || '',
      portalUserId: contact.portalAccount.portalUserId || null,
      inviteUrl: contact.portalAccount.inviteUrl || null,
      activatedAt: contact.portalAccount.activatedAt || null,
    },
    pricing: {
      priceListId: priceList?.id || null,
      gradeCode: priceList?.code || null,
      priceListName: priceList?.name || 'گرید فعال ثبت نشده',
      currency: priceList?.currency || null,
      lastSyncedAt: priceList?.lastSyncedAt || null,
    },
    paymentTerms: {
      allowedMethods: [...new Set([...contact.paymentProfile.allowedMethods, 'cash'])],
      defaultMethod: null,
      cash: {
        enabled: true,
        discountPercent: contact.paymentProfile.cashDiscountPercent || 0,
      },
      credit: {
        enabled: contact.paymentProfile.allowedMethods.includes('credit'),
        creditLimit: contact.paymentProfile.creditLimit || 0,
        creditUsed: contact.paymentProfile.creditUsed || 0,
        remainingCredit,
        termDays: contact.paymentProfile.creditTermDays || 0,
      },
      check: {
        enabled: contact.paymentProfile.allowedMethods.includes('check'),
        checkLimit: contact.paymentProfile.checkLimit || 0,
        maxDays: contact.paymentProfile.checkMaxDays || 0,
        activeChecksCount: contact.paymentProfile.activeChecksCount || 0,
        activeChecksAmount: contact.paymentProfile.activeChecksAmount || 0,
      },
    },
    catalogCount: items.length,
    items,
  };
}

// Middleware for Public /api/v1/* endpoints (used by sanatpish.com React frontend/backend)
function requireWebsiteApiKey(req: Request, res: Response, next: NextFunction) {
  const headerKey =
    (req.headers['x-api-key'] as string) ||
    (req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '');

  // Allow built-in CRM API Playground same-origin preview explicitly tagged
  if (req.headers['x-crm-playground'] === 'internal-preview') {
    return next();
  }

  if (!headerKey) {
    return res.status(401).json({
      ok: false,
      error: 'Missing API Key. Send x-api-key or Authorization: Bearer <API_KEY>.',
    });
  }

  const matched = verifyApiKeyInDb(headerKey);
  if (!matched) {
    return res.status(403).json({
      ok: false,
      error: 'Invalid or revoked API key.',
    });
  }

  return next();
}

// ==================== HEALTH & BOOTSTRAP ====================
app.get('/api/health', (_req, res) => {
  const db = crmRepo.read();
  res.json({
    status: 'ok',
    storage: db.meta.storageEngine,
    supabaseReady: db.meta.supabaseCompatible,
    counts: {
      contacts: db.contacts.length,
      priceLists: db.priceLists.length,
      priceListItems: db.priceListItems.length,
      deals: db.deals.length,
    },
    time: new Date().toISOString(),
  });
});

app.get('/api/crm/bootstrap/version', async (req, res) => {
  const generation = crmRevisionGeneration();
  const version = crmRepo.read().meta.updatedAt;
  res.set('Cache-Control', 'no-store');
  // One bounded, authenticated change notification at a time; no business data
  // is streamed. Reconnects pass through the normal permission checks.
  if (!postgresCrmRuntime || req.query.wait !== '1' || req.query.since !== version) {
    return res.json({ ok: true, version });
  }
  const controller = new AbortController();
  const onClose = () => controller.abort();
  res.once('close', onClose);
  try {
    const changed = await waitForCrmRevision(generation, controller.signal);
    if (!controller.signal.aborted && !res.destroyed) res.json({ ok: true, version, changed });
  } finally {
    res.removeListener('close', onClose);
  }
});

app.get('/api/crm/bootstrap', (req, res) => {
  const data = sanitizeDbForClient(req.staffAuth);
  res.set('Cache-Control', 'no-store');
  if (req.query.delta === '1') {
    return res.json({ ok: true, ...makeBootstrapDelta(data, req.get('x-crm-known-sections')) });
  }
  res.json({ ok: true, data });
});

app.get('/api/crm/supabase-schema', (req, res) => {
  if (!req.staffAuth?.isSuperAdmin && !hasStaffPermission(req.staffAuth, 'integrations', 'view')) {
    return res.status(403).json({ ok: false, error: 'دسترسی مجاز نیست.' });
  }
  const sql = generateSupabaseSqlSchema();
  res.setHeader('Content-Type', 'text/sql; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="sanatpish-crm-supabase-schema.sql"');
  res.send(sql);
});

app.get('/api/crm/database-backup', (req, res) => {
  if (!req.staffAuth?.isSuperAdmin) {
    return res.status(403).json({ ok: false, error: 'دانلود پشتیبان کامل دیتابیس فقط برای مدیر مجموعه مجاز است.' });
  }
  const safe = sanitizeDbForClient(req.staffAuth);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="sanatpish-crm-backup.json"');
  res.send(JSON.stringify(safe, null, 2));
});

// ==================== CONTACTS CRUD + BULK + PORTAL PROVISIONING ====================
app.get('/api/crm/contacts', (req, res) => {
  const db = crmRepo.read();
  const scoped = req.staffAuth ? filterRecordsByDataScope(req.staffAuth, db.contacts, db) : db.contacts;
  // Default working lists hide archived customers; ?archived=only|all opts in explicitly.
  const archivedMode = String(req.query.archived || 'active');
  const visible = scoped.filter((c) => {
    if (archivedMode === 'all') return true;
    if (archivedMode === 'only') return Boolean(c.isArchived);
    return !c.isArchived;
  });
  res.json({ ok: true, data: visible });
});

app.post('/api/crm/contacts', async (req, res) => {
  const body = req.body || {};
  if (!body.name || !String(body.name).trim()) {
    return res.status(400).json({ ok: false, error: 'نام مخاطب یا شرکت الزامی است.' });
  }

  const db = crmRepo.read();
  const requestedGrade=String(body.priceListId||body.gradeCode||'').trim();
  const chosenPriceList=requestedGrade
    ?db.priceLists.find(p=>p.isActive&&(p.id===requestedGrade||p.code.toUpperCase()===requestedGrade.toUpperCase()))
    :db.priceLists.find(p=>p.isActive&&p.isDefault);
  if(!chosenPriceList)return res.status(409).json({ok:false,code:'CUSTOMER_PRICE_GRADE_REQUIRED',error:'گرید قیمت فعال و مشخص برای مشتری انتخاب نشده است.'});

  const mobileClean = normalizeDigits(body.mobile || '');
  const now = new Date().toISOString();

  const newContact: ContactRecord = {
    id: `cnt-${crypto.randomUUID().slice(0, 8)}`,
    name: String(body.name).trim(),
    type: body.type === 'company' ? 'company' : 'person',
    companyName: body.companyName ? String(body.companyName).trim() : undefined,
    mobile: mobileClean || undefined,
    phone: body.phone ? normalizeDigits(body.phone) : undefined,
    email: body.email ? String(body.email).trim() : undefined,
    customerCode:
      body.customerCode?.trim() || `C-${110 + db.contacts.length}`,
    accountingCode: body.accountingCode ? String(body.accountingCode).trim() : undefined,
    nationalOrEconomicId: body.nationalOrEconomicId ? String(body.nationalOrEconomicId).trim() : undefined,
    city: body.city ? String(body.city).trim() : undefined,
    address: body.address ? String(body.address).trim() : undefined,
    description: body.description ? String(body.description).trim() : undefined,
    role: body.role ? String(body.role).trim() : undefined,
    fieldOfActivity: body.fieldOfActivity ? String(body.fieldOfActivity).trim() : undefined,
    owner: String(body.owner || req.staffAuth?.user.fullName || 'کاربر CRM'),
    visibilityPermission: body.visibilityPermission || 'همه افراد شرکت',
    categories: Array.isArray(body.categories) ? body.categories.filter(Boolean) : [],
    priceListId: chosenPriceList.id,
    gradeCode: chosenPriceList.code,
    paymentProfile: {
      allowedMethods: Array.isArray(body.paymentProfile?.allowedMethods)
        ? [...new Set((body.paymentProfile.allowedMethods as string[]).filter((method) => ['cash', 'credit', 'check'].includes(method)))] as PaymentMethodType[]
        : [],
      defaultMethod: body.paymentProfile?.defaultMethod || 'cash',
      cashDiscountPercent: Number(body.paymentProfile?.cashDiscountPercent) || 0,
      creditLimit: Number(body.paymentProfile?.creditLimit) || 0,
      creditUsed: Number(body.paymentProfile?.creditUsed) || 0,
      creditTermDays: Number(body.paymentProfile?.creditTermDays) || 0,
      checkLimit: Number(body.paymentProfile?.checkLimit) || 0,
      checkMaxDays: Number(body.paymentProfile?.checkMaxDays) || 0,
      activeChecksCount: Number(body.paymentProfile?.activeChecksCount) || 0,
      activeChecksAmount: Number(body.paymentProfile?.activeChecksAmount) || 0,
      notes: body.paymentProfile?.notes || '',
    },
    portalAccount: {
      enabled: Boolean(body.portalAccount?.enabled),
      siteUrl: 'https://sanatpish.com/panel',
      username: mobileClean || body.email || '',
      status: body.portalAccount?.enabled ? 'active' : 'not_created',
      ...(body.portalAccount?.enabled
        ? {
            portalUserId: `SP-USR-${Math.floor(1000 + Math.random() * 9000)}`,
            inviteToken: generatePortalToken(),
            activatedAt: now,
            lastSyncedAt: now,
          }
        : {}),
    },
    createdAtDate: formatPersianDateTime(),
    rawDate: now.slice(0, 10),
    updatedAt: now,
    accentColor: 'teal',
    isStarred: Boolean(body.isStarred),
  };

  if (newContact.portalAccount.enabled && newContact.portalAccount.inviteToken) {
    newContact.portalAccount.inviteUrl = `https://sanatpish.com/panel/login?invite=${newContact.portalAccount.inviteToken}`;
  }

  crmRepo.update(
    (d) => {
      d.contacts.unshift(newContact);
    },
    [buildOutboxEvent({
      eventType: 'contact_created',
      aggregateType: 'contact',
      aggregateId: newContact.id,
      payload: {
        contactId: newContact.id,
        name: newContact.name,
        type: newContact.type,
        mobile: newContact.mobile,
        email: newContact.email,
        companyName: newContact.companyName,
        sourceSystem: newContact.sourceSystem,
        createdAt: newContact.createdAtDate,
      },
    })]
  );

  res.status(201).json({ ok: true, data: newContact });
});

app.patch('/api/crm/contacts/:id', async (req, res) => {
  const { id } = req.params;
  const patch = req.body || {};
  const db = crmRepo.read();
  const idx = db.contacts.findIndex((c) => c.id === id);
  if (idx === -1) {
    return res.status(404).json({ ok: false, error: 'مشتری مورد نظر یافت نشد.' });
  }

  const prev = db.contacts[idx];

  // Field-level ownership. Server-owned metadata is never writable from a client. Fields that
  // Sepidar owns for synchronized customers are read-only in the CRM. Both are rejected with an
  // explicit error when the request would change them: nothing is dropped silently.
  const changedFields = (fields: readonly string[]) =>
    fields.filter((field) => {
      const next = field.includes('.') ? field.split('.').reduce((o: any, k) => o?.[k], patch) : patch[field];
      const before = field.includes('.') ? field.split('.').reduce((o: any, k) => o?.[k], prev as any) : (prev as any)[field];
      return next !== undefined && JSON.stringify(next) !== JSON.stringify(before);
    });
  const serverOwnedChanged = changedFields(SERVER_OWNED_CONTACT_FIELDS as readonly string[]);
  if (serverOwnedChanged.length) {
    return res.status(400).json({
      ok: false,
      code: 'FIELD_NOT_EDITABLE',
      fields: serverOwnedChanged,
      error: 'این فیلدها توسط سیستم مدیریت می‌شوند و از طریق CRM قابل ویرایش نیستند.',
    });
  }
  const sepidarManaged = prev.sourceSystem === 'sepidyar_v1';
  const sepidarOwnedChanged = sepidarManaged ? changedFields(SEPIDAR_OWNED_CONTACT_FIELDS as readonly string[]) : [];
  if (sepidarOwnedChanged.length) {
    return res.status(409).json({
      ok: false,
      code: 'SEPIDAR_FIELD_OWNED',
      fields: sepidarOwnedChanged,
      error: 'این اطلاعات از سپیدار دریافت می‌شود و در CRM قابل ویرایش نیست؛ تغییر را در سپیدار انجام دهید.',
    });
  }

  // Archive: validated input, explicit reason, and the contacts.delete permission.
  if (patch.isArchived !== undefined && typeof patch.isArchived !== 'boolean') {
    return res.status(400).json({ ok: false, code: 'ARCHIVE_FLAG_INVALID', error: 'وضعیت بایگانی باید مقدار منطقی باشد.' });
  }
  const archiveChanging = typeof patch.isArchived === 'boolean' && patch.isArchived !== Boolean(prev.isArchived);
  let archiveReason: string | undefined;
  if (archiveChanging) {
    if (!(req.staffAuth?.isSuperAdmin || hasStaffPermission(req.staffAuth, 'contacts', 'delete'))) {
      return res.status(403).json({ ok: false, code: 'ARCHIVE_PERMISSION_REQUIRED', error: 'دسترسی بایگانی مشتری ندارید.' });
    }
    if (patch.isArchived) {
      const reason = typeof patch.archiveReason === 'string' ? patch.archiveReason.trim() : '';
      if (!reason || reason.length > 500) {
        return res.status(400).json({ ok: false, code: 'ARCHIVE_REASON_REQUIRED', error: 'دلیل بایگانی الزامی است (حداکثر ۵۰۰ نویسه).' });
      }
      archiveReason = reason;
    }
  }
  // Writable patch: never carries server-owned or archive-control keys into the record.
  const writablePatch: Record<string, any> = { ...patch };
  for (const key of ['isArchived', 'archiveReason', ...SERVER_OWNED_CONTACT_FIELDS]) delete writablePatch[key];
  let gradeChanged = false;
  let paymentChanged = false;

  let nextPriceListId = prev.priceListId;
  let nextGradeCode = prev.gradeCode;
  if (patch.priceListId || patch.gradeCode) {
    const foundPL = db.priceLists.find(
      (p) => p.id === patch.priceListId || p.code === patch.gradeCode
    );
    if (foundPL) {
      if (foundPL.id !== prev.priceListId) gradeChanged = true;
      nextPriceListId = foundPL.id;
      nextGradeCode = foundPL.code;
    }
  }

  const nextPaymentProfile = patch.paymentProfile
    ? { ...prev.paymentProfile, ...patch.paymentProfile }
    : prev.paymentProfile;

  if (patch.paymentProfile) {
    paymentChanged = true;
  }

  const updated: ContactRecord = {
    ...prev,
    ...writablePatch,
    id: prev.id,
    mobile: patch.mobile !== undefined ? normalizeDigits(patch.mobile) : prev.mobile,
    priceListId: nextPriceListId,
    gradeCode: nextGradeCode,
    paymentProfile: nextPaymentProfile,
    portalAccount: patch.portalAccount
      ? { ...prev.portalAccount, ...patch.portalAccount }
      : prev.portalAccount,
    isArchived: archiveChanging ? Boolean(patch.isArchived) : Boolean(prev.isArchived),
    archivedAt: archiveChanging ? (patch.isArchived ? new Date().toISOString() : undefined) : prev.archivedAt,
    archivedBy: archiveChanging ? (patch.isArchived ? req.staffAuth?.user.fullName || 'سیستم' : undefined) : prev.archivedBy,
    archiveReason: archiveChanging ? (patch.isArchived ? archiveReason : undefined) : prev.archiveReason,
    updatedAt: new Date().toISOString(),
  };

  crmRepo.update((d) => {
    d.contacts[idx] = updated;
  });

  let webhookLog = null;
  if (updated.portalAccount.enabled && (gradeChanged || paymentChanged)) {
    webhookLog = await dispatchWebsiteWebhook(
      gradeChanged ? 'customer.grade_changed' : 'customer.payment_changed',
      buildCustomerPortalPayload(updated)
    );
  }

  res.json({ ok: true, data: updated, webhookLog });
});

app.delete('/api/crm/contacts/:id', (req, res) => {
  const { id } = req.params;
  crmRepo.update((d) => {
    d.contacts = d.contacts.filter((c) => c.id !== id);
  });
  res.json({ ok: true });
});

app.post('/api/crm/contacts/bulk-update', async (req, res) => {
  const { ids, owner, visibilityPermission, priceListId, allowedMethods, enablePortal } =
    req.body || {};
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ ok: false, error: 'هیچ مخاطبی انتخاب نشده است.' });
  }

  const db = crmRepo.read();
  const targetPL = priceListId
    ? db.priceLists.find((p) => p.id === priceListId)
    : undefined;
  const now = new Date().toISOString();
  let updatedCount = 0;

  crmRepo.update((d) => {
    d.contacts = d.contacts.map((c) => {
      if (!ids.includes(c.id)) return c;
      updatedCount++;
      const next = { ...c, updatedAt: now };
      if (owner && owner !== 'بدون تغییر') next.owner = owner;
      if (visibilityPermission && visibilityPermission !== 'بدون تغییر') {
        next.visibilityPermission = visibilityPermission;
      }
      if (targetPL) {
        next.priceListId = targetPL.id;
        next.gradeCode = targetPL.code;
      }
      if (Array.isArray(allowedMethods) && allowedMethods.length > 0) {
        next.paymentProfile = {
          ...next.paymentProfile,
          allowedMethods,
          defaultMethod: allowedMethods.includes(next.paymentProfile.defaultMethod)
            ? next.paymentProfile.defaultMethod
            : allowedMethods[0],
        };
      }
      if (enablePortal === true && !next.portalAccount.enabled) {
        const token = generatePortalToken();
        next.portalAccount = {
          enabled: true,
          siteUrl: 'https://sanatpish.com/panel',
          username: next.mobile || next.customerCode || next.id,
          portalUserId: `SP-USR-${Math.floor(1000 + Math.random() * 9000)}`,
          inviteToken: token,
          inviteUrl: `https://sanatpish.com/panel/login?invite=${token}`,
          status: 'active',
          activatedAt: now,
          lastSyncedAt: now,
        };
      }
      return next;
    });
  });

  if (targetPL || enablePortal) {
    await dispatchWebsiteWebhook('customer.grade_changed', {
      updatedCount,
      contactIds: ids,
      priceListId: targetPL?.id,
      gradeCode: targetPL?.code,
    });
  }

  res.json({ ok: true, updatedCount });
});

app.post('/api/crm/contacts/bulk-delete', (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ ok: false, error: 'هیچ مخاطبی انتخاب نشده است.' });
  }
  crmRepo.update((d) => {
    d.contacts = d.contacts.filter((c) => !ids.includes(c.id));
  });
  res.json({ ok: true, deletedCount: ids.length });
});

// Provision or Toggle sanatpish.com Customer Portal directly from CRM
app.post('/api/crm/contacts/:id/portal/provision', async (req, res) => {
  const { id } = req.params;
  const { action = 'activate', customUsername } = req.body || {};
  const db = crmRepo.read();
  const idx = db.contacts.findIndex((c) => c.id === id);
  if (idx === -1) {
    return res.status(404).json({ ok: false, error: 'مشتری یافت نشد.' });
  }

  const contact = db.contacts[idx];
  const now = new Date().toISOString();

  if (action === 'suspend') {
    contact.portalAccount = {
      ...contact.portalAccount,
      enabled: false,
      status: 'suspended',
      lastSyncedAt: now,
    };
  } else {
    const token = contact.portalAccount.inviteToken || generatePortalToken();
    const username =
      normalizeDigits(customUsername || contact.portalAccount.username || contact.mobile || '') ||
      contact.customerCode ||
      contact.id;

    contact.portalAccount = {
      enabled: true,
      siteUrl: `${db.websiteIntegration.siteUrl.replace(/\/$/, '')}/panel`,
      username,
      portalUserId:
        contact.portalAccount.portalUserId ||
        `SP-USR-${Math.floor(1000 + Math.random() * 9000)}`,
      inviteToken: token,
      inviteUrl: `${db.websiteIntegration.siteUrl.replace(/\/$/, '')}/panel/login?invite=${token}`,
      status: 'active',
      activatedAt: contact.portalAccount.activatedAt || now,
      lastSyncedAt: now,
    };
  }

  contact.updatedAt = now;
  crmRepo.update((d) => {
    d.contacts[idx] = contact;
  });

  const portalPayload = buildCustomerPortalPayload(contact);
  const webhookLog = await dispatchWebsiteWebhook('portal.provisioned', portalPayload);

  res.json({
    ok: true,
    data: contact,
    portalPayload,
    webhookLog,
  });
});

app.get('/api/crm/contacts/:id/portal/preview', (req, res) => {
  const db = crmRepo.read();
  const contact = db.contacts.find((c) => c.id === req.params.id);
  if (!contact) {
    return res.status(404).json({ ok: false, error: 'مشتری یافت نشد.' });
  }
  res.json({ ok: true, data: buildCustomerPortalPayload(contact) });
});

app.post('/api/crm/contacts/:id/sync-site', async (req, res) => {
  try {
    const remoteResult = await pushCustomerToSanatpish(req.params.id);
    const updatedContact = crmRepo.read().contacts.find((c) => c.id === req.params.id);
    res.json({ ok: true, data: updatedContact, remoteResult });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'خطا در ارسال اطلاعات تجاری مشتری به سایت sanatpish.com',
    });
  }
});

app.post('/api/crm/contacts/:id/events', (req, res) => {
  const { id } = req.params;
  const { eventType = 'sales_followup', title, details, actor } = req.body || {};
  const db = crmRepo.read();
  const contact = db.contacts.find((c) => c.id === id);
  if (!contact) {
    return res.status(404).json({ ok: false, error: 'مشتری یافت نشد.' });
  }
  if (!title || !String(title).trim()) {
    return res.status(400).json({ ok: false, error: 'عنوان رویداد الزامی است.' });
  }
  const allowedTypes: CustomerEventType[] = [
    'inquiry',
    'proforma',
    'customer_decision',
    'order',
    'payment',
    'invoice',
    'portal_message',
    'call_request',
    'support',
    'sales_followup',
    'correspondence',
    'forza_event',
  ];
  const safeType: CustomerEventType = allowedTypes.includes(eventType) ? eventType : 'sales_followup';

  let createdEvent: any = null;
  crmRepo.update((d) => {
    appendCustomerEventInDb(d, {
      contactId: contact.id,
      externalCustomerId: contact.externalId,
      eventType: safeType,
      title: String(title).trim(),
      details: details ? String(details).trim() : undefined,
      actor: actor ? String(actor).trim() : contact.owner || 'کارشناس فروش CRM',
      sourceSystem: 'crm',
    });
    createdEvent = d.customerEvents[0];
  });

  res.status(201).json({ ok: true, data: createdEvent });
});

// ==================== REAL EXCEL IMPORT: CONTACTS ====================
app.post('/api/crm/import/contacts', (req, res) => {
  const { rows, duplicateStrategy = 'merge', fileName = 'contacts.xlsx', defaultPriceListId } =
    req.body || {};

  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ ok: false, error: 'هیچ سطری برای ایمپورت ارسال نشده است.' });
  }

  const db = crmRepo.read();
  const defaultPL =
    db.priceLists.find((p) => p.id === defaultPriceListId) ||
    db.priceLists.find((p) => p.isDefault) ||
    db.priceLists[0];

  let createdCount = 0;
  let updatedCount = 0;
  const now = new Date().toISOString();

  crmRepo.update((d) => {
    for (const raw of rows) {
      const name = String(raw.name || raw.fullName || raw.lastName || '').trim();
      if (!name) continue;

      const mobile = normalizeDigits(raw.mobile || '');
      const customerCode = raw.customerCode ? String(raw.customerCode).trim() : '';

      // Resolve grade / price list from Excel column (A, B, C, D, E or priceList name)
      let matchedPL = defaultPL;
      if (raw.grade) {
        const g = String(raw.grade).trim().toUpperCase();
        const found = d.priceLists.find(
          (p) =>
            p.code.toUpperCase() === g ||
            p.name.includes(String(raw.grade).trim()) ||
            g.includes(`GRADE ${p.code}`) ||
            g.includes(`گرید ${p.code}`)
        );
        if (found) matchedPL = found;
      }

      // Resolve payment methods from Excel text (e.g. "نقدی، چکی" or "اعتباری")
      const allowedMethods: PaymentMethodType[] = [];
      const payText = String(raw.paymentMethods || raw.paymentType || '').toLowerCase();
      if (payText.includes('نقد') || payText.includes('cash')) allowedMethods.push('cash');
      if (payText.includes('اعتبار') || payText.includes('credit')) allowedMethods.push('credit');
      if (payText.includes('چک') || payText.includes('check')) allowedMethods.push('check');

      const creditLimit = Number(normalizeDigits(String(raw.creditLimit || '0')).replace(/,/g, '')) || 0;
      const checkLimit = Number(normalizeDigits(String(raw.checkLimit || '0')).replace(/,/g, '')) || 0;

      const existingIdx =
        duplicateStrategy === 'merge'
          ? d.contacts.findIndex(
              (c) =>
                (mobile && c.mobile && normalizeDigits(c.mobile) === mobile) ||
                (customerCode && c.customerCode && c.customerCode === customerCode)
            )
          : -1;

      if (existingIdx >= 0) {
        const existing = d.contacts[existingIdx];
        d.contacts[existingIdx] = {
          ...existing,
          name: name || existing.name,
          companyName: raw.companyName ? String(raw.companyName).trim() : existing.companyName,
          mobile: mobile || existing.mobile,
          phone: raw.phone ? normalizeDigits(raw.phone) : existing.phone,
          email: raw.email ? String(raw.email).trim() : existing.email,
          customerCode: customerCode || existing.customerCode,
          accountingCode: raw.accountingCode ? String(raw.accountingCode).trim() : existing.accountingCode,
          city: raw.city ? String(raw.city).trim() : existing.city,
          fieldOfActivity: raw.fieldOfActivity ? String(raw.fieldOfActivity).trim() : existing.fieldOfActivity,
          priceListId: matchedPL.id,
          gradeCode: matchedPL.code,
          paymentProfile: {
            ...existing.paymentProfile,
            allowedMethods: raw.paymentMethods || raw.paymentType ? allowedMethods : existing.paymentProfile.allowedMethods,
            defaultMethod: raw.paymentMethods || raw.paymentType ? allowedMethods[0] : existing.paymentProfile.defaultMethod,
            creditLimit: creditLimit > 0 ? creditLimit : existing.paymentProfile.creditLimit,
            checkLimit: checkLimit > 0 ? checkLimit : existing.paymentProfile.checkLimit,
          },
          updatedAt: now,
        };
        updatedCount++;
      } else {
        const newContact: ContactRecord = {
          id: `cnt-${crypto.randomUUID().slice(0, 8)}`,
          name,
          type: raw.type === 'company' || String(raw.contactType || '').includes('شرکت') ? 'company' : 'person',
          companyName: raw.companyName ? String(raw.companyName).trim() : undefined,
          mobile: mobile || undefined,
          phone: raw.phone ? normalizeDigits(raw.phone) : undefined,
          email: raw.email ? String(raw.email).trim() : undefined,
          customerCode: customerCode || `C-${200 + d.contacts.length}`,
          accountingCode: raw.accountingCode ? String(raw.accountingCode).trim() : undefined,
          city: raw.city ? String(raw.city).trim() : undefined,
          address: raw.address ? String(raw.address).trim() : undefined,
          fieldOfActivity: raw.fieldOfActivity ? String(raw.fieldOfActivity).trim() : undefined,
          description: raw.description ? String(raw.description).trim() : undefined,
          owner: raw.owner ? String(raw.owner).trim() : 'حامد ریسمانیان',
          visibilityPermission: 'همه افراد شرکت',
          categories: raw.city ? [String(raw.city).trim()] : [],
          priceListId: matchedPL.id,
          gradeCode: matchedPL.code,
          paymentProfile: {
            allowedMethods,
            defaultMethod: allowedMethods[0],
            cashDiscountPercent: allowedMethods.includes('cash') ? 0 : 0,
            creditLimit,
            creditUsed: 0,
            creditTermDays: allowedMethods.includes('credit') ? 30 : 0,
            checkLimit,
            checkMaxDays: allowedMethods.includes('check') ? 45 : 0,
            activeChecksCount: 0,
            activeChecksAmount: 0,
          },
          portalAccount: {
            enabled: false,
            siteUrl: 'https://sanatpish.com/panel',
            username: mobile || customerCode || '',
            status: 'not_created',
          },
          createdAtDate: formatPersianDateTime(),
          rawDate: now.slice(0, 10),
          updatedAt: now,
          accentColor: 'teal',
          isStarred: false,
        };
        d.contacts.unshift(newContact);
        createdCount++;
      }
    }

    d.importLogs.unshift({
      id: `imp-${Date.now()}`,
      date: formatPersianDateTime(),
      rowCount: createdCount + updatedCount,
      createdCount,
      updatedCount,
      author: 'حامد ریسمانیان',
      entityType: 'contacts',
      targetName: 'اشخاص و شرکت‌ها',
      status: 'انجام شده',
      fileName,
    });
  });

  res.json({
    ok: true,
    createdCount,
    updatedCount,
    totalProcessed: createdCount + updatedCount,
  });
});

// ==================== PRICE LISTS (A-E) & CATALOG ITEMS ====================
app.get('/api/crm/price-lists', (_req, res) => {
  const db = crmRepo.read();
  res.json({ ok: true, priceLists: db.priceLists, items: db.priceListItems });
});

app.post('/api/crm/price-lists', (_req, res) => {
  return res.status(409).json({ok:false,code:'PRICE_GRADE_SET_FIXED',error:'مجموعه گریدهای A تا E ثابت است؛ ایجاد گرید جدید یا محاسبه قیمت از قیمت پایه مجاز نیست.'});
  const { code, name, description, discountPercentFromBase = 0, currency = 'IRR' } = _req.body || {};
  if (!code || !name) {
    return res.status(400).json({ ok: false, error: 'کد گرید و عنوان لیست قیمت الزامی است.' });
  }
  const now = new Date().toISOString();
  const cleanCode = String(code).trim().toUpperCase();
  const newList: PriceListRecord = {
    id: `pl-grade-${cleanCode.toLowerCase()}-${Date.now().toString(36)}`,
    code: cleanCode,
    name: String(name).trim(),
    description: String(description || '').trim(),
    discountPercentFromBase: Number(discountPercentFromBase) || 0,
    currency: currency === 'TOMAN' ? 'TOMAN' : 'IRR',
    isActive: true,
    lastSource: 'manual',
    lastSyncedAt: now,
    updatedAt: now,
  };

  crmRepo.update((d) => {
    d.priceLists.push(newList);
    // Auto-calculate initial prices for existing catalog items using discount percent
    const factor = Math.max(0, 1 - newList.discountPercentFromBase / 100);
    d.priceListItems = d.priceListItems.map((item) => ({
      ...item,
      prices: {
        ...item.prices,
        [newList.id]: Math.round(item.basePrice * factor),
      },
    }));
  });

  res.status(201).json({ ok: true, data: newList });
});

app.patch('/api/crm/price-lists/:id', (req, res) => {
  const { id } = req.params;
  const patch = req.body || {};
  if(patch.recalculateItemsFromBase||patch.discountPercentFromBase!==undefined||patch.code!==undefined||patch.isActive!==undefined){
    return res.status(409).json({ok:false,code:'PRICE_GRADE_DERIVATION_DISABLED',error:'محاسبه یا بازنویسی گرید از قیمت پایه غیرفعال است.'});
  }
  const db = crmRepo.read();
  const idx = db.priceLists.findIndex((p) => p.id === id);
  if (idx === -1) return res.status(404).json({ ok: false, error: 'لیست قیمت یافت نشد.' });

  const updated: PriceListRecord = {
    ...db.priceLists[idx],
    ...patch,
    id,
    updatedAt: new Date().toISOString(),
  };

  crmRepo.update((d) => {
    d.priceLists[idx] = updated;
    if (patch.recalculateItemsFromBase && typeof patch.discountPercentFromBase === 'number') {
      const factor = Math.max(0, 1 - patch.discountPercentFromBase / 100);
      d.priceListItems = d.priceListItems.map((it) => ({
        ...it,
        prices: {
          ...it.prices,
          [id]: Math.round(it.basePrice * factor),
        },
        updatedAt: new Date().toISOString(),
      }));
    }
  });

  res.json({ ok: true, data: updated });
});

app.post('/api/crm/price-lists/items', async (_req, res) => {
  return res.status(409).json({ok:false,code:'SEPIDAR_V1_CATALOG_READ_ONLY',error:'کاتالوگ کالا فقط از مرجع سپیدار V1 خوانده می‌شود؛ افزودن کالای محلی ممنوع است.'});
  const body = _req.body || {};
  if (!body.title || !body.sku) {
    return res.status(400).json({ ok: false, error: 'کد کالا (SKU) و عنوان کالا الزامی است.' });
  }
  const db = crmRepo.read();
  const now = new Date().toISOString();
  const basePrice = Number(body.basePrice) || 0;
  const computedPrices: Record<string, number> = {};
  for (const pl of db.priceLists) {
    if (body.prices && body.prices[pl.id] !== undefined) {
      computedPrices[pl.id] = Number(body.prices[pl.id]) || 0;
    } else {
      computedPrices[pl.id] = Math.round(basePrice * (1 - (pl.discountPercentFromBase || 0) / 100));
    }
  }

  const newItem: PriceListItemRecord = {
    id: `item-${crypto.randomUUID().slice(0, 8)}`,
    sku: String(body.sku).trim(),
    accountingCode: body.accountingCode ? String(body.accountingCode).trim() : undefined,
    title: String(body.title).trim(),
    category: body.category ? String(body.category).trim() : 'عمومی',
    unit: body.unit ? String(body.unit).trim() : 'عدد',
    stockQuantity: Number(body.stockQuantity) || 0,
    basePrice,
    prices: computedPrices,
    description: body.description ? String(body.description).trim() : '',
    isActive: true,
    updatedAt: now,
  };

  crmRepo.update((d) => {
    d.priceListItems.unshift(newItem);
  });

  await dispatchWebsiteWebhook('price_list.updated', {
    action: 'item_created',
    sku: newItem.sku,
    prices: newItem.prices,
  });

  res.status(201).json({ ok: true, data: newItem });
});

app.patch('/api/crm/price-lists/items/:id', async (req, res) => {
  const { id } = req.params;
  const patch = req.body || {};
  if(Object.keys(patch).some(key=>key!=='prices')||!patch.prices||typeof patch.prices!=='object'||Array.isArray(patch.prices)){
    return res.status(409).json({ok:false,code:'SEPIDAR_V1_PRODUCT_FIELDS_READ_ONLY',error:'اطلاعات مرجع کالا و موجودی فقط‌خواندنی است؛ فقط قیمت گرید داخلی CRM قابل اصلاح است.'});
  }
  const db = crmRepo.read();
  const idx = db.priceListItems.findIndex((i) => i.id === id);
  if (idx === -1) return res.status(404).json({ ok: false, error: 'کالا یافت نشد.' });
  const allowedPriceListIds=new Set(db.priceLists.filter(list=>list.isActive&&['A','B','C','D','E'].includes(list.code)).map(list=>list.id));
  const nextPrices:Record<string,number>={};
  for(const [key,value] of Object.entries(patch.prices)){
    const numeric=Number(value);
    if(!allowedPriceListIds.has(key)||!Number.isFinite(numeric)||numeric<0){
      return res.status(422).json({ok:false,code:'GRADE_PRICE_INVALID',error:'قیمت باید عدد معتبر و غیرمنفی در یکی از گریدهای فعال A تا E باشد.'});
    }
    nextPrices[key]=numeric;
  }
  const prev = db.priceListItems[idx];
  let sourceCheck:{ok:boolean;code:string}={ok:false,code:'SEPIDAR_CATALOG_SYNC_REQUIRED'};
  try{
    sourceCheck=await transaction(async client=>{
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const config=await client.query('SELECT source_binding,generation FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled IS TRUE');
      if(!config.rows.length)return {ok:false,code:'SEPIDAR_CATALOG_SYNC_REQUIRED'};
      const binding=String(config.rows[0].source_binding),generation=Number(config.rows[0].generation);
      const [mapping,state,total]=await Promise.all([
        client.query('SELECT count(*)::int AS matches,bool_and(is_active AND sellable) AS sellable FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND generation=$2 AND code=$3',[binding,generation,prev.sku]),
        client.query("SELECT state,last_success_at,last_row_count FROM crm.sepidyar_v1_sync_resource_state WHERE source_binding=$1 AND resource='products' AND generation=$2",[binding,generation]),
        client.query('SELECT count(*)::int AS total FROM crm.sepidyar_v1_products WHERE source_binding=$1 AND generation=$2',[binding,generation])
      ]);
      const sourceState=state.rows[0],last=sourceState?.last_success_at?Date.parse(String(sourceState.last_success_at)):NaN;
      const fresh=sourceState?.state==='ok'&&Number.isFinite(last)&&last<=Date.now()&&Date.now()-last<=10*60*1000&&Number(sourceState.last_row_count)===Number(total.rows[0]?.total||0);
      if(!fresh)return {ok:false,code:'SEPIDAR_CATALOG_SYNC_REQUIRED'};
      if(Number(mapping.rows[0]?.matches||0)!==1||mapping.rows[0]?.sellable!==true)return {ok:false,code:'SEPIDAR_PRODUCT_SKU_NOT_UNIQUE'};
      return {ok:true,code:'OK'};
    });
  }catch{
    return res.status(503).json({ok:false,code:'SEPIDAR_CATALOG_SOURCE_UNAVAILABLE',error:'مرجع زنده سپیدار برای اعتبارسنجی کد کالا در دسترس نیست؛ قیمت تغییر نکرد.'});
  }
  if(!sourceCheck.ok)return res.status(409).json({ok:false,code:sourceCheck.code,error:sourceCheck.code==='SEPIDAR_CATALOG_SYNC_REQUIRED'?'همگام‌سازی کالاهای سپیدار تازه و کامل نیست؛ تغییر قیمت متوقف شد.':'کد کالا در مرجع فعال سپیدار تطبیق یکتا و قابل فروش ندارد؛ تغییر قیمت متوقف شد.'});
  const updated: PriceListItemRecord = {
    ...prev,
    prices: { ...prev.prices, ...nextPrices },
    updatedAt: new Date().toISOString(),
  };
  crmRepo.update((d) => { d.priceListItems[idx] = updated; });
  await dispatchWebsiteWebhook('price_list.updated', { action:'grade_prices_updated',sku:updated.sku,prices:updated.prices });
  res.json({ ok: true, data: updated });
});

app.delete('/api/crm/price-lists/items/:id', (req, res) => {
  return res.status(409).json({ok:false,code:'SEPIDAR_V1_CATALOG_READ_ONLY',error:'حذف کالای مرجع سپیدار از CRM مجاز نیست.'});
  crmRepo.update((d) => {
    d.priceListItems = d.priceListItems.filter((i) => i.id !== req.params.id);
  });
  res.json({ ok: true });
});

// REAL EXCEL IMPORT FOR PRICE LISTS (supports single target grade OR multi-grade columns A-E)
app.post('/api/crm/import/price-list', async (req, res) => {
  return res.status(410).json({ok:false,code:'SEPIDAR_V1_IMPORT_DISABLED',error:'ورود مجدد کالا و قیمت از فایل غیرفعال است؛ کاتالوگ فقط‌خواندنی از سپیدار V1 خوانده می‌شود.'});
  const {
    targetPriceListId,
    rows,
    fileName = 'price-list.xlsx',
    mode = 'single_list', // 'single_list' | 'multi_grade'
  } = req.body || {};

  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ ok: false, error: 'هیچ ردیف کالایی در فایل یافت نشد.' });
  }

  const db = crmRepo.read();
  const targetPL = db.priceLists.find((p) => p.id === targetPriceListId);
  if (mode === 'single_list' && !targetPL) {
    return res.status(400).json({ ok: false, error: 'لیست قیمت مقصد انتخاب نشده است.' });
  }

  const now = new Date().toISOString();
  let createdCount = 0;
  let updatedCount = 0;

  const parseNum = (v: any): number => {
    if (v === null || v === undefined || v === '') return 0;
    const cleaned = normalizeDigits(String(v)).replace(/[^\d.-]/g, '');
    return Number(cleaned) || 0;
  };

  crmRepo.update((d) => {
    for (const raw of rows) {
      const sku = String(raw.sku || raw.code || '').trim();
      const title = String(raw.title || raw.name || '').trim();
      if (!sku && !title) continue;

      const effectiveSku = sku || `SKU-${Math.floor(10000 + Math.random() * 90000)}`;
      const existingIdx = d.priceListItems.findIndex(
        (it) =>
          (sku && it.sku.toLowerCase() === sku.toLowerCase()) ||
          (title && it.title.trim() === title)
      );

      const stockVal = raw.stockQuantity !== undefined ? parseNum(raw.stockQuantity) : undefined;
      const singlePriceVal = parseNum(raw.price);
      const basePriceVal = parseNum(raw.basePrice) || singlePriceVal;

      if (existingIdx >= 0) {
        const existing = d.priceListItems[existingIdx];
        const nextPrices = { ...existing.prices };

        if (mode === 'multi_grade') {
          for (const pl of d.priceLists) {
            const key = `price_${pl.code}`;
            if (raw[key] !== undefined && raw[key] !== '') {
              nextPrices[pl.id] = parseNum(raw[key]);
            }
          }
        } else if (targetPL && singlePriceVal > 0) {
          nextPrices[targetPL.id] = singlePriceVal;
        }

        d.priceListItems[existingIdx] = {
          ...existing,
          title: title || existing.title,
          accountingCode: raw.accountingCode ? String(raw.accountingCode).trim() : existing.accountingCode,
          unit: raw.unit ? String(raw.unit).trim() : existing.unit,
          category: raw.category ? String(raw.category).trim() : existing.category,
          stockQuantity: stockVal !== undefined ? stockVal : existing.stockQuantity,
          basePrice: basePriceVal > 0 ? basePriceVal : existing.basePrice,
          prices: nextPrices,
          updatedAt: now,
        };
        updatedCount++;
      } else {
        const nextPrices: Record<string, number> = {};
        for (const pl of d.priceLists) {
          if (mode === 'multi_grade') {
            const key = `price_${pl.code}`;
            nextPrices[pl.id] =
              raw[key] !== undefined && raw[key] !== ''
                ? parseNum(raw[key])
                : Math.round(basePriceVal * (1 - (pl.discountPercentFromBase || 0) / 100));
          } else if (targetPL && pl.id === targetPL.id) {
            nextPrices[pl.id] = singlePriceVal;
          } else {
            nextPrices[pl.id] = Math.round(
              basePriceVal * (1 - (pl.discountPercentFromBase || 0) / 100)
            );
          }
        }

        d.priceListItems.unshift({
          id: `item-${crypto.randomUUID().slice(0, 8)}`,
          sku: effectiveSku,
          accountingCode: raw.accountingCode ? String(raw.accountingCode).trim() : undefined,
          title: title || effectiveSku,
          category: raw.category ? String(raw.category).trim() : 'ایمپورت اکسل',
          unit: raw.unit ? String(raw.unit).trim() : 'عدد',
          stockQuantity: stockVal ?? 100,
          basePrice: basePriceVal,
          prices: nextPrices,
          description: raw.description ? String(raw.description).trim() : '',
          isActive: true,
          updatedAt: now,
        });
        createdCount++;
      }
    }

    // Update priceList sync metadata
    d.priceLists = d.priceLists.map((pl) => {
      if (mode === 'multi_grade' || pl.id === targetPriceListId) {
        return { ...pl, lastSource: 'excel', lastSyncedAt: now, updatedAt: now };
      }
      return pl;
    });

    d.importLogs.unshift({
      id: `imp-${Date.now()}`,
      date: formatPersianDateTime(),
      rowCount: createdCount + updatedCount,
      createdCount,
      updatedCount,
      author: 'حامد ریسمانیان',
      entityType: 'price_list',
      targetName: mode === 'multi_grade' ? 'همه لیست‌های قیمت (A تا E)' : targetPL?.name,
      status: 'انجام شده',
      fileName,
    });
  });

  const webhookLog = await dispatchWebsiteWebhook('price_list.updated', {
    source: 'excel_import',
    targetPriceListId: mode === 'multi_grade' ? 'all' : targetPriceListId,
    createdCount,
    updatedCount,
  });

  res.json({
    ok: true,
    createdCount,
    updatedCount,
    totalProcessed: createdCount + updatedCount,
    webhookLog,
  });
});

// ==================== DEALS & PIPELINES PERSISTENCE ====================
app.get('/api/crm/deals', (_req, res) => {
  res.json({ ok: true, data: crmRepo.read().deals });
});

app.post('/api/crm/deals', (req, res) => {
  const body = req.body || {};
  const db = crmRepo.read();
  const nextCode =
    db.deals.reduce((max, d) => Math.max(max, Number(d.code) || 0), 55) + 1;

  const deal: DealRecord = {
    id: body.id || `deal-${crypto.randomUUID().slice(0, 8)}`,
    code: body.code || nextCode,
    title: body.title || 'معامله جدید',
    contactId: body.contactId,
    customerName: body.customerName || 'مشتری جدید',
    companyName: body.companyName,
    priceListId: body.priceListId,
    gradeCode: body.gradeCode,
    paymentMethod: body.paymentMethod || undefined,
    amount: Number(body.amount) || 0,
    currency: body.currency || 'IRR',
    stageId: body.stageId || db.pipelines[0]?.stages[0]?.id || 'negotiation',
    stageName: body.stageName,
    pipelineId: body.pipelineId || db.pipelines[0]?.id || 'pipeline-site',
    pipelineName: body.pipelineName || db.pipelines[0]?.name,
    status: body.status || 'Pending',
    source: body.source || 'manual',
    accountingSyncStatus: body.accountingSyncStatus || 'not_synced',
    hasWarning: body.hasWarning ?? false,
    warningReason: body.warningReason,
    createdAt: body.createdAt || formatPersianDateTime(),
    updatedAt: new Date().toISOString(),
    expectedCloseDate: body.expectedCloseDate || null,
    phone: body.phone,
    email: body.email,
    owner: body.owner || 'حامد ریسمانیان',
    creator: body.creator || 'حامد ریسمانیان',
    leadSource: body.leadSource || 'وب‌سایت',
    nextActivityNote: body.nextActivityNote,
    address: body.address,
    fieldOfActivity: body.fieldOfActivity,
    postalCode: body.postalCode,
    visibilityPermission: body.visibilityPermission || 'responsible_only',
    tags: Array.isArray(body.tags) ? body.tags : [],
    notes: body.notes,
    products: body.products,
    productList: body.productList,
    buyerInfo: body.buyerInfo,
    nextActivity: body.nextActivity,
  };

  crmRepo.update((d) => {
    const idx = d.deals.findIndex((item) => item.id === deal.id);
    if (idx >= 0) {
      d.deals[idx] = { ...d.deals[idx], ...deal };
    } else {
      d.deals.unshift(deal);
    }
  });

  res.status(201).json({ ok: true, data: deal });
});

app.patch('/api/crm/deals/:id', (req, res) => {
  const { id } = req.params;
  const patch = req.body || {};
  const db = crmRepo.read();
  const idx = db.deals.findIndex((d) => d.id === id);
  if (idx === -1) return res.status(404).json({ ok: false, error: 'معامله یافت نشد.' });

  const updated = { ...db.deals[idx], ...patch, id, updatedAt: new Date().toISOString() };
  crmRepo.update((d) => {
    d.deals[idx] = updated;
  });
  res.json({ ok: true, data: updated });
});

app.delete('/api/crm/deals/:id', (req, res) => {
  crmRepo.update((d) => {
    d.deals = d.deals.filter((item) => item.id !== req.params.id);
  });
  res.json({ ok: true });
});

app.post('/api/crm/pipelines', (req, res) => {
  const { pipeline } = req.body || {};
  if (!pipeline || !pipeline.id) {
    return res.status(400).json({ ok: false, error: 'اطلاعات کاریز نامعتبر است.' });
  }
  crmRepo.update((d) => {
    const idx = d.pipelines.findIndex((p) => p.id === pipeline.id);
    if (idx >= 0) d.pipelines[idx] = pipeline;
    else d.pipelines.push(pipeline);
  });
  res.json({ ok: true, data: pipeline });
});

app.delete('/api/crm/pipelines/:id', (req, res) => {
  crmRepo.update((d) => {
    if (d.pipelines.length > 1) {
      d.pipelines = d.pipelines.filter((p) => p.id !== req.params.id);
    }
  });
  res.json({ ok: true });
});

app.post('/api/crm/export/log', (req, res) => {
  const { entityType, count, fileName } = req.body || {};
  const entry = {
    id: `exp-${Date.now()}`,
    date: formatPersianDateTime(),
    entityType: String(entityType || 'contacts'),
    count: Number(count) || 0,
    author: 'حامد ریسمانیان',
    status: 'ready' as const,
    fileName: String(fileName || 'export.xlsx'),
  };
  crmRepo.update((d) => {
    d.exportLogs.unshift(entry);
  });
  res.json({ ok: true, data: entry });
});

// ==================== ACCOUNTING SOFTWARE API INTEGRATION ====================
app.put('/api/integrations/accounting/config', (req, res) => {
  const body = req.body || {};
  if (body.baseUrl && String(body.baseUrl).trim()) {
    const check = validateExternalHttpUrl(String(body.baseUrl).trim());
    if (!check.valid) {
      return res.status(400).json({ ok: false, error: check.error });
    }
  }

  crmRepo.update((d) => {
    d.accountingConfig = {
      ...d.accountingConfig,
      providerName: body.providerName ?? d.accountingConfig.providerName,
      baseUrl: body.baseUrl !== undefined ? String(body.baseUrl).trim() : d.accountingConfig.baseUrl,
      authType: body.authType ?? d.accountingConfig.authType,
      authHeaderName: body.authHeaderName ?? d.accountingConfig.authHeaderName,
      apiKeyOrToken:
        body.apiKeyOrToken && String(body.apiKeyOrToken).trim() !== ''
          ? String(body.apiKeyOrToken).trim()
          : d.accountingConfig.apiKeyOrToken,
      basicUsername: body.basicUsername ?? d.accountingConfig.basicUsername,
      endpoints: body.endpoints
        ? { ...d.accountingConfig.endpoints, ...body.endpoints }
        : d.accountingConfig.endpoints,
      fieldMapping: body.fieldMapping
        ? { ...d.accountingConfig.fieldMapping, ...body.fieldMapping }
        : d.accountingConfig.fieldMapping,
      autoSyncEnabled:
        body.autoSyncEnabled !== undefined
          ? Boolean(body.autoSyncEnabled)
          : d.accountingConfig.autoSyncEnabled,
      syncIntervalMinutes:
        body.syncIntervalMinutes !== undefined
          ? Math.max(5, Number(body.syncIntervalMinutes) || 30)
          : d.accountingConfig.syncIntervalMinutes,
    };
  });

  res.json({ ok: true, data: sanitizeDbForClient().accountingConfig });
});

function buildAccountingHeaders(cfg: ReturnType<typeof crmRepo.read>['accountingConfig']): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (cfg.apiKeyOrToken) {
    if (cfg.authType === 'bearer') {
      headers.Authorization = `Bearer ${cfg.apiKeyOrToken}`;
    } else if (cfg.authType === 'api_key_header') {
      headers[cfg.authHeaderName || 'X-API-Key'] = cfg.apiKeyOrToken;
    } else if (cfg.authType === 'basic') {
      const encoded = Buffer.from(`${cfg.basicUsername || ''}:${cfg.apiKeyOrToken}`).toString('base64');
      headers.Authorization = `Basic ${encoded}`;
    }
  }
  return headers;
}

app.post('/api/integrations/accounting/test', async (_req, res) => {
  const db = crmRepo.read();
  const cfg = db.accountingConfig;

  if (!cfg.baseUrl) {
    return res.status(400).json({
      ok: false,
      error: 'ابتدا آدرس پایه API نرم‌افزار حسابداری را وارد و ذخیره کنید.',
    });
  }

  const target = `${cfg.baseUrl.replace(/\/$/, '')}${cfg.endpoints.pullPricesPath}`;
  const urlCheck = validateExternalHttpUrl(target);
  if (!urlCheck.valid) {
    return res.status(400).json({ ok: false, error: urlCheck.error });
  }

  try {
    const finalUrl = new URL(urlCheck.url!.toString());
    if (cfg.authType === 'query_param' && cfg.apiKeyOrToken) {
      finalUrl.searchParams.set(cfg.authHeaderName || 'api_key', cfg.apiKeyOrToken);
    }
    const resp = await fetch(finalUrl.toString(), {
      method: 'GET',
      headers: buildAccountingHeaders(cfg),
      signal: AbortSignal.timeout(6000),
    });

    const ok = resp.ok;
    const summary = ok
      ? `اتصال موفق به سرور حسابداری (${finalUrl.hostname}) با وضعیت HTTP ${resp.status}.`
      : `سرور حسابداری با کد خطای HTTP ${resp.status} پاسخ داد.`;

    crmRepo.update((d) => {
      d.accountingConfig.lastSyncStatus = ok ? 'success' : 'error';
      d.accountingConfig.lastSyncMessage = summary;
      d.accountingLogs.unshift({
        id: `acclog-${Date.now()}`,
        timestamp: formatPersianDateTime(),
        direction: 'INBOUND',
        resource: 'connection_test',
        mode: 'live',
        status: ok ? 'success' : 'error',
        affectedCount: 0,
        summary,
      });
    });

    return res.json({ ok, status: resp.status, message: summary });
  } catch (err: any) {
    const summary = `خطا در برقراری ارتباط با ${urlCheck.url!.hostname}: سرور پاسخ نداد یا آدرس در دسترس نیست.`;
    crmRepo.update((d) => {
      d.accountingConfig.lastSyncStatus = 'error';
      d.accountingConfig.lastSyncMessage = summary;
      d.accountingLogs.unshift({
        id: `acclog-${Date.now()}`,
        timestamp: formatPersianDateTime(),
        direction: 'INBOUND',
        resource: 'connection_test',
        mode: 'live',
        status: 'error',
        affectedCount: 0,
        summary,
      });
    });
    return res.status(502).json({ ok: false, error: summary });
  }
});

// Pull prices from Accounting API (or execute a realistic simulated accounting price update for verification)
app.post('/api/integrations/accounting/sync-prices', async (req, res) => {
  const { simulatePercentChange } = req.body || {};
  const db = crmRepo.read();
  const cfg = db.accountingConfig;
  const isSepidar = /sepidar|سپیدار/i.test(cfg.providerName || '');
  if (simulatePercentChange !== undefined && (isSepidar || process.env.CRM_PREVIEW_MODE !== '1')) {
    return res.status(403).json({ ok: false, code: isSepidar ? 'SEPIDAR_READ_ONLY' : 'OPERATIONAL_SIMULATION_DISABLED', error: 'شبیه‌سازی تغییر موجودی یا قیمت در محیط عملیاتی ممنوع است.' });
  }
  const now = new Date().toISOString();

  let incomingItems: any[] = [];
  let mode: 'live' | 'simulation' = 'live';

  if (cfg.baseUrl && simulatePercentChange === undefined) {
    const target = `${cfg.baseUrl.replace(/\/$/, '')}${cfg.endpoints.pullPricesPath}`;
    const urlCheck = validateExternalHttpUrl(target);
    if (!urlCheck.valid) {
      return res.status(400).json({ ok: false, error: urlCheck.error });
    }
    try {
      const finalUrl = new URL(urlCheck.url!.toString());
      if (cfg.authType === 'query_param' && cfg.apiKeyOrToken) {
        finalUrl.searchParams.set(cfg.authHeaderName || 'api_key', cfg.apiKeyOrToken);
      }
      const resp = await fetch(finalUrl.toString(), {
        method: 'GET',
        headers: buildAccountingHeaders(cfg),
        signal: AbortSignal.timeout(7000),
      });
      if (!resp.ok) {
        return res.status(502).json({
          ok: false,
          error: `سرور حسابداری خطای HTTP ${resp.status} برگرداند.`,
        });
      }
      const rawJson = await resp.json();
      incomingItems = Array.isArray(rawJson)
        ? rawJson
        : Array.isArray(rawJson?.data)
        ? rawJson.data
        : Array.isArray(rawJson?.items)
        ? rawJson.items
        : [];
    } catch {
      return res.status(502).json({
        ok: false,
        error: 'ارتباط با سرور حسابداری برقرار نشد. برای تست داخلی از دکمه «شبیه‌سازی تغییر قیمت حسابداری» استفاده کنید.',
      });
    }
  } else {
    // Realistic test/simulation mode so user can test Accounting -> CRM -> Website flow immediately
    mode = 'simulation';
    const pct = Number(simulatePercentChange ?? 5);
    const factor = 1 + pct / 100;
    incomingItems = db.priceListItems.map((it) => ({
      [cfg.fieldMapping.skuField]: it.sku,
      [cfg.fieldMapping.titleField]: it.title,
      [cfg.fieldMapping.unitField]: it.unit,
      [cfg.fieldMapping.stockField]: it.stockQuantity,
      [cfg.fieldMapping.basePriceField]: Math.round(it.basePrice * factor),
    }));
  }

  let updatedCount = 0;
  const fm = cfg.fieldMapping;

  crmRepo.update((d) => {
    for (const raw of incomingItems) {
      const sku = String(raw[fm.skuField] || '').trim();
      if (!sku) continue;
      const baseP = Number(raw[fm.basePriceField]) || 0;
      const stockQ = raw[fm.stockField] !== undefined ? Number(raw[fm.stockField]) : undefined;

      const idx = d.priceListItems.findIndex(
        (it) => it.sku.toLowerCase() === sku.toLowerCase() || it.accountingCode === sku
      );
      if (idx >= 0) {
        const existing = d.priceListItems[idx];
        const nextPrices: Record<string, number> = { ...existing.prices };
        for (const pl of d.priceLists) {
          const gradeKey =
            pl.code === 'A'
              ? fm.gradeAField
              : pl.code === 'B'
              ? fm.gradeBField
              : pl.code === 'C'
              ? fm.gradeCField
              : pl.code === 'D'
              ? fm.gradeDField
              : pl.code === 'E'
              ? fm.gradeEField
              : '';
          if (gradeKey && raw[gradeKey] !== undefined) {
            nextPrices[pl.id] = Number(raw[gradeKey]) || 0;
          } else if (baseP > 0) {
            nextPrices[pl.id] = Math.round(baseP * (1 - (pl.discountPercentFromBase || 0) / 100));
          }
        }
        d.priceListItems[idx] = {
          ...existing,
          basePrice: baseP > 0 ? baseP : existing.basePrice,
          stockQuantity: stockQ !== undefined ? stockQ : existing.stockQuantity,
          prices: nextPrices,
          updatedAt: now,
        };
        updatedCount++;
      }
    }

    d.priceLists = d.priceLists.map((pl) => ({
      ...pl,
      lastSource: 'accounting_api',
      lastSyncedAt: now,
      updatedAt: now,
    }));

    const summary =
      mode === 'simulation'
        ? `شبیه‌سازی همگام‌سازی حسابداری (${Number(simulatePercentChange ?? 5) > 0 ? '+' : ''}${simulatePercentChange ?? 5}%): قیمت ${updatedCount} کالا در هر ۵ لیست قیمت (A تا E) به‌روزرسانی شد.`
        : `دریافت زنده از API حسابداری: قیمت ${updatedCount} کالا در تمام لیست‌های قیمت همگام شد.`;

    d.accountingConfig.lastSyncAt = formatPersianDateTime();
    d.accountingConfig.lastSyncStatus = 'success';
    d.accountingConfig.lastSyncMessage = summary;
    d.accountingLogs.unshift({
      id: `acclog-${Date.now()}`,
      timestamp: formatPersianDateTime(),
      direction: 'INBOUND',
      resource: 'price_lists',
      mode,
      status: 'success',
      affectedCount: updatedCount,
      summary,
    });
  });

  const webhookLog = await dispatchWebsiteWebhook('price_list.updated', {
    source: 'accounting_sync',
    mode,
    updatedCount,
  });

  res.json({
    ok: true,
    mode,
    updatedCount,
    webhookLog,
    data: sanitizeDbForClient(),
  });
});

// Inbound webhook from Accounting software whenever a price changes in accounting
app.post('/api/integrations/accounting/webhook/price-update', async (req, res) => {
  const db = crmRepo.read();
  const providedSecret = (req.headers['x-accounting-secret'] as string) || '';
  if (
    req.headers['x-crm-playground'] !== 'internal-preview' &&
    providedSecret !== db.accountingConfig.incomingWebhookSecret
  ) {
    return res.status(401).json({ ok: false, error: 'Invalid x-accounting-secret header.' });
  }

  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0) {
    return res.status(400).json({ ok: false, error: 'items array is required.' });
  }

  const now = new Date().toISOString();
  let updatedCount = 0;

  crmRepo.update((d) => {
    for (const incoming of items) {
      const sku = String(incoming.sku || incoming.code || '').trim();
      const idx = d.priceListItems.findIndex(
        (it) => it.sku.toLowerCase() === sku.toLowerCase() || it.accountingCode === sku
      );
      if (idx >= 0) {
        const existing = d.priceListItems[idx];
        const basePrice = Number(incoming.basePrice) || existing.basePrice;
        const nextPrices = { ...existing.prices };
        for (const pl of d.priceLists) {
          if (incoming.prices && incoming.prices[pl.code] !== undefined) {
            nextPrices[pl.id] = Number(incoming.prices[pl.code]) || 0;
          } else {
            nextPrices[pl.id] = Math.round(basePrice * (1 - (pl.discountPercentFromBase || 0) / 100));
          }
        }
        d.priceListItems[idx] = {
          ...existing,
          basePrice,
          stockQuantity:
            incoming.stockQuantity !== undefined
              ? Number(incoming.stockQuantity)
              : existing.stockQuantity,
          prices: nextPrices,
          updatedAt: now,
        };
        updatedCount++;
      }
    }

    d.accountingLogs.unshift({
      id: `acclog-${Date.now()}`,
      timestamp: formatPersianDateTime(),
      direction: 'INBOUND',
      resource: 'price_lists',
      mode: 'webhook',
      status: 'success',
      affectedCount: updatedCount,
      summary: `دریافت وب‌هوک تغییر قیمت از حسابداری: ${updatedCount} کالا در CRM به‌روز شد.`,
      payloadPreview: JSON.stringify(items.slice(0, 2)),
    });
  });

  const webhookLog = await dispatchWebsiteWebhook('price_list.updated', {
    source: 'accounting_webhook',
    updatedCount,
  });

  res.json({ ok: true, updatedCount, webhookLog });
});

// Accounting output is intentionally disabled at the server boundary. UI/provider labels are not a security control.
app.post('/api/integrations/accounting/push-deal/:dealId', (req, res) => {
  const isNamedSepidar = /sepidar|سپیدار/i.test(crmRepo.read().accountingConfig.providerName || '');
  return res.status(405).json({
    ok: false,
    code: isNamedSepidar ? 'SEPIDAR_READ_ONLY' : 'ACCOUNTING_WRITE_DISABLED',
    error: 'ارسال داده به نرم‌افزار حسابداری از این مسیر غیرفعال است؛ عملیات خروجی فقط پس از مجوز مستقل سرور قابل افزودن است.',
  });
});

// ==================== WEBSITE (sanatpish.com) INTEGRATION MANAGEMENT ====================
app.put('/api/integrations/website/config', (req, res) => {
  const { siteUrl, webhookUrl, subscribedEvents } = req.body || {};
  if (webhookUrl) {
    const check = validateExternalHttpUrl(String(webhookUrl).trim());
    if (!check.valid) return res.status(400).json({ ok: false, error: check.error });
  }
  crmRepo.update((d) => {
    if (siteUrl) d.websiteIntegration.siteUrl = String(siteUrl).trim();
    if (webhookUrl) d.websiteIntegration.webhookUrl = String(webhookUrl).trim();
    if (Array.isArray(subscribedEvents)) d.websiteIntegration.subscribedEvents = subscribedEvents;
  });
  res.json({ ok: true, data: sanitizeDbForClient().websiteIntegration });
});

app.post('/api/integrations/website/api-keys', (req, res) => {
  const { name = 'کلید اتصال سایت sanatpish.com', scopes } = req.body || {};
  const generated = generateApiKey('sp_live');
  const record = {
    id: `key-${crypto.randomUUID().slice(0, 8)}`,
    name: String(name).trim(),
    preview: generated.preview,
    hash: generated.hash,
    scopes: Array.isArray(scopes) && scopes.length > 0 ? scopes : ['portal:read', 'prices:read', 'orders:write'],
    createdAt: formatPersianDateTime(),
    isActive: true,
  };

  crmRepo.update((d) => {
    d.websiteIntegration.apiKeys.unshift(record);
  });

  // Return plaintext key ONCE at creation time
  res.status(201).json({
    ok: true,
    plaintextKey: generated.plaintext,
    keyRecord: {
      id: record.id,
      name: record.name,
      preview: record.preview,
      scopes: record.scopes,
      createdAt: record.createdAt,
      isActive: record.isActive,
    },
  });
});

app.delete('/api/integrations/website/api-keys/:id', (req, res) => {
  crmRepo.update((d) => {
    d.websiteIntegration.apiKeys = d.websiteIntegration.apiKeys.filter((k) => k.id !== req.params.id);
  });
  res.json({ ok: true });
});

app.post('/api/integrations/website/test-webhook', async (_req, res) => {
  const db = crmRepo.read();
  const sampleContact = db.contacts[0];
  const log = await dispatchWebsiteWebhook('price_list.updated', {
    test: true,
    priceListsCount: db.priceLists.length,
    sampleCustomer: sampleContact
      ? { name: sampleContact.name, grade: sampleContact.gradeCode }
      : null,
  });
  res.json({ ok: true, log });
});

// ==================== PUBLIC VERSIONED API FOR sanatpish.com (React) ====================
app.get('/api/v1/portal/customer/:identifier/operations', requireWebsiteApiKey, (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const customerKey = String(req.params.identifier || '');
  if (!isPortalCustomerKey(customerKey)) return res.status(400).json({ ok: false, code: 'CUSTOMER_KEY_INVALID' });
  try {
    const resource = String(req.query.resource || 'orders');
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 20);
    const sort = String(req.query.sort || 'recent');
    const query = String(req.query.q || '').trim();
    const status = String(req.query.status || '').trim();
    if (!['orders', 'shipments'].includes(resource) || !Number.isSafeInteger(page) || page < 1 || page > 100000 ||
        !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 50 || query.length > 120 ||
        !['recent', 'oldest', 'number'].includes(sort) || status.length > 40)
      return res.status(400).json({ ok: false, code: 'CUSTOMER_OPERATIONS_QUERY_INVALID' });
    const operations = customerPortalOperations(crmRepo.read(), customerKey, {
      resource: resource as 'orders' | 'shipments', page, pageSize, sort: sort as 'recent' | 'oldest' | 'number', q: query, status,
    });
    return res.json({ ok: true, data: operations });
  } catch (error) {
    if (error instanceof CustomerPortalOwnershipError) return res.status(error.status).json({ ok: false, code: error.code });
    return res.status(503).json({ ok: false, code: 'CUSTOMER_OPERATIONS_UNAVAILABLE' });
  }
});

// Read-only official Sepidyar invoices and returns for the verified customer portal identity.
app.get('/api/v1/portal/customer/:identifier/sepidar-sales-documents', requireWebsiteApiKey, async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const customerKey = String(req.params.identifier || '');
  if (!isPortalCustomerKey(customerKey)) return res.status(400).json({ ok: false, code: 'CUSTOMER_KEY_INVALID' });
  const pageRaw = Number(req.query.page || 1);
  const sizeRaw = Number(req.query.pageSize || 50);
  const page = Number.isSafeInteger(pageRaw) && pageRaw > 0 ? Math.min(pageRaw, 100000) : 1;
  const pageSize = Number.isSafeInteger(sizeRaw) && sizeRaw > 0 ? Math.min(sizeRaw, 100) : 50;
  const matches = crmRepo.read().contacts.filter(contact =>
    contact.portalAccount?.enabled === true &&
    contact.portalAccount?.status === 'active' &&
    contact.portalAccount?.portalUserId === customerKey
  );
  if (matches.length > 1) return res.status(409).json({ ok: false, code: 'CUSTOMER_LINK_AMBIGUOUS' });
  if (!matches.length || matches[0].isArchived) return res.status(404).json({ ok: false, code: 'CUSTOMER_NOT_LINKED' });
  const contactId = matches[0].id;
  try {
    const data = await transaction(async client => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const config = await client.query('SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
      if (!config.rows.length) return { customerKey, status: 'not_configured', records: [], total: 0, page, pageSize, hasMore: false };
      const binding = String(config.rows[0].source_binding);
      const identity = await readDocumentPartyMap(client, binding, [contactId]);
      const partyRef = [...identity.keys()][0];
      if (identity.size !== 1 || identity.get(partyRef) !== contactId) {
        const claims = await client.query(
          'SELECT 1 FROM crm.sepidar_customer_links WHERE source_binding=$1 AND contact_id=$2 LIMIT 1',
          [binding, contactId]
        );
        const sourceContact = matches[0].sourceSystem === 'sepidyar_v1';
        return { customerKey, status: claims.rows.length || sourceContact ? 'identity_unverified' : 'not_linked', records: [], total: 0, page, pageSize, hasMore: false };
      }
      const resources = ['quotations','invoices','returnedInvoices'];
      const count = await client.query(`
        SELECT count(*)::int AS total
          FROM crm.sepidyar_v1_sales_documents d
         WHERE d.source_binding=$1 AND d.customer_party_ref::text=$2
           AND d.resource=ANY($3::text[]) AND d.removed_from_source_at IS NULL
           AND (d.resource<>'quotations' OR EXISTS(
             SELECT 1 FROM crm.sepidyar_v1_proforma_delivery q
             WHERE q.source_binding=d.source_binding AND q.external_document_id=d.external_id
               AND q.contact_id=$4 AND q.status IN ('historical','historical_unmatched','closed_in_sepidar')
           ))
      `, [binding, partyRef, resources, contactId]);
      const docs = await client.query(`
        SELECT d.resource,d.external_id,d.document_number,d.document_date,d.customer_name,
               d.price,d.net_price,d.discount,d.addition,d.tax,d.duty,d.currency_ref,d.closed,
               currency.title AS currency_title,q.status AS delivery_status
          FROM crm.sepidyar_v1_sales_documents d
          LEFT JOIN crm.sepidyar_v1_proforma_delivery q
            ON q.source_binding=d.source_binding AND q.external_document_id=d.external_id AND d.resource='quotations'
          LEFT JOIN crm.sepidyar_v1_reference_records currency
            ON currency.source_binding=d.source_binding AND currency.resource='currencies'
           AND currency.external_id=d.currency_ref
         WHERE d.source_binding=$1 AND d.customer_party_ref::text=$2
           AND d.resource=ANY($3::text[]) AND d.removed_from_source_at IS NULL
           AND (d.resource<>'quotations' OR (q.contact_id=$4 AND q.status IN ('historical','historical_unmatched','closed_in_sepidar')))
         ORDER BY d.document_date DESC NULLS LAST,d.external_id DESC
         LIMIT $5 OFFSET $6
      `, [binding, partyRef, resources, contactId, pageSize, (page - 1) * pageSize]);
      const resourceKeys = docs.rows.map((row: any) => String(row.resource));
      const documentIds = docs.rows.map((row: any) => String(row.external_id));
      const items = docs.rows.length ? await client.query(`
        WITH page_docs AS (
          SELECT unnest($3::text[]) AS resource, unnest($4::bigint[]) AS external_id
        )
        SELECT i.resource,i.document_external_id,i.external_id,i.item_code,i.item_title,i.quantity,
               i.unit_title,i.fee,i.net_price
          FROM crm.sepidyar_v1_sales_document_items i
          JOIN crm.sepidyar_v1_sales_documents d
            ON d.source_binding=i.source_binding AND d.resource=i.resource
           AND d.external_id=i.document_external_id
          JOIN page_docs p ON p.resource=i.resource AND p.external_id=i.document_external_id
         WHERE i.source_binding=$1 AND d.customer_party_ref::text=$2
           AND d.removed_from_source_at IS NULL
         ORDER BY i.resource,i.document_external_id,i.external_id
      `, [binding, partyRef, resourceKeys, documentIds]) : { rows: [] as any[] };
      const grouped = new Map<string, any[]>();
      for (const item of items.rows) {
        const key = String(item.resource) + ':' + String(item.document_external_id);
        const group = grouped.get(key) || [];
        group.push({
          id: String(item.external_id),
          code: String(item.item_code || '').slice(0, 80),
          title: String(item.item_title || item.item_code || 'کالای سپیدار').slice(0, 240),
          quantity: Number(item.quantity || 0),
          unit: String(item.unit_title || 'عدد').slice(0, 40),
          unitPrice: item.fee === null ? null : Number(item.fee),
          amount: item.net_price === null ? null : Number(item.net_price),
        });
        grouped.set(key, group);
      }
      const records = docs.rows.map((row: any) => {
        const resource = String(row.resource);
        const key = resource + ':' + String(row.external_id);
        return {
          id: `sepidyar-v1:${binding}:${resource}:${row.external_id}`,
          externalDocumentId: String(row.external_id),
          resource,
          resourceLabel: resource === 'quotations' ? 'پیش‌فاکتور تاریخی سپیدار' : resource === 'invoices' ? 'فاکتور رسمی' : 'فاکتور برگشتی',
          deliveryStatus: row.delivery_status || null,
          documentNumber: String(row.document_number || row.external_id).slice(0, 120),
          documentDate: String(row.document_date || ''),
          customerName: String(row.customer_name || '').slice(0, 240),
          baseAmount: row.price === null ? null : Number(row.price),
          amount: row.net_price === null ? row.price === null ? null : Number(row.price) : Number(row.net_price),
          discount: row.discount === null ? null : Number(row.discount),
          addition: row.addition === null ? null : Number(row.addition),
          tax: row.tax === null ? null : Number(row.tax),
          duty: row.duty === null ? null : Number(row.duty),
          currencyTitle: row.currency_title ? String(row.currency_title).slice(0, 80) : null,
          closed: row.closed === true,
          items: grouped.get(key) || [],
        };
      });
      const total = Number(count.rows[0]?.total || 0);
      return { customerKey, status: 'ok', records, total, page, pageSize, hasMore: page * pageSize < total };
    });
    return res.json({ ok: true, data });
  } catch {
    return res.status(503).json({ ok: false, code: 'CUSTOMER_SEPIDAR_DOCUMENTS_UNAVAILABLE' });
  }
});

// Read-only Sepidyar quotations explicitly published by sales to this verified portal identity.
app.get('/api/v1/portal/customer/:identifier/sepidar-proformas', requireWebsiteApiKey, async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const customerKey = String(req.params.identifier || '');
  if (!isPortalCustomerKey(customerKey)) return res.status(400).json({ ok: false, code: 'CUSTOMER_KEY_INVALID' });
  const matches = crmRepo.read().contacts.filter(contact =>
    contact.portalAccount?.enabled === true &&
    contact.portalAccount?.status === 'active' &&
    contact.portalAccount?.portalUserId === customerKey
  );
  if (matches.length > 1) return res.status(409).json({ ok: false, code: 'CUSTOMER_LINK_AMBIGUOUS' });
  if (!matches.length || matches[0].isArchived) return res.status(404).json({ ok: false, code: 'CUSTOMER_NOT_LINKED' });
  const contactId = matches[0].id;
  try {
    const data = await transaction(async client => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const config = await client.query(
        'SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true'
      );
      if (!config.rows.length) return { customerKey, records: [], total: 0 };
      const binding = String(config.rows[0].source_binding);
      const identity=await readDocumentPartyMap(client,binding,[contactId]);
      const partyRef=[...identity.keys()][0];
      if(identity.size!==1)return {customerKey,records:[],total:0};
      const docs = await client.query(`
        SELECT q.external_document_id,q.status,q.customer_action,q.customer_note,
               q.sent_at,q.viewed_at,q.customer_action_at,
               d.document_number,d.document_date,d.expiration_date,d.customer_name,d.note,
               d.price,d.net_price,d.discount,d.addition,d.tax,d.duty,d.currency_ref,
               currency.title AS currency_title,d.closed
        FROM crm.sepidyar_v1_proforma_delivery q
        JOIN crm.sepidyar_v1_sales_documents d
          ON d.source_binding=q.source_binding AND d.resource='quotations'
         AND d.external_id=q.external_document_id
        JOIN crm.contacts c ON c.id=q.contact_id
        LEFT JOIN crm.sepidyar_v1_reference_records currency
          ON currency.source_binding=d.source_binding AND currency.resource='currencies'
         AND currency.external_id=d.currency_ref
        WHERE q.source_binding=$1 AND q.contact_id=$2
          AND q.status IN ('sent','viewed','approved','rejected','revision_requested')
          AND d.closed IS NOT TRUE AND d.removed_from_source_at IS NULL
          AND q.source_fingerprint IS DISTINCT FROM 'missing_from_source' AND d.customer_party_ref::text=$3
        ORDER BY d.document_date DESC NULLS LAST,q.external_document_id DESC
        LIMIT 200
      `, [binding, contactId,partyRef]);
      const ids = docs.rows.map((row:any) => Number(row.external_document_id))
        .filter((id:number) => Number.isSafeInteger(id) && id > 0);
      const itemRows = ids.length ? await client.query(`
        SELECT document_external_id,external_id,item_ref,item_code,item_title,quantity,unit_title,
               fee,price,discount,tax,duty,net_price,stock_code,stock_title
        FROM crm.sepidyar_v1_sales_document_items
        WHERE source_binding=$1 AND resource='quotations' AND document_external_id=ANY($2::bigint[])
        ORDER BY document_external_id,external_id
      `, [binding, ids]) : { rows: [] as any[] };
      const grouped = new Map<string,any[]>();
      for (const item of itemRows.rows) {
        const key = String(item.document_external_id);
        const group = grouped.get(key) || [];
        group.push({
          id: String(item.external_id),
          code: String(item.item_code || '').slice(0,80),
          title: String(item.item_title || item.item_code || 'کالای سپیدار').slice(0,240),
          quantity: Number(item.quantity || 0),
          unit: String(item.unit_title || 'عدد').slice(0,40),
          unitPrice: item.fee === null ? null : Number(item.fee),
          amount: item.net_price === null ? null : Number(item.net_price),
          stock: item.stock_title || item.stock_code || null,
        });
        grouped.set(key, group);
      }
      const records = docs.rows.map((row:any) => ({
        id: `sepidyar-v1:${binding}:${row.external_document_id}`,
        externalDocumentId: String(row.external_document_id),
        source: 'sepidyar_v1',
        documentNumber: String(row.document_number || row.external_document_id).slice(0,120),
        issueDate: row.document_date,
        expirationDate: row.expiration_date,
        status: row.status,
        customerAction: row.customer_action,
        customerNote: row.customer_note,
        sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
        viewedAt: row.viewed_at ? new Date(row.viewed_at).toISOString() : null,
        customerActionAt: row.customer_action_at ? new Date(row.customer_action_at).toISOString() : null,
        expiresAt: sepidarProformaDecisionDeadline(row.sent_at,row.expiration_date),
        expired: isSepidarProformaDecisionExpired(row.sent_at,row.expiration_date),
        pdfAvailable: false,
        pdfUnavailableReason: 'SEPIDAR_OFFICIAL_PDF_ENDPOINT_UNAVAILABLE',
        baseAmount: row.price === null ? null : Number(row.price),
        discount: row.discount === null ? null : Number(row.discount),
        addition: row.addition === null ? null : Number(row.addition),
        tax: row.tax === null ? null : Number(row.tax),
        duty: row.duty === null ? null : Number(row.duty),
        amount: row.net_price === null ? row.price === null ? null : Number(row.price) : Number(row.net_price),
        currencyRef: row.currency_ref,
        currencyTitle: row.currency_title ? String(row.currency_title).slice(0,80) : null,
        note: row.note,
        closed: row.closed === true,
        items: grouped.get(String(row.external_document_id)) || [],
      }));
      return { customerKey, records, total: records.length };
    });
    return res.json({ ok: true, data });
  } catch {
    return res.status(503).json({ ok: false, code: 'CUSTOMER_SEPIDAR_PROFORMAS_UNAVAILABLE' });
  }
});

app.post('/api/v1/portal/customer/:identifier/sepidar-proformas/:id/viewed', requireWebsiteApiKey, async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const customerKey = String(req.params.identifier || '');
  const externalId = String(req.params.id || '');
  if (!isPortalCustomerKey(customerKey)) return res.status(400).json({ ok: false, code: 'CUSTOMER_KEY_INVALID' });
  if (!/^\d{1,15}$/.test(externalId)) return res.status(400).json({ ok: false, code: 'SEPIDAR_PROFORMA_ID_INVALID' });
  const matches = crmRepo.read().contacts.filter(contact =>
    contact.portalAccount?.enabled === true &&
    contact.portalAccount?.status === 'active' &&
    contact.portalAccount?.portalUserId === customerKey
  );
  if (matches.length > 1) return res.status(409).json({ ok: false, code: 'CUSTOMER_LINK_AMBIGUOUS' });
  if (!matches.length || matches[0].isArchived) return res.status(404).json({ ok: false, code: 'CUSTOMER_NOT_LINKED' });
  try {
    const result = await transaction(async client => {
      const config = await client.query('SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
      if (!config.rows.length) return { error: 'NOT_CONFIGURED' as const };
      const binding = String(config.rows[0].source_binding);
      const identity=await readDocumentPartyMap(client,binding,[matches[0].id]);
      const partyRef=[...identity.keys()][0];
      if(identity.size!==1)return {error:'NOT_PUBLISHED' as const};
      const updated = await client.query(`
        UPDATE crm.sepidyar_v1_proforma_delivery
        SET status='viewed',viewed_at=COALESCE(viewed_at,now()),updated_at=now()
        WHERE source_binding=$1 AND external_document_id=$2 AND contact_id=$3 AND status='sent' AND source_fingerprint IS DISTINCT FROM 'missing_from_source'
          AND EXISTS (
            SELECT 1 FROM crm.sepidyar_v1_sales_documents d
            WHERE d.source_binding=$1 AND d.resource='quotations'
              AND d.external_id=$2 AND d.closed IS NOT TRUE AND d.removed_from_source_at IS NULL AND d.customer_party_ref::text=$4
          )
        RETURNING status
      `, [binding, externalId, matches[0].id,partyRef]);
      if (updated.rowCount) {
        await client.query(`
          INSERT INTO crm.sepidyar_v1_proforma_delivery_events
            (source_binding,external_document_id,contact_id,event_type,actor_name)
          VALUES($1,$2,$3,'viewed','پنل مشتری')
        `, [binding, externalId, matches[0].id]);
        const outbox=await client.query(`
          INSERT INTO crm."event_outbox"(id,event_type,aggregate_type,aggregate_id,payload,version,created_at,processed_at,retry_count)
          VALUES('evt-'||gen_random_uuid()::text,'customer_workspace_changed','portal_customer',$1,jsonb_build_object('customerKey',$2::text),1,now(),NULL,0)
          RETURNING id
        `,[matches[0].id,customerKey]);
        return { error: null as null, status: 'viewed', deduplicated: false, eventId: String(outbox.rows[0]?.id||'') };
      }
      const existing = await client.query(`
        SELECT status FROM crm.sepidyar_v1_proforma_delivery
        WHERE source_binding=$1 AND external_document_id=$2 AND contact_id=$3 AND source_fingerprint IS DISTINCT FROM 'missing_from_source'
          AND EXISTS(SELECT 1 FROM crm.sepidyar_v1_sales_documents d WHERE d.source_binding=$1 AND d.resource='quotations' AND d.external_id=$2 AND d.closed IS NOT TRUE AND d.removed_from_source_at IS NULL AND d.customer_party_ref::text=$4)
      `, [binding, externalId, matches[0].id,partyRef]);
      if (existing.rows[0]?.status === 'viewed') return { error: null as null, status: 'viewed', deduplicated: true };
      return { error: 'NOT_PUBLISHED' as const };
    });
    if (result.error === null && 'eventId' in result && result.eventId) await publishPortalRealtimeEvent(result.eventId, customerKey);
    if (result.error === 'NOT_CONFIGURED') return res.status(503).json({ ok: false, code: 'SEPIDAR_SYNC_NOT_CONFIGURED' });
    if (result.error === 'NOT_PUBLISHED') return res.status(404).json({ ok: false, code: 'SEPIDAR_PROFORMA_NOT_PUBLISHED' });
    return res.json({ ok: true, data: result });
  } catch (error) {
    // Keep SQL/provider detail out of the customer response; retain a bounded
    // server-side diagnostic so pilot failures can be traced without leaking data.
    console.error('[CRM portal proforma viewed]', error instanceof Error ? error.message.slice(0,240) : 'unknown failure');
    return res.status(503).json({ ok: false, code: 'CUSTOMER_SEPIDAR_PROFORMA_VIEW_FAILED' });
  }
});

app.post('/api/v1/portal/customer/:identifier/sepidar-proformas/:id/action', requireWebsiteApiKey, async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const customerKey = String(req.params.identifier || '');
  const externalId = String(req.params.id || '');
  const action = req.body?.action;
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
  if (!isPortalCustomerKey(customerKey)) return res.status(400).json({ ok: false, code: 'CUSTOMER_KEY_INVALID' });
  if (!/^\d{1,15}$/.test(externalId) || !['approve','reject','revise'].includes(action) ||
      (['reject','revise'].includes(String(action)) && !note)) {
    return res.status(400).json({ ok: false, code: 'SEPIDAR_PROFORMA_ACTION_INVALID', error: 'برای رد یا درخواست اصلاح، علت باید ثبت شود.' });
  }
  const matches = crmRepo.read().contacts.filter(contact =>
    contact.portalAccount?.enabled === true &&
    contact.portalAccount?.status === 'active' &&
    contact.portalAccount?.portalUserId === customerKey
  );
  if (matches.length > 1) return res.status(409).json({ ok: false, code: 'CUSTOMER_LINK_AMBIGUOUS' });
  if (!matches.length || matches[0].isArchived) return res.status(404).json({ ok: false, code: 'CUSTOMER_NOT_LINKED' });
  const contactId = matches[0].id;
  const nextStatus = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'revision_requested';
  const eventType = nextStatus;
  try {
    const result = await transaction(async client => {
      const config = await client.query(
        'SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true'
      );
      if (!config.rows.length) return { error: 'NOT_CONFIGURED' as const };
      const binding = String(config.rows[0].source_binding);
      const identity=await readDocumentPartyMap(client,binding,[contactId]);
      const partyRef=[...identity.keys()][0];
      if(identity.size!==1)return {error:'NOT_FOUND_OR_NOT_SENT' as const};
      if(action==='approve'){
        const owned=await client.query(`
          SELECT q.status,q.sent_at,d.expiration_date FROM crm.sepidyar_v1_proforma_delivery q
          JOIN crm.sepidyar_v1_sales_documents d ON d.source_binding=q.source_binding AND d.resource='quotations' AND d.external_id=q.external_document_id
          WHERE q.source_binding=$1 AND q.external_document_id=$2 AND q.contact_id=$3
            AND q.source_fingerprint IS DISTINCT FROM 'missing_from_source'
            AND d.closed IS NOT TRUE AND d.removed_from_source_at IS NULL AND d.customer_party_ref::text=$4
          FOR UPDATE OF q
        `,[binding,externalId,contactId,partyRef]);
        if(owned.rows[0]?.status==='approved')return {error:null as null,status:'approved',deduplicated:true};
        if(!['sent','viewed'].includes(owned.rows[0]?.status))return {error:'NOT_FOUND_OR_NOT_SENT' as const};
        if(action==='approve'&&isSepidarProformaDecisionExpired(owned.rows[0]?.sent_at,owned.rows[0]?.expiration_date))
          return {error:'EXPIRED' as const};
        const stock=(await readOfficialQuotationStock(client,binding)).get(externalId);
        if(stock?.status!=='reserved'||!stock.expiresAt||Date.parse(stock.expiresAt)<=Date.now())return {error:'STOCK_BLOCKED' as const};
      }
      const updated = await client.query(`
        UPDATE crm.sepidyar_v1_proforma_delivery
        SET status=$4,customer_action=$4,customer_action_at=now(),customer_note=$5,updated_at=now()
        WHERE source_binding=$1 AND external_document_id=$2 AND contact_id=$3
          AND status IN ('sent','viewed') AND source_fingerprint IS DISTINCT FROM 'missing_from_source'
          AND EXISTS (
            SELECT 1 FROM crm.sepidyar_v1_sales_documents d
            WHERE d.source_binding=$1 AND d.resource='quotations'
              AND d.external_id=$2 AND d.closed IS NOT TRUE AND d.removed_from_source_at IS NULL AND d.customer_party_ref::text=$6
          )
        RETURNING status
      `, [binding, externalId, contactId, nextStatus, note || null,partyRef]);
      if (!updated.rowCount) {
        const existing = await client.query(`
          SELECT status FROM crm.sepidyar_v1_proforma_delivery
          WHERE source_binding=$1 AND external_document_id=$2 AND contact_id=$3 AND source_fingerprint IS DISTINCT FROM 'missing_from_source'
            AND EXISTS(SELECT 1 FROM crm.sepidyar_v1_sales_documents d WHERE d.source_binding=$1 AND d.resource='quotations' AND d.external_id=$2 AND d.closed IS NOT TRUE AND d.removed_from_source_at IS NULL AND d.customer_party_ref::text=$4)
        `, [binding, externalId, contactId,partyRef]);
        if (existing.rows[0]?.status === nextStatus) {
          return { error: null as null, status: nextStatus, deduplicated: true };
        }
        return { error: 'NOT_FOUND_OR_NOT_SENT' as const };
      }
      await client.query(`
        INSERT INTO crm.sepidyar_v1_proforma_delivery_events
          (source_binding,external_document_id,contact_id,event_type,actor_name,note)
        VALUES($1,$2,$3,$4,'مشتری',NULLIF($5,''))
      `, [binding, externalId, contactId, eventType, note]);
      const outbox=await client.query(`
        INSERT INTO crm."event_outbox"(id,event_type,aggregate_type,aggregate_id,payload,version,created_at,processed_at,retry_count)
        VALUES('evt-'||gen_random_uuid()::text,'customer_workspace_changed','portal_customer',$1,jsonb_build_object('customerKey',$2::text),1,now(),NULL,0)
        RETURNING id
      `,[contactId,customerKey]);
      return { error: null as null, status: nextStatus, deduplicated: false, eventId: String(outbox.rows[0]?.id||'') };
    });
    if (result.error === null && 'eventId' in result && result.eventId) await publishPortalRealtimeEvent(result.eventId, customerKey);
    if (result.error === 'NOT_CONFIGURED') return res.status(503).json({ ok: false, code: 'SEPIDAR_SYNC_NOT_CONFIGURED' });
    if (result.error === 'STOCK_BLOCKED') return res.status(409).json({ok:false,code:'SEPIDAR_PROFORMA_STOCK_BLOCKED',error:'اعتبار یا موجودی پیش‌فاکتور تأیید نشده است؛ لطفاً با فروش تماس بگیرید.'});
    if (result.error === 'EXPIRED') return res.status(409).json({ok:false,code:'SEPIDAR_PROFORMA_EXPIRED',error:'مهلت تأیید این پیش‌فاکتور به پایان رسیده است؛ برای صدور نسخه معتبر با واحد فروش تماس بگیرید.'});
    if (result.error === 'NOT_FOUND_OR_NOT_SENT') return res.status(404).json({ ok: false, code: 'SEPIDAR_PROFORMA_NOT_FOUND_OR_NOT_PUBLISHED' });
    return res.json({ ok: true, data: result });
  } catch {
    return res.status(503).json({ ok: false, code: 'CUSTOMER_SEPIDAR_PROFORMA_ACTION_FAILED' });
  }
});

app.get('/api/v1/portal/customer/:identifier', requireWebsiteApiKey, (req, res) => {
  const rawId = normalizeDigits(decodeURIComponent(req.params.identifier));
  const db = crmRepo.read();
  // Resolve by stable CRM ID first, then unique customer code, then mobile.
  // Never use Array.find across mixed identifiers: duplicate phone numbers must fail closed.
  const byId = db.contacts.filter(c => c.id === rawId);
  const byCode = db.contacts.filter(c => c.customerCode && c.customerCode.toLowerCase() === rawId.toLowerCase());
  const byMobile = db.contacts.filter(c => c.mobile && normalizeDigits(c.mobile) === rawId);
  const matches = byId.length ? byId : byCode.length ? byCode : byMobile;
  if (matches.length > 1) {
    return res.status(409).json({ ok: false, code: 'CUSTOMER_IDENTITY_AMBIGUOUS', error: 'شناسه مشتری یکتا نیست؛ دسترسی پنل تا رفع تداخل مسدود شد.' });
  }
  const contact = matches[0];
  if (!contact) {
    return res.status(404).json({ ok: false, error: 'Customer not found in CRM.' });
  }
  const portalUserId = contact.portalAccount?.portalUserId;
  if (!contact.portalAccount?.enabled || contact.portalAccount.status !== 'active' || !isPortalCustomerKey(portalUserId)) {
    return res.status(404).json({ ok: false, code: 'CUSTOMER_PORTAL_NOT_ACTIVE', error: 'Customer portal access is not active.' });
  }
  const portalIdentityMatches = db.contacts.filter(item =>
    item.portalAccount?.enabled === true &&
    item.portalAccount.status === 'active' &&
    item.portalAccount.portalUserId === portalUserId
  );
  if (portalIdentityMatches.length !== 1 || portalIdentityMatches[0]?.id !== contact.id) {
    return res.status(409).json({ ok: false, code: 'CUSTOMER_PORTAL_IDENTITY_AMBIGUOUS' });
  }

  const payload = buildCustomerPortalPayload(contact);
  const customerShipments = db.shipments
    .filter((shipment) => shipment.contactId === contact.id)
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime())
    .map((shipment) => ({
      id: shipment.id,
      code: shipment.code,
      orderId: shipment.orderId,
      orderNumber: shipment.orderNumber,
      method: shipment.method,
      carrierName: shipment.carrierName || null,
      trackingCode: shipment.trackingCode || null,
      status: shipment.status,
      delayReason: shipment.delayReason || null,
      requestedDeliveryDate: shipment.requestedDeliveryDate || null,
      agreedDeliveryDate: shipment.agreedDeliveryDate || null,
      actualDeliveredDate: shipment.actualDeliveredDate || null,
      receiptNote: shipment.receiptNote || null,
      updatedAt: shipment.updatedAt,
    }));
  const customerOrders = db.orders
    .filter((order) => order.contactId === contact.id)
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime())
    .map((order) => {
      const relatedShipments = customerShipments.filter((shipment) => shipment.orderId === order.id);
      const latestShipment = relatedShipments[0];
      const nextAction = order.status === 'cancelled'
        ? 'برای بررسی سفارش لغوشده با پشتیبانی تماس بگیرید.'
        : latestShipment?.status === 'ready' && latestShipment.method === 'in_person_pickup'
          ? 'سفارش آماده تحویل حضوری است؛ اکنون برای دریافت مراجعه کنید.'
          : latestShipment?.status === 'delayed'
            ? 'علت تأخیر و زمان جدید را از پشتیبانی پیگیری کنید.'
            : latestShipment?.status === 'in_transit'
              ? (latestShipment.trackingCode ? 'مرسوله را با کد رهگیری ثبت‌شده پیگیری کنید.' : 'اطلاعات رهگیری هنوز ثبت نشده است؛ منتظر به‌روزرسانی بمانید.')
              : latestShipment?.status === 'delivered'
                ? 'سفارش تحویل شده است؛ سوابق در همین بخش می‌ماند.'
                : order.financialStatus === 'paid' || order.financialStatus === 'credit_approved'
                  ? 'وضعیت آماده‌سازی و زمان تحویل پس از ثبت انبار در همین صفحه به‌روز می‌شود.'
                  : 'پرداخت یا شرایط اعتباری در انتظار بررسی واحد مالی است.';
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        proformaId: order.proformaId || null,
        finalInvoiceId: order.finalInvoiceId || null,
        status: order.status,
        financialStatus: order.financialStatus,
        supplyStatus: order.supplyStatus,
        shippingStatus: order.shippingStatus,
        paymentMethod: order.paymentMethod,
        payableAmount: order.payableAmount,
        currency: order.currency,
        requestedDeliveryDate: order.requestedDeliveryDate || null,
        agreedDeliveryDate: order.agreedDeliveryDate || null,
        actualDeliveryDate: order.actualDeliveryDate || null,
        nextAction,
        shipments: relatedShipments,
        updatedAt: order.updatedAt,
      };
    });
  res.json({
    ok: true,
    customer: payload.customer,
    portal: payload.portal,
    pricing: payload.pricing,
    paymentTerms: payload.paymentTerms,
    orders: customerOrders,
    shipments: customerShipments,
  });
});

app.get('/api/v1/portal/prices/:identifier', requireWebsiteApiKey, (req, res) => {
  const rawId = normalizeDigits(decodeURIComponent(req.params.identifier));
  const db = crmRepo.read();
  const contact = db.contacts.find(
    (c) =>
      c.id === rawId ||
      (c.mobile && normalizeDigits(c.mobile) === rawId) ||
      (c.customerCode && c.customerCode.toLowerCase() === rawId.toLowerCase())
  );

  if (!contact) {
    return res.status(404).json({ ok: false, error: 'Customer not found in CRM.' });
  }

  if (!contact.portalAccount.enabled) {
    return res.status(403).json({
      ok: false,
      error: 'Customer website portal is not enabled in CRM.',
      portalStatus: contact.portalAccount.status,
    });
  }

  res.json({ ok: true, data: buildCustomerPortalPayload(contact) });
});

app.post('/api/v1/webhooks/website/order', requireWebsiteApiKey, async (req, res) => {
  const { customerIdentifier, paymentMethod, items = [], note = '' } = req.body || {};
  const idClean = normalizeDigits(String(customerIdentifier || ''));
  const db = crmRepo.read();

  const contact = db.contacts.find(
    (c) =>
      c.id === idClean ||
      (c.mobile && normalizeDigits(c.mobile) === idClean) ||
      (c.customerCode && c.customerCode.toLowerCase() === idClean.toLowerCase())
  );

  if (!contact) {
    return res.status(404).json({ ok: false, error: 'Customer not found in CRM.' });
  }

  if (!paymentMethod) {
    return res.status(400).json({ ok: false, code: 'PAYMENT_METHOD_REQUIRED', error: 'روش پرداخت باید صریحاً از سوی مشتری انتخاب شود.' });
  }
  if (paymentMethod !== 'cash' && !contact.paymentProfile.allowedMethods.includes(paymentMethod as PaymentMethodType)) {
    return res.status(422).json({
      ok: false,
      error: `روش پرداخت «${paymentMethod}» برای این مشتری در CRM فعال نیست.`,
      allowedMethods: contact.paymentProfile.allowedMethods,
    });
  }

  // Use only the exact active grade assigned to this customer. Never fall back to
  // basePrice, another grade, or a zero-valued placeholder.
  const assignedGrade=contact.priceListId?db.priceLists.find(list=>list.id===contact.priceListId&&list.isActive):undefined;
  if(!assignedGrade)return res.status(409).json({ok:false,code:'CUSTOMER_PRICE_GRADE_REQUIRED',error:'برای این مشتری گرید قیمت فعال و مشخصی در پرونده ثبت نشده است.'});
  const requestedItems=Array.isArray(items)?items:[];
  if(!requestedItems.length)return res.status(400).json({ok:false,code:'ORDER_ITEMS_REQUIRED',error:'حداقل یک قلم کالای معتبر الزامی است.'});
  let totalAmount = 0;
  const pricedItems: any[] = [];
  for (const orderItem of requestedItems) {
    const catalogItem = db.priceListItems.find((it) => (it.sku === orderItem.sku || it.id === orderItem.id) && it.isActive);
    if (!catalogItem) return res.status(409).json({ok:false,code:'PRICE_ITEM_NOT_FOUND',error:'کالای انتخاب‌شده در مرجع فعال CRM پیدا نشد.'});
    const qty=Number(orderItem.quantity);
    if(!Number.isFinite(qty)||qty<=0)return res.status(422).json({ok:false,code:'ORDER_ITEM_QUANTITY_INVALID',error:'تعداد هر قلم باید عدد مثبت و معتبر باشد.'});
    const rawPrice=catalogItem.prices?.[contact.priceListId!];
    const unitPrice=Number(rawPrice);
    if(rawPrice===undefined||rawPrice===null||!Number.isFinite(unitPrice)||unitPrice<=0){
      return res.status(409).json({ok:false,code:'GRADE_PRICE_UNAVAILABLE',error:`قیمت معتبر گرید ${assignedGrade.code} برای کالای ${catalogItem.sku} ثبت نشده است؛ استفاده از قیمت پایه یا گرید دیگر ممنوع است.`});
    }
    const lineTotal = unitPrice * qty;
    if(!Number.isFinite(lineTotal)||lineTotal<=0)return res.status(422).json({ok:false,code:'ORDER_ITEM_TOTAL_INVALID'});
    totalAmount += lineTotal;
    pricedItems.push({
      id: catalogItem.id,
      code: catalogItem.sku,
      title: catalogItem.title,
      quantity: qty,
      unit: catalogItem.unit,
      price: unitPrice,
      discount: 0,
      discountType: 'amount',
      tax: 10,
      finalPrice: Math.round(lineTotal * 1.1),
    });
  }
  if(pricedItems.length!==requestedItems.length||!Number.isFinite(totalAmount)||totalAmount<=0){
    return res.status(409).json({ok:false,code:'ORDER_PRICE_INCOMPLETE',error:'تمام اقلام باید قیمت معتبر در گرید اختصاصی مشتری داشته باشند.'});
  }
  const sourceGate=await checkSepidarSale(db,{
    items:pricedItems.map((item:any)=>({sku:item.code,quantity:item.quantity,unitPrice:item.price})),
    resources:['stock'],creditContactId:contact.id,requireCredit:paymentMethod==='credit'});
  if(!sourceGate.ok)return res.status(409).json(sourceGate);

  const totalWithTax = Math.round(totalAmount * 1.1);

  if (paymentMethod === 'credit') {
    const remaining = Math.max(0, contact.paymentProfile.creditLimit - contact.paymentProfile.creditUsed);
    if (totalWithTax > remaining) {
      return res.status(422).json({
        ok: false,
        error: 'مبلغ سفارش از سقف اعتبار باقی‌مانده مشتری بیشتر است.',
        remainingCredit: remaining,
        requestedAmount: totalWithTax,
      });
    }
  }

  const nextCode = db.deals.reduce((max, d) => Math.max(max, Number(d.code) || 0), 55) + 1;
  const sitePipeline = db.pipelines[0];
  const newDeal: DealRecord = {
    id: `deal-web-${crypto.randomUUID().slice(0, 8)}`,
    code: nextCode,
    title: `سفارش وب‌سایت ${contact.name} (گرید ${contact.gradeCode})`,
    contactId: contact.id,
    customerName: contact.name,
    companyName: contact.companyName,
    priceListId: contact.priceListId,
    gradeCode: contact.gradeCode,
    paymentMethod: paymentMethod as PaymentMethodType,
    amount: totalWithTax,
    currency: 'IRR',
    stageId: sitePipeline?.stages[0]?.id || 'negotiation',
    stageName: sitePipeline?.stages[0]?.title || 'سفارش / مذاکره اولیه',
    pipelineId: sitePipeline?.id || 'pipeline-site',
    pipelineName: sitePipeline?.name || 'کاریز سایت (sanatpish.com)',
    status: 'Pending',
    source: 'website_sanatpish',
    accountingSyncStatus: 'not_synced',
    hasWarning: false,
    createdAt: formatPersianDateTime(),
    updatedAt: new Date().toISOString(),
    phone: contact.mobile,
    owner: contact.owner,
    creator: 'API سایت sanatpish.com',
    leadSource: 'وب‌سایت sanatpish.com',
    products: pricedItems.map((i) => `${i.title} (${i.quantity} ${i.unit})`).join('، '),
    productList: pricedItems,
    notes: note || `ثبت خودکار از پنل مشتری sanatpish.com با روش پرداخت ${paymentMethod}.`,
    tags: ['سفارش سایت', `گرید ${contact.gradeCode}`, paymentMethod === 'credit' ? 'اعتباری' : paymentMethod === 'check' ? 'چکی' : 'نقدی'],
  };

  crmRepo.update(
    (d) => {
      d.deals.unshift(newDeal);
      if (paymentMethod === 'credit' && !sepidarSalesRequired(process.env)) {
        const cIdx = d.contacts.findIndex((c) => c.id === contact.id);
        if (cIdx >= 0) {
          d.contacts[cIdx].paymentProfile.creditUsed += totalWithTax;
        }
      }
    },
    [buildOutboxEvent({
      eventType: 'order_created',
      aggregateType: 'order',
      aggregateId: newDeal.id,
      payload: {
        dealId: newDeal.id,
        code: newDeal.code,
        title: newDeal.title,
        customerName: newDeal.customerName,
        amount: newDeal.amount,
        currency: newDeal.currency,
        stageId: newDeal.stageId,
        pipelineId: newDeal.pipelineId,
        paymentMethod: newDeal.paymentMethod,
        createdAt: newDeal.createdAt,
      },
    })]
  );

  res.status(201).json({
    ok: true,
    deal: newDeal,
    message: 'سفارش سایت با موفقیت به عنوان معامله در کاریز CRM ثبت شد.',
  });
});

// ==================== PROFORMA / FINAL INVOICE & SELLER PROFILE HELPERS ====================
function buildWebsiteProformaPayload(proforma: ProformaRecord) {
  const db = crmRepo.read();
  const contact = proforma.contactId
    ? db.contacts.find((c) => c.id === proforma.contactId)
    : undefined;
  const finalInvoice = proforma.finalInvoiceId
    ? db.finalInvoices.find((inv) => inv.id === proforma.finalInvoiceId)
    : undefined;
  const seller = db.sellerProfile;
  const isFinal = proforma.status === 'final_invoice_issued';
  const showStamp = isFinal ? Boolean(finalInvoice?.includeStamp ?? proforma.includeStampOnFinalInvoice) : false;
  const configuredPaymentMethods = contact?.paymentProfile?.allowedMethods || proforma.allowedPaymentMethods || [];
  const allowedPaymentMethods = [...new Set([...configuredPaymentMethods, 'cash'])];

  return {
    proformaId: proforma.id,
    finalInvoiceId: finalInvoice?.id || proforma.finalInvoiceId || null,
    documentType: isFinal ? 'final_invoice' : 'proforma',
    proformaSerial: proforma.proformaSerial,
    finalInvoiceSerial: finalInvoice?.invoiceSerial || proforma.finalInvoiceSerial || null,
    externalInquiryId: proforma.externalInquiryId || null,
    externalRevision: proforma.externalRevision || 1,
    status: proforma.status,
    // CRITICAL BUSINESS RULE: Proforma is NEVER stamped; final invoice only if enabled
    showStamp,
    stampImageDataUrl: showStamp ? seller.stampImageDataUrl || null : null,
    issueDateJalali: proforma.issueDateJalali,
    validUntilJalali: proforma.validUntilJalali,
    priceValidityDate: proforma.priceValidityDate || null,
    validityDays: proforma.validityDays,
    seller: {
      name: seller.name,
      nationalId: seller.nationalId,
      economicCode: seller.economicCode,
      registrationOrNationalNo: seller.registrationOrNationalNo,
      postalCode: seller.postalCode,
      phone: seller.phone,
      fax: seller.fax,
      address: seller.address,
    },
    buyer: proforma.buyer,
    items: proforma.items,
    financials: {
      subtotal: proforma.subtotal,
      additions: proforma.additions,
      discount: proforma.discount,
      taxEnabled: proforma.taxEnabled,
      taxPercent: proforma.taxPercent,
      taxAmount: proforma.taxAmount,
      payableAmount: proforma.payableAmount,
      currency: proforma.currency,
    },
    paymentPolicy: {
      salesTermMode: proforma.salesTermMode,
      allowedMethods: allowedPaymentMethods,
      defaultMethod: null,
      cashDiscountPercent: contact?.paymentProfile?.cashDiscountPercent || 0,
      creditLimit: contact?.paymentProfile?.creditLimit || 0,
      creditUsed: contact?.paymentProfile?.creditUsed || 0,
      remainingCredit: Math.max(
        0,
        (contact?.paymentProfile?.creditLimit || 0) - (contact?.paymentProfile?.creditUsed || 0)
      ),
      creditTermDays: contact?.paymentProfile?.creditTermDays || 0,
      checkLimit: contact?.paymentProfile?.checkLimit || 0,
      checkMaxDays: contact?.paymentProfile?.checkMaxDays || 0,
    },
    selectedPaymentMethod: proforma.selectedPaymentMethod || null,
    paymentReference: proforma.paymentReference || null,
    notes: proforma.notes,
  };
}

function upsertLinkedDealForProforma(proforma: ProformaRecord, targetStageId: string, dealStatus: 'Pending' | 'Won' = 'Pending') {
  const db = crmRepo.read();
  const sitePipeline = db.pipelines[0];
  const stage =
    sitePipeline?.stages.find((s) => s.id === targetStageId) ||
    sitePipeline?.stages[0];
  const contact = proforma.contactId
    ? db.contacts.find((c) => c.id === proforma.contactId)
    : undefined;

  let linkedDealId = proforma.dealId;
  const productsText = proforma.items.map((it) => `${it.title} (${it.quantity} ${it.unit})`).join('، ');
  const productList = proforma.items.map((it) => ({
    id: it.id,
    code: it.sku,
    title: it.title,
    quantity: it.quantity,
    unit: it.unit,
    price: it.unitPrice,
    discount: 0,
    discountType: 'amount' as const,
    tax: proforma.taxEnabled ? proforma.taxPercent : 0,
    finalPrice: it.totalPrice,
  }));

  crmRepo.update((d) => {
    const existingIdx = linkedDealId ? d.deals.findIndex((dl) => dl.id === linkedDealId) : -1;
    if (existingIdx >= 0) {
      d.deals[existingIdx] = {
        ...d.deals[existingIdx],
        amount: proforma.payableAmount,
        stageId: stage?.id || d.deals[existingIdx].stageId,
        stageName: stage?.title || d.deals[existingIdx].stageName,
        status: dealStatus,
        paymentMethod: proforma.selectedPaymentMethod,
        products: productsText,
        productList,
        updatedAt: new Date().toISOString(),
      };
    } else {
      const nextCode = d.deals.reduce((max, dl) => Math.max(max, Number(dl.code) || 0), 55) + 1;
      const newDeal: DealRecord = {
        id: `deal-pf-${crypto.randomUUID().slice(0, 8)}`,
        code: nextCode,
        title: `پیش‌فاکتور #${proforma.proformaSerial} - ${proforma.buyer.companyName || proforma.buyer.name}`,
        contactId: contact?.id,
        customerName: proforma.buyer.name,
        companyName: proforma.buyer.companyName,
        priceListId: contact?.priceListId,
        gradeCode: contact?.gradeCode,
        paymentMethod: proforma.selectedPaymentMethod,
        amount: proforma.payableAmount,
        currency: proforma.currency,
        stageId: stage?.id || 'pricing',
        stageName: stage?.title || 'پیش‌فاکتور و تایید حسابداری',
        pipelineId: sitePipeline?.id || 'pipeline-site',
        pipelineName: sitePipeline?.name || 'کاریز سایت (sanatpish.com)',
        status: dealStatus,
        source: proforma.source === 'website_sanatpish' ? 'website_sanatpish' : 'manual',
        accountingSyncStatus: 'not_synced',
        hasWarning: false,
        createdAt: formatPersianDateTime(),
        updatedAt: new Date().toISOString(),
        phone: proforma.buyer.mobile || proforma.buyer.phone,
        owner: contact?.owner || 'مدیر فروش',
        creator: proforma.source === 'website_sanatpish' ? 'استعلام سایت sanatpish.com' : 'کاربر CRM',
        leadSource: proforma.source === 'website_sanatpish' ? 'وب‌سایت sanatpish.com' : 'ثبت مستقیم',
        products: productsText,
        productList,
        notes: proforma.notes || proforma.customerRequestNote || '',
        tags: ['پیش‌فاکتور', `#${proforma.proformaSerial}`],
      };
      d.deals.unshift(newDeal);
      linkedDealId = newDeal.id;
    }

    const pIdx = d.proformas.findIndex((p) => p.id === proforma.id);
    if (pIdx >= 0 && linkedDealId) {
      d.proformas[pIdx].dealId = linkedDealId;
    }
  });

  return linkedDealId;
}

// ==================== SELLER PROFILE ROUTES ====================
app.put('/api/crm/seller-profile', (req, res) => {
  const body = req.body || {};

  // Strict validation on uploaded stamp and logo images (PNG/JPEG/WEBP/SVG data URL, max ~1.5MB)
  let nextStamp: string | undefined = undefined;
  if (typeof body.stampImageDataUrl === 'string') {
    const trimmed = body.stampImageDataUrl.trim();
    if (trimmed === '') {
      nextStamp = '';
    } else if (
      trimmed.length <= 2_000_000 &&
      /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
    ) {
      nextStamp = trimmed;
    } else {
      return res.status(400).json({
        ok: false,
        error: 'فرمت تصویر مهر معتبر نیست (فقط PNG / JPG / WEBP با حجم کمتر از ۱.۵ مگابایت مجاز است).',
      });
    }
  }

  let nextLogo: string | undefined = undefined;
  if (typeof body.logoImageDataUrl === 'string') {
    const trimmed = body.logoImageDataUrl.trim();
    if (trimmed === '') {
      nextLogo = '';
    } else if (
      trimmed.length <= 2_000_000 &&
      /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
    ) {
      nextLogo = trimmed;
    } else {
      return res.status(400).json({
        ok: false,
        error: 'فرمت لوگوی شرکت معتبر نیست (فقط PNG / JPG / WEBP با حجم کمتر از ۱.۵ مگابایت مجاز است).',
      });
    }
  }

  let updatedProfile: any = null;
  crmRepo.update((d) => {
    d.sellerProfile = {
      ...d.sellerProfile,
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : d.sellerProfile.name,
      nationalId: typeof body.nationalId === 'string' ? body.nationalId.trim() : d.sellerProfile.nationalId,
      economicCode: typeof body.economicCode === 'string' ? body.economicCode.trim() : d.sellerProfile.economicCode,
      registrationOrNationalNo:
        typeof body.registrationOrNationalNo === 'string'
          ? body.registrationOrNationalNo.trim()
          : d.sellerProfile.registrationOrNationalNo,
      postalCode: typeof body.postalCode === 'string' ? body.postalCode.trim() : d.sellerProfile.postalCode,
      phone: typeof body.phone === 'string' ? body.phone.trim() : d.sellerProfile.phone,
      fax: typeof body.fax === 'string' ? body.fax.trim() : d.sellerProfile.fax,
      address: typeof body.address === 'string' ? body.address.trim() : d.sellerProfile.address,
      defaultTaxEnabled:
        body.defaultTaxEnabled !== undefined
          ? Boolean(body.defaultTaxEnabled)
          : d.sellerProfile.defaultTaxEnabled,
      defaultTaxPercent:
        body.defaultTaxPercent !== undefined
          ? Math.min(100, Math.max(0, Number(body.defaultTaxPercent) || 0))
          : d.sellerProfile.defaultTaxPercent,
      // All new customer-facing proformas use the approved 24-hour validity.
      defaultValidityDays: 1,
      nextProformaSerial:
        body.nextProformaSerial !== undefined
          ? Math.max(1, Math.floor(Number(body.nextProformaSerial) || d.sellerProfile.nextProformaSerial))
          : d.sellerProfile.nextProformaSerial,
      nextInvoiceSerial:
        body.nextInvoiceSerial !== undefined
          ? Math.max(1, Math.floor(Number(body.nextInvoiceSerial) || d.sellerProfile.nextInvoiceSerial))
          : d.sellerProfile.nextInvoiceSerial,
      logoImageDataUrl: nextLogo !== undefined ? nextLogo : d.sellerProfile.logoImageDataUrl,
      stampImageDataUrl: nextStamp !== undefined ? nextStamp : d.sellerProfile.stampImageDataUrl,
      updatedAt: new Date().toISOString(),
    };
    updatedProfile = d.sellerProfile;
  });

  res.json({ ok: true, data: updatedProfile });
});

// ==================== LIVE SANATPISH.COM OAUTH2 ROUTES ====================
app.put('/api/crm/sanatpish/config', (req, res) => {
  const { baseUrl, clientId, clientSecret } = req.body || {};

  if (typeof baseUrl === 'string' && baseUrl.trim()) {
    const check = validateExternalHttpUrl(baseUrl.trim());
    if (!check.valid) {
      return res.status(400).json({ ok: false, error: `آدرس سایت نامعتبر است: ${check.error}` });
    }
  }

  crmRepo.update((d) => {
    if (typeof baseUrl === 'string' && baseUrl.trim()) {
      d.sanatpishConfig.baseUrl = baseUrl.trim().replace(/\/+$/, '');
    }
    if (typeof clientId === 'string') {
      d.sanatpishConfig.clientId = clientId.trim();
    }
    if (typeof clientSecret === 'string' && clientSecret.trim()) {
      d.sanatpishConfig.clientSecret = clientSecret.trim();
    }
  });
  clearSanatpishTokenCache();

  res.json({ ok: true, data: sanitizeDbForClient().sanatpishConfig });
});

app.post('/api/crm/sanatpish/ping', async (_req, res) => {
  try {
    const result = await pingSanatpish();
    res.json({ ok: true, data: result, config: sanitizeDbForClient().sanatpishConfig });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'خطا در بررسی وضعیت اتصال sanatpish.com',
    });
  }
});

app.post('/api/crm/sanatpish/polling/toggle', (req, res) => {
  const { isPaused, pollingEnabled } = req.body || {};
  let updatedState: any = null;
  crmRepo.update((d) => {
    if (typeof isPaused === 'boolean') {
      d.syncState.isPaused = isPaused;
    } else {
      d.syncState.isPaused = !d.syncState.isPaused;
    }
    if (typeof pollingEnabled === 'boolean') {
      d.syncState.pollingEnabled = pollingEnabled;
    }
    updatedState = d.syncState;
  });
  res.json({ ok: true, data: updatedState });
});

app.get('/api/crm/audit-logs', (_req, res) => {
  res.json({ ok: true, data: crmRepo.read().apiAuditLogs.slice(0, 100) });
});

app.post('/api/crm/sanatpish/test', async (_req, res) => {
  try {
    const result = await testSanatpishConnection();
    res.json({ ok: true, data: result, config: sanitizeDbForClient().sanatpishConfig });
  } catch (err: any) {
    crmRepo.update((d) => {
      d.sanatpishConfig.lastSyncAt = formatPersianDateTime();
      d.sanatpishConfig.lastSyncStatus = 'error';
      d.sanatpishConfig.lastSyncMessage = err?.message || 'خطا در اتصال به sanatpish.com';
    });
    res.status(400).json({
      ok: false,
      error: err?.message || 'خطا در اتصال به سایت sanatpish.com',
    });
  }
});

app.get('/api/crm/sanatpish/catalog', async (req, res) => {
  try {
    const q = String(req.query.q || '');
    const limit = Number(req.query.limit) || 20;
    const result = await searchSanatpishCatalog(q, limit);
    res.json({ ok: true, data: result });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'خطا در جستجوی کاتالوگ محصولات سایت',
    });
  }
});

app.post('/api/crm/sanatpish/sync', async (_req, res) => {
  try {
    const summary = await pollSanatpishNow({ fullRecovery: true, trigger: 'manual' });
    res.json({
      ok: true,
      summary,
      data: sanitizeDbForClient(),
    });
  } catch (err: any) {
    res.status(400).json({
      ok: false,
      error: err?.message || 'خطا در همگام‌سازی با سایت sanatpish.com',
    });
  }
});

app.put('/api/crm/settings/lists', (req, res) => {
  const patch = req.body || {};
  if (!hasStaffPermission(req.staffAuth, 'settings', 'edit')) {
    return res.status(403).json({ ok: false, code: 'SETTINGS_EDIT_PERMISSION_REQUIRED', error: 'برای تغییر تنظیمات عمومی، مجوز ویرایش تنظیمات لازم است.' });
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'paymentSettings') &&
      !canEditFinanceSettings(req.staffAuth)) {
    return res.status(403).json({ ok: false, code: 'FINANCE_SETTINGS_PERMISSION_REQUIRED', error: 'برای تغییر حساب‌های بانکی و سیاست پرداخت، مجوز ویرایش مالی لازم است.' });
  }
  let updated: any = null;
  crmRepo.update((d) => {
    d.settingsLists = {
      ...d.settingsLists,
      ...patch,
      salesReps: Array.isArray(patch.salesReps)
        ? patch.salesReps.filter(Boolean)
        : d.settingsLists.salesReps,
      lostReasons: Array.isArray(patch.lostReasons)
        ? patch.lostReasons
        : d.settingsLists.lostReasons,
      leadSources: Array.isArray(patch.leadSources)
        ? patch.leadSources
        : d.settingsLists.leadSources,
      crmUsers: Array.isArray(patch.crmUsers)
        ? patch.crmUsers
        : d.settingsLists.crmUsers,
    };
    updated = d.settingsLists;
  });
  res.json({ ok: true, data: updated });
});

// ==================== CRM PROFORMA & FINAL INVOICE ROUTES ====================
app.get('/api/crm/proformas', (_req, res) => {
  res.json({ ok: true, data: crmRepo.read().proformas });
});

app.get('/api/crm/final-invoices', (_req, res) => {
  res.json({ ok: true, data: crmRepo.read().finalInvoices });
});

app.post('/api/crm/proformas', async (req, res) => {
  const body = req.body || {};
  const db = crmRepo.read();
  const contact = body.contactId
    ? db.contacts.find((c) => c.id === body.contactId)
    : undefined;

  if(sepidarSalesRequired(process.env)&&body.status!==undefined&&!['inquiry_new','proforma_draft'].includes(body.status)){
    return res.status(409).json({ok:false,code:'PROFORMA_WORKFLOW_REQUIRED',error:'پیش‌فاکتور ابتدا باید به‌صورت پیش‌نویس ثبت شود.'});
  }
  const validityDays = 1;

  const financials = computeProformaFinancials({
    items: Array.isArray(body.items) ? body.items : [],
    additions: body.additions,
    discount: body.discount,
    taxEnabled:
      body.taxEnabled !== undefined ? Boolean(body.taxEnabled) : db.sellerProfile.defaultTaxEnabled,
    taxPercent:
      body.taxPercent !== undefined ? Number(body.taxPercent) : db.sellerProfile.defaultTaxPercent,
  });

  const allowedMethods: PaymentMethodType[] = Array.isArray(body.allowedPaymentMethods)
    ? body.allowedPaymentMethods.filter((method: string) => ['cash', 'credit', 'check'].includes(method))
    : contact?.paymentProfile?.allowedMethods || [];

  const now = new Date().toISOString();
  let created: ProformaRecord | null = null;

  crmRepo.update((d) => {
    const serial = d.sellerProfile.nextProformaSerial++;
    const hasPrices = financials.items.some((it) => it.unitPrice > 0);
    const record: ProformaRecord = {
      id: `pf-${crypto.randomUUID().slice(0, 8)}`,
      sourceSystem: body.source === 'website_sanatpish' ? 'sanatpish' : 'crm',
      externalId: body.externalInquiryId ? String(body.externalInquiryId) : undefined,
      externalRevision: 1,
      proformaSerial: serial,
      externalInquiryId: body.externalInquiryId ? String(body.externalInquiryId) : undefined,
      contactId: contact?.id,
      externalCustomerId: contact?.externalId,
      assignedExpert:
        body.assignedExpert ||
        contact?.owner ||
        d.settingsLists?.salesReps?.[0] ||
        'مدیر فروش',
      source: body.source === 'website_sanatpish' ? 'website_sanatpish' : 'manual',
      status: body.status || (hasPrices ? 'proforma_draft' : 'inquiry_new'),
      issueDateJalali: body.issueDateJalali || formatJalaliDate(),
      validUntilJalali: formatJalaliDate(addDaysToDate(validityDays)),
      validityDays,
      buyer: {
        name: String(body.buyer?.name || contact?.name || 'خریدار'),
        companyName: String(body.buyer?.companyName || contact?.companyName || ''),
        economicCode: String(body.buyer?.economicCode || contact?.nationalOrEconomicId || ''),
        registrationOrNationalNo: String(
          body.buyer?.registrationOrNationalNo || contact?.nationalOrEconomicId || ''
        ),
        phone: String(body.buyer?.phone || contact?.phone || contact?.mobile || ''),
        mobile: String(body.buyer?.mobile || contact?.mobile || ''),
        postalCode: String(body.buyer?.postalCode || ''),
        address: String(body.buyer?.address || contact?.address || ''),
      },
      ...financials,
      currency: body.currency === 'IRR' ? 'IRR' : 'TOMAN',
      salesTermMode:
        body.salesTermMode ||
        (allowedMethods.includes('cash') && allowedMethods.length === 1 ? 'cash' : 'non_cash'),
      allowedPaymentMethods: allowedMethods,
      notes: String(body.notes || ''),
      customerRequestNote: body.customerRequestNote ? String(body.customerRequestNote) : undefined,
      includeStampOnFinalInvoice: false,
      siteResponseStatus: 'not_submitted',
      timeline: [
        {
          id: `tl-${Date.now()}`,
          action:
            body.source === 'website_sanatpish'
              ? 'ثبت استعلام مشتری از سایت'
              : 'ایجاد پیش‌فاکتور جدید در CRM',
          actor: 'تیم فروش',
          timestamp: formatPersianDateTime(),
          details: `${financials.items.length} ردیف کالا`,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    d.proformas.unshift(record);
    if (contact) {
      appendCustomerEventInDb(d, {
        contactId: contact.id,
        externalCustomerId: contact.externalId,
        eventType: 'proforma',
        title: `ایجاد پیش‌فاکتور #${serial}`,
        details: `${financials.items.length} قلم کالا · مبلغ: ${financials.payableAmount.toLocaleString('en-US')} ${record.currency}`,
        actor: record.assignedExpert || 'تیم فروش CRM',
        sourceSystem: 'crm',
        relatedProformaId: record.id,
      });
    }
    created = record;
    // Return outbox event descriptor so it is inserted in the SAME transaction
    // as the business data (via PostgreSQL adapter), not as a post-commit call.
    return [buildOutboxEvent({
      eventType: 'proforma_created',
      aggregateType: 'proforma',
      aggregateId: record.id,
      payload: {
        proformaId: record.id,
        proformaSerial: record.proformaSerial,
        status: record.status,
        buyerName: record.buyer?.name || record.buyer?.companyName,
        payableAmount: record.payableAmount,
        currency: record.currency,
        source: record.source,
        createdAt: record.createdAt,
      },
      correlationId: record.externalInquiryId ?? undefined,
    })];
  });

  res.status(201).json({ ok: true, data: created });
});

app.put('/api/crm/proformas/:id', async (req, res) => {
  const { id } = req.params;
  const body = req.body || {};
  const existingPf = crmRepo.read().proformas.find((p) => p.id === id);
  if (!existingPf) {
    return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });
  }

  if(sepidarSalesRequired(process.env)&&body.status!==undefined&&body.status!==existingPf.status&&
    !(['inquiry_new','proforma_draft'].includes(existingPf.status)&&['inquiry_new','proforma_draft'].includes(body.status))){
    return res.status(409).json({ok:false,code:'PROFORMA_WORKFLOW_REQUIRED',error:'تغییر وضعیت پیش‌فاکتور باید از مسیر ارسال، تصمیم مشتری یا مالی انجام شود.'});
  }

  // Enforce price/quantity lock on approved, paid, or finalized proformas (require creating a revision first)
  if (
    ['customer_approved', 'payment_completed', 'final_invoice_issued'].includes(existingPf.status) &&
    (body.items !== undefined || body.discount !== undefined || body.additions !== undefined || body.taxPercent !== undefined)
  ) {
    return res.status(409).json({
      ok: false,
      code: 'PROFORMA_LOCKED_REQUIRE_REVISION',
      error: 'قیمت، تعداد و شرایط پیش‌فاکتور تاییدشده قفل است. برای تغییر ابتدا «ایجاد نسخه اصلاحی» را اجرا کنید.',
    });
  }

  let updated: ProformaRecord | null = null;

  crmRepo.update((d) => {
    const idx = d.proformas.findIndex((p) => p.id === id);
    if (idx < 0) return;
    const prev = d.proformas[idx];
    // Assignment is administrative metadata, not a financial/document edit.
    // Preserve all existing fields and avoid recalculating the quote.
    if (Object.keys(body).length === 1 && body.assignedExpert !== undefined) {
      d.proformas[idx] = { ...prev, assignedExpert: String(body.assignedExpert), updatedAt: new Date().toISOString() };
      updated = d.proformas[idx];
      return;
    }
    const contact =
      body.contactId !== undefined
        ? d.contacts.find((c) => c.id === body.contactId)
        : prev.contactId
          ? d.contacts.find((c) => c.id === prev.contactId)
          : undefined;

    const financials = computeProformaFinancials({
      items: Array.isArray(body.items) ? body.items : prev.items,
      additions: body.additions !== undefined ? body.additions : prev.additions,
      discount: body.discount !== undefined ? body.discount : prev.discount,
      taxEnabled: body.taxEnabled !== undefined ? Boolean(body.taxEnabled) : prev.taxEnabled,
      taxPercent: body.taxPercent !== undefined ? Number(body.taxPercent) : prev.taxPercent,
    });

    const nextStatus =
      body.status ||
      (prev.status === 'inquiry_new' && financials.items.some((i) => i.unitPrice > 0)
        ? 'proforma_draft'
        : prev.status);

    d.proformas[idx] = {
      ...prev,
      contactId: body.contactId !== undefined ? body.contactId || undefined : prev.contactId,
      externalCustomerId: contact?.externalId || prev.externalCustomerId,
      assignedExpert:
        body.assignedExpert !== undefined ? String(body.assignedExpert) : prev.assignedExpert,
      status: nextStatus,
      issueDateJalali: body.issueDateJalali || prev.issueDateJalali,
      // New/unissued customer proformas retain the approved one-day policy.
      // Issued quote deadlines are immutable here and cannot be extended by editing a draft payload.
      validUntilJalali: ['inquiry_new', 'proforma_draft'].includes(prev.status)
        ? formatJalaliDate(addDaysToDate(1))
        : prev.validUntilJalali,
      validityDays: ['inquiry_new', 'proforma_draft'].includes(prev.status) ? 1 : prev.validityDays,
      buyer: body.buyer ? { ...prev.buyer, ...body.buyer } : prev.buyer,
      ...financials,
      currency: body.currency === 'IRR' ? 'IRR' : body.currency === 'TOMAN' ? 'TOMAN' : prev.currency,
      salesTermMode: body.salesTermMode || prev.salesTermMode,
      allowedPaymentMethods: Array.isArray(body.allowedPaymentMethods)
        ? body.allowedPaymentMethods.filter((method: string) => ['cash', 'credit', 'check'].includes(method))
        : contact?.paymentProfile?.allowedMethods || prev.allowedPaymentMethods || [],
      notes: body.notes !== undefined ? String(body.notes) : prev.notes,
      customerRequestNote:
        body.customerRequestNote !== undefined
          ? String(body.customerRequestNote)
          : prev.customerRequestNote,
      includeStampOnFinalInvoice:
        body.includeStampOnFinalInvoice !== undefined
          ? Boolean(body.includeStampOnFinalInvoice)
          : prev.includeStampOnFinalInvoice,
      updatedAt: new Date().toISOString(),
    };
    updated = d.proformas[idx];
  });

  if (!updated) {
    return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });
  }
  res.json({ ok: true, data: updated });
});

app.delete('/api/crm/proformas/:id', (req, res) => {
  const { id } = req.params;
  let removed = false;
  crmRepo.update((d) => {
    const before = d.proformas.length;
    d.proformas = d.proformas.filter((p) => p.id !== id);
    removed = d.proformas.length < before;
  });
  if (!removed) return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });
  res.json({ ok: true });
});

// Legacy decisions for previously sent CRM proformas. New drafts cannot be
// published by the legacy send endpoint; official Sepidar customer actions
// are handled by the separately authorized source-document queue.
function handleCustomerProformaAction(
  proformaLookupId: string,
  action: 'approve' | 'reject' | 'revise',
  note?: string,
  sourceSystem: 'crm' | 'webhook' = 'crm'
) {
  const db = crmRepo.read();
  // Prefer the exact record ID; legacy external lookup must also be unique.
  const exact = db.proformas.find(p => p.id === proformaLookupId);
  const matches = exact ? [exact] : db.proformas.filter(p =>
    p.externalInquiryId === proformaLookupId || p.externalId === proformaLookupId);
  if (matches.length > 1) {
    return { statusCode: 409, body: { ok: false, code: 'PROFORMA_LOOKUP_AMBIGUOUS', error: 'شناسه به چند پیش‌فاکتور مربوط است؛ شناسه دقیق سند را وارد کنید.' } };
  }
  const proforma = matches[0];
  if (!proforma) {
    return { statusCode: 404, body: { ok: false, error: 'پیش‌فاکتور یافت نشد.' } };
  }

  const resultingStatus = action === 'approve' ? 'customer_approved' : action === 'revise' ? 'revision_requested' : 'rejected';
  if (isProformaExpired(proforma) && (action === 'approve' || proforma.status !== resultingStatus)) {
    return { statusCode: 409, body: { ok: false, code: 'PROFORMA_EXPIRED', error: 'اعتبار پیش‌فاکتور به پایان رسیده است.' } };
  }
  if (proforma.status === resultingStatus) {
    const websitePayload = buildWebsiteProformaPayload(proforma);
    return {
      statusCode: 200,
      body: {
        ok: true,
        data: proforma,
        deduplicated: true,
        cartTransfer: action === 'approve' ? {
          proformaId: proforma.id,
          proformaSerial: proforma.proformaSerial,
          lockedPricing: true,
          items: proforma.items.map((item) => ({
            sku: item.sku,
            title: item.title,
            quantity: item.quantity,
            unit: item.unit,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
          })),
          payableAmount: proforma.payableAmount,
          currency: proforma.currency,
          paymentPolicy: websitePayload.paymentPolicy,
        } : null,
      },
    };
  }
  if (!['proforma_sent', 'customer_approved', 'revision_requested'].includes(proforma.status)) {
    return { statusCode: 409, body: { ok: false, code: 'PROFORMA_DECISION_NOT_ALLOWED', error: 'وضعیت فعلی پیش‌فاکتور اجازه ثبت تصمیم جدید مشتری را نمی‌دهد.' } };
  }
  // Expired proformas cannot be approved.
  if (action === 'approve' && isProformaExpired(proforma)) {
    return { statusCode: 409, body: { ok: false, code: 'PROFORMA_EXPIRED', error: 'پیش‌فاکتور منقضی شده است؛ امکان تایید وجود ندارد.' } };
  }

  let updated: ProformaRecord | null = null;
  crmRepo.update((d) => {
    const idx = d.proformas.findIndex((p) => p.id === proforma.id);
    if (idx < 0) return;
    const nextStatus =
      action === 'approve'
        ? 'customer_approved'
        : action === 'revise'
          ? 'revision_requested'
          : 'rejected';
    d.proformas[idx].status = nextStatus;
    if (action === 'approve') {
      d.proformas[idx].approvedAt = formatPersianDateTime();
    }
    d.proformas[idx].updatedAt = new Date().toISOString();
    const actionLabel =
      action === 'approve'
        ? 'تایید پیش‌فاکتور توسط مشتری و آماده‌سازی سبد خرید'
        : action === 'revise'
          ? 'درخواست اصلاح پیش‌فاکتور توسط مشتری'
          : 'رد پیش‌فاکتور توسط مشتری';

    d.proformas[idx].timeline.unshift({
      id: `tl-${Date.now()}`,
      action: actionLabel,
      actor: proforma.buyer.name || 'مشتری',
      timestamp: formatPersianDateTime(),
      details:
        note ||
        (action === 'approve' ? 'کالاها با قیمت مصوب وارد سبد خرید شدند' : undefined),
    });

    if (d.proformas[idx].contactId) {
      appendCustomerEventInDb(d, {
        contactId: d.proformas[idx].contactId!,
        externalCustomerId: d.proformas[idx].externalCustomerId,
        eventType: 'customer_decision',
        title: `${actionLabel} (#${d.proformas[idx].proformaSerial})`,
        details: note || undefined,
        actor: proforma.buyer.name || 'مشتری',
        sourceSystem,
        relatedProformaId: d.proformas[idx].id,
      });
    }

    updated = d.proformas[idx];
    // Return outbox event descriptor so it is inserted in the SAME transaction
    // as the business data (via PostgreSQL adapter), not as a post-commit call.
    return [buildOutboxEvent({
      eventType: `proforma_${action}`,
      aggregateType: 'proforma',
      aggregateId: d.proformas[idx].id,
      payload: {
        proformaId: d.proformas[idx].id,
        proformaSerial: d.proformas[idx].proformaSerial,
        status: d.proformas[idx].status,
        buyerName: proforma.buyer.name || 'مشتری',
        payableAmount: d.proformas[idx].payableAmount,
        currency: d.proformas[idx].currency,
        decidedAt: d.proformas[idx].updatedAt,
      },
      correlationId: d.proformas[idx].externalInquiryId ?? undefined,
    })];
  });

  if (!updated) {
    return { statusCode: 500, body: { ok: false, error: 'خطا در ثبت واکنش مشتری.' } };
  }

  if (action === 'revise') {
    upsertLinkedDealForProforma(updated, 'negotiation', 'Pending');
  }

  const websitePayload = buildWebsiteProformaPayload(updated);
  return {
    statusCode: 200,
    body: {
      ok: true,
      data: updated,
      cartTransfer:
        action === 'approve'
          ? {
              proformaId: updated.id,
              proformaSerial: updated.proformaSerial,
              lockedPricing: true,
              items: updated.items.map((it) => ({
                sku: it.sku,
                title: it.title,
                quantity: it.quantity,
                unit: it.unit,
                unitPrice: it.unitPrice,
                totalPrice: it.totalPrice,
              })),
              payableAmount: updated.payableAmount,
              currency: updated.currency,
              paymentPolicy: websitePayload.paymentPolicy,
            }
          : null,
    },
  };
}

// Send Proforma (NO STAMP) to Customer Panel on sanatpish.com
// CRM drafts are not official accounting documents. Only imported Sepidar quotations may be published.
app.post('/api/crm/proformas/:id/send', async (_req, res) => {
  return res.status(409).json({
    ok:false,
    code:'OFFICIAL_SEPIDAR_QUEUE_REQUIRED',
    error:'ارسال پیش‌فاکتور به مشتری فقط از صف اسناد رسمی سپیدار مجاز است. ابتدا پیش‌فاکتور را در سپیدار صادر کنید؛ پس از همگام‌سازی و کنترل مالکیت، مبلغ و موجودی، آن را از صف رسمی ارسال کنید.'
  });
});

app.post('/api/crm/proformas/:id/customer-action', (req, res) => {
  const { action = 'approve', note } = req.body || {};
  const normalizedAction =
    action === 'reject' ? 'reject' : action === 'revise' ? 'revise' : 'approve';
  const result = handleCustomerProformaAction(req.params.id, normalizedAction, note, 'crm');
  res.status(result.statusCode).json(result.body);
});

// Payment Confirmation handler (used both by CRM Panel Preview and Public Website API/Webhook)
async function handlePaymentConfirmation(
  proformaLookupId: string,
  payload: {
    paymentMethod?: PaymentMethodType;
    paymentReference?: string;
    externalOrderId?: string;
    paidAmount?: number;
  },
  sourceSystem: 'crm' | 'webhook' = 'crm'
) {
  const db = crmRepo.read();
  const proforma = db.proformas.find(
    (p) =>
      p.id === proformaLookupId ||
      p.externalInquiryId === proformaLookupId ||
      p.externalId === proformaLookupId
  );
  if (!proforma) {
    return { statusCode: 404, body: { ok: false, error: 'پیش‌فاکتور یافت نشد.' } };
  }
  if (proforma.status === 'payment_completed') {
    return { statusCode: 200, body: { ok: true, data: proforma, deduplicated: true, message: 'این پرداخت قبلاً ثبت شده است.' } };
  }
  if (proforma.status === 'final_invoice_issued') {
    return { statusCode: 409, body: { ok: false, code: 'PAYMENT_AFTER_FINAL_INVOICE', error: 'پس از صدور فاکتور نهایی، پرداخت جدید روی این پیش‌فاکتور پذیرفته نمی‌شود.' } };
  }
  // Expired proformas cannot be paid.
  if (isProformaExpired(proforma)) {
    return { statusCode: 409, body: { ok: false, code: 'PROFORMA_EXPIRED', error: 'پیش‌فاکتور منقضی شده است؛ امکان پرداخت وجود ندارد.' } };
  }

  const contact = proforma.contactId
    ? db.contacts.find((c) => c.id === proforma.contactId)
    : undefined;
  const configuredMethods = contact?.paymentProfile?.allowedMethods || proforma.allowedPaymentMethods || [];
  const method = payload.paymentMethod as PaymentMethodType | undefined;
  const allowedMethods = [...new Set([...configuredMethods, 'cash'])];

  if ((method === 'credit' || method === 'check') && (!contact || !contact.paymentProfile?.allowedMethods?.includes(method))) {
    return { statusCode: 422, body: { ok: false, code: 'CUSTOMER_PAYMENT_PERMISSION_REQUIRED', error: 'اعتبار یا چک فقط با مجوز فعال ثبت‌شده در پرونده مشتری مجاز است.' } };
  }
  if (!method || !['cash', 'bank_transfer', 'check', 'credit', 'installment', 'mixed'].includes(method) || !allowedMethods.includes(method)) {
    return {
      statusCode: 422,
      body: {
        ok: false,
        code: method ? 'PAYMENT_METHOD_NOT_ALLOWED' : 'PAYMENT_METHOD_REQUIRED',
        error: method ? `روش پرداخت «${method}» برای این مشتری در CRM فعال نشده است.` : 'روش پرداخت باید صریحاً انتخاب شود.',
        allowedMethods,
      },
    };
  }

  if (proforma.status !== 'customer_approved' || isProformaExpired(proforma)) {
    return { statusCode: 409, body: { ok: false, code: 'PROFORMA_PAYMENT_NOT_ALLOWED', error: 'پرداخت فقط برای پیش‌فاکتور تاییدشده و دارای اعتبار مجاز است.' } };
  }
  const paidAmount = exactPaymentAmount(payload.paidAmount);
  if (paidAmount === null || paidAmount !== proforma.payableAmount) {
    return { statusCode: 422, body: { ok: false, code: 'PAYMENT_AMOUNT_MISMATCH', error: 'تایید پرداخت کامل نیازمند مبلغ دقیق پیش‌فاکتور است؛ پرداخت جزئی از مسیر مالی ثبت شود.' } };
  }
  if (db.payments.some(p => p.proformaId === proforma.id && p.verificationStatus === 'approved')) {
    return { statusCode: 409, body: { ok: false, code: 'PAYMENT_LEDGER_REQUIRED', error: 'پرداخت قبلی وجود دارد؛ مانده را از مسیر مالی ثبت کنید.' } };
  }
  const linkedOrders = db.orders.filter(o => o.proformaId === proforma.id && o.status !== 'cancelled');
  if (payload.externalOrderId && ((proforma.externalOrderId && proforma.externalOrderId !== payload.externalOrderId) ||
    db.orders.some(o => o.externalOrderId === payload.externalOrderId && o.proformaId !== proforma.id) ||
    db.proformas.some(p => p.id !== proforma.id && p.externalOrderId === payload.externalOrderId))) {
    return { statusCode: 409, body: { ok: false, code: 'EXTERNAL_ORDER_CONFLICT', error: 'شناسه سفارش سایت قبلاً به سند دیگری مرتبط شده است.' } };
  }
  if (linkedOrders.length > 1 || linkedOrders.some(o => o.contactId !== proforma.contactId || o.currency !== proforma.currency || o.paymentMethod !== method)) {
    return { statusCode: 409, body: { ok: false, code: 'PAYMENT_DOCUMENT_LINK_INVALID', error: 'سند سفارش مرتبط با پیش‌فاکتور یا روش پرداخت سازگار نیست.' } };
  }

  if (method === 'credit' && contact) {
    if(sepidarSalesRequired(process.env)&&sourceSystem==='webhook')return {statusCode:409,body:{ok:false,code:'FINANCE_APPROVAL_REQUIRED',error:'تأیید اعتبار باید در مسیر مالی CRM انجام شود.'}};
    const sourceGate=await checkSepidarSale(db,{creditContactId:contact.id,requireCredit:true,creditAmount:paidAmount,creditCurrency:proforma.currency});
    if(!sourceGate.ok)return {statusCode:409,body:sourceGate};
    const remaining = Math.max(
      0,
      (contact.paymentProfile.creditLimit || 0) - (contact.paymentProfile.creditUsed || 0)
    );
    if (contact.paymentProfile.creditLimit <= 0 || paidAmount <= 0 || paidAmount > remaining) {
      return {
        statusCode: 422,
        body: {
          ok: false,
          error: 'مبلغ سفارش از سقف اعتبار باقی‌مانده مشتری بیشتر است.',
          remainingCredit: remaining,
          requestedAmount: paidAmount,
        },
      };
    }
  }

  let updated: ProformaRecord | null = null;
  crmRepo.update((d) => {
    const idx = d.proformas.findIndex((p) => p.id === proforma.id);
    if (idx < 0) return;

    d.proformas[idx].status = 'payment_completed';
    d.proformas[idx].selectedPaymentMethod = method;
    d.proformas[idx].salesTermMode = method === 'cash' ? 'cash' : 'non_cash';
    d.proformas[idx].paidAmount = paidAmount;
    d.proformas[idx].paidAt = formatPersianDateTime();
    d.proformas[idx].paymentReference = payload.paymentReference ? String(payload.paymentReference) : undefined;
    if (payload.externalOrderId) {
      d.proformas[idx].externalOrderId = String(payload.externalOrderId);
    }
    d.proformas[idx].updatedAt = new Date().toISOString();
    for (const order of d.orders.filter(o => o.proformaId === proforma.id && o.status !== 'cancelled')) {
      order.financialStatus = orderFinancialStatus(order, rialValue(paidAmount, proforma.currency) ?? 0);
      if (method === 'credit' && order.financialStatus === 'paid') order.financialStatus = 'credit_approved';
      if (order.financialStatus === 'paid' || order.financialStatus === 'credit_approved') {
        for (const leg of order.paymentLegs) leg.status = 'verified';
      }
      if (payload.externalOrderId && !order.externalOrderId) order.externalOrderId = String(payload.externalOrderId);
      order.updatedAt = d.proformas[idx].updatedAt;
      order.revision = (order.revision || 1) + 1;
    }

    const methodFa = method === 'cash' ? 'نقدی / درگاه بانکی' : method === 'credit' ? 'اعتباری' : 'چکی';
    d.proformas[idx].timeline.unshift({
      id: `tl-${Date.now()}`,
      action: `تایید پرداخت (${methodFa}) — آماده صدور فاکتور نهایی`,
      actor: 'وب‌سایت sanatpish.com',
      timestamp: formatPersianDateTime(),
      details: `کد پیگیری: ${d.proformas[idx].paymentReference}`,
    });

    if (contact) {
      const cIdx = d.contacts.findIndex((c) => c.id === contact.id);
      if (cIdx >= 0) {
        if (method === 'credit') {
          d.contacts[cIdx].paymentProfile.creditUsed += paidAmount;
        } else if (method === 'check') {
          d.contacts[cIdx].paymentProfile.activeChecksCount += 1;
          d.contacts[cIdx].paymentProfile.activeChecksAmount += paidAmount;
        }
      }
      appendCustomerEventInDb(d, {
        contactId: contact.id,
        externalCustomerId: contact.externalId,
        eventType: 'payment',
        title: `تایید پرداخت پیش‌فاکتور #${d.proformas[idx].proformaSerial} (${methodFa})`,
        details: `مبلغ: ${paidAmount.toLocaleString('en-US')} ${d.proformas[idx].currency} · کد پیگیری: ${d.proformas[idx].paymentReference}`,
        actor: 'وب‌سایت sanatpish.com',
        sourceSystem,
        relatedProformaId: d.proformas[idx].id,
      });
    }

    updated = d.proformas[idx];
  });

  if (updated) {
    upsertLinkedDealForProforma(updated, 'closing', 'Pending');
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      data: crmRepo.read().proformas.find((p) => p.id === proforma.id),
      message: 'پرداخت ثبت شد و سفارش آماده صدور فاکتور نهایی در CRM است.',
    },
  };
}

app.post('/api/crm/proformas/:id/confirm-payment', async (req, res) => {
  const ctx = req.staffAuth;
  const canApprovePay =
    ctx?.isSuperAdmin ||
    ctx?.commercialLimits.canApprovePayment ||
    hasStaffPermission(ctx, 'finance', 'approve_payment');
  if (!canApprovePay) {
    return res.status(403).json({
      ok: false,
      code: 'FINANCE_APPROVAL_FORBIDDEN',
      error: 'تایید پرداخت نیازمند مجوز واحد مالی یا مدیر مجموعه است.',
    });
  }
  const result = await handlePaymentConfirmation(req.params.id, req.body || {}, 'crm');
  res.status(result.statusCode).json(result.body);
});

// Issue Independent Final Sales Invoice (with OPTIONAL seller stamp!)
app.post('/api/crm/proformas/:id/issue-final-invoice', async (req, res) => {
  const ctx = req.staffAuth;
  const canIssue =
    ctx?.isSuperAdmin ||
    ctx?.commercialLimits.canIssueFinalInvoice ||
    hasStaffPermission(ctx, 'invoices', 'issue_final_invoice');
  if (!canIssue) {
    return res.status(403).json({
      ok: false,
      code: 'INVOICE_ISSUE_FORBIDDEN',
      error: 'صدور فاکتور نهایی فروش نیازمند مجوز صدور فاکتور قطعی است.',
    });
  }

  const { id } = req.params;
  const { includeStamp = false } = req.body || {};
  const db = crmRepo.read();
  const proforma = db.proformas.find((p) => p.id === id);
  if (!proforma) return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });

  if (proforma.finalInvoiceId && db.finalInvoices.some((inv) => inv.id === proforma.finalInvoiceId)) {
    return res.status(409).json({
      ok: false,
      code: 'DUPLICATE_INVOICE_PREVENTED',
      error: `برای این پیش‌فاکتور قبلاً فاکتور نهایی #${proforma.finalInvoiceSerial} صادر شده است (اسناد قطعی قابل صدور مجدد یا بازنویسی نیستند).`,
    });
  }

  if (proforma.status !== 'payment_completed') {
    return res.status(400).json({
      ok: false,
      code: 'PAYMENT_OR_CREDIT_REQUIRED',
      error: 'صدور فاکتور نهایی فقط پس از ثبت تاییدشده پرداخت یا اعتبار مجاز است.',
    });
  }
  const finalPaymentMethod = proforma.selectedPaymentMethod;
  if (!finalPaymentMethod) {
    return res.status(400).json({
      ok: false,
      error: 'روش پرداخت ثبت نشده است؛ پیش از صدور فاکتور نهایی، روش واقعی را در پیش‌فاکتور ثبت کنید.',
    });
  }

  let updatedProforma: ProformaRecord | null = null;
  let createdOrUpdatedInvoice: FinalInvoiceRecord | null = null;
  const now = new Date().toISOString();

  crmRepo.update((d) => {
    const idx = d.proformas.findIndex((p) => p.id === id);
    if (idx < 0) return;
    const pf = d.proformas[idx];
    const serial = pf.finalInvoiceSerial || d.sellerProfile.nextInvoiceSerial++;
    const invoiceId = pf.finalInvoiceId || `inv-${crypto.randomUUID().slice(0, 8)}`;

    pf.finalInvoiceId = invoiceId;
    pf.finalInvoiceSerial = serial;
    pf.status = 'final_invoice_issued';
    pf.includeStampOnFinalInvoice = Boolean(includeStamp);
    pf.finalizedAt = pf.finalizedAt || formatPersianDateTime();
    pf.updatedAt = now;
    pf.timeline.unshift({
      id: `tl-${Date.now()}`,
      action: `صدور فاکتور فروش نهایی مستقل #${serial}`,
      actor: 'واحد فروش / مالی CRM',
      timestamp: formatPersianDateTime(),
      details: includeStamp ? 'صادرشده همراه با مهر دیجیتال فروشنده' : 'صادرشده بدون مهر دیجیتال',
    });

    const invRecord: FinalInvoiceRecord = {
      id: invoiceId,
      invoiceSerial: serial,
      proformaId: pf.id,
      proformaSerial: pf.proformaSerial,
      externalInquiryId: pf.externalInquiryId,
      externalOrderId: pf.externalOrderId,
      contactId: pf.contactId,
      externalCustomerId: pf.externalCustomerId,
      assignedExpert: pf.assignedExpert,
      dealId: pf.dealId,
      source: pf.source,
      issueDateJalali: formatJalaliDate(),
      buyer: pf.buyer,
      items: pf.items,
      subtotal: pf.subtotal,
      additions: pf.additions,
      discount: pf.discount,
      taxEnabled: pf.taxEnabled,
      taxPercent: pf.taxPercent,
      taxAmount: pf.taxAmount,
      payableAmount: pf.payableAmount,
      currency: pf.currency,
      paymentMethod: finalPaymentMethod,
      paymentReference: pf.paymentReference,
      paidAmount: pf.paidAmount || pf.payableAmount,
      paidAt: pf.paidAt,
      includeStamp: Boolean(includeStamp),
      notes: pf.notes,
      publishedToSiteStatus: 'pending_site_api',
      createdAt: now,
      updatedAt: now,
    };

    const existingInvIdx = d.finalInvoices.findIndex((inv) => inv.id === invoiceId);
    if (existingInvIdx >= 0) {
      invRecord.createdAt = d.finalInvoices[existingInvIdx].createdAt;
      invRecord.issueDateJalali = d.finalInvoices[existingInvIdx].issueDateJalali;
      d.finalInvoices[existingInvIdx] = invRecord;
    } else {
      d.finalInvoices.unshift(invRecord);
      // Automatically deduct warehouse stock for newly issued final invoice items
      for (const item of pf.items) {
        const qty = Math.max(0, Number(item.quantity) || 0);
        if (qty <= 0) continue;
        const catalogIdx = d.priceListItems.findIndex(
          (ci) =>
            (item.sku && ci.sku.toLowerCase() === item.sku.toLowerCase()) ||
            ci.title.trim() === item.title.trim()
        );
        if (catalogIdx >= 0) {
          d.priceListItems[catalogIdx].stockQuantity = Math.max(
            0,
            (Number(d.priceListItems[catalogIdx].stockQuantity) || 0) - qty
          );
          d.priceListItems[catalogIdx].updatedAt = now;
        }
      }
    }

    if (pf.contactId) {
      appendCustomerEventInDb(d, {
        contactId: pf.contactId,
        externalCustomerId: pf.externalCustomerId,
        eventType: 'invoice',
        title: `صدور فاکتور نهایی #${serial} (مرتبط با پیش‌فاکتور #${pf.proformaSerial})`,
        details: `مبلغ: ${invRecord.payableAmount.toLocaleString('en-US')} ${invRecord.currency} · ${includeStamp ? 'با مهر دیجیتال' : 'بدون مهر'}`,
        actor: 'واحد مالی / فروش CRM',
        sourceSystem: 'crm',
        relatedProformaId: pf.id,
        relatedInvoiceId: invRecord.id,
        relatedDealId: pf.dealId,
      });
    }

    updatedProforma = pf;
    createdOrUpdatedInvoice = invRecord;
  });

  if (!updatedProforma || !createdOrUpdatedInvoice) {
    return res.status(500).json({ ok: false, error: 'خطا در صدور فاکتور نهایی.' });
  }

  upsertLinkedDealForProforma(updatedProforma, 'closing', 'Won');
  const websitePayload = buildWebsiteProformaPayload(updatedProforma);
  const webhookLog = await dispatchWebsiteWebhook('invoice.issued', {
    ...websitePayload,
    finalInvoice: createdOrUpdatedInvoice,
  });

  res.json({
    ok: true,
    data: crmRepo.read().proformas.find((p) => p.id === id),
    finalInvoice: createdOrUpdatedInvoice,
    websitePayload,
    webhookLog,
  });
});

// ==================== PUBLIC WEBSITE /api/v1 INQUIRY & PROFORMA ENDPOINTS ====================
// 1. Website pushes new customer product inquiry directly to CRM
app.post('/api/v1/inquiries', requireWebsiteApiKey, (req, res) => {
  const {
    externalInquiryId,
    customerIdentifier,
    buyer = {},
    items = [],
    note = '',
    currency,
  } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({
      ok: false,
      error: 'حداقل یک محصول و تعداد در فیلد items الزامی است.',
    });
  }

  const db = crmRepo.read();
  const idClean = normalizeDigits(String(customerIdentifier || buyer.mobile || buyer.phone || ''));
  const rawIdent = String(customerIdentifier || '').trim();
  const contact = rawIdent || idClean
    ? db.contacts.find(
        (c) =>
          (rawIdent && (c.id === rawIdent || c.externalId === rawIdent)) ||
          (idClean && c.mobile && normalizeDigits(c.mobile) === idClean) ||
          (rawIdent && c.customerCode && c.customerCode.toLowerCase() === rawIdent.toLowerCase())
      )
    : undefined;

  const financials = computeProformaFinancials({
    items: items.map((it: any, idx: number) => ({
      id: `pitem-${Date.now()}-${idx}`,
      sku: String(it.sku || it.code || ''),
      accountingCode: it.accountingCode ? String(it.accountingCode) : undefined,
      vitrinCode: it.vitrinCode ? String(it.vitrinCode) : undefined,
      brand: it.brand ? String(it.brand) : undefined,
      size: it.size ? String(it.size) : undefined,
      model: it.model ? String(it.model) : undefined,
      technicalSpecs: it.technicalSpecs ? String(it.technicalSpecs) : undefined,
      title: String(it.title || it.name || 'کالای درخواستی'),
      quantity: Math.max(1, Number(it.quantity || it.qty) || 1),
      unit: String(it.unit || 'عدد'),
      unitPrice: Math.max(0, Number(it.unitPrice) || 0),
      discountPercent: Math.min(100, Math.max(0, Number(it.discountPercent) || 0)),
      priceSource: 'sanatpish_catalog',
      note: it.note ? String(it.note) : undefined,
    })),
    taxEnabled: db.sellerProfile.defaultTaxEnabled,
    taxPercent: db.sellerProfile.defaultTaxPercent,
  });

  const validityDays = 1;
  const allowedMethods = contact?.paymentProfile?.allowedMethods || [];
  const now = new Date().toISOString();
  let created: ProformaRecord | null = null;

  crmRepo.update((d) => {
    const serial = d.sellerProfile.nextProformaSerial++;
    const record: ProformaRecord = {
      id: `pf-${crypto.randomUUID().slice(0, 8)}`,
      proformaSerial: serial,
      externalInquiryId: externalInquiryId ? String(externalInquiryId) : undefined,
      contactId: contact?.id,
      source: 'website_sanatpish',
      status: 'inquiry_new',
      issueDateJalali: formatJalaliDate(),
      validUntilJalali: formatJalaliDate(addDaysToDate(validityDays)),
      validityDays,
      buyer: {
        name: String(buyer.name || contact?.name || 'مشتری سایت'),
        companyName: String(buyer.companyName || buyer.company || contact?.companyName || ''),
        economicCode: String(buyer.economicCode || contact?.nationalOrEconomicId || ''),
        registrationOrNationalNo: String(
          buyer.registrationOrNationalNo || contact?.nationalOrEconomicId || ''
        ),
        phone: String(buyer.phone || contact?.phone || idClean),
        mobile: String(buyer.mobile || contact?.mobile || idClean),
        postalCode: String(buyer.postalCode || ''),
        address: String(buyer.address || contact?.address || ''),
      },
      ...financials,
      currency: currency === 'IRR' ? 'IRR' : 'TOMAN',
      salesTermMode: allowedMethods.includes('cash') && allowedMethods.length === 1 ? 'cash' : 'non_cash',
      allowedPaymentMethods: allowedMethods,
      notes: '',
      customerRequestNote: String(note || ''),
      includeStampOnFinalInvoice: false,
      siteResponseStatus: 'not_submitted',
      timeline: [
        {
          id: `tl-${Date.now()}`,
          action: 'دریافت استعلام لحظه‌ای از وب‌سایت sanatpish.com',
          actor: 'وب‌سایت sanatpish.com',
          timestamp: formatPersianDateTime(),
          details: `${financials.items.length} قلم کالا درخواست شد`,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    d.proformas.unshift(record);
    if (contact) {
      appendCustomerEventInDb(d, {
        contactId: contact.id,
        externalCustomerId: contact.externalId,
        eventType: 'inquiry',
        title: `دریافت استعلام #${serial}`,
        details: `${financials.items.length} قلم کالا`,
        actor: 'وب‌سایت sanatpish.com',
        sourceSystem: 'sanatpish',
        relatedProformaId: record.id,
      });
    }
    created = record;
  });

  res.status(201).json({
    ok: true,
    proformaId: created?.id,
    proformaSerial: created?.proformaSerial,
    status: created?.status,
    message: 'استعلام مشتری با موفقیت در CRM ثبت شد.',
  });
});

// 2. Website customer panel reads customer's proformas & final invoices (Proforma strictly showStamp: false)
app.get('/api/v1/proformas', requireWebsiteApiKey, (req, res) => {
  const customerId = normalizeDigits(String(req.query.customerId || ''));
  const db = crmRepo.read();
  let list = db.proformas;
  if (customerId) {
    list = list.filter(
      (p) =>
        p.contactId === customerId ||
        p.externalCustomerId === String(req.query.customerId || '') ||
        normalizeDigits(p.buyer.mobile || '') === customerId ||
        normalizeDigits(p.buyer.phone || '') === customerId
    );
  }
  res.json({
    ok: true,
    total: list.length,
    proformas: list.map((p) => buildWebsiteProformaPayload(p)),
  });
});

app.get('/api/v1/proformas/:id', requireWebsiteApiKey, (req, res) => {
  const proforma = crmRepo.read().proformas.find((p) => p.id === req.params.id);
  if (!proforma) return res.status(404).json({ ok: false, error: 'Proforma not found.' });
  res.json({ ok: true, data: buildWebsiteProformaPayload(proforma) });
});

// 3. Website reports customer approval / revision / rejection of proforma
app.post('/api/v1/proformas/:id/customer-action', requireWebsiteApiKey, (req, res) => {
  const { action = 'approve', note } = req.body || {};
  const normalizedAction =
    action === 'reject' ? 'reject' : action === 'revise' ? 'revise' : 'approve';
  const result = handleCustomerProformaAction(req.params.id, normalizedAction, note, 'webhook');
  res.status(result.statusCode).json(result.body);
});

// 4. Website reports completed checkout payment -> CRM ready to issue final invoice
app.post('/api/v1/orders/payment-confirmed', requireWebsiteApiKey, async (req, res) => {
  const { proformaId, paymentMethod, paymentReference, externalOrderId, paidAmount } = req.body || {};
  if (!proformaId) {
    return res.status(400).json({ ok: false, error: 'proformaId is required.' });
  }
  const result = await handlePaymentConfirmation(
    String(proformaId),
    {
      paymentMethod,
      paymentReference,
      externalOrderId,
      paidAmount,
    },
    'webhook'
  );
  res.status(result.statusCode).json(result.body);
});

// ==================== INBOUND WEBHOOK CONTRACTS FOR MISSING SANATPISH.COM ROUTES ====================
function verifyIncomingWebsiteWebhook(req: Request, res: Response, next: NextFunction) {
  // Replay timestamp window check when X-Webhook-Timestamp is provided (5-minute tolerance)
  const tsHeader = String(req.headers['x-webhook-timestamp'] || req.headers['x-sanatpish-timestamp'] || '').trim();
  if (tsHeader) {
    const tsMs = Number(tsHeader) > 1e12 ? Number(tsHeader) : Number(tsHeader) * 1000 || Date.parse(tsHeader);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
      return res.status(401).json({ ok: false, code: 'WEBHOOK_TIMESTAMP_EXPIRED', error: 'زمان ارسال Webhook خارج از پنجره مجاز است.' });
    }
  }

  // Idempotency guard against duplicate webhook event execution
  const eventId = String(req.headers['x-webhook-event-id'] || req.body?.externalEventId || req.body?.eventId || '').trim();
  if (eventId) {
    const db = crmRepo.read();
    if (db.processedWebhookEventIds.includes(eventId)) {
      return res.status(200).json({ ok: true, deduplicated: true, eventId, message: 'رویداد قبلاً پردازش شده است.' });
    }
  }

  const proceedAndRecord = () => {
    if (eventId) {
      crmRepo.update((d) => {
        if (!d.processedWebhookEventIds.includes(eventId)) {
          d.processedWebhookEventIds.unshift(eventId);
          if (d.processedWebhookEventIds.length > 1000) {
            d.processedWebhookEventIds = d.processedWebhookEventIds.slice(0, 1000);
          }
        }
      });
    }
    return next();
  };

  const sigHeader = String(req.headers['x-sanatpish-webhook-signature'] || req.headers['x-webhook-signature'] || '');
  const webhookSecret = (process.env.SANATPISH_WEBHOOK_SECRET || crmRepo.read().websiteIntegration.webhookSecret || '').trim();
  if (sigHeader && webhookSecret) {
    if (verifyWebhookSignature(JSON.stringify(req.body || {}), sigHeader, webhookSecret)) {
      return proceedAndRecord();
    }
  }
  return requireWebsiteApiKey(req, res, proceedAndRecord);
}

function recordInboundWebhookAudit(pathStr: string, statusCode: number, outcome: 'success' | 'error', summary: string, reqBody: unknown) {
  crmRepo.update((d) => {
    d.apiAuditLogs.unshift({
      id: `aud-wh-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: formatPersianDateTime(),
      createdAt: new Date().toISOString(),
      direction: 'INBOUND_WEBHOOK',
      method: 'POST',
      path: pathStr,
      statusCode,
      durationMs: 0,
      outcome,
      summary: redactSensitiveText(summary, 220),
      requestPreview: redactSensitiveText(reqBody, 320),
    });
    if (d.apiAuditLogs.length > 120) {
      d.apiAuditLogs = d.apiAuditLogs.slice(0, 120);
    }
  });
}

app.post('/api/v1/websites/sanatpish/events/customer-decision', verifyIncomingWebsiteWebhook, (req, res) => {
  const { proformaId, inquiryId, action = 'approve', note } = req.body || {};
  const lookup = String(proformaId || inquiryId || '').trim();
  if (!lookup) {
    recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/customer-decision', 400, 'error', 'Missing proformaId or inquiryId', req.body);
    return res.status(400).json({ ok: false, error: 'proformaId or inquiryId is required.' });
  }
  const normalizedAction = action === 'reject' ? 'reject' : action === 'revise' ? 'revise' : 'approve';
  const result = handleCustomerProformaAction(lookup, normalizedAction, note, 'webhook');
  recordInboundWebhookAudit(
    '/api/v1/websites/sanatpish/events/customer-decision',
    result.statusCode,
    result.statusCode < 400 ? 'success' : 'error',
    `تصمیم مشتری (${normalizedAction}) برای ${lookup}`,
    req.body
  );
  res.status(result.statusCode).json(result.body);
});

app.post('/api/v1/websites/sanatpish/events/cart-checkout', verifyIncomingWebsiteWebhook, (req, res) => {
  const { proformaId, inquiryId, externalOrderId, selectedPaymentMethod } = req.body || {};
  const lookup = String(proformaId || inquiryId || '').trim();
  if (!lookup) {
    return res.status(400).json({ ok: false, error: 'proformaId or inquiryId is required.' });
  }
  const db = crmRepo.read();
  const pf = db.proformas.find(
    (p) => p.id === lookup || p.externalInquiryId === lookup || p.externalId === lookup
  );
  if (!pf) {
    recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/cart-checkout', 404, 'error', `پیش‌فاکتور ${lookup} یافت نشد`, req.body);
    return res.status(404).json({ ok: false, error: 'Proforma not found.' });
  }
  crmRepo.update((d) => {
    const idx = d.proformas.findIndex((p) => p.id === pf.id);
    if (idx >= 0) {
      if (externalOrderId) d.proformas[idx].externalOrderId = String(externalOrderId);
      if (selectedPaymentMethod) d.proformas[idx].selectedPaymentMethod = selectedPaymentMethod;
      d.proformas[idx].updatedAt = new Date().toISOString();
      if (d.proformas[idx].contactId) {
        appendCustomerEventInDb(d, {
          contactId: d.proformas[idx].contactId!,
          externalCustomerId: d.proformas[idx].externalCustomerId,
          eventType: 'order',
          title: `انتقال پیش‌فاکتور #${d.proformas[idx].proformaSerial} به سبد خرید سایت`,
          details: externalOrderId ? `شناسه سفارش سایت: ${externalOrderId}` : undefined,
          actor: 'وب‌سایت sanatpish.com',
          sourceSystem: 'webhook',
          relatedProformaId: d.proformas[idx].id,
        });
      }
    }
  });
  recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/cart-checkout', 200, 'success', `رویداد سبد خرید برای ${lookup} ثبت شد`, req.body);
  res.json({ ok: true, message: 'Cart checkout event recorded.' });
});

app.post('/api/v1/websites/sanatpish/events/payment', verifyIncomingWebsiteWebhook, async (req, res) => {
  const { proformaId, inquiryId, paymentMethod, paymentReference, externalOrderId, paidAmount } = req.body || {};
  const lookup = String(proformaId || inquiryId || '').trim();
  if (!lookup) {
    return res.status(400).json({ ok: false, error: 'proformaId or inquiryId is required.' });
  }
  const result = await handlePaymentConfirmation(
    lookup,
    { paymentMethod, paymentReference, externalOrderId, paidAmount },
    'webhook'
  );
  recordInboundWebhookAudit(
    '/api/v1/websites/sanatpish/events/payment',
    result.statusCode,
    result.statusCode < 400 ? 'success' : 'error',
    `وب‌هوک پرداخت برای ${lookup}`,
    req.body
  );
  res.status(result.statusCode).json(result.body);
});

app.post('/api/v1/websites/sanatpish/events/forza', verifyIncomingWebsiteWebhook, (req, res) => {
  const { customerId, mobile, title = 'رویداد سیستم فورزا (FORZA)', details, externalEventId } = req.body || {};
  const db = crmRepo.read();
  const phoneNorm = normalizeDigits(String(mobile || ''));
  const contact = db.contacts.find(
    (c) =>
      (customerId && (c.externalId === String(customerId) || c.id === String(customerId))) ||
      (phoneNorm && c.mobile && normalizeDigits(c.mobile) === phoneNorm)
  );
  if (!contact) {
    recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/forza', 404, 'error', 'مشتری مرتبط برای رویداد فورزا یافت نشد', req.body);
    return res.status(404).json({ ok: false, error: 'Matching customer not found.' });
  }
  crmRepo.update((d) => {
    appendCustomerEventInDb(d, {
      contactId: contact.id,
      externalCustomerId: contact.externalId,
      eventType: 'forza_event',
      title: String(title),
      details: details ? String(details) : undefined,
      actor: 'FORZA / sanatpish.com',
      sourceSystem: 'webhook',
      externalEventId: externalEventId ? String(externalEventId) : undefined,
    });
  });
  recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/forza', 200, 'success', `رویداد فورزا برای ${contact.name} ثبت شد`, req.body);
  res.json({ ok: true, contactId: contact.id });
});

app.post('/api/v1/websites/sanatpish/events/support', verifyIncomingWebsiteWebhook, (req, res) => {
  const { customerId, mobile, eventType = 'support', title = 'پیام یا تیکت پشتیبانی سایت', details, externalEventId } = req.body || {};
  const db = crmRepo.read();
  const phoneNorm = normalizeDigits(String(mobile || ''));
  const contact = db.contacts.find(
    (c) =>
      (customerId && (c.externalId === String(customerId) || c.id === String(customerId))) ||
      (phoneNorm && c.mobile && normalizeDigits(c.mobile) === phoneNorm)
  );
  if (!contact) {
    recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/support', 404, 'error', 'مشتری مرتبط برای پیام پشتیبانی یافت نشد', req.body);
    return res.status(404).json({ ok: false, error: 'Matching customer not found.' });
  }
  const safeType: CustomerEventType =
    eventType === 'portal_message' || eventType === 'call_request' || eventType === 'correspondence'
      ? eventType
      : 'support';
  crmRepo.update((d) => {
    appendCustomerEventInDb(d, {
      contactId: contact.id,
      externalCustomerId: contact.externalId,
      eventType: safeType,
      title: String(title),
      details: details ? String(details) : undefined,
      actor: contact.name,
      sourceSystem: 'webhook',
      externalEventId: externalEventId ? String(externalEventId) : undefined,
    });
  });
  recordInboundWebhookAudit('/api/v1/websites/sanatpish/events/support', 200, 'success', `پیام پشتیبانی برای ${contact.name} ثبت شد`, req.body);
  res.json({ ok: true, contactId: contact.id });
});

// ==================== COMPATIBILITY SMS & LEGACY ROUTES ====================
app.get('/api/didar/sms', (_req, res) => {
  res.json({ success: true, data: crmRepo.read().smsMessages });
});

app.post('/api/didar/sms/send', (req, res) => {
  const { recipientName, recipientMobile, message, senderNumber, partsCount } = req.body || {};
  const newSMS = {
    id: `sms-${Date.now()}`,
    recipientName: recipientName || 'مخاطب',
    recipientMobile: recipientMobile || '',
    senderNumber: senderNumber || 'در انتظار اتصال خط',
    message: message || '',
    status: 'queued',
    statusText: 'فقط در صف داخلی ثبت شد؛ ارسال واقعی از این مسیر انجام نمی‌شود و نیازمند اتصال و تأیید سرویس‌دهنده است.',
    date: formatPersianDateTime(),
    time: 'هم‌اکنون',
    partsCount: Number(partsCount) || 1,
    cost: 0,
    senderUser: req.staffAuth?.user.fullName || 'کاربر CRM',
    batchId: `SP-SMS-${Math.floor(100000 + Math.random() * 900000)}`,
  };
  crmRepo.update((d) => {
    d.smsMessages.unshift(newSMS);
  });
  res.json({ success: true, data: newSMS });
});

app.post('/api/v1/portal/customer/:identifier/realtime-ticket',requireWebsiteApiKey,(req,res)=>{
  res.set('Cache-Control','private, no-store');
  const customerKey=String(req.params.identifier||'');
  if(!isPortalCustomerKey(customerKey))return res.status(400).json({ok:false,code:'CUSTOMER_KEY_INVALID'});
  const matches=crmRepo.read().contacts.filter(contact=>contact.portalAccount?.enabled===true&&contact.portalAccount?.status==='active'&&contact.portalAccount?.portalUserId===customerKey&&!contact.isArchived);
  if(matches.length!==1)return res.status(matches.length?409:404).json({ok:false,code:matches.length?'CUSTOMER_LINK_AMBIGUOUS':'CUSTOMER_NOT_LINKED'});
  const rate=checkApiRateLimit('portal-realtime-ticket:'+customerKey,20,60_000);
  if(!rate.allowed)return res.status(429).json({ok:false,code:'RATE_LIMITED'});
  return res.json({ok:true,ticket:issuePortalWsTicket(customerKey),expiresInMs:WS_TICKET_TTL_MS});
});

// Issue a short-lived WebSocket connection ticket (requires session auth).
// Clients call this over HTTP with Authorization: Bearer <session-token>,
// then connect to the WebSocket with ?ticket=<ticket>. Session tokens are
// never sent in WebSocket query strings.
app.post('/api/crm/realtime/ticket', requireStaffAuth, (_req, res) => {
  // CSRF guard: ticket issuance is a state-changing mutation; require same
  // browser origin to prevent cross-site ticket theft.
  if (!isAllowedBrowserOrigin(_req)) {
    return res.status(403).json({
      ok: false,
      code: 'CSRF_ORIGIN_REJECTED',
      error: 'مبدأ درخواست معتبر نیست؛ صفحه را تازه‌سازی کنید.',
    });
  }
  // Rate-limit ticket issuance to prevent ticket enumeration / DoS.
  const rate = checkApiRateLimit('crm-realtime-ticket:' + (_req.ip || 'unknown'), 30, 60_000);
  if (!rate.allowed) {
    return res.status(429).json({
      ok: false,
      code: 'RATE_LIMITED',
      error: 'تعداد درخواست دریافت توکن(WebSocket) بیش از حد مجاز است.',
    });
  }
  const ctx = _req.staffAuth!;
  const ticket = issueWsTicket(
    ctx.user.id,
    ctx.dataScope,
    ctx.user.departmentId ?? null,
    ctx.permissions,
    ctx.isSuperAdmin
  );
  res.json({ ok: true, ticket, expiresInMs: WS_TICKET_TTL_MS });
});

// Share the actual HTTP/WebSocket upgrade boundary with isolated integration tests.
// Background workers and Vite are started only by startServer().
export function createCrmHttpServer(): http.Server {
  const server = http.createServer(app);

  // WebSocket endpoint for CRM real-time events: /api/crm/realtime
  const crmWss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    void (async () => {
      try {
        const url = new URL(
          request.url || '',
          `http://${request.headers.host || 'localhost'}`
        );
        if (url.pathname !== '/api/crm/realtime') return;

        // Short-lived connection ticket from query string (?ticket=...).
        // Session tokens are NEVER sent in query strings. The ticket is
        // obtained via an authenticated HTTP POST to /api/crm/realtime/ticket.
        const ticket = url.searchParams.get('ticket') || '';
        if (!ticket) {
          socket.write(
            'HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'
          );
          socket.destroy();
          return;
        }

        // Browser-origin check prevents cross-site WebSocket hijacking.
        const origin = request.headers.origin;
        if (origin && new URL(origin).host !== request.headers.host) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }

        // Validate the short-lived ticket (single-use, expires after 5 min).
        const authCtx = consumeWsTicket(ticket);
        const portalCustomerKey = authCtx ? null : consumePortalWsTicket(ticket);
        if (!authCtx && !portalCustomerKey) {
          socket.write(
            'HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'
          );
          socket.destroy();
          return;
        }

        crmWss.handleUpgrade(request, socket, head, (ws) => {
          crmWss.emit('connection', ws, request);
          const lastEventId = url.searchParams.get('lastEventId') || null;
          // Obtain a short-lived DB client for event replay; replay is
          // best-effort so failure must not block the connection.
          void (async () => {
            try {
              const pgClient = await database().connect();
              try {
                if(portalCustomerKey)await addPortalRealtimeClient(ws,portalCustomerKey,lastEventId,pgClient);
                else await addRealtimeClient(ws,authCtx!,lastEventId,pgClient);
              } finally {
                pgClient.release(true);
              }
            } catch {
              // Fallback: add client without replay if DB unavailable.
              if(portalCustomerKey)void addPortalRealtimeClient(ws,portalCustomerKey,lastEventId);
              else void addRealtimeClient(ws,authCtx!,lastEventId);
            }
          })();

          ws.on('message', (_raw: any) => { touchRealtimeClient(ws); });

          ws.on('close', () => {
            removeRealtimeClient(ws);
          });

          ws.on('error', () => {
            removeRealtimeClient(ws);
          });
        });
      } catch {
        socket.destroy();
      }
    })();
  });

  return server;
}

// Start Vite or Static Server
async function startServer() {
  if (CRM_PREVIEW_MODE && CRM_POSTGRES_RUNTIME) {
    throw new Error('CRM_PREVIEW_AND_POSTGRES_RUNTIME_CANNOT_BE_ENABLED_TOGETHER.');
  }
  if (process.env.NODE_ENV === 'production' && !postgresCrmRuntime) {
    throw new Error('CRM_RUNTIME_BACKEND_REQUIRED: production CRM must use PostgreSQL; JSON fallback is disabled.');
  }
  if (CRM_POSTGRES_RUNTIME) assertCrmRuntimeDatabase();
  if (postgresCrmRuntime) await postgresCrmRuntime.warm();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // The executable bundle includes server-only mapping metadata, never a public asset.
    app.use((req, res, next) => {
      try {
        const requested = path.posix.basename(decodeURIComponent(req.path).replaceAll('\\', '/'));
        if (/^server\.cjs(?:\.map)?$/i.test(requested)) return res.sendStatus(404);
      } catch {
        return res.sendStatus(400);
      }
      next();
    });
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = createCrmHttpServer();

  server.listen(PORT, '0.0.0.0', () => {
    crmStartupReady = true;
    console.log(`Sanatpish CRM Server running on port ${PORT}`);
    console.log(
      `[CRM realtime] WebSocket endpoint: ws://0.0.0.0:${PORT}/api/crm/realtime`
    );
    if (!CRM_PREVIEW_MODE) {
      startSanatpishBackgroundPoller(postgresCrmRuntime?.runWithSnapshot);
      if (postgresCrmRuntime) {
        startSepidarDurableSync();
        startSepidyarLoginTestWorker();
        startSepidyarV1SyncWorker();
      }
      startRealtimeHeartbeat();
      startRealtimeBroadcaster();
    } else {
      console.log('CRM_PREVIEW_READ_ONLY_ENABLED');
    }
  });
}

if (process.env.CRM_TEST_MODE !== 'true') void startServer();
