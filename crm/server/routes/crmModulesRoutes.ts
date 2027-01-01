import { Router } from 'express';
import { isProformaExpired } from '../salesLifecycle.ts';
import { checkSepidarSale } from '../sepidarSalesGate.ts';
import crypto from 'crypto';
import {
  appendCustomerEventInDb,
  appendSecurityAuditLogInDb,
  AutomationRuleRecord,
  CardItemRecord,
  CardPipelineRecord,
  CommissionRecord,
  CommissionRuleRecord,
  CrmActivityRecord,
  crmRepo,
  CustomerFactoryRecord,
  DailyTaskRecord,
  formatJalaliDate,
  formatPersianDateTime,
  ForzaDiagnosticRecord,
  SalesGoalRecord,
  SmsProviderType,
  SupportTicketRecord,
  validateProformaStatusTransition,
} from '../db.ts';
import { filterRecordsByDataScope, hasStaffPermission, requirePermission, requireStaffAuth } from '../auth.ts';
import {
  dispatchRealSmsViaGateway,
  fetchSmsProviderBalance,
  normalizeIranMobileForSms,
  SMS_PROVIDER_LABELS,
} from '../smsGateway.ts';
import { maskSecret } from '../security.ts';
import { filterCrmRecordsByScope, isSmsWebhookSecretValid } from '../authorization.ts';

export function createCrmModulesRouter(): Router {
  const router = Router();

  // ==================== 1. PERSISTENT ACTIVITIES ====================
  router.get('/api/crm/activities', requireStaffAuth, requirePermission('activities', 'view'), (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    res.json({ ok: true, data: filterRecordsByDataScope(ctx, db.activities, db) });
  });

  router.post('/api/crm/activities', requireStaffAuth, requirePermission('activities', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const p = req.body || {};
    if (!p.title || !String(p.title).trim()) {
      return res.status(400).json({ ok: false, error: 'عنوان فعالیت الزامی است.' });
    }
    const now = new Date().toISOString();
    const act: CrmActivityRecord = {
      id: `act-${crypto.randomUUID()}`,
      title: String(p.title).trim(),
      type: p.type || 'call',
      date: p.date ? String(p.date) : formatJalaliDate(),
      rawDate: p.rawDate ? String(p.rawDate) : now.slice(0, 10),
      time: p.time ? String(p.time) : '10:00',
      durationMinutes: Number(p.durationMinutes) || 30,
      priority: p.priority || 'normal',
      isDone: Boolean(p.isDone),
      outcome: p.outcome ? String(p.outcome).trim() : undefined,
      description: p.description ? String(p.description).trim() : '',
      ownerUserId: p.ownerUserId || ctx.user.id,
      owner: String(p.owner || ctx.user.fullName).trim(),
      contactId: p.contactId,
      personName: p.personName,
      personMobile: p.personMobile,
      companyName: p.companyName,
      dealId: p.dealId,
      dealTitle: p.dealTitle,
      orderId: p.orderId,
      proformaId: p.proformaId,
      hasReminder: Boolean(p.hasReminder),
      isRecurring: Boolean(p.isRecurring),
      recurrencePattern: p.recurrencePattern || 'none',
      createdBy: ctx.user.fullName,
      createdAt: now,
      updatedAt: now,
    };

    crmRepo.update((d) => {
      d.activities.unshift(act);
      if (act.contactId) {
        appendCustomerEventInDb(d, {
          contactId: act.contactId,
          eventType: 'sales_followup',
          title: `فعالیت: ${act.title}`,
          details: act.description || `تاریخ: ${act.date}`,
          actor: act.owner,
          sourceSystem: 'crm',
          relatedDealId: act.dealId,
          relatedProformaId: act.proformaId,
        });
      }
    });

    res.status(201).json({ ok: true, data: act });
  });

  router.patch('/api/crm/activities/:id', requireStaffAuth, requirePermission('activities', 'edit'), (req, res) => {
    const db = crmRepo.read();
    if (!db.activities.some((a) => a.id === req.params.id)) {
      return res.status(404).json({ ok: false, error: 'فعالیت یافت نشد.' });
    }
    let updated!: CrmActivityRecord;
    crmRepo.update((d) => {
      const a = d.activities.find((x) => x.id === req.params.id)!;
      const p = req.body || {};
      if (p.title !== undefined) a.title = String(p.title).trim() || a.title;
      if (p.type !== undefined) a.type = p.type;
      if (p.date !== undefined) a.date = String(p.date);
      if (p.rawDate !== undefined) a.rawDate = String(p.rawDate);
      if (p.time !== undefined) a.time = String(p.time);
      if (p.priority !== undefined) a.priority = p.priority;
      if (p.isDone !== undefined) a.isDone = Boolean(p.isDone);
      if (p.outcome !== undefined) a.outcome = String(p.outcome);
      if (p.description !== undefined) a.description = String(p.description);
      if (p.owner !== undefined) a.owner = String(p.owner);
      if (p.ownerUserId !== undefined) a.ownerUserId = String(p.ownerUserId);
      a.updatedAt = new Date().toISOString();
      updated = a;
    });
    res.json({ ok: true, data: updated });
  });

  router.delete('/api/crm/activities/:id', requireStaffAuth, requirePermission('activities', 'delete'), (req, res) => {
    crmRepo.update((d) => {
      d.activities = d.activities.filter((a) => a.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  // ==================== 2. INTERNAL NOTIFICATIONS & SUPPORT TICKETS ====================
  router.get('/api/crm/notifications', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const list = db.notifications.filter((n) => !n.userId || n.userId === ctx.user.id || ctx.isSuperAdmin);
    res.json({ ok: true, data: list.slice(0, 60) });
  });

  router.post('/api/crm/notifications/read-all', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    crmRepo.update((d) => {
      for (const n of d.notifications) {
        if (!n.userId || n.userId === ctx.user.id || ctx.isSuperAdmin) {
          n.isRead = true;
        }
      }
    });
    res.json({ ok: true });
  });

  router.post('/api/crm/support/tickets', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const { contactId, customerName, channel = 'phone', subject, description = '', priority = 'normal' } = req.body || {};
    if (!subject || !String(subject).trim()) {
      return res.status(400).json({ ok: false, error: 'موضوع تیکت الزامی است.' });
    }
    const now = new Date().toISOString();
    let ticket!: SupportTicketRecord;
    crmRepo.update((d) => {
      const seq = d.supportTickets.length + 4001;
      ticket = {
        id: `tkt-${crypto.randomUUID()}`,
        code: `TKT-${seq}`,
        contactId,
        customerName: String(customerName || 'مشتری').trim(),
        channel,
        subject: String(subject).trim(),
        description: String(description).trim(),
        priority,
        status: 'open',
        assignedExpert: ctx.user.fullName,
        messages: [
          {
            id: `tmsg-${crypto.randomUUID()}`,
            sender: ctx.user.fullName,
            body: String(description || subject).trim(),
            timestamp: formatPersianDateTime(),
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      d.supportTickets.unshift(ticket);
      if (contactId) {
        appendCustomerEventInDb(d, {
          contactId,
          eventType: 'support',
          title: `ثبت تیکت پشتیبانی ${ticket.code}: ${ticket.subject}`,
          details: ticket.description,
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
        });
      }
    });
    res.status(201).json({ ok: true, data: ticket });
  });

  // ==================== 3. REAL SMS GATEWAY, MULTI-LINE, LIVE BALANCE & INBOUND WEBHOOK ====================
  router.get('/api/crm/sms/config', requireStaffAuth, requirePermission('sms', 'view'), (_req, res) => {
    const db = crmRepo.read();
    const cfg = db.smsGatewayConfig;
    res.json({
      ok: true,
      data: {
        ...cfg,
        apiKeyMasked: maskSecret(cfg.apiKey),
        hasApiKey: Boolean(cfg.apiKey),
        apiKey: undefined,
        password: cfg.password ? '••••••••' : '',
        hasPassword: Boolean(cfg.password),
        webhookSecretMasked: maskSecret(cfg.webhookSecret || ''),
        hasWebhookSecret: Boolean(cfg.webhookSecret),
        webhookSecret: undefined,
      },
    });
  });

  router.put('/api/crm/sms/config', requireStaffAuth, requirePermission('sms', 'edit'), async (req, res) => {
    const ctx = req.staffAuth!;
    const p = req.body || {};
    const provider = (p.provider || 'kavenegar') as SmsProviderType;
    const now = new Date().toISOString();

    crmRepo.update((d) => {
      const cfg = d.smsGatewayConfig;
      cfg.provider = provider;
      cfg.providerLabel = SMS_PROVIDER_LABELS[provider] || provider;
      if (p.apiKey !== undefined && String(p.apiKey).trim() && !String(p.apiKey).includes('•')) {
        cfg.apiKey = String(p.apiKey).trim();
      }
      if (p.username !== undefined) cfg.username = String(p.username).trim();
      if (p.password !== undefined && String(p.password).trim() && !String(p.password).includes('•')) {
        cfg.password = String(p.password).trim();
      }
      if (p.webhookSecret !== undefined && String(p.webhookSecret).trim() && !String(p.webhookSecret).includes('•')) {
        cfg.webhookSecret = String(p.webhookSecret).trim();
      }
      if (p.defaultSenderLine !== undefined) {
        cfg.defaultSenderLine = String(p.defaultSenderLine).trim();
      }
      if (p.baseUrl !== undefined) cfg.baseUrl = String(p.baseUrl).trim();
      if (p.customSendUrlTemplate !== undefined) {
        cfg.customSendUrlTemplate = String(p.customSendUrlTemplate).trim();
      }
      if (p.customMethod === 'GET' || p.customMethod === 'POST') {
        cfg.customMethod = p.customMethod;
      }
      if (p.customBodyTemplate !== undefined) {
        cfg.customBodyTemplate = String(p.customBodyTemplate).trim();
      }
      if (p.customHeadersJson !== undefined) {
        cfg.customHeadersJson = String(p.customHeadersJson).trim();
      }
      if (p.customBalanceUrl !== undefined) {
        cfg.customBalanceUrl = String(p.customBalanceUrl).trim();
      }
      if (p.estimatedCostPerPartRials !== undefined) {
        cfg.estimatedCostPerPartRials = Math.max(100, Number(p.estimatedCostPerPartRials) || 1650);
      }

      const hasCreds =
        Boolean(cfg.apiKey) ||
        Boolean(cfg.username && cfg.password) ||
        Boolean(cfg.provider === 'custom_http' && cfg.customSendUrlTemplate);

      cfg.isConnected = hasCreds;
      cfg.updatedAt = now;
      d.systemSettings.smsProviderStatus = hasCreds ? 'connected' : 'not_connected';

      // Auto-register default line in smsLines if not already present
      if (cfg.defaultSenderLine && !d.smsLines.some((l) => l.number === cfg.defaultSenderLine)) {
        d.smsLines.unshift({
          id: `line-${crypto.randomUUID()}`,
          number: cfg.defaultSenderLine,
          operator: cfg.providerLabel,
          provider: cfg.provider,
          type: 'اختصاصی / خدماتی',
          status: 'active',
          isDefault: d.smsLines.length === 0,
          assignedPipeline: 'کاریز فروش تلفنی و پیامکی',
        });
      }

      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'sms_gateway_configured',
        module: 'sms',
        status: 'success',
        details: `پنل پیامکی ${cfg.providerLabel} (خط ${cfg.defaultSenderLine || 'بدون خط پیش‌فرض'}) پیکربندی شد.`,
      });
    });

    const db = crmRepo.read();
    res.json({
      ok: true,
      data: {
        ...db.smsGatewayConfig,
        apiKeyMasked: maskSecret(db.smsGatewayConfig.apiKey),
        hasApiKey: Boolean(db.smsGatewayConfig.apiKey),
        apiKey: undefined,
        password: db.smsGatewayConfig.password ? '••••••••' : '',
        hasPassword: Boolean(db.smsGatewayConfig.password),
        webhookSecretMasked: maskSecret(db.smsGatewayConfig.webhookSecret || ''),
        hasWebhookSecret: Boolean(db.smsGatewayConfig.webhookSecret),
        webhookSecret: undefined,
      },
    });
  });

  router.post('/api/crm/sms/test-connection', requireStaffAuth, requirePermission('sms', 'view'), async (_req, res) => {
    const db = crmRepo.read();
    const result = await fetchSmsProviderBalance(db.smsGatewayConfig);
    const now = new Date().toISOString();

    crmRepo.update((d) => {
      d.smsGatewayConfig.lastCheckedAt = now;
      if (result.ok) {
        d.smsGatewayConfig.isConnected = true;
        d.systemSettings.smsProviderStatus = 'connected';
        if (result.balanceRials !== undefined) {
          d.smsGatewayConfig.lastBalanceRials = result.balanceRials;
        }
        if (result.balanceSmsCount !== undefined) {
          d.smsGatewayConfig.lastBalanceSmsCount = result.balanceSmsCount;
        }
        d.smsGatewayConfig.lastError = undefined;
      } else {
        d.smsGatewayConfig.lastError = result.message;
      }
    });

    res.json({
      ok: result.ok,
      balanceRials: result.balanceRials ?? crmRepo.read().smsGatewayConfig.lastBalanceRials,
      balanceSmsCount: result.balanceSmsCount ?? crmRepo.read().smsGatewayConfig.lastBalanceSmsCount,
      message: result.message,
    });
  });

  router.post('/api/crm/sms/send', requireStaffAuth, requirePermission('sms', 'create'), async (req, res) => {
    const ctx = req.staffAuth!;
    const {
      recipientName,
      recipientMobile,
      message,
      senderNumber,
      partsCount,
      category = 'service',
      contactId,
      dealId,
      dealTitle,
    } = req.body || {};
    if (!recipientMobile || !message) {
      return res.status(400).json({ ok: false, error: 'شماره موبایل و متن پیامک الزامی است.' });
    }

    const db = crmRepo.read();
    const chosenLine =
      String(
        senderNumber ||
          db.smsLines.find((l) => l.isDefault)?.number ||
          db.smsGatewayConfig.defaultSenderLine ||
          db.smsLines[0]?.number ||
          ''
      ).trim();

    const gatewayRes = await dispatchRealSmsViaGateway(db.smsGatewayConfig, {
      to: String(recipientMobile),
      from: chosenLine,
      message: String(message),
    });

    const parts = Number(partsCount) || Math.max(1, Math.ceil(String(message).length / 70));
    const costRials =
      gatewayRes.costRials ??
      (gatewayRes.ok ? parts * (db.smsGatewayConfig.estimatedCostPerPartRials || 1650) : 0);

    const smsItem = {
      id: `sms-${crypto.randomUUID()}`,
      recipientName: String(recipientName || 'مخاطب').trim(),
      recipientMobile: normalizeIranMobileForSms(String(recipientMobile)),
      senderNumber: chosenLine || 'بدون خط ثبت‌شده',
      message: String(message).trim(),
      category: category === 'promotional' ? 'promotional' : 'service',
      status: gatewayRes.status,
      statusText: gatewayRes.statusText,
      providerMessageId: gatewayRes.providerMessageId,
      date: formatJalaliDate(),
      time: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
      partsCount: parts,
      cost: costRials,
      senderUser: ctx.user.fullName,
      dealId,
      dealTitle,
      batchId: gatewayRes.providerMessageId || `SP-SMS-${Date.now().toString().slice(-6)}`,
    };

    crmRepo.update((d) => {
      d.smsMessages.unshift(smsItem);
      if (gatewayRes.ok && d.smsGatewayConfig.lastBalanceRials > 0) {
        d.smsGatewayConfig.lastBalanceRials = Math.max(
          0,
          d.smsGatewayConfig.lastBalanceRials - costRials
        );
        d.smsGatewayConfig.lastBalanceSmsCount = Math.max(
          0,
          d.smsGatewayConfig.lastBalanceSmsCount - parts
        );
      }
      const matchedContact =
        (contactId && d.contacts.find((c) => c.id === contactId)) ||
        d.contacts.find(
          (c) =>
            c.mobile &&
            normalizeIranMobileForSms(c.mobile) === smsItem.recipientMobile
        );
      if (matchedContact) {
        appendCustomerEventInDb(d, {
          contactId: matchedContact.id,
          eventType: 'correspondence',
          title: `پیامک خروجی (${smsItem.statusText})`,
          details: smsItem.message.slice(0, 160),
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
          relatedDealId: dealId,
        });
      }
    });

    res.status(201).json({
      ok: true,
      dispatched: gatewayRes.ok,
      gatewayMessage: gatewayRes.statusText,
      data: smsItem,
    });
  });

  // Persistent SMS Lines CRUD
  router.post('/api/crm/sms/lines', requireStaffAuth, requirePermission('sms', 'create'), (req, res) => {
    const p = req.body || {};
    if (!p.number || !String(p.number).trim()) {
      return res.status(400).json({ ok: false, error: 'شماره خط پیامکی الزامی است.' });
    }
    const line = {
      id: `line-${crypto.randomUUID()}`,
      number: String(p.number).trim(),
      operator: String(p.operator || 'اپراتور پیامک').trim(),
      provider: p.provider || undefined,
      type: p.type === 'تبلیغاتی' ? 'تبلیغاتی' : 'خدماتی (عبور از بلک‌لیست)',
      status: p.status === 'pending' ? 'pending' : 'active',
      isDefault: Boolean(p.isDefault),
      assignedPipeline: p.assignedPipeline || 'کاریز فروش تلفنی و پیامکی',
    };
    crmRepo.update((d) => {
      if (line.isDefault || d.smsLines.length === 0) {
        line.isDefault = true;
        for (const l of d.smsLines) l.isDefault = false;
        d.smsGatewayConfig.defaultSenderLine = line.number;
      }
      d.smsLines.unshift(line);
    });
    res.status(201).json({ ok: true, data: line });
  });

  router.patch('/api/crm/sms/lines/:id', requireStaffAuth, requirePermission('sms', 'edit'), (req, res) => {
    let updated: any = null;
    crmRepo.update((d) => {
      const target = d.smsLines.find((l) => l.id === req.params.id);
      if (!target) return;
      if (req.body.isDefault) {
        for (const l of d.smsLines) l.isDefault = l.id === target.id;
        d.smsGatewayConfig.defaultSenderLine = target.number;
      }
      if (req.body.status) target.status = req.body.status;
      if (req.body.assignedPipeline !== undefined) target.assignedPipeline = req.body.assignedPipeline;
      updated = target;
    });
    if (!updated) return res.status(404).json({ ok: false, error: 'خط پیامکی یافت نشد.' });
    res.json({ ok: true, data: updated });
  });

  router.delete('/api/crm/sms/lines/:id', requireStaffAuth, requirePermission('sms', 'delete'), (req, res) => {
    crmRepo.update((d) => {
      d.smsLines = d.smsLines.filter((l) => l.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  // Persistent SMS Templates CRUD
  router.post('/api/crm/sms/templates', requireStaffAuth, requirePermission('sms', 'create'), (req, res) => {
    const p = req.body || {};
    if (!p.title || !p.content) {
      return res.status(400).json({ ok: false, error: 'عنوان و متن قالب پیامک الزامی است.' });
    }
    let saved: any;
    crmRepo.update((d) => {
      if (p.id && d.smsTemplates.some((t) => t.id === p.id)) {
        const existing = d.smsTemplates.find((t) => t.id === p.id)!;
        existing.title = String(p.title).trim();
        existing.category = String(p.category || 'عمومی').trim();
        existing.content = String(p.content).trim();
        saved = existing;
      } else {
        saved = {
          id: `tpl-${crypto.randomUUID()}`,
          title: String(p.title).trim(),
          category: String(p.category || 'عمومی').trim(),
          content: String(p.content).trim(),
          usageCount: 0,
        };
        d.smsTemplates.unshift(saved);
      }
    });
    res.status(201).json({ ok: true, data: saved });
  });

  router.delete('/api/crm/sms/templates/:id', requireStaffAuth, requirePermission('sms', 'delete'), (req, res) => {
    crmRepo.update((d) => {
      d.smsTemplates = d.smsTemplates.filter((t) => t.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  // Persistent SMS Automations CRUD
  router.post('/api/crm/sms/automations', requireStaffAuth, requirePermission('sms', 'create'), (req, res) => {
    const p = req.body || {};
    if (!p.title || !p.messagePreview) {
      return res.status(400).json({ ok: false, error: 'عنوان و متن اتوماسیون پیامکی الزامی است.' });
    }
    const rule = {
      id: `sauto-${crypto.randomUUID()}`,
      title: String(p.title).trim(),
      trigger: String(p.trigger || 'هنگام ثبت معامله جدید').trim(),
      pipelineName: String(p.pipelineName || 'همه کاریزها').trim(),
      stageName: String(p.stageName || 'همه مراحل').trim(),
      templateTitle: String(p.templateTitle || 'قالب اختصاصی').trim(),
      messagePreview: String(p.messagePreview).trim(),
      senderLine: String(p.senderLine || crmRepo.read().smsGatewayConfig.defaultSenderLine || '').trim(),
      isActive: p.isActive !== undefined ? Boolean(p.isActive) : true,
      sentCount: 0,
    };
    crmRepo.update((d) => {
      d.smsAutomationRules.unshift(rule);
    });
    res.status(201).json({ ok: true, data: rule });
  });

  router.patch('/api/crm/sms/automations/:id', requireStaffAuth, requirePermission('sms', 'edit'), (req, res) => {
    let updated: any = null;
    crmRepo.update((d) => {
      const target = d.smsAutomationRules.find((r) => r.id === req.params.id);
      if (!target) return;
      if (req.body.isActive !== undefined) target.isActive = Boolean(req.body.isActive);
      updated = target;
    });
    if (!updated) return res.status(404).json({ ok: false, error: 'قانون پیامکی یافت نشد.' });
    res.json({ ok: true, data: updated });
  });

  router.delete('/api/crm/sms/automations/:id', requireStaffAuth, requirePermission('sms', 'delete'), (req, res) => {
    crmRepo.update((d) => {
      d.smsAutomationRules = d.smsAutomationRules.filter((r) => r.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  // Inbound SMS Webhook (supports Kavenegar, MeliPayamak, FarazSMS, SMS.ir & manual test)
  const handleInboundSms = (req: any, res: any) => {
    const src = { ...(req.query || {}), ...(req.body || {}) };
    const smsConfig = crmRepo.read().smsGatewayConfig;
    if (req.staffAuth) {
      if (!hasStaffPermission(req.staffAuth, 'sms', 'create')) {
        return res.status(403).json({ ok: false, error: 'دسترسی ثبت پیامک ورودی مجاز نیست.' });
      }
    } else {
      const expected = String(smsConfig?.webhookSecret || '');
      const supplied = String(req.headers?.['x-sms-webhook-secret'] || src.secret || src.webhookSecret || '');
      if (!isSmsWebhookSecretValid(expected, supplied)) {
        return res.status(403).json({ ok: false, error: 'اعتبارسنجی وب‌هوک پیامک ناموفق بود.' });
      }
    }
    const rawFrom = String(src.from || src.sender || src.mobile || src.SenderNumber || '').trim();
    const rawTo = String(src.to || src.receptor || src.line || src.RecipientNumber || '').trim();
    const rawMsg = String(src.message || src.text || src.body || src.Body || '').trim();

    if (!rawFrom || !rawMsg) {
      return res.status(400).json({ ok: false, error: 'پارامترهای from و message الزامی است.' });
    }

    const senderMobile = normalizeIranMobileForSms(rawFrom);
    let createdItem: any;

    crmRepo.update((d) => {
      const matchedContact = d.contacts.find(
        (c) => c.mobile && normalizeIranMobileForSms(c.mobile) === senderMobile
      );
      const matchedDeal = d.deals.find(
        (dl) =>
          (matchedContact && dl.contactId === matchedContact.id) ||
          (dl.phone && normalizeIranMobileForSms(dl.phone) === senderMobile)
      );

      createdItem = {
        id: `sms-in-${crypto.randomUUID()}`,
        senderName: matchedContact?.name || String(src.senderName || 'فرستنده پیامک'),
        senderMobile,
        receiverLine: rawTo || d.smsGatewayConfig.defaultSenderLine || d.smsLines[0]?.number || 'خط CRM',
        message: rawMsg,
        date: formatJalaliDate(),
        time: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
        isRead: false,
        convertedToDealId: matchedDeal?.id,
        convertedToDealTitle: matchedDeal?.title,
      };
      d.smsReceived.unshift(createdItem);

      if (matchedContact) {
        appendCustomerEventInDb(d, {
          contactId: matchedContact.id,
          eventType: 'correspondence',
          title: `پیامک دریافتی از ${matchedContact.name}`,
          details: rawMsg.slice(0, 180),
          actor: matchedContact.name,
          sourceSystem: 'webhook',
          relatedDealId: matchedDeal?.id,
        });
      }

      d.notifications.unshift({
        id: `ntf-${crypto.randomUUID()}`,
        title: `پیامک جدید از ${createdItem.senderName} (${senderMobile})`,
        body: rawMsg.slice(0, 100),
        severity: 'info',
        targetModule: 'sms',
        isRead: false,
        createdAt: new Date().toISOString(),
      });
    });

    res.status(201).json({ ok: true, data: createdItem });
  };

  router.post('/api/webhooks/sms/inbound', handleInboundSms);
  router.get('/api/webhooks/sms/inbound', handleInboundSms);

  router.patch('/api/crm/sms/received/:id/read', requireStaffAuth, (req, res) => {
    crmRepo.update((d) => {
      const item = d.smsReceived.find((r) => r.id === req.params.id);
      if (item) item.isRead = true;
    });
    res.json({ ok: true });
  });

  // ==================== 4. AUTOMATION ENGINE (IDEMPOTENT EXECUTION) ====================
  router.get('/api/crm/automations', requireStaffAuth, requirePermission('automation', 'view'), (_req, res) => {
    const db = crmRepo.read();
    res.json({
      ok: true,
      data: {
        rules: db.automationRules,
        runs: db.automationRuns.slice(0, 100),
      },
    });
  });

  router.post('/api/crm/automations', requireStaffAuth, requirePermission('automation', 'create'), (req, res) => {
    const p = req.body || {};
    if (!p.name || !p.triggerEvent || !p.actionType) {
      return res.status(400).json({ ok: false, error: 'عنوان، رویداد محرک و نوع اقدام قانون اتوماسیون الزامی است.' });
    }
    const now = new Date().toISOString();
    const rule: AutomationRuleRecord = {
      id: `auto-${crypto.randomUUID()}`,
      name: String(p.name).trim(),
      description: String(p.description || '').trim(),
      triggerEvent: p.triggerEvent,
      conditionThresholdHours: p.conditionThresholdHours ? Number(p.conditionThresholdHours) : undefined,
      conditionInactiveDays: p.conditionInactiveDays ? Number(p.conditionInactiveDays) : undefined,
      actionType: p.actionType,
      targetRoleCode: p.targetRoleCode ? String(p.targetRoleCode) : undefined,
      targetExpertName: p.targetExpertName ? String(p.targetExpertName) : undefined,
      actionMessageTemplate: String(p.actionMessageTemplate || p.name).trim(),
      isActive: p.isActive !== undefined ? Boolean(p.isActive) : true,
      executionCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    crmRepo.update((d) => {
      d.automationRules.unshift(rule);
    });
    res.status(201).json({ ok: true, data: rule });
  });

  router.patch('/api/crm/automations/:id', requireStaffAuth, requirePermission('automation', 'edit'), (req, res) => {
    const db = crmRepo.read();
    if (!db.automationRules.some((r) => r.id === req.params.id)) {
      return res.status(404).json({ ok: false, error: 'قانون اتوماسیون یافت نشد.' });
    }
    let updated!: AutomationRuleRecord;
    crmRepo.update((d) => {
      const r = d.automationRules.find((x) => x.id === req.params.id)!;
      if (req.body.name !== undefined) r.name = String(req.body.name).trim() || r.name;
      if (req.body.description !== undefined) r.description = String(req.body.description);
      if (req.body.isActive !== undefined) r.isActive = Boolean(req.body.isActive);
      if (req.body.conditionThresholdHours !== undefined) r.conditionThresholdHours = Number(req.body.conditionThresholdHours);
      if (req.body.actionMessageTemplate !== undefined) r.actionMessageTemplate = String(req.body.actionMessageTemplate);
      r.updatedAt = new Date().toISOString();
      updated = r;
    });
    res.json({ ok: true, data: updated });
  });

  // Execute active automation rules idempotently (never duplicates actions for the same dedupeKey)
  router.post('/api/crm/automations/run', requireStaffAuth, requirePermission('automation', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    const now = new Date().toISOString();
    const nowMs = Date.now();
    let executedCount = 0;
    let skippedDuplicateCount = 0;

    crmRepo.update((d) => {
      const activeRules = d.automationRules.filter((r) => r.isActive);
      const existingKeys = new Set(d.automationRuns.map((run) => run.dedupeKey));

      const triggerOnce = (
        rule: AutomationRuleRecord,
        entityType: string,
        entityId: string,
        label: string
      ) => {
        const dedupeKey = `${rule.id}:${entityType}:${entityId}`;
        if (existingKeys.has(dedupeKey)) {
          skippedDuplicateCount++;
          return;
        }
        existingKeys.add(dedupeKey);
        executedCount++;
        rule.executionCount += 1;
        rule.lastRunAt = now;

        const msg = rule.actionMessageTemplate
          .replace(/\{\{code\}\}/g, label)
          .replace(/\{\{serial\}\}/g, label);

        if (rule.actionType === 'create_activity') {
          d.activities.unshift({
            id: `act-${crypto.randomUUID()}`,
            title: msg,
            type: 'proforma_followup',
            date: formatJalaliDate(),
            rawDate: now.slice(0, 10),
            time: '10:00',
            priority: 'high',
            isDone: false,
            owner: rule.targetExpertName || ctx.user.fullName,
            createdBy: 'موتور اتوماسیون',
            createdAt: now,
            updatedAt: now,
          });
        } else {
          d.notifications.unshift({
            id: `ntf-${crypto.randomUUID()}`,
            title: msg,
            body: `اجرای خودکار قانون: ${rule.name}`,
            severity: 'warning',
            targetModule:
              entityType === 'payment'
                ? 'finance'
                : entityType === 'order'
                  ? 'orders'
                  : entityType === 'proforma'
                    ? 'proformas'
                    : 'inquiries',
            relatedEntityId: entityId,
            isRead: false,
            createdAt: now,
          });
        }

        d.automationRuns.unshift({
          id: `arun-${crypto.randomUUID()}`,
          ruleId: rule.id,
          ruleName: rule.name,
          dedupeKey,
          entityType,
          entityId,
          status: 'executed',
          summary: msg,
          executedAt: now,
        });
      };

      for (const rule of activeRules) {
        if (rule.triggerEvent === 'inquiry_sla_overdue') {
          for (const inq of d.inquiries) {
            if (inq.status === 'new' && new Date(inq.slaDeadlineAt).getTime() <= nowMs) {
              triggerOnce(rule, 'inquiry', inq.id, inq.code);
            }
          }
        } else if (rule.triggerEvent === 'site_inquiry_created') {
          for (const inq of d.inquiries) {
            if (inq.channel === 'website_sanatpish' && inq.status === 'new') {
              triggerOnce(rule, 'inquiry', inq.id, inq.code);
            }
          }
        } else if (rule.triggerEvent === 'proforma_expiring_soon') {
          for (const pf of d.proformas) {
            if (pf.status === 'proforma_sent') {
              triggerOnce(rule, 'proforma', pf.id, String(pf.proformaSerial));
            }
          }
        } else if (rule.triggerEvent === 'order_shortage_detected') {
          for (const ord of d.orders) {
            if (ord.supplyStatus === 'shortage') {
              triggerOnce(rule, 'order', ord.id, ord.orderNumber);
            }
          }
        } else if (rule.triggerEvent === 'payment_pending_verification') {
          for (const pay of d.payments) {
            if (pay.verificationStatus === 'pending') {
              triggerOnce(rule, 'payment', pay.id, pay.code);
            }
          }
        } else if (rule.triggerEvent === 'cheque_due_soon') {
          const thresholdMs = (rule.conditionThresholdHours || 72) * 3600_000;
          for (const ch of d.cheques) {
            if (ch.status === 'pending' && new Date(ch.dueDateIso).getTime() - nowMs <= thresholdMs) {
              triggerOnce(rule, 'cheque', ch.id, ch.chequeNumber || ch.id.slice(0, 8));
            }
          }
        }
      }

      if (d.automationRuns.length > 300) {
        d.automationRuns = d.automationRuns.slice(0, 300);
      }
    });

    res.json({ ok: true, executedCount, skippedDuplicateCount });
  });

  // ==================== 5. SALES GOALS & COMMISSIONS ====================
  router.get('/api/crm/goals', requireStaffAuth, requirePermission('goals', 'view'), (_req, res) => {
    const db = crmRepo.read();
    res.json({
      ok: true,
      data: {
        goals: db.salesGoals,
        commissionRules: db.commissionRules,
        commissionRecords: db.commissionRecords,
      },
    });
  });

  router.post('/api/crm/goals', requireStaffAuth, requirePermission('goals', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const p = req.body || {};
    if (!p.userName || !p.targetValue) {
      return res.status(400).json({ ok: false, error: 'کارشناس و مقدار هدف الزامی است.' });
    }
    const metricType = p.metricType || 'revenue';
    if (metricType === 'revenue' && p.currency !== 'IRR' && p.currency !== 'TOMAN') {
      return res.status(400).json({ ok: false, code: 'GOAL_CURRENCY_REQUIRED', error: 'واحد پول هدف درآمد باید صریحاً انتخاب شود.' });
    }
    const now = new Date().toISOString();
    const goal: SalesGoalRecord = {
      id: `goal-${crypto.randomUUID()}`,
      userId: p.userId,
      userName: String(p.userName).trim(),
      departmentId: p.departmentId,
      departmentName: p.departmentName,
      metricType,
      targetValue: Math.max(1, Number(p.targetValue) || 1),
      periodLabel: String(p.periodLabel || 'ماه جاری').trim(),
      currency: p.currency || 'TOMAN',
      notes: p.notes ? String(p.notes) : undefined,
      createdBy: ctx.user.fullName,
      createdAt: now,
      updatedAt: now,
    };
    crmRepo.update((d) => {
      d.salesGoals.unshift(goal);
    });
    res.status(201).json({ ok: true, data: goal });
  });

  router.post('/api/crm/commissions/rules', requireStaffAuth, requirePermission('goals', 'create'), (req, res) => {
    const p = req.body || {};
    if (!p.name || !(Number(p.ratePercent) > 0)) {
      return res.status(400).json({ ok: false, error: 'عنوان قاعده و درصد پورسانت معتبر الزامی است.' });
    }
    const rule: CommissionRuleRecord = {
      id: `crule-${crypto.randomUUID()}`,
      name: String(p.name).trim(),
      ratePercent: Math.min(100, Math.max(0.1, Number(p.ratePercent))),
      basis: p.basis || 'collected_sales',
      brandFilter: p.brandFilter ? String(p.brandFilter).trim() : undefined,
      categoryFilter: p.categoryFilter ? String(p.categoryFilter).trim() : undefined,
      excludeCancelledAndReturned: true,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    crmRepo.update((d) => {
      d.commissionRules.unshift(rule);
    });
    res.status(201).json({ ok: true, data: rule });
  });

  // Calculate eligible commissions strictly from confirmed/paid non-cancelled & non-returned orders
  router.post('/api/crm/commissions/calculate', requireStaffAuth, requirePermission('goals', 'approve'), (req, res) => {
    const { periodLabel = 'دوره جاری', ratePercent } = req.body || {};
    const now = new Date().toISOString();
    let createdCount = 0;
    let skippedUnknownCurrencyCount = 0;

    crmRepo.update((d) => {
      const activeRule = d.commissionRules.find((r) => r.isActive);
      const rate = Number(ratePercent) || activeRule?.ratePercent || 2;
      const commerciallyEligible = d.orders.filter(
        (o) =>
          o.status !== 'cancelled' &&
          o.status !== 'returned' &&
          (o.financialStatus === 'paid' || o.financialStatus === 'credit_approved')
      );
      const eligibleOrders = commerciallyEligible.filter((order) => order.currency === 'IRR' || order.currency === 'TOMAN');
      skippedUnknownCurrencyCount = commerciallyEligible.length - eligibleOrders.length;

      for (const ord of eligibleOrders) {
        if (d.commissionRecords.some((c) => c.orderId === ord.id)) continue;
        // Deduct returned quantities/value so returned items never earn commission
        const returnedValue = ord.items.reduce(
          (s, it) => s + (it.returnedQuantity || 0) * (it.unitPrice || 0),
          0
        );
        const eligibleBase = Math.max(0, ord.payableAmount - returnedValue);
        if (eligibleBase <= 0) continue;

        const rec: CommissionRecord = {
          id: `comm-${crypto.randomUUID()}`,
          userId: ord.assignedUserId,
          userName: ord.assignedExpert || ord.createdBy,
          periodLabel: String(periodLabel),
          orderId: ord.id,
          invoiceId: ord.finalInvoiceId,
          baseAmount: eligibleBase,
          ratePercent: rate,
          commissionAmount: Math.round((eligibleBase * rate) / 100),
          currency: ord.currency,
          status: 'calculated',
          createdAt: now,
          updatedAt: now,
        };
        d.commissionRecords.unshift(rec);
        createdCount++;
      }
    });

    res.json({ ok: true, createdCount, skippedUnknownCurrencyCount });
  });

  router.patch('/api/crm/commissions/:id', requireStaffAuth, requirePermission('goals', 'approve'), (req, res) => {
    const ctx = req.staffAuth!;
    const { status } = req.body || {};
    if (!['calculated', 'approved', 'paid', 'voided_return'].includes(status)) {
      return res.status(400).json({ ok: false, error: 'وضعیت پورسانت نامعتبر است.' });
    }
    let updated: any;
    crmRepo.update((d) => {
      const rec = d.commissionRecords.find((c) => c.id === req.params.id);
      if (!rec) return;
      rec.status = status;
      if (status === 'approved') rec.approvedBy = ctx.user.fullName;
      if (status === 'paid') rec.paidAt = formatPersianDateTime();
      rec.updatedAt = new Date().toISOString();
      updated = rec;
    });
    if (!updated) return res.status(404).json({ ok: false, error: 'رکورد پورسانت یافت نشد.' });
    res.json({ ok: true, data: updated });
  });

  // ==================== 6. INDUSTRIAL FACTORY / MACHINES / PARTS / FORZA ====================
  router.get('/api/crm/industrial/factories', requireStaffAuth, requirePermission('industrial', 'view'), (req, res) => {
    const db = crmRepo.read();
    const contactId = req.query.contactId ? String(req.query.contactId) : undefined;
    const factories = contactId ? db.factories.filter((f) => f.contactId === contactId) : db.factories;
    const forza = contactId ? db.forzaRecords.filter((z) => z.contactId === contactId) : db.forzaRecords;
    res.json({ ok: true, data: { factories, forzaRecords: forza } });
  });

  router.post('/api/crm/industrial/factories', requireStaffAuth, requirePermission('industrial', 'create'), (req, res) => {
    const { contactId, name, branchOrCity, industryType, address } = req.body || {};
    if (!contactId || !name) {
      return res.status(400).json({ ok: false, error: 'شناسه مشتری و نام کارخانه الزامی است.' });
    }
    const now = new Date().toISOString();
    const factory: CustomerFactoryRecord = {
      id: `fac-${crypto.randomUUID()}`,
      contactId: String(contactId),
      name: String(name).trim(),
      branchOrCity: branchOrCity ? String(branchOrCity).trim() : undefined,
      industryType: industryType ? String(industryType).trim() : undefined,
      address: address ? String(address).trim() : undefined,
      machines: [],
      createdAt: now,
      updatedAt: now,
    };
    crmRepo.update((d) => {
      d.factories.unshift(factory);
    });
    res.status(201).json({ ok: true, data: factory });
  });

  router.post('/api/crm/industrial/factories/:factoryId/machines', requireStaffAuth, requirePermission('industrial', 'edit'), (req, res) => {
    const p = req.body || {};
    if (!p.machineName || !p.productionLineName) {
      return res.status(400).json({ ok: false, error: 'نام خط تولید و نام دستگاه الزامی است.' });
    }
    const db = crmRepo.read();
    if (!db.factories.some((f) => f.id === req.params.factoryId)) {
      return res.status(404).json({ ok: false, error: 'کارخانه یافت نشد.' });
    }
    const machine = {
      id: `mch-${crypto.randomUUID()}`,
      hallName: p.hallName ? String(p.hallName).trim() : undefined,
      productionLineName: String(p.productionLineName).trim(),
      lineType: p.lineType ? String(p.lineType).trim() : undefined,
      machineName: String(p.machineName).trim(),
      model: p.model ? String(p.model).trim() : undefined,
      manufacturer: p.manufacturer ? String(p.manufacturer).trim() : undefined,
      serialNumber: p.serialNumber ? String(p.serialNumber).trim() : undefined,
      nameplateRef: p.nameplateRef ? String(p.nameplateRef).trim() : undefined,
      parts: [],
      maintenanceLogs: [],
      createdAt: new Date().toISOString(),
    };
    crmRepo.update((d) => {
      const fac = d.factories.find((f) => f.id === req.params.factoryId)!;
      fac.machines.unshift(machine);
      fac.updatedAt = new Date().toISOString();
    });
    res.status(201).json({ ok: true, data: machine });
  });

  router.post('/api/crm/industrial/factories/:factoryId/machines/:machineId/parts', requireStaffAuth, requirePermission('industrial', 'edit'), (req, res) => {
    const p = req.body || {};
    if (!p.partName) {
      return res.status(400).json({ ok: false, error: 'نام قطعه مصرفی الزامی است.' });
    }
    const part = {
      id: `prt-${crypto.randomUUID()}`,
      partName: String(p.partName).trim(),
      partType: p.partType || 'belt',
      sku: p.sku ? String(p.sku).trim() : undefined,
      technicalSpecs: String(p.technicalSpecs || '').trim(),
      allowedBrands: Array.isArray(p.allowedBrands)
        ? p.allowedBrands
        : String(p.allowedBrands || '')
            .split(/[,،]/)
            .map((s) => s.trim())
            .filter(Boolean),
      replacementIntervalDays: Math.max(1, Number(p.replacementIntervalDays) || 90),
      quantityPerUnit: Math.max(1, Number(p.quantityPerUnit) || 1),
      isCriticalOrRare: Boolean(p.isCriticalOrRare),
      lastPurchasedAt: p.lastPurchasedAt ? String(p.lastPurchasedAt) : undefined,
      nextEstimatedNeedAt: p.nextEstimatedNeedAt ? String(p.nextEstimatedNeedAt) : undefined,
      notes: p.notes ? String(p.notes) : undefined,
    };
    let saved = false;
    crmRepo.update((d) => {
      const fac = d.factories.find((f) => f.id === req.params.factoryId);
      const mch = fac?.machines.find((m) => m.id === req.params.machineId);
      if (fac && mch) {
        mch.parts.unshift(part);
        fac.updatedAt = new Date().toISOString();
        saved = true;
      }
    });
    if (!saved) return res.status(404).json({ ok: false, error: 'کارخانه یا دستگاه یافت نشد.' });
    res.status(201).json({ ok: true, data: part });
  });

  router.post('/api/crm/industrial/forza-records', requireStaffAuth, requirePermission('industrial', 'create'), (req, res) => {
    const ctx = req.staffAuth!;
    const p = req.body || {};
    if (!p.summary) {
      return res.status(400).json({ ok: false, error: 'خلاصه رکورد FORZA الزامی است.' });
    }
    const rec: ForzaDiagnosticRecord = {
      id: `frz-${crypto.randomUUID()}`,
      contactId: p.contactId,
      customerName: p.customerName,
      machineId: p.machineId,
      eventType: p.eventType || 'belt_marking_ocr',
      detectedCode: p.detectedCode ? String(p.detectedCode).trim() : undefined,
      recommendedSkus: Array.isArray(p.recommendedSkus)
        ? p.recommendedSkus
        : String(p.recommendedSkus || '')
            .split(/[,،]/)
            .map((s) => s.trim())
            .filter(Boolean),
      summary: String(p.summary).trim(),
      sourceSystem: 'crm_manual',
      createdAt: new Date().toISOString(),
    };
    crmRepo.update((d) => {
      d.forzaRecords.unshift(rec);
      if (rec.contactId) {
        appendCustomerEventInDb(d, {
          contactId: rec.contactId,
          eventType: 'forza_event',
          title: `ثبت رکورد تخصصی FORZA (${rec.eventType})`,
          details: rec.summary,
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
        });
      }
    });
    res.status(201).json({ ok: true, data: rec });
  });

  // Periodic purchase list generated from customer's registered factory machine parts
  router.get('/api/crm/industrial/periodic-purchase-list/:contactId', requireStaffAuth, requirePermission('industrial', 'view'), (req, res) => {
    const db = crmRepo.read();
    const facs = db.factories.filter((f) => f.contactId === req.params.contactId);
    const items: any[] = [];
    for (const f of facs) {
      for (const m of f.machines) {
        for (const p of m.parts) {
          items.push({
            factoryName: f.name,
            productionLineName: m.productionLineName,
            machineName: m.machineName,
            partId: p.id,
            partName: p.partName,
            sku: p.sku,
            technicalSpecs: p.technicalSpecs,
            quantityPerUnit: p.quantityPerUnit,
            replacementIntervalDays: p.replacementIntervalDays,
            isCriticalOrRare: p.isCriticalOrRare,
            nextEstimatedNeedAt: p.nextEstimatedNeedAt || 'نیاز به ثبت آخرین تاریخ خرید',
          });
        }
      }
    }
    res.json({ ok: true, data: items });
  });

  // ==================== 7. SMART DATA-DRIVEN INSIGHTS & EXECUTIVE SALES REPORT ====================
  router.get('/api/crm/insights', requireStaffAuth, (req, res) => {
    const db = crmRepo.read();
    const ctx = req.staffAuth!;
    const canViewFinance = ctx.isSuperAdmin || ctx.commercialLimits?.canViewFinancials || hasStaffPermission(ctx, 'finance', 'view') || hasStaffPermission(ctx, 'finance', 'view_financials');
    const scopedOrders = filterCrmRecordsByScope(db.orders, ctx, db);
    const scopedProformas = filterCrmRecordsByScope(db.proformas, ctx, db);
    const scopedPayments = filterCrmRecordsByScope(db.payments, ctx, db);
    const confirmedOrders = scopedOrders.filter((o) => o.status !== 'cancelled' && o.status !== 'returned');
    const paidOrders = confirmedOrders.filter((o) => o.financialStatus === 'paid');
    const unapprovedProformas = scopedProformas.filter(
      (p) => p.status === 'proforma_draft' || p.status === 'proforma_sent' || p.status === 'inquiry_new'
    );

    const hasEnoughPurchaseHistory = confirmedOrders.length >= 3;
    const customerSpend = new Map<string, { contactId: string; name: string; total: number; orderCount: number; lastOrderAt: string }>();
    for (const ord of confirmedOrders) {
      const key = ord.contactId || ord.customerName;
      const cur = customerSpend.get(key) || {
        contactId: ord.contactId || '',
        name: ord.customerName,
        total: 0,
        orderCount: 0,
        lastOrderAt: ord.createdAt,
      };
      cur.total += ord.payableAmount;
      cur.orderCount += 1;
      if (ord.createdAt > cur.lastOrderAt) cur.lastOrderAt = ord.createdAt;
      customerSpend.set(key, cur);
    }

    const highValueCustomers = Array.from(customerSpend.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);

    const proformasNeedingFollowup = db.proformas
      .filter((p) => p.status === 'proforma_sent' || p.status === 'revision_requested')
      .slice(0, 10)
      .map((p) => ({
        id: p.id,
        serial: p.proformaSerial,
        customerName: p.buyer.name,
        payableAmount: p.payableAmount,
        currency: p.currency,
        status: p.status,
        validUntilJalali: p.validUntilJalali,
      }));

    res.json({
      ok: true,
      data: {
        dataSufficiency: hasEnoughPurchaseHistory ? 'sufficient' : 'insufficient',
        insufficientDataMessage: hasEnoughPurchaseHistory
          ? undefined
          : 'اطلاعات کافی نیست — پس از ثبت حداقل ۳ سفارش قطعی، تحلیل‌های روند خرید و پیشنهاد خرید مجدد دقیق‌تر می‌شوند.',
        highValueCustomers: canViewFinance ? highValueCustomers : [],
        proformasNeedingFollowup: canViewFinance ? proformasNeedingFollowup : [],
        salesSummary: canViewFinance ? {
          proformaPipelineAmount: unapprovedProformas.reduce((s, p) => s + p.payableAmount, 0),
          confirmedSalesAmount: confirmedOrders.reduce((s, o) => s + o.payableAmount, 0),
          collectedPaymentsAmount: scopedPayments
            .filter((p) => p.verificationStatus === 'approved')
            .reduce((s, p) => s + p.amount, 0),
          receivablesEstimated: Math.max(
            0,
            confirmedOrders.reduce((s, o) => s + o.payableAmount, 0) -
              scopedPayments.filter((p) => p.verificationStatus === 'approved').reduce((s, p) => s + p.amount, 0)
          ),
          confirmedOrdersCount: confirmedOrders.length,
          paidOrdersCount: paidOrders.length,
          note: 'پیش‌فاکتورهای تاییدنشده هرگز در مبلغ فروش قطعی محاسبه نمی‌شوند.',
        } : undefined,
      },
    });
  });

  // ==================== 8. HIGH-SCALE PAGINATED CATALOG / SKU SEARCH (10,000+ SKUs FAST) ====================
  router.get('/api/crm/catalog/search', requireStaffAuth, (req, res) => {
    const db = crmRepo.read();
    const q = String(req.query.q || '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));

    const matched = q
      ? db.priceListItems.filter(
          (item) =>
            item.sku.toLowerCase().includes(q) ||
            item.title.toLowerCase().includes(q) ||
            (item.accountingCode && item.accountingCode.toLowerCase().includes(q)) ||
            (item.category && item.category.toLowerCase().includes(q))
        )
      : db.priceListItems;

    const start = (page - 1) * limit;
    res.json({
      ok: true,
      total: matched.length,
      page,
      limit,
      data: matched.slice(start, start + limit),
    });
  });

  // ==================== 9. SYSTEM SETTINGS & JSON BACKUPS / RESTORE ====================
  router.get('/api/crm/system-settings', requireStaffAuth, (_req, res) => {
    res.json({ ok: true, data: crmRepo.read().systemSettings });
  });

  router.put('/api/crm/system-settings', requireStaffAuth, requirePermission('settings', 'edit'), (req, res) => {
    const ctx = req.staffAuth!;
    let updated: any;
    crmRepo.update((d) => {
      const p = req.body || {};
      if (p.companyName !== undefined) d.systemSettings.companyName = String(p.companyName).trim();
      if (p.defaultCurrency === 'TOMAN' || p.defaultCurrency === 'IRR') {
        d.systemSettings.defaultCurrency = p.defaultCurrency;
      }
      if (Array.isArray(p.industries)) d.systemSettings.industries = p.industries;
      if (Array.isArray(p.customerTypes)) d.systemSettings.customerTypes = p.customerTypes;
      if (Array.isArray(p.salesChannels)) d.systemSettings.salesChannels = p.salesChannels;
      if (Array.isArray(p.shippingMethods)) d.systemSettings.shippingMethods = p.shippingMethods;
      d.systemSettings.updatedAt = new Date().toISOString();
      updated = d.systemSettings;
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'system_settings_updated',
        module: 'settings',
        status: 'success',
      });
    });
    res.json({ ok: true, data: updated });
  });

  router.get('/api/crm/backups', requireStaffAuth, requirePermission('settings', 'view'), async (_req, res) => {
    try {
      res.json({ ok: true, data: await crmRepo.listBackups() });
    } catch (error) {
      res.status(503).json({ ok: false, error: error instanceof Error ? error.message : 'بازیابی فهرست پشتیبان ناموفق بود.' });
    }
  });

  router.post('/api/crm/backups', requireStaffAuth, requirePermission('settings', 'edit'), async (req, res) => {
    const ctx = req.staffAuth!;
    try {
      const bk = await crmRepo.createBackup(String(req.body?.reason || 'manual'));
      crmRepo.update((d) => {
        appendSecurityAuditLogInDb(d, {
          userId: ctx.user.id,
          userName: ctx.user.fullName,
          action: 'backup_created',
          module: 'settings',
          status: 'success',
          details: bk.fileName,
        });
      });
      res.status(201).json({ ok: true, data: bk });
    } catch (error) {
      res.status(503).json({ ok: false, error: error instanceof Error ? error.message : 'تهیه نسخه پشتیبان ناموفق بود.' });
    }
  });

  router.post('/api/crm/backups/restore', requireStaffAuth, requirePermission('settings', 'approve'), async (req, res) => {
    const ctx = req.staffAuth!;
    if (!ctx.isSuperAdmin) {
      return res.status(403).json({ ok: false, error: 'بازیابی نسخه پشتیبان فقط توسط مدیر مجموعه مجاز است.' });
    }
    const { fileName } = req.body || {};
    if (!fileName) return res.status(400).json({ ok: false, error: 'نام فایل پشتیبان الزامی است.' });
    try {
      await crmRepo.restoreBackup(String(fileName));
      crmRepo.update((d) => {
        appendSecurityAuditLogInDb(d, {
          userId: ctx.user.id,
          userName: ctx.user.fullName,
          action: 'backup_restored',
          module: 'settings',
          status: 'success',
          details: String(fileName),
        });
      });
      res.json({ ok: true, message: 'نسخه پشتیبان با موفقیت بازیابی شد.' });
    } catch (err: any) {
      res.status(400).json({ ok: false, error: err?.message || 'خطا در بازیابی نسخه پشتیبان' });
    }
  });

  // Safe Factory Reset: wipes all operational/test records while preserving users, roles, settings, and price list structures
  router.post('/api/crm/system/factory-reset', requireStaffAuth, async (req, res) => {
    const ctx = req.staffAuth!;
    if (!ctx.isSuperAdmin && !hasStaffPermission(ctx, 'settings', 'approve')) {
      return res.status(403).json({
        ok: false,
        error: 'پاکسازی داده‌های آزمایشی و شروع از صفر فقط توسط مدیر ارشد مجموعه مجاز است.',
      });
    }

    const { keepCatalog = true, nextSerial = 1001 } = req.body || {};
    const serialStart = Math.max(1, Math.floor(Number(nextSerial) || 1001));
    let bk;
    try {
      bk = await crmRepo.createBackup('pre_factory_reset');
    } catch (error) {
      return res.status(503).json({ ok: false, error: error instanceof Error ? error.message : 'تهیه نسخه پشتیبان پیش از بازنشانی ناموفق بود.' });
    }
    const now = new Date().toISOString();

    crmRepo.update((d) => {
      d.contacts = [];
      d.customerAddresses = [];
      d.customerRelatedPersons = [];
      d.customerMergeLogs = [];
      d.deals = [];
      d.inquiries = [];
      d.proformas = [];
      d.proformaVersions = [];
      d.finalInvoices = [];
      d.orders = [];
      d.payments = [];
      d.cheques = [];
      d.creditReservations = [];
      d.supplyRequests = [];
      d.shipments = [];
      d.returns = [];
      d.activities = [];
      d.notifications = [];
      d.supportTickets = [];
      d.smsMessages = [];
      d.smsReceived = [];
      d.dailyTasks = [];
      d.cards = [];
      d.factories = [];
      d.forzaRecords = [];
      d.customerEvents = [];
      d.dossierNotes = [];
      d.attachments = [];
      d.pinnedRecords = [];
      d.approvalRequests = [];
      d.commissionRecords = [];
      d.automationRuns = [];
      d.importLogs = [];
      d.exportLogs = [];

      if (!keepCatalog) {
        d.priceListItems = [];
      }

      d.sellerProfile.nextProformaSerial = serialStart;
      d.sellerProfile.nextInvoiceSerial = serialStart;
      d.sellerProfile.updatedAt = now;

      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'factory_reset_executed',
        module: 'settings',
        status: 'success',
        details: `پاکسازی امن داده‌های آزمایشی انجام شد (بکاپ خودکار: ${bk.fileName} · حفظ کاتالوگ کالا: ${keepCatalog ? 'بله' : 'خیر'})`,
      });
    });

    res.json({
      ok: true,
      backupFileName: bk.fileName,
      message: `پاکسازی داده‌های آزمایشی با موفقیت انجام شد. نسخه پشتیبان خودکار (${bk.fileName}) قبل از پاکسازی ذخیره گردید.`,
    });
  });

  // ==================== 10. DAILY STAFF TASKS BOARD & COMPLETION REPORTS ====================
  router.get('/api/crm/daily-tasks', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const canSeeAll =
      ctx.isSuperAdmin ||
      ctx.roleCodes.includes('sales_manager') ||
      hasStaffPermission(ctx, 'staff', 'view');
    const list = canSeeAll
      ? db.dailyTasks
      : db.dailyTasks.filter(
          (t) =>
            t.assignedToUserId === ctx.user.id ||
            t.assignedByUserId === ctx.user.id ||
            t.assignedToName === ctx.user.fullName
        );
    res.json({ ok: true, data: list });
  });

  router.post('/api/crm/daily-tasks', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const p = req.body || {};
    if (!p.title || !String(p.title).trim()) {
      return res.status(400).json({ ok: false, error: 'عنوان وظیفه روزانه الزامی است.' });
    }
    const db = crmRepo.read();
    const targetUser =
      db.users.find((u) => u.id === p.assignedToUserId) ||
      db.users.find((u) => u.fullName === p.assignedToName) ||
      ctx.user;

    const now = new Date().toISOString();
    const task: DailyTaskRecord = {
      id: `dtask-${crypto.randomUUID()}`,
      title: String(p.title).trim(),
      description: p.description ? String(p.description).trim() : '',
      assignedToUserId: targetUser.id,
      assignedToName: targetUser.fullName,
      assignedByUserId: ctx.user.id,
      assignedByName: ctx.user.fullName,
      dueDateJalali: p.dueDateJalali ? String(p.dueDateJalali).trim() : formatJalaliDate(),
      dueRawDate: p.dueRawDate ? String(p.dueRawDate).trim() : now.slice(0, 10),
      priority: p.priority || 'normal',
      status: 'todo',
      contactId: p.contactId || undefined,
      contactName: p.contactName || undefined,
      dealId: p.dealId || undefined,
      dealTitle: p.dealTitle || undefined,
      orderId: p.orderId || undefined,
      proformaId: p.proformaId || undefined,
      createdAt: now,
      updatedAt: now,
    };

    crmRepo.update((d) => {
      d.dailyTasks.unshift(task);
      d.notifications.unshift({
        id: `ntf-${crypto.randomUUID()}`,
        userId: targetUser.id,
        title: `وظیفه جدید برای شما: ${task.title}`,
        body: `توسط ${ctx.user.fullName} · مهلت: ${task.dueDateJalali}`,
        severity: task.priority === 'urgent' ? 'urgent' : 'info',
        targetModule: 'staff',
        relatedEntityId: task.id,
        isRead: false,
        createdAt: now,
      });
    });

    res.status(201).json({ ok: true, data: task });
  });

  router.patch('/api/crm/daily-tasks/:id', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const existing = db.dailyTasks.find((t) => t.id === req.params.id);
    if (!existing) return res.status(404).json({ ok: false, error: 'وظیفه یافت نشد.' });

    let updated!: DailyTaskRecord;
    crmRepo.update((d) => {
      const t = d.dailyTasks.find((item) => item.id === req.params.id)!;
      const p = req.body || {};
      if (p.title !== undefined) t.title = String(p.title).trim() || t.title;
      if (p.description !== undefined) t.description = String(p.description).trim();
      if (p.priority !== undefined) t.priority = p.priority;
      if (p.dueDateJalali !== undefined) t.dueDateJalali = String(p.dueDateJalali).trim();
      if (p.dueRawDate !== undefined) t.dueRawDate = String(p.dueRawDate).trim();
      if (p.assignedToUserId !== undefined) {
        const u = d.users.find((usr) => usr.id === p.assignedToUserId);
        if (u) {
          t.assignedToUserId = u.id;
          t.assignedToName = u.fullName;
        }
      }
      if (p.completionReport !== undefined) {
        t.completionReport = String(p.completionReport).trim();
      }
      if (p.status !== undefined) {
        t.status = p.status;
        if (p.status === 'completed' && !t.completedAt) {
          t.completedAt = formatPersianDateTime();
          if (t.assignedByUserId !== ctx.user.id) {
            d.notifications.unshift({
              id: `ntf-${crypto.randomUUID()}`,
              userId: t.assignedByUserId,
              title: `وظیفه «${t.title}» توسط ${ctx.user.fullName} انجام شد`,
              body: t.completionReport || undefined,
              severity: 'info',
              targetModule: 'staff',
              relatedEntityId: t.id,
              isRead: false,
              createdAt: new Date().toISOString(),
            });
          }
        }
      }
      t.updatedAt = new Date().toISOString();
      updated = t;
    });

    res.json({ ok: true, data: updated });
  });

  router.delete('/api/crm/daily-tasks/:id', requireStaffAuth, (req, res) => {
    crmRepo.update((d) => {
      d.dailyTasks = d.dailyTasks.filter((t) => t.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  // ==================== 11. PERSISTENT CARDS & CARD PIPELINES ====================
  router.get('/api/crm/cards', requireStaffAuth, (_req, res) => {
    const db = crmRepo.read();
    res.json({
      ok: true,
      data: {
        cards: db.cards || [],
        cardPipelines: db.cardPipelines || [],
      },
    });
  });

  router.post('/api/crm/cards', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const p = req.body || {};
    if (!p.title || !String(p.title).trim()) {
      return res.status(400).json({ ok: false, error: 'عنوان کارت الزامی است.' });
    }
    const db = crmRepo.read();
    const pipe =
      db.cardPipelines.find((cp) => cp.id === p.pipelineId) || db.cardPipelines[0];
    const stage =
      pipe?.stages.find((st) => st.id === p.stageId) || pipe?.stages[0];

    const card: CardItemRecord = {
      id: `card-${crypto.randomUUID()}`,
      title: String(p.title).trim(),
      description: p.description ? String(p.description).trim() : '',
      pipelineId: pipe?.id || 'card-pipeline-operations',
      pipelineName: pipe?.name || 'کاریز پیگیری و عملیات مشتریان',
      stageId: stage?.id || 'planned',
      stageName: stage?.title || 'برنامه‌ریزی شده',
      owner: String(p.owner || ctx.user.fullName).trim(),
      ownerUserId: p.ownerUserId || ctx.user.id,
      personName: p.personName ? String(p.personName).trim() : undefined,
      companyName: p.companyName ? String(p.companyName).trim() : undefined,
      relatedDealTitle: p.relatedDealTitle ? String(p.relatedDealTitle).trim() : undefined,
      relatedDealId: p.relatedDealId || undefined,
      dueDate: p.dueDate ? String(p.dueDate).trim() : undefined,
      dueTime: p.dueTime ? String(p.dueTime).trim() : undefined,
      hasWarning: Boolean(p.hasWarning),
      createdAt: formatPersianDateTime(),
      updatedAt: new Date().toISOString(),
    };

    crmRepo.update((d) => {
      d.cards.unshift(card);
    });
    res.status(201).json({ ok: true, data: card });
  });

  router.patch('/api/crm/cards/:id', requireStaffAuth, (req, res) => {
    let updated: CardItemRecord | null = null;
    crmRepo.update((d) => {
      const c = d.cards.find((item) => item.id === req.params.id);
      if (!c) return;
      const p = req.body || {};
      if (p.title !== undefined) c.title = String(p.title).trim() || c.title;
      if (p.description !== undefined) c.description = String(p.description).trim();
      if (p.stageId !== undefined) {
        c.stageId = String(p.stageId);
        const pipe = d.cardPipelines.find((cp) => cp.id === c.pipelineId) || d.cardPipelines[0];
        const st = pipe?.stages.find((s) => s.id === c.stageId);
        if (st) c.stageName = st.title;
      }
      if (p.stageName !== undefined) c.stageName = String(p.stageName);
      if (p.owner !== undefined) c.owner = String(p.owner).trim();
      if (p.personName !== undefined) c.personName = String(p.personName).trim();
      if (p.companyName !== undefined) c.companyName = String(p.companyName).trim();
      if (p.relatedDealTitle !== undefined) c.relatedDealTitle = String(p.relatedDealTitle).trim();
      if (p.dueDate !== undefined) c.dueDate = String(p.dueDate).trim();
      if (p.dueTime !== undefined) c.dueTime = String(p.dueTime).trim();
      if (p.hasWarning !== undefined) c.hasWarning = Boolean(p.hasWarning);
      c.updatedAt = new Date().toISOString();
      updated = c;
    });
    if (!updated) return res.status(404).json({ ok: false, error: 'کارت یافت نشد.' });
    res.json({ ok: true, data: updated });
  });

  router.delete('/api/crm/cards/:id', requireStaffAuth, (req, res) => {
    crmRepo.update((d) => {
      d.cards = d.cards.filter((c) => c.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  router.put('/api/crm/card-pipelines/:id', requireStaffAuth, (req, res) => {
    const p = req.body || {};
    let saved!: CardPipelineRecord;
    crmRepo.update((d) => {
      const idx = d.cardPipelines.findIndex((cp) => cp.id === req.params.id);
      const nextPipe: CardPipelineRecord = {
        id: req.params.id,
        name: String(p.name || 'کاریز کارت').trim(),
        rottenRateAll: Boolean(p.rottenRateAll),
        warningLimit: Boolean(p.warningLimit),
        stages: Array.isArray(p.stages) ? p.stages : [],
        updatedAt: new Date().toISOString(),
      };
      if (idx >= 0) {
        d.cardPipelines[idx] = nextPipe;
      } else {
        d.cardPipelines.push(nextPipe);
      }
      saved = nextPipe;
    });
    res.json({ ok: true, data: saved });
  });

  // ==================== 12. PUBLIC TOKEN-GUARDED PROFORMA VIEW & ONLINE CUSTOMER APPROVAL ====================
  router.post('/api/crm/proformas/:id/share-token', requireStaffAuth, async (req, res, next) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const pf = db.proformas.find((p) => p.id === req.params.id);
    if (!pf) return res.status(404).json({ ok:false,error:'پیش‌فاکتور یافت نشد.' });
    if(!['proforma_draft','draft','proforma_sent'].includes(pf.status)) return res.status(409).json({ok:false,code:'PROFORMA_INVALID_TRANSITION',error:'فقط پیش‌نویس معتبر یا سند ارسال‌شده قابل اشتراک است.'});
    const gate=await checkSepidarSale(db,{items:pf.items,resources:['prices']});
    if(!gate.ok)return res.status(409).json(gate);
    let token: string|undefined;
    let violation: {code:string;error:string}|undefined;
    const now = new Date();
    try { await crmRepo.update(d=>{
      const target=d.proformas.find(p=>p.id===pf.id);
      if(!target||target.updatedAt!==pf.updatedAt||target.externalRevision!==pf.externalRevision){violation={code:'PROFORMA_CHANGED',error:'سند تغییر کرده است؛ دوباره بررسی کنید.'};return;}
      if(!['proforma_draft','draft','proforma_sent'].includes(target.status)||d.orders.some(o=>o.proformaId===target.id&&o.status!=='cancelled')){violation={code:'PROFORMA_INVALID_TRANSITION',error:'سند در مرحله مجاز اشتراک نیست.'};return;}
      if(!target.items.length||target.items.some(it=>!(Number(it.unitPrice)>0)||!(Number(it.quantity)>0))||!['IRR','TOMAN'].includes(target.currency)){violation={code:'PROFORMA_UNPRICED',error:'قیمت، تعداد و واحد پول همه اقلام باید معتبر باشند.'};return;}
      if(target.status==='proforma_sent'&&isProformaExpired(target,now)){violation={code:'PROFORMA_EXPIRED',error:'اعتبار سند پایان یافته است؛ نسخه جدید لازم است.'};return;}
      if(target.status!=='proforma_sent'){
        const invalid=validateProformaStatusTransition(target.status as any,'proforma_sent');
        if(invalid){violation={code:'PROFORMA_INVALID_TRANSITION',error:invalid};return;}
        target.status='proforma_sent';
        target.priceValidityDate=new Date(now.getTime()+24*60*60*1000).toISOString();
        target.validUntilJalali=formatJalaliDate(new Date(target.priceValidityDate));
        target.validityDays=1;
        target.sentAt=formatPersianDateTime();
        target.timeline.unshift({id:`ptl-${crypto.randomUUID()}`,action:'ایجاد لینک اختصاصی مشاهده و تایید آنلاین مشتری',actor:ctx.user.fullName,timestamp:formatPersianDateTime()});
      }
      if(!target.shareToken)target.shareToken=`pfshare_${crypto.randomBytes(18).toString('hex')}`;
      token=target.shareToken;
      target.sharedAt=now.toISOString();
      target.updatedAt=now.toISOString();
    }); } catch(err){return next(err);}
    if(violation)return res.status(409).json({ok:false,...violation});
    if(!token)return res.status(409).json({ok:false,code:'PROFORMA_LINK_UNAVAILABLE'});
    res.json({ok:true,shareToken:token,sharePath:`/?proformaShare=${encodeURIComponent(token)}`});
  });

  router.get('/api/public/proformas/:token', (req, res) => {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 16) {
      return res.status(404).json({ ok: false, error: 'لینک پیش‌فاکتور نامعتبر است.' });
    }
    const db = crmRepo.read();
    const pf = db.proformas.find((p) => p.shareToken === token);
    if (!pf || ['draft','proforma_draft','inquiry_new'].includes(pf.status)) {
      return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد یا لینک منقضی شده است.' });
    }
    res.set('Cache-Control','no-store');
    res.json({
      ok: true,
      data: {
        proforma: pf,
        sellerProfile: db.sellerProfile,
        companyName: db.systemSettings.companyName,
      },
    });
  });

  router.post('/api/public/proformas/:token/decision', async (req, res, next) => {
    const token = String(req.params.token || '').trim();
    const { decision, note, selectedPaymentMethod } = req.body || {};
    if (decision !== 'approve' && decision !== 'request_revision') {
      return res.status(400).json({ ok: false, error: 'نوع تصمیم نامعتبر است.' });
    }
    const db = crmRepo.read();
    const pf = db.proformas.find((p) => p.shareToken === token);
    if (!pf) {
      return res.status(404).json({ ok: false, error: 'پیش‌فاکتور یافت نشد.' });
    }

    const now = new Date().toISOString();
    let updatedPf: any;
    let decisionErr: {code:string;error:string}|undefined;
    try { await crmRepo.update((d) => {
      const target = d.proformas.find(p=>p.id===pf.id && p.shareToken===token);
      if(!target){decisionErr={code:'PROFORMA_LINK_REVOKED',error:'لینک این نسخه دیگر معتبر نیست.'};return;}
      if(target.status!=='proforma_sent'||isProformaExpired(target)){decisionErr={code:'PROFORMA_DECISION_CLOSED',error:'این نسخه دیگر قابل تأیید یا درخواست اصلاح نیست.'};return;}
      const nextStatus=decision==='approve'?'customer_approved':'revision_requested';
      const transitionErr=validateProformaStatusTransition(target.status as any,nextStatus);
      if(transitionErr){decisionErr={code:'PROFORMA_INVALID_TRANSITION',error:transitionErr};return;}
      if(selectedPaymentMethod!==undefined && (!['cash','credit','check'].includes(selectedPaymentMethod)|| (selectedPaymentMethod!=='cash' && !d.contacts.find(c=>c.id===target.contactId)?.paymentProfile?.allowedMethods?.includes(selectedPaymentMethod)))){decisionErr={code:'PAYMENT_METHOD_NOT_ALLOWED',error:'روش پرداخت انتخاب‌شده برای این مشتری مجاز نیست.'};return;}
      const cleanNote = note ? String(note).trim().slice(0,2000) : '';
      target.customerDecisionNote=cleanNote;
      target.customerDecidedAt=now;
      if(decision==='approve'&&selectedPaymentMethod)target.selectedPaymentMethod=selectedPaymentMethod;
      if (decision === 'approve') {
        target.status = 'customer_approved';
        target.approvedAt = formatPersianDateTime();
        target.timeline.unshift({
          id: `ptl-${crypto.randomUUID()}`,
          action: 'تایید آنلاین پیش‌فاکتور توسط مشتری از طریق لینک اختصاصی',
          actor: target.buyer.name || 'مشتری',
          timestamp: formatPersianDateTime(),
          details: cleanNote || undefined,
        });
      } else {
        target.status = 'revision_requested';
        target.customerRequestNote = cleanNote || target.customerRequestNote;
        target.timeline.unshift({
          id: `ptl-${crypto.randomUUID()}`,
          action: 'ثبت درخواست اصلاح پیش‌فاکتور توسط مشتری (لینک آنلاین)',
          actor: target.buyer.name || 'مشتری',
          timestamp: formatPersianDateTime(),
          details: cleanNote || undefined,
        });
      }
      target.updatedAt = now;
      updatedPf = target;

      if (target.contactId) {
        appendCustomerEventInDb(d, {
          contactId: target.contactId,
          eventType: 'customer_decision',
          title:
            decision === 'approve'
              ? `تایید آنلاین پیش‌فاکتور #${target.proformaSerial} توسط مشتری`
              : `درخواست اصلاح پیش‌فاکتور #${target.proformaSerial} توسط مشتری`,
          details: cleanNote || undefined,
          actor: target.buyer.name || 'مشتری',
          sourceSystem: 'crm',
          relatedProformaId: target.id,
        });
      }

      d.notifications.unshift({
        id: `ntf-${crypto.randomUUID()}`,
        title:
          decision === 'approve'
            ? `پیش‌فاکتور #${target.proformaSerial} توسط ${target.buyer.name} تایید شد`
            : `درخواست اصلاح روی پیش‌فاکتور #${target.proformaSerial} (${target.buyer.name})`,
        body: cleanNote || undefined,
        severity: decision === 'approve' ? 'info' : 'warning',
        targetModule: 'proformas',
        relatedEntityId: target.id,
        isRead: false,
        createdAt: now,
      });
    }); } catch(err) { return next(err); }
    if(decisionErr) return res.status(409).json({ok:false,...decisionErr});

    res.json({ ok: true, data: updatedPf });
  });

  return router;
}
