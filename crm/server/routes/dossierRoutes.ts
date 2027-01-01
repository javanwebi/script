import { databaseEnabled, transaction } from '../../../server/db/connection.ts';
import { readDossierForzaSummary } from '../dossierForzaSummary.ts';
import { Router } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  addDaysToDate,
  appendCustomerEventInDb,
  appendSecurityAuditLogInDb,
  AttachmentRecord,
  computeProformaFinancials,
  crmRepo,
  CustomFieldDefinitionRecord,
  DossierNoteRecord,
  formatJalaliDate,
  formatPersianDateTime,
  PinnedRecordItem,
  ProformaRecord,
  RecurringFollowupConfig,
} from '../db.ts';
import { filterRecordsByDataScope, requirePermission, requireStaffAuth } from '../auth.ts';
import { resolveSafeChildPath } from '../security.ts';

const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/plain',
  'text/csv',
]);

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB

function serializeStructuredText(value:any):string{
  if(value===undefined||value===null||value==='')return '';
  if(typeof value==='string'||typeof value==='number'||typeof value==='boolean')return String(value);
  if(Array.isArray(value))return value.map(serializeStructuredText).filter(Boolean).join(' · ');
  if(typeof value==='object')return Object.entries(value).map(([key,item])=>{const rendered=serializeStructuredText(item);return rendered?key+': '+rendered:'';}).filter(Boolean).join(' · ');
  return '';
}

function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function getSafeExtension(fileName: string, mimeType: string): string {
  const map: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'application/pdf': '.pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
    'application/vnd.ms-excel': '.xls',
    'text/plain': '.txt',
    'text/csv': '.csv',
  };
  if (map[mimeType]) return map[mimeType];
  const ext = path.extname(fileName || '').toLowerCase();
  return /^\.[a-z0-9]{2,5}$/.test(ext) ? ext : '.bin';
}

export function createDossierRouter(): Router {
  const router = Router();

  router.get('/api/crm/contacts/:id/forza-summary',requireStaffAuth,requirePermission('contacts','view'),async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    if(process.env.CRM_RUNTIME_BACKEND!=='postgres'||process.env.CRM_PREVIEW_MODE==='1'||
      process.env.CUSTOMER_360_LOCAL_VAULT_ENABLED!=='true'||!databaseEnabled()) {
      return res.json({ok:true,data:{status:'disabled',consultations:[],imageIdentifications:[]}});
    }
    const contactId=String(req.params.id || '').trim();
    if(!contactId||contactId.length>200)return res.status(400).json({ok:false,error:'شناسهٔ پرونده معتبر نیست.'});
    try{
      const ctx=req.staffAuth!;
      const db=crmRepo.read();
      const contact=db.contacts.find(row=>row.id===contactId);
      if(!contact||!filterRecordsByDataScope(ctx,[contact],db).length)
        return res.status(404).json({ok:false,error:'پرونده در دسترس نیست.'});
      const data=await transaction(async client=>{
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return readDossierForzaSummary(client,contact.id);
      });
      return res.json({ok:true,data});
    }catch{return res.status(503).json({ok:false,error:'سابقهٔ فورزا در دسترس نیست.'});}
  });

  // ==================== 1. PINNED RECORDS (PER STAFF USER) ====================
  router.get('/api/crm/pins', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const pins = db.pinnedRecords.filter((p) => p.userId === ctx.user.id);
    res.json({ ok: true, data: pins });
  });

  router.post('/api/crm/pins/toggle', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const { entityType, entityId, title, subtitle } = req.body || {};
    if (!['contact', 'deal', 'order', 'proforma'].includes(entityType) || !entityId) {
      return res.status(400).json({ ok: false, error: 'نوع یا شناسه پرونده نامعتبر است.' });
    }

    let pinned = false;
    let userPins: PinnedRecordItem[] = [];

    crmRepo.update((d) => {
      const idx = d.pinnedRecords.findIndex(
        (p) => p.userId === ctx.user.id && p.entityType === entityType && p.entityId === entityId
      );
      if (idx >= 0) {
        d.pinnedRecords.splice(idx, 1);
        pinned = false;
      } else {
        const item: PinnedRecordItem = {
          id: `pin-${crypto.randomUUID()}`,
          userId: ctx.user.id,
          entityType,
          entityId: String(entityId),
          title: String(title || 'پرونده').trim().slice(0, 120),
          subtitle: subtitle ? String(subtitle).trim().slice(0, 120) : undefined,
          pinnedAt: new Date().toISOString(),
        };
        d.pinnedRecords.unshift(item);
        // Keep max 25 pinned records per user
        const otherPins = d.pinnedRecords.filter((p) => p.userId !== ctx.user.id);
        const myPins = d.pinnedRecords.filter((p) => p.userId === ctx.user.id).slice(0, 25);
        d.pinnedRecords = [...myPins, ...otherPins];
        pinned = true;
      }
      userPins = d.pinnedRecords.filter((p) => p.userId === ctx.user.id);
    });

    res.json({ ok: true, pinned, data: userPins });
  });

  // ==================== 2. DYNAMIC CUSTOM FIELDS ====================
  router.get('/api/crm/custom-fields', requireStaffAuth, (req, res) => {
    const entityType = req.query.entityType ? String(req.query.entityType) : '';
    const db = crmRepo.read();
    const list = entityType
      ? db.customFieldDefinitions.filter((f) => f.entityType === entityType)
      : db.customFieldDefinitions;
    res.json({ ok: true, data: list });
  });

  router.post('/api/crm/custom-fields', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const { entityType = 'contact', label, fieldType = 'text', options, required = false } = req.body || {};
    if (!['contact', 'deal', 'order'].includes(entityType)) {
      return res.status(400).json({ ok: false, error: 'نوع موجودیت فیلد نامعتبر است.' });
    }
    const cleanLabel = String(label || '').trim();
    if (!cleanLabel) {
      return res.status(400).json({ ok: false, error: 'عنوان فیلد سفارشی الزامی است.' });
    }
    const safeFieldType = ['text', 'number', 'date', 'select', 'checkbox'].includes(fieldType)
      ? fieldType
      : 'text';
    const key = `cf_${crypto.randomUUID().slice(0, 8)}`;

    const created: CustomFieldDefinitionRecord = {
      id: `cfdef-${crypto.randomUUID()}`,
      entityType,
      label: cleanLabel.slice(0, 80),
      key,
      fieldType: safeFieldType,
      options:
        safeFieldType === 'select' && Array.isArray(options)
          ? options.map((o: any) => String(o).trim()).filter(Boolean)
          : undefined,
      required: Boolean(required),
      createdBy: ctx.user.fullName,
      createdAt: new Date().toISOString(),
    };

    crmRepo.update((d) => {
      d.customFieldDefinitions.push(created);
    });

    res.status(201).json({ ok: true, data: created });
  });

  router.delete('/api/crm/custom-fields/:id', requireStaffAuth, (req, res) => {
    crmRepo.update((d) => {
      d.customFieldDefinitions = d.customFieldDefinitions.filter((f) => f.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  router.patch('/api/crm/custom-fields/values/:entityType/:entityId', requireStaffAuth, (req, res) => {
    const { entityType, entityId } = req.params;
    const values = req.body?.values;
    if (!values || typeof values !== 'object') {
      return res.status(400).json({ ok: false, error: 'مقادیر فیلدهای سفارشی نامعتبر است.' });
    }

    let found = false;
    crmRepo.update((d) => {
      if (entityType === 'contact') {
        const c = d.contacts.find((x) => x.id === entityId);
        if (c) {
          c.customFields = { ...(c.customFields || {}), ...values };
          c.updatedAt = new Date().toISOString();
          found = true;
        }
      } else if (entityType === 'deal') {
        const dl = d.deals.find((x) => x.id === entityId);
        if (dl) {
          dl.customFields = { ...(dl.customFields || {}), ...values };
          dl.updatedAt = new Date().toISOString();
          found = true;
        }
      } else if (entityType === 'order') {
        const ord = d.orders.find((x) => x.id === entityId) as any;
        if (ord) {
          ord.customFields = { ...(ord.customFields || {}), ...values };
          ord.updatedAt = new Date().toISOString();
          found = true;
        }
      }
    });

    if (!found) {
      return res.status(404).json({ ok: false, error: 'پرونده مورد نظر یافت نشد.' });
    }
    res.json({ ok: true });
  });

  // ==================== 3. INLINE DOSSIER NOTES (WITH PINNING) ====================
  router.get('/api/crm/dossier-notes', requireStaffAuth, (req, res) => {
    const { entityType, entityId } = req.query;
    const db = crmRepo.read();
    let list = db.dossierNotes;
    if (entityType) list = list.filter((n) => n.entityType === entityType);
    if (entityId) list = list.filter((n) => n.entityId === entityId);
    res.json({ ok: true, data: list });
  });

  router.post('/api/crm/dossier-notes', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const { entityType, entityId, content, isPinned = false, contactId } = req.body || {};
    if (!['contact', 'deal', 'order', 'proforma'].includes(entityType) || !entityId) {
      return res.status(400).json({ ok: false, error: 'نوع یا شناسه پرونده نامعتبر است.' });
    }
    const clean = String(content || '').trim();
    if (!clean) {
      return res.status(400).json({ ok: false, error: 'متن یادداشت نمی‌تواند خالی باشد.' });
    }

    const now = new Date().toISOString();
    const note: DossierNoteRecord = {
      id: `dnote-${crypto.randomUUID()}`,
      entityType,
      entityId: String(entityId),
      content: clean,
      isPinned: Boolean(isPinned),
      authorUserId: ctx.user.id,
      authorName: ctx.user.fullName,
      createdAt: now,
      updatedAt: now,
    };

    crmRepo.update((d) => {
      d.dossierNotes.unshift(note);
      const targetContactId = entityType === 'contact' ? String(entityId) : contactId;
      if (targetContactId) {
        appendCustomerEventInDb(d, {
          contactId: targetContactId,
          eventType: 'correspondence',
          title: 'ثبت یادداشت پرونده',
          details: clean.slice(0, 260),
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
          relatedDealId: entityType === 'deal' ? String(entityId) : undefined,
          relatedProformaId: entityType === 'proforma' ? String(entityId) : undefined,
        });
      }
    });

    res.status(201).json({ ok: true, data: note });
  });

  router.patch('/api/crm/dossier-notes/:id', requireStaffAuth, (req, res) => {
    let updated: DossierNoteRecord | null = null;
    crmRepo.update((d) => {
      const n = d.dossierNotes.find((x) => x.id === req.params.id);
      if (!n) return;
      if (req.body?.content !== undefined) n.content = String(req.body.content).trim() || n.content;
      if (req.body?.isPinned !== undefined) n.isPinned = Boolean(req.body.isPinned);
      n.updatedAt = new Date().toISOString();
      updated = n;
    });
    if (!updated) return res.status(404).json({ ok: false, error: 'یادداشت یافت نشد.' });
    res.json({ ok: true, data: updated });
  });

  router.delete('/api/crm/dossier-notes/:id', requireStaffAuth, (req, res) => {
    crmRepo.update((d) => {
      d.dossierNotes = d.dossierNotes.filter((n) => n.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  // ==================== 4. PROTECTED FILE ATTACHMENTS ====================
  router.get('/api/crm/attachments', requireStaffAuth, (req, res) => {
    const { entityType, entityId } = req.query;
    const db = crmRepo.read();
    let list = db.attachments;
    if (entityType) list = list.filter((a) => a.entityType === entityType);
    if (entityId) list = list.filter((a) => a.entityId === entityId);
    res.json({ ok: true, data: list });
  });

  router.post('/api/crm/attachments', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const {
      entityType,
      entityId,
      fileName,
      mimeType,
      base64Content,
      category = 'other',
      note,
      contactId,
    } = req.body || {};

    if (!['contact', 'deal', 'order', 'proforma'].includes(entityType) || !entityId) {
      return res.status(400).json({ ok: false, error: 'پرونده مقصد برای پیوست نامعتبر است.' });
    }
    if (!fileName || !base64Content) {
      return res.status(400).json({ ok: false, error: 'نام فایل و محتوای آن الزامی است.' });
    }

    const safeMime = String(mimeType || '').toLowerCase().trim();
    if (!ALLOWED_MIME_TYPES.has(safeMime)) {
      return res.status(400).json({
        ok: false,
        error: 'فرمت فایل مجاز نیست. فرمت‌های مجاز: PNG، JPG، WEBP، PDF، اکسل و CSV/TXT.',
      });
    }

    // Strip optional data URI prefix
    const rawBase64 = String(base64Content).includes(',')
      ? String(base64Content).split(',')[1]
      : String(base64Content);
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
      return res.status(400).json({
        ok: false,
        error: 'حجم فایل باید بین ۱ بایت تا حداکثر ۵ مگابایت باشد.',
      });
    }

    ensureUploadsDir();
    const ext = getSafeExtension(String(fileName), safeMime);
    const storedFileName = `att-${crypto.randomUUID()}${ext}`;
    const safePath = resolveSafeChildPath(UPLOADS_DIR, storedFileName);
    if (!safePath) {
      return res.status(400).json({ ok: false, error: 'مسیر ذخیره فایل نامعتبر است.' });
    }

    fs.writeFileSync(safePath, buffer);

    const record: AttachmentRecord = {
      id: `att-${crypto.randomUUID()}`,
      entityType,
      entityId: String(entityId),
      fileName: path.basename(String(fileName)).slice(0, 140),
      storedFileName,
      mimeType: safeMime,
      sizeBytes: buffer.length,
      category: ['receipt', 'catalog', 'photo', 'contract', 'waybill', 'other'].includes(category)
        ? category
        : 'other',
      note: note ? String(note).trim().slice(0, 240) : undefined,
      uploadedByUserId: ctx.user.id,
      uploadedByName: ctx.user.fullName,
      createdAt: new Date().toISOString(),
    };

    crmRepo.update((d) => {
      d.attachments.unshift(record);
      const targetContactId = entityType === 'contact' ? String(entityId) : contactId;
      if (targetContactId) {
        appendCustomerEventInDb(d, {
          contactId: targetContactId,
          eventType: 'correspondence',
          title: `پیوست فایل: ${record.fileName}`,
          details: record.note || `حجم ${(record.sizeBytes / 1024).toFixed(1)} کیلوبایت`,
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
          relatedDealId: entityType === 'deal' ? String(entityId) : undefined,
          relatedProformaId: entityType === 'proforma' ? String(entityId) : undefined,
        });
      }
      appendSecurityAuditLogInDb(d, {
        userId: ctx.user.id,
        userName: ctx.user.fullName,
        action: 'attachment_uploaded',
        module: entityType,
        entityId: record.id,
        status: 'success',
        details: `آپلود فایل ${record.fileName} (${record.sizeBytes} بایت)`,
      });
    });

    res.status(201).json({ ok: true, data: record });
  });

  router.get('/api/crm/attachments/:id/download', requireStaffAuth, (req, res) => {
    const db = crmRepo.read();
    const record = db.attachments.find((a) => a.id === req.params.id);
    if (!record) {
      return res.status(404).json({ ok: false, error: 'فایل پیوست یافت نشد.' });
    }
    const safePath = resolveSafeChildPath(UPLOADS_DIR, record.storedFileName);
    if (!safePath || !fs.existsSync(safePath)) {
      return res.status(404).json({ ok: false, error: 'فایل روی سرور موجود نیست.' });
    }

    res.setHeader('Content-Type', record.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(record.fileName)}`
    );
    return res.sendFile(safePath);
  });

  router.delete('/api/crm/attachments/:id', requireStaffAuth, (req, res) => {
    const db = crmRepo.read();
    const record = db.attachments.find((a) => a.id === req.params.id);
    if (!record) return res.status(404).json({ ok: false, error: 'پیوست یافت نشد.' });

    const safePath = resolveSafeChildPath(UPLOADS_DIR, record.storedFileName);
    if (safePath && fs.existsSync(safePath)) {
      try {
        fs.unlinkSync(safePath);
      } catch {
        // ignore fs unlink failure
      }
    }

    crmRepo.update((d) => {
      d.attachments = d.attachments.filter((a) => a.id !== req.params.id);
    });
    res.json({ ok: true });
  });

  // ==================== 5. RECURRING FOLLOW-UP CADENCE ON CONTACT ====================
  router.patch('/api/crm/contacts/:id/recurring-followup', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const { enabled, intervalDays = 30, note, createScheduledActivity = true } = req.body || {};
    const db = crmRepo.read();
    const contact = db.contacts.find((c) => c.id === req.params.id);
    if (!contact) {
      return res.status(404).json({ ok: false, error: 'مشتری یافت نشد.' });
    }

    const safeDays = Math.min(365, Math.max(1, Number(intervalDays) || 30));
    const nextDateObj = addDaysToDate(safeDays);
    const nextJalali = formatJalaliDate(nextDateObj);
    const nextIsoDate = nextDateObj.toISOString().slice(0, 10);
    const now = new Date().toISOString();

    const config: RecurringFollowupConfig = {
      enabled: Boolean(enabled),
      intervalDays: safeDays,
      nextDueDate: enabled ? nextJalali : undefined,
      nextDueRawDate: enabled ? nextIsoDate : undefined,
      lastCompletedAt: contact.recurringFollowup?.lastCompletedAt,
      note: note !== undefined ? String(note).trim() : contact.recurringFollowup?.note,
      ownerUserId: ctx.user.id,
      ownerName: ctx.user.fullName,
      updatedAt: now,
    };

    crmRepo.update((d) => {
      const target = d.contacts.find((c) => c.id === req.params.id)!;
      target.recurringFollowup = config;
      target.updatedAt = now;

      if (config.enabled && createScheduledActivity) {
        const alreadyOpen = d.activities.some(
          (a) => a.contactId === target.id && a.isRecurring && !a.isDone
        );
        if (!alreadyOpen) {
          d.activities.unshift({
            id: `act-${crypto.randomUUID()}`,
            title: `پیگیری دوره‌ای ${target.name} (هر ${safeDays} روز)`,
            type: 'call',
            date: nextJalali,
            rawDate: nextIsoDate,
            time: '10:00',
            durationMinutes: 20,
            priority: 'normal',
            isDone: false,
            description: config.note || `تماس دوره‌ای برنامه‌ریزی‌شده برای بررسی نیاز مجدد و رضایت مشتری`,
            ownerUserId: ctx.user.id,
            owner: ctx.user.fullName,
            contactId: target.id,
            personName: target.name,
            personMobile: target.mobile,
            companyName: target.companyName,
            hasReminder: true,
            isRecurring: true,
            recurrencePattern: safeDays <= 1 ? 'daily' : safeDays <= 7 ? 'weekly' : 'monthly',
            createdBy: ctx.user.fullName,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      appendCustomerEventInDb(d, {
        contactId: target.id,
        eventType: 'sales_followup',
        title: config.enabled
          ? `فعال‌سازی پیگیری دوره‌ای (هر ${safeDays} روز)`
          : 'توقف پیگیری دوره‌ای مشتری',
        details: config.enabled ? `سررسید پیگیری بعدی: ${nextJalali}` : undefined,
        actor: ctx.user.fullName,
        sourceSystem: 'crm',
      });
    });

    res.json({ ok: true, data: config });
  });

  // ==================== 6. 1-CLICK REORDER / DUPLICATE PROFORMA ====================
  router.post('/api/crm/reorder', requireStaffAuth, (req, res) => {
    const ctx = req.staffAuth!;
    const { sourceType = 'proforma', sourceId, repriceWithCurrentList = false } = req.body || {};
    const db = crmRepo.read();

    let sourceContactId: string | undefined;
    let sourceItems: any[] = [];
    let sourceBuyer: any = {};
    let sourceCurrency: 'TOMAN' | 'IRR' | '' = '';
    let sourceLabel = '';
    let sourceTaxEnabled = db.sellerProfile.defaultTaxEnabled;
    let sourceTaxPercent = db.sellerProfile.defaultTaxPercent || 10;

    if (sourceType === 'order') {
      const ord = db.orders.find((o) => o.id === sourceId);
      if (!ord) return res.status(404).json({ ok: false, error: 'سفارش مرجع برای تکرار یافت نشد.' });
      sourceContactId = ord.contactId;
      sourceItems = ord.items || [];
      sourceCurrency = ord.currency === 'TOMAN' || ord.currency === 'IRR' ? ord.currency : '';
      sourceTaxEnabled = ord.taxEnabled;
      sourceTaxPercent = ord.taxPercent;
      sourceLabel = `سفارش ${ord.orderNumber}`;
      sourceBuyer = {
        name: ord.customerName,
        companyName: ord.companyName,
        phone: ord.phone,
        mobile: ord.phone,
        address: ord.deliveryAddress,
      };
    } else if (sourceType === 'proforma') {
      const pf = db.proformas.find((p) => p.id === sourceId);
      if (!pf) return res.status(404).json({ ok: false, error: 'پیش‌فاکتور مرجع برای تکرار یافت نشد.' });
      sourceContactId = pf.contactId;
      sourceItems = pf.items || [];
      sourceCurrency = pf.currency === 'TOMAN' || pf.currency === 'IRR' ? pf.currency : '';
      sourceTaxEnabled = pf.taxEnabled;
      sourceTaxPercent = pf.taxPercent;
      sourceLabel = `پیش‌فاکتور #${pf.proformaSerial}`;
      sourceBuyer = { ...(pf.buyer || {}) };
    } else if (sourceType === 'contact_last') {
      const contact = db.contacts.find((c) => c.id === sourceId);
      if (!contact) return res.status(404).json({ ok: false, error: 'مشتری یافت نشد.' });
      sourceContactId = contact.id;
      const lastOrder = db.orders.find((o) => o.contactId === contact.id);
      const lastPf = db.proformas.find((p) => p.contactId === contact.id);
      if (lastOrder && (lastOrder.items || []).length > 0) {
        sourceItems = lastOrder.items;
        sourceCurrency = lastOrder.currency === 'TOMAN' || lastOrder.currency === 'IRR' ? lastOrder.currency : '';
        sourceTaxEnabled = lastOrder.taxEnabled;
        sourceTaxPercent = lastOrder.taxPercent;
        sourceLabel = `آخرین سفارش (${lastOrder.orderNumber})`;
      } else if (lastPf && (lastPf.items || []).length > 0) {
        sourceItems = lastPf.items;
        sourceCurrency = lastPf.currency === 'TOMAN' || lastPf.currency === 'IRR' ? lastPf.currency : '';
        sourceTaxEnabled = lastPf.taxEnabled;
        sourceTaxPercent = lastPf.taxPercent;
        sourceLabel = `آخرین پیش‌فاکتور (#${lastPf.proformaSerial})`;
      } else {
        return res.status(400).json({
          ok: false,
          error: 'این مشتری هنوز سفارش یا پیش‌فاکتوری برای تکرار خرید ندارد.',
        });
      }
      sourceBuyer = {
        name: contact.name,
        companyName: contact.companyName,
        phone: contact.phone || contact.mobile,
        mobile: contact.mobile,
        registrationOrNationalNo: contact.nationalOrEconomicId,
        address: contact.address,
      };
    } else {
      return res.status(400).json({ ok: false, error: 'نوع مرجع تکرار نامعتبر است.' });
    }

    if (sourceCurrency !== 'TOMAN' && sourceCurrency !== 'IRR') {
      return res.status(409).json({ ok: false, code: 'SOURCE_CURRENCY_UNKNOWN', error: 'واحد پول سند مرجع نامشخص است؛ پیش‌فاکتور تکراری ایجاد نشد.' });
    }

    const contact = sourceContactId ? db.contacts.find((c) => c.id === sourceContactId) : undefined;
    if (contact) {
      sourceBuyer = {
        name: contact.name,
        companyName: contact.companyName || sourceBuyer.companyName,
        phone: contact.phone || contact.mobile || sourceBuyer.phone,
        mobile: contact.mobile || sourceBuyer.mobile,
        registrationOrNationalNo: contact.nationalOrEconomicId || sourceBuyer.registrationOrNationalNo,
        address: contact.address || sourceBuyer.address,
      };
    }

    const activeGrade=contact?.priceListId?db.priceLists.find(list=>list.id===contact.priceListId&&list.isActive):undefined;
    if(repriceWithCurrentList&&(!contact||!activeGrade)){
      return res.status(409).json({ok:false,code:'CUSTOMER_PRICE_GRADE_REQUIRED',error:'برای قیمت‌گذاری مجدد، مشتری باید گرید فعال و مشخص داشته باشد.'});
    }
    const clonedItems:any[]=[];
    for(const it of sourceItems){
      const quantity=Number(it.quantity);
      if(!Number.isFinite(quantity)||quantity<=0)return res.status(409).json({ok:false,code:'SOURCE_ITEM_QUANTITY_INVALID',error:'تعداد یکی از اقلام سند مرجع معتبر نیست.'});
      let unitPrice=Number(it.unitPrice)||0;
      let priceSource=it.priceSource||'manual';
      if(repriceWithCurrentList){
        const catalogItem=db.priceListItems.find(ci=>ci.isActive&&ci.sku.toLowerCase()===String(it.sku||'').toLowerCase());
        const rawPrice=catalogItem&&contact?.priceListId?catalogItem.prices?.[contact.priceListId]:undefined;
        if(!catalogItem||rawPrice===undefined||rawPrice===null||!Number.isFinite(Number(rawPrice))||Number(rawPrice)<=0){
          return res.status(409).json({ok:false,code:'GRADE_PRICE_UNAVAILABLE',error:`قیمت گرید اختصاصی مشتری برای کالای ${String(it.sku||'نامشخص')} موجود نیست؛ قیمت پایه جایگزین نمی‌شود.`});
        }
        unitPrice=Number(rawPrice);priceSource='price_list';
      }
      if(!Number.isFinite(unitPrice)||unitPrice<=0)return res.status(409).json({ok:false,code:'SOURCE_ITEM_PRICE_UNAVAILABLE',error:`قیمت معتبر کالای ${String(it.sku||'نامشخص')} در سند مرجع وجود ندارد.`});
      clonedItems.push({
        sku:it.sku||'',title:serializeStructuredText(it.title)||'کالا',unit:serializeStructuredText(it.unit)||'عدد',
        quantity,unitPrice,discountPercent:Number(it.discountPercent)||0,priceSource,
        technicalSpecs:serializeStructuredText(it.technicalSpecs||it.specs)||undefined,
        brand:serializeStructuredText(it.brand)||undefined,size:serializeStructuredText(it.size)||undefined,
        model:serializeStructuredText(it.model)||undefined,
      });
    }

    const calc = computeProformaFinancials({
      items: clonedItems,
      taxEnabled: sourceTaxEnabled,
      taxPercent: sourceTaxPercent,
    });

    const now = new Date().toISOString();
    const validityDays = 1;
    let created!: ProformaRecord;

    crmRepo.update((d) => {
      const serial = d.sellerProfile.nextProformaSerial++;
      created = {
        id: `pf-${crypto.randomUUID()}`,
        sourceSystem: 'crm',
        proformaSerial: serial,
        contactId: contact?.id,
        assignedExpert: ctx.user.fullName,
        source: 'manual',
        status: 'proforma_draft',
        issueDateJalali: formatJalaliDate(),
        validUntilJalali: formatJalaliDate(addDaysToDate(validityDays)),
        validityDays,
        buyer: sourceBuyer,
        items: calc.items,
        subtotal: calc.subtotal,
        additions: calc.additions,
        discount: calc.discount,
        taxEnabled: calc.taxEnabled,
        taxPercent: calc.taxPercent,
        taxAmount: calc.taxAmount,
        payableAmount: calc.payableAmount,
        currency: sourceCurrency,
        salesTermMode:
          contact?.paymentProfile?.allowedMethods?.length === 1 && contact.paymentProfile.allowedMethods[0] === 'cash'
            ? 'cash'
            : 'non_cash',
        allowedPaymentMethods: contact?.paymentProfile?.allowedMethods || [],
        notes: `تکرار سریع از ${sourceLabel}${repriceWithCurrentList ? ' (بروزرسانی با لیست قیمت فعلی)' : ''}`,
        includeStampOnFinalInvoice: false,
        timeline: [
          {
            id: `ptl-${crypto.randomUUID()}`,
            timestamp: formatPersianDateTime(),
            action: `تکرار خرید یک‌کلیکی از ${sourceLabel}`,
            actor: ctx.user.fullName,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      d.proformas.unshift(created);

      if (contact) {
        appendCustomerEventInDb(d, {
          contactId: contact.id,
          eventType: 'proforma',
          title: `تکرار سریع خرید — پیش‌فاکتور #${serial}`,
          details: `کپی از ${sourceLabel} · مبلغ ${calc.payableAmount.toLocaleString()} ${sourceCurrency === 'TOMAN' ? 'تومان' : 'ریال'}`,
          actor: ctx.user.fullName,
          sourceSystem: 'crm',
          relatedProformaId: created.id,
        });
      }
    });

    res.status(201).json({ ok: true, data: created });
  });

  return router;
}
