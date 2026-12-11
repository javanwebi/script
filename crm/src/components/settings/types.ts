export interface SMSTemplate {
  id: string;
  title: string;
  topic: string; // نوع: پاسخ های آماده، پیامک های آماده، و...
  smsBody: string;
  emailSubject?: string;
  emailBody?: string;
  createdAt?: string;
}

export interface SMSRule {
  id: string;
  title: string;
  allNumbers: boolean;
  selectedNumber: string;
  allIncoming: boolean;
  matchType: 'contains' | 'exact' | 'startsWith';
  textPattern: string;
  prefixFilter: string; // e.g. 913, 912
  mustBeInPhonebook: boolean;
  selectedGroup: string;
  actions: {
    addSender: boolean;
    autoReply: boolean;
    autoReplyText?: string;
    forwardSMS: boolean;
    forwardNumber?: string;
    callWebhook: boolean;
    webhookUrl?: string;
    saveEmailFromSMS: boolean;
  };
  isActive: boolean;
}

export interface SMSNumber {
  id: string;
  provider: string; // نوتیف پیامک, SMS.IR, ملی پیامک, کاوه نگار, فراز اس‌ام‌اس
  number: string;
  apiKey: string;
  isDefault: boolean;
  status: 'connected' | 'error';
}

export interface SMSGroupRuleConfig {
  requiresManagerApproval: boolean;
  thresholdNumber: number; // e.g. 1
}

// 1. اشخاص و شرکت ها (Contacts & Companies)
export interface ContactSegment {
  id: string;
  title: string;
  color: string; // e.g. #f28b82
  showInContactForm: boolean;
  showInDealForm: boolean;
  showInCardForm: boolean;
  count: number;
}

export interface ContactSettingsConfig {
  allowDuplicateContact: boolean;
}

// 2. دلایل شکست (Lost Reasons)
export interface LostReasonItem {
  id: string;
  title: string;
  isActive: boolean;
}

// 3. شیوه آشنایی (Lead Sources)
export interface LeadSourceItem {
  id: string;
  title: string;
  cost: number; // e.g. 0 IRR
  isActive: boolean;
}

// 4. فعالیت ها (Activities)
export interface ActivityTypeItem {
  id: string;
  title: string;
  icon: string;
  defaultDurationMinutes: number; // e.g. 5, 120, 0
  isActive: boolean;
  showInActivityForm: boolean;
}

// 5. اکسپورت (Export)
export type ExportEntityType =
  | 'companies'
  | 'contacts'
  | 'deals'
  | 'cards'
  | 'products'
  | 'activities'
  | 'notes';

export interface ExportHistoryItem {
  id: string;
  date: string;
  entityType: ExportEntityType;
  count: number;
  author: string;
  status: 'preparing' | 'ready' | 'cancelled';
  fileName?: string;
}

// 6. ایمپورت (Import)
export type ImportEntityType =
  | 'contacts'
  | 'companies'
  | 'deals'
  | 'cards'
  | 'products'
  | 'activities'
  | 'notes';

export interface ImportHistoryItem {
  id: string;
  date: string;
  rowCount: number;
  author: string;
  entityType: ImportEntityType;
  status: 'انجام شده' | 'در حال پردازش' | 'ناموفق';
  fileName?: string;
}

export type SettingsTabId =
  | 'websitePrices'
  | 'ticketing'
  | 'automation'
  | 'reservation'
  | 'sms'
  | 'contacts'
  | 'lostReasons'
  | 'fields'
  | 'leadSources'
  | 'formBuilder'
  | 'activities'
  | 'surveys'
  | 'products'
  | 'users'
  | 'notes'
  | 'baseSettings'
  | 'integrations'
  | 'payment'
  | 'export'
  | 'import'
  | 'auditLogs';

export type SMSSubTabId = 'smsAnswer' | 'smsRule' | 'smsNumber' | 'smsGroupRule';
