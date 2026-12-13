import crypto from 'node:crypto';
import { readOrderDelivery, assertDeliveryDateNotPast } from './orderDelivery';
import type { SqlClient } from './connection';
import { toman } from './adopted';

type Row = Record<string, any>;
const invalid = (message: string, status = 400) => Object.assign(new Error(message), { status });

export function orderDto(row: Row) {
  const data = row.metadata || {};
  const currency = row.currency;
  return {
    ...data,
    id: row.id,
    customerId: data.customerId || row.user_id,
    customerName: row.customer_name,
    companyName: row.company,
    items: row.items_json,
    totalAmount: toman(row.total_amount, currency),
    discountAmount: toman(row.discount_amount, currency),
    taxAmount: toman(row.tax_amount, currency),
    shippingCost: toman(row.shipping_amount, currency),
    finalAmount: toman(row.final_amount, currency),
    status: ({ pending: 'registered', confirmed: 'processing', packing: 'processing' } as Row)[row.status] || row.status,
    paymentStatus: row.payment_status === 'paid'
      ? 'paid'
      : row.payment_status === 'refunded'
        ? 'refunded'
        : data.creditDecision === 'approved'
          ? 'credit_approved'
          : data.creditDecision === 'rejected'
            ? 'credit_rejected'
            : row.payment_method === 'online'
              ? 'awaiting_payment'
              : 'pending_review',
    paymentMethod: row.payment_method === 'receipt' ? 'transfer' : row.payment_method,
    shippingAddress: row.shipping_address,
    carrier: row.carrier ?? data.carrier,
    trackingNumber: row.tracking_number ?? data.trackingNumber,
    trackingCode: row.tracking_number ?? data.trackingCode,
    createdAt: row.created_at,
  };
}

export async function adoptedOrders(client: SqlClient, authId?: string) {
  const rows = (await client.query(
    `select * from public.orders ${authId ? 'where user_id=$1' : ''} order by created_at desc`,
    authId ? [authId] : [],
  )).rows;
  return rows.map(orderDto);
}

/** Creates an order from either the current catalogue price or an immutable, customer-approved CRM quote. */
export async function createAdoptedOrder(client: SqlClient, profile: Row, input: Row) {
  const authId = profile.authUserId;
  if (!authId) throw invalid('حساب باید به Supabase Auth متصل باشد.', 403);

  const key = String(input.requestKey || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))
    throw invalid('شناسه درخواست معتبر نیست.');

  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 200)
    throw invalid('سبد خرید معتبر نیست.');
  const items = input.items
    .map((item: Row) => ({ code: String(item.code || '').trim(), quantity: Number(item.quantity) }))
    .sort((left: Row, right: Row) => left.code.localeCompare(right.code));
  if (
    items.some((item: Row) => !item.code || !Number.isSafeInteger(item.quantity) || item.quantity < 1) ||
    new Set(items.map((item: Row) => item.code)).size !== items.length
  ) throw invalid('تعداد کالا معتبر نیست.');

  if (!['online', 'transfer', 'credit'].includes(input.paymentMethod))
    throw invalid('روش پرداخت معتبر نیست.');

  const quoteId = typeof input.quoteId === 'string' ? input.quoteId.trim() : '';
  const receiptNumber = String(input.receiptNumber || '').trim().slice(0, 120);
  const shipping: Row = {
    freight: { name: 'باربری صنعتی (پس‌کرایه به مقصد)', cost: 0 },
    tipax: { name: 'تیپاکس اکسپرس (درب به درب)', cost: 85000 },
    post: { name: 'پست پیشتاز سفارشی', cost: 55000 },
  };
  const method = shipping[input.shippingId];
  if (!method) throw invalid('روش ارسال معتبر نیست.');
  if (input.paymentMethod === 'transfer' && !receiptNumber)
    throw invalid('برای ثبت حواله، شماره پیگیری یا ارجاع فیش واریز را وارد کنید.');

  const delivery = readOrderDelivery(input);
  const digest = crypto.createHash('sha256')
    .update(JSON.stringify({ quoteId: quoteId || null, items, addressId: input.addressId, shippingId: input.shippingId, paymentMethod: input.paymentMethod, receiptNumber: receiptNumber || null, bankName: String(input.bankName || '').trim() || null, ...delivery }))
    .digest('hex');

  await client.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['checkout:' + authId]);
  const old = (await client.query(
    'select * from public.checkout_requests where user_id=$1 and request_key=$2',
    [authId, key],
  )).rows[0];
  if (old) {
    if (old.request_sha256 !== digest)
      throw invalid('این درخواست قبلاً با اطلاعات دیگری ثبت شده است.', 409);
    const previous = (await client.query(
      'select * from public.orders where id=$1 and user_id=$2',
      [old.order_id, authId],
    )).rows[0];
    if (!previous) throw invalid('سفارش قبلی این درخواست پیدا نشد.', 409);
    return orderDto(previous);
  }

  assertDeliveryDateNotPast(delivery);
  const owner = (await client.query(
    "select * from public.user_profiles where id=$1 and status='active'",
    [authId],
  )).rows[0];
  if (!owner)
    throw invalid('پرونده کاربری فعال پیدا نشد.', 403);
  if (!quoteId && (!owner.can_view_prices || !owner.can_view_stock))
    throw invalid('قیمت و موجودی برای این حساب فعال نیست.', 403);

  const address = (await client.query(
    'select * from public.user_addresses where user_id=$1 and (legacy_id=$2 or id::text=$2) and active',
    [authId, String(input.addressId)],
  )).rows[0];
  if (!address) throw invalid('نشانی معتبر و متعلق به حساب شما انتخاب کنید.');

  await client.query("select set_config('request.jwt.claim.sub',$1,true)", [authId]);

  let quote: Row | null = null;
  let quoteItems: Row[] = [];
  let taxEnabled = false;
  let taxPercent = 0;
  let taxAmount = 0;
  let paymentTerms = '';
  let sellerInfo: Row = {};
  let allowedPaymentMethods = ['transfer'];
  if (quoteId) {
    const quoteRow = (await client.query(
      'select status,raw_payload from public.price_inquiries where id=$1 for update',
      [quoteId],
    )).rows[0];
    quote = quoteRow?.raw_payload || null;
    // The official Sepidar basket must not fall through to the older local-price
    // checkout before CRM shipping and verified payment handling are implemented.
    if (!quote || String(quote.customerId || '') !== String(profile.id))
      throw invalid('پیش‌فاکتور متعلق به حساب شما پیدا نشد.', 404);
    if (quote.sepidarDocument) throw invalid('ثبت نهایی سفارش سپیدار تا تکمیل پرداخت و تعرفه حمل تأییدشده فعال نیست.', 409);
    if (quoteRow.status !== 'approved' || quote.status !== 'approved' || quote.customerDecision !== 'accepted')
      throw invalid('ابتدا باید همین پیش‌فاکتور را در پنل مشتری تأیید کنید.', 409);
    if (quote.convertedOrderId || quote.status === 'converted_to_order')
      throw invalid('این پیش‌فاکتور قبلاً به سفارش تبدیل شده است.', 409);
    const validUntil = quote.priceValidityDate ? Date.parse(String(quote.priceValidityDate)) : NaN;
    if (!Number.isFinite(validUntil) || validUntil <= Date.now())
      throw invalid('اعتبار پیش‌فاکتور پایان یافته است. برای دریافت قیمت جدید با فروش تماس بگیرید.', 409);

    quoteItems = Array.isArray(quote.items) ? quote.items : [];
    if (!quoteItems.length) throw invalid('اقلام پیش‌فاکتور قابل بازیابی نیستند.', 409);
    const sortByCode = (left: Row, right: Row) => String(left.code).localeCompare(String(right.code));
    const expectedItems = quoteItems
      .map((item: Row) => ({ code: String(item.productCode || '').trim(), quantity: Number(item.quantity) }))
      .sort(sortByCode);
    const submittedItems = items
      .map((item: Row) => ({ code: String(item.code || '').trim(), quantity: Number(item.quantity) }))
      .sort(sortByCode);
    if (
      expectedItems.length !== submittedItems.length ||
      expectedItems.some((item: Row, index: number) => item.code !== submittedItems[index].code || item.quantity !== submittedItems[index].quantity)
    ) throw invalid('اقلام سبد خرید با پیش‌فاکتور تأییدشده یکسان نیستند.', 409);

    allowedPaymentMethods = (Array.isArray(quote.paymentMethods) && quote.paymentMethods.length
      ? quote.paymentMethods.map(String)
      : ['transfer']).filter((method: string) => ['transfer', 'credit'].includes(method));
    if (!allowedPaymentMethods.length || !allowedPaymentMethods.includes(input.paymentMethod))
      throw invalid('روش پرداخت انتخاب‌شده در شرایط این پیش‌فاکتور مجاز نیست.', 403);
    taxEnabled = quote.taxEnabled === true;
    taxPercent = taxEnabled ? Number(quote.taxPercent ?? 10) : 0;
    if (!Number.isFinite(taxPercent) || taxPercent < 0 || taxPercent > 100)
      throw invalid('نرخ مالیات ذخیره‌شده در پیش‌فاکتور معتبر نیست.', 409);
    paymentTerms = String(quote.paymentTerms || '');
    sellerInfo = quote.sellerInfo && typeof quote.sellerInfo === 'object' ? quote.sellerInfo : {};
  }

  const orderItems: Row[] = [];
  let canReserveAllStock = true;
  for (const item of items) {
    const row = (await client.query(
      `select v.*,f.name as family_name,f.brand as family_brand,
              c.currency,c.stock,c.stock_reserved,c.stock_known,c.inquiry_only,
              app_private.current_variant_price(v.code) as amount
         from public.catalog_variants v
         join public.catalog_families f on f.code=v.family_code
         join public.variant_commercial_specs c on c.variant_code=v.code
        where v.code=$1 and v.active and f.is_active and not f.is_deleted
        for update of c`,
      [item.code],
    )).rows[0];
    if (!row) throw invalid(`کالای ${item.code} دیگر در کاتالوگ فعال نیست.`, 409);

    let unitPrice: number;
    let originalUnitPrice: number | undefined;
    let discountPercent = 0;
    if (quote) {
      const quoteLine = quoteItems.find((line: Row) => String(line.productCode) === item.code);
      unitPrice = Number(quoteLine?.suggestedPrice ?? quoteLine?.unitPriceToman);
      originalUnitPrice = Number(quoteLine?.unitPriceToman ?? unitPrice);
      discountPercent = Number(quoteLine?.discountPercent || 0);
      if (!Number.isSafeInteger(unitPrice) || unitPrice < 0 || !Number.isSafeInteger(originalUnitPrice) || originalUnitPrice < unitPrice)
        throw invalid(`قیمت قطعی کالای ${item.code} در پیش‌فاکتور معتبر نیست.`, 409);
      if (row.stock_known === true) {
        if (Number(row.stock) - Number(row.stock_reserved) < item.quantity)
          throw invalid(`موجودی کالای ${item.code} برای تعداد پیش‌فاکتور کافی نیست.`, 409);
      } else {
        canReserveAllStock = false;
      }
    } else {
      if (!row.stock_known || row.inquiry_only || Number(row.stock) - Number(row.stock_reserved) < item.quantity || !(Number(row.amount) > 0))
        throw invalid(`کالای ${item.code} نیاز به استعلام قیمت یا موجودی دارد.`, 409);
      unitPrice = toman(row.amount, row.currency);
      originalUnitPrice = unitPrice;
    }

    orderItems.push({
      productCode: item.code,
      productName: row.name || row.family_name,
      brand: row.brand || row.family_brand,
      unit: row.unit,
      quantity: item.quantity,
      unitPrice,
      originalUnitPrice,
      discountPercent,
      totalPrice: unitPrice * item.quantity,
      priceLayerUsed: quote ? 'crm_quote' : 'retail',
      quoteId: quoteId || undefined,
      image: row.images?.[0] || '',
    });
  }

  const subtotal = orderItems.reduce((sum, item) => sum + Number(item.totalPrice), 0);
  if (!Number.isSafeInteger(subtotal) || subtotal < 0 || (!quote && subtotal <= 0))
    throw invalid('مبلغ سفارش معتبر نیست.');
  if (quote) {
    if (Number(quote.subtotalAmount ?? subtotal) !== subtotal)
      throw invalid('مبلغ اقلام با نسخه پیش‌فاکتور مطابقت ندارد.', 409);
    taxAmount = taxEnabled ? Math.round(subtotal * taxPercent / 100) : 0;
    const quotedTotal = Number(quote.answeredPrice);
    if (!Number.isSafeInteger(quotedTotal) || quotedTotal !== subtotal + taxAmount)
      throw invalid('مبلغ نهایی با نسخه پیش‌فاکتور مطابقت ندارد.', 409);
  }
  const discountAmount = orderItems.reduce(
    (sum, item) => sum + Math.max(0, Number(item.originalUnitPrice || item.unitPrice) - Number(item.unitPrice)) * Number(item.quantity),
    0,
  );
  const finalAmount = subtotal + taxAmount + Number(method.cost);
  if (!Number.isSafeInteger(finalAmount) || finalAmount <= 0)
    throw invalid('مبلغ نهایی سفارش معتبر نیست.');

  const id = crypto.randomUUID();
  const orderNumber = 'SP-' + id.slice(0, 8).toUpperCase();
  const paymentAttemptId = input.paymentMethod === 'transfer' ? crypto.randomUUID() : null;
  const metadata = {
    ...delivery,
    orderNumber,
    customerId: profile.id,
    role: profile.role,
    quoteId: quoteId || null,
    quoteNumber: quote?.quoteExternalReference || quote?.inquiryNumber || quoteId || null,
    quoteValidityDate: quote?.priceValidityDate || null,
    taxEnabled,
    taxPercent,
    taxAmount,
    paymentTerms,
    allowedPaymentMethods,
    sellerInfo,
    stockReservation: canReserveAllStock ? 'reserved' : 'manual_confirmation_required',
    paymentAttemptId,
    creditReservationId: null,
    customerReceiptNumber: receiptNumber || null,
    customerBankName: String(input.bankName || '').trim().slice(0, 100),
    shippingMethod: method.name,
    recipientName: address.recipient_name,
    recipientPhone: address.recipient_phone,
    timeline: [{
      status: 'registered',
      label: 'ثبت سفارش',
      description: quote
        ? 'سفارش بر اساس پیش‌فاکتور تأییدشده ثبت شد و در انتظار تکمیل شرایط پرداخت است.'
        : 'در انتظار تأیید و پرداخت',
      completed: true,
      current: true,
    }],
  };

  await client.query(
    `insert into public.orders(
       id,user_id,customer_name,company,phone,total_amount,discount_amount,tax_amount,
       final_amount,shipping_amount,currency,payment_method,payment_status,
       shipping_address,items_json,metadata
     ) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'IRT',$11,$12,$13,$14,$15)`,
    [
      id,
      authId,
      owner.full_name,
      owner.company_name,
      owner.phone || '',
      subtotal,
      discountAmount,
      taxAmount,
      finalAmount,
      method.cost,
      input.paymentMethod === 'transfer' ? 'receipt' : input.paymentMethod,
      input.paymentMethod === 'online' ? 'pending_review' : 'pending_review',
      `${address.province}، ${address.city}، ${address.full_address}`,
      JSON.stringify(orderItems),
      JSON.stringify(metadata),
    ],
  );
  for (const item of orderItems) {
    await client.query(
      'insert into public.order_items(order_id,product_code,product_name,quantity,unit_price,total_price) values($1,$2,$3,$4,$5,$6)',
      [id, item.productCode, item.productName, item.quantity, item.unitPrice, item.totalPrice],
    );
  }
  if (canReserveAllStock) {
    const reservationExpiry = quote ? '24 hours' : '30 minutes';
    await client.query(`select app_private.reserve_order_stock($1,now()+interval '${reservationExpiry}')`, [id]);
  }
  if (paymentAttemptId) {
    await client.query(
      'insert into public.payment_attempts(id,user_id,order_id,provider,amount,currency,request_key,evidence) values($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',
      [paymentAttemptId, authId, id, 'manual_transfer', finalAmount, 'IRT', crypto.randomUUID(), JSON.stringify({
        customerReceiptNumber: receiptNumber || null,
        customerBankName: String(input.bankName || '').trim().slice(0, 100),
      })],
    );
  }
  if (input.paymentMethod === 'credit') {
    const creditExpiry = quote ? '24 hours' : '30 minutes';
    const hold = await client.query(
      `select app_private.hold_order_credit($1,$2,now()+interval '${creditExpiry}') as id`,
      [authId, id],
    );
    await client.query(
      'update public.orders set metadata=metadata || $2::jsonb where id=$1',
      [id, JSON.stringify({ creditReservationId: hold.rows[0]?.id || null })],
    );
  }

  await client.query(
    'insert into public.checkout_requests(user_id,request_key,order_id,request_sha256) values($1,$2,$3,$4)',
    [authId, key, id, digest],
  );
  await client.query(
    "insert into app_private.document_versions(namespace,scope_id,version,value_kind) values('atlas_admin_orders_v1','global',1,'array') on conflict(namespace,scope_id) do update set version=document_versions.version+1,updated_at=now()",
  );
  if (quoteId) {
    await client.query(
      `update public.price_inquiries
          set status='converted_to_order',
              raw_payload=raw_payload || $2::jsonb,
              updated_at=now()
        where id=$1`,
      [quoteId, JSON.stringify({ status: 'converted_to_order', convertedOrderId: id, convertedAt: new Date().toISOString() })],
    );
    await client.query(
      "update app_private.document_versions set version=version+1,updated_at=now() where namespace='atlas_admin_inquiries_v1' and scope_id='global'",
    );
  }
  await client.query('update app_private.portal_version set revision=revision+1 where singleton=true');
  return orderDto((await client.query('select * from public.orders where id=$1', [id])).rows[0]);
}
