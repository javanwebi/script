import { Router } from 'express';
import crypto from 'crypto';
import {
  addDaysToDate,
  appendCustomerEventInDb,
  appendSecurityAuditLogInDb,
  ContactRecord,
  convertCurrencyAmount,
  crmRepo,
  DealRecord,
  formatJalaliDate,
  formatPersianDateTime,
  OrderItemRecord,
  OrderRecord,
  PaymentAllocationLeg,
  ProformaRecord,
  ProformaVersionRecord,
  SalesChannelType,
  UnifiedInquiryRecord,
} from '../db.ts';
import {
  checkCommercialAuthority,
  filterRecordsByDataScope,
  hasStaffPermission,
  requirePermission,
  requireStaffAuth,
} from '../auth.ts';
import { normalizeDigits } from '../security.ts';

export function createOperationsRouter(): Router {
  const router = Router();
  const sepidarDocumentsReadOnly = (_req: any, res: any) => res.status(405).json({
    ok: false,
    code: 'SEPIDAR_DOCUMENT_READ_ONLY',
    error: 'پیش‌فاکتور و فاکتور رسمی فقط در سپیدار ایجاد و اصلاح می‌شوند؛ CRM فقط نسخه خواندنی و پیگیری عملیاتی را نگهداری می‌کند.',
  });


  // ==================== 1. UNIFIED INQUIRIES INBOX ====================
  router.get('/api/crm/inquiries', requireStaffAuth, requirePermission('inquiries', 'view'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const scoped = filterRecordsByDataScope(ctx, db.inquiries, db);
    res.json({ ok: true, data: scoped });
  });

  router.post('/api/crm/inquiries', requireStaffAuth, requirePermission('inquiries', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const {
      channel = 'in_person',
      contactId,
      customerName,
      companyName,
      phone,
      assignedUserId,
      assignedExpert,
      priority = 'normal',
      items = [],
      notes = '',
      slaHours = 4,
      externalId,
      dedupeKey,
    } = req.body || {};

    if (!customerName && !contactId) {
      return res.status(400).json({ ok: false, error: 'انتخاب مشتری یا وارد کردن نام مشتری الزامی است.' });
    }

    const db = crmRepo.read();
    const effectiveDedupe = dedupeKey || (externalId ? `ext:${channel}:${externalId}` : undefined);
    if (effectiveDedupe) {
      const existing = db.inquiries.find((inq) => inq.dedupeKey === effectiveDedupe);
      if (existing) {
        return res.json({ ok: true, deduplicated: true, data: existing });
      }
    }

    const contact = contactId ? db.contacts.find((c) => c.id === contactId) : undefined;
    const now = new Date().toISOString();
    const slaDeadlineAt = new Date(Date.now() + Math.max(1, Number(slaHours) || 4) * 3600_000).toISOString();
    const requestItems = (Array.isArray(items) ? items : []).map((item: any) => ({
      ...item,
      unitPrice: 0,
      discountPercent: 0,
      totalPrice: 0,
      priceSource: 'sepidar' as const,
    }));
    const seq = db.inquiries.length + 1001;

    const inquiry: UnifiedInquiryRecord = {
      id: `inq-${crypto.randomUUID()}`,
      code: `INQ-${seq}`,
      sourceSystem: channel === 'website_sanatpish' ? 'sanatpish' : channel === 'forza' ? 'forza' : 'crm',
      externalId: externalId ? String(externalId) : undefined,
      dedupeKey: effectiveDedupe,
      channel: channel as SalesChannelType,
      contactId: contact?.id,
      customerName: String(customerName || contact?.name || 'مشتری جدید').trim(),
      companyName: String(companyName || contact?.companyName || '').trim() || undefined,
      phone: normalizeDigits(String(phone || contact?.mobile || contact?.phone || '')),
      assignedUserId: assignedUserId || ctx.user.id,
      assignedExpert: String(assignedExpert || ctx.user.fullName).trim(),
      priority,
      status: 'new',
      items: requestItems,
      notes: String(notes || '').trim(),
      slaDeadlineAt,
      history: [
        {
          id: `hist-${crypto.randomUUID()}`,
          action: 'ثبت درخواست در صندوق ورودی یکپارچه',
          actor: ctx.user.fullName,
          timestamp: formatPersianDateTime(),
          note: `کانال ورودی: ${channel}`,
        },
      ],
      createdBy: ctx.user.fullName,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };

    crmRepo.update((d) => {
      d.inquiries.unshift(inquiry);
      if (contact) {
        appendCustomerEventInDb(d, {
          contactId: contact.id,
          eventType: 'inquiry',
          title: `ثبت درخواست ${inquiry.code} (${channel})`,
          details: inquiry.notes || `${inquiry.items.length} قلم کالا`,
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
        });
      }
    });

    res.status(201).json({ ok: true, data: inquiry });
  });

  router.patch('/api/crm/inquiries/:id', requireStaffAuth, requirePermission('inquiries', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.inquiries.find((i) => i.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'درخواست یافت نشد.' });

    let updated!: UnifiedInquiryRecord;
    crmRepo.update((d) => {
      const inq = d.inquiries.find((i) => i.id === req.params.id)!;
      const patch = req.body || {};
      if (patch.status !== undefined) inq.status = patch.status;
      if (patch.priority !== undefined) inq.priority = patch.priority;
      if (patch.assignedExpert !== undefined) inq.assignedExpert = String(patch.assignedExpert);
      if (patch.assignedUserId !== undefined) inq.assignedUserId = String(patch.assignedUserId);
      if (patch.notes !== undefined) inq.notes = String(patch.notes);
      if (Array.isArray(patch.items)) {
        inq.items = patch.items.map((item: any) => ({ ...item, unitPrice: 0, discountPercent: 0, totalPrice: 0, priceSource: 'sepidar' as const }));
      }
      inq.updatedAt = new Date().toISOString();
      inq.revision = (inq.revision || 1) + 1;
      inq.history.unshift({
        id: `hist-${crypto.randomUUID()}`,
        action: `بروزرسانی وضعیت درخواست (${inq.status})`,
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
        note: patch.historyNote ? String(patch.historyNote) : undefined,
      });
      updated = inq;
    });

    res.json({ ok: true, data: updated });
  });

  // Convert an inquiry into a CRM sales opportunity only. The official
  // proforma and its amounts are created in Sepidar and later read into CRM.
  router.post('/api/crm/inquiries/:id/convert', requireStaffAuth, requirePermission('deals', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.inquiries.find((item) => item.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'درخواست یافت نشد.' });
    if (target.dealId) {
      const existingDeal = db.deals.find((item) => item.id === target.dealId);
      return res.json({ ok: true, alreadyConverted: true, deal: existingDeal, inquiry: target, proformaCreated: false });
    }
    const now = new Date().toISOString();
    const pipeline = db.pipelines[0];
    const stage = pipeline?.stages.find((item) => /price|pricing|proforma/i.test(item.id + ' ' + item.title)) || pipeline?.stages[0];
    const code = db.deals.reduce((max, item) => Math.max(max, Number(item.code) || 0), 55) + 1;
    const productList = target.items.map((item) => ({
      id: item.id,
      code: item.sku,
      title: item.title,
      price: 0,
      quantity: item.quantity,
      unit: item.unit,
      finalPrice: 0,
    }));
    const deal: DealRecord = {
      id: 'deal-' + crypto.randomUUID(),
      code,
      title: 'درخواست ' + target.code + ' - ' + target.customerName,
      contactId: target.contactId,
      customerName: target.customerName,
      companyName: target.companyName,
      amount: 0,
      currency: db.systemSettings.defaultCurrency || 'TOMAN',
      stageId: stage?.id || 'pricing',
      stageName: stage?.title || 'دریافت پیش‌فاکتور از سپیدار',
      pipelineId: pipeline?.id || 'pipeline-site',
      pipelineName: pipeline?.name || 'کاریز فروش',
      status: 'Pending',
      source: target.channel === 'website_sanatpish' ? 'website_sanatpish' : 'manual',
      accountingSyncStatus: 'not_synced',
      hasWarning: true,
      warningReason: 'مبلغ، قیمت و موجودی تا دریافت اطلاعات رسمی سپیدار تعیین نمی‌شود.',
      createdAt: formatPersianDateTime(),
      updatedAt: now,
      phone: target.phone,
      owner: target.assignedExpert || ctx.user.fullName,
      creator: ctx.user.fullName,
      leadSource: target.channel,
      products: target.items.map((item) => item.title + ' (' + item.quantity + ' ' + item.unit + ')').join('، '),
      productList,
      notes: target.notes || '',
      nextActivityNote: 'پیگیری دریافت پیش‌فاکتور رسمی از سپیدار',
    };
    crmRepo.update((d) => {
      d.deals.unshift(deal);
      const inquiry = d.inquiries.find((item) => item.id === target.id)!;
      inquiry.dealId = deal.id;
      inquiry.status = 'pricing';
      inquiry.updatedAt = now;
      inquiry.revision = (inquiry.revision || 1) + 1;
      inquiry.history.unshift({
        id: 'hist-' + crypto.randomUUID(),
        action: 'تبدیل درخواست به فرصت فروش CRM؛ پیش‌فاکتور رسمی باید از سپیدار دریافت شود',
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
      });
      if (inquiry.contactId) appendCustomerEventInDb(d, {
        contactId: inquiry.contactId,
        eventType: 'inquiry',
        title: 'فرصت فروش ' + deal.code + '؛ در انتظار سند سپیدار',
        details: inquiry.code + ' · ' + inquiry.items.length + ' قلم',
        actor: ctx.user.fullName,
        sourceSystem: 'crm',
        relatedDealId: deal.id,
      });
    });
    res.status(201).json({ ok: true, deal, inquiry: crmRepo.read().inquiries.find((item) => item.id === target.id), proformaCreated: false, officialDocumentSource: 'sepidar' });
  });

  // ==================== 2. QUICK IN-PERSON SALE & UNIFIED ORDERS ====================
  router.post('/api/crm/quick-sale', requireStaffAuth, requirePermission('orders', 'create'), (_req, res) => res.status(405).json({
    ok: false,
    code: 'SEPIDAR_DOCUMENT_READ_ONLY',
    error: 'فروش قطعی، قیمت‌گذاری، موجودی و صدور اسناد رسمی باید در سپیدار انجام شود. CRM فقط فرصت فروش و پیگیری مشتری را مدیریت می‌کند.',
  }));

  // ==================== 3. ORDERS MANAGEMENT ====================
  router.get('/api/crm/orders', requireStaffAuth, requirePermission('orders', 'view'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    res.json({ ok: true, data: filterRecordsByDataScope(ctx, db.orders, db) });
  });

  router.post('/api/crm/orders/from-proforma/:proformaId', requireStaffAuth, requirePermission('orders', 'create'), (_req, res) => res.status(405).json({
    ok: false,
    code: 'SEPIDAR_ORDER_READ_ONLY',
    error: 'سفارش و سند رسمی از سپیدار دریافت می‌شود؛ CRM مجاز به ایجاد سفارش حسابداری نیست.',
  }));

  router.patch('/api/crm/orders/:id', requireStaffAuth, requirePermission('orders', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.orders.find((o) => o.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'سفارش یافت نشد.' });

    // Lock price/quantity unless user has explicit approve permission
    if (
      target.priceLocked &&
      (req.body?.items !== undefined || req.body?.payableAmount !== undefined) &&
      !ctx.isSuperAdmin &&
      !hasStaffPermission(ctx, 'orders', 'approve')
    ) {
      return res.status(403).json({
        ok: false,
        code: 'ORDER_PRICE_LOCKED',
        error: 'قیمت و تعداد سفارش قطعی قفل است و تغییر آن نیازمند مجوز مدیریتی است.',
      });
    }

    let updated!: OrderRecord;
    crmRepo.update((d) => {
      const o = d.orders.find((item) => item.id === req.params.id)!;
      const patch = req.body || {};
      if (patch.agreedDeliveryDate !== undefined) o.agreedDeliveryDate = patch.agreedDeliveryDate;
      if (patch.requestedDeliveryDate !== undefined) o.requestedDeliveryDate = patch.requestedDeliveryDate;
      if (patch.deliveryAddress !== undefined) o.deliveryAddress = String(patch.deliveryAddress);
      if (patch.recipientName !== undefined) o.recipientName = String(patch.recipientName);
      if (patch.recipientPhone !== undefined) o.recipientPhone = String(patch.recipientPhone);
      if (patch.supplyStatus !== undefined) o.supplyStatus = patch.supplyStatus;
      if (patch.shippingStatus !== undefined) o.shippingStatus = patch.shippingStatus;
      if (patch.status !== undefined) o.status = patch.status;
      if (patch.notes !== undefined) o.notes = String(patch.notes);
      o.updatedAt = new Date().toISOString();
      o.revision = (o.revision || 1) + 1;
      o.history.unshift({
        id: `ohist-${crypto.randomUUID()}`,
        action: `بروزرسانی سفارش (${o.status} / تامین: ${o.supplyStatus} / ارسال: ${o.shippingStatus})`,
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
      });
      updated = o;
    });

    res.json({ ok: true, data: updated });
  });

  // ==================== 4. PROFORMA VERSIONING, EXPIRY & CURRENCY CONVERSION ====================
  router.get('/api/crm/proformas/:id/versions', requireStaffAuth, requirePermission('proformas', 'view'), (req, res) => {
    const db = crmRepo.read();
    const versions = db.proformaVersions.filter((v) => v.proformaId === req.params.id);
    res.json({ ok: true, data: versions });
  });

  router.post('/api/crm/proformas/:id/revision', requireStaffAuth, requirePermission('proformas', 'edit'), sepidarDocumentsReadOnly);

  // Explicitly expire a proforma (or sweep expired proformas)
  router.post('/api/crm/proformas/:id/expire', requireStaffAuth, requirePermission('proformas', 'edit'), sepidarDocumentsReadOnly);

  // Convert currency between TOMAN and IRR safely using documented rounding policy
  router.post('/api/crm/proformas/:id/convert-currency', requireStaffAuth, requirePermission('proformas', 'edit'), sepidarDocumentsReadOnly);

  return router;
}
