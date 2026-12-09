/**
 * Sepidar is the commercial system of record for product, price, stock,
 * proforma and invoice data. CRM deliberately exposes read methods only.
 *
 * The concrete HTTP adapter is intentionally not guessed here: it must be
 * implemented against the actual Sepidar API contract, auth flow and response
 * schemas supplied by the account owner. Until then every read fails closed;
 * there is no fallback to CRM-local/demo prices or documents.
 */
export type SepidarDocumentKind = 'proforma' | 'invoice';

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

export interface SepidarCatalogQuery {
  query?: string;
  limit?: number;
  offset?: number;
}

export interface SepidarCustomerQuery {
  query?: string;
  customerCode?: string;
  sku?: string;
  documentId?: string;
  limit?: number;
  offset?: number;
}

export interface SepidarStockQuery {
  sku: string;
  warehouseCode?: string;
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
  paymentProfile?: {
    allowedMethods?: Array<'cash' | 'credit' | 'check'>;
    defaultMethod?: 'cash' | 'credit' | 'check' | null;
    cashDiscountPercent?: number;
    creditLimit?: number;
    creditUsed?: number;
    creditTermDays?: number;
    checkLimit?: number;
    checkMaxDays?: number;
    activeChecksCount?: number;
    activeChecksAmount?: number;
  };
  asOf: string;
}

export interface SepidarCustomerPrice {
  sku: string;
  customerCode: string;
  unitPrice: number;
  currency: 'IRR' | 'TOMAN';
  priceListCode?: string;
  validFrom?: string;
  validUntil?: string;
  asOf: string;
}

export interface SepidarStock {
  sku: string;
  warehouseCode?: string;
  quantity: number;
  reservedQuantity?: number;
  availableQuantity: number;
  asOf: string;
}

export interface SepidarDocumentLine {
  sku: string;
  title: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountAmount?: number;
  totalAmount: number;
}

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
  lines: SepidarDocumentLine[];
  relatedInquiryReference?: string;
  asOf: string;
}

export interface SepidarReadOnlyGateway {
  status(): Promise<SepidarAuthorityStatus>;
  listProducts(query: SepidarCatalogQuery): Promise<SepidarReadPage<SepidarProduct>>;
  listCustomers(query: SepidarCustomerQuery): Promise<SepidarReadPage<SepidarCustomer>>;
  listCustomerPrices(query: SepidarCustomerQuery): Promise<SepidarReadPage<SepidarCustomerPrice>>;
  getStock(query: SepidarStockQuery): Promise<SepidarStock>;
  listProformas(query: SepidarCustomerQuery): Promise<SepidarReadPage<SepidarCommercialDocument>>;
  listInvoices(query: SepidarCustomerQuery): Promise<SepidarReadPage<SepidarCommercialDocument>>;
}

export class SepidarReadOnlyUnavailableError extends Error {
  readonly statusCode = 503;
  readonly code = 'SEPIDAR_READ_ONLY_NOT_CONFIGURED';
  constructor() {
    super('اتصال فقط‌خواندنی سپیدار هنوز با مستندات و مشخصات API واقعی پیکربندی نشده است.');
    this.name = 'SepidarReadOnlyUnavailableError';
  }
}

const unavailableStatus: SepidarAuthorityStatus = {
  provider: 'sepidar',
  mode: 'read_only',
  connected: false,
  state: 'awaiting_api_contract',
  capabilities: {
    products: false,
    customers: false,
    customerPrices: false,
    stock: false,
    proformas: false,
    invoices: false,
  },
  message: 'در انتظار دریافت مستندات و دسترسی رسمی API سپیدار؛ هیچ داده محلی یا آزمایشی جایگزین نمی‌شود.',
};

import { createStockReader } from './stockReadPolicy.ts';

export function createSepidarReadOnlyService(gateway: SepidarReadOnlyGateway | null = null) {
  let latestStatus = structuredClone(unavailableStatus);
  const requireGateway = () => {
    if (!gateway) throw new SepidarReadOnlyUnavailableError();
    return gateway;
  };
  return {
    statusSnapshot(): SepidarAuthorityStatus {
      // Bootstrap is synchronous. The concrete adapter must be verified via status().
      return structuredClone(latestStatus);
    },
    async status(): Promise<SepidarAuthorityStatus> {
      if (!gateway) return structuredClone(unavailableStatus);
      try {
        const status = await gateway.status();
        if (status.provider !== 'sepidar' || status.mode !== 'read_only') {
          throw new Error('SEPIDAR_PROVIDER_MUST_BE_READ_ONLY');
        }
        latestStatus = structuredClone(status);
        return status;
      } catch (error) {
        latestStatus = {
          ...structuredClone(unavailableStatus),
          state: 'error',
          message: 'خواندن وضعیت اتصال سپیدار ناموفق بود؛ داده محلی جایگزین نمی‌شود.',
        };
        throw error;
      }
    },
    listProducts: (query: SepidarCatalogQuery = {}) => requireGateway().listProducts(query),
    listCustomers: (query: SepidarCustomerQuery = {}) => requireGateway().listCustomers(query),
    listCustomerPrices: (query: SepidarCustomerQuery) => requireGateway().listCustomerPrices(query),
    async getCustomerPrice(sku: string, customerCode: string): Promise<SepidarCustomerPrice> {
      const page = await requireGateway().listCustomerPrices({sku, customerCode, limit: 100, offset: 0});
      const matches = page.items.filter(item => item.sku === sku && item.customerCode === customerCode);
      if (matches.length !== 1 || page.nextOffset != null || (page.total != null && page.total > page.items.length))
        throw Object.assign(new Error('SEPIDAR_CUSTOMER_PRICE_UNVERIFIED'), {status: 409, code: 'SEPIDAR_CUSTOMER_PRICE_UNVERIFIED'});
      return matches[0];
    },
    getStock: createStockReader(query => requireGateway().getStock(query)),
    listProformas: (query: SepidarCustomerQuery) => requireGateway().listProformas(query),
    listInvoices: (query: SepidarCustomerQuery) => requireGateway().listInvoices(query),
  };
}

export const sepidarReadOnly = createSepidarReadOnlyService();
