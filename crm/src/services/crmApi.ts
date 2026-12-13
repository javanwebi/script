import { crmAuthBase } from '../../authPaths';
import {
  AccountingConfig,
  SepidarAuthorityStatus,
  SepidarReadPage,
  SepidarProduct,
  SepidarCustomer,
  SepidarCustomerPrice,
  SepidarStock,
  SepidarCommercialDocument,
  ApiAuditLog,
  ContactItem,
  CrmBootstrapData,
  CrmSettingsLists,
  CustomerEvent,
  CustomerEventType,
  Deal,
  FinalInvoiceItem,
  PaymentMethodType,
  Pipeline,
  PriceList,
  PriceListItem,
  SanatpishSyncState,
} from '../types';

// CRM uses the website's HttpOnly Supabase cookies. No access or refresh token is
// exposed to JavaScript, React state, localStorage, sessionStorage, or Authorization headers.
const AUTH_BASE = crmAuthBase(import.meta.env.VITE_CRM_PREVIEW_MODE === 'true');
let onUnauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorizedHandler = handler;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  const res = await fetch(url, {
    ...options,
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  const isPublicAuthRoute =
    url.startsWith(`${AUTH_BASE}/login`) ||
    url.startsWith(`${AUTH_BASE}/setup-admin`) ||
    url.startsWith(`${AUTH_BASE}/status`);
  if (res.status === 401 && !isPublicAuthRoute && onUnauthorizedHandler) {
    onUnauthorizedHandler();
  }
  if (!res.ok) {
    throw Object.assign(new Error(data?.error || `خطای سرور (${res.status})`),{code:data?.code});
  }
  return data as T;
}

export interface CanonicalCustomerRow {
  id: string;
  name: string | null;
  company: string | null;
  has_login: boolean;
  approved_b2b: boolean;
  approval_status: string | null;
  grade_code: string | null;
  assigned_price_list_id: string | null;
  contact_id: string | null;
  link_status: 'pending' | 'verified' | 'suspended' | null;
  exact_candidates: number;
  exact_candidate_id: string | null;
}
export interface CanonicalCustomerReconciliation {
  canonical_customers: number;
  verified_links: number;
  unlinked_customers: number;
  nonverified_links: number;
  stale_links: number;
  unlinked_website_contacts: number;
}

export const crmApi = {
  createCanonicalCustomerDossier: (websiteCustomerKey:string) =>
    requestJson<{ok:boolean;data:{contactId:string;status:string;created:boolean}}>('/api/crm/canonical-customers/dossiers',{method:'POST',body:JSON.stringify({websiteCustomerKey})}),
  listCanonicalCustomers: (page = 1) =>
    requestJson<{ok:boolean;data:CanonicalCustomerRow[];page:number;hasMore:boolean}>('/api/crm/canonical-customers?page='+encodeURIComponent(String(page))),
  canonicalCustomerReconciliation: () =>
    requestJson<{ok:boolean;data:CanonicalCustomerReconciliation}>('/api/crm/canonical-customers/reconciliation'),
  verifyCanonicalCustomerLink: (websiteCustomerKey:string,contactId:string) =>
    requestJson<{ok:boolean;data:{status:string;created:boolean}}>('/api/crm/canonical-customers/links',{method:'POST',body:JSON.stringify({websiteCustomerKey,contactId})}),

  // Authentication & Sessions
  authStatus: () =>
    requestJson<{ ok: boolean; requiresSetup: boolean; envAdminConfigured: boolean; companyName: string }>(
      `${AUTH_BASE}/status`
    ),
  setupAdmin: (payload: { fullName: string; username: string; email: string; password: string }) =>
    requestJson<any>(`${AUTH_BASE}/setup-admin`, { method: 'POST', body: JSON.stringify(payload) }),
  login: (identifier: string, password: string) =>
    requestJson<any>(`${AUTH_BASE}/login`, {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),
  me: () => requestJson<any>(`${AUTH_BASE}/me`),
  logout: () => requestJson<{ ok: boolean }>(`${AUTH_BASE}/logout`, { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    requestJson<{ ok: boolean }>(`${AUTH_BASE}/change-password`, {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  listSessions: () => requestJson<{ ok: boolean; data: any[] }>(`${AUTH_BASE}/sessions`),
  revokeSession: (id: string) => requestJson<{ ok: boolean }>(`${AUTH_BASE}/sessions/${id}`, { method: 'DELETE' }),

  // Staff, Roles, Departments & Approvals
  createStaffUser: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/staff/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateStaffUser: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/staff/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  createRole: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/staff/roles', { method: 'POST', body: JSON.stringify(payload) }),
  updateRole: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/staff/roles/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  createDepartment: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/staff/departments', { method: 'POST', body: JSON.stringify(payload) }),
  decideApproval: (id: string, decision: 'approved' | 'rejected', note?: string) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/approvals/${id}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),

  bootstrap: () => requestJson<{ ok: boolean; data: CrmBootstrapData }>('/api/crm/bootstrap'),

  // Contacts
  createContact: (payload: Partial<ContactItem>) =>
    requestJson<{ ok: boolean; data: ContactItem }>('/api/crm/contacts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateContact: (id: string, patch: Partial<ContactItem>) =>
    requestJson<{ ok: boolean; data: ContactItem; webhookLog?: any }>(`/api/crm/contacts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteContact: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/contacts/${id}`, {
      method: 'DELETE',
    }),

  bulkUpdateContacts: (payload: {
    ids: string[];
    owner?: string;
    visibilityPermission?: string;
    priceListId?: string;
    allowedMethods?: PaymentMethodType[];
    enablePortal?: boolean;
  }) =>
    requestJson<{ ok: boolean; updatedCount: number }>('/api/crm/contacts/bulk-update', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  bulkDeleteContacts: (ids: string[]) =>
    requestJson<{ ok: boolean; deletedCount: number }>('/api/crm/contacts/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  provisionCustomerPortal: (
    contactId: string,
    action: 'activate' | 'suspend' = 'activate',
    customUsername?: string
  ) =>
    requestJson<{ ok: boolean; data: ContactItem; portalPayload: any; webhookLog?: any }>(
      `/api/crm/contacts/${contactId}/portal/provision`,
      {
        method: 'POST',
        body: JSON.stringify({ action, customUsername }),
      }
    ),

  previewCustomerPortal: (contactId: string) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/contacts/${contactId}/portal/preview`),

  syncContactToSite: (contactId: string) =>
    requestJson<{ ok: boolean; data: ContactItem; remoteResult?: any }>(
      `/api/crm/contacts/${contactId}/sync-site`,
      { method: 'POST' }
    ),

  addCustomerEvent: (
    contactId: string,
    payload: { eventType: CustomerEventType; title: string; details?: string; actor?: string }
  ) =>
    requestJson<{ ok: boolean; data: CustomerEvent }>(`/api/crm/contacts/${contactId}/events`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importContacts: (payload: {
    rows: Record<string, any>[];
    duplicateStrategy: 'merge' | 'duplicate';
    fileName: string;
  }) =>
    requestJson<{
      ok: boolean;
      createdCount: number;
      updatedCount: number;
      totalProcessed: number;
    }>('/api/crm/import/contacts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Price Lists & Items
  createPriceList: (payload: Partial<PriceList>) =>
    requestJson<{ ok: boolean; data: PriceList }>('/api/crm/price-lists', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePriceList: (id: string, patch: Partial<PriceList> & { recalculateItemsFromBase?: boolean }) =>
    requestJson<{ ok: boolean; data: PriceList }>(`/api/crm/price-lists/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  createPriceListItem: (payload: Partial<PriceListItem>) =>
    requestJson<{ ok: boolean; data: PriceListItem }>('/api/crm/price-lists/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePriceListItem: (id: string, patch: Partial<PriceListItem>) =>
    requestJson<{ ok: boolean; data: PriceListItem }>(`/api/crm/price-lists/items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deletePriceListItem: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/price-lists/items/${id}`, {
      method: 'DELETE',
    }),

  importPriceListExcel: (payload: {
    targetPriceListId?: string;
    mode: 'single_list' | 'multi_grade';
    rows: Record<string, any>[];
    fileName: string;
  }) =>
    requestJson<{
      ok: boolean;
      createdCount: number;
      updatedCount: number;
      totalProcessed: number;
    }>('/api/crm/import/price-list', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Deals & Pipelines
  saveDeal: (deal: Partial<Deal>) =>
    requestJson<{ ok: boolean; data: Deal }>('/api/crm/deals', {
      method: 'POST',
      body: JSON.stringify(deal),
    }),

  updateDeal: (id: string, patch: Partial<Deal>) =>
    requestJson<{ ok: boolean; data: Deal }>(`/api/crm/deals/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteDeal: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/deals/${id}`, {
      method: 'DELETE',
    }),

  savePipeline: (pipeline: Pipeline) =>
    requestJson<{ ok: boolean; data: Pipeline }>('/api/crm/pipelines', {
      method: 'POST',
      body: JSON.stringify({ pipeline }),
    }),

  deletePipeline: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/pipelines/${id}`, {
      method: 'DELETE',
    }),

  logExport: (entityType: string, count: number, fileName: string) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/export/log', {
      method: 'POST',
      body: JSON.stringify({ entityType, count, fileName }),
    }),

  // Sepidar commercial authority: read-only endpoints only.
  getSepidarStatus: () =>
    requestJson<{ ok: boolean; data: SepidarAuthorityStatus }>('/api/crm/sepidar/status'),
  getSepidarCredentialConfig: () =>
    requestJson<{
      ok: boolean;
      data: {
        configured: boolean;
        baseUrl: string;
        apiKeyHeaderName: string;
        loginTokenHeaderName: string;
        loginTokenPrefix: string;
        apiKeyConfigured: boolean;
        loginTokenConfigured: boolean;
        encryptionReady: boolean;
        updatedAt: string | null;
      };
    }>('/api/crm/sepidar/config'),
  saveSepidarCredentialConfig: (payload: {
    baseUrl: string;
    apiKeyHeaderName: string;
    loginTokenHeaderName: string;
    loginTokenPrefix: string;
    apiKey?: string;
    loginToken?: string;
  }) =>
    requestJson<{
      ok: boolean;
      data: {
        configured: boolean;
        baseUrl: string;
        apiKeyHeaderName: string;
        loginTokenHeaderName: string;
        loginTokenPrefix: string;
        apiKeyConfigured: boolean;
        loginTokenConfigured: boolean;
        encryptionReady: boolean;
        updatedAt: string | null;
      };
    }>('/api/crm/sepidar/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getSepidarProducts: (query = '') =>
    requestJson<{ ok: boolean; source: 'sepidar'; readOnly: true; data: SepidarReadPage<SepidarProduct> }>('/api/crm/sepidar/products?q=' + encodeURIComponent(query)),
  getSepidarCustomers: (query = '') =>
    requestJson<{ ok: boolean; source: 'sepidar'; readOnly: true; data: SepidarReadPage<SepidarCustomer> }>('/api/crm/sepidar/customers?q=' + encodeURIComponent(query)),
  linkSepidarCustomer: (contactId: string, customerCode: string) =>
    requestJson<{ ok: boolean; source: 'sepidar'; readOnly: true; data: ContactItem }>('/api/crm/contacts/' + encodeURIComponent(contactId) + '/sepidar-customer-link', {
      method: 'POST',
      body: JSON.stringify({ customerCode }),
    }),
  getSepidarCustomerPrices: (customerCode: string) =>
    requestJson<{ ok: boolean; source: 'sepidar'; readOnly: true; data: SepidarReadPage<SepidarCustomerPrice> }>('/api/crm/sepidar/prices?customerCode=' + encodeURIComponent(customerCode)),
  getSepidarStock: (sku: string, warehouse?: string) =>
    requestJson<{ ok: boolean; source: 'sepidar'; readOnly: true; data: SepidarStock }>('/api/crm/sepidar/stock/' + encodeURIComponent(sku) + (warehouse ? '?warehouse=' + encodeURIComponent(warehouse) : '')),
  getSepidarProformas: (customerCode?: string, offset = 0) =>
    requestJson<{ ok: boolean; source: 'sepidar'; readOnly: true; data: SepidarReadPage<SepidarCommercialDocument> }>('/api/crm/sepidar/proformas' + '?' + new URLSearchParams({ offset: String(offset), ...(customerCode ? { customerCode } : {}) }).toString()),
  getSepidarInvoices: (customerCode?: string, offset = 0) =>
    requestJson<{ ok: boolean; source: 'sepidar'; readOnly: true; data: SepidarReadPage<SepidarCommercialDocument> }>('/api/crm/sepidar/invoices' + '?' + new URLSearchParams({ offset: String(offset), ...(customerCode ? { customerCode } : {}) }).toString()),
  publishSepidarProformaToWebsite: (documentId: string, paymentPolicy: import('../../server/quotePaymentPolicy').QuotePaymentPolicy) =>
    requestJson<{ ok: boolean; duplicate: boolean; inquiryId: string; documentNumber: string }>('/api/crm/sepidar/proformas/' + encodeURIComponent(documentId) + '/publish-to-site', { method: 'POST', body: JSON.stringify({ paymentPolicy }) }),

  // Legacy accounting mutation methods remain typed for migration compatibility.
  // The server intentionally rejects them with SEPIDAR_READ_ONLY_ONLY.

  saveAccountingConfig: (payload: Partial<AccountingConfig> & { apiKeyOrToken?: string }) =>
    requestJson<{ ok: boolean; data: AccountingConfig }>('/api/integrations/accounting/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testAccountingConnection: () =>
    requestJson<{ ok: boolean; status?: number; message?: string }>(
      '/api/integrations/accounting/test',
      { method: 'POST' }
    ),

  syncAccountingPrices: (simulatePercentChange?: number) =>
    requestJson<{ ok: boolean; mode: string; updatedCount: number; data: CrmBootstrapData }>(
      '/api/integrations/accounting/sync-prices',
      {
        method: 'POST',
        body: JSON.stringify(
          simulatePercentChange !== undefined ? { simulatePercentChange } : {}
        ),
      }
    ),

  pushDealToAccounting: (dealId: string) =>
    requestJson<{ ok: boolean; invoiceNo: string; summary: string }>(
      `/api/integrations/accounting/push-deal/${dealId}`,
      { method: 'POST' }
    ),

  // Website (sanatpish.com) Integration
  saveWebsiteConfig: (payload: {
    siteUrl?: string;
    webhookUrl?: string;
    subscribedEvents?: string[];
  }) =>
    requestJson<{ ok: boolean; data: any }>('/api/integrations/website/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  createApiKey: (name: string) =>
    requestJson<{ ok: boolean; plaintextKey: string; keyRecord: any }>(
      '/api/integrations/website/api-keys',
      {
        method: 'POST',
        body: JSON.stringify({ name }),
      }
    ),

  deleteApiKey: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/integrations/website/api-keys/${id}`, {
      method: 'DELETE',
    }),

  testWebsiteWebhook: () =>
    requestJson<{ ok: boolean; log: any }>('/api/integrations/website/test-webhook', {
      method: 'POST',
    }),

  // Internal API Playground calls against live /api/v1/* endpoints
  playgroundFetchPortalPrices: (identifier: string) =>
    requestJson<any>(`/api/v1/portal/prices/${encodeURIComponent(identifier)}`, {
      headers: { 'x-crm-playground': 'internal-preview' },
    }),

  playgroundSubmitWebsiteOrder: (payload: {
    customerIdentifier: string;
    paymentMethod: PaymentMethodType;
    items: { sku: string; quantity: number }[];
    note?: string;
  }) =>
    requestJson<any>('/api/v1/webhooks/website/order', {
      method: 'POST',
      headers: { 'x-crm-playground': 'internal-preview' },
      body: JSON.stringify(payload),
    }),

  // Seller Profile (قطعه سرام) & Invoice Settings
  saveSellerProfile: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/seller-profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Live sanatpish.com OAuth2 Connection & Sync
  saveSanatpishConfig: (payload: { baseUrl?: string; clientId?: string; clientSecret?: string }) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/sanatpish/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testSanatpishConnection: () =>
    requestJson<{ ok: boolean; data: any; config: any }>('/api/crm/sanatpish/test', {
      method: 'POST',
    }),

  pingSanatpish: () =>
    requestJson<{ ok: boolean; data: any; config: any }>('/api/crm/sanatpish/ping', {
      method: 'POST',
    }),

  toggleSanatpishPolling: (payload?: { isPaused?: boolean; pollingEnabled?: boolean }) =>
    requestJson<{ ok: boolean; data: SanatpishSyncState; message?: string }>('/api/crm/sanatpish/polling/toggle', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  fetchAuditLogs: () =>
    requestJson<{ ok: boolean; data: ApiAuditLog[] }>('/api/crm/audit-logs'),

  syncSanatpishLive: () =>
    requestJson<{ ok: boolean; summary: any; data: CrmBootstrapData }>('/api/crm/sanatpish/sync', {
      method: 'POST',
    }),

  searchSanatpishCatalog: (q: string, limit = 20) =>
    requestJson<{ ok: boolean; data: { total: number; items: any[] } }>(
      `/api/crm/sanatpish/catalog?q=${encodeURIComponent(q)}&limit=${limit}`
    ),

  saveSettingsLists: (payload: Partial<CrmSettingsLists>) =>
    requestJson<{ ok: boolean; data: CrmSettingsLists }>('/api/crm/settings/lists', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  fetchFinalInvoices: () =>
    requestJson<{ ok: boolean; data: FinalInvoiceItem[] }>('/api/crm/final-invoices'),

  // Proformas & Final Invoices Lifecycle
  createProforma: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/proformas', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProforma: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/proformas/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteProforma: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/proformas/${id}`, {
      method: 'DELETE',
    }),

  sendProformaToCustomer: (id: string) =>
    requestJson<{ ok: boolean; data: any; message?: string; siteSubmission?: any; websitePayload: any; webhookLog?: any }>(
      `/api/crm/proformas/${id}/send`,
      { method: 'POST' }
    ),

  customerProformaAction: (id: string, action: 'approve' | 'reject' | 'revise', note?: string) =>
    requestJson<{ ok: boolean; data: any; cartTransfer?: any }>(
      `/api/crm/proformas/${id}/customer-action`,
      {
        method: 'POST',
        body: JSON.stringify({ action, note }),
      }
    ),

  confirmProformaPayment: (
    id: string,
    payload: {
      paymentMethod: PaymentMethodType;
      paymentReference?: string;
      externalOrderId?: string;
      paidAmount?: number;
    }
  ) =>
    requestJson<{ ok: boolean; data: any; message?: string }>(
      `/api/crm/proformas/${id}/confirm-payment`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  issueFinalInvoice: (id: string, includeStamp: boolean) =>
    requestJson<{
      ok: boolean;
      data: any;
      message?: string;
      finalInvoice: FinalInvoiceItem;
      websitePayload: any;
      webhookLog?: any;
    }>(`/api/crm/proformas/${id}/issue-final-invoice`, {
      method: 'POST',
      body: JSON.stringify({ includeStamp }),
    }),

  // Unified Inquiries, Quick Sale, Orders, Proforma Versioning & Duplicate Merge
  createInquiry: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any; deduplicated?: boolean }>('/api/crm/inquiries', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateInquiry: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/inquiries/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  convertInquiry: (id: string, currency?: 'TOMAN' | 'IRR') =>
    requestJson<{ ok: boolean; proforma: any; deal: any }>(`/api/crm/inquiries/${id}/convert`, {
      method: 'POST',
      body: JSON.stringify({ currency }),
    }),
  createQuickSale: (payload: Record<string, any>) =>
    requestJson<any>('/api/crm/quick-sale', { method: 'POST', body: JSON.stringify(payload) }),
  createOrderFromProforma: (proformaId: string, payload?: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/orders/from-proforma/${proformaId}`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  updateOrder: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  issueOrderFinalInvoice: (orderId: string, includeStamp = false, notes?: string) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/orders/${orderId}/issue-final-invoice`, {
      method: 'POST',
      body: JSON.stringify({ includeStamp, notes }),
    }),
  createProformaRevision: (id: string, reason: string) =>
    requestJson<{ ok: boolean; version: any; proforma: any }>(`/api/crm/proformas/${id}/revision`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  expireProforma: (id: string, reason?: string) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/proformas/${id}/expire`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  convertProformaCurrency: (id: string, targetCurrency: 'TOMAN' | 'IRR') =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/proformas/${id}/convert-currency`, {
      method: 'POST',
      body: JSON.stringify({ targetCurrency }),
    }),
  detectDuplicateContacts: () =>
    requestJson<{ ok: boolean; data: any[] }>('/api/crm/contacts/duplicates'),
  mergeContacts: (primaryId: string, duplicateId: string, reason?: string) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/contacts/merge', {
      method: 'POST',
      body: JSON.stringify({ primaryId, duplicateId, reason }),
    }),
  addCustomerAddress: (contactId: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/contacts/${contactId}/addresses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  addCustomerRelatedPerson: (contactId: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/contacts/${contactId}/related-persons`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Finance, Supply, Shipping & Returns
  recordPayment: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/finance/payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  verifyPayment: (id: string, decision: 'approved' | 'rejected', reason?: string) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/finance/payments/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ decision, reason }),
    }),
  createCheque: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/finance/cheques', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCheque: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/finance/cheques/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  checkCustomerCredit: (contactId: string, requestedAmount: number) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/finance/credit-check', {
      method: 'POST',
      body: JSON.stringify({ contactId, requestedAmount }),
    }),
  reserveCustomerCredit: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/finance/credit-reservations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createSupplyRequest: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/supply', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSupplyRequest: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/supply/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createShipment: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/shipments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateShipment: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/shipments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  createReturn: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/returns', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateReturn: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/returns/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Activities, Notifications, Support, SMS, Automation, Goals/Commissions, Industrial, Insights & Backups
  createActivity: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/activities', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateActivity: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/activities/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteActivity: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/activities/${id}`, { method: 'DELETE' }),
  markAllNotificationsRead: () =>
    requestJson<{ ok: boolean }>('/api/crm/notifications/read-all', { method: 'POST' }),
  createSupportTicket: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/support/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  sendSmsPersisted: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/sms/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createAutomationRule: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/automations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAutomationRule: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/automations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  runAutomationsNow: () =>
    requestJson<{ ok: boolean; executedCount: number; skippedDuplicateCount: number }>(
      '/api/crm/automations/run',
      { method: 'POST' }
    ),
  createSalesGoal: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/goals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createCommissionRule: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/commissions/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  calculateCommissions: (periodLabel?: string, ratePercent?: number) =>
    requestJson<{ ok: boolean; createdCount: number }>('/api/crm/commissions/calculate', {
      method: 'POST',
      body: JSON.stringify({ periodLabel, ratePercent }),
    }),
  updateCommissionStatus: (id: string, status: string) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/commissions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  createFactory: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/industrial/factories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  addFactoryMachine: (factoryId: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/industrial/factories/${factoryId}/machines`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  addMachinePart: (factoryId: string, machineId: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(
      `/api/crm/industrial/factories/${factoryId}/machines/${machineId}/parts`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  addForzaRecord: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/industrial/forza-records', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  fetchInsights: () => requestJson<{ ok: boolean; data: any }>('/api/crm/insights'),
  searchCatalogPaginated: (q: string, page = 1, limit = 25) =>
    requestJson<{ ok: boolean; total: number; page: number; limit: number; data: PriceListItem[] }>(
      `/api/crm/catalog/search?q=${encodeURIComponent(q)}&page=${page}&limit=${limit}`
    ),
  saveSystemSettings: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/system-settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  listBackups: () => requestJson<{ ok: boolean; data: any[] }>('/api/crm/backups'),
  createBackup: (reason?: string) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/backups', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  restoreBackup: (fileName: string) =>
    requestJson<{ ok: boolean; message: string }>('/api/crm/backups/restore', {
      method: 'POST',
      body: JSON.stringify({ fileName }),
    }),
  factoryReset: (payload?: { keepCatalog?: boolean; nextSerial?: number }) =>
    requestJson<{ ok: boolean; backupFileName: string; message: string }>('/api/crm/system/factory-reset', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  // Full-Page Dossier APIs (Pins, Custom Fields, Notes, Protected Attachments, Recurring Follow-up, 1-Click Reorder)
  togglePin: (payload: {
    entityType: 'contact' | 'deal' | 'order' | 'proforma';
    entityId: string;
    title: string;
    subtitle?: string;
  }) =>
    requestJson<{ ok: boolean; pinned: boolean; data: any[] }>('/api/crm/pins/toggle', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createCustomField: (payload: {
    entityType: 'contact' | 'deal' | 'order';
    label: string;
    fieldType: 'text' | 'number' | 'date' | 'select' | 'checkbox';
    options?: string[];
  }) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/custom-fields', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteCustomField: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/custom-fields/${id}`, { method: 'DELETE' }),
  saveCustomFieldValues: (
    entityType: 'contact' | 'deal' | 'order',
    entityId: string,
    values: Record<string, any>
  ) =>
    requestJson<{ ok: boolean }>(`/api/crm/custom-fields/values/${entityType}/${entityId}`, {
      method: 'PATCH',
      body: JSON.stringify({ values }),
    }),
  createDossierNote: (payload: {
    entityType: 'contact' | 'deal' | 'order' | 'proforma';
    entityId: string;
    content: string;
    isPinned?: boolean;
    contactId?: string;
  }) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/dossier-notes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDossierNote: (id: string, payload: { content?: string; isPinned?: boolean }) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/dossier-notes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteDossierNote: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/dossier-notes/${id}`, { method: 'DELETE' }),
  uploadAttachment: (payload: {
    entityType: 'contact' | 'deal' | 'order' | 'proforma';
    entityId: string;
    fileName: string;
    mimeType: string;
    base64Content: string;
    category?: 'receipt' | 'catalog' | 'photo' | 'contract' | 'waybill' | 'other';
    note?: string;
    contactId?: string;
  }) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/attachments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAttachment: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/attachments/${id}`, { method: 'DELETE' }),
  downloadAttachmentBlob: async (id: string, fileName: string) => {
    const res = await fetch(`/api/crm/attachments/${id}/download`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error('خطا در دانلود فایل پیوست');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || 'attachment';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  },
  updateRecurringFollowup: (
    contactId: string,
    payload: {
      enabled: boolean;
      intervalDays: number;
      note?: string;
      createScheduledActivity?: boolean;
    }
  ) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/contacts/${contactId}/recurring-followup`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  reorderToProforma: (payload: {
    sourceType: 'order' | 'proforma' | 'contact_last';
    sourceId: string;
    repriceWithCurrentList?: boolean;
  }) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/reorder', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Real SMS Gateway, Lines, Templates, Automations & Inbound Webhook
  getSmsGatewayConfig: () => requestJson<{ ok: boolean; data: any }>('/api/crm/sms/config'),
  saveSmsGatewayConfig: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/sms/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testSmsGatewayConnection: () =>
    requestJson<{
      ok: boolean;
      balanceRials: number;
      balanceSmsCount: number;
      message: string;
      data?: any;
    }>('/api/crm/sms/test-connection', { method: 'POST' }),
  createSmsLine: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/sms/lines', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  saveSmsLine: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/sms/lines', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSmsLine: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/sms/lines/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteSmsLine: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/sms/lines/${id}`, { method: 'DELETE' }),
  saveSmsTemplate: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/sms/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteSmsTemplate: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/sms/templates/${id}`, { method: 'DELETE' }),
  createSmsAutomation: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/sms/automations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  saveSmsAutomation: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/sms/automations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSmsAutomation: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/sms/automations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteSmsAutomation: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/sms/automations/${id}`, { method: 'DELETE' }),
  markReceivedSmsRead: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/sms/received/${id}/read`, { method: 'PATCH' }),
  simulateInboundSmsWebhook: (payload: {
    from: string;
    to?: string;
    message: string;
    senderName?: string;
    secret?: string;
  }) =>
    requestJson<{ ok: boolean; data: any }>('/api/webhooks/sms/inbound', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Custom Roles Deletion & Daily Staff Tasks
  deleteRole: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/staff/roles/${id}`, { method: 'DELETE' }),
  listDailyTasks: () => requestJson<{ ok: boolean; data: any[] }>('/api/crm/daily-tasks'),
  createDailyTask: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/daily-tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDailyTask: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/daily-tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteDailyTask: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/daily-tasks/${id}`, { method: 'DELETE' }),

  // Persistent Cards & Card Pipelines
  createCard: (payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>('/api/crm/cards', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCard: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/cards/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteCard: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/crm/cards/${id}`, { method: 'DELETE' }),
  saveCardPipeline: (id: string, payload: Record<string, any>) =>
    requestJson<{ ok: boolean; data: any }>(`/api/crm/card-pipelines/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Public Token-Guarded Proforma Share & Online Customer Approval
  generateProformaShareLink: (proformaId: string) =>
    requestJson<{ ok: boolean; shareToken: string; sharePath: string; data?: { shareToken: string } }>(
      `/api/crm/proformas/${proformaId}/share-token`,
      { method: 'POST' }
    ),
  fetchPublicProformaByToken: async (token: string) => {
    const res = await fetch(`/api/public/proformas/${encodeURIComponent(token)}`);
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || 'پیش‌فاکتور یافت نشد');
    }
    return data as {
      ok: boolean;
      data: { proforma: any; sellerProfile: any; companyName: string };
    };
  },
  submitPublicProformaDecision: async (
    token: string,
    payload: {
      decision: 'approve' | 'request_revision';
      note?: string;
      selectedPaymentMethod?: 'cash' | 'credit' | 'check';
    }
  ) => {
    const res = await fetch(`/api/public/proformas/${encodeURIComponent(token)}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || 'خطا در ثبت تصمیم پیش‌فاکتور');
    }
    return data as { ok: boolean; data: any };
  },
};



