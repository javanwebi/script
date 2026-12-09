import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { generateApiKey, hashSecret, resolveSafeChildPath } from './security.ts';

const CRM_ENV_ROOT = path.basename(process.cwd()) === 'crm' ? path.resolve(process.cwd(), '..') : path.resolve(process.cwd());
dotenv.config({ path: path.join(CRM_ENV_ROOT, '.env') });
dotenv.config({ path: path.join(CRM_ENV_ROOT, 'crm', '.env') });
import {
  ApprovalRequestRecord,
  AttachmentRecord,
  AutomationRuleRecord,
  AutomationRunRecord,
  buildDefaultAutomationRules,
  buildDefaultCardPipelines,
  buildDefaultDepartments,
  buildDefaultRoles,
  buildDefaultSmsGatewayConfig,
  buildDefaultSystemSettings,
  CardItemRecord,
  CardPipelineRecord,
  ChequeInstallmentRecord,
  CommissionRecord,
  CommissionRuleRecord,
  CreditReservationRecord,
  CrmActivityRecord,
  CustomFieldDefinitionRecord,
  CustomerAddressRecord,
  CustomerFactoryRecord,
  CustomerMergeLogRecord,
  CustomerRelatedPersonRecord,
  CustomerSpecialPriceRecord,
  DailyTaskRecord,
  DepartmentRecord,
  DossierNoteRecord,
  FailedJobRecord,
  ForzaDiagnosticRecord,
  InternalNotificationRecord,
  OrderRecord,
  PaymentRecord,
  PinnedRecordItem,
  PriceHistoryRecord,
  ProformaVersionRecord,
  RecurringFollowupConfig,
  ReturnRequestRecord,
  RoleRecord,
  SalesGoalRecord,
  SecurityAuditLogRecord,
  ShipmentRecord,
  SmsGatewayConfigRecord,
  StaffUserRecord,
  SupplyRequestRecord,
  SupportTicketRecord,
  SystemSettingsRecord,
  UnifiedInquiryRecord,
  UserSessionRecord,
} from './schemaV3.ts';

export * from './schemaV3.ts';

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
  inviteTokenHash?: string;
  inviteUrl?: string;
  status: 'not_created' | 'active' | 'suspended';
  activatedAt?: string;
  lastSyncedAt?: string;
}

export interface ContactRecord {
  id: string;
  sourceSystem?: 'sanatpish' | 'crm' | 'excel';
  externalId?: string;
  externalRevision?: number;
  approvedB2B?: boolean;
  approvalStatus?: string;
  currentDebt?: number;
  lastExternalSyncAt?: string;
  name: string;
  type: 'person' | 'company';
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
  priceListId: string | null;
  gradeCode: string | null;
  commercialDataStatus?: 'not_linked' | 'linked' | 'needs_review';
  commercialDataSyncedAt?: string;
  paymentProfile: CustomerPaymentProfile;
  portalAccount: CustomerPortalAccount;
  createdAtDate: string;
  rawDate: string;
  updatedAt: string;
  accentColor?: 'teal' | 'salmon';
  isStarred?: boolean;
  customFields?: Record<string, any>;
  recurringFollowup?: RecurringFollowupConfig;
}

export interface PriceListRecord {
  id: string;
  code: string; // A, B, C, D, E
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

export interface PriceListItemRecord {
  id: string;
  sourceSystem?: 'sepidar';
  sku: string;
  accountingCode?: string;
  title: string;
  category: string;
  unit: string;
  stockQuantity: number;
  basePrice: number;
  prices: Record<string, number>; // priceListId -> price
  description?: string;
  isActive: boolean;
  updatedAt: string;
}

export interface StageRecord {
  id: string;
  title: string;
  order: number;
  description?: string;
  successRate?: number;
  stagnantIndicator?: boolean;
  rottenIndicator?: boolean;
}

export interface PipelineRecord {
  id: string;
  name: string;
  dealSuccessRate?: boolean;
  rottenRateAll?: boolean;
  stages: StageRecord[];
}

export interface DealRecord {
  id: string;
  code: number;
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
  stageName?: string;
  pipelineId: string;
  pipelineName?: string;
  status: 'Won' | 'Lost' | 'Pending';
  source?: 'manual' | 'website_sanatpish' | 'sms';
  accountingSyncStatus?: 'not_synced' | 'synced' | 'error';
  accountingInvoiceNo?: string;
  hasWarning?: boolean;
  warningReason?: string;
  createdAt: string;
  updatedAt?: string;
  expectedCloseDate?: string | null;
  phone?: string;
  email?: string;
  owner?: string;
  creator?: string;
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
  productList?: any[];
  buyerInfo?: any;
  isContactDeleted?: boolean;
  activities?: any[];
  nextActivity?: any;
  customFields?: Record<string, any>;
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

export interface AccountingConfigRecord {
  providerName: string;
  baseUrl: string;
  authType: 'bearer' | 'api_key_header' | 'basic' | 'query_param';
  authHeaderName: string;
  apiKeyOrToken: string;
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

export interface AccountingSyncLogRecord {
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

export interface ApiKeyRecord {
  id: string;
  name: string;
  preview: string;
  hash: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt?: string;
  isActive: boolean;
}

export interface WebhookLogRecord {
  id: string;
  timestamp: string;
  event: string;
  targetUrl: string;
  status: 'delivered' | 'queued_demo' | 'failed';
  httpStatus?: number;
  summary: string;
  payloadPreview?: string;
}

export interface WebsiteIntegrationRecord {
  siteName: string;
  siteUrl: string;
  framework: 'React';
  webhookUrl: string;
  webhookSecret: string;
  subscribedEvents: string[];
  apiKeys: ApiKeyRecord[];
  webhookLogs: WebhookLogRecord[];
}

export interface ImportLogRecord {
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

export interface ExportLogRecord {
  id: string;
  date: string;
  entityType: string;
  count: number;
  author: string;
  status: 'ready';
  fileName: string;
}

export interface SellerProfileRecord {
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

export interface SanatpishClientConfigRecord {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  connectedScopes: string[];
  lastSyncAt?: string;
  lastSyncStatus?: 'idle' | 'success' | 'error';
  lastSyncMessage?: string;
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

export interface ProformaBuyerInfoRecord {
  name: string;
  companyName?: string;
  economicCode?: string;
  registrationOrNationalNo?: string;
  phone?: string;
  mobile?: string;
  postalCode?: string;
  address?: string;
}

export interface ProformaLineItemRecord {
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

export interface ProformaTimelineEntryRecord {
  id: string;
  action: string;
  actor: string;
  timestamp: string;
  details?: string;
}

export interface ProformaRecord {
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
  buyer: ProformaBuyerInfoRecord;
  items: ProformaLineItemRecord[];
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
  timeline: ProformaTimelineEntryRecord[];
  shareToken?: string;
  shareTokenHash?: string;
  sharedAt?: string;
  customerDecisionNote?: string;
  customerDecidedAt?: string;
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
  approvedAt?: string;
  finalizedAt?: string;
}

export interface FinalInvoiceRecord {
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
  buyer: ProformaBuyerInfoRecord;
  items: ProformaLineItemRecord[];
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
  accountingStatus?:
    | 'draft'
    | 'ready_for_accounting'
    | 'pending_accounting'
    | 'registered'
    | 'error'
    | 'needs_revision'
    | 'voided_or_returned';
  accountingDocumentNo?: string;
  orderId?: string;
  voidedReason?: string;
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

export interface CustomerEventRecord {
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

export interface ApiAuditLogRecord {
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

export interface SyncStateRecord {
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

export interface CrmSettingsListsRecord {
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

export interface CrmDatabase {
  meta: {
    schemaVersion: string;
    storageEngine: 'json_repository' | 'preview_read_only' | 'postgresql';
    supabaseCompatible: true;
    updatedAt: string;
    adminClaimed?: boolean;
  };
  sellerProfile: SellerProfileRecord;
  sanatpishConfig: SanatpishClientConfigRecord;
  syncState: SyncStateRecord;
  proformas: ProformaRecord[];
  proformaVersions: ProformaVersionRecord[];
  finalInvoices: FinalInvoiceRecord[];
  customerEvents: CustomerEventRecord[];
  apiAuditLogs: ApiAuditLogRecord[];
  settingsLists: CrmSettingsListsRecord;
  priceLists: PriceListRecord[];
  priceListItems: PriceListItemRecord[];
  customerSpecialPrices: CustomerSpecialPriceRecord[];
  priceHistory: PriceHistoryRecord[];
  contacts: ContactRecord[];
  customerAddresses: CustomerAddressRecord[];
  customerRelatedPersons: CustomerRelatedPersonRecord[];
  customerMergeLogs: CustomerMergeLogRecord[];
  pipelines: PipelineRecord[];
  deals: DealRecord[];
  inquiries: UnifiedInquiryRecord[];
  orders: OrderRecord[];
  payments: PaymentRecord[];
  cheques: ChequeInstallmentRecord[];
  creditReservations: CreditReservationRecord[];
  supplyRequests: SupplyRequestRecord[];
  shipments: ShipmentRecord[];
  returns: ReturnRequestRecord[];
  activities: CrmActivityRecord[];
  notifications: InternalNotificationRecord[];
  supportTickets: SupportTicketRecord[];
  smsMessages: any[];
  smsReceived: any[];
  smsTemplates: any[];
  smsLines: any[];
  smsAutomationRules: any[];
  smsGatewayConfig: SmsGatewayConfigRecord;
  dailyTasks: DailyTaskRecord[];
  cards: CardItemRecord[];
  cardPipelines: CardPipelineRecord[];
  automationRules: AutomationRuleRecord[];
  automationRuns: AutomationRunRecord[];
  salesGoals: SalesGoalRecord[];
  commissionRules: CommissionRuleRecord[];
  commissionRecords: CommissionRecord[];
  factories: CustomerFactoryRecord[];
  forzaRecords: ForzaDiagnosticRecord[];
  departments: DepartmentRecord[];
  roles: RoleRecord[];
  users: StaffUserRecord[];
  userSessions: UserSessionRecord[];
  approvalRequests: ApprovalRequestRecord[];
  auditLogs: SecurityAuditLogRecord[];
  failedJobs: FailedJobRecord[];
  processedWebhookEventIds: string[];
  systemSettings: SystemSettingsRecord;
  accountingConfig: AccountingConfigRecord;
  accountingLogs: AccountingSyncLogRecord[];
  websiteIntegration: WebsiteIntegrationRecord;
  importLogs: ImportLogRecord[];
  exportLogs: ExportLogRecord[];
  customFieldDefinitions: CustomFieldDefinitionRecord[];
  attachments: AttachmentRecord[];
  pinnedRecords: PinnedRecordItem[];
  dossierNotes: DossierNoteRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const DB_PATH = path.join(DATA_DIR, 'crm-db.json');

function nowIso(): string {
  return new Date().toISOString();
}

export function formatPersianDateTime(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function formatJalaliDate(date = new Date()): string {
  try {
    const formatted = new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
    return formatted.replace(/-/g, '/');
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function addDaysToDate(days: number, baseDate = new Date()): Date {
  const copy = new Date(baseDate.getTime());
  copy.setDate(copy.getDate() + Math.max(0, Number(days) || 0));
  return copy;
}

export function buildDefaultSellerProfile(now = nowIso()): SellerProfileRecord {
  return {
    name: 'قطعه سرام',
    nationalId: '4489673094',
    economicCode: '44896730940002',
    registrationOrNationalNo: '',
    postalCode: '8918756911',
    phone: '09131515955',
    fax: '',
    address: 'یزد - بلوار جمهوری - محمود آباد - کوچه ۱۰۳ شهید حسین میر حسینی - خیابان انقلاب',
    defaultTaxEnabled: true,
    defaultTaxPercent: 10,
    defaultValidityDays: 3,
    nextProformaSerial: 1396,
    nextInvoiceSerial: 2001,
    stampImageDataUrl: '',
    updatedAt: now,
  };
}

export function buildDefaultSanatpishConfig(): SanatpishClientConfigRecord {
  return {
    baseUrl: process.env.SANATPISH_BASE_URL || 'https://sanatpish.com',
    clientId: process.env.SANATPISH_CLIENT_ID || '',
    clientSecret: process.env.SANATPISH_CLIENT_SECRET || '',
    connectedScopes: [],
    lastSyncStatus: 'idle',
    lastSyncMessage: 'آماده اتصال با کلیدهای OAuth2 سایت sanatpish.com',
  };
}

export function buildDefaultSyncState(): SyncStateRecord {
  return {
    pollingEnabled: true,
    isPaused: false,
    intervalSeconds: 15,
    isCurrentlyPolling: false,
    consecutiveFailures: 0,
    stats: {
      totalPolls: 0,
      newInquiriesImported: 0,
      newCustomersImported: 0,
      conflictsRecovered: 0,
    },
  };
}

export function buildDefaultSettingsLists(): CrmSettingsListsRecord {
  return {
    salesReps: [],
    lostReasons: [],
    leadSources: [],
    crmUsers: [],
  };
}

export function buildInitialDatabase(): CrmDatabase {
  const now = nowIso();
  const previewMode = process.env.CRM_PREVIEW_MODE === '1';
  const initialKey = generateApiKey('sp_live');
  const webhookSecret = `whsec_${crypto.randomBytes(16).toString('hex')}`;
  const accountingWebhookSecret = `accsec_${crypto.randomBytes(16).toString('hex')}`;
  const sanatpishConfig = buildDefaultSanatpishConfig();
  const syncState = buildDefaultSyncState();
  const smsGatewayConfig = buildDefaultSmsGatewayConfig(now, `smswh_${crypto.randomBytes(12).toString('hex')}`);
  if (previewMode) {
    // Never copy website, accounting, or SMS credentials into the isolated preview store.
    sanatpishConfig.clientId = '';
    sanatpishConfig.clientSecret = '';
    syncState.pollingEnabled = false;
    smsGatewayConfig.apiKey = '';
    smsGatewayConfig.username = '';
    smsGatewayConfig.password = '';
    smsGatewayConfig.isConnected = false;
  }

  const priceLists: PriceListRecord[] = [
    {
      id: 'pl-grade-a',
      code: 'A',
      name: 'لیست قیمت A (نمایندگی و پخش ویژه)',
      description: 'بالاترین سطح تخفیف برای نمایندگان رسمی و توزیع‌کنندگان قطعات صنعتی با خریدهای حجمی',
      discountPercentFromBase: 20,
      currency: 'IRR',
      isActive: true,
      lastSource: 'manual',
      lastSyncedAt: '',
      updatedAt: now,
    },
    {
      id: 'pl-grade-b',
      code: 'B',
      name: 'لیست قیمت B (عمده‌فروشی)',
      description: 'ویژه عمده‌فروشان، تأمین‌کنندگان و شرکت‌های پخش قطعات صنعتی',
      discountPercentFromBase: 14,
      currency: 'IRR',
      isActive: true,
      lastSource: 'manual',
      lastSyncedAt: '',
      updatedAt: now,
    },
    {
      id: 'pl-grade-c',
      code: 'C',
      name: 'لیست قیمت C (همکار و فروشگاه)',
      description: 'ویژه همکاران صنعتی، تعمیرکاران، پیمانکاران و فروشندگان قطعات',
      discountPercentFromBase: 8,
      currency: 'IRR',
      isActive: true,
      lastSource: 'manual',
      lastSyncedAt: '',
      updatedAt: now,
    },
    {
      id: 'pl-grade-d',
      code: 'D',
      name: 'لیست قیمت D (مصرف‌کننده سازمانی)',
      description: 'ویژه کارخانه‌ها، واحدهای تولیدی و مصرف‌کنندگان صنعتی مستقیم',
      discountPercentFromBase: 4,
      currency: 'IRR',
      isActive: true,
      lastSource: 'manual',
      lastSyncedAt: '',
      updatedAt: now,
    },
    {
      id: 'pl-grade-e',
      code: 'E',
      name: 'لیست قیمت E (پایه وب‌سایت)',
      description: 'قیمت پایه و عمومی درج‌شده در وب‌سایت sanatpish.com',
      discountPercentFromBase: 0,
      currency: 'IRR',
      isDefault: true,
      isActive: true,
      lastSource: 'manual',
      lastSyncedAt: '',
      updatedAt: now,
    },
  ];

  const priceListItems: PriceListItemRecord[] = previewMode ? [
    {
      id: 'preview-sku-hs-100',
      sku: 'HS-100',
      accountingCode: 'DEMO-HS-100',
      title: 'تسمه صنعتی HS FORZA',
      category: 'تسمه‌های صنعتی',
      unit: 'عدد',
      stockQuantity: 120,
      basePrice: 125000000,
      prices: { 'pl-grade-a': 100000000, 'pl-grade-b': 107500000, 'pl-grade-c': 115000000, 'pl-grade-d': 120000000, 'pl-grade-e': 125000000 },
      description: 'رکورد نمایشی؛ قیمت و موجودی واقعی نیست.',
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'preview-sku-pulley-200',
      sku: 'PL-200',
      accountingCode: 'DEMO-PL-200',
      title: 'پولی صنعتی دوشیار',
      category: 'پولی و متعلقات',
      unit: 'عدد',
      stockQuantity: 48,
      basePrice: 84000000,
      prices: { 'pl-grade-a': 67200000, 'pl-grade-b': 72240000, 'pl-grade-c': 77280000, 'pl-grade-d': 80640000, 'pl-grade-e': 84000000 },
      description: 'رکورد نمایشی؛ قیمت و موجودی واقعی نیست.',
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'preview-sku-bearing-300',
      sku: 'BR-300',
      accountingCode: 'DEMO-BR-300',
      title: 'یاتاقان صنعتی سری 300',
      category: 'یاتاقان و بلبرینگ',
      unit: 'عدد',
      stockQuantity: 75,
      basePrice: 56000000,
      prices: { 'pl-grade-a': 44800000, 'pl-grade-b': 48160000, 'pl-grade-c': 51520000, 'pl-grade-d': 53760000, 'pl-grade-e': 56000000 },
      description: 'رکورد نمایشی؛ قیمت و موجودی واقعی نیست.',
      isActive: true,
      updatedAt: now,
    },
  ] : [];

  const previewPaymentProfile: CustomerPaymentProfile = {
    allowedMethods: ['cash', 'credit', 'check'],
    defaultMethod: 'credit',
    cashDiscountPercent: 2,
    creditLimit: 500000000,
    creditUsed: 125000000,
    creditTermDays: 30,
    checkLimit: 300000000,
    checkMaxDays: 60,
    activeChecksCount: 1,
    activeChecksAmount: 75000000,
    notes: 'اطلاعات مالی نمونه و غیرواقعی',
  };
  const previewPortalAccount: CustomerPortalAccount = {
    enabled: false,
    siteUrl: 'https://sanatpish.com',
    username: '',
    status: 'not_created',
  };
  const contacts: ContactRecord[] = previewMode ? [
    {
      id: 'preview-customer-1',
      sourceSystem: 'crm',
      name: 'کارخانه نمونه فولاد آریا',
      type: 'company',
      companyName: 'فولاد آریا (نمونه)',
      mobile: '09000000001',
      email: 'sales@arya.example.invalid',
      phone: '02100000001',
      customerCode: 'DEMO-1001',
      accountingCode: 'DEMO-1001',
      city: 'تهران',
      address: 'نشانی نمایشی - داده واقعی نیست',
      description: 'مشتری نمونه برای مشاهده پرونده ۳۶۰ درجه CRM',
      owner: 'مدیر مجموعه',
      visibilityPermission: 'all_users',
      categories: ['فولاد', 'تسمه صنعتی'],
      priceListId: 'pl-grade-a',
      gradeCode: 'A',
      paymentProfile: { ...previewPaymentProfile },
      portalAccount: { ...previewPortalAccount },
      createdAtDate: '۱۴۰۵/۰۹/۱۷',
      rawDate: now,
      updatedAt: now,
      accentColor: 'teal',
      isStarred: true,
    },
    {
      id: 'preview-customer-2',
      sourceSystem: 'crm',
      name: 'شرکت بسته‌بندی سپهر',
      type: 'company',
      companyName: 'بسته‌بندی سپهر (نمونه)',
      mobile: '09000000002',
      email: 'procurement@sepehr.example.invalid',
      phone: '02100000002',
      customerCode: 'DEMO-1002',
      accountingCode: 'DEMO-1002',
      city: 'کرج',
      address: 'نشانی نمایشی - داده واقعی نیست',
      description: 'مشتری نمونه برای بررسی گرید و استعلام‌ها',
      owner: 'کارشناس فروش نمونه',
      visibilityPermission: 'all_users',
      categories: ['بسته‌بندی', 'کارتن'],
      priceListId: 'pl-grade-b',
      gradeCode: 'B',
      paymentProfile: { ...previewPaymentProfile, defaultMethod: 'cash', creditLimit: 250000000, creditUsed: 0 },
      portalAccount: { ...previewPortalAccount },
      createdAtDate: '۱۴۰۵/۰۹/۱۸',
      rawDate: now,
      updatedAt: now,
      accentColor: 'salmon',
      isStarred: false,
    },
    {
      id: 'preview-customer-3',
      sourceSystem: 'crm',
      name: 'واحد تولیدی پارس‌نساج',
      type: 'company',
      companyName: 'پارس‌نساج (نمونه)',
      mobile: '09000000003',
      email: 'buy@parsnasaj.example.invalid',
      phone: '02100000003',
      customerCode: 'DEMO-1003',
      accountingCode: 'DEMO-1003',
      city: 'اصفهان',
      address: 'نشانی نمایشی - داده واقعی نیست',
      description: 'مشتری نمونه با پرونده صنعتی',
      owner: 'کارشناس فروش نمونه',
      visibilityPermission: 'all_users',
      categories: ['نساجی', 'پارچه'],
      priceListId: 'pl-grade-c',
      gradeCode: 'C',
      paymentProfile: { ...previewPaymentProfile, defaultMethod: 'cash', creditLimit: 100000000, creditUsed: 0 },
      portalAccount: { ...previewPortalAccount },
      createdAtDate: '۱۴۰۵/۰۹/۱۹',
      rawDate: now,
      updatedAt: now,
      accentColor: 'teal',
      isStarred: false,
    },
  ] : [];

  const pipelines: PipelineRecord[] = [
    {
      id: 'pipeline-site',
      name: 'کاریز سایت (sanatpish.com)',
      dealSuccessRate: true,
      rottenRateAll: true,
      stages: [
        {
          id: 'negotiation',
          title: 'سفارش / مذاکره اولیه',
          description: 'دریافت سفارش از پنل سایت یا ثبت درخواست فروش',
          successRate: 30,
          stagnantIndicator: true,
          rottenIndicator: true,
          order: 1,
        },
        {
          id: 'followup',
          title: 'بررسی اعتبار و گرید',
          description: 'تایید لیست قیمت اختصاصی و سقف اعتبار/چک مشتری',
          successRate: 55,
          stagnantIndicator: false,
          rottenIndicator: false,
          order: 2,
        },
        {
          id: 'pricing',
          title: 'پیش‌فاکتور و تایید حسابداری',
          description: 'ارسال پیش‌فاکتور به حسابداری و هماهنگی پرداخت',
          successRate: 80,
          stagnantIndicator: true,
          rottenIndicator: true,
          order: 3,
        },
        {
          id: 'closing',
          title: 'فاکتور نهایی و ارسال بار',
          description: 'تایید تسویه/چک، صدور فاکتور رسمی و تحویل کالا',
          successRate: 100,
          stagnantIndicator: false,
          rottenIndicator: false,
          order: 4,
        },
      ],
    },
    {
      id: 'pipeline-sms',
      name: 'کاریز فروش تلفنی و پیامکی',
      dealSuccessRate: true,
      rottenRateAll: false,
      stages: [
        {
          id: 'sms-lead',
          title: 'سرنخ ورودی',
          description: 'تماس یا پیامک ورودی مشتری جدید',
          successRate: 25,
          stagnantIndicator: true,
          rottenIndicator: true,
          order: 1,
        },
        {
          id: 'sms-reply',
          title: 'مشاوره و ارسال لیست قیمت',
          description: 'تعیین گرید مشتری و ارسال لیست قیمت متناسب',
          successRate: 50,
          stagnantIndicator: false,
          rottenIndicator: false,
          order: 2,
        },
        {
          id: 'sms-invoice',
          title: 'ارسال پیش فاکتور',
          description: 'صدور پیش‌فاکتور با قیمت گرید مشتری',
          successRate: 75,
          stagnantIndicator: false,
          rottenIndicator: false,
          order: 3,
        },
        {
          id: 'sms-done',
          title: 'تسویه و تکمیل خرید',
          description: 'ثبت نهایی در حسابداری و ارسال',
          successRate: 100,
          stagnantIndicator: false,
          rottenIndicator: false,
          order: 4,
        },
      ],
    },
  ];

  const deals: DealRecord[] = previewMode ? [
    {
      id: 'preview-deal-1',
      code: 41001,
      title: 'تأمین تسمه خط تولید فولاد',
      contactId: 'preview-customer-1',
      customerName: 'کارخانه نمونه فولاد آریا',
      companyName: 'فولاد آریا (نمونه)',
      priceListId: 'pl-grade-a',
      gradeCode: 'A',
      paymentMethod: 'credit',
      amount: 250000000,
      currency: 'IRR',
      stageId: 'pricing',
      stageName: 'پیش‌فاکتور و تأیید حسابداری',
      pipelineId: 'pipeline-site',
      pipelineName: 'کاریز سایت (sanatpish.com)',
      status: 'Pending',
      source: 'manual',
      createdAt: now,
      updatedAt: now,
      owner: 'مدیر مجموعه',
      leadSource: 'ورودی نمایشی',
      nextActivityNote: 'پیگیری پیش‌فاکتور نمونه',
      notes: 'معامله آزمایشی؛ اطلاعات واقعی نیست.',
    },
    {
      id: 'preview-deal-2',
      code: 41002,
      title: 'استعلام پولی و متعلقات دستگاه بسته‌بندی',
      contactId: 'preview-customer-2',
      customerName: 'شرکت بسته‌بندی سپهر',
      companyName: 'بسته‌بندی سپهر (نمونه)',
      priceListId: 'pl-grade-b',
      gradeCode: 'B',
      paymentMethod: 'cash',
      amount: 84000000,
      currency: 'IRR',
      stageId: 'followup',
      stageName: 'بررسی اعتبار و گرید',
      pipelineId: 'pipeline-site',
      pipelineName: 'کاریز سایت (sanatpish.com)',
      status: 'Pending',
      source: 'manual',
      createdAt: now,
      updatedAt: now,
      owner: 'کارشناس فروش نمونه',
      leadSource: 'تماس مستقیم نمایشی',
      nextActivityNote: 'ارسال مشخصات فنی',
      notes: 'معامله آزمایشی؛ اطلاعات واقعی نیست.',
    },
  ] : [];

  const smsMessages: any[] = [];

  return {
    meta: {
      schemaVersion: '3.0.0',
      storageEngine: previewMode ? 'preview_read_only' : 'json_repository',
      supabaseCompatible: true,
      updatedAt: now,
      adminClaimed: previewMode,
    },
    sellerProfile: buildDefaultSellerProfile(now),
    sanatpishConfig,
    syncState,
    proformas: [],
    proformaVersions: [],
    finalInvoices: [],
    customerEvents: [],
    apiAuditLogs: [],
    settingsLists: buildDefaultSettingsLists(),
    priceLists,
    priceListItems,
    customerSpecialPrices: [],
    priceHistory: [],
    contacts,
    customerAddresses: [],
    customerRelatedPersons: [],
    customerMergeLogs: [],
    pipelines,
    deals,
    inquiries: [],
    orders: [],
    payments: [],
    cheques: [],
    creditReservations: [],
    supplyRequests: [],
    shipments: [],
    returns: [],
    activities: [],
    notifications: [],
    supportTickets: [],
    smsMessages,
    smsReceived: [],
    smsTemplates: [],
    smsLines: [],
    smsAutomationRules: [],
    smsGatewayConfig,
    dailyTasks: [],
    cards: [],
    cardPipelines: buildDefaultCardPipelines(now),
    automationRules: buildDefaultAutomationRules(now),
    automationRuns: [],
    salesGoals: [],
    commissionRules: [],
    commissionRecords: [],
    factories: [],
    forzaRecords: [],
    departments: buildDefaultDepartments(now),
    roles: buildDefaultRoles(now),
    users: [],
    userSessions: [],
    approvalRequests: [],
    auditLogs: [],
    failedJobs: [],
    processedWebhookEventIds: [],
    systemSettings: buildDefaultSystemSettings(now),
    accountingConfig: {
      providerName: 'اتصال عمومی API حسابداری (سپیدار / هلو / حسابفا / اختصاصی)',
      baseUrl: '',
      authType: 'bearer',
      authHeaderName: 'X-API-Key',
      apiKeyOrToken: previewMode ? '' : process.env.ACCOUNTING_API_KEY || '',
      endpoints: {
        pullPricesPath: '/api/items/prices',
        pullCustomerBalancePath: '/api/customers/balance',
        pushCustomerPath: '/api/customers',
        pushInvoicePath: '/api/invoices/proforma',
      },
      fieldMapping: {
        skuField: 'code',
        titleField: 'title',
        unitField: 'unit',
        stockField: 'stock',
        basePriceField: 'basePrice',
        gradeAField: 'priceA',
        gradeBField: 'priceB',
        gradeCField: 'priceC',
        gradeDField: 'priceD',
        gradeEField: 'priceE',
      },
      autoSyncEnabled: true,
      syncIntervalMinutes: 30,
      incomingWebhookSecret: accountingWebhookSecret,
      lastSyncStatus: 'idle',
      lastSyncMessage: 'آماده پیکربندی آدرس API نرم‌افزار حسابداری',
    },
    accountingLogs: [],
    websiteIntegration: {
      siteName: 'صنعت‌پیش (sanatpish.com)',
      siteUrl: 'https://sanatpish.com',
      framework: 'React',
      webhookUrl: 'https://sanatpish.com/api/crm-webhook',
      webhookSecret,
      subscribedEvents: [
        'price_list.updated',
        'customer.grade_changed',
        'customer.payment_changed',
        'portal.provisioned',
        'proforma.sent',
        'proforma.updated',
        'invoice.issued',
      ],
      apiKeys: [
        {
          id: 'key-default-sanatpish',
          name: 'کلید پیش‌فرض اتصال سایت sanatpish.com (React)',
          preview: initialKey.preview,
          hash: initialKey.hash,
          scopes: ['portal:read', 'prices:read', 'orders:write'],
          createdAt: formatPersianDateTime(),
          isActive: true,
        },
      ],
      webhookLogs: [],
    },
    importLogs: [],
    exportLogs: [],
    customFieldDefinitions: [],
    attachments: [],
    pinnedRecords: [],
    dossierNotes: [],
  };
}

class JsonCrmRepository {
  private cache: CrmDatabase | null = null;
  private writeQueue: Promise<unknown> = Promise.resolve();

  private ensureDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(BACKUPS_DIR)) {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    }
  }

  public createBackup(reason = 'manual'): { fileName: string; sizeBytes: number; createdAt: string } {
    this.ensureDir();
    const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || 'manual';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `crm-db-${stamp}-${safeReason}.json`;
    const targetPath = path.join(BACKUPS_DIR, fileName);
    if (fs.existsSync(DB_PATH)) {
      fs.copyFileSync(DB_PATH, targetPath);
    } else {
      const current = this.cache || buildInitialDatabase();
      fs.writeFileSync(targetPath, JSON.stringify(current, null, 2), 'utf8');
    }
    // Keep last 25 backups to avoid unbounded disk growth
    const files = this.listBackups();
    if (files.length > 25) {
      for (const old of files.slice(25)) {
        const oldPath = resolveSafeChildPath(BACKUPS_DIR, old.fileName);
        if (oldPath && fs.existsSync(oldPath)) {
          try {
            fs.unlinkSync(oldPath);
          } catch {
            // ignore cleanup errors
          }
        }
      }
    }
    const stat = fs.statSync(targetPath);
    return { fileName, sizeBytes: stat.size, createdAt: nowIso() };
  }

  public listBackups(): { fileName: string; sizeBytes: number; modifiedAt: string }[] {
    this.ensureDir();
    try {
      return fs
        .readdirSync(BACKUPS_DIR)
        .filter((f) => f.endsWith('.json') && f.startsWith('crm-db-'))
        .map((fileName) => {
          const full = path.join(BACKUPS_DIR, fileName);
          const st = fs.statSync(full);
          return { fileName, sizeBytes: st.size, modifiedAt: st.mtime.toISOString() };
        })
        .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    } catch {
      return [];
    }
  }

  public restoreBackup(fileName: string): CrmDatabase {
    this.ensureDir();
    const targetPath = resolveSafeChildPath(BACKUPS_DIR, fileName);
    if (!targetPath || !fs.existsSync(targetPath)) {
      throw new Error('فایل نسخه پشتیبان یافت نشد یا نام فایل نامعتبر است.');
    }
    const raw = fs.readFileSync(targetPath, 'utf8');
    const parsed = JSON.parse(raw) as CrmDatabase;
    if (!parsed || !Array.isArray(parsed.priceLists) || !Array.isArray(parsed.contacts)) {
      throw new Error('ساختار فایل پشتیبان نامعتبر است.');
    }
    // Save safety snapshot before overwriting
    if (fs.existsSync(DB_PATH)) {
      this.createBackup('pre_restore');
    }
    const migrated = this.applyForwardMigrations(parsed);
    this.write(migrated);
    return migrated;
  }

  private tryRecoverFromLatestBackup(): CrmDatabase | null {
    const backups = this.listBackups();
    for (const bk of backups) {
      const full = resolveSafeChildPath(BACKUPS_DIR, bk.fileName);
      if (!full) continue;
      try {
        const raw = fs.readFileSync(full, 'utf8');
        const parsed = JSON.parse(raw) as CrmDatabase;
        if (parsed && Array.isArray(parsed.priceLists) && Array.isArray(parsed.contacts)) {
          return this.applyForwardMigrations(parsed);
        }
      } catch {
        continue;
      }
    }
    return null;
  }

  private applyForwardMigrations(parsed: CrmDatabase): CrmDatabase {
    const now = nowIso();
    let migrated = false;

    if (!parsed.meta) {
      parsed.meta = {
        schemaVersion: '3.0.0',
        storageEngine: 'json_repository',
        supabaseCompatible: true,
        updatedAt: now,
        adminClaimed: false,
      };
      migrated = true;
    }

    const previousVersion = parsed.meta.schemaVersion || '2.0.0';
    if (previousVersion !== '3.0.0' && fs.existsSync(DB_PATH)) {
      try {
        this.createBackup(`pre_migrate_${previousVersion}`);
      } catch {
        // non-fatal
      }
    }

    if (!parsed.sellerProfile) {
      parsed.sellerProfile = buildDefaultSellerProfile(now);
      migrated = true;
    }
    if (!parsed.sanatpishConfig) {
      parsed.sanatpishConfig = buildDefaultSanatpishConfig();
      migrated = true;
    }
    if (!parsed.syncState) {
      parsed.syncState = buildDefaultSyncState();
      migrated = true;
    } else {
      parsed.syncState.isCurrentlyPolling = false;
    }
    if (!parsed.settingsLists) {
      parsed.settingsLists = buildDefaultSettingsLists();
      migrated = true;
    }
    if (!Array.isArray(parsed.proformas)) { parsed.proformas = []; migrated = true; }
    if (!Array.isArray(parsed.proformaVersions)) { parsed.proformaVersions = []; migrated = true; }
    if (!Array.isArray(parsed.finalInvoices)) { parsed.finalInvoices = []; migrated = true; }
    if (!Array.isArray(parsed.customerEvents)) { parsed.customerEvents = []; migrated = true; }
    if (!Array.isArray(parsed.apiAuditLogs)) { parsed.apiAuditLogs = []; migrated = true; }
    if (!Array.isArray(parsed.customerSpecialPrices)) { parsed.customerSpecialPrices = []; migrated = true; }
    if (!Array.isArray(parsed.priceHistory)) { parsed.priceHistory = []; migrated = true; }
    if (!Array.isArray(parsed.customerAddresses)) { parsed.customerAddresses = []; migrated = true; }
    if (!Array.isArray(parsed.customerRelatedPersons)) { parsed.customerRelatedPersons = []; migrated = true; }
    if (!Array.isArray(parsed.customerMergeLogs)) { parsed.customerMergeLogs = []; migrated = true; }
    if (!Array.isArray(parsed.inquiries)) { parsed.inquiries = []; migrated = true; }
    if (!Array.isArray(parsed.orders)) { parsed.orders = []; migrated = true; }
    if (!Array.isArray(parsed.payments)) { parsed.payments = []; migrated = true; }
    if (!Array.isArray(parsed.cheques)) { parsed.cheques = []; migrated = true; }
    if (!Array.isArray(parsed.creditReservations)) { parsed.creditReservations = []; migrated = true; }
    if (!Array.isArray(parsed.supplyRequests)) { parsed.supplyRequests = []; migrated = true; }
    if (!Array.isArray(parsed.shipments)) { parsed.shipments = []; migrated = true; }
    if (!Array.isArray(parsed.returns)) { parsed.returns = []; migrated = true; }
    if (!Array.isArray(parsed.activities)) { parsed.activities = []; migrated = true; }
    if (!Array.isArray(parsed.notifications)) { parsed.notifications = []; migrated = true; }
    if (!Array.isArray(parsed.supportTickets)) { parsed.supportTickets = []; migrated = true; }
    if (!Array.isArray(parsed.smsMessages)) { parsed.smsMessages = []; migrated = true; }
    if (!Array.isArray(parsed.smsReceived)) { parsed.smsReceived = []; migrated = true; }
    if (!Array.isArray(parsed.smsTemplates)) { parsed.smsTemplates = []; migrated = true; }
    if (!Array.isArray(parsed.smsLines)) { parsed.smsLines = []; migrated = true; }
    if (!Array.isArray(parsed.smsAutomationRules)) { parsed.smsAutomationRules = []; migrated = true; }
    if (!parsed.smsGatewayConfig) {
      parsed.smsGatewayConfig = buildDefaultSmsGatewayConfig(
        now,
        `smswh_${crypto.randomBytes(12).toString('hex')}`
      );
      migrated = true;
    }
    if (!Array.isArray(parsed.dailyTasks)) { parsed.dailyTasks = []; migrated = true; }
    if (!Array.isArray(parsed.cards)) { parsed.cards = []; migrated = true; }
    if (!Array.isArray(parsed.cardPipelines) || parsed.cardPipelines.length === 0) {
      parsed.cardPipelines = buildDefaultCardPipelines(now);
      migrated = true;
    }
    if (!Array.isArray(parsed.automationRules) || parsed.automationRules.length === 0) {
      parsed.automationRules = buildDefaultAutomationRules(now);
      migrated = true;
    }
    if (!Array.isArray(parsed.automationRuns)) { parsed.automationRuns = []; migrated = true; }
    if (!Array.isArray(parsed.salesGoals)) { parsed.salesGoals = []; migrated = true; }
    if (!Array.isArray(parsed.commissionRules)) { parsed.commissionRules = []; migrated = true; }
    if (!Array.isArray(parsed.commissionRecords)) { parsed.commissionRecords = []; migrated = true; }
    if (!Array.isArray(parsed.factories)) { parsed.factories = []; migrated = true; }
    if (!Array.isArray(parsed.forzaRecords)) { parsed.forzaRecords = []; migrated = true; }
    if (!Array.isArray(parsed.departments) || parsed.departments.length === 0) {
      parsed.departments = buildDefaultDepartments(now);
      migrated = true;
    }
    if (!Array.isArray(parsed.roles) || parsed.roles.length === 0) {
      parsed.roles = buildDefaultRoles(now);
      migrated = true;
    }
    if (!Array.isArray(parsed.users)) { parsed.users = []; migrated = true; }
    if (!Array.isArray(parsed.userSessions)) { parsed.userSessions = []; migrated = true; }
    if (!Array.isArray(parsed.approvalRequests)) { parsed.approvalRequests = []; migrated = true; }
    if (!Array.isArray(parsed.auditLogs)) { parsed.auditLogs = []; migrated = true; }
    if (!Array.isArray(parsed.failedJobs)) { parsed.failedJobs = []; migrated = true; }
    if (!Array.isArray(parsed.processedWebhookEventIds)) { parsed.processedWebhookEventIds = []; migrated = true; }
    if (!parsed.systemSettings) {
      parsed.systemSettings = buildDefaultSystemSettings(now);
      migrated = true;
    }
    if (!Array.isArray(parsed.customFieldDefinitions)) { parsed.customFieldDefinitions = []; migrated = true; }
    if (!Array.isArray(parsed.attachments)) { parsed.attachments = []; migrated = true; }
    if (!Array.isArray(parsed.pinnedRecords)) { parsed.pinnedRecords = []; migrated = true; }
    if (!Array.isArray(parsed.dossierNotes)) { parsed.dossierNotes = []; migrated = true; }

    if (parsed.websiteIntegration && Array.isArray(parsed.websiteIntegration.subscribedEvents)) {
      for (const ev of ['proforma.sent', 'proforma.updated', 'invoice.issued', 'customer.registered']) {
        if (!parsed.websiteIntegration.subscribedEvents.includes(ev)) {
          parsed.websiteIntegration.subscribedEvents.push(ev);
          migrated = true;
        }
      }
    }

    if (migrated || parsed.meta.schemaVersion !== '3.0.0') {
      parsed.meta.schemaVersion = '3.0.0';
      this.write(parsed);
    }
    return parsed;
  }

  public async initialize(): Promise<void> {}

  public async refresh(): Promise<void> {}

  public async flush(): Promise<void> {}

  public read(): CrmDatabase {
    if (this.cache) return this.cache;
    this.ensureDir();

    if (!fs.existsSync(DB_PATH)) {
      const initial = buildInitialDatabase();
      this.write(initial);
      return initial;
    }

    try {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as CrmDatabase;
      if (!parsed || !Array.isArray(parsed.priceLists) || !Array.isArray(parsed.contacts)) {
        throw new Error('Invalid CRM JSON root structure');
      }
      const migrated = this.applyForwardMigrations(parsed);
      this.cache = migrated;
      return migrated;
    } catch {
      // Attempt recovery from the latest valid backup before falling back to a fresh DB
      const recovered = this.tryRecoverFromLatestBackup();
      if (recovered) {
        this.write(recovered);
        return recovered;
      }
      const initial = buildInitialDatabase();
      this.write(initial);
      return initial;
    }
  }

  public invalidateCache(): void {
    this.cache = null;
  }

  public write(db: CrmDatabase): CrmDatabase {
    this.ensureDir();
    db.meta.updatedAt = nowIso();
    const serialized = JSON.stringify(db, null, 2);
    // Validate JSON round-trip before replacing production file
    JSON.parse(serialized);
    const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
    this.cache = db;
    return db;
  }

  public update(mutator: (db: CrmDatabase) => void): CrmDatabase {
    const db = this.read();
    // Deep snapshot for rollback if mutator throws mid-transaction
    const rollbackSnapshot = JSON.stringify(db);
    try {
      mutator(db);
      return this.write(db);
    } catch (err) {
      this.cache = JSON.parse(rollbackSnapshot) as CrmDatabase;
      throw err;
    }
  }

  public runExclusive<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = this.writeQueue.then(() => fn());
    this.writeQueue = next.catch(() => {});
    return next;
  }
}

export type CrmBackupRecord = { fileName: string; sizeBytes: number; createdAt: string };
export type CrmBackupListItem = { fileName: string; sizeBytes: number; modifiedAt: string };

export interface CrmRepositoryAdapter {
  read(): CrmDatabase;
  update(mutator: (db: CrmDatabase) => void): CrmDatabase;
  createBackup(reason?: string): CrmBackupRecord | Promise<CrmBackupRecord>;
  listBackups(): CrmBackupListItem[] | Promise<CrmBackupListItem[]>;
  restoreBackup(fileName: string): CrmDatabase | Promise<CrmDatabase>;
}

const jsonCrmRepository = new JsonCrmRepository();
let activeCrmRepository: CrmRepositoryAdapter = jsonCrmRepository;

/** Install the production repository adapter before the HTTP server starts.
 * The JSON implementation remains available only for local development and
 * the isolated read-only preview; production startup requires PostgreSQL. */
export function installCrmRepositoryAdapter(adapter: CrmRepositoryAdapter): () => void {
  const previous = activeCrmRepository;
  activeCrmRepository = adapter;
  return () => {
    activeCrmRepository = previous;
  };
}

export const crmRepo: CrmRepositoryAdapter = {
  read: () => activeCrmRepository.read(),
  update: (mutator) => activeCrmRepository.update(mutator),
  createBackup: (reason) => activeCrmRepository.createBackup(reason),
  listBackups: () => activeCrmRepository.listBackups(),
  restoreBackup: (fileName) => activeCrmRepository.restoreBackup(fileName),
};

export function convertCurrencyAmount(
  amount: number,
  from: 'TOMAN' | 'IRR',
  to: 'TOMAN' | 'IRR'
): number {
  const num = Number(amount) || 0;
  if (from === to) return Math.round(num);
  if (from === 'TOMAN' && to === 'IRR') return Math.round(num * 10);
  return Math.round(num / 10);
}

export function appendSecurityAuditLogInDb(
  d: CrmDatabase,
  entry: Omit<SecurityAuditLogRecord, 'id' | 'timestamp' | 'createdAt'>
) {
  d.auditLogs.unshift({
    id: `saud-${crypto.randomUUID()}`,
    timestamp: formatPersianDateTime(),
    createdAt: new Date().toISOString(),
    ...entry,
  });
  if (d.auditLogs.length > 500) {
    d.auditLogs = d.auditLogs.slice(0, 500);
  }
}

export function generateSupabaseSqlSchema(): string {
  return `-- Sanatpish CRM - Supabase (PostgreSQL) Migration Schema
-- Generated automatically from CRM JSON Repository structure

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Price Lists (Grades A, B, C, D, E)
CREATE TABLE IF NOT EXISTS public.price_lists (
  id TEXT PRIMARY KEY,
  code VARCHAR(16) NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  discount_percent_from_base NUMERIC(5,2) DEFAULT 0,
  currency VARCHAR(10) DEFAULT 'IRR',
  is_default BOOLEAN DEFAULT FALSE,
  is_active BOOLEAN DEFAULT TRUE,
  last_source VARCHAR(32) DEFAULT 'manual',
  last_synced_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Products & Multi-Grade Prices
CREATE TABLE IF NOT EXISTS public.price_list_items (
  id TEXT PRIMARY KEY,
  sku VARCHAR(64) NOT NULL UNIQUE,
  accounting_code VARCHAR(64),
  title TEXT NOT NULL,
  category TEXT DEFAULT '',
  unit VARCHAR(32) DEFAULT 'عدد',
  stock_quantity INTEGER DEFAULT 0,
  base_price NUMERIC(18,2) NOT NULL DEFAULT 0,
  prices JSONB NOT NULL DEFAULT '{}'::jsonb,
  description TEXT DEFAULT '',
  is_active BOOLEAN DEFAULT TRUE,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Contacts & Companies (with Grade, Payment Terms & sanatpish.com Portal)
CREATE TABLE IF NOT EXISTS public.contacts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type VARCHAR(16) NOT NULL CHECK (type IN ('person', 'company')),
  company_name TEXT,
  mobile VARCHAR(32),
  phone VARCHAR(32),
  email TEXT,
  customer_code VARCHAR(64),
  accounting_code VARCHAR(64),
  national_or_economic_id VARCHAR(64),
  city TEXT,
  address TEXT,
  role TEXT,
  field_of_activity TEXT,
  owner TEXT NOT NULL,
  price_list_id TEXT REFERENCES public.price_lists(id) ON DELETE SET NULL,
  grade_code VARCHAR(16) DEFAULT 'E',
  payment_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  portal_account JSONB NOT NULL DEFAULT '{}'::jsonb,
  categories TEXT[] DEFAULT '{}',
  is_starred BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contacts_mobile ON public.contacts(mobile);
CREATE INDEX IF NOT EXISTS idx_contacts_customer_code ON public.contacts(customer_code);
CREATE INDEX IF NOT EXISTS idx_contacts_price_list ON public.contacts(price_list_id);

-- 4. Pipelines & Deals
CREATE TABLE IF NOT EXISTS public.pipelines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  stages JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.deals (
  id TEXT PRIMARY KEY,
  code SERIAL,
  title TEXT NOT NULL,
  contact_id TEXT REFERENCES public.contacts(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  company_name TEXT,
  price_list_id TEXT REFERENCES public.price_lists(id) ON DELETE SET NULL,
  grade_code VARCHAR(16),
  payment_method VARCHAR(16) CHECK (payment_method IN ('cash', 'credit', 'check')),
  amount NUMERIC(18,2) DEFAULT 0,
  currency VARCHAR(10) DEFAULT 'IRR',
  pipeline_id TEXT REFERENCES public.pipelines(id) ON DELETE SET NULL,
  stage_id TEXT NOT NULL,
  status VARCHAR(16) DEFAULT 'Pending',
  source VARCHAR(32) DEFAULT 'manual',
  accounting_sync_status VARCHAR(32) DEFAULT 'not_synced',
  accounting_invoice_no TEXT,
  product_list JSONB DEFAULT '[]'::jsonb,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. API Keys & Integration Logs
CREATE TABLE IF NOT EXISTS public.api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  preview VARCHAR(64) NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes TEXT[] DEFAULT '{}',
  is_active BOOLEAN DEFAULT TRUE,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.integration_logs (
  id TEXT PRIMARY KEY,
  channel VARCHAR(32) NOT NULL, -- 'accounting' | 'website'
  direction VARCHAR(16) NOT NULL, -- 'INBOUND' | 'OUTBOUND'
  resource TEXT NOT NULL,
  status VARCHAR(32) NOT NULL,
  affected_count INTEGER DEFAULT 0,
  summary TEXT,
  payload_preview JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Seller Profile (Qateh Seram) & Proformas / Final Invoices
CREATE TABLE IF NOT EXISTS public.seller_profile (
  id TEXT PRIMARY KEY DEFAULT 'default',
  name TEXT NOT NULL,
  national_id VARCHAR(32),
  economic_code VARCHAR(32),
  registration_or_national_no VARCHAR(32),
  postal_code VARCHAR(32),
  phone VARCHAR(64),
  fax VARCHAR(64),
  address TEXT,
  default_tax_enabled BOOLEAN DEFAULT TRUE,
  default_tax_percent NUMERIC(5,2) DEFAULT 10,
  default_validity_days INTEGER DEFAULT 3,
  next_proforma_serial INTEGER DEFAULT 1396,
  next_invoice_serial INTEGER DEFAULT 2001,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.proformas (
  id TEXT PRIMARY KEY,
  source_system VARCHAR(32) DEFAULT 'crm',
  external_id TEXT,
  external_revision INTEGER DEFAULT 1,
  proforma_serial INTEGER NOT NULL UNIQUE,
  final_invoice_id TEXT,
  final_invoice_serial INTEGER UNIQUE,
  external_inquiry_id TEXT,
  external_order_id TEXT,
  deal_id TEXT REFERENCES public.deals(id) ON DELETE SET NULL,
  contact_id TEXT REFERENCES public.contacts(id) ON DELETE SET NULL,
  external_customer_id TEXT,
  assigned_expert TEXT,
  source VARCHAR(32) DEFAULT 'website_sanatpish',
  status VARCHAR(32) NOT NULL DEFAULT 'inquiry_new',
  issue_date_jalali VARCHAR(32),
  valid_until_jalali VARCHAR(32),
  validity_days INTEGER DEFAULT 3,
  buyer JSONB NOT NULL DEFAULT '{}'::jsonb,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(18,2) DEFAULT 0,
  additions NUMERIC(18,2) DEFAULT 0,
  discount NUMERIC(18,2) DEFAULT 0,
  tax_enabled BOOLEAN DEFAULT TRUE,
  tax_percent NUMERIC(5,2) DEFAULT 10,
  tax_amount NUMERIC(18,2) DEFAULT 0,
  payable_amount NUMERIC(18,2) DEFAULT 0,
  currency VARCHAR(10) DEFAULT 'TOMAN',
  sales_term_mode VARCHAR(16) DEFAULT 'cash',
  allowed_payment_methods TEXT[] DEFAULT '{"cash"}',
  selected_payment_method VARCHAR(16),
  payment_reference TEXT,
  paid_amount NUMERIC(18,2),
  notes TEXT DEFAULT '',
  include_stamp_on_final_invoice BOOLEAN DEFAULT FALSE,
  site_response_status VARCHAR(32) DEFAULT 'not_submitted',
  timeline JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (source_system, external_id)
);

-- 7. Independent Final Sales Invoices
CREATE TABLE IF NOT EXISTS public.final_invoices (
  id TEXT PRIMARY KEY,
  invoice_serial INTEGER NOT NULL UNIQUE,
  proforma_id TEXT REFERENCES public.proformas(id) ON DELETE RESTRICT,
  proforma_serial INTEGER NOT NULL,
  external_inquiry_id TEXT,
  external_order_id TEXT,
  contact_id TEXT REFERENCES public.contacts(id) ON DELETE SET NULL,
  external_customer_id TEXT,
  deal_id TEXT REFERENCES public.deals(id) ON DELETE SET NULL,
  assigned_expert TEXT,
  source VARCHAR(32) DEFAULT 'website_sanatpish',
  issue_date_jalali VARCHAR(32),
  buyer JSONB NOT NULL DEFAULT '{}'::jsonb,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(18,2) DEFAULT 0,
  additions NUMERIC(18,2) DEFAULT 0,
  discount NUMERIC(18,2) DEFAULT 0,
  tax_enabled BOOLEAN DEFAULT TRUE,
  tax_percent NUMERIC(5,2) DEFAULT 10,
  tax_amount NUMERIC(18,2) DEFAULT 0,
  payable_amount NUMERIC(18,2) DEFAULT 0,
  currency VARCHAR(10) DEFAULT 'TOMAN',
  payment_method VARCHAR(16) NOT NULL,
  payment_reference TEXT,
  paid_amount NUMERIC(18,2) NOT NULL,
  paid_at TEXT,
  include_stamp BOOLEAN DEFAULT FALSE,
  notes TEXT DEFAULT '',
  published_to_site_status VARCHAR(32) DEFAULT 'pending_site_api',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. Unified Customer 360 Events & Timeline
CREATE TABLE IF NOT EXISTS public.customer_events (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  external_customer_id TEXT,
  event_type VARCHAR(32) NOT NULL,
  title TEXT NOT NULL,
  details TEXT,
  actor TEXT NOT NULL,
  source_system VARCHAR(32) DEFAULT 'crm',
  related_proforma_id TEXT,
  related_invoice_id TEXT,
  related_deal_id TEXT,
  external_event_id TEXT,
  occurred_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_events_contact ON public.customer_events(contact_id, occurred_at DESC);

-- 9. Redacted API Audit Logs
CREATE TABLE IF NOT EXISTS public.api_audit_logs (
  id TEXT PRIMARY KEY,
  direction VARCHAR(32) NOT NULL,
  method VARCHAR(16) NOT NULL,
  path TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  duration_ms INTEGER DEFAULT 0,
  outcome VARCHAR(32) NOT NULL,
  summary TEXT,
  request_preview TEXT,
  response_preview TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
`;
}

export function verifyApiKeyInDb(candidateKey: string): ApiKeyRecord | null {
  const db = crmRepo.read();
  const candidateHash = hashSecret(candidateKey);
  const found = db.websiteIntegration.apiKeys.find(
    (k) => k.isActive && k.hash === candidateHash
  );
  if (found) {
    const updated = crmRepo.update((current) => {
      const activeKey = current.websiteIntegration.apiKeys.find(
        (key) => key.isActive && key.hash === candidateHash,
      );
      if (activeKey) activeKey.lastUsedAt = formatPersianDateTime();
    });
    return updated.websiteIntegration.apiKeys.find(
      (key) => key.isActive && key.hash === candidateHash,
    ) ?? null;
  }
  return null;
}

export function computeProformaFinancials(input: {
  items: Partial<ProformaLineItemRecord>[];
  additions?: number;
  discount?: number;
  taxEnabled?: boolean;
  taxPercent?: number;
}) {
  const items: ProformaLineItemRecord[] = (input.items || []).map((raw, idx) => {
    const qty = Math.max(0, Number(raw.quantity) || 0);
    const unitPrice = Math.max(0, Number(raw.unitPrice) || 0);
    const discountPercent = Math.min(100, Math.max(0, Number(raw.discountPercent) || 0));
    const lineGross = qty * unitPrice;
    const lineNet = Math.round(lineGross * (1 - discountPercent / 100));
    return {
      id: raw.id || `pitem-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      sku: String(raw.sku || '').trim(),
      accountingCode: raw.accountingCode ? String(raw.accountingCode).trim() : undefined,
      vitrinCode: raw.vitrinCode ? String(raw.vitrinCode).trim() : undefined,
      brand: raw.brand ? String(raw.brand).trim() : undefined,
      size: raw.size ? String(raw.size).trim() : undefined,
      model: raw.model ? String(raw.model).trim() : undefined,
      technicalSpecs: raw.technicalSpecs ? String(raw.technicalSpecs).trim() : undefined,
      title: String(raw.title || '').trim() || 'کالای درخواستی',
      quantity: qty,
      unit: String(raw.unit || 'عدد').trim() || 'عدد',
      unitPrice,
      discountPercent,
      totalPrice: lineNet,
      priceSource: raw.priceSource || 'manual',
      note: raw.note ? String(raw.note) : undefined,
    };
  });

  const subtotal = items.reduce((sum, it) => sum + it.totalPrice, 0);
  const additions = Math.max(0, Number(input.additions) || 0);
  const discount = Math.max(0, Number(input.discount) || 0);
  const taxEnabled = input.taxEnabled !== undefined ? Boolean(input.taxEnabled) : true;
  const taxPercent = Math.min(100, Math.max(0, Number(input.taxPercent ?? 10) || 0));
  const taxableBase = Math.max(0, subtotal + additions - discount);
  const taxAmount = taxEnabled ? Math.round((taxableBase * taxPercent) / 100) : 0;
  const payableAmount = taxableBase + taxAmount;

  return {
    items,
    subtotal,
    additions,
    discount,
    taxEnabled,
    taxPercent,
    taxAmount,
    payableAmount,
  };
}

export function appendCustomerEventInDb(
  d: CrmDatabase,
  input: Omit<CustomerEventRecord, 'id' | 'timestamp' | 'occurredAt'> & {
    id?: string;
    timestamp?: string;
    occurredAt?: string;
  }
) {
  if (!input.contactId) return;
  if (
    input.externalEventId &&
    d.customerEvents.some((ev) => ev.externalEventId === input.externalEventId)
  ) {
    return;
  }
  const entry: CustomerEventRecord = {
    id: input.id || `cev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    contactId: input.contactId,
    externalCustomerId: input.externalCustomerId,
    eventType: input.eventType,
    title: input.title,
    details: input.details,
    actor: input.actor || 'سیستم CRM',
    sourceSystem: input.sourceSystem || 'crm',
    relatedProformaId: input.relatedProformaId,
    relatedInvoiceId: input.relatedInvoiceId,
    relatedDealId: input.relatedDealId,
    externalEventId: input.externalEventId,
    timestamp: input.timestamp || formatPersianDateTime(),
    occurredAt: input.occurredAt || new Date().toISOString(),
  };
  d.customerEvents.unshift(entry);
  if (d.customerEvents.length > 600) {
    d.customerEvents = d.customerEvents.slice(0, 600);
  }
}

export function redactSensitiveText(input: unknown, maxLen = 350): string {
  const raw = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  if (!raw) return '';
  const scrubbed = raw
    .replace(/"(client_secret|clientSecret|access_token|accessToken|refresh_token|apiKey|api_key|secret|password|authorization)"\s*:\s*"[^"]*"/gi, '"$1":"[REDACTED]"')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/spc_sec_[A-Za-z0-9\-_]+/gi, 'spc_sec_[REDACTED]')
    .replace(/spc_[A-Za-z0-9\-_]+/gi, 'spc_[REDACTED]')
    .replace(/sp_live_[A-Za-z0-9\-_]+/gi, 'sp_live_[REDACTED]')
    .replace(/whsec_[A-Za-z0-9\-_]+/gi, 'whsec_[REDACTED]');
  return scrubbed.length > maxLen ? `${scrubbed.slice(0, maxLen)}…` : scrubbed;
}

