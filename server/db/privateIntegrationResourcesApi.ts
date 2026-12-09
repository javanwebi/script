import type { Express, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { database, transaction } from './connection';
import { readPortal, writePortal, readProducts } from './repository';
import { adoptedOrders, orderDto } from './adoptedCheckout';
import { invalidateAdminCatalogCache } from './adminCatalogCache';
import { invalidatePublicCatalogCache } from './runtimeApi';

type IntegrationIdentity = {
  id: string;
  clientId: string;
  name: string;
  scopes: string[];
  expiresAt: string;
};

type Dependencies = {
  authenticateIntegration: (req: Request) => Promise<IntegrationIdentity>;
  requireScope: (identity: IntegrationIdentity, scope: string) => void;
  apiError: (status: number, message: string) => Error;
  responseError: (res: Response, error: unknown) => unknown;
  requestIp: (req: Request) => string;
  writeEvent: (clientPk: string | null, eventType: string, method: string, path: string, statusCode: number, ip: string) => Promise<void>;
};

type RouteHandler = (req: Request, identity: IntegrationIdentity) => Promise<Record<string, unknown>>;

const clean = (value: unknown, max = 180) => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
  : '';

const pageArgs = (req: Request) => ({
  limit: Math.min(100, Math.max(1, Math.floor(Number(req.query.limit) || 50))),
  offset: Math.min(100000, Math.max(0, Math.floor(Number(req.query.offset) || 0))),
});

function addRoute(
  app: Express,
  method: 'get' | 'post' | 'patch',
  path: string,
  scope: string,
  eventType: string,
  deps: Dependencies,
  handler: RouteHandler
) {
  (app as any)[method](path, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store');
    let identity: IntegrationIdentity | null = null;
    try {
      identity = await deps.authenticateIntegration(req);
      deps.requireScope(identity, scope);
      const payload = await handler(req, identity);
      await deps.writeEvent(identity.id, eventType, req.method, req.path, 200, deps.requestIp(req));
      const body = { ...payload };
      const status = Number((body as Record<string, unknown>).__status || 200);
      delete (body as Record<string, unknown>).__status;
      return res.status(status).json({ success: true, ...body });
    } catch (error) {
      const status = Number((error as { status?: number })?.status || 503);
      await deps.writeEvent(identity?.id || null, eventType + '_failed', req.method, req.path, status, deps.requestIp(req));
      return deps.responseError(res, error);
    }
  });
}

function validCustomerKey(value: unknown, deps: Dependencies): { source: 'crm' | 'profile'; id: string } {
  const key = clean(value, 200);
  if (key.startsWith('crm:')) {
    const id = key.slice(4);
    if (!id || id.length > 160 || /[\u0000-\u001f]/.test(id)) throw deps.apiError(400, 'شناسه مشتری معتبر نیست.');
    return { source: 'crm', id };
  }
  if (key.startsWith('profile:') && /^[0-9a-f-]{36}$/i.test(key.slice(8))) {
    return { source: 'profile', id: key.slice(8) };
  }
  throw deps.apiError(400, 'شناسه باید با crm: یا profile: ارسال شود.');
}

const customerBaseSql = [
  "select 'crm:' || c.id as id,'crm' as source,c.id as crm_id,c.auth_user_id as user_id,",
  "coalesce(nullif(u.full_name,''),c.name) as name,coalesce(nullif(u.company_name,''),c.company) as company,",
  "coalesce(nullif(u.phone,''),c.phone) as phone,coalesce(nullif(u.email,''),c.email) as email,",
  "coalesce(nullif(u.city,''),c.city) as city,coalesce(nullif(u.province,''),c.province) as province,",
  "coalesce(u.approved_b2b,c.approved_b2b,false) as approved_b2b,",
  "coalesce(u.grade_code,c.grade_code) as grade_code,coalesce(u.assigned_price_list_id,c.assigned_price_list_id) as assigned_price_list_id,",
  "case when u.id is null then c.credit_limit else u.credit_limit end as credit_limit,",
  "case when u.id is null then c.used_credit else u.credit_used end as credit_used,",
  "u.current_debt,c.notes,c.approval_status,coalesce(u.created_at,c.created_at) as created_at,",
  "case when u.id is null then false else true end as has_login",
  "from public.crm_customers c left join public.user_profiles u on u.id=c.auth_user_id",
  "where u.id is null or u.role::text not in ('super_admin','warehouse_operator','sales_manager')",
  "union all",
  "select 'profile:' || u.id as id,'profile' as source,null::text as crm_id,u.id as user_id,",
  "u.full_name as name,u.company_name as company,u.phone,u.email,u.city,u.province,",
  "coalesce(u.approved_b2b,false) as approved_b2b,u.grade_code,u.assigned_price_list_id,u.credit_limit,",
  "u.credit_used as credit_used,u.current_debt,null::text as notes,",
  "case when u.approved_b2b then 'approved' else 'pending' end as approval_status,u.created_at,true as has_login",
  "from public.user_profiles u",
  "where u.role::text not in ('super_admin','warehouse_operator','sales_manager')",
  "and not exists (select 1 from public.crm_customers c where c.auth_user_id=u.id)"
].join(' ');

function safeCustomer(row: Record<string, any>) {
  return {
    id: String(row.id || ''),
    source: row.source === 'profile' ? 'profile' : 'crm',
    authUserId: row.user_id ? String(row.user_id) : null,
    name: String(row.name || ''),
    company: String(row.company || ''),
    phone: String(row.phone || ''),
    email: String(row.email || ''),
    city: String(row.city || ''),
    province: String(row.province || ''),
    approvedB2B: row.approved_b2b === true,
    approvalStatus: String(row.approval_status || 'pending'),
    commercialDataSource: 'sepidar',
    commercialDataStatus: 'not_linked',
    notes: String(row.notes || ''),
    hasLogin: row.has_login === true,
    createdAt: row.created_at || null,
  };
}

function normalizePhone(raw: unknown, deps: Dependencies) {
  const digits = String(raw || '')
    .replace(/[۰-۹]/g, value => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(value)))
    .replace(/[٠-٩]/g, value => String('٠١٢٣٤٥٦٧٨٩'.indexOf(value)))
    .replace(/[\s()-]/g, '')
    .replace(/^(\+98|0098|98)/, '0');
  if (!/^09\d{9}$/.test(digits)) throw deps.apiError(400, 'شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.');
  return digits;
}

function safeImageList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(item => {
    if (typeof item === 'string') return item;
    if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).url === 'string') {
      return String((item as Record<string, unknown>).url);
    }
    return '';
  }).filter(url => url.startsWith('/') || /^https:\/\//i.test(url)).slice(0, 12);
}

function safeSku(row: Record<string, any>) {
  return {
    code: String(row.code || ''),
    accountingCode: row.accountingCode ? String(row.accountingCode) : null,
    vitrinCode: row.vitrinCode ? String(row.vitrinCode) : null,
    vitrinCodeAliases: Array.isArray(row.vitrinCodeAliases) ? row.vitrinCodeAliases.map(String).slice(0, 20) : [],
    name: String(row.name || ''),
    size: String(row.size || ''),
    model: String(row.model || ''),
    brand: String(row.brand || ''),
    unit: String(row.unit || ''),
    active: row.active !== false,
    images: safeImageList(row.images),
    technicalSpecs: row.technicalSpecs && typeof row.technicalSpecs === 'object' && !Array.isArray(row.technicalSpecs) ? row.technicalSpecs : {},
    inquiryOnly: row.inquiryOnly === true,
  };
}

function safeFamily(row: Record<string, any>) {
  return {
    code: String(row.code || ''),
    name: String(row.name || ''),
    brand: String(row.brand || ''),
    categorySlug: String(row.categorySlug || ''),
    categoryName: String(row.categoryName || ''),
    subcategory: String(row.subcategory || ''),
    unit: String(row.unit || ''),
    description: String(row.description || ''),
    tags: Array.isArray(row.tags) ? row.tags.map(String).slice(0, 30) : [],
    images: safeImageList(row.images),
    hasCatalogueImage: row.hasCatalogueImage === true,
    variants: Array.isArray(row.variants) ? row.variants.map(safeSku) : [],
  };
}

function safeInquiry(row: Record<string, any>, includePhone: boolean) {
  const source = row;
  const items = Array.isArray(source.items) ? source.items.slice(0, 100).map((item: any) => ({
    productCode: String(item?.productCode || item?.sku || ''),
    productName: String(item?.productName || item?.title || ''),
    quantity: Number.isSafeInteger(Number(item?.quantity)) && Number(item.quantity) > 0 ? Number(item.quantity) : 0,
    unit: String(item?.unit || 'عدد').slice(0, 30),
    brand: item?.brand ? String(item.brand).slice(0, 100) : undefined,
  })) : [];
  const rawDocument = source.sepidarDocument && typeof source.sepidarDocument === 'object' ? source.sepidarDocument : null;
  const document = rawDocument && rawDocument.source === 'sepidar' && rawDocument.type === 'proforma' ? {
    source: 'sepidar',
    type: 'proforma',
    id: String(rawDocument.id || ''),
    number: String(rawDocument.number || ''),
    customerCode: String(rawDocument.customerCode || ''),
    customerName: String(rawDocument.customerName || ''),
    issueDate: String(rawDocument.issueDate || ''),
    dueDate: rawDocument.dueDate ? String(rawDocument.dueDate) : null,
    status: String(rawDocument.status || ''),
    currency: rawDocument.currency === 'IRR' ? 'IRR' : 'TOMAN',
    subtotal: Number(rawDocument.subtotal || 0),
    taxAmount: Number(rawDocument.taxAmount || 0),
    totalAmount: Number(rawDocument.totalAmount || 0),
    paymentStatus: rawDocument.paymentStatus ? String(rawDocument.paymentStatus) : null,
    pdfUrl: typeof rawDocument.pdfUrl === 'string' && rawDocument.pdfUrl.startsWith('https://') ? rawDocument.pdfUrl : null,
    lines: Array.isArray(rawDocument.lines) ? rawDocument.lines.slice(0, 100).map((line: any) => ({
      sku: String(line?.sku || ''),
      title: String(line?.title || ''),
      quantity: Number(line?.quantity || 0),
      unit: String(line?.unit || 'عدد'),
      unitPrice: Number(line?.unitPrice || 0),
      totalAmount: Number(line?.totalAmount || 0),
    })) : [],
    relatedInquiryReference: String(rawDocument.relatedInquiryReference || ''),
    asOf: String(rawDocument.asOf || ''),
  } : null;
  const result: Record<string, unknown> = {
    id: String(source.id || ''),
    revision: Math.max(1, Number(source.revision) || 1),
    inquiryNumber: String(source.inquiryNumber || source.id || ''),
    source: String(source.source || 'sanatpish.com'),
    customerId: source.customerId ? String(source.customerId) : null,
    customerName: String(source.customerName || ''),
    companyName: String(source.companyName || source.company || ''),
    productCode: String(source.productCode || items[0]?.productCode || ''),
    productName: String(source.productName || items[0]?.productName || ''),
    requestedQty: Number(source.requestedQty || items.reduce((sum: number, item: any) => sum + item.quantity, 0)),
    notes: String(source.notes || ''),
    status: String(source.status || 'pending'),
    createdAt: source.createdAt || null,
    // Legacy site-local quote amounts and payment terms are never an API source of truth.
    answeredPrice: null,
    subtotalAmount: null,
    taxEnabled: false,
    taxPercent: 0,
    taxAmount: null,
    paymentMethods: [],
    paymentTerms: '',
    sellerInfo: null,
    customerDecision: source.customerDecision || null,
    customerDecisionAt: source.customerDecisionAt || null,
    convertedOrderId: null,
    quoteExternalReference: document?.number || null,
    sepidarDocument: document,
    answeredAt: document?.asOf || null,
    priceValidityDate: document?.dueDate || null,
    items,
  };
  if (includePhone) result.phone = String(source.phone || '');
  return result;
}
function safeOrder(row: Record<string, any>, includeContact: boolean) {
  const result: Record<string, unknown> = {
    id: String(row.id || ''),
    orderNumber: String(row.orderNumber || ''),
    customerId: row.customerId ? String(row.customerId) : null,
    customerName: String(row.customerName || ''),
    companyName: String(row.companyName || ''),
    items: Array.isArray(row.items) ? row.items : [],
    totalAmount: Number(row.totalAmount || 0),
    discountAmount: Number(row.discountAmount || 0),
    taxAmount: Number(row.taxAmount || 0),
    shippingCost: Number(row.shippingCost || 0),
    finalAmount: Number(row.finalAmount || 0),
    quoteId: row.quoteId || null,
    quoteNumber: row.quoteNumber || null,
    paymentTerms: String(row.paymentTerms || ''),
    allowedPaymentMethods: Array.isArray(row.allowedPaymentMethods) ? row.allowedPaymentMethods : [],
    paymentAttemptId: row.paymentAttemptId || null,
    customerReceiptNumber: row.customerReceiptNumber || null,
    customerBankName: row.customerBankName || null,
    verifiedReceiptNumber: row.verifiedReceiptNumber || null,
    paymentVerifiedAt: row.paymentVerifiedAt || null,
    paymentVerifiedBy: row.paymentVerifiedBy || null,
    creditDecision: row.creditDecision || null,
    creditDecisionAt: row.creditDecisionAt || null,
    invoiceNumber: row.invoiceNumber || null,
    invoiceDate: row.invoiceDate || null,
    invoiceIssuedAt: row.invoiceIssuedAt || null,
    invoiceDocumentUrl: row.invoiceDocumentUrl || null,
    invoiceStamped: row.invoiceStamped === true,
    invoiceTotalAmount: row.invoiceTotalAmount === undefined ? null : Number(row.invoiceTotalAmount),
    invoiceTaxAmount: row.invoiceTaxAmount === undefined ? null : Number(row.invoiceTaxAmount),
    status: String(row.status || ''),
    paymentStatus: String(row.paymentStatus || ''),
    paymentMethod: String(row.paymentMethod || ''),
    createdAt: row.createdAt || null,
  };
  if (includeContact) {
    result.shippingAddress = String(row.shippingAddress || '');
    result.requestedDeliveryDate = row.requestedDeliveryDate || null;
    result.deliveryLocation = row.deliveryLocation || null;
    result.deliveryNotes = String(row.deliveryNotes || '');
    result.recipientName = String(row.recipientName || '');
    result.recipientPhone = String(row.recipientPhone || '');
  }
  return result;
}

function safeTicket(row: Record<string, any>, includeContact: boolean) {
  const messages = Array.isArray(row.messages) ? row.messages
    .filter((message: Record<string, any>) => message && typeof message === 'object' && message.internal !== true && message.isInternal !== true)
    .slice(-100)
    .map((message: Record<string, any>) => ({
      id: String(message.id || ''),
      sender: String(message.sender || ''),
      senderName: String(message.senderName || ''),
      message: String(message.message || '').slice(0, 3000),
      timestamp: message.timestamp || null,
    })) : [];
  const result: Record<string, unknown> = {
    id: String(row.id || ''),
    customerId: row.user_id ? 'profile:' + String(row.user_id) : null,
    subject: String(row.subject || ''),
    status: String(row.status || ''),
    messages,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
  if (includeContact) {
    result.customerName = String(row.customer_name || '');
    result.phone = String(row.phone || '');
  }
  return result;
}

function warehouseQuery(where: string) {
  return [
    'select r.id,r.request_number as "requestNumber",r.status,',
    'r.warehouse_assigned_to as "warehouseAssignedTo",r.created_at as "createdAt",',
    'r.sent_to_warehouse_at as "sentToWarehouseAt",r.warehouse_completed_at as "warehouseCompletedAt",',
    "coalesce(json_agg(json_build_object('id',i.id,'productCode',i.product_code,'productName',i.product_name,",
    "'unit',i.unit,'quantity',i.quantity,'warehouseStatus',i.warehouse_status,",
    "'availableQuantity',i.available_quantity,'warehouseNote',i.warehouse_note)",
    "order by i.created_at,i.id) filter(where i.id is not null),'[]'::json) as items",
    'from public.guest_quote_requests r left join public.guest_quote_request_items i on i.request_id=r.id',
    where,
    'group by r.id order by r.created_at desc limit $1 offset $2'
  ].join(' ');
}

export function registerPrivateIntegrationResourcesApi(app: Express, deps: Dependencies) {
  addRoute(app, 'get', '/api/v1/integrations/capabilities', 'integration:identity:read', 'capabilities_read', deps, async () => ({
    apiVersion: 'v1',
    modules: [
      { id: 'catalog', operations: ['families.read', 'skus.read', 'sku.technical_specs.write'] },
      { id: 'customers', operations: ['customers.read', 'customers.create', 'customers.update'] },
      { id: 'inquiries', operations: ['inquiries.read', 'inquiries.status.write'] },
      { id: 'quotes', operations: ['quotes.read', 'quotes.respond'] },
      { id: 'orders', operations: ['orders.read', 'orders.status.write', 'payment.verify', 'credit.decide', 'invoice.publish'] },
      { id: 'crm', operations: ['customer_360.read', 'followups.read', 'followups.create', 'followups.status.write'] },
      { id: 'support', operations: ['tickets.read', 'tickets.reply'] },
      { id: 'warehouse', operations: ['requests.read', 'request_items.review'] },
      { id: 'forza', operations: ['catalog_lookup', 'customer_events.read'], notIncluded: ['remote_vision', 'remote_speech', 'live_consultation_api'] },
      { id: 'reports', operations: ['summary.read'] },
    ],
    security: { rawDatabaseAccess: false, sourceCodeAccess: false, environmentSecretsAccess: false },
  }));

  addRoute(app, 'get', '/api/v1/catalog/families', 'catalog:read', 'catalog_families_read', deps, async req => {
    const { limit, offset } = pageArgs(req);
    const query = clean(req.query.q, 120).toLocaleLowerCase();
    const products = await readProducts();
    const filtered = products.filter((item: Record<string, any>) => !query ||
      [item.code, item.name, item.brand, item.categoryName, item.categorySlug].some(value => String(value || '').toLocaleLowerCase().includes(query)));
    return {
      total: filtered.length,
      limit,
      offset,
      families: filtered.slice(offset, offset + limit).map(safeFamily),
    };
  });

  addRoute(app, 'get', '/api/v1/catalog/skus', 'catalog:read', 'catalog_skus_read', deps, async req => {
    const { limit, offset } = pageArgs(req);
    const query = clean(req.query.q, 120).toLocaleLowerCase();
    const products = await readProducts();
    const all = products.flatMap((family: Record<string, any>) =>
      (Array.isArray(family.variants) ? family.variants : []).map((variant: Record<string, any>) => ({
        ...variant,
        familyCode: family.code,
        familyName: family.name,
        familyBrand: family.brand,
      }))
    );
    const filtered = all.filter((item: Record<string, any>) => !query ||
      [item.code, item.accountingCode, item.vitrinCode, item.name, item.size, item.model, item.brand, item.familyName]
        .some(value => String(value || '').toLocaleLowerCase().includes(query)));
    return {
      total: filtered.length,
      limit,
      offset,
      skus: filtered.slice(offset, offset + limit).map((item: Record<string, any>) => ({
        ...safeSku(item),
        familyCode: String(item.familyCode || ''),
        familyName: String(item.familyName || ''),
        familyBrand: String(item.familyBrand || ''),
      })),
    };
  });

  addRoute(app, 'get', '/api/v1/catalog/skus/:code', 'catalog:read', 'catalog_sku_read', deps, async req => {
    const code = clean(req.params.code, 120);
    if (!code) throw deps.apiError(400, 'کد SKU معتبر نیست.');
    const products = await readProducts();
    for (const family of products as Record<string, any>[]) {
      const variants = Array.isArray(family.variants) ? family.variants : [];
      const match = variants.find((variant: Record<string, any>) =>
        [variant.code, variant.accountingCode, variant.vitrinCode, ...(Array.isArray(variant.vitrinCodeAliases) ? variant.vitrinCodeAliases : [])]
          .some(value => String(value || '').toLocaleLowerCase() === code.toLocaleLowerCase())
      );
      if (match) return { sku: safeSku(match), family: { code: String(family.code || ''), name: String(family.name || ''), brand: String(family.brand || '') } };
    }
    throw deps.apiError(404, 'SKU موردنظر در کاتالوگ پیدا نشد.');
  });

  addRoute(app, 'patch', '/api/v1/catalog/skus/:code/technical-specs', 'catalog:write', 'catalog_sku_technical_specs_write', deps, async req => {
    const code = clean(req.params.code, 120);
    const raw = req.body?.technicalSpecs;
    if (!code || !raw || typeof raw !== 'object' || Array.isArray(raw)) throw deps.apiError(400, 'کد SKU و technicalSpecs معتبر لازم است.');
    const entries = Object.entries(raw as Record<string, unknown>);
    if (entries.length > 40) throw deps.apiError(400, 'حداکثر ۴۰ مشخصه فنی قابل ارسال است.');
    const specs: Record<string, string | number | boolean | null> = {};
    for (const [key, value] of entries) {
      const name = clean(key, 80);
      if (!name || !/^[\p{L}\p{N}_. -]+$/u.test(name)) throw deps.apiError(400, 'نام یکی از مشخصات فنی معتبر نیست.');
      if (value !== null && typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        throw deps.apiError(400, 'مقادیر مشخصات فنی باید متن، عدد، مقدار منطقی یا null باشند.');
      }
      if (typeof value === 'string' && value.length > 500) throw deps.apiError(400, 'مقدار یکی از مشخصات فنی بیش از حد طولانی است.');
      if (typeof value === 'number' && !Number.isFinite(value)) throw deps.apiError(400, 'مقدار عددی مشخصات فنی معتبر نیست.');
      specs[name] = value as string | number | boolean | null;
    }
    const result = await database().query(
      'update public.catalog_variants set technical_specs=$2::jsonb where code=$1 and active=true returning code',
      [code, JSON.stringify(specs)]
    );
    if (!result.rowCount) throw deps.apiError(404, 'SKU فعال موردنظر پیدا نشد.');
    invalidateAdminCatalogCache();
    invalidatePublicCatalogCache();
    return { code, technicalSpecs: specs };
  });

  addRoute(app, 'get', '/api/v1/customers', 'customers:read', 'customers_read', deps, async req => {
    const { limit, offset } = pageArgs(req);
    const query = clean(req.query.q, 120);
    const where = " where ($1='' or b.name ilike '%' || $1 || '%' or coalesce(b.company,'') ilike '%' || $1 || '%' or coalesce(b.phone,'') like '%' || $1 || '%')";
    const [rows, count] = await Promise.all([
      database().query('select b.* from (' + customerBaseSql + ') b' + where + ' order by b.created_at desc limit $2 offset $3', [query, limit, offset]),
      database().query('select count(*)::int as total from (' + customerBaseSql + ') b' + where, [query]),
    ]);
    return { total: Number(count.rows[0]?.total || 0), limit, offset, customers: rows.rows.map(safeCustomer) };
  });

  addRoute(app, 'get', '/api/v1/customers/:key', 'customers:read', 'customer_read', deps, async req => {
    const key = validCustomerKey(req.params.key, deps);
    const result = await database().query('select b.* from (' + customerBaseSql + ') b where b.id=$1 limit 1', [key.source + ':' + key.id]);
    if (!result.rows[0]) throw deps.apiError(404, 'مشتری پیدا نشد.');
    return { customer: safeCustomer(result.rows[0]) };
  });

  addRoute(app, 'post', '/api/v1/customers', 'customers:write', 'customer_create', deps, async req => {
    const name = clean(req.body?.name, 160);
    const company = clean(req.body?.company, 200);
    const city = clean(req.body?.city, 100);
    const province = clean(req.body?.province, 100);
    const email = clean(req.body?.email, 250).toLowerCase();
    const notes = clean(req.body?.notes, 4000);
    if (name.length < 2) throw deps.apiError(400, 'نام مشتری باید حداقل دو نویسه باشد.');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw deps.apiError(400, 'ایمیل معتبر نیست.');
    const phone = normalizePhone(req.body?.phone, deps);
    const id = 'crm-' + randomUUID();
    await transaction(async client => {
      await client.query('select pg_advisory_xact_lock(hashtext($1))', [phone.slice(-10)]);
      const duplicate = await client.query(
        "select 1 from public.crm_customers where right(regexp_replace(coalesce(phone,''),'[^0-9]','','g'),10)=$1 union all select 1 from public.user_profiles where right(regexp_replace(coalesce(phone,''),'[^0-9]','','g'),10)=$1 limit 1",
        [phone.slice(-10)]
      );
      if (duplicate.rowCount) throw deps.apiError(409, 'این شماره قبلاً ثبت شده است؛ از پرونده موجود استفاده کنید.');
      await client.query(
        'insert into public.crm_customers(id,name,company,phone,email,city,province,approved_b2b,approval_status,notes) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [id, name, company || null, phone, email || null, city || null, province || null, false, 'pending', notes || null]
      );
    });
    return { __status: 201, id: 'crm:' + id, hasLogin: false };
  });

  addRoute(app, 'patch', '/api/v1/customers/:key', 'customers:write', 'customer_update', deps, async req => {
    const key = validCustomerKey(req.params.key, deps);
    const name = clean(req.body?.name, 160);
    const company = clean(req.body?.company, 200);
    const city = clean(req.body?.city, 100);
    const province = clean(req.body?.province, 100);
    const email = clean(req.body?.email, 250).toLowerCase();
    const notes = clean(req.body?.notes, 4000);
    if (name.length < 2) throw deps.apiError(400, 'نام مشتری باید حداقل دو نویسه باشد.');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw deps.apiError(400, 'ایمیل معتبر نیست.');
    await transaction(async client => {
      if (key.source === 'crm') {
        const current = (await client.query('select id,auth_user_id from public.crm_customers where id=$1 for update', [key.id])).rows[0];
        if (!current) throw deps.apiError(404, 'مشتری پیدا نشد.');
        await client.query(
          'update public.crm_customers set name=$2,company=$3,city=$4,province=$5,email=$6,notes=$7,updated_at=now() where id=$1',
          [key.id, name, company || null, city || null, province || null, email || null, notes || null]
        );
        if (current.auth_user_id) {
          await client.query(
            "update public.user_profiles set full_name=$2,company_name=$3,city=$4,province=$5,updated_at=now() where id=$1 and role::text not in ('super_admin','warehouse_operator','sales_manager')",
            [current.auth_user_id, name, company || null, city || null, province || null]
          );
        }
      } else {
        const updated = await client.query(
          "update public.user_profiles set full_name=$2,company_name=$3,city=$4,province=$5,updated_at=now() where id=$1 and role::text not in ('super_admin','warehouse_operator','sales_manager') returning id",
          [key.id, name, company || null, city || null, province || null]
        );
        if (!updated.rowCount) throw deps.apiError(404, 'مشتری ثبت‌نامی پیدا نشد.');
      }
    });
    return { id: key.source + ':' + key.id };
  });

  addRoute(app, 'patch', '/api/v1/inquiries/:id/status', 'inquiries:write', 'inquiry_status_write', deps, async req => {
    const id = clean(req.params.id, 120);
    const status = clean(req.body?.status, 40);
    const expectedRevision = Number(req.body?.expectedRevision);
    const note = clean(req.body?.note, 1000);
    if (!id || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw deps.apiError(400, 'شناسه استعلام و expectedRevision معتبر الزامی است.');
    if (!['reviewing', 'rejected', 'expired'].includes(status)) throw deps.apiError(400, 'وضعیت جدید استعلام معتبر نیست.');
    const db = await readPortal();
    if (db.revision !== expectedRevision) throw deps.apiError(409, 'اطلاعات از زمان دریافت تغییر کرده است؛ استعلام را دوباره دریافت کنید.');
    const rows = Array.isArray(db.values.atlas_admin_inquiries_v1) ? db.values.atlas_admin_inquiries_v1 as Record<string, any>[] : [];
    const index = rows.findIndex(item => String(item.id) === id);
    if (index < 0) throw deps.apiError(404, 'استعلام پیدا نشد.');
    const current = String(rows[index].status || 'pending');
    if (!['pending', 'reviewing'].includes(current)) throw deps.apiError(409, 'این استعلام دیگر قابل تغییر وضعیت نیست.');
    rows[index] = { ...rows[index], status, adminNote: note || rows[index].adminNote || null };
    db.values.atlas_admin_inquiries_v1 = rows;
    await writePortal(db, db.revision, false, ['atlas_admin_inquiries_v1']);
    return { inquiry: safeInquiry(rows[index], false), revision: db.revision };
  });

  addRoute(app, 'get', '/api/v1/quotes', 'quotes:read', 'quotes_read', deps, async (req, identity) => {
    const db = await readPortal();
    const rows = Array.isArray(db.values.atlas_admin_inquiries_v1) ? db.values.atlas_admin_inquiries_v1 as Record<string, any>[] : [];
    const filtered = rows.filter(item => ['answered', 'quoted', 'approved', 'converted_to_order'].includes(String(item.status || '')));
    const { limit, offset } = pageArgs(req);
    return {
      revision: db.revision,
      total: filtered.length,
      limit,
      offset,
      quotes: filtered.slice(offset, offset + limit).map(item => safeInquiry(item, identity.scopes.includes('customers:read'))),
    };
  });

  addRoute(app, 'get', '/api/v1/quotes/:id', 'quotes:read', 'quote_read', deps, async (req, identity) => {
    const id = clean(req.params.id, 120);
    const db = await readPortal();
    const rows = Array.isArray(db.values.atlas_admin_inquiries_v1) ? db.values.atlas_admin_inquiries_v1 as Record<string, any>[] : [];
    const quote = rows.find(item => String(item.id) === id && ['answered', 'quoted', 'approved', 'converted_to_order'].includes(String(item.status || '')));
    if (!quote) throw deps.apiError(404, 'پیش‌فاکتور پیدا نشد.');
    return { revision: db.revision, quote: safeInquiry(quote, identity.scopes.includes('customers:read')) };
  });

  addRoute(app, 'get', '/api/v1/orders', 'orders:read', 'orders_read', deps, async (req, identity) => {
    const { limit, offset } = pageArgs(req);
    const status = clean(req.query.status, 40);
    const [all, version] = await Promise.all([
      adoptedOrders(database()),
      database().query('select revision from app_private.portal_version where singleton=true'),
    ]);
    const filtered = status ? all.filter((item: Record<string, any>) => String(item.status || '') === status) : all;
    return {
      revision: Number(version.rows[0]?.revision || 0),
      total: filtered.length,
      limit,
      offset,
      orders: filtered.slice(offset, offset + limit).map((item: Record<string, any>) => safeOrder(item, identity.scopes.includes('customers:read'))),
    };
  });

  addRoute(app, 'get', '/api/v1/orders/:id', 'orders:read', 'order_read', deps, async (req, identity) => {
    const id = clean(req.params.id, 120);
    const [all, version] = await Promise.all([
      adoptedOrders(database()),
      database().query('select revision from app_private.portal_version where singleton=true'),
    ]);
    const order = all.find((item: Record<string, any>) => String(item.id) === id || String(item.orderNumber) === id);
    if (!order) throw deps.apiError(404, 'سفارش پیدا نشد.');
    return { revision: Number(version.rows[0]?.revision || 0), order: safeOrder(order, identity.scopes.includes('customers:read')) };
  });

  addRoute(app, 'patch', '/api/v1/orders/:id/status', 'orders:write', 'order_status_write', deps, async (req, identity) => {
    const id = clean(req.params.id, 120);
    const status = clean(req.body?.status, 40);
    const expectedRevision = Number(req.body?.expectedRevision);
    const carrier = clean(req.body?.carrier, 120);
    const trackingNumber = clean(req.body?.trackingNumber, 120);
    if (!id || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw deps.apiError(400, 'شناسه سفارش و expectedRevision معتبر الزامی است.');
    const statusToDb: Record<string, string> = {
      processing: 'confirmed',
      shipped: 'shipped',
      delivered: 'delivered',
      cancelled: 'cancelled',
    };
    if (!statusToDb[status]) throw deps.apiError(400, 'وضعیت سفارش معتبر نیست.');
    const transitions: Record<string, string[]> = {
      registered: ['processing', 'cancelled'],
      processing: ['shipped', 'cancelled'],
      shipped: ['delivered'],
      delivered: [],
      cancelled: [],
    };
    const dbToStatus: Record<string, string> = {
      pending: 'registered',
      confirmed: 'processing',
      packing: 'processing',
      shipped: 'shipped',
      delivered: 'delivered',
      cancelled: 'cancelled',
    };
    const nextRevision = await transaction(async client => {
      const version = (await client.query(
        'update app_private.portal_version set revision=revision+1 where singleton=true and revision=$1 returning revision',
        [expectedRevision]
      )).rows[0];
      if (!version) throw deps.apiError(409, 'اطلاعات از زمان دریافت تغییر کرده است؛ سفارش را دوباره دریافت کنید.');
      const current = (await client.query(
        "select id,status,metadata from public.orders where id::text=$1 or metadata->>'orderNumber'=$1 limit 1 for update",
        [id]
      )).rows[0];
      if (!current) throw deps.apiError(404, 'سفارش پیدا نشد.');
      if(current.metadata?.quoteCheckoutId) throw deps.apiError(409,'وضعیت این سفارش فقط از کارتابل اختصاصی CRM قابل تغییر است.');
      const currentStatus = dbToStatus[String(current.status)] || String(current.status);
      if (!transitions[currentStatus]?.includes(status)) throw deps.apiError(409, 'تغییر وضعیت سفارش با گردش فعلی مجاز نیست.');
      const nextDbStatus = statusToDb[status];
      await client.query(
        'update public.orders set status=$2,carrier=$3,tracking_number=$4 where id=$1',
        [current.id, nextDbStatus, carrier || null, trackingNumber || null]
      );
      await client.query(
        'insert into public.order_status_events(order_id,from_status,to_status,note) values($1,$2,$3,$4)',
        [current.id, current.status, nextDbStatus, 'External integration API status update']
      );
      return Number(version.revision);
    });
    const updated = await adoptedOrders(database());
    const order = updated.find((item: Record<string, any>) => String(item.id) === id || String(item.orderNumber) === id);
    return { order: order ? safeOrder(order, identity.scopes.includes('customers:read')) : { id, status }, revision: nextRevision };
  });

  addRoute(app, 'post', '/api/v1/orders/:id/payment-confirmation', 'orders:write', 'order_payment_confirm', deps, async (req, identity) => {
    const id = clean(req.params.id, 120);
    const expectedRevision = Number(req.body?.expectedRevision);
    const receiptNumber = clean(req.body?.receiptNumber || req.body?.providerReference, 120);
    const bankName = clean(req.body?.bankName, 100);
    const note = clean(req.body?.note, 500);
    if (!id || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !receiptNumber)
      throw deps.apiError(400, 'شناسه سفارش، نسخه اطلاعات و شماره رسید معتبر الزامی است.');
    const revision = await transaction(async client => {
      const currentVersion = (await client.query(
        'select revision from app_private.portal_version where singleton=true for update',
      )).rows[0];
      if (Number(currentVersion?.revision || 0) !== expectedRevision)
        throw deps.apiError(409, 'اطلاعات از زمان دریافت تغییر کرده است؛ سفارش را دوباره دریافت کنید.');
      const order = (await client.query(
        'select * from public.orders where id::text=$1 or metadata->>\'orderNumber\'=$1 limit 1 for update',
        [id],
      )).rows[0];
      if (!order) throw deps.apiError(404, 'سفارش پیدا نشد.');
      if (order.payment_method !== 'receipt')
        throw deps.apiError(409, 'تأیید دستی رسید فقط برای سفارش‌های انتقال بانکی مجاز است.');
      const attemptId = String(order.metadata?.paymentAttemptId || '');
      if (!attemptId) throw deps.apiError(409, 'برای این سفارش درخواست پرداخت قابل تأیید وجود ندارد.');
      const attempt = (await client.query(
        'select * from public.payment_attempts where id=$1 and order_id=$2 for update',
        [attemptId, order.id],
      )).rows[0];
      if (!attempt) throw deps.apiError(404, 'درخواست پرداخت سفارش پیدا نشد.');
      if (attempt.provider !== 'manual_transfer')
        throw deps.apiError(409, 'این درخواست پرداخت از نوع حواله بانکی دستی نیست.');
      const customerReceiptNumber = String(order.metadata?.customerReceiptNumber || '');
      if (!customerReceiptNumber || customerReceiptNumber !== receiptNumber)
        throw deps.apiError(409, 'شماره رسید با شماره اعلام‌شده توسط مشتری مطابقت ندارد.');
      if (attempt.state === 'verified') {
        if (String(attempt.provider_reference || '') !== receiptNumber)
          throw deps.apiError(409, 'این سفارش با رسید دیگری تأیید شده است.');
        return Number(currentVersion.revision);
      }
      if (attempt.state !== 'pending') throw deps.apiError(409, 'وضعیت درخواست پرداخت قابل تأیید نیست.');
      const evidence = {
        source: 'crm-manual-transfer-review',
        crmClientId: identity.clientId,
        receiptNumber,
        customerReceiptNumber: String(order.metadata?.customerReceiptNumber || ''),
        bankName: bankName || String(order.metadata?.customerBankName || ''),
        note,
        verifiedAt: new Date().toISOString(),
      };
      await client.query(
        'select app_private.record_verified_payment($1,$2,$3,$4,$5::jsonb)',
        [attemptId, receiptNumber, Number(order.final_amount), String(order.currency), JSON.stringify(evidence)],
      );
      await client.query(
        'update public.orders set metadata=metadata || $2::jsonb,updated_at=now() where id=$1',
        [order.id, JSON.stringify({
          customerBankName: bankName || String(order.metadata?.customerBankName || ''),
          paymentVerifiedAt: evidence.verifiedAt,
          paymentVerifiedBy: identity.clientId,
          verifiedReceiptNumber: receiptNumber,
        })],
      );
      const next = (await client.query(
        'update app_private.portal_version set revision=revision+1 where singleton=true returning revision',
      )).rows[0];
      return Number(next.revision);
    });
    const updated = await adoptedOrders(database());
    const order = updated.find((item: Record<string, any>) => String(item.id) === id || String(item.orderNumber) === id);
    return { order: order ? safeOrder(order, identity.scopes.includes('customers:read')) : { id, paymentStatus: 'paid' }, revision };
  });

  addRoute(app, 'post', '/api/v1/orders/:id/credit-decision', 'orders:write', 'order_credit_decision', deps, async (req, identity) => {
    const id = clean(req.params.id, 120);
    const expectedRevision = Number(req.body?.expectedRevision);
    const decision = clean(req.body?.decision, 20);
    const note = clean(req.body?.note, 500);
    if (!id || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !['approved', 'rejected'].includes(decision))
      throw deps.apiError(400, 'شناسه سفارش، نسخه اطلاعات و تصمیم اعتباری معتبر الزامی است.');
    const revision = await transaction(async client => {
      const currentVersion = (await client.query(
        'select revision from app_private.portal_version where singleton=true for update',
      )).rows[0];
      if (Number(currentVersion?.revision || 0) !== expectedRevision)
        throw deps.apiError(409, 'اطلاعات از زمان دریافت تغییر کرده است؛ سفارش را دوباره دریافت کنید.');
      const order = (await client.query(
        'select * from public.orders where id::text=$1 or metadata->>\'orderNumber\'=$1 limit 1 for update',
        [id],
      )).rows[0];
      if (!order) throw deps.apiError(404, 'سفارش پیدا نشد.');
      if (order.payment_method !== 'credit')
        throw deps.apiError(409, 'این سفارش با روش اعتباری ثبت نشده است.');
      const metadata = order.metadata || {};
      if (metadata.creditDecision === decision) return Number(currentVersion.revision);
      if (metadata.creditDecision)
        throw deps.apiError(409, 'برای این سفارش قبلاً تصمیم اعتباری ثبت شده است.');
      const reservationId = String(metadata.creditReservationId || '');
      if (!reservationId) throw deps.apiError(409, 'رزرو اعتبار این سفارش پیدا نشد.');
      await client.query(
        'select app_private.finish_order_credit($1,$2)',
        [reservationId, decision === 'approved'],
      );
      const nextStatus = decision === 'approved' ? 'confirmed' : 'cancelled';
      if (decision === 'rejected')
        await client.query('select app_private.finish_order_stock($1,false)', [order.id]);
      await client.query(
        'update public.orders set status=$2,metadata=metadata || $3::jsonb,updated_at=now() where id=$1',
        [order.id, nextStatus, JSON.stringify({
          creditDecision: decision,
          creditDecisionAt: new Date().toISOString(),
          creditDecisionNote: note,
          creditDecisionBy: identity.clientId,
        })],
      );
      await client.query(
        'insert into public.order_status_events(order_id,from_status,to_status,note) values($1,$2,$3,$4)',
        [order.id, order.status, nextStatus, note || ('CRM credit decision: ' + decision)],
      );
      const next = (await client.query(
        'update app_private.portal_version set revision=revision+1 where singleton=true returning revision',
      )).rows[0];
      return Number(next.revision);
    });
    const updated = await adoptedOrders(database());
    const order = updated.find((item: Record<string, any>) => String(item.id) === id || String(item.orderNumber) === id);
    return { order: order ? safeOrder(order, identity.scopes.includes('customers:read')) : { id, creditDecision: decision }, revision };
  });

  addRoute(app, 'post', '/api/v1/orders/:id/invoice', 'orders:write', 'order_invoice_publish', deps, async (req, identity) => {
    const id = clean(req.params.id, 120);
    const expectedRevision = Number(req.body?.expectedRevision);
    const invoiceNumber = clean(req.body?.invoiceNumber, 100);
    const invoiceDate = clean(req.body?.invoiceDate, 30);
    const documentUrl = clean(req.body?.documentUrl, 2048);
    const invoiceStamped = req.body?.stamped === true;
    const invoiceTotalAmount = Number(req.body?.totalAmount);
    const invoiceTaxAmount = Number(req.body?.taxAmount || 0);
    const note = clean(req.body?.note, 500);
    if (!id || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !invoiceNumber || !documentUrl)
      throw deps.apiError(400, 'شناسه سفارش، نسخه اطلاعات، شماره فاکتور و لینک سند الزامی است.');
    let parsedUrl: URL;
    try { parsedUrl = new URL(documentUrl); } catch { throw deps.apiError(400, 'لینک سند فاکتور معتبر نیست.'); }
    if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password || ['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname))
      throw deps.apiError(400, 'لینک فاکتور باید HTTPS و بدون اطلاعات ورود باشد.');
    if (invoiceDate && (!/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate) || Number.isNaN(Date.parse(invoiceDate))))
      throw deps.apiError(400, 'تاریخ صدور فاکتور باید با قالب YYYY-MM-DD باشد.');
    if (!Number.isSafeInteger(invoiceTotalAmount) || invoiceTotalAmount < 0 || !Number.isSafeInteger(invoiceTaxAmount) || invoiceTaxAmount < 0)
      throw deps.apiError(400, 'مبالغ فاکتور معتبر نیستند.');

    const revision = await transaction(async client => {
      const currentVersion = (await client.query(
        'select revision from app_private.portal_version where singleton=true for update',
      )).rows[0];
      if (Number(currentVersion?.revision || 0) !== expectedRevision)
        throw deps.apiError(409, 'اطلاعات از زمان دریافت تغییر کرده است؛ سفارش را دوباره دریافت کنید.');
      const order = (await client.query(
        'select * from public.orders where id::text=$1 or metadata->>\'orderNumber\'=$1 limit 1 for update',
        [id],
      )).rows[0];
      if (!order) throw deps.apiError(404, 'سفارش پیدا نشد.');
      const metadata = order.metadata || {};
      const creditApproved = order.payment_method === 'credit' && metadata.creditDecision === 'approved';
      if (order.payment_status !== 'paid' && !creditApproved)
        throw deps.apiError(409, 'فاکتور نهایی فقط پس از تأیید پرداخت یا تأیید اعتبار قابل صدور است.');
      if (invoiceTotalAmount !== Number(order.final_amount) || invoiceTaxAmount !== Number(order.tax_amount || 0))
        throw deps.apiError(409, 'مبلغ یا مالیات فاکتور با سفارش تأییدشده مطابقت ندارد.');
      const duplicate = (await client.query(
        'select id from public.orders where metadata->>\'invoiceNumber\'=$1 and id<>$2 limit 1',
        [invoiceNumber, order.id],
      )).rows[0];
      if (duplicate) throw deps.apiError(409, 'شماره فاکتور قبلاً برای سفارش دیگری استفاده شده است.');
      if (metadata.invoiceNumber) {
        const sameInvoice =
          String(metadata.invoiceNumber) === invoiceNumber &&
          String(metadata.invoiceDocumentUrl) === documentUrl &&
          metadata.invoiceStamped === invoiceStamped &&
          Number(metadata.invoiceTotalAmount) === invoiceTotalAmount &&
          Number(metadata.invoiceTaxAmount) === invoiceTaxAmount;
        if (sameInvoice) return Number(currentVersion.revision);
        throw deps.apiError(409, 'برای این سفارش قبلاً فاکتور نهایی صادر شده است؛ برای اصلاح باید فرایند اصلاح سند انجام شود.');
      }
      await client.query(
        'update public.orders set metadata=metadata || $2::jsonb,updated_at=now() where id=$1',
        [order.id, JSON.stringify({
          invoiceNumber,
          invoiceDate: invoiceDate || new Date().toISOString().slice(0, 10),
          invoiceIssuedAt: new Date().toISOString(),
          invoiceDocumentUrl: documentUrl,
          invoiceStamped,
          invoiceTotalAmount,
          invoiceTaxAmount,
          invoiceNote: note,
          invoiceSource: 'crm',
          invoiceIssuedBy: identity.clientId,
        })],
      );
      const next = (await client.query(
        'update app_private.portal_version set revision=revision+1 where singleton=true returning revision',
      )).rows[0];
      return Number(next.revision);
    });
    const updated = await adoptedOrders(database());
    const order = updated.find((item: Record<string, any>) => String(item.id) === id || String(item.orderNumber) === id);
    return { order: order ? safeOrder(order, identity.scopes.includes('customers:read')) : { id, invoiceNumber, invoiceDocumentUrl: documentUrl, invoiceStamped }, revision };
  });

  addRoute(app, 'get', '/api/v1/crm/customers/:key/360', 'crm:read', 'crm_customer_360_read', deps, async (req, identity) => {
    deps.requireScope(identity, 'customers:read');
    const key = validCustomerKey(req.params.key, deps);
    const customerResult = await database().query(
      'select b.* from (' + customerBaseSql + ') b where b.id=$1 limit 1',
      [key.source + ':' + key.id]
    );
    const customerRow = customerResult.rows[0];
    if (!customerRow) throw deps.apiError(404, 'مشتری پیدا نشد.');
    const customer = safeCustomer(customerRow);
    const userId = customerRow.user_id ? String(customerRow.user_id) : null;
    const crmId = customerRow.crm_id ? String(customerRow.crm_id) : null;
    const intelligenceEnabled = process.env.CUSTOMER_360_LOCAL_VAULT_ENABLED === 'true';
    const purchaseOwner = "((o.user_id=$1::uuid and $1::uuid is not null) or (o.crm_customer_id=$2::text and $2::text is not null))";
    const completed = "o.status::text in ('confirmed','packing','shipped','delivered') and coalesce(o.payment_status,'') not in ('failed','refunded','cancelled')";
    const amount = "(coalesce(nullif(o.final_amount,0),o.total_amount,0) / case when o.currency='IRR' then 10 else 1 end)";
    const [orderRows, finance, tickets, imageEvents, consultations, productInterests, monthlyPurchases, yearlyPurchases, topProducts, followups, portal] = await Promise.all([
      database().query(
        'select * from public.orders o where ' + purchaseOwner + ' order by o.created_at desc limit 50',
        [userId, crmId]
      ),
      userId
        ? database().query("select id,kind,debt_delta,wallet_delta,points_delta,reference,order_id,description,created_at from public.financial_entries where user_id=$1 order by created_at desc limit 40", [userId])
        : Promise.resolve({ rows: [] }),
      userId
        ? database().query("select id,user_id,customer_name,phone,subject,status,messages,created_at,updated_at from public.support_tickets where user_id=$1 order by created_at desc limit 30", [userId])
        : Promise.resolve({ rows: [] }),
      userId && intelligenceEnabled
        ? database().query("select id,device_image_id,image_sha256,mime_type,file_size,original_name,recognition_status,detected_part_type,recognized_summary,selected_product_code,matched_product_codes,similar_product_codes,recognition_result,created_at from public.customer_image_identifications where user_id=$1 order by created_at desc limit 100", [userId])
        : Promise.resolve({ rows: [] }),
      userId && intelligenceEnabled
        ? database().query("select id,title,summary,status,messages,product_codes,message_count,started_at,last_message_at from public.customer_ai_consultations where user_id=$1 order by last_message_at desc limit 50", [userId])
        : Promise.resolve({ rows: [] }),
      userId && intelligenceEnabled
        ? database().query("select product_code,product_name,interaction_count,first_seen_at,last_seen_at,last_consultation_id from public.customer_product_interests where user_id=$1 order by interaction_count desc,last_seen_at desc limit 30", [userId])
        : Promise.resolve({ rows: [] }),
      database().query(
        "select to_char(date_trunc('month',o.created_at),'YYYY-MM') as period,count(*)::int as order_count,coalesce(sum(" + amount + "),0)::numeric as total from public.orders o where (" + completed + ") and " + purchaseOwner + " group by 1 order by 1 desc limit 24",
        [userId, crmId]
      ),
      database().query(
        "select to_char(date_trunc('year',o.created_at),'YYYY') as period,count(*)::int as order_count,coalesce(sum(" + amount + "),0)::numeric as total from public.orders o where (" + completed + ") and " + purchaseOwner + " group by 1 order by 1 desc limit 10",
        [userId, crmId]
      ),
      database().query(
        "select oi.product_code, max(oi.product_name) as product_name, sum(oi.quantity)::numeric as quantity, coalesce(sum(oi.total_price / case when o.currency='IRR' then 10 else 1 end),0)::numeric as revenue, count(distinct o.id)::int as order_count from public.order_items oi join public.orders o on o.id=oi.order_id where (" + completed + ") and " + purchaseOwner + " group by oi.product_code order by quantity desc,revenue desc limit 15",
        [userId, crmId]
      ),
      intelligenceEnabled && (userId || crmId)
        ? database().query("select f.id,f.title,f.notes,f.status,f.due_at,f.completed_at,f.created_at,f.assigned_staff_id,coalesce(u.full_name,u.username,'') as assigned_staff_name from public.customer_followups f left join public.user_profiles u on u.id=f.assigned_staff_id where ($1::uuid is not null and f.user_id=$1::uuid) or ($2::text is not null and f.crm_customer_id=$2::text) order by f.due_at asc nulls last,f.created_at desc limit 100", [userId, crmId])
        : Promise.resolve({ rows: [] }),
      readPortal(),
    ]);
    const customerIds = new Set([customer.id, key.id, userId || '', crmId || '', userId ? 'profile:' + userId : '', crmId ? 'crm:' + crmId : ''].filter(Boolean));
    const inquiryRows = Array.isArray(portal.values.atlas_admin_inquiries_v1)
      ? portal.values.atlas_admin_inquiries_v1 as Record<string, any>[]
      : [];
    const customerInquiries = inquiryRows.filter(item => customerIds.has(String(item.customerId || '')));
    const quotes = customerInquiries.filter(item => ['answered', 'quoted', 'approved', 'converted_to_order'].includes(String(item.status || '')));
    const inquiries = customerInquiries.filter(item => !['answered', 'quoted', 'approved', 'converted_to_order'].includes(String(item.status || '')));
    const orders = orderRows.rows.map((row: Record<string, any>) =>
      safeOrder({ ...orderDto(row), customerId: customer.id }, true)
    );
    return {
      customer,
      intelligenceEnabled,
      source: 'sanatpish.com',
      portalRevision: portal.revision,
      orders,
      inquiries: inquiries.map(item => safeInquiry(item, true)),
      quotes: quotes.map(item => safeInquiry(item, true)),
      finance: finance.rows,
      tickets: tickets.rows.map((item: Record<string, any>) => safeTicket(item, true)),
      imageEvents: imageEvents.rows,
      consultations: consultations.rows,
      productInterests: productInterests.rows,
      monthlyPurchases: monthlyPurchases.rows,
      yearlyPurchases: yearlyPurchases.rows,
      topProducts: topProducts.rows,
      followups: followups.rows,
      dataAvailability: {
        orders: true,
        inquiries: true,
        quotes: true,
        finance: Boolean(userId),
        tickets: Boolean(userId),
        forzaImageHistory: intelligenceEnabled && Boolean(userId),
        forzaConsultations: intelligenceEnabled && Boolean(userId),
        followups: intelligenceEnabled,
      },
    };
  });

  addRoute(app, 'get', '/api/v1/crm/customers/:key/followups', 'crm:read', 'crm_followups_read', deps, async req => {
    if (process.env.CUSTOMER_360_LOCAL_VAULT_ENABLED !== 'true') throw deps.apiError(503, 'قابلیت پیگیری CRM هنوز در این محیط فعال نشده است.');
    const key = validCustomerKey(req.params.key, deps);
    const target = key.source === 'profile'
      ? { userId: key.id, crmId: null }
      : { userId: null, crmId: key.id };
    const result = await database().query(
      'select f.id,f.user_id,f.crm_customer_id,f.title,f.notes,f.status,f.due_at,f.completed_at,f.created_at,f.updated_at,coalesce(u.full_name,u.username,\'\') as assigned_staff_name from public.customer_followups f left join public.user_profiles u on u.id=f.assigned_staff_id where ($1::uuid is not null and f.user_id=$1::uuid) or ($2::text is not null and f.crm_customer_id=$2::text) order by f.due_at asc nulls last,f.created_at desc limit 100',
      [target.userId, target.crmId]
    );
    return { followups: result.rows };
  });

  addRoute(app, 'post', '/api/v1/crm/customers/:key/followups', 'crm:write', 'crm_followup_create', deps, async req => {
    if (process.env.CUSTOMER_360_LOCAL_VAULT_ENABLED !== 'true') throw deps.apiError(503, 'قابلیت پیگیری CRM هنوز در این محیط فعال نشده است.');
    const key = validCustomerKey(req.params.key, deps);
    const title = clean(req.body?.title, 180);
    const notes = clean(req.body?.notes, 2000);
    const dueAt = req.body?.dueAt ? new Date(String(req.body.dueAt)) : null;
    if (title.length < 2) throw deps.apiError(400, 'عنوان پیگیری باید حداقل دو نویسه باشد.');
    if (dueAt && !Number.isFinite(dueAt.getTime())) throw deps.apiError(400, 'زمان پیگیری معتبر نیست.');
    if (key.source === 'profile') {
      const exists = await database().query('select id from public.user_profiles where id=$1', [key.id]);
      if (!exists.rowCount) throw deps.apiError(404, 'مشتری پیدا نشد.');
    } else {
      const exists = await database().query('select id from public.crm_customers where id=$1', [key.id]);
      if (!exists.rowCount) throw deps.apiError(404, 'مشتری پیدا نشد.');
    }
    const result = await database().query(
      'insert into public.customer_followups(user_id,crm_customer_id,assigned_staff_id,created_by,title,notes,due_at) values($1,$2,null,null,$3,$4,$5) returning id',
      [key.source === 'profile' ? key.id : null, key.source === 'crm' ? key.id : null, title, notes, dueAt]
    );
    return { __status: 201, id: result.rows[0].id };
  });

  addRoute(app, 'patch', '/api/v1/crm/followups/:id', 'crm:write', 'crm_followup_update', deps, async req => {
    if (process.env.CUSTOMER_360_LOCAL_VAULT_ENABLED !== 'true') throw deps.apiError(503, 'قابلیت پیگیری CRM هنوز در این محیط فعال نشده است.');
    const id = clean(req.params.id, 64);
    const status = clean(req.body?.status, 40);
    if (!/^[0-9a-f-]{36}$/i.test(id) || !['pending', 'in_progress', 'completed', 'cancelled'].includes(status)) {
      throw deps.apiError(400, 'شناسه یا وضعیت پیگیری معتبر نیست.');
    }
    const result = await database().query(
      "update public.customer_followups set status=$2,completed_at=case when $2='completed' then now() else null end,updated_at=now() where id=$1 returning id,status",
      [id, status]
    );
    if (!result.rowCount) throw deps.apiError(404, 'پیگیری پیدا نشد.');
    return { followup: result.rows[0] };
  });

  addRoute(app, 'get', '/api/v1/support/tickets', 'support:read', 'support_tickets_read', deps, async (req, identity) => {
    const { limit, offset } = pageArgs(req);
    const status = clean(req.query.status, 40);
    const allowed = ['', 'new', 'open', 'pending', 'answered', 'in_progress', 'closed', 'resolved'];
    if (!allowed.includes(status)) throw deps.apiError(400, 'وضعیت تیکت معتبر نیست.');
    const where = status ? 'where status=$3' : '';
    const values = status ? [limit, offset, status] : [limit, offset];
    const [rows, count] = await Promise.all([
      database().query('select id,user_id,customer_name,phone,subject,status,messages,created_at,updated_at from public.support_tickets ' + where + ' order by updated_at desc limit $1 offset $2', values),
      database().query('select count(*)::int as total from public.support_tickets ' + (status ? 'where status=$1' : ''), status ? [status] : []),
    ]);
    const includeContact = identity.scopes.includes('customers:read');
    return { total: Number(count.rows[0]?.total || 0), limit, offset, tickets: rows.rows.map((row: Record<string, any>) => safeTicket(row, includeContact)) };
  });

  addRoute(app, 'get', '/api/v1/support/tickets/:id', 'support:read', 'support_ticket_read', deps, async (req, identity) => {
    const id = clean(req.params.id, 120);
    if (!id) throw deps.apiError(400, 'شناسه تیکت معتبر نیست.');
    const row = (await database().query(
      'select id,user_id,customer_name,phone,subject,status,messages,created_at,updated_at from public.support_tickets where id=$1 limit 1',
      [id]
    )).rows[0];
    if (!row) throw deps.apiError(404, 'تیکت پیدا نشد.');
    return { ticket: safeTicket(row, identity.scopes.includes('customers:read')) };
  });

  addRoute(app, 'post', '/api/v1/support/tickets/:id/reply', 'support:write', 'support_ticket_reply', deps, async (req, identity) => {
    const id = clean(req.params.id, 120);
    const message = clean(req.body?.message, 3000);
    const requestKey = clean(req.body?.requestKey, 120);
    const expectedUpdatedAt = req.body?.expectedUpdatedAt ? new Date(String(req.body.expectedUpdatedAt)) : null;
    if (!id || message.length < 1) throw deps.apiError(400, 'شناسه تیکت و متن پاسخ الزامی است.');
    if (expectedUpdatedAt && !Number.isFinite(expectedUpdatedAt.getTime())) throw deps.apiError(400, 'نسخه زمانی تیکت معتبر نیست.');
    const updated = await transaction(async client => {
      const row = (await client.query(
        'select id,user_id,customer_name,phone,subject,status,messages,created_at,updated_at from public.support_tickets where id=$1 for update',
        [id]
      )).rows[0];
      if (!row) throw deps.apiError(404, 'تیکت پیدا نشد.');
      const previous = Array.isArray(row.messages) ? row.messages : [];
      if (requestKey) {
        const existing = previous.find((item: Record<string, any>) => String(item?.idempotencyKey || '') === requestKey);
        if (existing) return row;
      }
      if (expectedUpdatedAt && new Date(row.updated_at).getTime() !== expectedUpdatedAt.getTime())
        throw deps.apiError(409, 'تیکت هم‌زمان تغییر کرده است؛ ابتدا نسخه جدید را دریافت کنید.');
      const reply = {
        id: 'crm-reply-' + randomUUID(),
        idempotencyKey: requestKey || undefined,
        sender: 'support',
        senderName: 'پشتیبانی صنعت پیش',
        message,
        timestamp: new Date().toISOString(),
        source: 'crm',
        integrationClientId: identity.clientId,
      };
      const result = await client.query(
        "update public.support_tickets set messages=$2::jsonb,status='answered',updated_at=now() where id=$1 returning id,user_id,customer_name,phone,subject,status,messages,created_at,updated_at",
        [id, JSON.stringify([...previous, reply])]
      );
      return result.rows[0];
    });
    return { ticket: safeTicket(updated, identity.scopes.includes('customers:read')) };
  });

  addRoute(app, 'get', '/api/v1/warehouse/requests', 'warehouse:read', 'warehouse_requests_read', deps, async req => {
    const { limit, offset } = pageArgs(req);
    const status = clean(req.query.status, 40);
    const allowed = ['', 'new', 'sent_to_warehouse', 'warehouse_reviewing', 'warehouse_returned', 'completed'];
    if (!allowed.includes(status)) throw deps.apiError(400, 'وضعیت درخواست انبار معتبر نیست.');
    const where = status ? 'where r.status=$3' : 'where true';
    const values = status ? [limit, offset, status] : [limit, offset];
    const [result, count] = await Promise.all([
      database().query(warehouseQuery(where), values),
      database().query('select count(*)::int as total from public.guest_quote_requests r' + (status ? ' where r.status=$1' : ''), status ? [status] : []),
    ]);
    return { total: Number(count.rows[0]?.total || 0), limit, offset, requests: result.rows };
  });

  addRoute(app, 'patch', '/api/v1/warehouse/requests/:id/items', 'warehouse:write', 'warehouse_items_write', deps, async req => {
    const id = clean(req.params.id, 64);
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw deps.apiError(400, 'شناسه درخواست معتبر نیست.');
    if (!Array.isArray(req.body?.items) || req.body.items.length < 1 || req.body.items.length > 100) {
      throw deps.apiError(400, 'فهرست اقلام بررسی‌شده معتبر نیست.');
    }
    const items = req.body.items.map((raw: Record<string, any>) => {
      const itemId = clean(raw?.id, 64);
      const status = clean(raw?.warehouseStatus, 30);
      const available = status === 'unavailable' ? 0 : raw?.availableQuantity === null || raw?.availableQuantity === undefined || raw?.availableQuantity === '' ? null : Number(raw.availableQuantity);
      const note = clean(raw?.warehouseNote, 1000);
      if (!/^[0-9a-f-]{36}$/i.test(itemId) || !['available', 'partial', 'unavailable'].includes(status) ||
          (available !== null && (!Number.isInteger(available) || available < 0 || available > 1000000))) {
        throw deps.apiError(400, 'وضعیت موجودی یا تعداد یکی از اقلام معتبر نیست.');
      }
      return { id: itemId, status, available, note };
    });
    if (new Set(items.map((item: { id: string }) => item.id)).size !== items.length) throw deps.apiError(400, 'شناسه اقلام نباید تکراری باشد.');
    await transaction(async client => {
      const request = (await client.query(
        'select status,warehouse_assigned_to from public.guest_quote_requests where id=$1 for update',
        [id]
      )).rows[0];
      if (!request || !['sent_to_warehouse', 'warehouse_reviewing'].includes(String(request.status))) {
        throw deps.apiError(409, 'این درخواست دیگر در صف بررسی انبارداری نیست.');
      }
      if (request.warehouse_assigned_to) throw deps.apiError(409, 'این درخواست به انباردار اختصاص یافته است؛ ابتدا گردش کار آن باید در پنل انباردار تکمیل شود.');
      for (const item of items) {
        const requested = (await client.query(
          'select quantity from public.guest_quote_request_items where id=$1 and request_id=$2',
          [item.id, id]
        )).rows[0];
        if (!requested) throw deps.apiError(400, 'یکی از اقلام به این درخواست تعلق ندارد.');
        const quantity = Number(requested.quantity);
        if (item.status === 'available' && (item.available === null || item.available < quantity)) throw deps.apiError(400, 'برای وضعیت موجود، تعداد موجود باید برابر یا بیشتر از تعداد درخواستی باشد.');
        if (item.status === 'partial' && (item.available === null || item.available < 1 || item.available >= quantity)) throw deps.apiError(400, 'برای وضعیت موجودی ناکافی، تعداد موجود باید بیشتر از صفر و کمتر از تعداد درخواستی باشد.');
        if (item.status === 'unavailable' && item.available !== 0) throw deps.apiError(400, 'برای کالای ناموجود، تعداد موجود باید صفر باشد.');
        await client.query(
          'update public.guest_quote_request_items set warehouse_status=$3,available_quantity=$4,warehouse_note=$5,reviewed_by=null,reviewed_at=now() where id=$1 and request_id=$2',
          [item.id, id, item.status, item.available, item.note || null]
        );
      }
      const pending = (await client.query(
        "select count(*)::int as count from public.guest_quote_request_items where request_id=$1 and warehouse_status='pending'",
        [id]
      )).rows[0]?.count || 0;
      await client.query(
        "update public.guest_quote_requests set status=$2,warehouse_completed_at=case when $2='warehouse_returned' then now() else null end,updated_at=now() where id=$1",
        [id, Number(pending) === 0 ? 'warehouse_returned' : 'warehouse_reviewing']
      );
    });
    return { updatedItems: items.length };
  });

  addRoute(app, 'get', '/api/v1/reports/summary', 'reports:read', 'reports_summary_read', deps, async req => {
    const period = typeof req.query.period === 'string' && ['30', '90', '365', 'all'].includes(req.query.period) ? req.query.period : '30';
    const days = period === 'all' ? null : Number(period);
    const eligible = "o.status::text in ('confirmed','packing','shipped','delivered') and coalesce(o.payment_status,'') not in ('failed','refunded','cancelled')";
    const amount = "(coalesce(nullif(o.final_amount,0),o.total_amount,0) / case when o.currency='IRR' then 10 else 1 end)";
    const dateCondition = '($1::integer is null or o.created_at >= now() - make_interval(days => $1::integer))';
    const db = database();
    const [overview, topProducts, trend] = await Promise.all([
      db.query('select count(*)::int as order_count,coalesce(sum(' + amount + '),0) as revenue,coalesce(avg(' + amount + '),0) as avg_order from public.orders o where ' + eligible + ' and ' + dateCondition, [days]),
      db.query('select oi.product_code as code,max(oi.product_name) as name,sum(oi.quantity)::numeric as quantity,sum(oi.total_price / case when o.currency=\'IRR\' then 10 else 1 end) as revenue,count(distinct o.id)::int as order_count from public.order_items oi join public.orders o on o.id=oi.order_id where ' + eligible + ' and ' + dateCondition + ' group by oi.product_code order by quantity desc,revenue desc limit 20', [days]),
      db.query('select to_char(date_trunc(\'day\',o.created_at),\'YYYY-MM-DD\') as day,coalesce(sum(' + amount + '),0) as revenue,count(*)::int as orders from public.orders o where ' + eligible + ' and ' + dateCondition + ' group by 1 order by 1', [days]),
    ]);
    return { period, currency: 'TOMAN', source: 'supabase-postgresql', overview: overview.rows[0], topProducts: topProducts.rows, trend: trend.rows };
  });

  addRoute(app, 'get', '/api/v1/forza/capabilities', 'forza:use', 'forza_capabilities_read', deps, async () => ({
    capabilities: [
      { id: 'catalog_lookup', available: true, description: 'جست‌وجوی کاتالوگ خانواده و SKU' },
      { id: 'customer_event_history', available: true, endpoint: '/api/v1/crm/customers/{key}/360', description: 'تاریخچه متادیتای شناسایی تصویری و مشاوره FORZA در پرونده ۳۶۰ مشتری؛ مشروط به فعال بودن مخزن محلی مشتری' },
      { id: 'vision_identification', available: false, description: 'اجرای شناسایی تصویری از طریق API خارجی هنوز منتشر نشده است' },
      { id: 'marking_recognition', available: false, description: 'خواندن مارکینگ تسمه از طریق API خارجی هنوز منتشر نشده است' },
      { id: 'voice_consultation', available: false, description: 'مکالمه صوتی FORZA از طریق API خارجی هنوز منتشر نشده است' },
    ],
  }));

  addRoute(app, 'post', '/api/v1/forza/catalog-lookup', 'forza:use', 'forza_catalog_lookup', deps, async req => {
    const query = clean(req.body?.query, 180).toLocaleLowerCase();
    if (query.length < 2) throw deps.apiError(400, 'عبارت جست‌وجو باید حداقل دو نویسه داشته باشد.');
    const limit = Math.min(20, Math.max(1, Math.floor(Number(req.body?.limit) || 10)));
    const products = await readProducts();
    const exact: Record<string, unknown>[] = [];
    const familyMatches: Record<string, unknown>[] = [];
    const textMatches: Record<string, unknown>[] = [];
    for (const family of products as Record<string, any>[]) {
      const familyFields = [family.code, family.name, family.brand, family.categoryName]
        .map(value => String(value || '').toLocaleLowerCase());
      if (familyFields.some(value => value === query)) {
        familyMatches.push({ matchType: 'exact_family', family: safeFamily({ ...family, variants: [] }) });
      } else if (familyFields.some(value => value.includes(query))) {
        familyMatches.push({ matchType: 'family', family: safeFamily({ ...family, variants: [] }) });
      }
      for (const variant of (Array.isArray(family.variants) ? family.variants : []) as Record<string, any>[]) {
        const fields = [variant.code, variant.accountingCode, variant.vitrinCode, ...(Array.isArray(variant.vitrinCodeAliases) ? variant.vitrinCodeAliases : []), variant.name, variant.size, variant.model, variant.brand]
          .map(value => String(value || '').toLocaleLowerCase());
        const item = { familyCode: String(family.code || ''), familyName: String(family.name || ''), sku: safeSku(variant) };
        if (fields.some(value => value === query)) exact.push({ matchType: 'exact', ...item });
        else if (fields.some(value => value.includes(query))) textMatches.push({ matchType: 'text', ...item });
      }
    }
    const ranked = [...exact, ...familyMatches, ...textMatches].slice(0, limit);
    return { query, total: exact.length + familyMatches.length + textMatches.length, matches: ranked };
  });
}
