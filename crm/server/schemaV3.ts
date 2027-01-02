import type { PaymentMethodType, ProformaLineItemRecord } from './db.ts';

// ==================== RBAC, STAFF & ORGANIZATION ====================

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

export type ModulePermissionMap = Partial<Record<CrmModuleKey, CrmActionKey[]>>;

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

export interface DepartmentRecord {
  id: string;
  name: string;
  code: string;
  managerUserId?: string;
  description?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RoleRecord {
  id: string;
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  defaultDataScope: DataScopeType;
  permissions: ModulePermissionMap;
  defaultCommercialLimits: CommercialLimits;
  createdAt: string;
  updatedAt: string;
}

export interface StaffUserRecord {
  id: string;
  fullName: string;
  username: string;
  email: string;
  mobile?: string;
  jobTitle?: string;
  departmentId?: string;
  roleIds: string[];
  permissionOverrides?: ModulePermissionMap;
  dataScope: DataScopeType;
  commercialLimits: CommercialLimits;
  passwordHash: string;
  passwordResetTokenHash?: string;
  passwordResetExpiresAt?: string;
  isActive: boolean;
  isPrimaryAdmin?: boolean;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface UserSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  userAgent?: string;
  ipAddress?: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  revokedAt?: string;
}

export interface ApprovalRequestRecord {
  id: string;
  type:
    | 'discount_limit'
    | 'price_override'
    | 'deal_amount_limit'
    | 'credit_approval'
    | 'payment_confirmation'
    | 'final_invoice_request'
    | 'return_approval';
  status: 'pending' | 'approved' | 'rejected';
  entityType: 'proforma' | 'deal' | 'order' | 'payment' | 'return' | 'contact';
  entityId: string;
  entityTitle: string;
  requestedByUserId: string;
  requestedByName: string;
  reason: string;
  requestedValue?: number;
  allowedLimit?: number;
  decisionByUserId?: string;
  decisionByName?: string;
  decisionNote?: string;
  decidedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SecurityAuditLogRecord {
  id: string;
  timestamp: string;
  createdAt: string;
  userId?: string;
  userName: string;
  action: string;
  module: string;
  entityType?: string;
  entityId?: string;
  status: 'success' | 'denied' | 'failed';
  ipAddress?: string;
  reason?: string;
  details?: string;
}

// ==================== MULTI-CHANNEL INQUIRIES ====================

export type SalesChannelType =
  | 'website_sanatpish'
  | 'in_person'
  | 'phone'
  | 'exhibition'
  | 'referral'
  | 'messenger'
  | 'social'
  | 'accounting'
  | 'forza'
  | 'manual';

export interface UnifiedInquiryRecord {
  id: string;
  code: string;
  sourceSystem: 'sanatpish' | 'crm' | 'forza';
  externalId?: string;
  dedupeKey?: string;
  channel: SalesChannelType;
  contactId?: string;
  customerName: string;
  companyName?: string;
  phone?: string;
  assignedUserId?: string;
  assignedExpert?: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status:
    | 'new'
    | 'reviewing'
    | 'technical_check'
    | 'supply_check'
    | 'pricing'
    | 'proforma_ready'
    | 'converted'
    | 'cancelled';
  items: ProformaLineItemRecord[];
  notes?: string;
  attachments?: { id: string; name: string; url?: string; sizeBytes?: number }[];
  slaDeadlineAt: string;
  dealId?: string;
  proformaId?: string;
  history: { id: string; action: string; actor: string; timestamp: string; note?: string }[];
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

// ==================== PROFORMA VERSIONS ====================

export interface ProformaVersionRecord {
  id: string;
  proformaId: string;
  versionNumber: number;
  proformaSerial: number;
  statusAtSnapshot: string;
  currency: 'IRR' | 'TOMAN';
  items: ProformaLineItemRecord[];
  subtotal: number;
  additions: number;
  discount: number;
  taxEnabled: boolean;
  taxPercent: number;
  taxAmount: number;
  payableAmount: number;
  notes: string;
  changeReason: string;
  createdBy: string;
  createdAt: string;
}

// ==================== EXTENDED PAYMENT & ORDERS ====================

export type ExtendedPaymentMethod =
  | 'cash'
  | 'bank_transfer'
  | 'credit'
  | 'check'
  | 'installment'
  | 'mixed'
  | 'agreed';

export interface PaymentAllocationLeg {
  id: string;
  method: Exclude<ExtendedPaymentMethod, 'mixed'>;
  amount: number;
  dueDateJalali?: string;
  referenceNo?: string;
  chequeNo?: string;
  bankName?: string;
  note?: string;
  status: 'pending' | 'verified' | 'rejected';
}

export interface OrderItemRecord extends ProformaLineItemRecord {
  suppliedQuantity: number;
  shippedQuantity: number;
  returnedQuantity: number;
  supplyStatus:
    | 'available'
    | 'needs_check'
    | 'reserved'
    | 'shortage'
    | 'needs_procurement'
    | 'procuring'
    | 'ready_for_delivery'
    | 'out_of_stock';
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  sourceSystem: 'sanatpish' | 'crm';
  externalOrderId?: string;
  channel: SalesChannelType;
  contactId?: string;
  customerName: string;
  companyName?: string;
  phone?: string;
  dealId?: string;
  proformaId?: string;
  proformaSerial?: number;
  finalInvoiceId?: string;
  assignedUserId?: string;
  assignedExpert?: string;
  items: OrderItemRecord[];
  currency: 'IRR' | 'TOMAN';
  subtotal: number;
  discount: number;
  taxEnabled: boolean;
  taxPercent: number;
  taxAmount: number;
  shippingCost: number;
  payableAmount: number;
  paymentTermsSummary: string;
  paymentMethod: ExtendedPaymentMethod;
  paymentLegs: PaymentAllocationLeg[];
  financialStatus:
    | 'unpaid'
    | 'pending_verification'
    | 'partially_paid'
    | 'credit_approved'
    | 'paid';
  supplyStatus:
    | 'pending_check'
    | 'checking'
    | 'shortage'
    | 'procuring'
    | 'partial_ready'
    | 'ready';
  shippingStatus:
    | 'not_shipped'
    | 'preparing'
    | 'ready_to_ship'
    | 'partially_shipped'
    | 'shipped'
    | 'delivered'
    | 'delayed';
  status: 'draft' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'returned';
  priceLocked: boolean;
  requestedDeliveryDate?: string;
  agreedDeliveryDate?: string;
  actualDeliveryDate?: string;
  recipientName?: string;
  recipientPhone?: string;
  deliveryAddress?: string;
  deliveryLocation?: string;
  notes?: string;
  history: { id: string; action: string; actor: string; timestamp: string; note?: string }[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

// ==================== FINANCE: PAYMENTS, CHEQUES, CREDIT ====================

export interface PaymentRecord {
  id: string;
  code: string;
  contactId?: string;
  customerName: string;
  orderId?: string;
  proformaId?: string;
  invoiceId?: string;
  method: ExtendedPaymentMethod;
  legs: PaymentAllocationLeg[];
  amount: number;
  currency: 'IRR' | 'TOMAN';
  referenceNumber?: string;
  bankName?: string;
  paidDateJalali: string;
  dataSource: 'crm_manual' | 'crm_temp' | 'accounting_verified';
  verificationStatus: 'pending' | 'approved' | 'rejected';
  verifiedByUserId?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  decisionReason?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface ChequeInstallmentRecord {
  id: string;
  kind: 'cheque' | 'installment';
  contactId?: string;
  customerName: string;
  orderId?: string;
  paymentId?: string;
  chequeNumber?: string;
  sayyadId?: string;
  bankName?: string;
  amount: number;
  currency: 'IRR' | 'TOMAN';
  dueDateJalali: string;
  dueDateIso: string;
  status: 'pending' | 'cleared' | 'bounced' | 'overdue' | 'cancelled';
  dataSource: 'crm_manual' | 'accounting_verified';
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreditReservationRecord {
  id: string;
  contactId: string;
  customerName: string;
  orderId?: string;
  proformaId?: string;
  amount: number;
  currency: 'IRR' | 'TOMAN';
  status: 'reserved' | 'consumed' | 'released';
  approvedBy?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

// ==================== SUPPLY, SHIPPING & RETURNS ====================

export interface SupplyRequestRecord {
  id: string;
  code: string;
  orderId?: string;
  inquiryId?: string;
  proformaId?: string;
  sku: string;
  title: string;
  requestedQty: number;
  availableQty?: number;
  reservedQty?: number;
  status:
    | 'needs_check'
    | 'available'
    | 'reserved'
    | 'shortage'
    | 'needs_procurement'
    | 'procuring'
    | 'ready_for_delivery'
    | 'out_of_stock';
  stockSource: 'crm_unverified' | 'warehouse_checked' | 'accounting_synced';
  reservationExpiresAt?: string;
  expectedSupplyDate?: string;
  supplierName?: string;
  requestedBy: string;
  respondedBy?: string;
  responseNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShipmentRecord {
  id: string;
  code: string;
  orderId: string;
  orderNumber: string;
  contactId?: string;
  customerName: string;
  method: 'in_person_pickup' | 'courier' | 'freight' | 'post' | 'company_van' | 'other';
  carrierName?: string;
  trackingCode?: string;
  parcelNumber?: string;
  shippingCost: number;
  recipientName: string;
  recipientPhone: string;
  deliveryAddress: string;
  deliveryLocation?: string;
  requestedDeliveryDate?: string;
  agreedDeliveryDate?: string;
  actualDeliveredDate?: string;
  status: 'preparing' | 'ready' | 'in_transit' | 'delivered' | 'delayed' | 'cancelled';
  delayReason?: string;
  receiptNote?: string;
  isPartial: boolean;
  items: { orderItemId: string; sku: string; title: string; quantity: number }[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReturnRequestRecord {
  id: string;
  code: string;
  type: 'inquiry_cancel' | 'proforma_cancel' | 'order_cancel' | 'partial_return' | 'full_return' | 'exchange';
  orderId?: string;
  orderNumber?: string;
  proformaId?: string;
  invoiceId?: string;
  contactId?: string;
  customerName: string;
  items: { sku: string; title: string; quantity: number; unitPrice: number }[];
  reasonCategory: 'defect' | 'mismatch' | 'customer_change' | 'shipping_damage' | 'delay' | 'other';
  reasonDetails: string;
  technicalInspectionNote?: string;
  resolution: 'pending' | 'exchange' | 'refund_requested' | 'accounting_credit_note' | 'rejected';
  status: 'open' | 'inspecting' | 'approved' | 'rejected' | 'completed';
  refundAmount?: number;
  /** Undefined identifies legacy requests whose quantity was applied at creation. */
  quantityApplied?: boolean;
  warehouseReceiptAt?: string;
  warehouseReceiptItems?: {sku:string;quantity:number;ledgerId:number;quarantineId:string}[];
  satisfactionFollowupNote?: string;
  createdBy: string;
  decidedBy?: string;
  createdAt: string;
  updatedAt: string;
}

// ==================== ACTIVITIES, NOTIFICATIONS, SUPPORT, AUTOMATION ====================

export interface CrmActivityRecord {
  id: string;
  title: string;
  type:
    | 'call'
    | 'incoming_call'
    | 'meeting'
    | 'in_person_visit'
    | 'price_followup'
    | 'proforma_followup'
    | 'payment_followup'
    | 'credit_followup'
    | 'supply_followup'
    | 'shipping_followup'
    | 'factory_visit'
    | 'after_sales'
    | 'internal_task'
    | 'message'
    | 'invoice'
    | 'shipping'
    | 'financial'
    | 'note';
  date: string;
  rawDate: string;
  time?: string;
  durationMinutes?: number;
  priority: 'low' | 'normal' | 'high';
  isDone: boolean;
  outcome?: string;
  description?: string;
  ownerUserId?: string;
  owner: string;
  contactId?: string;
  personName?: string;
  personMobile?: string;
  companyName?: string;
  dealId?: string;
  dealTitle?: string;
  orderId?: string;
  proformaId?: string;
  hasReminder?: boolean;
  isRecurring?: boolean;
  recurrencePattern?: 'none' | 'daily' | 'weekly' | 'monthly';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface InternalNotificationRecord {
  id: string;
  userId?: string; // undefined => broadcast to managers/all
  title: string;
  body?: string;
  severity: 'info' | 'warning' | 'urgent';
  targetModule?: string;
  relatedEntityId?: string;
  isRead: boolean;
  createdAt: string;
}

export interface SupportTicketRecord {
  id: string;
  code: string;
  contactId?: string;
  customerName: string;
  channel: SalesChannelType;
  subject: string;
  description: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: 'open' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed';
  assignedExpert?: string;
  messages: { id: string; sender: string; body: string; timestamp: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRuleRecord {
  id: string;
  name: string;
  description: string;
  triggerEvent:
    | 'site_inquiry_created'
    | 'inquiry_sla_overdue'
    | 'proforma_expiring_soon'
    | 'inactive_customer'
    | 'order_shortage_detected'
    | 'payment_pending_verification'
    | 'discount_over_limit'
    | 'shipment_delayed'
    | 'cheque_due_soon';
  conditionThresholdHours?: number;
  conditionInactiveDays?: number;
  actionType: 'assign_expert' | 'notify_manager' | 'create_activity' | 'notify_department' | 'queue_sms';
  targetRoleCode?: string;
  targetExpertName?: string;
  actionMessageTemplate: string;
  isActive: boolean;
  executionCount: number;
  lastRunAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRunRecord {
  id: string;
  ruleId: string;
  ruleName: string;
  dedupeKey: string;
  entityType: string;
  entityId: string;
  status: 'executed' | 'skipped_duplicate' | 'error';
  summary: string;
  executedAt: string;
}

// ==================== GOALS & COMMISSIONS ====================

export interface SalesGoalRecord {
  id: string;
  userId?: string;
  userName: string;
  departmentId?: string;
  departmentName?: string;
  metricType: 'revenue' | 'new_customers' | 'deals_won' | 'conversion_rate' | 'response_speed_hours' | 'activities';
  targetValue: number;
  periodLabel: string;
  currency?: 'IRR' | 'TOMAN';
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommissionRuleRecord {
  id: string;
  name: string;
  ratePercent: number;
  basis: 'collected_sales' | 'confirmed_sales' | 'profit_margin';
  brandFilter?: string;
  categoryFilter?: string;
  excludeCancelledAndReturned: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface CommissionRecord {
  id: string;
  userId?: string;
  userName: string;
  periodLabel: string;
  orderId?: string;
  invoiceId?: string;
  baseAmount: number;
  ratePercent: number;
  commissionAmount: number;
  currency: 'IRR' | 'TOMAN';
  status: 'calculated' | 'approved' | 'paid' | 'voided_return';
  approvedBy?: string;
  paidAt?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

// ==================== INDUSTRIAL SALES & FORZA ====================

export interface FactoryMachinePartRecord {
  id: string;
  partName: string;
  partType: 'belt' | 'pulley' | 'bearing' | 'seal' | 'chain' | 'other';
  sku?: string;
  technicalSpecs: string;
  allowedBrands: string[];
  replacementIntervalDays: number;
  quantityPerUnit: number;
  isCriticalOrRare: boolean;
  lastPurchasedAt?: string;
  nextEstimatedNeedAt?: string;
  notes?: string;
}

export interface FactoryMachineRecord {
  id: string;
  hallName?: string;
  productionLineName: string;
  lineType?: string;
  machineName: string;
  model?: string;
  manufacturer?: string;
  serialNumber?: string;
  nameplateRef?: string;
  parts: FactoryMachinePartRecord[];
  maintenanceLogs: { id: string; dateJalali: string; issue: string; action: string; actor: string }[];
  createdAt: string;
}

export interface CustomerFactoryRecord {
  id: string;
  contactId: string;
  name: string;
  branchOrCity?: string;
  industryType?: string;
  address?: string;
  machines: FactoryMachineRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ForzaDiagnosticRecord {
  id: string;
  contactId?: string;
  customerName?: string;
  machineId?: string;
  eventType:
    | 'image_identification'
    | 'belt_marking_ocr'
    | 'cross_reference'
    | 'engineering_selection'
    | 'failure_analysis'
    | 'nameplate_recognition';
  detectedCode?: string;
  recommendedSkus: string[];
  summary: string;
  sourceSystem: 'forza_webhook' | 'crm_manual';
  externalEventId?: string;
  createdAt: string;
}

// ==================== CUSTOMER EXTRA ENTITIES & SMS ====================

export interface CustomerAddressRecord {
  id: string;
  contactId: string;
  label: string;
  city?: string;
  address: string;
  postalCode?: string;
  locationCoords?: string;
  recipientName?: string;
  recipientPhone?: string;
  isDefault?: boolean;
}

export interface CustomerRelatedPersonRecord {
  id: string;
  contactId: string;
  fullName: string;
  roleTitle: 'buyer' | 'technical' | 'finance_manager' | 'ceo' | 'warehouse' | 'other';
  roleLabel: string;
  mobile?: string;
  email?: string;
  note?: string;
}

export interface CustomerMergeLogRecord {
  id: string;
  primaryContactId: string;
  mergedContactId: string;
  mergedContactName: string;
  transferredCounts: {
    deals: number;
    proformas: number;
    orders: number;
    invoices: number;
    events: number;
  };
  mergedBy: string;
  reason?: string;
  createdAt: string;
}

export interface FailedJobRecord {
  id: string;
  jobType: 'sanatpish_sync' | 'webhook_outbound' | 'accounting_push' | 'sms_dispatch';
  target: string;
  payloadPreview: string;
  errorMessage: string;
  retryCount: number;
  maxRetries: number;
  status: 'pending_retry' | 'resolved' | 'exhausted';
  createdAt: string;
  lastAttemptAt: string;
}

export interface SystemSettingsRecord {
  companyName: string;
  defaultCurrency: 'TOMAN' | 'IRR';
  currencyRoundingPolicy: 'round_nearest_integer';
  pricingPriorityOrder: ('customer_special' | 'price_list_grade' | 'manual_override' | 'base_price')[];
  industries: string[];
  customerTypes: string[];
  salesChannels: { id: SalesChannelType; label: string; isActive: boolean }[];
  shippingMethods: { id: string; label: string; isActive: boolean }[];
  smsProviderStatus: 'not_connected' | 'connected';
  smsProviderName?: string;
  onlineGatewayContractStatus: 'contract_only_not_connected';
  updatedAt: string;
}

export interface CustomerSpecialPriceRecord {
  id: string;
  contactId: string;
  sku: string;
  title: string;
  specialPrice: number;
  currency: 'IRR' | 'TOMAN';
  minQty?: number;
  validUntilJalali?: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PriceHistoryRecord {
  id: string;
  sku: string;
  priceListId?: string;
  oldPrice: number;
  newPrice: number;
  currency: 'IRR' | 'TOMAN';
  source: 'manual' | 'excel' | 'accounting_api';
  changedBy: string;
  changedAt: string;
}

// ==================== DEFAULT BUILDERS ====================

const ALL_MODULES: CrmModuleKey[] = [
  'workspace',
  'contacts',
  'inquiries',
  'deals',
  'proformas',
  'orders',
  'invoices',
  'finance',
  'price_lists',
  'supply',
  'shipping',
  'returns',
  'activities',
  'sms',
  'reports',
  'goals',
  'automation',
  'industrial',
  'staff',
  'settings',
  'integrations',
];

const ALL_ACTIONS: CrmActionKey[] = [
  'view',
  'create',
  'edit',
  'approve',
  'cancel',
  'archive',
  'delete',
  'print',
  'download',
  'export_excel',
  'view_financials',
  'view_cost_profit',
  'edit_price',
  'apply_discount',
  'approve_credit',
  'approve_payment',
  'issue_final_invoice',
];

function fullModulePermissions(): ModulePermissionMap {
  const map: ModulePermissionMap = {};
  for (const mod of ALL_MODULES) {
    map[mod] = [...ALL_ACTIONS];
  }
  return map;
}

export function buildDefaultDepartments(now: string): DepartmentRecord[] {
  return [
    { id: 'dept-management', code: 'MGMT', name: 'مدیریت مجموعه', isActive: true, createdAt: now, updatedAt: now },
    { id: 'dept-sales-inperson', code: 'SALES_IN', name: 'فروش حضوری', isActive: true, createdAt: now, updatedAt: now },
    { id: 'dept-sales-online', code: 'SALES_WEB', name: 'فروش غیرحضوری و سایت', isActive: true, createdAt: now, updatedAt: now },
    { id: 'dept-crm', code: 'CRM', name: 'مدیریت مشتریان (CRM)', isActive: true, createdAt: now, updatedAt: now },
    { id: 'dept-finance', code: 'FIN', name: 'امور مالی و حسابداری', isActive: true, createdAt: now, updatedAt: now },
    { id: 'dept-warehouse', code: 'WH', name: 'انبار و تأمین کالا', isActive: true, createdAt: now, updatedAt: now },
    { id: 'dept-shipping', code: 'SHIP', name: 'ارسال و لجستیک', isActive: true, createdAt: now, updatedAt: now },
    { id: 'dept-support', code: 'SUP', name: 'پشتیبانی و خدمات پس از فروش', isActive: true, createdAt: now, updatedAt: now },
  ];
}

export function buildDefaultRoles(now: string): RoleRecord[] {
  return [
    {
      id: 'role-super-admin',
      code: 'super_admin',
      name: 'مدیر مجموعه',
      description: 'دسترسی کامل به تمام ماژول‌ها، تاییدیه‌ها، تنظیمات، کارکنان و امور مالی',
      isSystem: true,
      defaultDataScope: 'all',
      permissions: fullModulePermissions(),
      defaultCommercialLimits: {
        maxDiscountPercent: 100,
        minPricePercentOfBase: 0,
        maxDealAmount: 0, // 0 = unlimited
        canApproveCredit: true,
        canApprovePayment: true,
        canIssueFinalInvoice: true,
        canViewFinancials: true,
        canViewCostAndProfit: true,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-sales-manager',
      code: 'sales_manager',
      name: 'مدیر فروش',
      description: 'مدیریت تیم فروش، تایید تخفیف‌ها، اهداف، پورسانت‌ها و گزارش‌های مدیریتی',
      isSystem: true,
      defaultDataScope: 'all',
      permissions: {
        workspace: ['view'],
        contacts: ['view', 'create', 'edit', 'archive', 'export_excel', 'view_financials'],
        inquiries: ['view', 'create', 'edit', 'approve', 'cancel'],
        deals: ['view', 'create', 'edit', 'approve', 'cancel', 'export_excel', 'edit_price', 'apply_discount'],
        proformas: ['view', 'create', 'edit', 'approve', 'cancel', 'print', 'download', 'edit_price', 'apply_discount'],
        orders: ['view', 'create', 'edit', 'approve', 'cancel', 'print'],
        invoices: ['view', 'print', 'download'],
        finance: ['view', 'view_financials'],
        price_lists: ['view', 'create', 'edit', 'export_excel', 'edit_price'],
        supply: ['view', 'create'],
        shipping: ['view'],
        returns: ['view', 'create', 'approve'],
        activities: ['view', 'create', 'edit', 'delete'],
        sms: ['view', 'create'],
        reports: ['view', 'export_excel', 'print'],
        goals: ['view', 'create', 'edit', 'approve'],
        automation: ['view', 'create', 'edit'],
        industrial: ['view', 'create', 'edit'],
        staff: ['view'],
      },
      defaultCommercialLimits: {
        maxDiscountPercent: 25,
        minPricePercentOfBase: 75,
        maxDealAmount: 5_000_000_000,
        canApproveCredit: true,
        canApprovePayment: false,
        canIssueFinalInvoice: false,
        canViewFinancials: true,
        canViewCostAndProfit: true,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-inperson-sales',
      code: 'inperson_sales',
      name: 'کارشناس فروش حضوری',
      description: 'ثبت فروش حضوری سریع، مشتریان، معاملات، پیش‌فاکتور و پیگیری سفارش‌های خود',
      isSystem: true,
      defaultDataScope: 'own',
      permissions: {
        workspace: ['view'],
        contacts: ['view', 'create', 'edit'],
        inquiries: ['view', 'create', 'edit'],
        deals: ['view', 'create', 'edit', 'edit_price', 'apply_discount'],
        proformas: ['view', 'create', 'edit', 'print', 'download', 'edit_price', 'apply_discount'],
        orders: ['view', 'create', 'print'],
        price_lists: ['view'],
        supply: ['view', 'create'],
        shipping: ['view'],
        returns: ['view', 'create'],
        activities: ['view', 'create', 'edit'],
        sms: ['view', 'create'],
        industrial: ['view', 'create', 'edit'],
      },
      defaultCommercialLimits: {
        maxDiscountPercent: 5,
        minPricePercentOfBase: 90,
        maxDealAmount: 500_000_000,
        canApproveCredit: false,
        canApprovePayment: false,
        canIssueFinalInvoice: false,
        canViewFinancials: false,
        canViewCostAndProfit: false,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-online-sales',
      code: 'online_sales',
      name: 'کارشناس فروش غیرحضوری',
      description: 'پاسخ به استعلام‌های سایت، تلفن و پیام‌رسان‌ها، صدور پیش‌فاکتور و پیگیری',
      isSystem: true,
      defaultDataScope: 'assigned',
      permissions: {
        workspace: ['view'],
        contacts: ['view', 'create', 'edit'],
        inquiries: ['view', 'create', 'edit'],
        deals: ['view', 'create', 'edit', 'edit_price', 'apply_discount'],
        proformas: ['view', 'create', 'edit', 'print', 'download', 'edit_price', 'apply_discount'],
        orders: ['view', 'create', 'print'],
        price_lists: ['view'],
        supply: ['view', 'create'],
        shipping: ['view'],
        returns: ['view', 'create'],
        activities: ['view', 'create', 'edit'],
        sms: ['view', 'create'],
        industrial: ['view', 'create', 'edit'],
      },
      defaultCommercialLimits: {
        maxDiscountPercent: 5,
        minPricePercentOfBase: 90,
        maxDealAmount: 500_000_000,
        canApproveCredit: false,
        canApprovePayment: false,
        canIssueFinalInvoice: false,
        canViewFinancials: false,
        canViewCostAndProfit: false,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-crm-specialist',
      code: 'crm_specialist',
      name: 'کارشناس مدیریت مشتریان',
      description: 'تکمیل پرونده ۳۶۰ درجه مشتریان، شناسنامه کارخانه، پیگیری و ارتباطات',
      isSystem: true,
      defaultDataScope: 'all',
      permissions: {
        workspace: ['view'],
        contacts: ['view', 'create', 'edit', 'export_excel'],
        inquiries: ['view', 'create', 'edit'],
        deals: ['view'],
        proformas: ['view'],
        activities: ['view', 'create', 'edit'],
        sms: ['view', 'create'],
        industrial: ['view', 'create', 'edit'],
        reports: ['view'],
      },
      defaultCommercialLimits: {
        maxDiscountPercent: 0,
        minPricePercentOfBase: 100,
        maxDealAmount: 0,
        canApproveCredit: false,
        canApprovePayment: false,
        canIssueFinalInvoice: false,
        canViewFinancials: false,
        canViewCostAndProfit: false,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-finance',
      code: 'finance',
      name: 'مالی و حسابداری',
      description: 'تایید پرداخت، اعتبار، چک‌ها، اقساط، صدور فاکتور نهایی و اتصال حسابداری',
      isSystem: true,
      defaultDataScope: 'all',
      permissions: {
        workspace: ['view'],
        contacts: ['view', 'view_financials'],
        deals: ['view', 'view_financials'],
        proformas: ['view', 'print', 'download', 'view_financials'],
        orders: ['view', 'approve', 'view_financials'],
        invoices: ['view', 'create', 'approve', 'print', 'download', 'issue_final_invoice', 'view_financials'],
        finance: ['view', 'create', 'edit', 'approve', 'view_financials', 'view_cost_profit', 'approve_credit', 'approve_payment'],
        returns: ['view', 'approve'],
        reports: ['view', 'export_excel', 'print', 'view_financials'],
        integrations: ['view', 'edit'],
      },
      defaultCommercialLimits: {
        maxDiscountPercent: 10,
        minPricePercentOfBase: 85,
        maxDealAmount: 0,
        canApproveCredit: true,
        canApprovePayment: true,
        canIssueFinalInvoice: true,
        canViewFinancials: true,
        canViewCostAndProfit: true,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-warehouse',
      code: 'warehouse',
      name: 'انبار و تأمین',
      description: 'بررسی موجودی اقلام، رزرو کالا، ثبت کسری و هماهنگی تأمین',
      isSystem: true,
      defaultDataScope: 'all',
      permissions: {
        workspace: ['view'],
        inquiries: ['view'],
        orders: ['view', 'edit'],
        price_lists: ['view'],
        supply: ['view', 'create', 'edit', 'approve'],
        shipping: ['view', 'create', 'edit'],
        returns: ['view', 'edit'],
        activities: ['view', 'create', 'edit'],
      },
      defaultCommercialLimits: {
        maxDiscountPercent: 0,
        minPricePercentOfBase: 100,
        maxDealAmount: 0,
        canApproveCredit: false,
        canApprovePayment: false,
        canIssueFinalInvoice: false,
        canViewFinancials: false,
        canViewCostAndProfit: false,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-shipping',
      code: 'shipping',
      name: 'ارسال و تحویل',
      description: 'ثبت مرسوله، کد رهگیری، تحویل جزئی و نهایی و مدیریت تأخیر ارسال',
      isSystem: true,
      defaultDataScope: 'all',
      permissions: {
        workspace: ['view'],
        orders: ['view', 'edit'],
        supply: ['view'],
        shipping: ['view', 'create', 'edit', 'approve', 'print'],
        returns: ['view', 'edit'],
        activities: ['view', 'create', 'edit'],
      },
      defaultCommercialLimits: {
        maxDiscountPercent: 0,
        minPricePercentOfBase: 100,
        maxDealAmount: 0,
        canApproveCredit: false,
        canApprovePayment: false,
        canIssueFinalInvoice: false,
        canViewFinancials: false,
        canViewCostAndProfit: false,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-support',
      code: 'support',
      name: 'پشتیبانی و خدمات پس از فروش',
      description: 'مدیریت تیکت‌ها، مرجوعی‌ها، بررسی فنی قطعه و پیگیری رضایت مشتری',
      isSystem: true,
      defaultDataScope: 'all',
      permissions: {
        workspace: ['view'],
        contacts: ['view', 'edit'],
        orders: ['view'],
        shipping: ['view'],
        returns: ['view', 'create', 'edit'],
        activities: ['view', 'create', 'edit'],
        sms: ['view', 'create'],
        industrial: ['view', 'create', 'edit'],
      },
      defaultCommercialLimits: {
        maxDiscountPercent: 0,
        minPricePercentOfBase: 100,
        maxDealAmount: 0,
        canApproveCredit: false,
        canApprovePayment: false,
        canIssueFinalInvoice: false,
        canViewFinancials: false,
        canViewCostAndProfit: false,
      },
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function buildDefaultAutomationRules(now: string): AutomationRuleRecord[] {
  return [
    {
      id: 'auto-rule-site-inquiry',
      name: 'ارجاع خودکار استعلام سایت به کارشناس غیرحضوری',
      description: 'درخواست‌های جدید ورودی از سایت sanatpish.com را به کارشناس فروش غیرحضوری ارجاع می‌دهد.',
      triggerEvent: 'site_inquiry_created',
      actionType: 'assign_expert',
      targetRoleCode: 'online_sales',
      actionMessageTemplate: 'استعلام جدید سایت {{code}} برای پیگیری به شما ارجاع شد.',
      isActive: true,
      executionCount: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'auto-rule-sla-overdue',
      name: 'هشدار تأخیر پاسخ‌گویی به استعلام',
      description: 'اگر استعلامی بیش از مهلت تعیین‌شده بدون پاسخ بماند، به مدیر فروش اعلان ارسال می‌شود.',
      triggerEvent: 'inquiry_sla_overdue',
      conditionThresholdHours: 4,
      actionType: 'notify_manager',
      targetRoleCode: 'sales_manager',
      actionMessageTemplate: 'استعلام {{code}} از مهلت پاسخ‌گویی عبور کرده است.',
      isActive: true,
      executionCount: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'auto-rule-proforma-expiring',
      name: 'یادآوری پیش‌فاکتور نزدیک انقضا',
      description: 'برای پیش‌فاکتورهای ارسال‌شده که نزدیک انقضا هستند، فعالیت پیگیری ایجاد می‌کند.',
      triggerEvent: 'proforma_expiring_soon',
      conditionThresholdHours: 24,
      actionType: 'create_activity',
      actionMessageTemplate: 'پیگیری پیش‌فاکتور #{{serial}} پیش از پایان اعتبار',
      isActive: true,
      executionCount: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'auto-rule-shortage-supply',
      name: 'ارجاع سفارش دارای کسری به واحد تأمین',
      description: 'اقلام دارای کسری در سفارش را بلافاصله برای واحد انبار و تأمین اعلان می‌کند.',
      triggerEvent: 'order_shortage_detected',
      actionType: 'notify_department',
      targetRoleCode: 'warehouse',
      actionMessageTemplate: 'کسری کالا در سفارش {{code}} نیازمند بررسی تأمین است.',
      isActive: true,
      executionCount: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'auto-rule-payment-finance',
      name: 'ارجاع پرداخت تأییدنشده به واحد مالی',
      description: 'پرداخت‌های ثبت‌شده در انتظار تایید را در کارتابل واحد مالی نمایش می‌دهد.',
      triggerEvent: 'payment_pending_verification',
      actionType: 'notify_department',
      targetRoleCode: 'finance',
      actionMessageTemplate: 'پرداخت {{code}} در انتظار بررسی و تایید مالی است.',
      isActive: true,
      executionCount: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'auto-rule-cheque-due',
      name: 'هشدار چک یا قسط نزدیک سررسید',
      description: 'چک‌ها و اقساط با سررسید کمتر از ۳ روز را به واحد مالی یادآوری می‌کند.',
      triggerEvent: 'cheque_due_soon',
      conditionThresholdHours: 72,
      actionType: 'notify_department',
      targetRoleCode: 'finance',
      actionMessageTemplate: 'سررسید چک/قسط {{code}} نزدیک است.',
      isActive: true,
      executionCount: 0,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function buildDefaultSystemSettings(now: string): SystemSettingsRecord {
  return {
    companyName: 'صنعت‌پیش / قطعه سرام',
    defaultCurrency: 'TOMAN',
    currencyRoundingPolicy: 'round_nearest_integer',
    pricingPriorityOrder: ['manual_override', 'customer_special', 'price_list_grade', 'base_price'],
    industries: [
      'کاشی و سرامیک',
      'صنایع فولاد و معدن',
      'صنایع غذایی و بسته‌بندی',
      'نساجی و ریسندگی',
      'سیمان و مصالح ساختمانی',
      'کشاورزی و ماشین‌آلات',
      'خودروسازی و قطعه‌سازی',
      'سایر صنایع',
    ],
    customerTypes: ['کارخانه / تولیدی', 'فروشگاه / همکار', 'نمایندگی پخش', 'تعمیرگاه و پیمانکار', 'مصرف‌کننده نهایی'],
    salesChannels: [
      { id: 'in_person', label: 'فروش حضوری', isActive: true },
      { id: 'website_sanatpish', label: 'وب‌سایت sanatpish.com', isActive: true },
      { id: 'phone', label: 'تماس تلفنی', isActive: true },
      { id: 'exhibition', label: 'نمایشگاه', isActive: true },
      { id: 'referral', label: 'معرفی', isActive: true },
      { id: 'messenger', label: 'پیام‌رسان‌ها', isActive: true },
      { id: 'social', label: 'شبکه‌های اجتماعی', isActive: true },
      { id: 'forza', label: 'FORZA', isActive: true },
      { id: 'accounting', label: 'حسابداری', isActive: true },
      { id: 'manual', label: 'ثبت دستی', isActive: true },
    ],
    shippingMethods: [
      { id: 'in_person_pickup', label: 'تحویل حضوری در محل', isActive: true },
      { id: 'courier', label: 'پیک شهری', isActive: true },
      { id: 'freight', label: 'باربری بین‌شهری', isActive: true },
      { id: 'post', label: 'پست / تیپاکس', isActive: true },
      { id: 'company_van', label: 'خودرو شرکت', isActive: true },
    ],
    smsProviderStatus: 'not_connected',
    onlineGatewayContractStatus: 'contract_only_not_connected',
    updatedAt: now,
  };
}

// ==================== V3.1 FULL-PAGE DOSSIER ENHANCEMENTS ====================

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

export interface CustomFieldDefinitionRecord {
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

export interface AttachmentRecord {
  id: string;
  entityType: 'contact' | 'deal' | 'order' | 'proforma';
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

export interface PinnedRecordItem {
  id: string;
  userId: string;
  entityType: 'contact' | 'deal' | 'order' | 'proforma';
  entityId: string;
  title: string;
  subtitle?: string;
  pinnedAt: string;
}

export interface DossierNoteRecord {
  id: string;
  entityType: 'contact' | 'deal' | 'order' | 'proforma';
  entityId: string;
  content: string;
  isPinned: boolean;
  authorUserId: string;
  authorName: string;
  createdAt: string;
  updatedAt: string;
}

// ==================== V3.2 REAL SMS GATEWAY, DAILY STAFF TASKS & PERSISTENT CARDS ====================

export type SmsProviderType =
  | 'kavenegar'
  | 'melipayamak'
  | 'farazsms'
  | 'smsir'
  | 'custom_http';

export interface SmsGatewayConfigRecord {
  provider: SmsProviderType;
  providerLabel: string;
  apiKey: string;
  username?: string;
  password?: string;
  defaultSenderLine: string;
  baseUrl?: string;
  customSendUrlTemplate?: string;
  customMethod?: 'GET' | 'POST';
  customBodyTemplate?: string;
  customHeadersJson?: string;
  customBalanceUrl?: string;
  webhookSecret: string;
  isConnected: boolean;
  lastBalanceRials: number;
  lastBalanceSmsCount: number;
  estimatedCostPerPartRials: number;
  lastCheckedAt?: string;
  lastError?: string;
  updatedAt: string;
}

export interface DailyTaskRecord {
  id: string;
  title: string;
  description?: string;
  assignedToUserId: string;
  assignedToName: string;
  assignedByUserId: string;
  assignedByName: string;
  dueDateJalali: string;
  dueRawDate: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: 'todo' | 'in_progress' | 'completed' | 'blocked';
  completionReport?: string;
  completedAt?: string;
  contactId?: string;
  contactName?: string;
  dealId?: string;
  dealTitle?: string;
  orderId?: string;
  proformaId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CardStageRecord {
  id: string;
  title: string;
  order: number;
  description: string;
  stagnantIndicator: boolean;
  rottenIndicator: boolean;
}

export interface CardPipelineRecord {
  id: string;
  name: string;
  rottenRateAll: boolean;
  warningLimit: boolean;
  stages: CardStageRecord[];
  updatedAt?: string;
}

export interface CardItemRecord {
  id: string;
  title: string;
  description?: string;
  pipelineId: string;
  pipelineName: string;
  stageId: string;
  stageName: string;
  owner: string;
  ownerUserId?: string;
  personName?: string;
  companyName?: string;
  relatedDealTitle?: string;
  relatedDealId?: string;
  dueDate?: string;
  dueTime?: string;
  hasWarning?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export function buildDefaultSmsGatewayConfig(now: string, webhookSecret: string): SmsGatewayConfigRecord {
  return {
    provider: 'kavenegar',
    providerLabel: 'کاوه‌نگار (Kavenegar)',
    apiKey: process.env.SMS_GATEWAY_API_KEY || '',
    username: process.env.SMS_GATEWAY_USERNAME || '',
    password: process.env.SMS_GATEWAY_PASSWORD || '',
    defaultSenderLine: process.env.SMS_GATEWAY_SENDER || '',
    baseUrl: '',
    customSendUrlTemplate: '',
    customMethod: 'POST',
    customBodyTemplate: '{"from":"{from}","to":"{to}","message":"{message}"}',
    customHeadersJson: '{"Authorization":"Bearer {apiKey}"}',
    customBalanceUrl: '',
    webhookSecret,
    isConnected: Boolean(process.env.SMS_GATEWAY_API_KEY && process.env.SMS_GATEWAY_SENDER),
    lastBalanceRials: 0,
    lastBalanceSmsCount: 0,
    estimatedCostPerPartRials: 1650,
    updatedAt: now,
  };
}

export function buildDefaultCardPipelines(now: string): CardPipelineRecord[] {
  return [
    {
      id: 'card-pipeline-operations',
      name: 'کاریز پیگیری و عملیات مشتریان',
      rottenRateAll: true,
      warningLimit: false,
      stages: [
        {
          id: 'planned',
          title: 'برنامه‌ریزی شده',
          order: 1,
          description: 'کارها و کارت‌های جدید ثبت‌شده',
          stagnantIndicator: true,
          rottenIndicator: true,
        },
        {
          id: 'in-progress',
          title: 'در حال انجام',
          order: 2,
          description: 'در دست پیگیری کارشناس',
          stagnantIndicator: false,
          rottenIndicator: false,
        },
        {
          id: 'completed',
          title: 'انجام شده',
          order: 3,
          description: 'تکمیل و بسته شده',
          stagnantIndicator: false,
          rottenIndicator: false,
        },
      ],
      updatedAt: now,
    },
  ];
}

// ==================== V3.3 INVENTORY, RESERVATION & FULFILLMENT TABLES ====================

export interface InventoryLocationRecord {
  id: string;
  source_binding?: string;
  location_code: string;
  warehouse_name: string;
  zone_name?: string;
  aisle_name?: string;
  shelf_name?: string;
  bin_name?: string;
  description?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InventoryStockLedgerRecord {
  id: number;
  source_binding?: string;
  sku: string;
  location_id?: string;
  warehouse_name: string;
  event_type:
    | 'receipt'
    | 'reserve'
    | 'release'
    | 'ship'
    | 'return'
    | 'adjust'
    | 'count'
    | 'transfer_out'
    | 'transfer_in';
  quantity_delta: number;
  quantity_after: number;
  reference_type?: string;
  reference_id?: string;
  actor_user_id?: string;
  actor_name?: string;
  reason?: string;
  note?: string;
  created_at: string;
}

export interface InventoryReceiptRecord {
  id: string;
  source_binding?: string;
  receipt_code: string;
  supplier_name?: string;
  purchase_reference?: string;
  warehouse_name: string;
  receipt_date: string;
  status: 'draft' | 'received' | 'pending_invoice' | 'verified' | 'cancelled';
  received_by_user_id?: string;
  received_by_name?: string;
  verified_by_user_id?: string;
  verified_at?: string;
  note?: string;
  created_at: string;
  updated_at: string;
}

export interface InventoryReceiptItemRecord {
  id: string;
  source_binding?: string;
  receipt_id: string;
  sku: string;
  title: string;
  unit: string;
  expected_qty: number;
  received_qty: number;
  unit_price_rial?: number;
  condition_note?: string;
  location_id?: string;
  created_at: string;
}

export interface InventoryReservationRecord {
  id: string;
  source_binding?: string;
  reservation_code: string;
  order_id?: string;
  contact_id?: string;
  sku: string;
  location_id?: string;
  quantity_reserved: number;
  status: 'active' | 'released' | 'expired' | 'fulfilled';
  reserved_by_user_id?: string;
  reserved_by_name?: string;
  reserved_at: string;
  expires_at?: string;
  fulfilled_at?: string;
  released_by_user_id?: string;
  released_at?: string;
  release_reason?: string;
  note?: string;
}

export interface InventoryReservationItemRecord {
  id: string;
  reservation_id: string;
  sku: string;
  title: string;
  unit: string;
  quantity: number;
  unit_price_rial?: number;
  created_at: string;
}

export interface InventoryDiscrepancyRecord {
  id: string;
  source_binding?: string;
  discrepancy_code: string;
  sku: string;
  location_id?: string;
  system_qty: number;
  physical_qty: number;
  difference_qty: number;
  reason_category:
    | 'data_entry'
    | 'theft'
    | 'damage'
    | 'expired'
    | 'misplacement'
    | 'system_error'
    | 'other';
  reason_details: string;
  reported_by_user_id?: string;
  reported_by_name?: string;
  reported_at: string;
  status: 'open' | 'investigating' | 'approved' | 'rejected' | 'resolved';
  resolved_by_user_id?: string;
  resolved_at?: string;
  resolution_note?: string;
  adjustment_ledger_id?: number;
}

export interface StockCountSessionRecord {
  id: string;
  source_binding?: string;
  count_code: string;
  warehouse_name: string;
  status: 'planned' | 'in_progress' | 'completed' | 'cancelled';
  counted_by_user_id?: string;
  counted_by_name?: string;
  started_at?: string;
  completed_at?: string;
  note?: string;
}

export interface StockCountItemRecord {
  id: string;
  session_id: string;
  sku: string;
  title: string;
  location_id?: string;
  system_qty: number;
  counted_qty: number;
  difference_qty: number;
  recount_required: boolean;
  note?: string;
  created_at: string;
}

export interface WarehouseExitCheckRecord {
  id: string;
  source_binding?: string;
  check_code: string;
  order_id?: string;
  shipment_id?: string;
  checked_by_user_id?: string;
  checked_by_name?: string;
  checked_at: string;
  status: 'pending' | 'passed' | 'failed' | 'rework';
  items_checked: number;
  items_passed: number;
  items_failed: number;
  failure_reason?: string;
  note?: string;
}

export interface OrderFulfillmentTaskRecord {
  id: string;
  source_binding?: string;
  task_code: string;
  order_id: string;
  contact_id?: string;
  assigned_to_user_id?: string;
  assigned_to_name?: string;
  status:
    | 'new'
    | 'assigned'
    | 'picking'
    | 'quality_check'
    | 'ready_for_shipping'
    | 'shipped'
    | 'completed'
    | 'cancelled';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  started_at?: string;
  completed_at?: string;
  created_by_user_id?: string;
  created_by_name?: string;
  created_at: string;
  updated_at: string;
}

export interface FulfillmentTaskItemRecord {
  id: string;
  task_id: string;
  order_item_id?: string;
  sku: string;
  title: string;
  quantity_requested: number;
  quantity_picked: number;
  quantity_checked: number;
  quantity_shipped: number;
  location_id?: string;
  supply_status:
    | 'needs_check'
    | 'available'
    | 'reserved'
    | 'shortage'
    | 'needs_procurement'
    | 'procuring'
    | 'ready_for_delivery'
    | 'out_of_stock';
  quality_status: 'pending' | 'passed' | 'failed' | 'rework';
  note?: string;
  created_at: string;
  updated_at: string;
}

export interface ProductCreationRequestRecord {
  id: string;
  source_binding?: string;
  request_code: string;
  proposed_name: string;
  brand?: string;
  specifications?: string;
  unit: string;
  category?: string;
  supplier_name?: string;
  image_url?: string;
  reason: string;
  requested_by_user_id?: string;
  requested_by_name?: string;
  requested_at: string;
  status:
    | 'pending_identification'
    | 'under_review'
    | 'approved'
    | 'rejected'
    | 'created_in_sepidar';
  reviewed_by_user_id?: string;
  reviewed_by_name?: string;
  reviewed_at?: string;
  sepidar_product_id?: string;
  sepidar_synced_at?: string;
  rejection_reason?: string;
  note?: string;
}

export interface ProductApprovalHistoryRecord {
  id: number;
  request_id: string;
  from_status?: string;
  to_status: string;
  actor_user_id?: string;
  actor_name?: string;
  reason?: string;
  created_at: string;
}


