import { assertOrderStatusTransition, OrderWorkflowError } from '../orderWorkflow.ts';
import { orderFinancialEvidence } from '../orderFinancialEvidence.ts';
import { isProformaExpired, orderFinancialStatus, rialValue, verifiedPaymentTotal } from '../salesLifecycle.ts';
import {checkSepidarSale,sepidarSalesRequired} from '../sepidarSalesGate.ts';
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
  validateProformaStatusTransition,
} from '../db.ts';
import {
  checkCommercialAuthority,
  filterRecordsByDataScope,
  hasStaffPermission,
  requirePermission,
  requireStaffAuth,
} from '../auth.ts';
import { normalizeDigits } from '../security.ts';
import { isVerifiedWebsiteInquiryChannel } from '../../shared/inquiryChannels.ts';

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
    if (isVerifiedWebsiteInquiryChannel(channel)) {
      return res.status(403).json({ ok: false, code: 'WEBSITE_INQUIRY_SOURCE_PROTECTED', error: 'درخواست‌های سایت فقط از مسیر همگام‌سازی تأییدشده سایت وارد می‌شوند.' });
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

  // Convert inquiry directly into Deal + Draft Proforma
  router.post('/api/crm/inquiries/:id/convert', requireStaffAuth, requirePermission('proformas', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const target = db.inquiries.find((i) => i.id === req.params.id);
    if (!target) return res.status(404).json({ ok: false, error: 'درخواست یافت نشد.' });

    if (target.proformaId) {
      const existingPf = db.proformas.find((p) => p.id === target.proformaId);
      if (!existingPf) return res.status(409).json({ ok: false, code: 'INQUIRY_PROFORMA_LINK_INVALID', error: 'پیوند پیش‌فاکتور قبلی نیاز به بررسی دارد.' });
      return res.json({ ok: true, alreadyConverted: true, proforma: existingPf, inquiry: target });
    }

    if (target.status === 'cancelled') return res.status(409).json({ ok: false, code: 'INQUIRY_CANCELLED', error: 'درخواست لغوشده قابل تبدیل نیست.' });
    const now = new Date().toISOString();
    const currency = (req.body?.currency || db.systemSettings.defaultCurrency || 'TOMAN') as 'TOMAN' | 'IRR';
    const taxEnabled = db.sellerProfile.defaultTaxEnabled;
    const taxPercent = db.sellerProfile.defaultTaxPercent ?? 10;
    const calc = computeProformaFinancials({
      items: target.items,
      taxEnabled,
      taxPercent,
    });

    let createdProforma!: ProformaRecord;
    let createdDeal!: DealRecord;

    crmRepo.update((d) => {
      const inq = d.inquiries.find((i) => i.id === req.params.id)!;
      const serial = d.sellerProfile.nextProformaSerial++;
      const validityDays = 1;
      const pipeline = d.pipelines[0];
      const stage = pipeline?.stages[0];
      const allowedPaymentMethods = d.contacts.find((contact) => contact.id === inq.contactId)?.paymentProfile?.allowedMethods || [];

      createdDeal = {
        id: `deal-${crypto.randomUUID()}`,
        code: Math.floor(10000 + Math.random() * 89999),
        title: `معامله ${inq.code} - ${inq.customerName}`,
        contactId: inq.contactId,
        customerName: inq.customerName,
        companyName: inq.companyName,
        amount: calc.payableAmount,
        currency,
        stageId: stage?.id || 'negotiation',
        stageName: stage?.title || 'بررسی نیاز مشتری',
        pipelineId: pipeline?.id || 'pipeline-site',
        pipelineName: pipeline?.name || 'کاریز فروش',
        status: 'Pending',
        source: inq.channel === 'website_sanatpish' ? 'website_sanatpish' : 'manual',
        createdAt: formatPersianDateTime(),
        updatedAt: now,
        phone: inq.phone,
        owner: inq.assignedExpert || ctx.user.fullName,
        creator: ctx.user.fullName,
        notes: inq.notes,
      };
      d.deals.unshift(createdDeal);

      createdProforma = {
        id: `pf-${crypto.randomUUID()}`,
        sourceSystem: 'crm',
        externalInquiryId: inq.sourceSystem === 'sanatpish' ? inq.externalId : undefined,
        externalCustomerId: d.contacts.find(contact => contact.id === inq.contactId)?.externalId,
        proformaSerial: serial,
        dealId: createdDeal.id,
        contactId: inq.contactId,
        assignedExpert: inq.assignedExpert || ctx.user.fullName,
        source: inq.channel === 'website_sanatpish' ? 'website_sanatpish' : 'manual',
        status: 'proforma_draft',
        issueDateJalali: formatJalaliDate(),
        validUntilJalali: formatJalaliDate(addDaysToDate(validityDays)),
        validityDays,
        buyer: {
          name: inq.customerName,
          companyName: inq.companyName,
          phone: inq.phone,
          mobile: inq.phone,
        },
        ...calc,
        currency,
        salesTermMode: allowedPaymentMethods.length === 1 && allowedPaymentMethods[0] === 'cash' ? 'cash' : 'non_cash',
        allowedPaymentMethods,
        notes: inq.notes || '',
        includeStampOnFinalInvoice: false,
        timeline: [
          {
            id: `ptl-${crypto.randomUUID()}`,
            action: `ایجاد پیش‌فاکتور #${serial} از درخواست ${inq.code}`,
            actor: ctx.user.fullName,
            timestamp: formatPersianDateTime(),
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      d.proformas.unshift(createdProforma);

      inq.dealId = createdDeal.id;
      inq.proformaId = createdProforma.id;
      inq.status = 'converted';
      inq.updatedAt = now;
      inq.revision = (inq.revision || 1) + 1;
      inq.history.unshift({
        id: `hist-${crypto.randomUUID()}`,
        action: `تبدیل به معامله و پیش‌فاکتور #${serial}`,
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
      });
    });

    res.status(201).json({ ok: true, proforma: createdProforma, deal: createdDeal });
  });

  // ==================== 2. QUICK IN-PERSON SALE & UNIFIED ORDERS ====================
  router.post('/api/crm/quick-sale', requireStaffAuth, requirePermission('orders', 'create'), async (req, res) => {
    const ctx = req.staffAuth!;
    const {
      contactId,
      newCustomer,
      channel = 'in_person',
      items = [],
      currency = 'TOMAN',
      discount = 0,
      discountPercent = 0,
      taxEnabled,
      taxPercent,
      shippingCost = 0,
      paymentMethod,
      paymentLegs = [],
      requestedDeliveryDate,
      deliveryAddress,
      notes = '',
      createOrderDirectly = true,
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ ok: false, error: 'حداقل یک قلم کالا باید در فروش ثبت شود.' });
    }

    const db = crmRepo.read();
    if (!paymentMethod || !['cash', 'bank_transfer', 'credit', 'check', 'installment', 'agreed', 'mixed'].includes(paymentMethod)) {
      return res.status(400).json({ ok: false, code: 'PAYMENT_METHOD_REQUIRED', error: 'روش پرداخت را پیش از ثبت فروش سریع صریحاً انتخاب کنید.' });
    }
    const requestedLegs = Array.isArray(paymentLegs) ? paymentLegs : [];
    if ((paymentMethod === 'mixed' && !requestedLegs.length) || requestedLegs.some((leg: any) => Number(leg?.amount) > 0 && !leg?.method)) {
      return res.status(400).json({ ok: false, code: 'PAYMENT_LEG_METHOD_REQUIRED', error: 'روش هر بخش از پرداخت ترکیبی باید صریحاً انتخاب شود.' });
    }
    if (paymentMethod === 'credit' || paymentMethod === 'check' || requestedLegs.some((leg: any) => ['credit', 'check'].includes(leg?.method))) {
      const contact = contactId ? db.contacts.find((c) => c.id === contactId) : undefined;
      const requestedMethods = new Set([paymentMethod, ...requestedLegs.map((leg: any) => leg?.method)]);
      const unauthorized = [...requestedMethods].find((method) =>
        ['credit', 'check'].includes(String(method)) && !contact?.paymentProfile?.allowedMethods?.includes(method as any)
      );
      if (unauthorized) {
        return res.status(422).json({ ok: false, code: 'CUSTOMER_PAYMENT_PERMISSION_REQUIRED', error: 'اعتبار یا چک فقط با مجوز فعال ثبت‌شده در پرونده مشتری مجاز است.' });
      }
    }
    const existingContact=contactId?db.contacts.find(contact=>contact.id===contactId&&!contact.isArchived):undefined;
    if(contactId&&!existingContact)return res.status(404).json({ok:false,code:'CUSTOMER_NOT_FOUND',error:'پرونده مشتری معتبر پیدا نشد.'});
    const defaultGrade=!existingContact&&newCustomer?.name?db.priceLists.find(list=>list.isDefault&&list.isActive):undefined;
    const assignedPriceListId=existingContact?.priceListId||defaultGrade?.id;
    const assignedGrade=assignedPriceListId?db.priceLists.find(list=>list.id===assignedPriceListId&&list.isActive):undefined;
    if(!assignedGrade||!['A','B','C','D','E'].includes(String(assignedGrade.code).toUpperCase()))return res.status(409).json({ok:false,code:'CUSTOMER_PRICE_GRADE_REQUIRED',error:'مشتری باید گرید قیمت فعال و مشخص داشته باشد؛ گرید پیش‌فرض غیرفعال یا ناموجود پذیرفته نیست.'});
    const pricedInputItems:any[]=[];
    for(const item of items){
      const sku=typeof item.sku==='string'?item.sku.trim():'';
      const matches=sku?db.priceListItems.filter(candidate=>candidate.sku===sku&&candidate.isActive):[];
      const catalogItem=matches.length===1?matches[0]:undefined;
      if(!catalogItem)return res.status(409).json({ok:false,code:'PRICE_ITEM_NOT_FOUND',error:`کالای ${sku||'نامشخص'} در مرجع فعال CRM تطبیق یکتا ندارد.`});
      const quantity=Number(item.quantity);
      if(!Number.isFinite(quantity)||quantity<=0)return res.status(422).json({ok:false,code:'ORDER_ITEM_QUANTITY_INVALID',error:'تعداد هر قلم باید عدد مثبت و معتبر باشد.'});
      const rawPrice=catalogItem.prices?.[assignedPriceListId!];
      const unitPrice=Number(rawPrice);
      if(rawPrice===undefined||rawPrice===null||!Number.isFinite(unitPrice)||unitPrice<=0){
        return res.status(409).json({ok:false,code:'GRADE_PRICE_UNAVAILABLE',error:`قیمت گرید ${assignedGrade.code} برای کالای ${catalogItem.sku} موجود نیست؛ قیمت پایه یا گرید دیگر جایگزین نمی‌شود.`});
      }
      pricedInputItems.push({...item,id:catalogItem.id,sku:catalogItem.sku,title:catalogItem.title,unit:catalogItem.unit,quantity,unitPrice});
    }
    if(pricedInputItems.length!==items.length||!pricedInputItems.length)return res.status(409).json({ok:false,code:'ORDER_PRICE_INCOMPLETE',error:'همه اقلام باید در گرید اختصاصی مشتری قیمت معتبر داشته باشند.'});
    if(createOrderDirectly) {
      const gate=await checkSepidarSale(db,{items:pricedInputItems,resources:['prices','stock'],creditContactId:contactId,
        requireCredit:paymentMethod==='credit'||requestedLegs.some((leg:any)=>leg?.method==='credit')});
      if(!gate.ok)return res.status(409).json(gate);
    }
    const effTaxEnabled = taxEnabled !== undefined ? Boolean(taxEnabled) : db.sellerProfile.defaultTaxEnabled;
    const effTaxPercent = taxPercent !== undefined ? Number(taxPercent) : db.sellerProfile.defaultTaxPercent ?? 10;

    // Enforce tax change permission if deviating from seller default
    if (
      (effTaxEnabled !== db.sellerProfile.defaultTaxEnabled || effTaxPercent !== db.sellerProfile.defaultTaxPercent) &&
      !ctx.isSuperAdmin &&
      !hasStaffPermission(ctx, 'proformas', 'approve')
    ) {
      return res.status(403).json({
        ok: false,
        error: 'تغییر یا حذف نرخ مالیات پیش‌فرض نیازمند مجوز مدیریتی است.',
      });
    }

    const calc = computeProformaFinancials({
      items:pricedInputItems,
      discount: Number(discount) || 0,
      taxEnabled: effTaxEnabled,
      taxPercent: effTaxPercent,
    });
    const effShipping = Math.max(0, Number(shippingCost) || 0);
    const totalPayable = calc.payableAmount + effShipping;

    // Effective discount percentage check against employee's commercial authority
    const effectiveDiscPct =
      Number(discountPercent) > 0
        ? Number(discountPercent)
        : calc.subtotal > 0
          ? Math.round(((calc.discount || 0) / calc.subtotal) * 1000) / 10
          : 0;
    const maxItemDisc = Math.max(0, ...calc.items.map((it) => it.discountPercent || 0));
    const highestDisc = Math.max(effectiveDiscPct, maxItemDisc);

    const authCheck = checkCommercialAuthority(ctx, {
      discountPercent: highestDisc,
      dealAmount: totalPayable,
    });

    // Mixed payment exact-sum validation
    let normalizedLegs: PaymentAllocationLeg[] = [];
    if (paymentMethod === 'mixed' || (Array.isArray(paymentLegs) && paymentLegs.length > 0)) {
      normalizedLegs = (paymentLegs as any[]).filter((leg) => Number(leg?.amount) > 0).map((leg) => ({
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
      if (legsSum !== totalPayable) {
        return res.status(400).json({
          ok: false,
          error: `جمع بخش‌های پرداخت ترکیبی (${legsSum.toLocaleString()}) باید دقیقاً برابر مبلغ قابل پرداخت (${totalPayable.toLocaleString()}) باشد.`,
        });
      }
    } else {
      normalizedLegs = [
        {
          id: `pleg-${crypto.randomUUID()}`,
          method: paymentMethod === 'mixed' ? 'cash' : paymentMethod,
          amount: totalPayable,
          status: 'pending',
        },
      ];
    }

    const now = new Date().toISOString();
    let createdContact: ContactRecord | undefined;
    let createdDeal!: DealRecord;
    let createdProforma!: ProformaRecord;
    let createdOrder: OrderRecord | undefined;
    let approvalRequest: any = null;

    crmRepo.update((d) => {
      let contact = contactId ? d.contacts.find((c) => c.id === contactId) : undefined;
      if (!contact && newCustomer && newCustomer.name) {
        const defaultPl = d.priceLists.find((p) => p.isDefault && p.isActive);
        contact = {
          id: `cnt-${crypto.randomUUID()}`,
          sourceSystem: 'crm',
          name: String(newCustomer.name).trim(),
          type: newCustomer.companyName ? 'company' : 'person',
          companyName: newCustomer.companyName ? String(newCustomer.companyName).trim() : undefined,
          mobile: normalizeDigits(String(newCustomer.mobile || '')),
          phone: normalizeDigits(String(newCustomer.phone || '')),
          nationalOrEconomicId: normalizeDigits(String(newCustomer.nationalOrEconomicId || '')),
          city: newCustomer.city ? String(newCustomer.city).trim() : undefined,
          address: newCustomer.address ? String(newCustomer.address).trim() : undefined,
          owner: ctx.user.fullName,
          categories: ['فروش حضوری'],
          priceListId: defaultPl?.id,
          gradeCode: defaultPl?.code || 'E',
          paymentProfile: {
            allowedMethods: [],
            defaultMethod: 'cash',
            cashDiscountPercent: 0,
            creditLimit: 0,
            creditUsed: 0,
            creditTermDays: 0,
            checkLimit: 0,
            checkMaxDays: 0,
            activeChecksCount: 0,
            activeChecksAmount: 0,
          },
          portalAccount: {
            enabled: false,
            siteUrl: d.websiteIntegration.siteUrl,
            username: '',
            status: 'not_created',
          },
          createdAtDate: formatJalaliDate(),
          rawDate: now,
          updatedAt: now,
        };
        d.contacts.unshift(contact);
        createdContact = contact;
      }

      const buyerName = contact?.name || String(newCustomer?.name || 'مشتری حضوری');
      const allowedPaymentMethods = [...new Set([...(contact?.paymentProfile?.allowedMethods || []), 'cash'])] as ('cash' | 'credit' | 'check')[];
      const pipeline = d.pipelines[0];
      const stage = pipeline?.stages[Math.min(2, (pipeline?.stages.length || 1) - 1)] || pipeline?.stages[0];

      createdDeal = {
        id: `deal-${crypto.randomUUID()}`,
        code: Math.floor(10000 + Math.random() * 89999),
        title: `فروش ${channel === 'in_person' ? 'حضوری' : 'سریع'} — ${buyerName}`,
        contactId: contact?.id,
        customerName: buyerName,
        companyName: contact?.companyName,
        priceListId: contact?.priceListId,
        gradeCode: contact?.gradeCode,
        paymentMethod,
        amount: totalPayable,
        currency,
        stageId: stage?.id || 'pricing',
        stageName: stage?.title || 'پیش‌فاکتور',
        pipelineId: pipeline?.id || 'pipeline-site',
        pipelineName: pipeline?.name || 'کاریز فروش',
        status: 'Pending',
        source: 'manual',
        createdAt: formatPersianDateTime(),
        updatedAt: now,
        phone: contact?.mobile || contact?.phone,
        owner: ctx.user.fullName,
        creator: ctx.user.fullName,
        notes,
      };
      d.deals.unshift(createdDeal);

      const serial = d.sellerProfile.nextProformaSerial++;
      const validityDays = 1;

      createdProforma = {
        id: `pf-${crypto.randomUUID()}`,
        sourceSystem: 'crm',
        proformaSerial: serial,
        dealId: createdDeal.id,
        contactId: contact?.id,
        assignedExpert: ctx.user.fullName,
        source: 'manual',
        status: authCheck.allowed ? 'customer_approved' : 'proforma_draft',
        issueDateJalali: formatJalaliDate(),
        validUntilJalali: formatJalaliDate(addDaysToDate(validityDays)),
        validityDays,
        buyer: {
          name: buyerName,
          companyName: contact?.companyName,
          economicCode: contact?.nationalOrEconomicId,
          phone: contact?.phone,
          mobile: contact?.mobile,
          address: deliveryAddress || contact?.address,
        },
        ...calc,
        additions: effShipping,
        payableAmount: totalPayable,
        currency: currency === 'IRR' ? 'IRR' : 'TOMAN',
        salesTermMode: paymentMethod === 'cash' || paymentMethod === 'bank_transfer' ? 'cash' : 'non_cash',
        allowedPaymentMethods,
        selectedPaymentMethod: ['cash', 'credit', 'check'].includes(paymentMethod) ? paymentMethod : undefined,
        notes,
        includeStampOnFinalInvoice: false,
        timeline: [
          {
            id: `ptl-${crypto.randomUUID()}`,
            action: `ثبت فروش سریع و پیش‌فاکتور #${serial}`,
            actor: ctx.user.fullName,
            timestamp: formatPersianDateTime(),
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      d.proformas.unshift(createdProforma);

      if (!authCheck.allowed) {
        approvalRequest = {
          id: `apr-${crypto.randomUUID()}`,
          type: authCheck.violationType || 'discount_limit',
          status: 'pending',
          entityType: 'proforma',
          entityId: createdProforma.id,
          entityTitle: `پیش‌فاکتور #${serial} — ${buyerName}`,
          requestedByUserId: ctx.user.id,
          requestedByName: ctx.user.fullName,
          reason: authCheck.message || 'تجاوز از سقف اختیار تجاری کارشناس',
          requestedValue: authCheck.requestedValue,
          allowedLimit: authCheck.allowedLimit,
          createdAt: now,
          updatedAt: now,
        };
        d.approvalRequests.unshift(approvalRequest);
        d.notifications.unshift({
          id: `ntf-${crypto.randomUUID()}`,
          title: `نیاز به تایید مدیریتی: ${approvalRequest.entityTitle}`,
          body: approvalRequest.reason,
          severity: 'urgent',
          targetModule: 'staff',
          relatedEntityId: approvalRequest.id,
          isRead: false,
          createdAt: now,
        });
      } else if (createOrderDirectly) {
        const orderSeq = d.orders.length + 3001;
        const orderItems: OrderItemRecord[] = calc.items.map((it) => ({
          ...it,
          suppliedQuantity: 0,
          shippedQuantity: 0,
          returnedQuantity: 0,
          supplyStatus: 'needs_check',
        }));

        createdOrder = {
          id: `ord-${crypto.randomUUID()}`,
          orderNumber: `ORD-${orderSeq}`,
          sourceSystem: 'crm',
          channel: channel as SalesChannelType,
          contactId: contact?.id,
          customerName: buyerName,
          companyName: contact?.companyName,
          phone: contact?.mobile || contact?.phone,
          dealId: createdDeal.id,
          proformaId: createdProforma.id,
          proformaSerial: serial,
          assignedUserId: ctx.user.id,
          assignedExpert: ctx.user.fullName,
          items: orderItems,
          currency: currency === 'IRR' ? 'IRR' : 'TOMAN',
          subtotal: calc.subtotal,
          discount: calc.discount,
          taxEnabled: calc.taxEnabled,
          taxPercent: calc.taxPercent,
          taxAmount: calc.taxAmount,
          shippingCost: effShipping,
          payableAmount: totalPayable,
          paymentTermsSummary: `${paymentMethod} (${normalizedLegs.length} بخش)`,
          paymentMethod,
          paymentLegs: normalizedLegs,
          financialStatus: 'unpaid',
          supplyStatus: 'pending_check',
          shippingStatus: 'not_shipped',
          status: 'confirmed',
          priceLocked: true,
          requestedDeliveryDate: requestedDeliveryDate || undefined,
          deliveryAddress: deliveryAddress || contact?.address || '',
          notes,
          history: [
            {
              id: `ohist-${crypto.randomUUID()}`,
              action: `ایجاد سفارش ${`ORD-${orderSeq}`} از مسیر فروش سریع`,
              actor: ctx.user.fullName,
              timestamp: formatPersianDateTime(),
            },
          ],
          createdBy: ctx.user.fullName,
          createdAt: now,
          updatedAt: now,
          revision: 1,
        };
        d.orders.unshift(createdOrder);
      }

      if (contact) {
        appendCustomerEventInDb(d, {
          contactId: contact.id,
          eventType: createdOrder ? 'order' : 'proforma',
          title: createdOrder
            ? `ثبت سفارش ${createdOrder.orderNumber} (پیش‌فاکتور #${serial})`
            : `پیش‌فاکتور #${serial} در انتظار تایید مدیر`,
          details: `مبلغ قابل پرداخت: ${totalPayable.toLocaleString()} ${currency === 'TOMAN' ? 'تومان' : 'ریال'}`,
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
          relatedProformaId: createdProforma.id,
          relatedDealId: createdDeal.id,
        });
      }
    });

    res.status(approvalRequest ? 202 : 201).json({
      ok: true,
      requiresManagerApproval: Boolean(approvalRequest),
      approvalRequest,
      contact: createdContact,
      deal: createdDeal,
      proforma: createdProforma,
      order: createdOrder,
    });
  });

  // ==================== 3. ORDERS MANAGEMENT ====================
  router.get('/api/crm/orders', requireStaffAuth, requirePermission('orders', 'view'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    res.json({ ok: true, data: filterRecordsByDataScope(ctx, db.orders, db) });
  });

  // Create order from approved proforma (strictly prevents duplicate orders for same proforma)
  router.post('/api/crm/orders/from-proforma/:proformaId', requireStaffAuth, requirePermission('orders', 'create'), async (req, res, next) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const pf = db.proformas.find((p) => p.id === req.params.proformaId);
    if (!pf) return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });

    const existingOrder = db.orders.find((o) => o.proformaId === pf.id && o.status !== 'cancelled');
    if (existingOrder) {
      return res.status(409).json({
        ok: false,
        code: 'DUPLICATE_ORDER_PREVENTED',
        error: `برای پیش‌فاکتور #${pf.proformaSerial} قبلاً سفارش ${existingOrder.orderNumber} ثبت شده است.`,
        existingOrder,
      });
    }

    // A settled quote remains convertible even after its quotation deadline.
    if (pf.status !== 'payment_completed' && isProformaExpired(pf)) {
      return res.status(400).json({ ok: false, code: 'PROFORMA_EXPIRED', error: 'امکان تبدیل پیش‌فاکتور منقضی یا ردشده به سفارش وجود ندارد.' });
    }
    if (!['customer_approved', 'payment_completed'].includes(pf.status)) {
      return res.status(409).json({ ok: false, code: 'PROFORMA_APPROVAL_REQUIRED', error: 'ابتدا پیش‌فاکتور باید توسط مشتری تایید شود.' });
    }
    const selectedPaymentMethod = req.body?.paymentMethod || pf.selectedPaymentMethod;
    if (!selectedPaymentMethod) {
      return res.status(400).json({ ok: false, code: 'PAYMENT_METHOD_REQUIRED', error: 'روش پرداخت ثبت نشده است؛ پیش از تبدیل پیش‌فاکتور به سفارش، روش واقعی را مشخص کنید.' });
    }
    if (pf.status === 'payment_completed' && pf.selectedPaymentMethod && selectedPaymentMethod !== pf.selectedPaymentMethod) {
      return res.status(409).json({ ok: false, code: 'PAYMENT_METHOD_CONFLICT', error: 'روش پرداخت سفارش باید با پرداخت تاییدشده یکسان باشد.' });
    }
    const linkedContact = pf.contactId ? db.contacts.find((contact) => contact.id === pf.contactId) : undefined;
    const permittedMethods = new Set([...(linkedContact?.paymentProfile?.allowedMethods || pf.allowedPaymentMethods || []), 'cash']);
    if ((selectedPaymentMethod === 'credit' || selectedPaymentMethod === 'check') && !linkedContact?.paymentProfile?.allowedMethods?.includes(selectedPaymentMethod)) {
      return res.status(422).json({ ok: false, code: 'CUSTOMER_PAYMENT_PERMISSION_REQUIRED', error: 'اعتبار یا چک فقط با مجوز فعال ثبت‌شده در پرونده مشتری مجاز است.' });
    }
    if (!permittedMethods.has(selectedPaymentMethod)) {
      return res.status(422).json({ ok: false, code: 'PAYMENT_METHOD_NOT_ALLOWED', error: 'این روش پرداخت در پرونده مشتری مجاز نیست.' });
    }

    const gate=await checkSepidarSale(db,{items:pf.items,resources:['prices','stock'],creditContactId:pf.contactId,
      requireCredit:selectedPaymentMethod==='credit'});
    if(!gate.ok)return res.status(409).json(gate);
    const now = new Date().toISOString();
    let createdOrder!: OrderRecord;

    try { await crmRepo.update((d) => {
      const targetPf = d.proformas.find((p) => p.id === pf.id);
      if(!targetPf) throw new OrderWorkflowError(404,'PROFORMA_NOT_FOUND','پیش‌فاکتور یافت نشد.');
      if(d.orders.some(o=>o.proformaId===targetPf.id&&o.status!=='cancelled')) throw new OrderWorkflowError(409,'DUPLICATE_ORDER_PREVENTED','برای این پیش‌فاکتور قبلاً سفارش ثبت شده است.');
      if(!['customer_approved','payment_completed'].includes(targetPf.status)||(targetPf.status!=='payment_completed'&&isProformaExpired(targetPf))) throw new OrderWorkflowError(409,'PROFORMA_APPROVAL_REQUIRED','وضعیت یا اعتبار پیش‌فاکتور تغییر کرده است.');
      if(targetPf.updatedAt!==pf.updatedAt || targetPf.externalRevision!==pf.externalRevision) throw new OrderWorkflowError(409,'PROFORMA_CHANGED','پیش‌فاکتور تغییر کرده است؛ اطلاعات را دوباره بررسی کنید.');
      const currentContact=targetPf.contactId?d.contacts.find(c=>c.id===targetPf.contactId):undefined;
      if((selectedPaymentMethod==='credit'||selectedPaymentMethod==='check')&&!currentContact?.paymentProfile?.allowedMethods?.includes(selectedPaymentMethod)) throw new OrderWorkflowError(422,'CUSTOMER_PAYMENT_PERMISSION_REQUIRED','شرایط پرداخت مشتری تغییر کرده است.');
      const orderSeq = d.orders.length + 3001;
      const orderItems: OrderItemRecord[] = targetPf.items.map((it) => ({
        ...it,
        suppliedQuantity: 0,
        shippedQuantity: 0,
        returnedQuantity: 0,
        supplyStatus: 'needs_check',
      }));
      const paymentMethod = selectedPaymentMethod;
      const shippingCost = Math.max(0, Number(req.body?.shippingCost) || 0);
      const totalPayable = targetPf.payableAmount + shippingCost;
      const verifiedRials = Math.max(
        targetPf.status === 'payment_completed' ? (rialValue(targetPf.paidAmount, targetPf.currency) ?? 0) : 0,
        verifiedPaymentTotal(d.payments, p => p.proformaId === targetPf.id && p.contactId === targetPf.contactId && !p.orderId)
      );
      const settlementStatus = orderFinancialStatus({ payableAmount: totalPayable, currency: targetPf.currency }, verifiedRials);
      const financialStatus = settlementStatus === 'paid' && paymentMethod === 'credit' ? 'credit_approved' : settlementStatus;

      createdOrder = {
        id: `ord-${crypto.randomUUID()}`,
        orderNumber: `ORD-${orderSeq}`,
        sourceSystem: targetPf.source === 'website_sanatpish' ? 'sanatpish' : 'crm',
        externalOrderId: targetPf.externalOrderId,
        channel: targetPf.source === 'website_sanatpish' ? 'website_sanatpish' : 'in_person',
        contactId: targetPf.contactId,
        customerName: targetPf.buyer.name,
        companyName: targetPf.buyer.companyName,
        phone: targetPf.buyer.mobile || targetPf.buyer.phone,
        dealId: targetPf.dealId,
        proformaId: targetPf.id,
        proformaSerial: targetPf.proformaSerial,
        assignedUserId: ctx.user.id,
        assignedExpert: targetPf.assignedExpert || ctx.user.fullName,
        items: orderItems,
        currency: targetPf.currency,
        subtotal: targetPf.subtotal,
        discount: targetPf.discount,
        taxEnabled: targetPf.taxEnabled,
        taxPercent: targetPf.taxPercent,
        taxAmount: targetPf.taxAmount,
        shippingCost,
        payableAmount: totalPayable,
        paymentTermsSummary: paymentMethod,
        paymentMethod,
        paymentLegs: [
          {
            id: `pleg-${crypto.randomUUID()}`,
            method: paymentMethod === 'mixed' ? 'cash' : paymentMethod,
            amount: totalPayable,
            status: financialStatus === 'paid' || financialStatus === 'credit_approved' ? 'verified' : 'pending',
          },
        ],
        financialStatus,
        supplyStatus: 'pending_check',
        shippingStatus: 'not_shipped',
        status: 'confirmed',
        priceLocked: true,
        requestedDeliveryDate: req.body?.requestedDeliveryDate,
        agreedDeliveryDate: req.body?.agreedDeliveryDate,
        deliveryAddress: req.body?.deliveryAddress || targetPf.buyer.address || '',
        notes: req.body?.notes || targetPf.notes,
        history: [
          {
            id: `ohist-${crypto.randomUUID()}`,
            action: `تبدیل پیش‌فاکتور #${targetPf.proformaSerial} به سفارش ${`ORD-${orderSeq}`}`,
            actor: ctx.user.fullName,
            timestamp: formatPersianDateTime(),
          },
        ],
        createdBy: ctx.user.fullName,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      d.orders.unshift(createdOrder);
      // Preserve the receipt identity while attaching earlier quote payments to the new order.
      for (const payment of d.payments) {
        if (payment.proformaId === targetPf.id && payment.contactId === targetPf.contactId && !payment.orderId) payment.orderId = createdOrder.id;
      }

      if (targetPf.contactId) {
        appendCustomerEventInDb(d, {
          contactId: targetPf.contactId,
          eventType: 'order',
          title: `ثبت سفارش ${createdOrder.orderNumber}`,
          details: `ایجادشده از پیش‌فاکتور #${targetPf.proformaSerial}`,
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
          relatedProformaId: targetPf.id,
          relatedDealId: targetPf.dealId,
        });
      }
    }); } catch(err) { if(err instanceof OrderWorkflowError) return res.status(err.httpStatus).json({ok:false,code:err.code,error:err.message}); return next(err); }

    res.status(201).json({ ok: true, data: createdOrder });
  });

  router.patch('/api/crm/orders/:id', requireStaffAuth, requirePermission('orders', 'edit'), async (req, res) => {
    const ctx = req.staffAuth!;
    const body = req.body || {};

    // Ownership: these axes are changed only by their dedicated workflows, never by PATCH.
    const forbiddenAxes = ['financialStatus', 'supplyStatus', 'shippingStatus'].filter((k) => body[k] !== undefined);
    if (forbiddenAxes.length) {
      return res.status(409).json({
        ok: false,
        code: 'ORDER_WORKFLOW_REQUIRED',
        error: 'وضعیت مالی، تأمین و ارسال فقط از مسیرهای اختصاصی (پرداخت/اعتبار، انبار، مرسوله) تغییر می‌کند.',
        fields: forbiddenAxes,
      });
    }

    // Lock price/quantity unless user has explicit approve permission
    const preliminary = crmRepo.read().orders.find((o) => o.id === req.params.id);
    if (!preliminary) return res.status(404).json({ ok: false, error: 'سفارش یافت نشد.' });
    if (
      preliminary.priceLocked &&
      (body.items !== undefined || body.payableAmount !== undefined) &&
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
    try {
      // Validation and write happen in the same transactional mutator, against the latest snapshot.
      await crmRepo.update((d) => {
        const o = d.orders.find((item) => item.id === req.params.id);
        if (!o) throw new OrderWorkflowError(404, 'ORDER_NOT_FOUND', 'سفارش یافت نشد.');

        if (body.status !== undefined && body.status !== o.status) {
          const proforma = o.proformaId ? d.proformas.find((p) => p.id === o.proformaId) : undefined;
          const hasActiveShipments = d.shipments.some((s) => s.orderId === o.id && s.status !== 'cancelled' && s.status !== 'delivered');
          assertOrderStatusTransition({ order: o, proforma, hasActiveShipments, evidence: orderFinancialEvidence(o, d.payments, d.creditReservations) }, body.status);
        }

        const now = new Date().toISOString();
        if (body.agreedDeliveryDate !== undefined) o.agreedDeliveryDate = body.agreedDeliveryDate;
        if (body.requestedDeliveryDate !== undefined) o.requestedDeliveryDate = body.requestedDeliveryDate;
        if (body.deliveryAddress !== undefined) o.deliveryAddress = String(body.deliveryAddress);
        if (body.recipientName !== undefined) o.recipientName = String(body.recipientName);
        if (body.recipientPhone !== undefined) o.recipientPhone = String(body.recipientPhone);
        if (body.notes !== undefined) o.notes = String(body.notes);
        if (body.status !== undefined && body.status !== o.status) {
          const from = o.status;
          o.status = body.status;
          o.history.unshift({
            id: `ohist-${crypto.randomUUID()}`,
            action: `تغییر وضعیت سفارش: ${from} → ${body.status}`,
            actor: ctx.user.fullName,
            timestamp: formatPersianDateTime(),
          });
        }
        o.updatedAt = now;
        o.revision = (o.revision || 1) + 1;
        o.history.unshift({
          id: `ohist-${crypto.randomUUID()}`,
          action: `بروزرسانی سفارش (${o.status} / تامین: ${o.supplyStatus} / ارسال: ${o.shippingStatus} / مالی: ${o.financialStatus})`,
          actor: ctx.user.fullName,
          timestamp: formatPersianDateTime(),
        });
        updated = o;
      });
    } catch (error) {
      if (error instanceof OrderWorkflowError) {
        return res.status(error.httpStatus).json({ ok: false, code: error.code, error: error.message });
      }
      throw error;
    }

    res.json({ ok: true, data: updated });
  });

  // ==================== 4. PROFORMA VERSIONING, EXPIRY & CURRENCY CONVERSION ====================
  router.get('/api/crm/proformas/:id/versions', requireStaffAuth, requirePermission('proformas', 'view'), (req, res) => {
    const db = crmRepo.read();
    const versions = db.proformaVersions.filter((v) => v.proformaId === req.params.id);
    res.json({ ok: true, data: versions });
  });

  router.post('/api/crm/proformas/:id/revision', requireStaffAuth, requirePermission('proformas', 'edit'), async (req, res, next) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const pf = db.proformas.find((p) => p.id === req.params.id);
    if (!pf) return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });

    if (pf.status === 'final_invoice_issued') {
      return res.status(400).json({ ok: false, error: 'پس از صدور فاکتور نهایی امکان ایجاد نسخه اصلاحی روی پیش‌فاکتور وجود ندارد.' });
    }

    const now = new Date().toISOString();
    const changeReason = String(req.body?.reason || 'ایجاد نسخه اصلاحی و بررسی مجدد قیمت/شرایط').trim();
    if(!changeReason) return res.status(400).json({ok:false,code:'REVISION_REASON_REQUIRED'});

    let snapshot!: ProformaVersionRecord;
    let updatedPf!: ProformaRecord;


    try { await crmRepo.update((d) => {
      const target = d.proformas.find((p) => p.id === pf.id);
      if(!target) throw new OrderWorkflowError(404,'PROFORMA_NOT_FOUND','پیش‌فاکتور یافت نشد.');
      if(['payment_completed','final_invoice_issued'].includes(target.status)||d.orders.some(o=>o.proformaId===target.id&&o.status!=='cancelled')||d.payments.some(p=>p.proformaId===target.id&&p.verificationStatus==='approved')) throw new OrderWorkflowError(409,'PROFORMA_SETTLED_OR_ORDERED','اصلاح سند دارای سفارش یا پرداخت تأییدشده باید از مسیر مالی انجام شود.');
      const transitionErr=validateProformaStatusTransition(target.status as any,'proforma_draft');
      if(transitionErr) throw new OrderWorkflowError(409,'PROFORMA_INVALID_TRANSITION',transitionErr);
      const prevVersionsCount=d.proformaVersions.filter(v=>v.proformaId===target.id).length;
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
      target.shareToken = undefined;
      target.sharedAt = undefined;
      target.customerDecisionNote = undefined;
      target.customerDecidedAt = undefined;
      target.selectedPaymentMethod = undefined;
      target.updatedAt = now;
      target.timeline.unshift({
        id: `ptl-${crypto.randomUUID()}`,
        action: `ذخیره نسخه v${snapshot.versionNumber} و بازگشایی برای اصلاح`,
        actor: ctx.user.fullName,
        timestamp: formatPersianDateTime(),
        details: changeReason,
      });
      updatedPf = target;
    }); } catch(err) { return next(err); }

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
    let expireErr: string | null = null;
    crmRepo.update((d) => {
      const target = d.proformas.find((p) => p.id === pf.id)!;
      const transitionErr = validateProformaStatusTransition(target.status as any, 'expired');
      if (transitionErr) {
        expireErr = transitionErr;
        return;
      }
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
    if (expireErr) {
      return res.status(409).json({ ok: false, code: 'PROFORMA_INVALID_TRANSITION', error: expireErr });
    }

    res.json({ ok: true, data: updated });
  });

  // Convert currency between TOMAN and IRR safely using documented rounding policy
  router.post('/api/crm/proformas/:id/convert-currency', requireStaffAuth, requirePermission('proformas', 'edit'), async (req, res, next) => {
    const ctx = req.staffAuth!;
    const targetCurrency = req.body?.targetCurrency as 'TOMAN' | 'IRR';
    if (targetCurrency !== 'TOMAN' && targetCurrency !== 'IRR') {
      return res.status(400).json({ ok: false, error: 'واحد پول باید TOMAN یا IRR باشد.' });
    }
    const db = crmRepo.read();
    const pf = db.proformas.find((p) => p.id === req.params.id);
    if (!pf) return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });
    if (pf.currency !== 'TOMAN' && pf.currency !== 'IRR') {
      return res.status(409).json({
        ok: false,
        code: 'PROFORMA_CURRENCY_UNKNOWN',
        error: 'واحد پول مبدأ پیش‌فاکتور مشخص نیست؛ تبدیل مالی انجام نشد.',
      });
    }
    if (!['draft','proforma_draft','inquiry_new'].includes(pf.status)) {
      return res.status(409).json({
        ok: false,
        code: 'PROFORMA_LOCKED',
        error: 'پیش‌فاکتور خارج از پیش‌نویس قفل است؛ برای تغییر واحد پول یا قیمت ابتدا نسخه اصلاحی ایجاد کنید.',
      });
    }
    if (pf.currency === targetCurrency) {
      return res.json({ ok: true, data: pf });
    }

    let updated!: ProformaRecord;
    try { await crmRepo.update((d) => {
      const target = d.proformas.find((p) => p.id === pf.id);
      if(!target) throw new OrderWorkflowError(404,'PROFORMA_NOT_FOUND','پیش‌فاکتور یافت نشد.');
      if(!['draft','proforma_draft','inquiry_new'].includes(target.status)||d.orders.some(o=>o.proformaId===target.id&&o.status!=='cancelled')) throw new OrderWorkflowError(409,'PROFORMA_LOCKED','سند خارج از پیش‌نویس یا دارای سفارش قابل تغییر نیست.');
      if(target.currency!=='TOMAN'&&target.currency!=='IRR') throw new OrderWorkflowError(409,'PROFORMA_CURRENCY_UNKNOWN','واحد پول مبدأ مشخص نیست.');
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
    }); } catch(err) { return next(err); }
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

  router.use((err: unknown, _req: any, res: any, next: any) => {
    if (err instanceof OrderWorkflowError) return res.status(err.httpStatus).json({ ok: false, code: err.code, error: err.message });
    next(err);
  });
  return router;
}
