// Explicit field ownership for CRM contacts.
//
// Three owners exist, and every writer (the HTTP API and the Sepidar synchronization) must
// respect them:
//  - SEPIDAR_OWNED: values refreshed from Sepidar on every synchronization. The CRM API rejects
//    changes to these for synchronized customers (SEPIDAR_FIELD_OWNED).
//  - CRM_OWNED: manually entered information (notes, owner, grades, payment terms, portal
//    settings, archive state). Synchronization must never write these.
//  - SERVER_OWNED: identifiers and metadata maintained by the server. Clients may not write them
//    (FIELD_NOT_EDITABLE), and synchronization writes only its own timestamp columns.

export const SEPIDAR_OWNED_CONTACT_FIELDS = [
  'name', 'type', 'companyName', 'phone', 'email', 'customerCode', 'accountingCode',
  'nationalOrEconomicId', 'city', 'address', 'paymentProfile.creditLimit',
] as const;

// Sepidar party-type text is stored apart from `description` so that CRM notes survive syncs.
export const SEPIDAR_SOURCE_DESCRIPTION_FIELD = 'sourceDescription' as const;

export const SERVER_OWNED_CONTACT_FIELDS = [
  'id', 'sourceSystem', 'externalId', 'externalRevision', 'lastExternalSyncAt', 'currentDebt',
  'createdAtDate', 'rawDate', 'updatedAt', 'archivedAt', 'archivedBy', SEPIDAR_SOURCE_DESCRIPTION_FIELD,
] as const;

export const CRM_OWNED_CONTACT_FIELDS = [
  'description', 'owner', 'visibilityPermission', 'categories', 'priceListId', 'gradeCode',
  'paymentProfile', 'portalAccount', 'mobile', 'role', 'fieldOfActivity', 'accentColor',
  'isStarred', 'customFields', 'recurringFollowup', 'approvedB2B', 'approvalStatus',
  'isArchived', 'archiveReason',
] as const;

// Columns the Sepidar synchronization may write on an update (SQL column names).
export const SEPIDAR_SYNC_WRITABLE_COLUMNS: readonly string[] = [
  'name', 'type', 'company_name', 'phone', 'email', 'customer_code', 'accounting_code',
  'national_or_economic_id', 'city', 'address', 'source_description',
  'payment_profile_credit_limit', 'last_external_sync_at', 'updated_at',
];
