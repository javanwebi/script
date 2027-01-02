import {checkSepidarSale,sepidarSalesRequired} from '../sepidarSalesGate.ts';
import { Router } from 'express';
import crypto from 'crypto';
import { databaseEnabled, transaction } from '../../../server/db/connection.ts';
import { latestExitCheckPassed, readCustomerReturnReceipt, receiveCustomerReturn, claimCustomerReturn, releaseCustomerReturnClaim } from '../warehouseService.ts';
import { financialStatusFromEvidence, hasUnsettledOrderFinance, orderFinancialEvidence, verifiedCashPaymentAmount, verifiedSettlementTotal } from '../orderFinancialEvidence.ts';
import {
  assertExitOrderAndFinance, assertExitWarehouseReserved, assertFinancialTransition, assertFinancialClearance,
  assertShipmentExitCheckPassed, hasFinancialClearance, assertOrderStatusTransition, assertShippingTransition,
  assertSupplyTransition, availableCredit, OrderWorkflowError,
} from '../orderWorkflow.ts';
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
  PaymentMethodType,
  PaymentRecord,
  ReturnRequestRecord,
  ShipmentRecord,
  SupplyRequestRecord,
  validateProformaStatusTransition,
} from '../db.ts';
import { filterRecordsByDataScope, hasStaffPermission, requirePermission, requireStaffAuth } from '../auth.ts';
import { rialValue } from '../salesLifecycle.ts';

export function createFinanceSupplyRouter(): Router {
  const router = Router();

  // ==================== 1. FINANCE: PAYMENTS, MIXED SPLITS, CHEQUES & CREDIT ====================
  router.get('/api/crm/finance/overview', requireStaffAuth, requirePermission('finance', 'view'), (_req, res) => {
    const db = crmRepo.read();
    res.json({
      ok: true,
      data: {
        payments: db.payments,
        cheques: db.cheques,
        creditReservations: db.creditReservations,
        accountingConnected: Boolean(db.accountingConfig?.baseUrl),
        accountingStatusNote: db.accountingConfig?.baseUrl
          ? 'تنظیمات اتصال حسابداری ثبت شده است (نیازمند بررسی آخرین همگام‌سازی).'
          : 'نرم‌افزار حسابداری هنوز متصل نشده است؛ داده‌های مالی فعلی ثبت دستی/موقت CRM هستند.',
        onlineGatewayStatus: 'contract_only_not_connected',
      },
    });
  });

  // Record a payment (supports single or mixed split payment; never marks verified without finance approval)
  router.post('/api/crm/finance/payments', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const canCreate =
      ctx.isSuperAdmin ||
      hasStaffPermission(ctx, 'finance', 'create') ||
      hasStaffPermission(ctx, 'orders', 'create') ||
      hasStaffPermission(ctx, 'proformas', 'edit');
    if (!canCreate) {
      return res.status(403).json({ ok: false, error: 'مجوز ثبت اطلاعات پرداخت را ندارید.' });
    }

    const {
      contactId,
      customerName,
      orderId,
      proformaId,
      invoiceId,
      method,
      legs = [],
      amount,
      currency,
      referenceNumber,
      bankName,
      paidDateJalali,
      notes,
    } = req.body || {};

    if (!method || !['cash', 'bank_transfer', 'credit', 'check', 'installment', 'agreed', 'mixed'].includes(method)) {
      return res.status(400).json({ ok: false, code: 'PAYMENT_METHOD_REQUIRED', error: 'روش پرداخت باید صریحاً انتخاب شود.' });
    }
    const requestLegs = Array.isArray(legs) ? legs : [];
    if (method === 'mixed' && (!requestLegs.length || requestLegs.some((leg: any) => Number(leg?.amount) > 0 && !leg?.method))) {
      return res.status(400).json({ ok: false, code: 'PAYMENT_LEG_METHOD_REQUIRED', error: 'روش هر بخش از پرداخت ترکیبی باید صریحاً انتخاب شود.' });
    }
    const dbBeforePayment = crmRepo.read();
    const linkedOrder = orderId ? dbBeforePayment.orders.find((o) => o.id === orderId) : undefined;
    const linkedProformaId = proformaId || linkedOrder?.proformaId;
    const linkedProforma = linkedProformaId ? dbBeforePayment.proformas.find((p) => p.id === linkedProformaId) : undefined;
    const linkedInvoice = invoiceId ? dbBeforePayment.finalInvoices.find((invoice) => invoice.id === invoiceId) : undefined;
    const linkedCustomerId = contactId || linkedOrder?.contactId || linkedProforma?.contactId || linkedInvoice?.contactId;
    if (!linkedCustomerId) {
      return res.status(400).json({ ok: false, code: 'PAYMENT_CUSTOMER_REQUIRED', error: 'پرداخت باید به پرونده یک مشتری یا سند فروش معتبر متصل باشد.' });
    }
    const linkedContact = linkedCustomerId
      ? dbBeforePayment.contacts.find((c) => c.id === linkedCustomerId)
      : undefined;
    if ((orderId && !linkedOrder) || (linkedProformaId && !linkedProforma) || (invoiceId && !linkedInvoice) ||
        (linkedOrder && linkedOrder.contactId !== linkedContact?.id) ||
        (linkedProforma && linkedProforma.contactId !== linkedContact?.id) ||
        (linkedInvoice && linkedInvoice.contactId !== linkedContact?.id)) {
      return res.status(409).json({ ok: false, code: 'PAYMENT_DOCUMENT_LINK_INVALID', error: 'پیوند سند پرداخت با مشتری یکتا و معتبر نیست.' });
    }
    const activeCreditHold=dbBeforePayment.creditReservations.some(r=>r.status==='reserved'&&
      ((linkedOrder&&r.orderId===linkedOrder.id)||(linkedProformaId&&r.proformaId===linkedProformaId)));
    if(activeCreditHold){
      return res.status(409).json({ok:false,code:'ACTIVE_CREDIT_RESERVATION',error:'برای این سند اعتبار رزرو شده است؛ پیش از ثبت دریافت نقدی یا چک، رزرو را از مسیر مالی آزاد یا اصلاح کنید.'});
    }
    // The global authorization middleware validates order/proforma references from the request body.
    // The linked customer is checked here because invoiceId is not a routable path parameter.
    if ((contactId && !linkedContact) ||
        (linkedContact && filterRecordsByDataScope(ctx, [linkedContact], dbBeforePayment).length === 0)) {
      return res.status(404).json({ ok: false, code: 'PAYMENT_RECORD_NOT_FOUND', error: 'مشتری یا سند پرداخت در محدوده دسترسی شما نیست.' });
    }
    if (currency === undefined || currency === null || currency === '') {
      return res.status(400).json({ ok: false, code: 'PAYMENT_CURRENCY_REQUIRED', error: 'واحد پول پرداخت مشخص نیست؛ پیش از ثبت، ارز معتبر را انتخاب کنید.' });
    }
    if (currency !== 'IRR' && currency !== 'TOMAN') {
      return res.status(400).json({ ok: false, code: 'PAYMENT_CURRENCY_INVALID', error: 'واحد پول پرداخت باید صریحاً IRR یا TOMAN باشد.' });
    }
    const paymentCurrency = currency;
    const requestedPaymentMethods = new Set([method, ...requestLegs.map((leg: any) => leg?.method)]);
    const unauthorizedMethod = [...requestedPaymentMethods].find((candidate) =>
      ['credit', 'check'].includes(String(candidate)) && !linkedContact?.paymentProfile?.allowedMethods?.includes(candidate as any)
    );
    if (unauthorizedMethod) {
      return res.status(422).json({ ok: false, code: 'CUSTOMER_PAYMENT_PERMISSION_REQUIRED', error: 'اعتبار یا چک فقط با مجوز فعال ثبت‌شده در پرونده مشتری مجاز است.' });
    }

    const numAmount = Math.round(Number(amount) || 0);
    if (numAmount <= 0) {
      return res.status(400).json({ ok: false, error: 'مبلغ پرداخت باید بزرگ‌تر از صفر باشد.' });
    }

    let normalizedLegs: PaymentAllocationLeg[] = [];
    if (method === 'mixed' || (Array.isArray(legs) && legs.length > 0)) {
      normalizedLegs = requestLegs.filter((leg: any) => Number(leg?.amount) > 0).map((leg: any) => ({
        id: `pleg-${crypto.randomUUID()}`,
        method: leg.method,
        amount: Math.round(Number(leg.amount) || 0),
        dueDateJalali: leg.dueDateJalali ? String(leg.dueDateJalali) : undefined,
        referenceNo: leg.referenceNo ? String(leg.referenceNo) : undefined,
        chequeNo: leg.chequeNo ? String(leg.chequeNo) : undefined,
        bankName: leg.bankName ? String(leg.bankName) : undefined,
        note: leg.note ? String(leg.note) : undefined,
        status: 'pending',
      }));
      const legsSum = normalizedLegs.reduce((s, l) => s + l.amount, 0);
      if (legsSum !== numAmount) {
        return res.status(400).json({
          ok: false,
          error: `مجموع بخش‌های پرداخت ترکیبی (${legsSum.toLocaleString()}) با مبلغ کل (${numAmount.toLocaleString()}) برابر نیست.`,
        });
      }
    } else {
      normalizedLegs = [
        {
          id: `pleg-${crypto.randomUUID()}`,
          method: method === 'mixed' ? 'cash' : method,
          amount: numAmount,
          referenceNo: referenceNumber ? String(referenceNumber) : undefined,
          bankName: bankName ? String(bankName) : undefined,
          status: 'pending',
        },
      ];
    }

    const now = new Date().toISOString();
    let created!: PaymentRecord;
    let createPaymentError:string|null=null;

    crmRepo.update((d) => {
      const order = orderId ? d.orders.find((o) => o.id === orderId) : undefined;
      const activeCreditHold=d.creditReservations.some(r=>r.status==='reserved'&&
        ((order&&r.orderId===order.id)||(linkedProformaId&&r.proformaId===linkedProformaId)));
      if(activeCreditHold){createPaymentError='برای این سند اعتبار رزرو شده است؛ ابتدا رزرو را از مسیر مالی آزاد یا اصلاح کنید.';return;}
      const contact = contactId
        ? d.contacts.find((c) => c.id === contactId)
        : order?.contactId
          ? d.contacts.find((c) => c.id === order.contactId)
          : undefined;

      const seq = d.payments.length + 5001;
      created = {
        id: `pay-${crypto.randomUUID()}`,
        code: `PAY-${seq}`,
        contactId: contact?.id,
        customerName: String(customerName || contact?.name || order?.customerName || 'مشتری').trim(),
        orderId: order?.id,
        proformaId: proformaId || order?.proformaId,
        invoiceId,
        method,
        legs: normalizedLegs,
        amount: numAmount,
        currency: paymentCurrency,
        referenceNumber: referenceNumber ? String(referenceNumber).trim() : undefined,
        bankName: bankName ? String(bankName).trim() : undefined,
        paidDateJalali: paidDateJalali ? String(paidDateJalali) : formatJalaliDate(),
        dataSource: 'crm_manual',
        verificationStatus: 'pending',
        notes: notes ? String(notes).trim() : undefined,
        createdBy: ctx.user.fullName,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      d.payments.unshift(created);

      // Automatically register cheque/installment legs in the cheques ledger (still pending until verified)
      for (const leg of normalizedLegs) {
        if (leg.method === 'check' || leg.method === 'installment') {
          d.cheques.unshift({
            id: `chq-${crypto.randomUUID()}`,
            kind: leg.method === 'check' ? 'cheque' : 'installment',
            contactId: contact?.id,
            customerName: created.customerName,
            orderId: order?.id,
            paymentId: created.id,
            chequeNumber: leg.chequeNo || leg.referenceNo,
            bankName: leg.bankName,
            amount: leg.amount,
            currency: created.currency,
            dueDateJalali: leg.dueDateJalali || formatJalaliDate(),
            dueDateIso: now,
            status: 'pending',
            dataSource: 'crm_manual',
            notes: leg.note,
            createdBy: ctx.user.fullName,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      if (order) {
        order.financialStatus = 'pending_verification';
        order.updatedAt = now;
        order.history.unshift({
          id: `ohist-${crypto.randomUUID()}`,
          action: `ثبت سند پرداخت ${created.code} در انتظار تایید مالی`,
          actor: ctx.user.fullName,
          timestamp: formatPersianDateTime(),
        });
      }

      d.notifications.unshift({
        id: `ntf-${crypto.randomUUID()}`,
        title: `پرداخت جدید ${created.code} در انتظار تایید مالی`,
        body: `${created.customerName} — ${created.amount.toLocaleString()} ${created.currency === 'TOMAN' ? 'تومان' : 'ریال'}`,
        severity: 'warning',
        targetModule: 'finance',
        relatedEntityId: created.id,
        isRead: false,
        createdAt: now,
      });

      if (contact) {
        appendCustomerEventInDb(d, {
          contactId: contact.id,
          eventType: 'payment',
          title: `ثبت پرداخت ${created.code} (در انتظار تایید مالی)`,
          details: `${created.amount.toLocaleString()} ${created.currency === 'TOMAN' ? 'تومان' : 'ریال'} — روش: ${created.method}`,
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
          relatedProformaId: created.proformaId,
        });
      }
    });
    if(createPaymentError)return res.status(409).json({ok:false,code:'ACTIVE_CREDIT_RESERVATION',error:createPaymentError});

    res.status(201).json({ ok: true, data: created });
  });

  // Financial approval / rejection (STRICT backend authorization: requires approve_payment or finance:approve)
  router.post('/api/crm/finance/payments/:id/verify', requireStaffAuth, async (req, res) => {
    const ctx = req.staffAuth!;
    const allowed =
      ctx.isSuperAdmin ||
      ctx.commercialLimits.canApprovePayment ||
      hasStaffPermission(ctx, 'finance', 'approve_payment') ||
      hasStaffPermission(ctx, 'finance', 'approve');
    if (!allowed) {
      crmRepo.update((d) => {
        appendSecurityAuditLogInDb(d, {
          userId: ctx.user.id,
          userName: ctx.user.fullName,
          action: 'payment_verify_denied',
          module: 'finance',
          entityId: req.params.id,
          status: 'denied',
          reason: 'تلاش کاربر فاقد مجوز مالی برای تایید پرداخت',
        });
      });
      return res.status(403).json({
        ok: false,
        code: 'FINANCE_APPROVAL_FORBIDDEN',
        error: 'شما مجوز تایید یا رد مالی پرداخت را ندارید.',
      });
    }

    const { decision, reason } = req.body || {};
    if (decision !== 'approved' && decision !== 'rejected') {
      return res.status(400).json({ ok: false, error: 'تصمیم باید approved یا rejected باشد.' });
    }

    const db = crmRepo.read();
    const target = db.payments.find((p) => p.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'پرداخت یافت نشد.' });
    if (target.verificationStatus !== 'pending') {
      if (target.verificationStatus === decision) return res.json({ ok: true, data: target, deduplicated: true });
      return res.status(409).json({
        ok: false,
        code: 'PAYMENT_ALREADY_DECIDED',
        error: 'این پرداخت قبلاً تصمیم‌گیری شده است و تصمیم مالی قابل تغییر نیست.',
      });
    }

    if(decision==='approved'&&(target.method==='credit'||target.legs.some(leg=>leg.method==='credit'))){
      // A credit allocation is not a recorded cash receipt; require confirmed customer evidence.
      const gate=await checkSepidarSale(db,{creditContactId:target.contactId,requireCredit:true});
      if(!gate.ok)return res.status(409).json(gate);
      if(sepidarSalesRequired(process.env))return res.status(409).json({ok:false,code:'CREDIT_RESERVATION_REQUIRED',error:'تأیید فروش اعتباری از مسیر رزرو اعتبار انجام می‌شود، نه ثبت دریافت وجه.'});
    }
    const now = new Date().toISOString();
    let updated!: PaymentRecord;
    let paymentErr: string | null = null;

    crmRepo.update((d) => {
      const pay = d.payments.find((p) => p.id === req.params.id)!;
      pay.verificationStatus = decision;
      pay.verifiedByUserId = ctx.user.id;
      pay.verifiedByName = ctx.user.fullName;
      pay.verifiedAt = now;
      pay.decisionReason = reason ? String(reason).trim() : '';
      pay.updatedAt = now;
      pay.revision = (pay.revision || 1) + 1;
      for (const leg of pay.legs) {
        leg.status = decision === 'approved' ? 'verified' : 'rejected';
      }
      updated = pay;

      if (pay.orderId) {
        const order = d.orders.find((o) => o.id === pay.orderId);
        if (order) {
          const evidence = orderFinancialEvidence(order, d.payments, d.creditReservations, d.cheques);
          order.financialStatus = financialStatusFromEvidence(evidence);
          order.updatedAt = now;
          order.history.unshift({
            id: `ohist-${crypto.randomUUID()}`,
            action: `تصمیم مالی برای پرداخت ${pay.code}: ${decision === 'approved' ? 'تایید شد' : 'رد شد'}`,
            actor: ctx.user.fullName,
            timestamp: formatPersianDateTime(),
            note: pay.decisionReason,
          });
        }
      }

      if (pay.proformaId && decision === 'approved') {
        const pf = d.proformas.find((p) => p.id === pay.proformaId);
        if (pf && pf.status !== 'final_invoice_issued' && pf.status !== 'payment_completed') {
          const verifiedRials = verifiedSettlementTotal(d.payments, d.cheques, payment =>
            payment.proformaId === pf.id && payment.contactId === pf.contactId
          );
          const payableRials = rialValue(pf.payableAmount, pf.currency);
          // A single approved receipt is not settlement: accumulate all verified
          // receipts in rials and complete the proforma only when its full balance is covered.
          // A linked order must itself be fully paid before the proforma is completed
          // (our order/proforma financial consistency rule, kept alongside receipt accumulation).
          const payLinkedOrder = pay.orderId ? d.orders.find((o) => o.id === pay.orderId) : undefined;
          const linkedOrderSettled = !payLinkedOrder || payLinkedOrder.financialStatus === 'paid';
          if (payableRials !== null && verifiedRials >= payableRials && linkedOrderSettled) {
            const transitionErr = validateProformaStatusTransition(pf.status as any, 'payment_completed');
            if (transitionErr) {
              paymentErr = transitionErr;
              return;
            }
            pf.status = 'payment_completed';
            pf.paidAmount = pf.currency === 'TOMAN' ? verifiedRials / 10 : verifiedRials;
            pf.paidAt = formatPersianDateTime();
            pf.paymentReference = pay.referenceNumber || pay.code;
            pf.updatedAt = now;
          } else {
            pf.paidAmount = pf.currency === 'TOMAN' ? verifiedRials / 10 : verifiedRials;
            pf.updatedAt = now;
          }
        }
      }

      if (pay.contactId) {
        const contact = d.contacts.find((c) => c.id === pay.contactId);
        if (contact && decision === 'approved' && target.verificationStatus !== 'approved') {
          contact.currentDebt = Math.max(0, (Number(contact.currentDebt) || 0) - verifiedCashPaymentAmount(pay));
          if (contact.paymentProfile) {
            contact.paymentProfile.creditUsed = Math.max(
              0,
              (Number(contact.paymentProfile.creditUsed) || 0) - verifiedCashPaymentAmount(pay)
            );
          }
          contact.updatedAt = now;
        }
        appendCustomerEventInDb(d, {
          contactId: pay.contactId,
          eventType: 'payment',
          title: `پرداخت ${pay.code} ${decision === 'approved' ? 'تایید مالی شد و از بدهی/اعتبار مصرفی کسر گردید' : 'رد شد'}`,
          details:
            decision === 'approved'
              ? `کسر خودکار ${pay.amount.toLocaleString()} ${pay.currency === 'TOMAN' ? 'تومان' : 'ریال'} از بدهی مشتری · ${pay.decisionReason || `توسط ${ctx.user.fullName}`}`
              : pay.decisionReason || `توسط ${ctx.user.fullName}`,
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
          relatedProformaId: pay.proformaId,
        });
      }

      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: `payment_${decision}`,
        module: 'finance',
        entityType: 'payment',
        entityId: pay.id,
        status: 'success',
        reason: pay.decisionReason,
        details: `مبلغ ${pay.amount.toLocaleString()} ${pay.currency}`,
      });
    });
    if (paymentErr) {
      return res.status(409).json({ ok: false, code: 'PROFORMA_INVALID_TRANSITION', error: paymentErr });
    }

    res.json({ ok: true, data: updated });
  });

  // Cheques & Installments create / status update
  router.post('/api/crm/finance/cheques', requireStaffAuth, requirePermission('finance', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const { contactId, customerName, orderId, kind = 'cheque', chequeNumber, sayyadId, bankName, amount, currency = 'TOMAN', dueDateJalali, dueDateIso, notes } = req.body || {};
    if ((Number(amount) || 0) <= 0) {
      return res.status(400).json({ ok: false, error: 'مبلغ چک یا قسط باید بزرگ‌تر از صفر باشد.' });
    }
    if(!['IRR','TOMAN'].includes(currency)||!['cheque','installment'].includes(kind)){
      return res.status(422).json({ok:false,code:'CHEQUE_TERMS_INVALID',error:'نوع سند و ارز چک/قسط باید صریح و معتبر باشند.'});
    }
    const before=crmRepo.read();
    const linkedOrder=orderId?before.orders.find(o=>o.id===orderId):undefined;
    const linkedContactId=contactId||linkedOrder?.contactId;
    const linkedContact=linkedContactId?before.contacts.find(c=>c.id===linkedContactId):undefined;
    if((orderId&&!linkedOrder)||!linkedContact||filterRecordsByDataScope(ctx,[linkedContact],before).length===0){
      return res.status(404).json({ok:false,code:'CHEQUE_CUSTOMER_NOT_FOUND',error:'مشتری یا سفارش معتبر در محدوده دسترسی یافت نشد.'});
    }
    if((linkedOrder&&linkedOrder.contactId!==linkedContact.id)||(linkedOrder&&linkedOrder.currency!==currency)){
      return res.status(409).json({ok:false,code:'CHEQUE_ORDER_LINK_INVALID',error:'چک/قسط باید به همان مشتری و ارز سفارش متصل باشد.'});
    }
    if(linkedOrder&&before.creditReservations.some(r=>r.orderId===linkedOrder.id&&r.status==='reserved')){
      return res.status(409).json({ok:false,code:'ACTIVE_CREDIT_RESERVATION',error:'برای سفارش اعتبار رزرو شده است؛ ابتدا رزرو را از مسیر مالی تعیین تکلیف کنید.'});
    }
    const now = new Date().toISOString();
    const record: ChequeInstallmentRecord = {
      id: `chq-${crypto.randomUUID()}`,
      kind: kind === 'installment' ? 'installment' : 'cheque',
      contactId: linkedContact.id,
      customerName: String(customerName || linkedContact.name || 'مشتری').trim(),
      orderId: linkedOrder?.id,
      chequeNumber: chequeNumber ? String(chequeNumber).trim() : undefined,
      sayyadId: sayyadId ? String(sayyadId).trim() : undefined,
      bankName: bankName ? String(bankName).trim() : undefined,
      amount: Math.round(Number(amount)),
      currency: currency === 'IRR' ? 'IRR' : 'TOMAN',
      dueDateJalali: dueDateJalali ? String(dueDateJalali) : formatJalaliDate(),
      dueDateIso: dueDateIso || now,
      status: 'pending',
      dataSource: 'crm_manual',
      notes: notes ? String(notes).trim() : undefined,
      createdBy: ctx.user.fullName,
      createdAt: now,
      updatedAt: now,
    };
    let chequeCreateError:string|null=null;
    crmRepo.update((d) => {
      const currentOrder=orderId?d.orders.find(o=>o.id===orderId):undefined;
      const currentContact=d.contacts.find(c=>c.id===linkedContact.id);
      if((orderId&&!currentOrder)||!currentContact||
        (currentOrder&&(currentOrder.contactId!==currentContact.id||currentOrder.currency!==currency))){
        chequeCreateError='مشتری یا سفارش در زمان ثبت تغییر کرده است؛ اطلاعات چک را دوباره بررسی کنید.';return;
      }
      if(currentOrder&&d.creditReservations.some(r=>r.orderId===currentOrder.id&&r.status==='reserved')){
        chequeCreateError='برای سفارش اعتبار رزرو شده است؛ ابتدا رزرو را از مسیر مالی تعیین تکلیف کنید.';return;
      }
      d.cheques.unshift(record);
    });
    if(chequeCreateError)return res.status(409).json({ok:false,code:'CHEQUE_CREATE_CONFLICT',error:chequeCreateError});
    res.status(201).json({ ok: true, data: record });
  });

  router.patch('/api/crm/finance/cheques/:id', requireStaffAuth, requirePermission('finance', 'approve'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const existingCheque = db.cheques.find((c) => c.id === req.params.id);
    if (!existingCheque) return res.status(404).json({ ok: false, error: 'چک/قسط یافت نشد.' });
    const requestedStatus=req.body?.status;
    const validStatuses=['pending','cleared','bounced','overdue','cancelled'];
    if(requestedStatus!==undefined&&!validStatuses.includes(String(requestedStatus))){
      return res.status(422).json({ok:false,code:'CHEQUE_STATUS_INVALID',error:'وضعیت چک/قسط معتبر نیست.'});
    }
    const chequeTransitions:Record<string,string[]>={pending:['cleared','bounced','overdue','cancelled'],overdue:['cleared','bounced','cancelled'],cleared:[],bounced:[],cancelled:[]};
    if(requestedStatus!==undefined&&requestedStatus!==existingCheque.status&&
      !(chequeTransitions[existingCheque.status]||[]).includes(String(requestedStatus))){
      return res.status(409).json({ok:false,code:'CHEQUE_STATUS_TRANSITION_INVALID',error:'تغییر وضعیت چک/قسط طبق گردش مالی مجاز نیست.'});
    }
    if(requestedStatus==='cleared'&&existingCheque.paymentId){
      const parent=db.payments.find(p=>p.id===existingCheque.paymentId);
      const method=existingCheque.kind==='cheque'?'check':'installment';
      const validParent=parent&&parent.contactId===existingCheque.contactId&&
        parent.orderId===existingCheque.orderId&&parent.currency===existingCheque.currency&&
        (parent.legs?.some(leg=>leg.method===method&&leg.amount===existingCheque.amount&&
          (!existingCheque.chequeNumber||existingCheque.chequeNumber===leg.chequeNo||existingCheque.chequeNumber===leg.referenceNo))||
         (!parent.legs?.length&&parent.method===method&&parent.amount===existingCheque.amount&&
          (!existingCheque.chequeNumber||existingCheque.chequeNumber===parent.referenceNumber)));
      if(!validParent)return res.status(409).json({ok:false,code:'CHEQUE_PAYMENT_LINK_INVALID',error:'پیوند چک با پرداخت سفارش معتبر نیست؛ وصول به این سند تخصیص داده نمی‌شود.'});
    }
    let updated!: ChequeInstallmentRecord;
    crmRepo.update((d) => {
      const ch = d.cheques.find((c) => c.id === req.params.id)!;
      const prevStatus = ch.status;
      if (requestedStatus!==undefined) ch.status = requestedStatus;
      if (req.body?.notes !== undefined) ch.notes = String(req.body.notes);
      ch.updatedAt = new Date().toISOString();
      updated = ch;

      // A cleared cheque is cash evidence only once. Check legs are excluded from the
      // payment approval total, then this event adds the exact cheque amount.
      if (ch.status === 'cleared' && prevStatus !== 'cleared') {
        if(ch.contactId){
          const contact = d.contacts.find((c) => c.id === ch.contactId);
          if (contact) {
            contact.currentDebt = Math.max(0, (Number(contact.currentDebt) || 0) - ch.amount);
            if (contact.paymentProfile) {
              contact.paymentProfile.creditUsed = Math.max(0,(Number(contact.paymentProfile.creditUsed) || 0) - ch.amount);
              contact.paymentProfile.activeChecksCount = Math.max(0,(Number(contact.paymentProfile.activeChecksCount) || 1) - 1);
              contact.paymentProfile.activeChecksAmount = Math.max(0,(Number(contact.paymentProfile.activeChecksAmount) || 0) - ch.amount);
            }
            contact.updatedAt = ch.updatedAt;
          }
          appendCustomerEventInDb(d, {
            contactId: ch.contactId,
            eventType: 'payment',
            title: `وصول چک/قسط ${ch.chequeNumber || ch.id.slice(0, 6)} و ثبت دریافت مالی`,
            details: `مبلغ ${ch.amount.toLocaleString()} ${ch.currency === 'TOMAN' ? 'تومان' : 'ریال'} پس از تأیید وصول ثبت شد.`,
            actor: ctx.user.fullName,
            sourceSystem: 'crm',
          });
        }
        if(ch.orderId){
          const order=d.orders.find(o=>o.id===ch.orderId);
          if(order&&order.contactId===ch.contactId){
            const evidence=orderFinancialEvidence(order,d.payments,d.creditReservations,d.cheques);
            const nextStatus=financialStatusFromEvidence(evidence);
            if(nextStatus!==order.financialStatus){
              assertFinancialTransition(order.financialStatus,nextStatus);
              order.financialStatus=nextStatus;
              order.updatedAt=ch.updatedAt;
              order.history.unshift({id:`ohist-${crypto.randomUUID()}`,action:`وصول چک ${ch.chequeNumber||ch.id.slice(0,6)} و بازبینی وضعیت مالی سفارش`,actor:ctx.user.fullName,timestamp:formatPersianDateTime()});
            }
          }
        }
        const parentPayment=ch.paymentId?d.payments.find(p=>p.id===ch.paymentId):undefined;
        const linkedOrderForProforma=ch.orderId?d.orders.find(o=>o.id===ch.orderId):undefined;
        const linkedProformaId=parentPayment?.proformaId||linkedOrderForProforma?.proformaId;
        if(linkedProformaId){
          const pf=d.proformas.find(p=>p.id===linkedProformaId);
          if(pf&&pf.status!=='final_invoice_issued'&&pf.status!=='payment_completed'){
            const settled=linkedOrderForProforma
              ? orderFinancialEvidence(linkedOrderForProforma,d.payments,d.creditReservations,d.cheques).verifiedPaidRials
              : verifiedSettlementTotal(d.payments,d.cheques,p=>p.proformaId===pf.id&&p.contactId===pf.contactId);
            const payable=rialValue(pf.payableAmount,pf.currency);
            if(payable!==null&&settled>=payable&&(!linkedOrderForProforma||linkedOrderForProforma.financialStatus==='paid')){
              const transitionErr=validateProformaStatusTransition(pf.status as any,'payment_completed');
              if(!transitionErr){
                pf.status='payment_completed';
                pf.paidAmount=pf.currency==='TOMAN'?settled/10:settled;
                pf.paidAt=formatPersianDateTime();
                pf.paymentReference=ch.chequeNumber||parentPayment?.code||ch.id;
                pf.updatedAt=ch.updatedAt;
              }
            }else{
              pf.paidAmount=pf.currency==='TOMAN'?settled/10:settled;
              pf.updatedAt=ch.updatedAt;
            }
          }
        }
      }
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'cheque_status_updated',
        module: 'finance',
        entityId: ch.id,
        status: 'success',
        details: `وضعیت چک/قسط به ${ch.status} تغییر یافت.`,
      });
    });
    res.json({ ok: true, data: updated });
  });

  // Credit check & credit reservation
  router.post('/api/crm/finance/credit-check', requireStaffAuth, (req, res) => {
    const { contactId, requestedAmount } = req.body || {};
    const db = crmRepo.read();
    const contact = db.contacts.find((c) => c.id === contactId);
    if (!contact || filterRecordsByDataScope(req.staffAuth!, [contact], db).length === 0) {
      return res.status(404).json({ ok: false, error: 'مشتری یافت نشد.' });
    }

    const accountingVerified = Boolean(db.accountingConfig?.baseUrl && db.accountingConfig?.lastSyncStatus === 'success');
    const creditLimit = Number(contact.paymentProfile?.creditLimit) || 0;
    const creditUsed = Number(contact.paymentProfile?.creditUsed) || 0;
    const currentDebt = Number(contact.currentDebt) || 0;
    const reservedActive = db.creditReservations
      .filter((r) => r.contactId === contact.id && r.status === 'reserved')
      .reduce((s, r) => s + r.amount, 0);
    const availableCredit = Math.max(0, creditLimit - Math.max(creditUsed, currentDebt) - reservedActive);
    const amountNum = Math.max(0, Number(requestedAmount) || 0);

    const withinLimit = creditLimit > 0 && amountNum <= availableCredit;
    const requiresManualFinanceApproval = !accountingVerified || !withinLimit;

    res.json({
      ok: true,
      data: {
        contactId: contact.id,
        customerName: contact.name,
        creditLimit,
        creditUsed,
        currentDebt,
        reservedActive,
        availableCredit,
        requestedAmount: amountNum,
        withinLimit,
        accountingVerified,
        requiresManualFinanceApproval,
        note: !accountingVerified
          ? 'اطلاعات مانده حسابداری متصل نیست؛ تصمیم اعتباری نیازمند تایید دستی مسئول مالی است.'
          : withinLimit
            ? 'درخواست در محدوده اعتبار قابل استفاده است.'
            : 'مبلغ درخواستی بیش از اعتبار قابل استفاده است و نیازمند تایید مالی/مدیر است.',
      },
    });
  });

  router.post('/api/crm/finance/credit-reservations', requireStaffAuth, async (req, res) => {
    const ctx = req.staffAuth!;
    const allowed =
      ctx.isSuperAdmin ||
      ctx.commercialLimits.canApproveCredit ||
      hasStaffPermission(ctx, 'finance', 'approve_credit');
    if (!allowed) {
      return res.status(403).json({
        ok: false,
        error: 'تایید و رزرو اعتبار مشتری فقط توسط کاربران دارای مجوز تایید اعتبار مجاز است.',
      });
    }
    const { contactId, orderId, proformaId, amount, currency = 'TOMAN', note } = req.body || {};
    const db = crmRepo.read();
    const contact = db.contacts.find((c) => c.id === contactId);
    if (!contact || filterRecordsByDataScope(ctx, [contact], db).length === 0) {
      return res.status(404).json({ ok: false, error: 'مشتری یافت نشد.' });
    }

    const relatedOrder=orderId?db.orders.find(o=>o.id===orderId):undefined;
    const relatedProforma=proformaId?db.proformas.find(p=>p.id===proformaId):undefined;
    if((!orderId&&!proformaId)||(orderId&&!relatedOrder)||(proformaId&&!relatedProforma)||
      (relatedOrder&&filterRecordsByDataScope(ctx,[relatedOrder],db).length===0)||
      (relatedProforma&&filterRecordsByDataScope(ctx,[relatedProforma],db).length===0)||
      (relatedOrder&&relatedOrder.contactId!==contact.id)||(relatedProforma&&relatedProforma.contactId!==contact.id)||
      (relatedOrder&&relatedProforma&&relatedOrder.proformaId!==relatedProforma.id)||
      (relatedOrder&&relatedOrder.currency!==currency)||(relatedProforma&&relatedProforma.currency!==currency)||
      !['IRR','TOMAN'].includes(currency)||!contact.paymentProfile?.allowedMethods?.includes('credit')){
      return res.status(409).json({ok:false,code:'CREDIT_DOCUMENT_LINK_INVALID',error:'رزرو اعتبار باید با مشتری، ارز و سند فروش دارای مجوز اعتبار منطبق باشد.'});
    }
    const numAmt = Math.round(Number(amount) || 0);
    if (numAmt <= 0) return res.status(400).json({ ok: false, error: 'مبلغ رزرو اعتبار نامعتبر است.' });
    const pendingOrderFinance=relatedOrder&&hasUnsettledOrderFinance(relatedOrder,db.payments,db.cheques);
    const pendingProformaFinance=relatedProforma&&(
      db.payments.some(p=>p.proformaId===relatedProforma.id&&p.contactId===contact.id&&p.verificationStatus==='pending')||
      db.cheques.some(ch=>(ch.status==='pending'||ch.status==='overdue')&&ch.paymentId&&
        db.payments.some(p=>p.id===ch.paymentId&&p.proformaId===relatedProforma.id&&p.contactId===contact.id))
    );
    const pendingFinance=Boolean(pendingOrderFinance||pendingProformaFinance);
    if(pendingFinance){
      return res.status(409).json({ok:false,code:'FINANCE_EVIDENCE_PENDING',error:'پیش از رزرو اعتبار، دریافت‌های در انتظار تأیید و چک‌های وصول‌نشده همین سند باید تعیین تکلیف شوند.'});
    }

    const orderEvidence=relatedOrder
      ? orderFinancialEvidence(relatedOrder,db.payments,db.creditReservations,db.cheques)
      : null;
    const payableRials=orderEvidence?.payableRials??(relatedProforma?rialValue(relatedProforma.payableAmount,relatedProforma.currency)??0:0);
    const alreadyPaidRials=orderEvidence?.verifiedPaidRials??(relatedProforma
      ? verifiedSettlementTotal(db.payments,db.cheques,p=>p.proformaId===relatedProforma.id&&p.contactId===contact.id)
      : 0);
    const requestedRials=rialValue(numAmt,currency);
    const remainingRials=Math.max(0,payableRials-alreadyPaidRials);
    const existing=db.creditReservations.filter(r=>r.status==='reserved'&&(
      (orderId&&r.orderId===orderId)||(proformaId&&r.proformaId===proformaId)||
      (relatedOrder?.proformaId&&r.proformaId===relatedOrder.proformaId)));
    if(existing.length||requestedRials===null||remainingRials<=0||requestedRials!==remainingRials||
      (relatedOrder&&!['credit','mixed'].includes(String(relatedOrder.paymentMethod)))||
      (relatedProforma&&!['credit','mixed'].includes(String(relatedProforma.selectedPaymentMethod)))){
      return res.status(409).json({ok:false,code:'CREDIT_RESERVATION_AMOUNT_INVALID',error:'رزرو اعتبار باید دقیقاً مانده تسویه‌نشده سند پس از پرداخت‌های تأییدشده باشد؛ رزرو تکراری یا مبلغ نامنطبق مجاز نیست.',remainingRials});
    }
    // Available credit must cover this reservation after active reservations (not only the profile limit).
    const activeReservationTotal = db.creditReservations
      .filter((r) => r.contactId === contact.id && r.status === 'reserved')
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const remainingCredit = availableCredit({
      creditLimit: Number(contact.paymentProfile?.creditLimit) || 0,
      creditUsed: Number(contact.paymentProfile?.creditUsed) || 0,
      currentDebt: Number(contact.currentDebt) || 0,
      activeReservationTotal,
    });
    if (numAmt > remainingCredit) {
      return res.status(409).json({ ok: false, code: 'CREDIT_LIMIT_EXCEEDED', error: 'مبلغ رزرو از اعتبار قابل استفادهٔ مشتری بیشتر است.', remainingCredit });
    }
    const gate=await checkSepidarSale(db,{creditContactId:contact.id,requireCredit:true,creditAmount:numAmt,creditCurrency:currency});
    if(!gate.ok)return res.status(409).json(gate);
    const now = new Date().toISOString();
    const resv: CreditReservationRecord = {
      id: `cred-${crypto.randomUUID()}`,
      contactId: contact.id,
      customerName: contact.name,
      orderId,
      proformaId,
      amount: numAmt,
      currency: currency === 'IRR' ? 'IRR' : 'TOMAN',
      status: 'reserved',
      approvedBy: ctx.user.fullName,
      note: note ? String(note).trim() : undefined,
      createdAt: now,
      updatedAt: now,
    };

    let reservationError:string|null=null;
    crmRepo.update((d) => {
      const currentContact=d.contacts.find(c=>c.id===contact.id);
      const currentOrder=orderId?d.orders.find(o=>o.id===orderId):undefined;
      const currentProforma=proformaId?d.proformas.find(p=>p.id===proformaId):undefined;
      if(!currentContact||(orderId&&!currentOrder)||(proformaId&&!currentProforma)||
        (currentOrder&&currentOrder.contactId!==currentContact.id)||
        (currentProforma&&currentProforma.contactId!==currentContact.id)||
        (currentOrder&&!['confirmed','in_progress'].includes(currentOrder.status))||
        (currentOrder&&currentOrder.currency!==currency)||(currentProforma&&currentProforma.currency!==currency)||
        (currentOrder&&!['credit','mixed'].includes(currentOrder.paymentMethod))||
        (currentProforma&&!['credit','mixed'].includes(currentProforma.selectedPaymentMethod))||
        !currentContact.paymentProfile?.allowedMethods?.includes('credit')||
        (currentOrder&&currentProforma&&currentOrder.proformaId!==currentProforma.id)){
        reservationError='مشتری یا سند فروش در زمان رزرو تغییر کرده است؛ دوباره بررسی کنید.';return;
      }
      const pendingOrder=currentOrder&&hasUnsettledOrderFinance(currentOrder,d.payments,d.cheques);
      const pendingProforma=currentProforma&&(
        d.payments.some(p=>p.proformaId===currentProforma.id&&p.contactId===currentContact.id&&p.verificationStatus==='pending')||
        d.cheques.some(ch=>(ch.status==='pending'||ch.status==='overdue')&&ch.paymentId&&
          d.payments.some(p=>p.id===ch.paymentId&&p.proformaId===currentProforma.id&&p.contactId===currentContact.id))
      );
      const alreadyReserved=d.creditReservations.some(r=>r.status==='reserved'&&
        ((orderId&&r.orderId===orderId)||(proformaId&&r.proformaId===proformaId)||
          (currentOrder?.proformaId&&r.proformaId===currentOrder.proformaId)));
      const liveEvidence=currentOrder
        ? orderFinancialEvidence(currentOrder,d.payments,d.creditReservations,d.cheques)
        : null;
      const livePayable=liveEvidence?.payableRials??(currentProforma?rialValue(currentProforma.payableAmount,currentProforma.currency)??0:0);
      const livePaid=liveEvidence?.verifiedPaidRials??(currentProforma
        ? verifiedSettlementTotal(d.payments,d.cheques,p=>p.proformaId===currentProforma.id&&p.contactId===currentContact.id)
        : 0);
      const liveRemaining=Math.max(0,livePayable-livePaid);
      const liveActiveReservations=d.creditReservations.filter(r=>r.contactId===currentContact.id&&r.status==='reserved')
        .reduce((sum,r)=>sum+(Number(r.amount)||0),0);
      const liveAvailableCredit=availableCredit({
        creditLimit:Number(currentContact.paymentProfile?.creditLimit)||0,
        creditUsed:Number(currentContact.paymentProfile?.creditUsed)||0,
        currentDebt:Number(currentContact.currentDebt)||0,
        activeReservationTotal:liveActiveReservations,
      });
      if(pendingOrder||pendingProforma||alreadyReserved||requestedRials===null||liveRemaining<=0||
        requestedRials!==liveRemaining||numAmt>liveAvailableCredit){
        reservationError='وضعیت مالی، مانده سفارش یا اعتبار مشتری همزمان تغییر کرده است؛ رزرو مجدداً محاسبه و ارسال شود.';return;
      }
      resv.customerName=currentContact.name;
      if(currentOrder){
        const nextReservations=[resv,...d.creditReservations];
        const evidence=orderFinancialEvidence(currentOrder,d.payments,nextReservations,d.cheques);
        const nextStatus=financialStatusFromEvidence(evidence);
        try{assertFinancialTransition(currentOrder.financialStatus,nextStatus);}
        catch(error){reservationError=(error as Error).message;return;}
        currentOrder.financialStatus=nextStatus;
        currentOrder.updatedAt=now;
      }
      d.creditReservations.unshift(resv);
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'credit_reserved',
        module: 'finance',
        entityId: resv.id,
        status: 'success',
        details: `رزرو اعتبار ${numAmt.toLocaleString()} برای ${currentContact.name}`,
      });
    });

    if(reservationError)return res.status(409).json({ok:false,code:'CREDIT_RESERVATION_REVALIDATION_FAILED',error:reservationError});
    res.status(201).json({ ok: true, data: resv });
  });

  router.patch('/api/crm/finance/credit-reservations/:id/release', requireStaffAuth, (req,res)=>{
    const ctx=req.staffAuth!;
    const allowed=ctx.isSuperAdmin||ctx.commercialLimits.canApproveCredit||hasStaffPermission(ctx,'finance','approve_credit');
    if(!allowed)return res.status(403).json({ok:false,code:'CREDIT_RELEASE_FORBIDDEN',error:'آزادسازی رزرو اعتبار فقط با مجوز تأیید اعتبار مالی مجاز است.'});
    const reason=String(req.body?.reason||'').trim();
    if(reason.length<5)return res.status(400).json({ok:false,code:'CREDIT_RELEASE_REASON_REQUIRED',error:'علت آزادسازی رزرو اعتبار را با حداقل پنج نویسه ثبت کنید.'});
    const before=crmRepo.read();
    const existing=before.creditReservations.find(r=>r.id===req.params.id);
    if(!existing)return res.status(404).json({ok:false,code:'CREDIT_RESERVATION_NOT_FOUND',error:'رزرو اعتبار یافت نشد.'});
    if(existing.status==='released')return res.json({ok:true,data:existing,deduplicated:true});
    if(existing.status!=='reserved')return res.status(409).json({ok:false,code:'CREDIT_RESERVATION_NOT_ACTIVE',error:'فقط رزرو فعال قابل آزادسازی است.'});
    const linkedOrder=existing.orderId?before.orders.find(o=>o.id===existing.orderId):undefined;
    if(existing.orderId&&!linkedOrder)return res.status(409).json({ok:false,code:'CREDIT_ORDER_NOT_FOUND',error:'سفارش مرجع رزرو اعتبار پیدا نشد.'});
    if(linkedOrder&&(linkedOrder.items.some(item=>Number(item.shippedQuantity||0)>0)||
      before.shipments.some(sh=>sh.orderId===linkedOrder.id&&['in_transit','delivered'].includes(sh.status)))){
      return res.status(409).json({ok:false,code:'CREDIT_RELEASE_AFTER_DISPATCH_FORBIDDEN',error:'پس از خروج فیزیکی کالا، آزادسازی اعتبار بدون رسیدگی مالی و اصلاح سند مجاز نیست.'});
    }
    const now=new Date().toISOString();
    let updated!:CreditReservationRecord;
    let releaseError:{code:string;message:string}|null=null;
    crmRepo.update(d=>{
      const reservation=d.creditReservations.find(r=>r.id===existing.id);
      if(!reservation){releaseError={code:'CREDIT_RESERVATION_NOT_FOUND',message:'رزرو اعتبار دیگر در دسترس نیست.'};return;}
      if(reservation.status==='released'){updated=reservation;return;}
      if(reservation.status!=='reserved'){releaseError={code:'CREDIT_RESERVATION_NOT_ACTIVE',message:'وضعیت رزرو همزمان تغییر کرده است.'};return;}
      const order=reservation.orderId?d.orders.find(o=>o.id===reservation.orderId):undefined;
      if(reservation.orderId&&!order){releaseError={code:'CREDIT_ORDER_NOT_FOUND',message:'سفارش مرجع رزرو اعتبار پیدا نشد.'};return;}
      if(order&&(order.items.some(item=>Number(item.shippedQuantity||0)>0)||
        d.shipments.some(sh=>sh.orderId===order.id&&['in_transit','delivered'].includes(sh.status)))){
        releaseError={code:'CREDIT_RELEASE_AFTER_DISPATCH_FORBIDDEN',message:'پس از خروج فیزیکی کالا، آزادسازی اعتبار بدون رسیدگی مالی و اصلاح سند مجاز نیست.'};return;
      }
      reservation.status='released';
      reservation.note=[reservation.note, 'آزادسازی: '+reason].filter(Boolean).join(' · ');
      reservation.updatedAt=now;
      if(order){
        const evidence=orderFinancialEvidence(order,d.payments,d.creditReservations,d.cheques);
        const nextStatus=financialStatusFromEvidence(evidence);
        assertFinancialTransition(order.financialStatus,nextStatus);
        order.financialStatus=nextStatus;
        order.updatedAt=now;
        order.history.unshift({id:'ohist-'+crypto.randomUUID(),action:'آزادسازی رزرو اعتبار '+reservation.id,actor:ctx.user.fullName,timestamp:formatPersianDateTime(),note:reason});
      }
      appendSecurityAuditLogInDb(d,{userId:ctx.user.id,userName:ctx.user.fullName,action:'credit_reservation_released',module:'finance',entityId:reservation.id,status:'success',reason,details:'آزادسازی رزرو اعتبار پس از بازبینی مالی'});
      updated=reservation;
    });
    if(releaseError)return res.status(409).json({ok:false,code:releaseError.code,error:releaseError.message});
    res.json({ok:true,data:updated});
  });

  // Issue final invoice from an Order (strictly checks financial approval & prevents duplicate invoice)
  router.post('/api/crm/orders/:id/issue-final-invoice', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const allowed =
      ctx.isSuperAdmin ||
      ctx.commercialLimits.canIssueFinalInvoice ||
      hasStaffPermission(ctx, 'invoices', 'issue_final_invoice');
    if (!allowed) {
      return res.status(403).json({
        ok: false,
        error: 'صدور فاکتور نهایی فروش فقط برای کاربران دارای مجوز صدور فاکتور قطعی مجاز است.',
      });
    }

    const db = crmRepo.read();
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) return res.status(404).json({ ok: false, error: 'سفارش یافت نشد.' });

    const existingInv = db.finalInvoices.find((inv) => inv.orderId === order.id || (order.proformaId && inv.proformaId === order.proformaId));
    if (existingInv) {
      return res.status(409).json({
        ok: false,
        code: 'DUPLICATE_INVOICE_PREVENTED',
        error: `برای این سفارش قبلاً فاکتور نهایی #${existingInv.invoiceSerial} صادر شده است.`,
        existingInvoice: existingInv,
      });
    }

    if (order.financialStatus !== 'paid' && order.financialStatus !== 'credit_approved') {
      return res.status(400).json({
        ok: false,
        code: 'PAYMENT_OR_CREDIT_REQUIRED',
        error: 'صدور فاکتور نهایی فقط پس از تایید پرداخت یا تایید اعتبار سفارش مجاز است.',
      });
    }
    const invoicePaymentMethod = ['cash', 'credit', 'check'].includes(String(order.paymentMethod))
      ? order.paymentMethod as PaymentMethodType
      : undefined;
    if (!invoicePaymentMethod) {
      return res.status(400).json({
        ok: false,
        code: 'PAYMENT_METHOD_UNRECORDED',
        error: 'روش پرداخت معتبر برای صدور فاکتور نهایی ثبت نشده است.',
      });
    }

    const now = new Date().toISOString();
    let createdInv!: FinalInvoiceRecord;

    crmRepo.update((d) => {
      const targetOrd = d.orders.find((o) => o.id === order.id)!;
      const serial = d.sellerProfile.nextInvoiceSerial++;
      createdInv = {
        id: `inv-${crypto.randomUUID()}`,
        invoiceSerial: serial,
        proformaId: targetOrd.proformaId || targetOrd.id,
        proformaSerial: targetOrd.proformaSerial || 0,
        orderId: targetOrd.id,
        externalOrderId: targetOrd.externalOrderId,
        contactId: targetOrd.contactId,
        dealId: targetOrd.dealId,
        assignedExpert: targetOrd.assignedExpert,
        source: targetOrd.channel === 'website_sanatpish' ? 'website_sanatpish' : 'manual',
        issueDateJalali: formatJalaliDate(),
        buyer: {
          name: targetOrd.customerName,
          companyName: targetOrd.companyName,
          phone: targetOrd.phone,
          mobile: targetOrd.phone,
          address: targetOrd.deliveryAddress,
        },
        items: JSON.parse(JSON.stringify(targetOrd.items)),
        subtotal: targetOrd.subtotal,
        additions: targetOrd.shippingCost,
        discount: targetOrd.discount,
        taxEnabled: targetOrd.taxEnabled,
        taxPercent: targetOrd.taxPercent,
        taxAmount: targetOrd.taxAmount,
        payableAmount: targetOrd.payableAmount,
        currency: targetOrd.currency,
        paymentMethod: invoicePaymentMethod,
        paidAmount: targetOrd.payableAmount,
        paidAt: formatPersianDateTime(),
        includeStamp: Boolean(req.body?.includeStamp),
        notes: req.body?.notes || targetOrd.notes || '',
        publishedToSiteStatus: 'pending_site_api',
        accountingStatus: d.accountingConfig?.baseUrl ? 'ready_for_accounting' : 'draft',
        createdAt: now,
        updatedAt: now,
      };
      d.finalInvoices.unshift(createdInv);
      targetOrd.finalInvoiceId = createdInv.id;
      targetOrd.updatedAt = now;
      targetOrd.history.unshift({
        id: `ohist-${crypto.randomUUID()}`,
        action: `صدور فاکتور نهایی #${serial} و کسر خودکار موجودی انبار (وضعیت حسابداری: ${createdInv.accountingStatus})`,
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
      });

      // Automatically deduct remaining unshipped item quantities from warehouse catalog stock
      for (const item of targetOrd.items) {
        const remainingToDeduct = Math.max(0, (Number(item.quantity) || 0) - (Number(item.shippedQuantity) || 0));
        if (remainingToDeduct <= 0) continue;
        const catIdx = d.priceListItems.findIndex(
          (ci) =>
            (item.sku && ci.sku.toLowerCase() === item.sku.toLowerCase()) ||
            ci.title.trim() === item.title.trim()
        );
        if (catIdx >= 0) {
          d.priceListItems[catIdx].stockQuantity = Math.max(
            0,
            (Number(d.priceListItems[catIdx].stockQuantity) || 0) - remainingToDeduct
          );
          d.priceListItems[catIdx].updatedAt = now;
        }
      }

      if (targetOrd.proformaId) {
        const pf = d.proformas.find((p) => p.id === targetOrd.proformaId);
        if (pf) {
          pf.status = 'final_invoice_issued';
          pf.finalInvoiceId = createdInv.id;
          pf.finalInvoiceSerial = serial;
          pf.finalizedAt = now;
        }
      }

      if (targetOrd.contactId) {
        appendCustomerEventInDb(d, {
          contactId: targetOrd.contactId,
          eventType: 'invoice',
          title: `صدور فاکتور نهایی #${serial} برای سفارش ${targetOrd.orderNumber}`,
          details: 'سند CRM ثبت شد (ثبت قطعی در حسابداری پس از اتصال و تایید حسابداری انجام می‌شود).',
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
          relatedInvoiceId: createdInv.id,
          relatedProformaId: targetOrd.proformaId,
        });
      }

      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'final_invoice_issued',
        module: 'invoices',
        entityType: 'final_invoice',
        entityId: createdInv.id,
        status: 'success',
        details: `فاکتور #${serial} برای سفارش ${targetOrd.orderNumber}`,
      });
    });

    res.status(201).json({ ok: true, data: createdInv });
  });

  // ==================== 2. WAREHOUSE & SUPPLY COORDINATION ====================
  router.get('/api/crm/supply', requireStaffAuth, requirePermission('supply', 'view'), (_req, res) => {
    res.json({ ok: true, data: crmRepo.read().supplyRequests });
  });

  router.post('/api/crm/supply', requireStaffAuth, requirePermission('supply', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const { orderId, inquiryId, proformaId, sku, title, requestedQty, supplierName, responseNote } = req.body || {};
    if (!orderId) return res.status(400).json({ ok: false, code: 'SUPPLY_ORDER_REQUIRED', error: 'درخواست بررسی موجودی باید به سفارش مرتبط باشد.' });
    const db = crmRepo.read();
    const order = db.orders.find((entry) => entry.id === orderId);
    if (!order) return res.status(404).json({ ok: false, code: 'SUPPLY_ORDER_NOT_FOUND', error: 'سفارش مرتبط یافت نشد.' });
    const matchingLines = order.items.filter((line) => (sku && line.sku === String(sku).trim()) || (title && line.title === String(title).trim()));
    const matchingLine = matchingLines[0];
    const quantity = Number(requestedQty);
    if (matchingLines.length !== 1 || !matchingLine || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > Number(matchingLine.quantity) - Number(matchingLine.suppliedQuantity || 0)) {
      return res.status(400).json({ ok: false, code: 'SUPPLY_ITEM_INVALID', error: 'کالا و تعداد باید با قلم تحویل‌نشدهٔ همان سفارش منطبق باشد.' });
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
        sku: matchingLine.sku,
        title: matchingLine.title,
        requestedQty: quantity,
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

  router.patch('/api/crm/supply/:id', requireStaffAuth, requirePermission('supply', 'edit'), async (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const existingSupply = db.supplyRequests.find((s) => s.id === req.params.id);
    if (!existingSupply) return res.status(404).json({ ok: false, error: 'درخواست تامین یافت نشد.' });
    const patch = req.body || {};
    const validSupplyStatuses = ['needs_check', 'available', 'reserved', 'shortage', 'needs_procurement', 'procuring', 'ready_for_delivery', 'out_of_stock'];
    if (patch.status !== undefined && !validSupplyStatuses.includes(String(patch.status))) return res.status(400).json({ ok: false, code: 'SUPPLY_STATUS_INVALID', error: 'وضعیت تأمین معتبر نیست.' });
    const supplyTransitions: Record<string, string[]> = {
      needs_check: ['available', 'shortage', 'needs_procurement', 'procuring', 'out_of_stock'],
      available: ['reserved', 'ready_for_delivery', 'shortage', 'procuring'],
      reserved: ['ready_for_delivery', 'shortage'],
      shortage: ['needs_procurement', 'procuring', 'available', 'out_of_stock'],
      needs_procurement: ['procuring', 'out_of_stock'],
      procuring: ['available', 'shortage', 'out_of_stock'],
      out_of_stock: ['procuring', 'available'],
      ready_for_delivery: ['reserved', 'shortage'],
    };
    if (patch.status !== undefined && patch.status !== existingSupply.status && !(supplyTransitions[existingSupply.status] || []).includes(String(patch.status))) {
      return res.status(409).json({ ok: false, code: 'SUPPLY_TRANSITION_INVALID', error: 'تغییر مرحلهٔ بررسی، تأمین و آمادگی انبار به این وضعیت مجاز نیست.' });
    }
    for (const key of ['availableQty', 'reservedQty'] as const) {
      if (patch[key] !== undefined && (!Number.isSafeInteger(Number(patch[key])) || Number(patch[key]) < 0)) return res.status(400).json({ ok: false, code: 'SUPPLY_QUANTITY_INVALID', error: 'تعداد موجودی و رزرو باید عدد صحیح نامنفی باشد.' });
    }
    const nextAvailable = patch.availableQty === undefined ? Number(existingSupply.availableQty || 0) : Number(patch.availableQty);
    const nextReserved = patch.reservedQty === undefined ? Number(existingSupply.reservedQty || 0) : Number(patch.reservedQty);
    const nextStatus = patch.status ?? existingSupply.status;
    if (nextStatus === 'available' && nextAvailable < Number(existingSupply.requestedQty)) return res.status(409).json({ ok: false, code: 'SUPPLY_AVAILABLE_QUANTITY_REQUIRED', error: 'برای اعلام موجودی، تعداد قابل‌دسترس باید نیاز سفارش را پوشش دهد.' });
    if (['reserved', 'ready_for_delivery'].includes(nextStatus) && nextReserved < Number(existingSupply.requestedQty)) return res.status(409).json({ ok: false, code: 'SUPPLY_RESERVATION_REQUIRED', error: 'برای رزرو یا آمادگی تحویل، رزرو کامل تعداد درخواستی الزامی است.' });
    if(['available','reserved','ready_for_delivery'].includes(nextStatus)){
      const gate=await checkSepidarSale(db,{items:[{sku:existingSupply.sku,quantity:nextStatus==='available'?nextAvailable:nextReserved}],resources:['stock']});
      if(!gate.ok)return res.status(409).json(gate);
    }
    const now = new Date().toISOString();
    let updated!: SupplyRequestRecord;
    crmRepo.update((d) => {
      const item = d.supplyRequests.find((s) => s.id === req.params.id)!;
      if (patch.status !== undefined) item.status = patch.status;
      if (patch.availableQty !== undefined) item.availableQty = Number(patch.availableQty);
      if (patch.reservedQty !== undefined) item.reservedQty = Number(patch.reservedQty);
      if (patch.reservationExpiresAt !== undefined) item.reservationExpiresAt = String(patch.reservationExpiresAt);
      if (patch.expectedSupplyDate !== undefined) item.expectedSupplyDate = String(patch.expectedSupplyDate);
      if (patch.supplierName !== undefined) item.supplierName = String(patch.supplierName);
      if (patch.responseNote !== undefined) item.responseNote = String(patch.responseNote);
      item.stockSource = 'warehouse_checked';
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
            if (item.reservedQty !== undefined) matchingLine.suppliedQuantity = item.reservedQty;
          }
          if (item.status === 'shortage' || item.status === 'out_of_stock' || item.status === 'needs_procurement') {
            assertSupplyTransition(ord.supplyStatus, 'shortage');
            ord.supplyStatus = 'shortage';
          } else if (item.status === 'procuring') {
            assertSupplyTransition(ord.supplyStatus, 'procuring');
            ord.supplyStatus = 'procuring';
          } else if (item.status === 'ready_for_delivery' || item.status === 'available' || item.status === 'reserved') {
            const allReady = ord.items.every((li) =>
              ['available', 'reserved', 'ready_for_delivery'].includes(li.supplyStatus)
            );
            const nextSupply = allReady ? 'ready' : 'partial_ready';
            assertSupplyTransition(ord.supplyStatus, nextSupply);
            ord.supplyStatus = nextSupply;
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
    if (method === 'in_person_pickup') {
      if (order.supplyStatus !== 'ready') {
        return res.status(409).json({ ok: false, code: 'PICKUP_NOT_READY', error: 'تحویل حضوری فقط پس از ثبت آمادگی کامل انبار مجاز است.' });
      }
    } else if (!String(carrierName || '').trim() || !String(trackingCode || '').trim()) {
      return res.status(400).json({ ok: false, code: 'SHIPMENT_TRACKING_REQUIRED', error: 'برای ارسال بیرونی، نام حمل‌کننده و کد رهگیری واقعی الزامی است.' });
    }
    // Exit authorization (after method-specific checks so their contracts stay unchanged): financial clearance AND firm warehouse reservation AND active order. Preparation alone is not enough.
    assertExitOrderAndFinance({
      order,
      proforma: order.proformaId ? db.proformas.find((p) => p.id === order.proformaId) : undefined,
      hasActiveShipments: false,
      evidence: orderFinancialEvidence(order, db.payments, db.creditReservations, db.cheques),
    });
    const requestedItems = Array.isArray(items) && items.length > 0 ? items : order.items
      .filter((line) => Number(line.quantity) - Number(line.shippedQuantity || 0) > 0)
      .map((line) => ({ orderItemId: line.id, sku: line.sku, title: line.title,
        quantity: Number(line.quantity) - Number(line.shippedQuantity || 0) }));
    if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
      return res.status(409).json({ ok: false, code: 'NO_REMAINING_ITEMS', error: 'برای این سفارش کالای تحویل‌نشده‌ای باقی نمانده است.' });
    }
    const reservedByLine = new Map<string, number>();
    for (const shipment of db.shipments.filter((entry) => entry.orderId === order.id && entry.status !== 'cancelled' && entry.status !== 'delivered')) {
      for (const entry of shipment.items || []) {
        const key = entry.orderItemId || `sku:${entry.sku}`;
        reservedByLine.set(key, (reservedByLine.get(key) || 0) + Number(entry.quantity || 0));
      }
    }
    const shipItems: { orderItemId: string; sku: string; title: string; quantity: number }[] = [];
    const seenLines = new Set<string>();
    for (const raw of requestedItems) {
      const rawId = String(raw?.orderItemId || '');
      const rawSku = String(raw?.sku || '');
      const line = order.items.find((candidate) => (rawId && candidate.id === rawId) || (rawSku && candidate.sku === rawSku));
      const quantity = Number(raw?.quantity);
      if (!line || !Number.isSafeInteger(quantity) || quantity < 1 || (rawId && rawId !== line.id) ||
          (rawSku && rawSku !== line.sku) || seenLines.has(line.id)) {
        return res.status(400).json({ ok: false, code: 'INVALID_SHIPMENT_ITEM', error: 'اقلام مرسوله باید به‌صورت یکتا و دقیقاً از اقلام همین سفارش انتخاب شوند.' });
      }
      const reserved = reservedByLine.get(line.id) || reservedByLine.get(`sku:${line.sku}`) || 0;
      const remaining = Number(line.quantity) - Number(line.shippedQuantity || 0) - reserved;
      if (quantity > remaining) {
        return res.status(409).json({ ok: false, code: 'SHIPMENT_QUANTITY_EXCEEDED', error: `تعداد انتخابی کالای «${line.title}» از باقیماندهٔ قابل ارسال بیشتر است.` });
      }
      if(sepidarSalesRequired(process.env)&&(
        !['reserved','ready_for_delivery'].includes(line.supplyStatus)||
        quantity>Number(line.suppliedQuantity||0)-Number(line.shippedQuantity||0)-reserved)){
        return res.status(409).json({ok:false,code:'SHIPMENT_RESERVATION_REQUIRED',error:'ارسال فقط به میزان رزرو تأییدشده انبار امکان‌پذیر است.'});
      }
      seenLines.add(line.id);
      shipItems.push({ orderItemId: line.id, sku: line.sku, title: line.title, quantity });
    }

    // Warehouse firm reservation is checked after per-line reservation so line-level codes keep precedence.
    assertExitWarehouseReserved({
      order,
      proforma: order.proformaId ? db.proformas.find((p) => p.id === order.proformaId) : undefined,
      hasActiveShipments: false,
      evidence: orderFinancialEvidence(order, db.payments, db.creditReservations, db.cheques),
    });
    const now = new Date().toISOString();
    let created!: ShipmentRecord;

    crmRepo.update((d) => {
      const targetOrd = d.orders.find((o) => o.id === order.id)!;
      // Authoritative exit authorization inside the write transaction (same snapshot as the shipment insert).
      const exitCtx = {
        order: targetOrd,
        proforma: targetOrd.proformaId ? d.proformas.find((p) => p.id === targetOrd.proformaId) : undefined,
        hasActiveShipments: false,
        evidence: orderFinancialEvidence(targetOrd, d.payments, d.creditReservations, d.cheques),
      };
      assertExitOrderAndFinance(exitCtx);
      assertExitWarehouseReserved(exitCtx);
      // Revalidate selected quantities against the authoritative snapshot.
      for (const selected of shipItems) {
        const line = targetOrd.items.find(li=>li.id===selected.orderItemId);
        const reserved = d.shipments.filter(entry=>entry.orderId===targetOrd.id&&entry.status!=='cancelled'&&entry.status!=='delivered').flatMap(entry=>entry.items||[]).filter(entry=>entry.orderItemId===selected.orderItemId||(!entry.orderItemId&&entry.sku===selected.sku)).reduce((sum,entry)=>sum+Number(entry.quantity||0),0);
        if (!line || selected.quantity > Number(line.quantity)-Number(line.shippedQuantity||0)-reserved) throw new OrderWorkflowError(409,'SHIPMENT_QUANTITY_EXCEEDED','مانده قابل ارسال تغییر کرده است؛ اقلام را دوباره بررسی کنید.');
        if (sepidarSalesRequired(process.env)&&(!['reserved','ready_for_delivery'].includes(line.supplyStatus)||selected.quantity>Number(line.suppliedQuantity||0)-Number(line.shippedQuantity||0)-reserved)) throw new OrderWorkflowError(409,'SHIPMENT_RESERVATION_REQUIRED','رزرو تأییدشده انبار برای این اقلام کافی نیست.');
      }
      const isPartial = targetOrd.items.some((li) => {
        const reserved = d.shipments.filter((entry) => entry.orderId === targetOrd.id && entry.status !== 'cancelled' && entry.status !== 'delivered')
          .flatMap((entry) => entry.items || []).filter((entry) => entry.orderItemId === li.id).reduce((sum, entry) => sum + Number(entry.quantity || 0), 0);
        const selected = shipItems.filter((entry) => entry.orderItemId === li.id).reduce((sum, entry) => sum + entry.quantity, 0);
        return Number(li.shippedQuantity || 0) + reserved + selected < Number(li.quantity);
      });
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
        // Creation does not authorize departure; that requires the shipment-specific exit check.
        status: 'ready',
        isPartial,
        items: shipItems,
        createdBy: ctx.user.fullName,
        createdAt: now,
        updatedAt: now,
      };
      d.shipments.unshift(created);

      const nextShipping = 'ready_to_ship';
      assertShippingTransition(targetOrd.shippingStatus, nextShipping);
      targetOrd.shippingStatus = nextShipping;
      if (targetOrd.status !== 'in_progress') {
        assertOrderStatusTransition({
          order: targetOrd,
          proforma: targetOrd.proformaId ? d.proformas.find((p) => p.id === targetOrd.proformaId) : undefined,
          hasActiveShipments: false,
        }, 'in_progress');
        targetOrd.status = 'in_progress';
      }
      targetOrd.updatedAt = now;
      targetOrd.history.unshift({
        id: `ohist-${crypto.randomUUID()}`,
        action: `ثبت مرسوله ${created.code} (در انتظار کنترل خروج؛ ${isPartial ? 'جزئی' : 'کامل'})`,
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
        note: trackingCode ? `کد رهگیری: ${trackingCode}` : undefined,
      });
    });

    res.status(201).json({ ok: true, data: created });
  });

  // Departure gate: the final warehouse control is read from PostgreSQL before the snapshot update.
  // The snapshot mutator is synchronous, so the verdict is resolved here and handed over in res.locals.
  // Fails closed when PostgreSQL is not enabled: exit checks are stored only there.
  const shipmentExitGate = (req: any, res: any, next: any) => {
    const current = crmRepo.read().shipments.find((s) => s.id === req.params.id);
    const target = req.body?.status;
    const departing = (target === 'in_transit' || target === 'delivered')
      && current !== undefined && current.status !== 'in_transit' && current.status !== 'delivered';
    if (!departing) { res.locals.exitCheckPassed = false; return next(); }
    // Without PostgreSQL no exit check can exist, so the departure is refused by the normal gate (409).
    if (!databaseEnabled()) { res.locals.exitCheckPassed = false; return next(); }
    transaction((c) => latestExitCheckPassed(c, req.params.id))
      .then((passed) => { res.locals.exitCheckPassed = passed; next(); })
      .catch(next);
  };

  router.patch('/api/crm/shipments/:id', requireStaffAuth, requirePermission('shipping', 'edit'), shipmentExitGate, (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const existingShipment = db.shipments.find((s) => s.id === req.params.id);
    if (!existingShipment) {
      return res.status(404).json({ ok: false, error: 'مرسوله یافت نشد.' });
    }
    const patch = req.body || {};
    if(patch.status==='delivered')return res.status(409).json({ok:false,code:'DELIVERY_EVIDENCE_REQUIRED',error:'تحویل قطعی باید از مسیر ثبت مدرک، زمان و مقدار واقعی تحویل انجام شود.'});
    const allowedTransitions: Record<string, string[]> = {
      preparing: ['ready', 'delayed', 'cancelled'],
      ready: existingShipment.method === 'in_person_pickup' ? ['delivered', 'delayed', 'cancelled'] : ['in_transit', 'delayed', 'cancelled'],
      in_transit: ['delivered', 'delayed'],
      delayed: existingShipment.method === 'in_person_pickup' ? ['ready', 'delivered', 'cancelled'] : ['in_transit', 'delivered', 'cancelled'],
      delivered: [],
      cancelled: [],
    };
    if (patch.status !== undefined && patch.status !== existingShipment.status && !(allowedTransitions[existingShipment.status] || []).includes(String(patch.status))) {
      return res.status(409).json({ ok: false, code: 'INVALID_SHIPMENT_TRANSITION', error: `تغییر وضعیت مرسوله از «${existingShipment.status}» به «${patch.status}» مجاز نیست.` });
    }
    if (patch.status === 'delayed' && !String(patch.delayReason || existingShipment.delayReason || '').trim()) {
      return res.status(400).json({ ok: false, code: 'SHIPMENT_DELAY_REASON_REQUIRED', error: 'برای ثبت تأخیر، علت آن را وارد کنید.' });
    }
    if (patch.status === 'in_transit' && existingShipment.method !== 'in_person_pickup' &&
      !(patch.trackingCode || existingShipment.trackingCode) ) {
      return res.status(400).json({ ok: false, code: 'SHIPMENT_TRACKING_REQUIRED', error: 'پیش از حرکت مرسوله، کد رهگیری واقعی ثبت شود.' });
    }
    const now = new Date().toISOString();
    let updated!: ShipmentRecord;
    crmRepo.update((d) => {
      const shp = d.shipments.find((s) => s.id === req.params.id)!;
      const p = patch;
      const exitChecks = res.locals.exitCheckPassed ? [{ shipment_id: shp.id, status: 'passed', checked_at: now }] : [];
      // Leaving the warehouse (in transit or handed over) requires a passed final control for this shipment.
      if ((p.status === 'in_transit' || p.status === 'delivered') && shp.status !== 'in_transit' && shp.status !== 'delivered') {
        assertShipmentExitCheckPassed(shp.id, exitChecks);
        const linked = d.orders.find(o=>o.id===shp.orderId);
        if(!linked) throw new OrderWorkflowError(409,'ORDER_NOT_FOUND','سفارش مرسوله یافت نشد.');
        const exitCtx={order:linked,hasActiveShipments:true,evidence:orderFinancialEvidence(linked,d.payments,d.creditReservations,d.cheques)};
        assertExitOrderAndFinance(exitCtx);
        assertExitWarehouseReserved(exitCtx);
      }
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
        // shippedQuantity and physical stock are committed once by dispatchShipment; delivery only records proof.
        if (shp.status === 'ready') {
          assertShippingTransition(ord.shippingStatus, 'ready_to_ship');
          ord.shippingStatus = 'ready_to_ship';
        } else if (shp.status === 'in_transit' && p.status === 'in_transit') {
          const departed = d.shipments.filter(entry=>entry.orderId===ord.id&&entry.status==='in_transit').flatMap(entry=>entry.items||[]);
          const fullyDispatched = ord.items.every(line=>Number(line.shippedQuantity||0)+departed.filter(item=>item.orderItemId===line.id).reduce((sum,item)=>sum+Number(item.quantity||0),0)>=Number(line.quantity));
          const nextShipping = fullyDispatched ? 'shipped' : 'partially_shipped';
          assertShippingTransition(ord.shippingStatus,nextShipping);
          ord.shippingStatus=nextShipping;
        } else if (shp.status === 'delayed') {
          assertShippingTransition(ord.shippingStatus, 'delayed');
          ord.shippingStatus = 'delayed';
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

  const physicalReturn=(type:string)=>['partial_return','full_return','exchange'].includes(type);
  router.post('/api/crm/returns', requireStaffAuth, requirePermission('returns', 'create'), async(req, res) => {
    const ctx=req.staffAuth!;
    const {type='partial_return',orderId,proformaId,invoiceId,contactId,customerName,items=[],reasonCategory='mismatch',
      reasonDetails='',technicalInspectionNote,refundAmount}=req.body||{};
    if(!['partial_return','full_return','exchange','order_cancel','proforma_cancel'].includes(type)||
      !['defect','mismatch','customer_change','shipping_damage','delay','other'].includes(reasonCategory)||
      !String(reasonDetails||'').trim()){
      return res.status(400).json({ok:false,code:'RETURN_REQUEST_INVALID',error:'نوع درخواست، علت و شرح مرجوعی یا لغو باید معتبر باشد.'});
    }
    const db=crmRepo.read();
    const order=orderId?db.orders.find(o=>o.id===orderId):undefined;
    const proforma=proformaId?db.proformas.find(p=>p.id===proformaId):undefined;
    if((orderId&&!order)||(proformaId&&!proforma)||(!order&&type!=='proforma_cancel')||(!order&&!proforma)||
      (order&&proforma&&order.proformaId!==proforma.id)||
      (order&&invoiceId&&order.finalInvoiceId!==invoiceId)||(contactId&&contactId!==(order?.contactId??proforma?.contactId))){
      return res.status(409).json({ok:false,code:'RETURN_DOCUMENT_LINK_INVALID',error:'درخواست باید به سند فروش و مشتری همان سند مرتبط باشد.'});
    }
    if(!order&&invoiceId)return res.status(409).json({ok:false,code:'RETURN_DOCUMENT_LINK_INVALID'});
    const normalizedItems:ReturnRequestRecord['items']=[];
    if(physicalReturn(type)){
      if(!order||!Array.isArray(items)||!items.length)return res.status(400).json({ok:false,code:'RETURN_ITEMS_REQUIRED',error:'اقلام تحویل‌شده را برای مرجوعی انتخاب کنید.'});
      const seen=new Set<string>();
      for(const raw of items){
        const sku=String(raw?.sku||'').trim();
        const matches=order.items.filter(li=>li.sku===sku);
        const line=matches[0];
        const quantity=Number(raw?.quantity);
        if(!sku||matches.length!==1||!line||seen.has(sku)||!Number.isSafeInteger(quantity)||quantity<1)
          return res.status(400).json({ok:false,code:'RETURN_ITEM_INVALID',error:'هر قلم مرجوعی باید به‌صورت یکتا از همین سفارش انتخاب شود.'});
        // Authoritative delivered quantity and competing pending claims are checked under the PostgreSQL SKU lock below.
        seen.add(sku);
        normalizedItems.push({sku,title:line.title,quantity,unitPrice:line.unitPrice});
      }
    }else if(type==='order_cancel'&&order&&(order.financialStatus!=='unpaid'||order.finalInvoiceId||
      order.items.some(li=>Number(li.shippedQuantity||0)>0)||db.shipments.some(s=>s.orderId===order.id&&s.status!=='cancelled'))){
      return res.status(409).json({ok:false,code:'ORDER_CANCEL_REVIEW_REQUIRED',error:'لغو مستقیم سفارش دارای پرداخت، سند قطعی یا ارسال مجاز نیست؛ پرونده مالی و خدمات پس از فروش باید بررسی شود.'});
    }else if(type==='proforma_cancel'&&(!proforma||order||!['inquiry_new','proforma_draft','proforma_sent','revision_requested'].includes(proforma.status))){
      return res.status(409).json({ok:false,code:'PROFORMA_CANCEL_REVIEW_REQUIRED',error:'لغو مستقیم فقط برای پیش‌فاکتور بدون تأیید و پرداخت مجاز است.'});
    }
    // A proposed refund is only a request. Canonical item price comes from the
    // locked order; taxes/discounts and actual credit notes require finance review.
    const maximum=physicalReturn(type)?Math.min(order!.payableAmount,normalizedItems.reduce((sum,it)=>sum+it.quantity*it.unitPrice,0)):0;
    const requestedRefund=refundAmount===undefined?0:Number(refundAmount);
    if(!Number.isSafeInteger(requestedRefund)||requestedRefund<0||requestedRefund>maximum){
      return res.status(400).json({ok:false,code:'RETURN_REFUND_INVALID',error:'مبلغ پیشنهادی بازگشت باید نامنفی و حداکثر در محدوده مبلغ کالای انتخاب‌شده باشد.'});
    }
    const returnId='ret-'+crypto.randomUUID();
    if(physicalReturn(type)){
      if(!databaseEnabled())return res.status(503).json({ok:false,code:'RETURN_WAREHOUSE_DATABASE_REQUIRED',error:'درخواست مرجوعی فیزیکی بدون دفتر تراکنشی PostgreSQL مجاز نیست.'});
      try{
        await transaction(client=>claimCustomerReturn(client,{returnId,orderId:String(order!.id),contactId:String(order!.contactId||''),items:normalizedItems.map(item=>({sku:item.sku,quantity:item.quantity})),actorUserId:ctx.user.id,actorName:ctx.user.fullName,fullReturn:type==='full_return'}));
      }catch(error:any){
        return res.status(error?.status||503).json({ok:false,code:error?.code||'RETURN_CLAIM_FAILED',error:error?.message||'رزرو مقدار تحویل‌شده برای مرجوعی انجام نشد.'});
      }
    }
    const now=new Date().toISOString();
    let created!:ReturnRequestRecord;
    crmRepo.update(d=>{
      const ord=order?d.orders.find(o=>o.id===order.id):undefined;
      const seq=d.returns.length+9001;
      created={id:returnId,code:'RET-'+seq,type,orderId:ord?.id,orderNumber:ord?.orderNumber,
        proformaId:proforma?.id||ord?.proformaId,invoiceId:ord?.finalInvoiceId,contactId:ord?.contactId??proforma?.contactId,
        customerName:String(ord?.customerName||proforma?.buyer.name||customerName||'مشتری').trim(),
        items:normalizedItems,reasonCategory,reasonDetails:String(reasonDetails).trim(),
        technicalInspectionNote:technicalInspectionNote?String(technicalInspectionNote).trim():undefined,
        resolution:'pending',status:'open',refundAmount:requestedRefund,quantityApplied:false,
        createdBy:ctx.user.fullName,createdAt:now,updatedAt:now};
      d.returns.unshift(created);
      if(ord){
        ord.history.unshift({id:'ohist-'+crypto.randomUUID(),action:'ثبت درخواست '+created.code+' — در انتظار بررسی',actor:ctx.user.fullName,
          timestamp:formatPersianDateTime(),note:created.reasonDetails});
        ord.updatedAt=now;
      }
      if(created.contactId)appendCustomerEventInDb(d,{contactId:created.contactId,eventType:'support',
        title:'ثبت درخواست مرجوعی/لغو '+created.code,details:created.reasonDetails,actor:ctx.user.fullName,sourceSystem:'crm'});
    });
    res.status(201).json({ok:true,data:created});
  });

  router.post('/api/crm/returns/:id/warehouse-receipt',requireStaffAuth,requirePermission('returns', 'edit'),async(req,res)=>{
    const ctx=req.staffAuth!;
    if(!databaseEnabled())return res.status(503).json({ok:false,code:'RETURN_WAREHOUSE_DATABASE_REQUIRED',error:'دریافت کالای مرجوعی بدون پایگاه داده عملیاتی انبار مجاز نیست.'});
    const db=crmRepo.read(),existing=db.returns.find(r=>r.id===req.params.id);
    if(!existing)return res.status(404).json({ok:false,code:'RETURN_NOT_FOUND',error:'درخواست مرجوعی یافت نشد.'});
    const visibleContacts=new Set(filterRecordsByDataScope(ctx,db.contacts,db).map(c=>String(c.id)));
    const visibleOrders=new Set(filterRecordsByDataScope(ctx,db.orders,db).map(o=>String(o.id)));
    if(!existing.contactId||!visibleContacts.has(String(existing.contactId))||(existing.orderId&&!visibleOrders.has(String(existing.orderId))))
      return res.status(404).json({ok:false,code:'RETURN_NOT_FOUND',error:'درخواست مرجوعی یافت نشد.'});
    if(!physicalReturn(existing.type)||!existing.orderId||!existing.contactId||existing.quantityApplied===undefined)
      return res.status(409).json({ok:false,code:'RETURN_WAREHOUSE_LINK_INVALID',error:'مرجوعی فیزیکی باید به سفارش و مشتری معتبر و درخواست جدید متصل باشد.'});
    const order=db.orders.find(o=>o.id===existing.orderId&&o.contactId===existing.contactId);
    if(!order)return res.status(409).json({ok:false,code:'RETURN_ORDER_LINK_INVALID',error:'سفارش مرجع با مشتری درخواست تطبیق ندارد.'});
    const items:{sku:string;quantity:number}[]=[];
    for(const item of existing.items){
      const lines=order.items.filter(line=>line.sku===item.sku);
      if(lines.length!==1)return res.status(409).json({ok:false,code:'RETURN_ORDER_LINE_AMBIGUOUS',error:'قلم مرجوعی در سفارش یکتا نیست؛ دریافت انبار متوقف شد.'});
      items.push({sku:item.sku,quantity:item.quantity});
    }
    try{
      const prior=await transaction(client=>readCustomerReturnReceipt(client,{returnId:existing.id,items}));
      if(prior)return res.json({ok:true,data:{...prior,deduplicated:true}});
      if(existing.status!=='approved')return res.status(409).json({ok:false,code:'RETURN_APPROVAL_REQUIRED',error:'ابتدا درخواست مرجوعی باید توسط مسئول مجاز تأیید شود.'});
      const receipt=await transaction(client=>receiveCustomerReturn(client,{returnId:existing.id,orderId:existing.orderId!,contactId:existing.contactId!,items,actorUserId:ctx.user.id,actorName:ctx.user.fullName}));
      const confirmed=await transaction(client=>readCustomerReturnReceipt(client,{returnId:existing.id,items}));
      if(!confirmed)return res.status(503).json({ok:false,code:'RETURN_RECEIPT_CONFIRMATION_FAILED',error:'رسید انبار پس از ثبت قابل تأیید نیست؛ تکمیل مرجوعی متوقف شد.'});
      const now=new Date().toISOString();
      let updated!:ReturnRequestRecord;
      let conflict=false;
      crmRepo.update(d=>{
        const live=d.returns.find(r=>r.id===existing.id);
        if(!live){conflict=true;return;}
        if(live.status!=='approved'||live.quantityApplied!==false){conflict=true;return;}
        // Receipt evidence lives in the PostgreSQL stock ledger and quarantine reservation.
        // These response-only fields are intentionally not treated as persisted CRM columns.
        live.warehouseReceiptAt=confirmed.receivedAt;
        live.warehouseReceiptItems=confirmed.items;
        live.updatedAt=now;updated=live;
        appendSecurityAuditLogInDb(d,{userId:ctx.user.id,userName:ctx.user.fullName,action:'customer_return_received',module:'returns',entityId:live.id,status:'success',details:'دریافت فیزیکی مرجوعی '+live.code+' و انتقال به قرنطینه انبار'});
        appendCustomerEventInDb(d,{contactId:live.contactId!,eventType:'support',title:'دریافت فیزیکی مرجوعی '+live.code,details:'کالا در قرنطینه انبار ثبت شد و تا پایان بازرسی قابل فروش نیست.',actor:ctx.user.fullName,sourceSystem:'crm'});
      });
      if(conflict)return res.status(409).json({ok:false,code:'RETURN_STATE_CHANGED',error:'وضعیت درخواست همزمان تغییر کرده است؛ رسید انبار ثبت شده و باید پرونده را تازه‌سازی کنید.'});
      return res.json({ok:true,data:{...updated,receivedAt:confirmed.receivedAt,items:confirmed.items,deduplicated:receipt.items.length>0&&receipt.items.every((item:any)=>item.deduplicated===true)}});
    }catch(error:any){
      return res.status(error?.status||503).json({ok:false,code:error?.code||'RETURN_WAREHOUSE_RECEIPT_FAILED',error:error?.message||'ثبت دریافت و قرنطینه مرجوعی انجام نشد.'});
    }
  });

  router.patch('/api/crm/returns/:id', requireStaffAuth, requirePermission('returns', 'approve'), async(req, res) => {
    const ctx=req.staffAuth!;
    const db=crmRepo.read();
    const existing=db.returns.find(r=>r.id===req.params.id);
    if(!existing)return res.status(404).json({ok:false,error:'درخواست مرجوعی یافت نشد.'});
    const p=req.body||{};
    const nextStatus=p.status??existing.status;
    if(nextStatus==='rejected'&&physicalReturn(existing.type)&&databaseEnabled()){
      try{
        const alreadyReceived=await transaction(client=>readCustomerReturnReceipt(client,{returnId:existing.id,items:existing.items}));
        if(alreadyReceived)return res.status(409).json({ok:false,code:'RETURN_ALREADY_RECEIVED_INSPECTION_REQUIRED',error:'کالای مرجوعی فیزیکی دریافت و قرنطینه شده است؛ رد مستقیم درخواست مجاز نیست و باید نتیجه بازرسی و تعیین تکلیف ثبت شود.'});
      }catch(error:any){return res.status(error?.status||503).json({ok:false,code:error?.code||'RETURN_RECEIPT_EVIDENCE_READ_FAILED',error:'مدرک دریافت مرجوعی قابل بررسی نیست؛ تصمیم رد متوقف شد.'});}
    }
    const needsReceiptEvidence=nextStatus==='completed'&&physicalReturn(existing.type)&&!existing.quantityApplied;
    if(needsReceiptEvidence&&!databaseEnabled())return res.status(503).json({ok:false,code:'RETURN_WAREHOUSE_DATABASE_REQUIRED',error:'تکمیل مرجوعی فیزیکی بدون دفتر انبار PostgreSQL مجاز نیست.'});
    let receiptEvidence:Awaited<ReturnType<typeof readCustomerReturnReceipt>>=null;
    if(needsReceiptEvidence){
      try{receiptEvidence=await transaction(client=>readCustomerReturnReceipt(client,{returnId:existing.id,items:existing.items}));}
      catch(error:any){return res.status(error?.status||503).json({ok:false,code:error?.code||'RETURN_RECEIPT_EVIDENCE_READ_FAILED',error:error?.message||'مدرک دریافت انبار قابل بررسی نیست؛ تکمیل مرجوعی متوقف شد.'});}
    }
    const nextResolution=p.resolution??existing.resolution;
    const transitions:Record<string,string[]>={open:['inspecting','approved','rejected'],inspecting:['approved','rejected'],approved:['completed','rejected'],completed:[],rejected:[]};
    if(!['pending','exchange','refund_requested','accounting_credit_note','rejected'].includes(nextResolution)||
      (nextStatus!==existing.status&&!(transitions[existing.status]||[]).includes(nextStatus))){
      return res.status(409).json({ok:false,code:'RETURN_TRANSITION_INVALID',error:'تغییر مرحله مرجوعی مجاز نیست.'});
    }
    if(existing.status==='completed'||existing.status==='rejected'){
      if(nextStatus===existing.status&&nextResolution===existing.resolution)return res.json({ok:true,data:existing,deduplicated:true});
      return res.status(409).json({ok:false,code:'RETURN_ALREADY_DECIDED',error:'درخواست نهایی‌شده قابل بازنویسی نیست.'});
    }
    if(physicalReturn(existing.type)&&existing.quantityApplied===undefined){
      return res.status(409).json({ok:false,code:'LEGACY_RETURN_RECONCILIATION_REQUIRED',error:'این درخواست قدیمی است و تعداد قبلاً ممکن است اعمال شده باشد؛ ابتدا تطبیق دستی لازم است.'});
    }
    if(['approved','completed'].includes(nextStatus)&&['pending','rejected'].includes(nextResolution)){
      return res.status(409).json({ok:false,code:'RETURN_RESOLUTION_REQUIRED',error:'قبل از تأیید، نتیجه رسیدگی را مشخص کنید.'});
    }
    if(nextStatus==='rejected'&&nextResolution!=='rejected'){
      return res.status(409).json({ok:false,code:'RETURN_RESOLUTION_REQUIRED',error:'برای رد درخواست، نتیجه رد شده را ثبت کنید.'});
    }
    const priorOrder=existing.orderId?db.orders.find(o=>o.id===existing.orderId):undefined;
    const priorProforma=existing.proformaId?db.proformas.find(pf=>pf.id===existing.proformaId):undefined;
    if(nextStatus==='completed'&&physicalReturn(existing.type)&&!existing.quantityApplied){
      if(!receiptEvidence)return res.status(409).json({ok:false,code:'RETURN_WAREHOUSE_RECEIPT_REQUIRED',error:'ابتدا دریافت فیزیکی کالا در انبار و ثبت قرنطینه را انجام دهید.'});
      if(!String(p.technicalInspectionNote||existing.technicalInspectionNote||'').trim()){
        return res.status(400).json({ok:false,code:'RETURN_RECEIPT_REQUIRED',error:'ثبت توضیحات دریافت و بررسی کالای برگشتی الزامی است.'});
      }
      for(const item of existing.items){
        const lines=priorOrder?.items.filter(li=>li.sku===item.sku)||[];
        if(lines.length!==1||!Number.isSafeInteger(item.quantity)||item.quantity<1||
          item.quantity>Number(lines[0].shippedQuantity||0)-Number(lines[0].returnedQuantity||0)){
          return res.status(409).json({ok:false,code:'RETURN_QUANTITY_EXCEEDED',error:'اقلام برگشتی با باقیمانده تحویل‌شده سازگار نیست.'});
        }
      }
    }
    if(nextStatus==='completed'&&existing.type==='order_cancel'&&(!priorOrder||priorOrder.financialStatus!=='unpaid'||priorOrder.finalInvoiceId||
      priorOrder.items.some(li=>Number(li.shippedQuantity||0)>0)||db.shipments.some(s=>s.orderId===priorOrder.id&&s.status!=='cancelled'))){
      return res.status(409).json({ok:false,code:'ORDER_CANCEL_REVIEW_REQUIRED',error:'شرایط سفارش تغییر کرده و لغو مستقیم مجاز نیست.'});
    }
    if(nextStatus==='completed'&&existing.type==='proforma_cancel'&&(!priorProforma||
      !['inquiry_new','proforma_draft','proforma_sent','revision_requested'].includes(priorProforma.status)||
      db.orders.some(o=>o.proformaId===priorProforma.id&&o.status!=='cancelled'))){
      return res.status(409).json({ok:false,code:'PROFORMA_CANCEL_REVIEW_REQUIRED',error:'شرایط پیش‌فاکتور تغییر کرده و لغو مستقیم مجاز نیست.'});
    }
    const now=new Date().toISOString();
    let updated!:ReturnRequestRecord;
    let returnErr:{code:string;message:string}|null=null;
    crmRepo.update(d=>{
      const ret=d.returns.find(r=>r.id===existing.id);
      if(!ret){returnErr={code:'RETURN_NOT_FOUND',message:'درخواست مرجوعی دیگر در دسترس نیست.'};return;}
      if(ret.status!==existing.status||ret.quantityApplied!==existing.quantityApplied){
        returnErr={code:'RETURN_STATE_CHANGED',message:'وضعیت درخواست همزمان تغییر کرده است؛ پرونده را تازه‌سازی و دوباره بررسی کنید.'};return;
      }
      const liveTransitions:Record<string,string[]>={open:['inspecting','approved','rejected'],inspecting:['approved','rejected'],approved:['completed','rejected'],completed:[],rejected:[]};
      if(nextStatus!==ret.status&&!(liveTransitions[ret.status]||[]).includes(nextStatus)){
        returnErr={code:'RETURN_TRANSITION_INVALID',message:'مرحله مرجوعی در زمان ثبت تغییر کرده و این انتقال دیگر مجاز نیست.'};return;
      }
      const ord=d.orders.find(o=>o.id===ret.orderId);
      const pf=ret.proformaId?d.proformas.find(item=>item.id===ret.proformaId):undefined;
      if(receiptEvidence){ret.warehouseReceiptAt=receiptEvidence.receivedAt;ret.warehouseReceiptItems=receiptEvidence.items;}
      if(nextStatus==='completed'&&physicalReturn(ret.type)&&!ret.quantityApplied){
        if(!receiptEvidence&&!ret.warehouseReceiptAt){returnErr={code:'RETURN_WAREHOUSE_RECEIPT_REQUIRED',message:'ابتدا دریافت فیزیکی کالا در انبار و ثبت قرنطینه را انجام دهید.'};return;}
        if(!String(p.technicalInspectionNote||ret.technicalInspectionNote||'').trim()){
          returnErr={code:'RETURN_RECEIPT_REQUIRED',message:'ثبت توضیحات دریافت و بررسی کالای برگشتی الزامی است.'};return;
        }
        if(!ord){returnErr={code:'RETURN_ORDER_NOT_FOUND',message:'سفارش مرجوعی یافت نشد.'};return;}
        // PostgreSQL delivery evidence and active return claims are the authoritative quantity guard.
      }
      if(nextStatus==='completed'&&ret.type==='order_cancel'){
        if(!ord||ord.financialStatus!=='unpaid'||ord.finalInvoiceId||
          ord.items.some(li=>Number(li.shippedQuantity||0)>0)||
          d.shipments.some(sh=>sh.orderId===ord.id&&sh.status!=='cancelled')){
          returnErr={code:'ORDER_CANCEL_REVIEW_REQUIRED',message:'شرایط سفارش تغییر کرده و لغو مستقیم مجاز نیست.'};return;
        }
        try{
          assertOrderStatusTransition({order:ord,proforma:undefined,hasActiveShipments:d.shipments.some(sh=>sh.orderId===ord.id&&sh.status!=='cancelled'&&sh.status!=='delivered')},'cancelled');
        }catch(error){
          returnErr={code:(error as OrderWorkflowError).code||'ORDER_CANCEL_REVIEW_REQUIRED',message:(error as Error).message};return;
        }
      }
      if(nextStatus==='completed'&&ret.type==='proforma_cancel'&&(!pf||
        !['inquiry_new','proforma_draft','proforma_sent','revision_requested'].includes(pf.status)||
        d.orders.some(o=>o.proformaId===pf.id&&o.status!=='cancelled'))){
        returnErr={code:'PROFORMA_CANCEL_REVIEW_REQUIRED',message:'شرایط پیش‌فاکتور تغییر کرده و لغو مستقیم مجاز نیست.'};return;
      }
      ret.status=nextStatus;ret.resolution=nextResolution;
      if(p.technicalInspectionNote!==undefined)ret.technicalInspectionNote=String(p.technicalInspectionNote);
      if(p.satisfactionFollowupNote!==undefined)ret.satisfactionFollowupNote=String(p.satisfactionFollowupNote);
      ret.decidedBy=ctx.user.fullName;ret.updatedAt=now;
      if(ret.status==='completed'){
        if(ord&&physicalReturn(ret.type)&&ret.quantityApplied===false){
          for(const item of ret.items){
            const line=ord.items.find(li=>li.sku===item.sku)!;
            line.returnedQuantity=Number(line.returnedQuantity||0)+item.quantity;
          }
          ret.quantityApplied=true;
          ord.history.unshift({id:'ohist-'+crypto.randomUUID(),action:'دریافت واقعی کالای برگشتی '+ret.code,actor:ctx.user.fullName,timestamp:formatPersianDateTime()});
          ord.updatedAt=now;
        }
        if(ord&&ret.type==='order_cancel'){ord.status='cancelled';ord.updatedAt=now;}
        if(ret.type==='proforma_cancel'&&pf){pf.status='rejected';pf.updatedAt=now;}
        if(ord){
          for(const comm of d.commissionRecords.filter(c=>c.orderId===ord.id&&c.status!=='paid')){
            if(ret.type==='full_return'||ret.type==='order_cancel')comm.status='voided_return';
            comm.note='نیازمند بررسی مالی مرجوعی '+ret.code;comm.updatedAt=now;
          }
          if(ret.invoiceId&&ret.resolution!=='exchange'){
            const inv=d.finalInvoices.find(i=>i.id===ret.invoiceId);
            if(inv){inv.accountingStatus='needs_revision';inv.voidedReason='درخواست سند اصلاحی/برگشتی '+ret.code;inv.updatedAt=now;}
          }
        }
      }
      updated=ret;
      appendSecurityAuditLogInDb(d,{userId:ctx.user.id,userName:ctx.user.fullName,action:'return_decided',module:'returns',
        entityId:ret.id,status:'success',details:'تصمیم مرجوعی '+ret.code+': '+ret.status+' / '+ret.resolution});
    });
    if(returnErr)return res.status(409).json({ok:false,code:returnErr.code,error:returnErr.message});
    if(updated.status==='rejected'&&physicalReturn(updated.type)&&updated.orderId&&updated.contactId&&databaseEnabled()){
      try{await transaction(client=>releaseCustomerReturnClaim(client,{returnId:updated.id,orderId:updated.orderId!,contactId:updated.contactId!,
        items:updated.items.map(item=>({sku:item.sku,quantity:item.quantity})),actorUserId:ctx.user.id,actorName:ctx.user.fullName,reason:'درخواست مرجوعی رد شد'}));}
      catch{return res.status(503).json({ok:false,code:'RETURN_CLAIM_RELEASE_PENDING',error:'درخواست رد شد، اما آزادسازی رزرو مرجوعی نیازمند رسیدگی مجدد است.'});}
    }
    res.json({ok:true,data:updated});
  });

  // Maps workflow violations raised inside transactional mutators to explicit HTTP errors.
  router.use((err: unknown, _req: any, res: any, next: any) => {
    if (err instanceof OrderWorkflowError) return res.status(err.httpStatus).json({ ok: false, code: err.code, error: err.message });
    next(err);
  });
  return router;
}
