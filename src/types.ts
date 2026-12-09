import type { TechnicalReview } from './data/productTechnicalData';
export type UserRole = 'guest' | 'retail' | 'wholesale' | 'dealer' | 'admin';

export type ClubTier = 'bronze' | 'silver' | 'gold';

export type OrderStatus = 'registered' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

export interface Address {
  id: string;
  title: string;
  recipientName: string;
  recipientPhone: string;
  province: string;
  city: string;
  fullAddress: string;
  postalCode: string;
  isDefault?: boolean;
}

export interface PriceTiers {
  base: number;       // قیمت پایه
  retail: number;     // خرده‌فروش (قیمت نمایش عمومی)
  wholesale: number;  // پخش / همکار
  dealer: number;     // نمایندگی
  agency?: number;    // نمایندگی رسمی
  [key: string]: any;
}

export interface TechnicalSpec {
  key: string;
  value: string;
}

export interface ProductGalleryImage {
  id: string;
  url: string;
  fileName?: string;
  scope: 'family' | 'variant';
  /** Admin has checked this exact image against its assigned inventory SKU. */
  identityVerified?: boolean;
  variantCode?: string;
  title?: string;
  order?: number;
  familyCode?: string;
}

export interface Product {
  submenu?: string;
  variants?: ProductVariant[];
  sourceRow?: number;
  stockKnown?: boolean;
  /** A server-approved quote price snapshot; never trusted by checkout API. */
  quotePriceLocked?: boolean;
  imageScope?: 'family-example' | 'mixed' | 'sku-verified';
  galleryImages?: ProductGalleryImage[];
  active?: boolean;
  updatedAt?: string;
  code: string;               // e.g. "FAM-34265", "AT-751", "SWR-230"
  /** Present on a search result representing one exact SKU, never on a family. */
  accountingCode?: string;
  vitrinCode?: string;
  vitrinCodeAliases?: string[];
  /** Selected SKU size carried into cart, quote and order summaries. */
  variantSize?: string;
  name: string;               // نام فارسی خانواده محصول
  nameEn?: string;            // نام لاتین
  brand: string;              // SWR, FORZA, Megadyne, Optibelt, etc.
  categorySlug: string;       // industrial-belts, ceramic-tiles, etc.
  categoryName: string;
  category?: string;
  subcategory: string;        // V-Belt, Timing, Roller, Filter, etc.
  technicalSpecs: TechnicalSpec[];
  prices: PriceTiers;
  discountPercent?: number;   // درصد تخفیف نمایش عمومی (در صورت وجود)
  stock: number;              // موجودی انبار
  inquiryOnly: boolean;       // وضعیت «فقط استعلامی»
  isInquiryOnly?: boolean;    // پشتیبانی تکمیلی
  rating?: number;            // امتیاز کالا
  images: string[];           // SVG Data URIs or optimized SVGs
  image?: string;             // تصویر پیش‌فرض
  tags: string[];             // e.g. ["پرفروش", "ویژه کاشی", "ضد سایش"]
  minOrderQty?: number;       // حداقل سفارش پخش/نماینده
  unit: string;               // عدد، متر، شاخه، رول، ست
  featured?: boolean;         // نمایش در پیشنهاد شگفت‌انگیز
  description?: string;       // توضیحات فنی و کاربرد محصول
  clubPointsReward?: number;  // امتیاز باشگاه قابل کسب با خرید این کالا
  forzaCode?: string;         // کد رسمی کاتالوگ فورزا اطلس مثل "FORZACODE: 1000 0 1"
  cataloguePage?: number;     // شماره صفحه کاتالوگ رسمی ۱۴۰۴ اطلس
  hasCatalogueImage?: boolean;// آیا دارای تصویر مستقیم و ثبت‌شده از کاتالوگ است
  legacyFamilyCodes?: string[];
  resolvedAssignment?: { categorySlug: string; submenuName?: string; leafName?: string | null; method?: string };
}

export interface ProductVariant {
  technicalReview?: TechnicalReview;
  code: string;
  /** Accounting/inventory code for this SKU; normally identical to code. */
  accountingCode?: string;
  /** Public storefront/vitrin code explicitly assigned to this SKU. */
  vitrinCode?: string;
  /** Additional accepted spellings for the same SKU-only storefront code. */
  vitrinCodeAliases?: string[];
  size: string;
  name: string;
  model?: string;
  brand?: string;
  unit?: string;
  price?: number;                   // قیمت مستقیم این کد کالا (۰ یعنی نیازمند استعلام)
  prices?: PriceTiers;              // سطوح قیمت این کد کالا
  inquiryOnly?: boolean;            // آیا این کد نیازمند استعلام است؟
  stock?: number;                   // موجودی انبار این کد
  stockKnown?: boolean;             // آیا وضعیت موجودی مشخص است؟
  technicalSpecs?: TechnicalSpec[]; // مشخصات فنی اختصاصی این کد
  images?: string[];                // تصاویر اختصاصی متصل به این کد
  description?: string;             // توضیحات اختصاصی این کد
  active?: boolean;                 // فعال یا غیرفعال موقت
}

export interface Category {
  id: number;
  slug: string;
  name: string;
  nameEn: string;
  description: string;
  subcategories: string[];
  icon: string;
  count: number;
  image?: string;
  active?: boolean;
  /** Nested category and submenu navigation maintained by the admin. */
  children?: import('./data/categories').CategoryNode[];
  menuSource?: string;
  familyCount?: number;
  skuCount?: number;
  directSkuCount?: number;
  sortOrder?: number;
}

export interface Brand {
  id: string;
  name: string;
  nameEn: string;
  country: string;
  isExclusive: boolean;       // نماینده انحصاری بازرگانی اطلس
  description: string;
  logo: string;               // تصویر یا لوگوی برند برای شناخت مشتری
  image?: string;             // تصویر بصری برند / لوگو
  bannerImage?: string;       // تصویر کاور برند
  specialties?: string[];     // زمینه‌های تخصصی برند
  active?: boolean;
}

export interface Customer {
  id: string;
  firstName?: string;
  lastName?: string;
  fullName: string;
  name?: string;
  companyName?: string;
  company?: string;
  phone: string;
  mobile?: string;
  email?: string;
  role: UserRole;
  tier?: 'regular' | 'colleague' | 'factory' | 'dealer';
  clubTier: ClubTier;
  clubPoints: number;
  approvedB2B: boolean;
  canViewPrices?: boolean; // اجازه نمایش قیمت‌های محاسبه‌شده برای حساب فعلی
  canViewStock?: boolean; // اجازه نمایش موجودی برای حساب فعلی
  assignedPriceListId?: string;
  assignedPriceListCode?: string; // 'A' | 'B' | 'C' | 'D'
  assignedGradeId?: string;
  isLegacyCustomer?: boolean;     // مشتری قدیمی که به سیستم منتقل و کریدبندی شده
  creditLimit?: number;
  discountPercent?: number;
  totalPurchases?: number;
  totalOrdersAmount?: number;
  notes?: string;
  provinceId?: string;
  cityId?: string;
  city: string;
  province: string;
  address?: string;
  addresses?: Address[];
  activityField?: string;
  username?: string;
  password?: string;
  favoriteBrands?: string[];
  businessType?: string | null;
  onboardingCompleted?: boolean;
  economicCode?: string;
  smsSent?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface RegisterPayload {
  username: string;
  password: string;
  firstName: string;
  lastName: string;
  mobile: string;
  email?: string;
  companyName: string;
  provinceId: string;
  cityId: string;
  province?: string;
  city?: string;
  activityField: string;
}

export interface AuthCredentials {
  username: string;
  initialPassword?: string;
  mobile?: string;
  phone?: string;
}

export interface AuthResponse {
  requiresPhoneVerification?:boolean;
  success: boolean;
  message?: string;
  user?: Customer;
  credentials?: AuthCredentials;
  smsSent?: boolean;
  token?: string;
  isNewUser?: boolean;
  onboardingStep?: 1 | 2 | 'completed';
}

export interface OrderItem {
  productCode: string;
  productName: string;
  brand: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  priceLayerUsed: keyof PriceTiers | 'crm_quote';
  totalPrice: number;
  image: string;
}

export interface OrderTimelineStep {
  status: OrderStatus;
  label: string;
  date?: string;
  description: string;
  completed: boolean;
  current: boolean;
}

export interface OrderDeliveryPreferences {
  requestedDeliveryDate?: string;
  deliveryLocation?: { latitude: number; longitude: number };
  deliveryNotes?: string;
}

export interface Order extends OrderDeliveryPreferences {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  companyName?: string;
  role: UserRole;
  items: OrderItem[];
  totalAmount: number;
  discountAmount: number;
  shippingCost?: number;
  shippingMethod?: string;
  paymentMethod?: 'online' | 'transfer' | 'credit';
  paymentStatus?: 'paid' | 'pending_review' | 'awaiting_payment' | 'credit_approved' | 'credit_rejected';
  receiptImage?: string;
  finalAmount: number;
  taxAmount?: number;
  quoteId?: string | null;
  quoteNumber?: string | null;
  paymentTerms?: string;
  customerReceiptNumber?: string | null;
  customerBankName?: string | null;
  invoiceNumber?: string | null;
  invoiceDate?: string | null;
  invoiceIssuedAt?: string | null;
  invoiceDocumentUrl?: string | null;
  invoiceStamped?: boolean;
  invoiceTotalAmount?: number | null;
  invoiceTaxAmount?: number | null;
  status: OrderStatus;
  createdAt: string;
  trackingCode?: string;
  shippingAddress: string;
  recipientName?: string;
  recipientPhone?: string;
  timeline?: OrderTimelineStep[];
}

export interface InquiryItem {
  productCode: string;
  productName: string;
  quantity: number;
  suggestedPrice?: number;
  notes?: string;
}

export interface PriceInquiry {
  id: string;
  inquiryNumber: string;
  customerName: string;
  companyName?: string;
  company?: string;
  phone: string;
  productCode: string;
  productName: string;
  brand?: string;
  requestedQty: number;
  notes?: string;
  status: 'pending' | 'answered' | 'converted_to_order' | 'rejected' | 'quoted' | 'expired';
  createdAt: string;
  answeredPrice?: number;
  sepidarDocument?: {
    source: 'sepidar';
    type: 'proforma';
    id: string;
    number: string;
    customerCode: string;
    customerName: string;
    issueDate: string;
    dueDate?: string | null;
    status: string;
    currency: 'IRR' | 'TOMAN';
    totalAmount: number;
    paymentStatus?: string | null;
    pdfUrl?: string | null;
    lines: { sku: string; title: string; quantity: number; unit: string; unitPrice: number; totalAmount: number }[];
    relatedInquiryReference?: string;
    asOf: string;
  } | null;
  priceValidityDate?: string;
  validityHours?: number;
  items: InquiryItem[];
}

export type InquiryRequest = PriceInquiry;

export interface Representative {
  id: string;
  agencyCode: string;
  name: string;
  managerName: string;
  city: string;
  province: string;
  phone: string;
  address: string;
  brands: string[];
  contractStartDate: string;
  tier: 'gold' | 'silver';
  status: 'active' | 'pending' | 'suspended';
}

export interface DealerOrder {
  id: string;
  dealerId: string;
  dealerName: string;
  orderNumber: string;
  itemsCount: number;
  totalWholesaleAmount: number;
  creditUsed: number;
  status: 'submitted' | 'finance_review' | 'warehouse_packing' | 'dispatched';
  createdAt: string;
}

export interface TicketMessage {
  id: string;
  sender: 'user' | 'support';
  senderName: string;
  message: string;
  timestamp: string;
}

export type InternalMessage = TicketMessage;

export interface Ticket {
  id: string;
  ticketNumber: string;
  subject: string;
  department: 'sales' | 'technical' | 'support' | 'agency';
  priority: 'low' | 'medium' | 'high';
  status: 'open' | 'answered' | 'closed';
  createdAt: string;
  lastReplyAt: string;
  messages?: TicketMessage[];
}

export interface DiscountCode {
  code: string;
  discountPercent: number;
  maxDiscount: number;
  minOrder: number;
  expiryDate: string;
  applicableRoles: UserRole[];
}

export interface PointTransaction {
  id: string;
  type: 'earn' | 'redeem';
  points: number;
  description: string;
  date: string;
  referenceOrder?: string;
}

export interface SmsLog {
  id: string;
  recipientPhone?: string;
  to?: string;
  template?:
    | 'order_registered'
    | 'order_confirmed'
    | 'inquiry_received'
    | 'b2b_approved'
    | 'club_reward'
    | 'agency_submitted'
    | 'agency_approved'
    | 'agency_rejected'
    | 'deposit_received'
    | 'supply_request'
    | 'custom'
    | string;
  message: string;
  status: 'delivered' | 'sent' | 'failed' | string;
  sentAt?: string;
  timestamp?: string;
}

export interface AgencyApplication {
  id: string;
  trackingCode: string;
  trackingNumber?: string;
  companyName: string;
  managerName: string;
  fullName?: string;
  nationalCode: string;
  phone: string;
  tel: string;
  email?: string;
  province: string;
  city: string;
  fullAddress: string;
  activityFields: string[]; // e.g. ['کاشی و سرامیک', 'نساجی', 'عمده‌فروشی تسمه', 'تأمین قطعات کارخانجات', 'سایر']
  activityYears: number;
  experienceYears?: number;
  personnelCount: number;
  monthlyVolume: string; // e.g. 'کمتر از ۵۰ میلیون تومان', '۵۰ تا ۱۰۰ میلیون تومان', ...
  shopArea?: string | number;
  cooperationType: 'sales_agency' | 'regional_distributor' | 'wholesale_distributor';
  licenseDocument?: {
    fileName: string;
    fileSize: string;
    previewUrl?: string;
  };
  notes?: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string;
  submittedAt: string;
  reviewedAt?: string;
  applicantUserId?: string;
}

export interface FinancialTransaction {
  id: string;
  date: string;
  description: string;
  type: 'invoice' | 'payment' | 'cheque' | 'credit_rebate' | 'return' | string;
  debit: number; // بدهکار (مبلغ فاکتور خرید)
  credit: number; // بستانکار (واریز یا تسویه حساب)
  balance: number; // مانده حساب پس از تراکنش
  status?: string;
  referenceNumber?: string;
}

export interface DepositReceipt {
  id: string;
  amount: number;
  trackingNumber: string;
  bankName: string;
  paymentDate: string;
  receiptImage?: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  notes?: string;
}

export interface SupplyRequest {
  id: string;
  requestNumber: string;
  productName: string;
  brand: string;
  technicalSpecs: string;
  quantity: number;
  urgency: 'normal' | 'urgent' | 'emergency_halt'; // خط خوابیده
  dealerName: string;
  status: 'pending' | 'sourcing' | 'available' | 'rejected';
  adminResponse?: string;
  submittedAt: string;
}

export interface DealerCatalogItem {
  id: string;
  title: string;
  category: string;
  fileSize: string;
  format: 'PDF' | 'XLSX' | 'ZIP';
  updatedAt: string;
  downloadCount: number;
}

export interface OfficialInvoiceItem {
  row: number;
  productCode: string;
  productName: string;
  code?: string;
  name?: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
  discount: number;
  tax: number;
  finalPrice: number;
}

export interface OfficialInvoice {
  id: string;
  invoiceNumber: string;
  nationalTaxId: string;
  issueDate: string;
  validUntil: string;
  seller: {
    name: string;
    nationalId: string;
    economicCode: string;
    registrationNumber: string;
    address: string;
    postalCode: string;
    phone: string;
  };
  buyer: {
    name: string;
    companyName: string;
    company?: string;
    nationalId: string;
    economicCode: string;
    phone: string;
    address: string;
    postalCode: string;
  };
  items: OfficialInvoiceItem[];
  subtotal: number;
  totalDiscount: number;
  totalTax: number;
  tax?: number;
  grandTotal: number;
  total?: number;
  paymentTerms: string;
  status: 'draft' | 'issued' | 'approved' | 'settled';
}

