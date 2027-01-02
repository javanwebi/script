import {
  AccountingConfig,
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

// Auth token kept strictly in JS memory (never written to localStorage/sessionStorage)
let inMemoryAuthToken: string | null = null;
let bearerMode = true;
let authEpoch = 0;
const activeRequests = new Map<number, Set<AbortController>>();
let requestSequence = 0;
let onUnauthorizedHandler: (() => void) | null = null;
type InquiryPage = { ok: boolean; version: string; data: any[]; page: number; pageSize: number; total: number; totalPages: number };
let initialInquiryPage: { epoch: number; version: string; result: InquiryPage } | null = null;
let inquiryPrefetch: { epoch: number; version: string; promise: Promise<void> } | null = null;
let inquiryPrefetchGeneration = 0;
function clearInquiryPrefetch() { initialInquiryPage = null; inquiryPrefetch = null; inquiryPrefetchGeneration++; }
export function getInitialInquiryPage(version: string | undefined) {
  return initialInquiryPage && inMemoryAuthToken && initialInquiryPage.epoch === authEpoch && initialInquiryPage.version === version
    ? initialInquiryPage.result : null;
}
export function prefetchInitialInquiries(version: string | undefined) {
  if (!version || !inMemoryAuthToken || getInitialInquiryPage(version)) return;
  if (inquiryPrefetch?.epoch === authEpoch && inquiryPrefetch.version === version) return;
  const epoch = authEpoch;
  const generation = inquiryPrefetchGeneration;
  const promise = crmApi.moduleData<any>('inquiries', { page: 1, pageSize: 25, sort: 'createdAt', direction: 'desc', filters: { status: 'needs_action' } })
    .then(result => {
      if (epoch === authEpoch && generation === inquiryPrefetchGeneration && result.version === version) initialInquiryPage = { epoch, version, result };
    }).catch(() => { /* Navigation will perform its own authenticated request. */ })
    .finally(() => { if (inquiryPrefetch?.promise === promise) inquiryPrefetch = null; });
  inquiryPrefetch = { epoch, version, promise };
}

export function setAuthToken(token: string | null, bearer = true) {
  if (inMemoryAuthToken === token && bearerMode === bearer) return;
  inMemoryAuthToken = token;
  bearerMode = bearer;
  authEpoch += 1;
  clearInquiryPrefetch();
  for (const controllers of activeRequests.values()) for (const controller of controllers) controller.abort();
  activeRequests.clear();
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function getStaffBearerToken(): string | null {
  return bearerMode ? inMemoryAuthToken : null;
}

export function setOnUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorizedHandler = handler;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const epoch = authEpoch;
  const token = inMemoryAuthToken;
  const controller = new AbortController();
  const requests = activeRequests.get(epoch) || new Set<AbortController>();
  requests.add(controller);
  activeRequests.set(epoch, requests);
  const externalSignal = options?.signal;
  const abortFromCaller = () => controller.abort();
  if (externalSignal?.aborted) controller.abort();
  else externalSignal?.addEventListener('abort', abortFromCaller, { once: true });
  const method = String(options?.method || 'GET').toUpperCase();
  const requestId = `crm-${++requestSequence}`;
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  if (isMutation) clearInquiryPrefetch();
  if (isMutation && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('crm:mutation-start', { detail: { requestId } }));
  }
  const ensureCurrentSession = () => {
    if (controller.signal.aborted || epoch !== authEpoch || token !== inMemoryAuthToken) {
      throw new DOMException('Request belongs to an obsolete CRM session.', 'AbortError');
    }
  };
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((options?.headers as Record<string, string>) || {}),
    };
    if (token && bearerMode && !headers['Authorization']) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(url, { ...options, credentials: 'same-origin', cache: 'no-store', signal: controller.signal, headers });
    ensureCurrentSession();
    const data = await res.json().catch(() => ({}));
    ensureCurrentSession();
    if (res.status === 401 && token && !url.startsWith('/api/crm/auth/login')) {
      if (epoch === authEpoch && token === inMemoryAuthToken) {
        setAuthToken(null);
        if (onUnauthorizedHandler) onUnauthorizedHandler();
      }
    }
    if (!res.ok) throw new Error(data?.error || `خطای سرور (${res.status})`);
    if (isMutation && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm:mutation-success', { detail: { requestId } }));
    }
    return data as T;
  } catch (error) {
    if (isMutation && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm:mutation-failed', { detail: { requestId } }));
    }
    throw error;
  } finally {
    externalSignal?.removeEventListener('abort', abortFromCaller);
    requests.delete(controller);
    if (!requests.size) activeRequests.delete(epoch);
  }
}

export interface SepidarOperationalPage {
  status: string;
  readAt: string | null;
  sourceRecords: Record<string,unknown>[];
  hasMore: boolean;
  offset: number;
}

export interface SepidarCustomerDossier {
  status:string;
  readAt:string|null;
  customer:Record<string,unknown>|null;
  candidate:{title:string;code:string;customerId:string;confirmation:string}|null;
  quotations:{status:string;readAt:string|null;sourceRecords:Record<string,unknown>[];hasMore:boolean};
  invoices:{status:string;readAt:string|null;sourceRecords:Record<string,unknown>[];hasMore:boolean};
  offset:number;
}
export const crmApi = {
  sepidarProformaQueue: (page=1,status='',q='',signal?:AbortSignal) =>
    requestJson<{ok:boolean;configured?:boolean;data:Array<Record<string,any>>;total:number;page:number;pageSize:number;stats:{needsReview:number;readyToSend:number;unmatched:number;revisionRequested:number;sent:number;viewed:number;approved:number;rejected:number;converted:number|null;approvedNotConverted:number|null}}>(
      '/api/crm/sepidar/proforma-queue?'+new URLSearchParams({page:String(page),pageSize:'50',q,...(status?{status}:{})}),{signal}
    ),
  markSepidarProformaReady: (id:string) =>
    requestJson<{ok:boolean;data:any}>(`/api/crm/sepidar/proforma-queue/${encodeURIComponent(id)}/ready`,{method:'POST'}),
  sendSepidarProformaToPortal: (id:string) =>
    requestJson<{ok:boolean;data:any}>(`/api/crm/sepidar/proforma-queue/${encodeURIComponent(id)}/send`,{method:'POST'}),
  getReservableOrders: () =>
    requestJson<{ok:boolean;data:Record<string,any>[]}>('/api/crm/inventory/reservable-orders'),
  getInventoryReservations: () =>
    requestJson<{ok:boolean;data:Record<string,any>[]}>('/api/crm/inventory/reservations'),
  getStockSummary: () =>
    requestJson<{ok:boolean;data:Record<string,any>[]}>('/api/crm/inventory/stock-summary'),
  createInventoryReservation: (payload:Record<string,unknown>) =>
    requestJson<{ok:boolean;data:Record<string,any>}>('/api/crm/inventory/reservations',{method:'POST',body:JSON.stringify(payload)}),
  updateInventoryReservation: (id:string,payload:Record<string,unknown>) =>
    requestJson<{ok:boolean;data:Record<string,any>}>(`/api/crm/inventory/reservations/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify(payload)}),
  sepidyarV1CatalogMapping: (signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:{status:'fresh'|'stale'|'disabled'|'not_configured'|'not_selected';syncEnabled:boolean;referenceProducts:number;sourceRowCount:number|null;snapshotRowCount?:number|null;priceListItems:number;skuMatches:Record<string,number>;sourceSkuMatches:Record<string,number>;uniquelyMapped:number;unmapped:number;ambiguous:number;readAt:string|null;lastSuccessAt:string|null;officialPrices:'unverified'}}>(
      '/api/crm/sepidyar-v1/catalog-mapping',{signal}
    ),
  sepidyarV1CustomerProfile: (id:string,signal:AbortSignal) =>
    requestJson<{ok:boolean;data:{status:string;customer:Record<string,string|number|boolean|null>|null;phones:Record<string,string|number|boolean|null>[];addresses:Record<string,string|number|boolean|null>[];readAt:string|null;phonesReadAt:string|null;addressesReadAt:string|null}}>(`/api/crm/contacts/${encodeURIComponent(id)}/sepidyar-profile`,{signal}),
  salesDocumentsCenter: (params:{resource:'all'|'quotations'|'invoices'|'returnedInvoices';q:string;page:number;pageSize:number},signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:{status:string;records:Array<Record<string,any>>;total:number;totalsByResource:{quotations:number;invoices:number;returnedInvoices:number};conversion?:{known:boolean;linked:number;unlinked:number};readAt:string|null;page:number;pageSize:number;hasMore:boolean}}>(
      '/api/crm/sepidyar-v1/sales-documents?'+new URLSearchParams({resource:params.resource,q:params.q,page:String(params.page),pageSize:String(params.pageSize)}),{signal}
    ),
  inventoryReconciliation: (signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:any}>('/api/crm/inventory/reconciliation',{signal}),
  officialStock: (page:number,q:string,signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:{configured:boolean;fresh:boolean;readAt:string|null;rows:Record<string,any>[];total:number;page:number;pageSize:number}}>('/api/crm/inventory/official-stock?'+new URLSearchParams({page:String(page),q}),{signal}),
  officialCommitments: (signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:Record<string,any>[]}>('/api/crm/inventory/official-commitments',{signal}),
  createOfficialCommitment: (payload:Record<string,unknown>) =>
    requestJson<{ok:boolean;data:Record<string,any>[];expiresInHours:number}>('/api/crm/inventory/official-commitments',{method:'POST',body:JSON.stringify(payload)}),
  linkOfficialCommitmentToInvoice: (id:string,invoiceExternalId:string,reason:string) => requestJson<{ok:boolean;data:Record<string,any>}>(`/api/crm/inventory/official-commitments/${encodeURIComponent(id)}/link-invoice`,{method:'POST',body:JSON.stringify({invoice_external_id:invoiceExternalId,reason})}),
  releaseOfficialCommitment: (id:string,reason:string) =>
    requestJson<{ok:boolean;data:Record<string,any>}>(`/api/crm/inventory/official-commitments/${encodeURIComponent(id)}/release`,{method:'PATCH',body:JSON.stringify({reason})}),
  warehouseLocations: (signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:Array<Record<string,any>>}>('/api/crm/inventory/locations',{signal}),
  warehouseLedger: (sku:string,signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:Array<Record<string,any>>}>('/api/crm/inventory/ledger?'+new URLSearchParams(sku?{sku,limit:'100'}:{limit:'100'}),{signal}),
  warehouseAdjustStock: (body:Record<string,unknown>) =>
    requestJson<{ok:boolean;data:any}>('/api/crm/inventory/ledger/adjust',{method:'POST',body:JSON.stringify(body)}),
  warehouseSepidarProducts: (q='',signal?:AbortSignal) => requestJson<{ok:boolean;data:{items:Array<Record<string,any>>;generation:string;readAt:string|null}}>('/api/crm/inventory/sepidar-products?'+new URLSearchParams({q}),{signal}),
  warehouseQuarantine: (signal?:AbortSignal) => requestJson<{ok:boolean;data:Array<Record<string,any>>}>('/api/crm/inventory/quarantine',{signal}),
  warehouseCreateQuarantine: (body:Record<string,unknown>) => requestJson<{ok:boolean;data:any}>('/api/crm/inventory/quarantine',{method:'POST',body:JSON.stringify(body)}),
  warehouseResolveQuarantine: (id:string,action:'release'|'return',reason:string) => requestJson<{ok:boolean;data:any}>(`/api/crm/inventory/quarantine/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({action,reason})}),
  warehouseReceipts: (signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:Array<Record<string,any>>}>('/api/crm/inventory/receipts',{signal}),
  warehouseCreateReceipt: (body:Record<string,unknown>) =>
    requestJson<{ok:boolean;data:any}>('/api/crm/inventory/receipts',{method:'POST',body:JSON.stringify(body)}),
  fulfillmentTasks: (signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:Array<Record<string,any>>}>('/api/crm/fulfillment/tasks',{signal}),
  fulfillmentCreateTask: (body:Record<string,unknown>) =>
    requestJson<{ok:boolean;data:any}>('/api/crm/fulfillment/tasks',{method:'POST',body:JSON.stringify(body)}),
  fulfillmentUpdateTask: (id:string,patch:Record<string,unknown>) =>
    requestJson<{ok:boolean;data:any}>(`/api/crm/fulfillment/tasks/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify(patch)}),
  fulfillmentItems: (taskId:string,signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:Array<Record<string,any>>}>(`/api/crm/fulfillment/tasks/${encodeURIComponent(taskId)}/items`,{signal}),
  fulfillmentUpdateItem: (taskId:string,itemId:string,patch:Record<string,unknown>) =>
    requestJson<{ok:boolean;data:any}>(`/api/crm/fulfillment/tasks/${encodeURIComponent(taskId)}/items/${encodeURIComponent(itemId)}`,{method:'PATCH',body:JSON.stringify(patch)}),
  warehouseDiscrepancies: (signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:Array<Record<string,any>>}>('/api/crm/inventory/discrepancies',{signal}),
  warehouseCreateDiscrepancy: (body:Record<string,unknown>) =>
    requestJson<{ok:boolean;data:any}>('/api/crm/inventory/discrepancies',{method:'POST',body:JSON.stringify(body)}),
  warehouseResolveDiscrepancy: (id:string,action:'investigate'|'approve'|'reject',reason:string) =>
    requestJson<{ok:boolean;data:any}>(`/api/crm/inventory/discrepancies/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({action,reason})}),
  warehouseShipmentExitLines: (orderId:string,shipmentId:string) => requestJson<{ok:boolean;data:Array<Record<string,any>>}>(`/api/crm/warehouse/exit-checks/shipments/${encodeURIComponent(shipmentId)}/lines?${new URLSearchParams({order_id:orderId})}`),
  warehouseExitChecks: (signal?:AbortSignal) =>
    requestJson<{ok:boolean;data:Array<Record<string,any>>}>('/api/crm/warehouse/exit-checks',{signal}),
  warehouseReviewExitCheck: (id:string,status:'passed'|'failed'|'rework') =>
    requestJson<{ok:boolean;data:any}>(`/api/crm/warehouse/exit-checks/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify({status})}),
  warehouseCreateExitCheck: (body:Record<string,unknown>) =>
    requestJson<{ok:boolean;data:any}>('/api/crm/warehouse/exit-checks',{method:'POST',body:JSON.stringify(body)}),
  sepidyarV1CustomerDocuments: (id:string,page:number,pageSize:number,signal:AbortSignal,selection?:{resource:string;documentId:string}) =>
    requestJson<{ok:boolean;data:{status:string;records:Record<string,any>[];total:number;totalsByResource:{quotations:number;invoices:number;returnedInvoices:number};customerSourceStatus?:'active'|'missing_in_source'|'unknown';readAt:string|null;page:number;pageSize:number;hasMore:boolean}}>(
      `/api/crm/contacts/${encodeURIComponent(id)}/sepidyar-documents?${new URLSearchParams({page:String(page),pageSize:String(pageSize),...selection})}`,{signal}
    ),
  dossierForzaSummary: (contactId:string,signal:AbortSignal) =>
    requestJson<{ok:boolean;data:{status:'available'|'not_linked'|'disabled';consultations:Array<{id:string;title:string;summary:string;productCodes:string[]}>;imageIdentifications:Array<{id:string;status:string;partType:string|null;summary:string|null;selectedProductCode:string|null;matchedProductCodes:string[]}>}}>('/api/crm/contacts/'+encodeURIComponent(contactId)+'/forza-summary',{signal}),
  fetchSepidarCustomerDocuments: (contactId:string,offset=0,limit=50,signal?:AbortSignal) =>
    requestJson<{ok:boolean;source:string;readOnly:boolean;contactId:string;total:number;limit:number;offset:number;nextOffset:number|null;items:Array<Record<string,any>>}>(
      '/api/crm/contacts/'+encodeURIComponent(contactId)+'/sepidar-documents?'+new URLSearchParams({offset:String(offset),limit:String(limit)}),{signal}
    ),
  sepidarCustomerDossier: (id:string,offset:number,signal:AbortSignal) =>
    requestJson<{ok:boolean;data:SepidarCustomerDossier}>(`/api/crm/contacts/${encodeURIComponent(id)}/sepidar?offset=${offset}`,{signal}),
  approveSepidarCustomerLink: (id:string,confirmation:string,signal:AbortSignal) =>
    requestJson<{ok:boolean;data:SepidarCustomerDossier}>(`/api/crm/contacts/${encodeURIComponent(id)}/sepidar/link`,{
      method:'POST',body:JSON.stringify({confirmation}),signal
    }),
  sepidarOperationalPage: (resource:'prices'|'stock',offset:number,itemId:string,signal:AbortSignal) =>
    requestJson<{ok:boolean;data:SepidarOperationalPage}>(`/api/crm/sepidar/${resource}?${new URLSearchParams({offset:String(offset),...(itemId?{itemId}:{})})}`,{signal}),
  sepidarProductsPage: (offset:number,signal:AbortSignal) =>
    requestJson<{ok:boolean;data:{status:string;readAt:string|null;total:number;records:Record<string,unknown>[];hasMore:boolean;offset:number}}>(`/api/crm/sepidar/products?offset=${offset}`,{signal}),
  // Authentication & Sessions
  authStatus: (signal?: AbortSignal) =>
    requestJson<{ ok: boolean; requiresSetup: boolean; envAdminConfigured: boolean; companyName: string; authMode?: 'supabase' }>(
      '/api/crm/auth/status',
      { signal }
    ),
  setupAdmin: (payload: { fullName: string; username: string; email: string; password: string }) =>
    requestJson<any>('/api/crm/auth/setup-admin', { method: 'POST', body: JSON.stringify(payload) }),
  login: (identifier: string, password: string) =>
    requestJson<any>('/api/crm/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),
  me: (signal?: AbortSignal) => requestJson<any>('/api/crm/auth/me', { signal }),
  logout: () => requestJson<{ ok: boolean }>('/api/crm/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    requestJson<{ ok: boolean }>('/api/crm/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  listSessions: () => requestJson<{ ok: boolean; data: any[] }>('/api/crm/auth/sessions'),
  revokeSession: (id: string) => requestJson<{ ok: boolean }>(`/api/crm/auth/sessions/${id}`, { method: 'DELETE' }),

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

  bootstrap: (signal?: AbortSignal) => requestJson<{ ok: boolean; data: CrmBootstrapData }>('/api/crm/bootstrap', { signal }),
  bootstrapDelta: (signal: AbortSignal, hashes: Record<string, string>, version?: string) =>
    requestJson<{ ok: boolean; data: Partial<CrmBootstrapData>; hashes?: Record<string, string> }>('/api/crm/bootstrap?delta=1', {
      signal, headers: {
        'X-CRM-Known-Sections': JSON.stringify(hashes),
        ...(version ? { 'X-CRM-Known-Version': version } : {}),
      },
    }),
  bootstrapVersion: (signal?: AbortSignal, since?: string) => requestJson<{ ok: boolean; version: string; changed?: boolean }>(
    '/api/crm/bootstrap/version' + (since ? '?' + new URLSearchParams({ since, wait: '1' }) : ''), { signal },
  ),
  moduleData: <T = unknown>(module: 'contacts' | 'inquiries' | 'deals' | 'proformas' | 'orders' | 'payments' | 'activities' | 'supply' | 'shipments' | 'returns' | 'cheques', params: {
    page?: number; pageSize?: number; q?: string; sort?: string; direction?: 'asc' | 'desc'; filters?: Record<string, string | number | boolean>;
  } = {}, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    if (params.page !== undefined) query.set('page', String(params.page));
    if (params.pageSize !== undefined) query.set('pageSize', String(params.pageSize));
    if (params.q) query.set('q', params.q);
    if (params.sort) query.set('sort', params.sort);
    if (params.direction) query.set('direction', params.direction);
    for (const [key, value] of Object.entries(params.filters || {})) query.set(key, String(value));
    const suffix = query.size ? `?${query.toString()}` : '';
    return requestJson<{ ok: boolean; version: string; data: T[]; page: number; pageSize: number; total: number; totalPages: number }>(
      `/api/crm/modules/${module}${suffix}`, { signal }
    );
  },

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
    defaultPriceListId?: string;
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

  // Accounting Integration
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
  releaseCustomerCredit: (id:string,reason:string) =>
    requestJson<{ok:boolean;data:any}>(`/api/crm/finance/credit-reservations/${encodeURIComponent(id)}/release`,{
      method:'PATCH',
      body:JSON.stringify({reason}),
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
  recordShipmentDelivery: (id:string,payload:Record<string,any>) =>
    requestJson<{ok:boolean;data:any}>(`/api/crm/warehouse/shipments/${encodeURIComponent(id)}/deliveries`,{method:'POST',body:JSON.stringify(payload)}),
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
  receiveCustomerReturn: (id:string) =>
    requestJson<{ok:boolean;data:any}>(`/api/crm/returns/${encodeURIComponent(id)}/warehouse-receipt`,{method:'POST'}),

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
    requestJson<{ ok: boolean; createdCount: number; skippedUnknownCurrencyCount: number }>('/api/crm/commissions/calculate', {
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
    const token = getStaffBearerToken();
    const res = await fetch(`/api/crm/attachments/${id}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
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



