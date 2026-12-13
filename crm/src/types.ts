export type PaymentMethodType = 'cash' | 'credit' | 'check';

export interface CustomerPaymentProfile {
  allowedMethods: PaymentMethodType[];
  defaultMethod: PaymentMethodType | null;
  cashDiscountPercent: number;
  creditLimit: number;
  creditUsed: number;
  creditTermDays: number;
  checkLimit: number;
  checkMaxDays: number;
  activeChecksCount: number;
  activeChecksAmount: number;
  notes?: string;
}

export interface CustomerPortalAccount {
  enabled: boolean;
  siteUrl: string;
  username: string;
  portalUserId?: string;
  inviteToken?: string;
  inviteUrl?: string;
  status: 'not_created' | 'active' | 'suspended';
  activatedAt?: string;
  lastSyncedAt?: string;
}

export interface PriceList {
  id: string;
  code: string;
  name: string;
  description: string;
  discountPercentFromBase: number;
  currency: 'IRR' | 'TOMAN';
  isDefault?: boolean;
  isActive: boolean;
  lastSource: 'manual' | 'excel' | 'accounting_api' | 'sepidar';
  lastSyncedAt: string;
  updatedAt: string;
}

export interface PriceListItem {
  id: string;
  sourceSystem?: 'sepidar';
  sku: string;
  accountingCode?: string;
  title: string;
  category: string;
  unit: string;
  stockQuantity: number;
  basePrice: number;
  prices: Record<string, number>;
  description?: string;
  isActive: boolean;
  updatedAt: string;
}

export interface BuyerInfo {
  id?: string;
  name: string;
  isNew?: boolean;
  company?: string;
  mobile?: string;
  email?: string;
  phone?: string;
  categories?: string[];
  sendSms?: boolean;
  customerCode?: string;
  landline?: string;
  description?: string;
  role?: string;
  fieldOfActivity?: string;
  owner?: string;
  priceListId?: string | null;
  gradeCode?: string | null;
  commercialDataStatus?: 'not_linked' | 'linked' | 'needs_review';
  commercialDataSyncedAt?: string;
  paymentProfile?: CustomerPaymentProfile;
}

export interface DealProduct {
  id: string;
  title: string;
  code?: string;
  price: number;
  quantity: number;
  unit?: string;
  description?: string;
  discount?: number;
  discountType?: 'amount' | 'percent';
  tax?: number;
  finalPrice?: number;
}

export interface Deal {
  id: string;
  code?: number;
  title: string;
  contactId?: string;
  customerName: string;
  companyName?: string;
  priceListId?: string | null;
  gradeCode?: string | null;
  paymentMethod?: PaymentMethodType | null;
  amount: number;
  currency: string;
  stageId: string;
  pipelineId?: string;
  pipelineName?: string;
  stageName?: string;
  status?: 'Won' | 'Lost' | 'Pending';
  source?: 'manual' | 'website_sanatpish' | 'sms';
  websiteOrderId?: string;
  accountingSyncStatus?: 'not_synced' | 'synced' | 'error';
  accountingInvoiceNo?: string;
  lostReason?: string;
  hasWarning?: boolean;
  warningReason?: string;
  createdAt: string;
  updatedAt?: string;
  expectedCloseDate?: string | null;
  phone?: string;
  email?: string;
  owner?: string;
  creator?: string;
  relatedUsers?: string[];
  leadSource?: string;
  nextActivityNote?: string;
  address?: string;
  fieldOfActivity?: string;
  postalCode?: string;
  visibilityPermission?: 'responsible_only' | 'all_users';
  tags?: string[];
  notes?: string;
  description?: string;
  products?: string;
  productList?: DealProduct[];
  buyerInfo?: BuyerInfo;
  isContactDeleted?: boolean;
  activities?: {
    id: string;
    title: string;
    note: string;
    date: string;
    isDone?: boolean;
  }[];
  nextActivity?: {
    type: 'call' | 'meeting' | 'task' | 'email';
    title: string;
    dueDate: string;
    overdue?: boolean;
  };
  customFields?: Record<string, any>;
}

export interface Stage {
  id: string;
  title: string;
  order: number;
  description?: string;
  successRate?: number;
  stagnantIndicator?: boolean;
  rottenIndicator?: boolean;
}

export interface Pipeline {
  id: string;
  name: string;
  dealSuccessRate?: boolean;
  rottenRateAll?: boolean;
  stages: Stage[];
}

export type ViewMode = 'kanban' | 'list' | 'forecast';
export type FilterTimeframe = 'all' | 'today_overdue';

export interface CardItem {
  id: string;
  code?: number;
  title: string;
  personName?: string;
  companyName?: string;
  dealTitle?: string;
  dealId?: string;
  pipelineId: string;
  stageId: string;
  createdAt: string;
  nextActivityDate?: string;
  activitiesCount: number;
  dueDate?: string;
  owner?: string;
  description?: string;
  isClosed?: boolean;
}

export interface CardStage {
  id: string;
  title: string;
  order: number;
  description?: string;
  stagnantIndicator?: boolean;
  rottenIndicator?: boolean;
}

export interface CardPipeline {
  id: string;
  name: string;
  rottenRateAll?: boolean;
  warningLimit?: boolean;
  stages: CardStage[];
}

export interface NotificationItem {
  id: string;
  title: string;
  time: string;
  read: boolean;
  type: 'activity' | 'deal' | 'system';
}

export type ActivityType =
  | 'incoming_call'
  | 'call'
  | 'meeting'
  | 'message'
  | 'invoice'
  | 'shipping'
  | 'financial'
  | 'note';

export interface ActivityItem {
  id: string;
  title: string;
  type: ActivityType;
  date: string;
  rawDate?: string;
  time?: string;
  durationMinutes?: number;
  isDone: boolean;
  needsDescription?: boolean;
  description?: string;
  owner: string;
  isOwnerMe?: boolean;
  assignedToOthers?: boolean;
  personName?: string;
  personMobile?: string;
  companyName?: string;
  dealId?: string;
  dealTitle?: string;
  cardId?: string;
  cardTitle?: string;
  hasReminder?: boolean;
  isRecurring?: boolean;
  createdAt?: string;
}

export type ContactType = 'person' | 'company';

export interface ContactItem {
  id: string;
  sourceSystem?: 'sanatpish' | 'crm' | 'excel';
  externalId?: string;
  externalRevision?: number;
  approvedB2B?: boolean;
  approvalStatus?: string;
  currentDebt?: number;
  lastExternalSyncAt?: string;
  name: string;
  type: ContactType;
  companyName?: string;
  mobile?: string;
  email?: string;
  phone?: string;
  customerCode?: string;
  accountingCode?: string;
  nationalOrEconomicId?: string;
  city?: string;
  address?: string;
  description?: string;
  role?: string;
  fieldOfActivity?: string;
  owner: string;
  visibilityPermission?: string;
  categories?: string[];
  priceListId?: string | null;
  gradeCode?: string | null;
  commercialDataStatus?: 'not_linked' | 'linked' | 'needs_review';
  commercialDataSyncedAt?: string;
  paymentProfile?: CustomerPaymentProfile;
  portalAccount?: CustomerPortalAccount;
  createdAtDate: string;
  rawDate?: string;
  updatedAt?: string;
  accentColor?: 'teal' | 'salmon';
  hasSalmonTag?: boolean;
  hasBlueAvatar?: boolean;
  isStarred?: boolean;
  customFields?: Record<string, any>;
  recurringFollowup?: RecurringFollowupConfig;
}

export type SMSStatus = 'delivered' | 'sent' | 'queued' | 'failed';

export interface SMSItem {
  id: string;
  recipientName: string;
  recipientMobile: string;
  recipientCompany?: string;
  recipientId?: string;
  senderNumber: string;
  message: string;
  status: SMSStatus;
  statusText: string;
  date: string;
  time: string;
  partsCount: number;
  cost: number;
  senderUser: string;
  dealTitle?: string;
  dealId?: string;
  batchId?: string;
  failureReason?: string;
}

export interface SMSReceivedItem {
  id: string;
  senderMobile: string;
  senderName?: string;
  senderCompany?: string;
  senderContactId?: string;
  receiverNumber: string;
  message: string;
  date: string;
  time: string;
  isRead: boolean;
  convertedToDeal?: boolean;
  dealId?: string;
}

export interface SMSTemplate {
  id: string;
  title: string;
  category: string;
  message: string;
  partsCount: number;
  charactersCount: number;
  tags?: string[];
  usageCount?: number;
}

export interface SMSLine {
  id: string;
  number: string;
  provider: string;
  type: 'service' | 'promotional';
  status: 'active' | 'pending';
  name: string;
  isDefault?: boolean;
}

export interface SMSAutomationRule {
  id: string;
  title: string;
  pipelineId: string;
  pipelineName: string;
  stageId: string;
  stageName: string;
  templateId?: string;
  templateTitle?: string;
  message: string;
  senderNumber: string;
  isActive: boolean;
  sendTo: 'buyer' | 'owner' | 'custom';
}

export interface AccountingFieldMapping {
  skuField: string;
  titleField: string;
  unitField: string;
  stockField: string;
  basePriceField: string;
  gradeAField: string;
  gradeBField: string;
  gradeCField: string;
  gradeDField: string;
  gradeEField: string;
}

export interface AccountingConfig {
  providerName: string;
  baseUrl: string;
  authType: 'bearer' | 'api_key_header' | 'basic' | 'query_param';
  authHeaderName: string;
  apiKeyOrTokenMasked?: string;
  hasApiKeyOrToken?: boolean;
  basicUsername?: string;
  endpoints: {
    pullPricesPath: string;
    pullCustomerBalancePath: string;
    pushCustomerPath: string;
    pushInvoicePath: string;
  };
  fieldMapping: AccountingFieldMapping;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  incomingWebhookSecret: string;
  lastSyncAt?: string;
  lastSyncStatus?: 'idle' | 'success' | 'error';
  lastSyncMessage?: string;
}

export interface AccountingSyncLog {
  id: string;
  timestamp: string;
  direction: 'INBOUND' | 'OUTBOUND';
  resource: 'price_lists' | 'customer' | 'invoice' | 'balance' | 'connection_test';
  mode: 'live' | 'simulation' | 'webhook';
  status: 'success' | 'error';
  affectedCount: number;
  summary: string;
  payloadPreview?: string;
}

export interface ApiKeySummary {
  id: string;
  name: string;
  preview: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt?: string;
  isActive: boolean;
}

export interface WebhookLog {
  id: string;
  timestamp: string;
  event: string;
  targetUrl: string;
  status: 'delivered' | 'queued_demo' | 'failed';
  httpStatus?: number;
  summary: string;
  payloadPreview?: string;
}

export interface WebsiteIntegration {
  siteName: string;
  siteUrl: string;
  framework: string;
  webhookUrl: string;
  webhookSecretMasked?: string;
  subscribedEvents: string[];
  apiKeys: ApiKeySummary[];
  webhookLogs: WebhookLog[];
}

export interface ImportLog {
  id: string;
  date: string;
  rowCount: number;
  createdCount: number;
  updatedCount: number;
  author: string;
  entityType: 'contacts' | 'price_list' | 'products' | 'companies' | 'deals';
  targetName?: string;
  status: 'انجام شده' | 'ناموفق';
  fileName: string;
}

export interface ExportLog {
  id: string;
  date: string;
  entityType: string;
  count: number;
  author: string;
  status: 'ready';
  fileName: string;
}

export interface SellerProfile {
  name: string;
  nationalId: string;
  economicCode: string;
  registrationOrNationalNo: string;
  postalCode: string;
  phone: string;
  fax: string;
  address: string;
  defaultTaxEnabled: boolean;
  defaultTaxPercent: number;
  defaultValidityDays: number;
  nextProformaSerial: number;
  nextInvoiceSerial: number;
  logoImageDataUrl?: string;
  stampImageDataUrl?: string;
  updatedAt: string;
}

export interface SanatpishClientConfig {
  baseUrl: string;
  clientId: string;
  hasClientSecret?: boolean;
  clientSecretMasked?: string;
  usingEnvCredentials?: boolean;
  connectedScopes: string[];
  lastSyncAt?: string;
  lastSyncStatus?: 'idle' | 'success' | 'error';
  lastSyncMessage?: string;
}

export interface SanatpishCatalogSku {
  code: string;
  accountingCode?: string;
  vitrinCode?: string;
  name: string;
  size?: string;
  model?: string;
  brand?: string;
  unit: string;
  familyName?: string;
  inquiryOnly?: boolean;
}

export type ProformaStatus =
  | 'inquiry_new'
  | 'proforma_draft'
  | 'proforma_sent'
  | 'customer_approved'
  | 'revision_requested'
  | 'payment_completed'
  | 'final_invoice_issued'
  | 'expired'
  | 'rejected';

export interface ProformaBuyerInfo {
  name: string;
  companyName?: string;
  economicCode?: string;
  registrationOrNationalNo?: string;
  phone?: string;
  mobile?: string;
  postalCode?: string;
  address?: string;
}

export interface ProformaLineItem {
  id: string;
  sku: string;
  accountingCode?: string;
  vitrinCode?: string;
  brand?: string;
  size?: string;
  model?: string;
  technicalSpecs?: string;
  title: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountPercent?: number;
  totalPrice: number;
  priceSource: 'manual' | 'price_list' | 'sanatpish_catalog' | 'sepidar';
  note?: string;
}

export interface ProformaTimelineEntry {
  id: string;
  action: string;
  actor: string;
  timestamp: string;
  details?: string;
}

export interface ProformaItem {
  id: string;
  sourceSystem?: 'sanatpish' | 'crm' | 'sepidar';
  externalId?: string;
  externalRevision?: number;
  proformaSerial: number;
  finalInvoiceId?: string;
  finalInvoiceSerial?: number;
  externalInquiryId?: string;
  externalQuoteId?: string;
  externalOrderId?: string;
  dealId?: string;
  contactId?: string;
  externalCustomerId?: string;
  assignedExpert?: string;
  source: 'website_sanatpish' | 'manual' | 'sepidar';
  status: ProformaStatus;
  issueDateJalali: string;
  validUntilJalali: string;
  validityDays: number;
  buyer: ProformaBuyerInfo;
  items: ProformaLineItem[];
  subtotal: number;
  additions: number;
  discount: number;
  taxEnabled: boolean;
  taxPercent: number;
  taxAmount: number;
  payableAmount: number;
  currency: 'IRR' | 'TOMAN';
  salesTermMode: 'cash' | 'non_cash';
  allowedPaymentMethods: PaymentMethodType[];
  selectedPaymentMethod?: PaymentMethodType;
  paymentReference?: string;
  paidAmount?: number;
  paidAt?: string;
  notes: string;
  customerRequestNote?: string;
  includeStampOnFinalInvoice: boolean;
  siteResponseSubmittedAt?: string;
  siteResponseStatus?: 'not_submitted' | 'submitted' | 'conflict_retried' | 'error';
  siteResponseMessage?: string;
  timeline: ProformaTimelineEntry[];
  shareToken?: string;
  sharedAt?: string;
  customerDecisionNote?: string;
  customerDecidedAt?: string;
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
  approvedAt?: string;
  finalizedAt?: string;
}

export interface FinalInvoiceItem {
  id: string;
  sourceSystem?: 'sepidar';
  externalId?: string;
  invoiceSerial: number;
  proformaId: string;
  proformaSerial: number;
  externalInquiryId?: string;
  externalOrderId?: string;
  contactId?: string;
  externalCustomerId?: string;
  dealId?: string;
  assignedExpert?: string;
  source: 'website_sanatpish' | 'manual' | 'sepidar';
  issueDateJalali: string;
  buyer: ProformaBuyerInfo;
  items: ProformaLineItem[];
  subtotal: number;
  additions: number;
  discount: number;
  taxEnabled: boolean;
  taxPercent: number;
  taxAmount: number;
  payableAmount: number;
  currency: 'IRR' | 'TOMAN';
  paymentMethod: PaymentMethodType;
  paymentReference?: string;
  paidAmount: number;
  paidAt?: string;
  includeStamp: boolean;
  notes: string;
  publishedToSiteStatus: 'pending_site_api' | 'published';
  createdAt: string;
  updatedAt: string;
}

export type CustomerEventType =
  | 'inquiry'
  | 'proforma'
  | 'customer_decision'
  | 'order'
  | 'payment'
  | 'invoice'
  | 'portal_message'
  | 'call_request'
  | 'support'
  | 'sales_followup'
  | 'correspondence'
  | 'forza_event';

export interface CustomerEvent {
  id: string;
  contactId: string;
  externalCustomerId?: string;
  eventType: CustomerEventType;
  title: string;
  details?: string;
  actor: string;
  sourceSystem: 'sanatpish' | 'crm' | 'webhook';
  relatedProformaId?: string;
  relatedInvoiceId?: string;
  relatedDealId?: string;
  externalEventId?: string;
  timestamp: string;
  occurredAt: string;
}

export interface ApiAuditLog {
  id: string;
  timestamp: string;
  createdAt: string;
  direction: 'OUTBOUND_SANATPISH' | 'INBOUND_WEBHOOK' | 'POLLER';
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  outcome: 'success' | 'error' | 'conflict_retry';
  summary: string;
  requestPreview?: string;
  responsePreview?: string;
}

export interface SanatpishSyncState {
  pollingEnabled: boolean;
  isPaused: boolean;
  intervalSeconds: number;
  isCurrentlyPolling: boolean;
  lastPollAt?: string;
  lastSuccessfulPollAt?: string;
  lastSuccessfulPollIso?: string;
  lastRecoveryAt?: string;
  lastInquiryCursor?: string;
  consecutiveFailures: number;
  lastError?: string;
  stats: {
    totalPolls: number;
    newInquiriesImported: number;
    newCustomersImported: number;
    conflictsRecovered: number;
  };
}

export interface CrmSettingsLists {
  salesReps: string[];
  lostReasons: { id: string; title: string; count: number; isDefault: boolean }[];
  leadSources: { id: string; title: string; deals: number; revenue: number; cost?: number; isActive?: boolean }[];
  crmUsers: { id: string; name: string; email: string; role: string; status: string }[];
  contactSegments?: {
    id: string;
    title: string;
    color: string;
    showInContactForm: boolean;
    showInDealForm: boolean;
    showInCardForm: boolean;
    count: number;
  }[];
  contactConfig?: { allowDuplicateContact: boolean };
  activityTypes?: {
    id: string;
    title: string;
    icon: string;
    defaultDurationMinutes: number;
    isActive: boolean;
    showInActivityForm: boolean;
  }[];
  ticketingConfig?: {
    departments: string[];
    slaHoursUrgent: number;
    slaHoursNormal: number;
    autoAssignToOwner: boolean;
  };
  reservationSlots?: {
    id: string;
    title: string;
    durationMinutes: number;
    capacityPerSlot: number;
    daysOfWeek: string;
    timeWindow: string;
    assignedExpert: string;
    isActive: boolean;
  }[];
  reservations?: {
    id: string;
    slotId: string;
    slotTitle: string;
    customerName: string;
    customerMobile: string;
    dateJalali: string;
    time: string;
    expertName: string;
    status: 'confirmed' | 'completed' | 'cancelled';
    notes?: string;
    createdAt: string;
  }[];
  webForms?: {
    id: string;
    title: string;
    targetPipelineId: string;
    defaultLeadSource: string;
    assignedExpert: string;
    fields: { key: string; label: string; required: boolean; type: 'text' | 'tel' | 'textarea' | 'select' }[];
    submitButtonLabel: string;
    submissionsCount: number;
    isActive: boolean;
    createdAt: string;
  }[];
  surveys?: {
    id: string;
    title: string;
    triggerEvent: 'after_order_delivery' | 'after_ticket_closed' | 'manual_sms';
    questionText: string;
    scaleType: 'csat_5' | 'nps_10';
    isActive: boolean;
    responsesCount: number;
    averageScore: number;
  }[];
  surveyResponses?: {
    id: string;
    surveyId: string;
    surveyTitle: string;
    customerName: string;
    score: number;
    maxScore: number;
    comment?: string;
    createdAt: string;
  }[];
  productUnits?: string[];
  productCategories?: string[];
  noteTemplates?: {
    id: string;
    title: string;
    category: string;
    content: string;
  }[];
  paymentSettings?: {
    bankAccounts: {
      id: string;
      bankName: string;
      accountOwner: string;
      cardNumber: string;
      shebaNumber: string;
      accountNumber?: string;
      isDefault: boolean;
    }[];
    onlineGatewayProvider: 'zarinpal' | 'mellat' | 'saman' | 'parsian' | 'none';
    merchantIdMasked: string;
    enableOnlinePaymentLink: boolean;
    requireSayadVerificationForCheques: boolean;
    defaultCreditDays: number;
  };
  smsGroupRuleConfig?: {
    requiresManagerApproval: boolean;
    thresholdNumber: number;
  };
}

export type CrmModuleKey =
  | 'workspace'
  | 'contacts'
  | 'inquiries'
  | 'deals'
  | 'proformas'
  | 'orders'
  | 'invoices'
  | 'finance'
  | 'price_lists'
  | 'supply'
  | 'shipping'
  | 'returns'
  | 'activities'
  | 'sms'
  | 'reports'
  | 'goals'
  | 'automation'
  | 'industrial'
  | 'staff'
  | 'settings'
  | 'integrations';

export type CrmActionKey =
  | 'view'
  | 'create'
  | 'edit'
  | 'approve'
  | 'cancel'
  | 'archive'
  | 'delete'
  | 'print'
  | 'download'
  | 'export_excel'
  | 'view_financials'
  | 'view_cost_profit'
  | 'edit_price'
  | 'apply_discount'
  | 'approve_credit'
  | 'approve_payment'
  | 'issue_final_invoice';

export type DataScopeType = 'own' | 'department' | 'assigned' | 'all';

export interface CommercialLimits {
  maxDiscountPercent: number;
  minPricePercentOfBase: number;
  maxDealAmount: number;
  canApproveCredit: boolean;
  canApprovePayment: boolean;
  canIssueFinalInvoice: boolean;
  canViewFinancials: boolean;
  canViewCostAndProfit: boolean;
}

export interface StaffUserProfile {
  id: string;
  fullName: string;
  username?: string;
  email?: string;
  mobile?: string;
  jobTitle?: string;
  departmentId?: string;
  roleIds?: string[];
  dataScope?: DataScopeType;
  commercialLimits?: CommercialLimits;
  isActive: boolean;
  isPrimaryAdmin?: boolean;
  lastLoginAt?: string;
  createdAt?: string;
}

export interface EffectiveAuthInfo {
  roleCodes: string[];
  roleNames: string[];
  isSuperAdmin: boolean;
  permissions: Partial<Record<CrmModuleKey, CrmActionKey[]>>;
  dataScope: DataScopeType;
  commercialLimits: CommercialLimits;
}

export interface AuthenticatedSession {
  expiresAt: string;
  user: StaffUserProfile;
  effective: EffectiveAuthInfo;
}

export interface SepidarAuthorityStatus {
  provider: 'sepidar';
  mode: 'read_only';
  connected: boolean;
  state: 'awaiting_api_contract' | 'connected' | 'error';
  capabilities: {
    products: boolean;
    customers: boolean;
    customerPrices: boolean;
    stock: boolean;
    proformas: boolean;
    invoices: boolean;
  };
  lastSuccessfulReadAt?: string;
  message: string;
}

export interface SepidarReadPage<T> {
  items: T[];
  total?: number;
  nextOffset?: number;
  asOf?: string;
}
export interface SepidarProduct {
  id: string;
  sku: string;
  accountingCode?: string;
  name: string;
  unit: string;
  category?: string;
  isActive: boolean;
  stockQuantity?: number;
  availableQuantity?: number;
  warehouseCode?: string;
  asOf?: string;
}
export interface SepidarCustomer {
  id: string;
  customerCode: string;
  name: string;
  companyName?: string;
  mobile?: string;
  phone?: string;
  nationalOrEconomicId?: string;
  isActive: boolean;
  priceListCode?: string;
  currentDebt?: number;
  asOf: string;
}

export type { SepidarCustomerPrice, SepidarStock } from '../server/sepidarReadOnly';

export interface SepidarCommercialDocument {
  id: string;
  number: string;
  customerCode: string;
  customerName: string;
  issueDate: string;
  dueDate?: string;
  status: string;
  currency: 'IRR' | 'TOMAN';
  subtotal: number;
  taxAmount?: number;
  totalAmount: number;
  paymentStatus?: string;
  pdfUrl?: string;
  lines: { sku: string; title: string; quantity: number; unit: string; unitPrice: number; discountAmount?: number; totalAmount: number }[];
  relatedInquiryReference?: string;
  asOf: string;
}

export interface CrmBootstrapData {
  canonicalCustomerLinksEnabled?: boolean;
  sepidarAuthority: SepidarAuthorityStatus;
  meta: {
    schemaVersion: string;
    storageEngine: string;
    supabaseCompatible: boolean;
    updatedAt: string;
    adminClaimed?: boolean;
  };
  sellerProfile: SellerProfile;
  systemSettings?: any;
  sanatpishConfig: SanatpishClientConfig;
  syncState: SanatpishSyncState;
  proformas: ProformaItem[];
  proformaVersions?: any[];
  finalInvoices: FinalInvoiceItem[];
  customerEvents: CustomerEvent[];
  apiAuditLogs: ApiAuditLog[];
  settingsLists: CrmSettingsLists;
  priceLists: PriceList[];
  priceListItems: PriceListItem[];
  customerSpecialPrices?: any[];
  contacts: ContactItem[];
  customerAddresses?: any[];
  customerRelatedPersons?: any[];
  customerMergeLogs?: any[];
  pipelines: Pipeline[];
  deals: Deal[];
  inquiries?: any[];
  orders?: any[];
  payments?: any[];
  cheques?: any[];
  creditReservations?: any[];
  supplyRequests?: any[];
  shipments?: any[];
  returns?: any[];
  activities?: any[];
  notifications?: any[];
  supportTickets?: any[];
  smsMessages: SMSItem[];
  smsReceived?: SMSReceivedItem[];
  smsTemplates?: SMSTemplate[];
  smsLines?: SMSLine[];
  smsAutomationRules?: SMSAutomationRule[];
  smsGatewayConfig?: SmsGatewayConfig;
  dailyTasks?: DailyTaskItem[];
  cards?: CardItem[];
  cardPipelines?: CardPipeline[];
  automationRules?: any[];
  automationRuns?: any[];
  salesGoals?: any[];
  commissionRules?: any[];
  commissionRecords?: any[];
  factories?: any[];
  forzaRecords?: any[];
  departments?: any[];
  roles?: any[];
  staffUsers?: StaffUserProfile[];
  approvalRequests?: any[];
  auditLogs?: any[];
  accountingConfig: AccountingConfig;
  accountingLogs: AccountingSyncLog[];
  websiteIntegration: WebsiteIntegration;
  importLogs: ImportLog[];
  exportLogs: ExportLog[];
  customFieldDefinitions?: CustomFieldDefinition[];
  attachments?: DossierAttachment[];
  pinnedRecords?: PinnedRecord[];
  dossierNotes?: DossierNote[];
}

export type DossierEntityType = 'contact' | 'deal' | 'order' | 'proforma';

export interface ActiveDossierTarget {
  entityType: DossierEntityType;
  entityId: string;
  returnModule?: string;
}

export interface RecurringFollowupConfig {
  enabled: boolean;
  intervalDays: number;
  nextDueDate?: string;
  nextDueRawDate?: string;
  lastCompletedAt?: string;
  note?: string;
  ownerUserId?: string;
  ownerName?: string;
  updatedAt?: string;
}

export interface CustomFieldDefinition {
  id: string;
  entityType: 'contact' | 'deal' | 'order';
  label: string;
  key: string;
  fieldType: 'text' | 'number' | 'date' | 'select' | 'checkbox';
  options?: string[];
  required?: boolean;
  createdBy: string;
  createdAt: string;
}

export interface DossierAttachment {
  id: string;
  entityType: DossierEntityType;
  entityId: string;
  fileName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  category: 'receipt' | 'catalog' | 'photo' | 'contract' | 'waybill' | 'other';
  note?: string;
  uploadedByUserId: string;
  uploadedByName: string;
  createdAt: string;
}

export interface PinnedRecord {
  id: string;
  userId: string;
  entityType: DossierEntityType;
  entityId: string;
  title: string;
  subtitle?: string;
  pinnedAt: string;
}

export interface DossierNote {
  id: string;
  entityType: DossierEntityType;
  entityId: string;
  content: string;
  isPinned: boolean;
  authorUserId: string;
  authorName: string;
  createdAt: string;
  updatedAt: string;
}

export type SmsProviderType =
  | 'kavenegar'
  | 'melipayamak'
  | 'farazsms'
  | 'smsir'
  | 'custom_http';

export interface SmsGatewayConfig {
  provider: SmsProviderType;
  providerLabel: string;
  enabled?: boolean;
  apiKey?: string;
  apiKeyMasked?: string;
  hasApiKey?: boolean;
  username?: string;
  password?: string;
  hasPassword?: boolean;
  defaultSenderLine: string;
  defaultLineNumber?: string;
  baseUrl?: string;
  customSendUrl?: string;
  customSendUrlTemplate?: string;
  customMethod?: 'GET' | 'POST';
  customSendMethod?: 'GET' | 'POST';
  customBodyTemplate?: string;
  customHeadersJson?: string;
  customBalanceUrl?: string;
  webhookSecret: string;
  isConnected: boolean;
  lastBalanceRials: number;
  lastBalanceSmsCount: number;
  estimatedCostPerPartRials: number;
  lastCheckedAt?: string;
  lastStatusMessage?: string;
  lastError?: string;
  updatedAt: string;
}

export interface DailyTaskItem {
  id: string;
  title: string;
  description?: string;
  assignedToUserId: string;
  assignedToName: string;
  assignedByUserId: string;
  assignedByName: string;
  dueDateJalali: string;
  dueDate?: string;
  dueRawDate: string;
  priority: 'low' | 'normal' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in_progress' | 'completed' | 'blocked';
  completionReport?: string;
  completedAt?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  relatedEntityTitle?: string;
  contactId?: string;
  contactName?: string;
  dealId?: string;
  dealTitle?: string;
  orderId?: string;
  proformaId?: string;
  createdAt: string;
  updatedAt: string;
}




