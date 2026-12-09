import { Router } from 'express';
import crypto from 'crypto';
import {
  addDaysToDate,
  appendCustomerEventInDb,
  appendSecurityAuditLogInDb,
  computeProformaFinancials,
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
    const calc = computeProformaFinancials({ items, taxEnabled: false, taxPercent: 0 });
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
      items: calc.items,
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
        inq.items = computeProformaFinancials({ items: patch.items, taxEnabled: false }).items;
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

  router.post('/api/crm/proformas/:id/revision', requireStaffAuth, requirePermission('proformas', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const pf = db.proformas.find((p) => p.id === req.params.id);
    if (!pf) return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });

    if (pf.status === 'final_invoice_issued') {
      return res.status(400).json({ ok: false, error: 'پس از صدور فاکتور نهایی امکان ایجاد نسخه اصلاحی روی پیش‌فاکتور وجود ندارد.' });
    }

    const now = new Date().toISOString();
    const changeReason = String(req.body?.reason || 'ایجاد نسخه اصلاحی و بررسی مجدد قیمت/شرایط').trim();
    const prevVersionsCount = db.proformaVersions.filter((v) => v.proformaId === pf.id).length;

    let snapshot!: ProformaVersionRecord;
    let updatedPf!: ProformaRecord;

    crmRepo.update((d) => {
      const target = d.proformas.find((p) => p.id === pf.id)!;
      snapshot = {
        id: `pfv-${crypto.randomUUID()}`,
        proformaId: target.id,
        versionNumber: prevVersionsCount + 1,
        proformaSerial: target.proformaSerial,
        statusAtSnapshot: target.status,
        currency: target.currency,
        items: JSON.parse(JSON.stringify(target.items)),
        subtotal: target.subtotal,
        additions: target.additions,
        discount: target.discount,
        taxEnabled: target.taxEnabled,
        taxPercent: target.taxPercent,
        taxAmount: target.taxAmount,
        payableAmount: target.payableAmount,
        notes: target.notes,
        changeReason,
        createdBy: ctx.user.fullName,
        createdAt: now,
      };
      d.proformaVersions.unshift(snapshot);

      // Re-open proforma as draft so re-approval is mandatory after revision
      target.status = 'proforma_draft';
      target.externalRevision = (target.externalRevision || 1) + 1;
      target.approvedAt = undefined;
      target.updatedAt = now;
      target.timeline.unshift({
        id: `ptl-${crypto.randomUUID()}`,
        action: `ذخیره نسخه v${snapshot.versionNumber} و بازگشایی برای اصلاح`,
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
        details: changeReason,
      });
      updatedPf = target;
    });

    res.status(201).json({ ok: true, version: snapshot, proforma: updatedPf });
  });

  // Explicitly expire a proforma (or sweep expired proformas)
  router.post('/api/crm/proformas/:id/expire', requireStaffAuth, requirePermission('proformas', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const pf = db.proformas.find((p) => p.id === req.params.id);
    if (!pf) return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });
    if (pf.status === 'final_invoice_issued' || pf.status === 'payment_completed') {
      return res.status(400).json({ ok: false, error: 'پیش‌فاکتور تسویه‌شده یا فاکتور‌شده قابل انقضا نیست.' });
    }
    let updated!: ProformaRecord;
    crmRepo.update((d) => {
      const target = d.proformas.find((p) => p.id === pf.id)!;
      target.status = 'expired';
      target.updatedAt = new Date().toISOString();
      target.timeline.unshift({
        id: `ptl-${crypto.randomUUID()}`,
        action: 'انقضای اعتبار پیش‌فاکتور',
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
        details: req.body?.reason || 'پایان مهلت اعتبار قیدشده',
      });
      updated = target;
    });
    res.json({ ok: true, data: updated });
  });

  // Convert currency between TOMAN and IRR safely using documented rounding policy
  router.post('/api/crm/proformas/:id/convert-currency', requireStaffAuth, requirePermission('proformas', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const targetCurrency = req.body?.targetCurrency as 'TOMAN' | 'IRR';
    if (targetCurrency !== 'TOMAN' && targetCurrency !== 'IRR') {
      return res.status(400).json({ ok: false, error: 'واحد پول باید TOMAN یا IRR باشد.' });
    }
    const db = crmRepo.read();
    const pf = db.proformas.find((p) => p.id === req.params.id);
    if (!pf) return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });
    if (pf.status === 'customer_approved' || pf.status === 'payment_completed' || pf.status === 'final_invoice_issued') {
      return res.status(409).json({
        ok: false,
        code: 'PROFORMA_LOCKED',
        error: 'پیش‌فاکتور تاییدشده قفل است؛ برای تغییر واحد پول یا قیمت ابتدا نسخه اصلاحی ایجاد کنید.',
      });
    }
    if (pf.currency === targetCurrency) {
      return res.json({ ok: true, data: pf });
    }

    let updated!: ProformaRecord;
    crmRepo.update((d) => {
      const target = d.proformas.find((p) => p.id === pf.id)!;
      const from = target.currency;
      const convertedItems = target.items.map((it) => ({
        ...it,
        unitPrice: convertCurrencyAmount(it.unitPrice, from, targetCurrency),
      }));
      const calc = computeProformaFinancials({
        items: convertedItems,
        additions: convertCurrencyAmount(target.additions, from, targetCurrency),
        discount: convertCurrencyAmount(target.discount, from, targetCurrency),
        taxEnabled: target.taxEnabled,
        taxPercent: target.taxPercent,
      });
      Object.assign(target, calc, {
        currency: targetCurrency,
        updatedAt: new Date().toISOString(),
      });
      target.timeline.unshift({
        id: `ptl-${crypto.randomUUID()}`,
        action: `تبدیل واحد پول از ${from} به ${targetCurrency}`,
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
      });
      updated = target;
    });
    res.json({ ok: true, data: updated });
  });

  // ==================== 5. DUPLICATE CUSTOMER DETECTION & SAFE AUDITED MERGE ====================
  router.get('/api/crm/contacts/duplicates', requireStaffAuth, requirePermission('contacts', 'view'), (_req, res) => {
    const db = crmRepo.read();
    const groups: { reason: string; key: string; contacts: ContactRecord[] }[] = [];
    const byMobile = new Map<string, ContactRecord[]>();
    const byNatId = new Map<string, ContactRecord[]>();
    const byName = new Map<string, ContactRecord[]>();

    for (const c of db.contacts) {
      const mob = normalizeDigits(c.mobile || '').replace(/\D/g, '');
      if (mob.length >= 10) {
        const k = mob.slice(-10);
        byMobile.set(k, [...(byMobile.get(k) || []), c]);
      }
      const nat = normalizeDigits(c.nationalOrEconomicId || '').replace(/\D/g, '');
      if (nat.length >= 8) {
        byNatId.set(nat, [...(byNatId.get(nat) || []), c]);
      }
      const nm = c.name.trim().toLowerCase();
      if (nm.length >= 3) {
        byName.set(nm, [...(byName.get(nm) || []), c]);
      }
    }

    for (const [k, list] of byMobile) {
      if (list.length > 1) groups.push({ reason: 'شماره موبایل یکسان', key: `mobile:${k}`, contacts: list });
    }
    for (const [k, list] of byNatId) {
      if (list.length > 1) groups.push({ reason: 'شناسه ملی / اقتصادی یکسان', key: `nat:${k}`, contacts: list });
    }
    for (const [k, list] of byName) {
      if (list.length > 1) groups.push({ reason: 'نام مشتری یکسان', key: `name:${k}`, contacts: list });
    }

    res.json({ ok: true, data: groups });
  });

  router.post('/api/crm/contacts/merge', requireStaffAuth, requirePermission('contacts', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const { primaryId, duplicateId, reason } = req.body || {};
    if (!primaryId || !duplicateId || primaryId === duplicateId) {
      return res.status(400).json({ ok: false, error: 'شناسه پرونده اصلی و پرونده تکراری باید متفاوت و معتبر باشند.' });
    }

    const db = crmRepo.read();
    const primary = db.contacts.find((c) => c.id === primaryId);
    const duplicate = db.contacts.find((c) => c.id === duplicateId);
    if (!primary || !duplicate) {
      return res.status(404).json({ ok: false, error: 'یکی از دو پرونده مشتری یافت نشد.' });
    }

    let mergeLog: any;
    crmRepo.update((d) => {
      const p = d.contacts.find((c) => c.id === primaryId)!;
      const dup = d.contacts.find((c) => c.id === duplicateId)!;

      // Preserve external identifiers and fill missing fields without erasing primary data
      if (!p.externalId && dup.externalId) p.externalId = dup.externalId;
      if (!p.accountingCode && dup.accountingCode) p.accountingCode = dup.accountingCode;
      if (!p.nationalOrEconomicId && dup.nationalOrEconomicId) p.nationalOrEconomicId = dup.nationalOrEconomicId;
      if (!p.mobile && dup.mobile) p.mobile = dup.mobile;
      if (!p.phone && dup.phone) p.phone = dup.phone;
      if (!p.email && dup.email) p.email = dup.email;
      if (!p.address && dup.address) p.address = dup.address;
      if (!p.companyName && dup.companyName) p.companyName = dup.companyName;
      if (!p.portalAccount?.enabled && dup.portalAccount?.enabled) {
        p.portalAccount = dup.portalAccount;
      }

      const transferred = { deals: 0, proformas: 0, orders: 0, invoices: 0, events: 0 };
      for (const deal of d.deals) {
        if (deal.contactId === dup.id) { deal.contactId = p.id; transferred.deals++; }
      }
      for (const pf of d.proformas) {
        if (pf.contactId === dup.id) { pf.contactId = p.id; transferred.proformas++; }
      }
      for (const ord of d.orders) {
        if (ord.contactId === dup.id) { ord.contactId = p.id; transferred.orders++; }
      }
      for (const inv of d.finalInvoices) {
        if (inv.contactId === dup.id) { inv.contactId = p.id; transferred.invoices++; }
      }
      for (const ev of d.customerEvents) {
        if (ev.contactId === dup.id) { ev.contactId = p.id; transferred.events++; }
      }
      for (const inq of d.inquiries) {
        if (inq.contactId === dup.id) inq.contactId = p.id;
      }
      for (const act of d.activities) {
        if (act.contactId === dup.id) act.contactId = p.id;
      }
      for (const fac of d.factories) {
        if (fac.contactId === dup.id) fac.contactId = p.id;
      }

      // Remove duplicate contact after transferring all linked records
      d.contacts = d.contacts.filter((c) => c.id !== dup.id);
      p.updatedAt = new Date().toISOString();

      mergeLog = {
        id: `mrg-${crypto.randomUUID()}`,
        primaryContactId: p.id,
        mergedContactId: dup.id,
        mergedContactName: dup.name,
        transferredCounts: transferred,
        mergedBy: ctx.user.fullName,
        reason: reason ? String(reason).trim() : 'ادغام تاییدشده مشتری تکراری',
        createdAt: new Date().toISOString(),
      };
      d.customerMergeLogs.unshift(mergeLog);

      appendCustomerEventInDb(d, {
        contactId: p.id,
        eventType: 'correspondence',
        title: `ادغام پرونده «${dup.name}» در این پرونده`,
        details: `سوابق منتقل‌شده: ${transferred.deals} معامله، ${transferred.proformas} پیش‌فاکتور، ${transferred.orders} سفارش، ${transferred.events} رویداد`,
        actor: ctx.user.fullName,
        sourceSystem: 'crm',
      });

      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'customer_merged',
        module: 'contacts',
        entityId: p.id,
        status: 'success',
        details: `ادغام ${dup.id} (${dup.name}) در ${p.id} (${p.name})`,
      });
    });

    res.json({ ok: true, data: mergeLog });
  });

  // Customer multiple addresses & related persons
  router.post('/api/crm/contacts/:id/addresses', requireStaffAuth, requirePermission('contacts', 'edit'), (req, res) => {
    const { label, city, address, postalCode, locationCoords, recipientName, recipientPhone, isDefault } = req.body || {};
    if (!address || !String(address).trim()) {
      return res.status(400).json({ ok: false, error: 'آدرس الزامی است.' });
    }
    const item = {
      id: `addr-${crypto.randomUUID()}`,
      contactId: req.params.id,
      label: String(label || 'آدرس اصلی').trim(),
      city: city ? String(city).trim() : undefined,
      address: String(address).trim(),
      postalCode: postalCode ? String(postalCode).trim() : undefined,
      locationCoords: locationCoords ? String(locationCoords).trim() : undefined,
      recipientName: recipientName ? String(recipientName).trim() : undefined,
      recipientPhone: recipientPhone ? normalizeDigits(String(recipientPhone)) : undefined,
      isDefault: Boolean(isDefault),
    };
    crmRepo.update((d) => {
      if (item.isDefault) {
        for (const a of d.customerAddresses) {
          if (a.contactId === req.params.id) a.isDefault = false;
        }
      }
      d.customerAddresses.unshift(item);
    });
    res.status(201).json({ ok: true, data: item });
  });

  router.post('/api/crm/contacts/:id/related-persons', requireStaffAuth, requirePermission('contacts', 'edit'), (req, res) => {
    const { fullName, roleTitle = 'buyer', roleLabel, mobile, email, note } = req.body || {};
    if (!fullName || !String(fullName).trim()) {
      return res.status(400).json({ ok: false, error: 'نام فرد مرتبط الزامی است.' });
    }
    const roleLabels: Record<string, string> = {
      buyer: 'مسئول خرید',
      technical: 'مسئول فنی',
      finance_manager: 'مدیر مالی',
      ceo: 'مدیرعامل',
      warehouse: 'مسئول انبار',
      other: 'سایر',
    };
    const item = {
      id: `rel-${crypto.randomUUID()}`,
      contactId: req.params.id,
      fullName: String(fullName).trim(),
      roleTitle,
      roleLabel: String(roleLabel || roleLabels[roleTitle] || 'فرد مرتبط'),
      mobile: mobile ? normalizeDigits(String(mobile)) : undefined,
      email: email ? String(email).trim() : undefined,
      note: note ? String(note).trim() : undefined,
    };
    crmRepo.update((d) => {
      d.customerRelatedPersons.unshift(item);
    });
    res.status(201).json({ ok: true, data: item });
  });

  return router;
}
