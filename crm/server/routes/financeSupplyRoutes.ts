import { Router } from 'express';
import crypto from 'crypto';
import {
  appendCustomerEventInDb,
  appendSecurityAuditLogInDb,
  ChequeInstallmentRecord,
  CreditReservationRecord,
  crmRepo,
  FinalInvoiceRecord,
  formatJalaliDate,
  formatPersianDateTime,
  PaymentAllocationLeg,
  PaymentRecord,
  ReturnRequestRecord,
  ShipmentRecord,
  SupplyRequestRecord,
} from '../db.ts';
import { hasStaffPermission, requirePermission, requireStaffAuth } from '../auth.ts';

export function createFinanceSupplyRouter(): Router {
  const router = Router();

  // ==================== 1. FINANCE: PAYMENTS, MIXED SPLITS, CHEQUES & CREDIT ====================
  router.get('/api/crm/finance/overview', requireStaffAuth, requirePermission('finance', 'view'), (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      source: 'sepidar',
      readOnly: true,
      configured: false,
      data: {
        payments: [],
        cheques: [],
        creditReservations: [],
        message: 'وضعیت مالی، پرداخت و اسناد رسمی فقط از سپیدار خوانده می‌شوند؛ تا اتصال API داده محلی نمایش داده نمی‌شود.',
      },
    });
  });

  router.post('/api/crm/finance/payments', requireStaffAuth, (_req, res) => res.status(405).json({
    ok: false, code: 'SEPIDAR_FINANCIAL_DATA_READ_ONLY',
    error: 'ثبت پرداخت در CRM غیرفعال است؛ پرداخت و وضعیت تسویه فقط از سپیدار خوانده می‌شود.',
  }));

  router.post('/api/crm/finance/payments/:id/verify', requireStaffAuth, (_req, res) => res.status(405).json({
    ok: false, code: 'SEPIDAR_FINANCIAL_DATA_READ_ONLY',
    error: 'تأیید پرداخت محلی غیرفعال است؛ وضعیت قطعی پرداخت از سپیدار دریافت می‌شود.',
  }));

  router.post('/api/crm/finance/cheques', requireStaffAuth, (_req, res) => res.status(405).json({
    ok: false, code: 'SEPIDAR_FINANCIAL_DATA_READ_ONLY',
    error: 'ثبت چک و اقساط در CRM غیرفعال است؛ اطلاعات چک و تسویه باید از سپیدار خوانده شود.',
  }));

  router.patch('/api/crm/finance/cheques/:id', requireStaffAuth, (_req, res) => res.status(405).json({
    ok: false, code: 'SEPIDAR_FINANCIAL_DATA_READ_ONLY',
    error: 'تغییر وضعیت چک و کسر از بدهی در CRM غیرفعال است؛ وضعیت رسمی از سپیدار خوانده می‌شود.',
  }));

  router.post('/api/crm/finance/credit-check', requireStaffAuth, (req, res) => {
    const { contactId, requestedAmount } = req.body || {};
    const contact = crmRepo.read().contacts.find((item) => item.id === contactId);
    if (!contact) return res.status(404).json({ ok: false, error: 'مشتری یافت نشد.' });
    if (contact.commercialDataStatus !== 'linked' || !contact.accountingCode) {
      return res.status(409).json({ ok: false, code: 'SEPIDAR_CUSTOMER_MAPPING_REQUIRED', error: 'ابتدا کد حساب دقیق مشتری را از سپیدار به پرونده CRM متصل کنید.' });
    }
    const creditLimit = Number(contact.paymentProfile?.creditLimit) || 0;
    const creditUsed = Number(contact.paymentProfile?.creditUsed) || 0;
    const currentDebt = Number(contact.currentDebt) || 0;
    const availableCredit = Math.max(0, creditLimit - Math.max(creditUsed, currentDebt));
    const amountNum = Math.max(0, Number(requestedAmount) || 0);
    const withinLimit = creditLimit > 0 && amountNum <= availableCredit;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      source: 'sepidar',
      readOnly: true,
      asOf: contact.commercialDataSyncedAt || null,
      data: {
        contactId: contact.id,
        customerName: contact.name,
        accountingCode: contact.accountingCode,
        creditLimit,
        creditUsed,
        currentDebt,
        availableCredit,
        requestedAmount: amountNum,
        withinLimit,
        requiresManualFinanceApproval: true,
        note: 'این فقط snapshot خوانده‌شده از سپیدار است؛ رزرو اعتبار و تأیید نهایی باید در سپیدار انجام شود.',
      },
    });
  });

  router.post('/api/crm/finance/credit-reservations', requireStaffAuth, (_req, res) => res.status(405).json({
    ok: false, code: 'SEPIDAR_CREDIT_RESERVATION_READ_ONLY',
    error: 'رزرو اعتبار در CRM غیرفعال است؛ سقف اعتبار و تعهدات فقط از سپیدار خوانده می‌شوند.',
  }));

  router.post('/api/crm/orders/:id/issue-final-invoice', requireStaffAuth, (_req, res) => res.status(405).json({
    ok: false, code: 'SEPIDAR_INVOICE_ISSUANCE_READ_ONLY',
    error: 'صدور فاکتور نهایی در CRM غیرفعال است؛ فاکتور رسمی فقط در سپیدار صادر و از آن خوانده می‌شود.',
  }));

  router.get('/api/crm/supply', requireStaffAuth, requirePermission('supply', 'view'), (_req, res) => {
    res.json({ ok: true, data: crmRepo.read().supplyRequests });
  });

  router.post('/api/crm/supply', requireStaffAuth, requirePermission('supply', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const { orderId, inquiryId, proformaId, sku, title, requestedQty, supplierName, responseNote } = req.body || {};
    if (!title && !sku) {
      return res.status(400).json({ ok: false, error: 'نام کالا یا کد SKU الزامی است.' });
    }
    const now = new Date().toISOString();
    let created!: SupplyRequestRecord;
    crmRepo.update((d) => {
      const seq = d.supplyRequests.length + 7001;
      created = {
        id: `sup-${crypto.randomUUID()}`,
        code: `SUP-${seq}`,
        orderId,
        inquiryId,
        proformaId,
        sku: String(sku || '').trim(),
        title: String(title || sku).trim(),
        requestedQty: Math.max(1, Number(requestedQty) || 1),
        status: 'needs_check',
        stockSource: 'crm_unverified',
        supplierName: supplierName ? String(supplierName).trim() : undefined,
        requestedBy: ctx.user.fullName,
        responseNote: responseNote ? String(responseNote).trim() : undefined,
        createdAt: now,
        updatedAt: now,
      };
      d.supplyRequests.unshift(created);
    });
    res.status(201).json({ ok: true, data: created });
  });

  router.patch('/api/crm/supply/:id', requireStaffAuth, requirePermission('supply', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    if (!db.supplyRequests.some((s) => s.id === req.params.id)) {
      return res.status(404).json({ ok: false, error: 'درخواست تامین یافت نشد.' });
    }
    const p = req.body || {};
    if (p.availableQty !== undefined || p.reservedQty !== undefined) {
      return res.status(405).json({ ok: false, code: 'SEPIDAR_STOCK_READ_ONLY', error: 'موجودی و مقدار رزروشده فقط از سپیدار خوانده می‌شود.' });
    }
    const now = new Date().toISOString();
    let updated!: SupplyRequestRecord;
    crmRepo.update((d) => {
      const item = d.supplyRequests.find((s) => s.id === req.params.id)!;
      if (p.status !== undefined) item.status = p.status;
      if (p.reservationExpiresAt !== undefined) item.reservationExpiresAt = String(p.reservationExpiresAt);
      if (p.expectedSupplyDate !== undefined) item.expectedSupplyDate = String(p.expectedSupplyDate);
      if (p.supplierName !== undefined) item.supplierName = String(p.supplierName);
      if (p.responseNote !== undefined) item.responseNote = String(p.responseNote);
      item.stockSource = 'crm_unverified';
      item.respondedBy = ctx.user.fullName;
      item.updatedAt = now;
      updated = item;

      // Sync shortage/ready status back to parent Order
      if (item.orderId) {
        const ord = d.orders.find((o) => o.id === item.orderId);
        if (ord) {
          const matchingLine = ord.items.find((li) => (item.sku && li.sku === item.sku) || li.title === item.title);
          if (matchingLine) {
            matchingLine.supplyStatus = item.status;
          }
          if (item.status === 'shortage' || item.status === 'out_of_stock' || item.status === 'needs_procurement') {
            ord.supplyStatus = 'shortage';
          } else if (item.status === 'procuring') {
            ord.supplyStatus = 'procuring';
          } else if (item.status === 'ready_for_delivery' || item.status === 'available' || item.status === 'reserved') {
            const allReady = ord.items.every((li) =>
              ['available', 'reserved', 'ready_for_delivery'].includes(li.supplyStatus)
            );
            ord.supplyStatus = allReady ? 'ready' : 'partial_ready';
          }
          ord.updatedAt = now;
        }
      }
    });
    res.json({ ok: true, data: updated });
  });

  // ==================== 3. SHIPPING & PARTIAL / FINAL DELIVERY ====================
  router.get('/api/crm/shipments', requireStaffAuth, requirePermission('shipping', 'view'), (_req, res) => {
    res.json({ ok: true, data: crmRepo.read().shipments });
  });

  router.post('/api/crm/shipments', requireStaffAuth, requirePermission('shipping', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const {
      orderId,
      method = 'freight',
      carrierName,
      trackingCode,
      parcelNumber,
      shippingCost = 0,
      recipientName,
      recipientPhone,
      deliveryAddress,
      deliveryLocation,
      requestedDeliveryDate,
      agreedDeliveryDate,
      items = [],
    } = req.body || {};

    const db = crmRepo.read();
    const order = db.orders.find((o) => o.id === orderId);
    if (!order) return res.status(404).json({ ok: false, error: 'سفارش جهت ثبت ارسال یافت نشد.' });

    const shipItems =
      Array.isArray(items) && items.length > 0
        ? items.map((it: any) => ({
            orderItemId: String(it.orderItemId || ''),
            sku: String(it.sku || ''),
            title: String(it.title || 'کالا'),
            quantity: Math.max(1, Number(it.quantity) || 1),
          }))
        : order.items.map((it) => ({
            orderItemId: it.id,
            sku: it.sku,
            title: it.title,
            quantity: Math.max(1, it.quantity - (it.shippedQuantity || 0)),
          }));

    const now = new Date().toISOString();
    let created!: ShipmentRecord;

    crmRepo.update((d) => {
      const targetOrd = d.orders.find((o) => o.id === order.id)!;
      for (const sItem of shipItems) {
        const line = targetOrd.items.find(
          (li) => (sItem.orderItemId && li.id === sItem.orderItemId) || (sItem.sku && li.sku === sItem.sku)
        );
        if (line) {
          line.shippedQuantity = Math.min(line.quantity, (line.shippedQuantity || 0) + sItem.quantity);
        }
        // Shipment tracking is CRM logistics only; warehouse stock remains Sepidar-owned.
      }
      const isPartial = targetOrd.items.some((li) => (li.shippedQuantity || 0) < li.quantity);
      const seq = d.shipments.length + 8001;

      created = {
        id: `shp-${crypto.randomUUID()}`,
        code: `SHP-${seq}`,
        orderId: targetOrd.id,
        orderNumber: targetOrd.orderNumber,
        contactId: targetOrd.contactId,
        customerName: targetOrd.customerName,
        method,
        carrierName: carrierName ? String(carrierName).trim() : undefined,
        trackingCode: trackingCode ? String(trackingCode).trim() : undefined,
        parcelNumber: parcelNumber ? String(parcelNumber).trim() : undefined,
        shippingCost: Math.max(0, Number(shippingCost) || 0),
        recipientName: String(recipientName || targetOrd.recipientName || targetOrd.customerName).trim(),
        recipientPhone: String(recipientPhone || targetOrd.recipientPhone || targetOrd.phone || '').trim(),
        deliveryAddress: String(deliveryAddress || targetOrd.deliveryAddress || '').trim(),
        deliveryLocation: deliveryLocation ? String(deliveryLocation).trim() : undefined,
        requestedDeliveryDate: requestedDeliveryDate || targetOrd.requestedDeliveryDate,
        agreedDeliveryDate: agreedDeliveryDate || targetOrd.agreedDeliveryDate,
        status: 'in_transit',
        isPartial,
        items: shipItems,
        createdBy: ctx.user.fullName,
        createdAt: now,
        updatedAt: now,
      };
      d.shipments.unshift(created);

      targetOrd.shippingStatus = isPartial ? 'partially_shipped' : 'shipped';
      targetOrd.status = 'in_progress';
      targetOrd.updatedAt = now;
      targetOrd.history.unshift({
        id: `ohist-${crypto.randomUUID()}`,
        action: `ثبت مرسوله ${created.code} (${isPartial ? 'ارسال جزئی' : 'ارسال کامل'})`,
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
        note: trackingCode ? `کد رهگیری: ${trackingCode}` : undefined,
      });
    });

    res.status(201).json({ ok: true, data: created });
  });

  router.patch('/api/crm/shipments/:id', requireStaffAuth, requirePermission('shipping', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    if (!db.shipments.some((s) => s.id === req.params.id)) {
      return res.status(404).json({ ok: false, error: 'مرسوله یافت نشد.' });
    }
    const now = new Date().toISOString();
    let updated!: ShipmentRecord;
    crmRepo.update((d) => {
      const shp = d.shipments.find((s) => s.id === req.params.id)!;
      const p = req.body || {};
      if (p.status !== undefined) shp.status = p.status;
      if (p.trackingCode !== undefined) shp.trackingCode = String(p.trackingCode);
      if (p.delayReason !== undefined) shp.delayReason = String(p.delayReason);
      if (p.receiptNote !== undefined) shp.receiptNote = String(p.receiptNote);
      if (p.actualDeliveredDate !== undefined) shp.actualDeliveredDate = String(p.actualDeliveredDate);
      if (p.status === 'delivered' && !shp.actualDeliveredDate) {
        shp.actualDeliveredDate = formatJalaliDate();
      }
      shp.updatedAt = now;
      updated = shp;

      const ord = d.orders.find((o) => o.id === shp.orderId);
      if (ord) {
        if (shp.status === 'delayed') {
          ord.shippingStatus = 'delayed';
        } else if (shp.status === 'delivered') {
          const allShipped = ord.items.every((li) => (li.shippedQuantity || 0) >= li.quantity);
          ord.shippingStatus = allShipped ? 'delivered' : 'partially_shipped';
          if (allShipped) {
            ord.actualDeliveryDate = shp.actualDeliveredDate;
            if (ord.financialStatus === 'paid') ord.status = 'completed';
          }
        }
        ord.updatedAt = now;
      }
    });
    res.json({ ok: true, data: updated });
  });

  // ==================== 4. CANCELLATIONS, RETURNS & AFTER-SALES (NON-DESTRUCTIVE) ====================
  router.get('/api/crm/returns', requireStaffAuth, requirePermission('returns', 'view'), (_req, res) => {
    res.json({ ok: true, data: crmRepo.read().returns });
  });

  router.post('/api/crm/returns', requireStaffAuth, requirePermission('returns', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const {
      type = 'partial_return',
      orderId,
      proformaId,
      invoiceId,
      contactId,
      customerName,
      items = [],
      reasonCategory = 'mismatch',
      reasonDetails = '',
      technicalInspectionNote,
      refundAmount,
    } = req.body || {};

    if (!reasonDetails || !String(reasonDetails).trim()) {
      return res.status(400).json({ ok: false, error: 'ثبت علت لغو یا مرجوعی الزامی است.' });
    }

    const now = new Date().toISOString();
    let created!: ReturnRequestRecord;

    crmRepo.update((d) => {
      const ord = orderId ? d.orders.find((o) => o.id === orderId) : undefined;
      const seq = d.returns.length + 9001;
      const normalizedItems = Array.isArray(items)
        ? items.map((it: any) => ({
            sku: String(it.sku || ''),
            title: String(it.title || 'کالا'),
            quantity: Math.max(1, Number(it.quantity) || 1),
            unitPrice: 0,
          }))
        : [];

      // Refund amounts are official accounting data and must be read from Sepidar.
      const computedRefund = 0;

      created = {
        id: `ret-${crypto.randomUUID()}`,
        code: `RET-${seq}`,
        type,
        orderId: ord?.id,
        orderNumber: ord?.orderNumber,
        proformaId: proformaId || ord?.proformaId,
        invoiceId: invoiceId || ord?.finalInvoiceId,
        contactId: contactId || ord?.contactId,
        customerName: String(customerName || ord?.customerName || 'مشتری').trim(),
        items: normalizedItems,
        reasonCategory,
        reasonDetails: String(reasonDetails).trim(),
        technicalInspectionNote: technicalInspectionNote ? String(technicalInspectionNote).trim() : undefined,
        resolution: 'pending',
        status: 'open',
        refundAmount: computedRefund,
        createdBy: ctx.user.fullName,
        createdAt: now,
        updatedAt: now,
      };
      d.returns.unshift(created);

      // Non-destructive update: original order & invoice are NEVER deleted!
      if (ord) {
        for (const rItem of normalizedItems) {
          const line = ord.items.find((li) => (rItem.sku && li.sku === rItem.sku) || li.title === rItem.title);
          if (line) {
            line.returnedQuantity = Math.min(line.quantity, (line.returnedQuantity || 0) + rItem.quantity);
          }
        }
        ord.history.unshift({
          id: `ohist-${crypto.randomUUID()}`,
          action: `ثبت درخواست ${created.code} (${type}) — سابقه فروش حفظ شد`,
          actor: ctx.user.fullName,
          timestamp: formatPersianDateTime(),
          note: created.reasonDetails,
        });
        ord.updatedAt = now;
      }

      if (created.contactId) {
        appendCustomerEventInDb(d, {
          contactId: created.contactId,
          eventType: 'support',
          title: `ثبت درخواست مرجوعی/لغو ${created.code}`,
          details: created.reasonDetails,
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
        });
      }
    });

    res.status(201).json({ ok: true, data: created });
  });

  router.patch('/api/crm/returns/:id', requireStaffAuth, requirePermission('returns', 'approve'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    if (!db.returns.some((r) => r.id === req.params.id)) {
      return res.status(404).json({ ok: false, error: 'درخواست مرجوعی یافت نشد.' });
    }
    const now = new Date().toISOString();
    let updated!: ReturnRequestRecord;

    crmRepo.update((d) => {
      const ret = d.returns.find((r) => r.id === req.params.id)!;
      const p = req.body || {};
      if (p.status !== undefined) ret.status = p.status;
      if (p.resolution !== undefined) ret.resolution = p.resolution;
      if (p.technicalInspectionNote !== undefined) ret.technicalInspectionNote = String(p.technicalInspectionNote);
      if (p.satisfactionFollowupNote !== undefined) ret.satisfactionFollowupNote = String(p.satisfactionFollowupNote);
      ret.decidedBy = ctx.user.fullName;
      ret.updatedAt = now;
      updated = ret;

      // Void associated commissions if full/partial return is approved (non-destructive)
      if ((ret.status === 'approved' || ret.status === 'completed') && ret.orderId) {
        for (const comm of d.commissionRecords) {
          if (comm.orderId === ret.orderId && comm.status !== 'paid') {
            comm.status = 'voided_return';
            comm.note = `تعدیل/ابطال به دلیل مرجوعی ${ret.code}`;
            comm.updatedAt = now;
          }
        }
        if (ret.invoiceId && ret.resolution !== 'exchange') {
          const inv = d.finalInvoices.find((i) => i.id === ret.invoiceId);
          if (inv) {
            inv.accountingStatus = 'needs_revision';
            inv.voidedReason = `درخواست سند اصلاحی/برگشتی (${ret.code})`;
            inv.updatedAt = now;
          }
        }
      }

      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'return_decided',
        module: 'returns',
        entityId: ret.id,
        status: 'success',
        details: `تصمیم مرجوعی ${ret.code}: ${ret.status} / ${ret.resolution}`,
      });
    });

    res.json({ ok: true, data: updated });
  });

  return router;
}
