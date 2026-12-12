import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import type { ContactRecord, CrmDatabase, CustomerAddressRecord, CustomerRelatedPersonRecord, DossierNoteRecord, PaymentMethodType } from '../db.ts';
import { formatPersianDateTime } from '../db.ts';
import { filterRecordsByDataScope, requireStaffAuth, requirePermission } from '../auth.ts';
import { normalizeDigits } from '../security.ts';
import { PostgresCrmRepository } from '../postgresRepository.ts';

type CustomerRepository = Pick<PostgresCrmRepository, 'read' | 'update'>;
class ContactError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const basicFields = ['companyName','phone','email','accountingCode','nationalOrEconomicId','city','address','description','role','fieldOfActivity'] as const;
function clean(value: unknown, length = 2000): string {
  if (typeof value !== 'string') throw new ContactError(400,'مقدار فیلد باید متن باشد.');
  const result = value.trim();
  if (result.length > length) throw new ContactError(400,'طول فیلد بیش از حد مجاز است.');
  return result;
}
function body(req: Request): Record<string, any> {
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new ContactError(400,'اطلاعات مشتری نامعتبر است.');
  return b;
}
function visible(req: Request, db: CrmDatabase) {
  if (!req.staffAuth) throw new ContactError(401,'ورود الزامی است.');
  return filterRecordsByDataScope(req.staffAuth, db.contacts, db);
}
function getContact(req: Request, db: CrmDatabase): ContactRecord {
  const contact = visible(req, db).find(c => c.id === req.params.id);
  if (!contact) throw new ContactError(404,'مشتری یافت نشد.');
  return contact;
}
function safeContact(contact: ContactRecord): ContactRecord {
  const result = structuredClone(contact);
  delete result.portalAccount.inviteToken;
  delete result.portalAccount.inviteTokenHash;
  delete result.portalAccount.inviteUrl;
  return result;
}
function applyBasic(contact: ContactRecord, b: Record<string, any>) {
  if (b.name !== undefined) {
    contact.name = clean(b.name,250);
    if (!contact.name) throw new ContactError(400,'نام مشتری الزامی است.');
  }
  if (b.type !== undefined) {
    if (!['person','company'].includes(b.type)) throw new ContactError(400,'نوع مشتری نامعتبر است.');
    contact.type = b.type;
  }
  for (const key of basicFields) {
    if (b[key] !== undefined) contact[key] = clean(b[key]);
  }
  if (b.mobile !== undefined) contact.mobile = normalizeDigits(clean(b.mobile,40));
  if (b.categories !== undefined) {
    if (!Array.isArray(b.categories) || b.categories.length > 100) throw new ContactError(400,'دسته‌بندی نامعتبر است.');
    contact.categories = [...new Set(b.categories.map((x: unknown) => clean(x,120)).filter(Boolean))] as string[];
  }
  if (b.isStarred !== undefined) {
    if (typeof b.isStarred !== 'boolean') throw new ContactError(400,'وضعیت نشان نامعتبر است.');
    contact.isStarred = b.isStarred;
  }
  contact.updatedAt = new Date().toISOString();
}
function rejectProtectedChanges(b: Record<string, any>, isCreate = false) {
  // Commercial, identity and portal changes require dedicated workflows.
  for (const key of ['id','sourceSystem','externalId','externalRevision','currentDebt','approvedB2B','approvalStatus','owner','visibilityPermission','paymentProfile','portalAccount','customFields','recurringFollowup',...(isCreate ? [] : ['priceListId','gradeCode','customerCode'])]) {
    if (Object.prototype.hasOwnProperty.call(b,key)) throw new ContactError(400,'تغییر این فیلد فقط از مسیر اختصاصی مجاز است: '+key);
  }
}
function recordAudit(db: CrmDatabase, req: Request, action: string, id: string) {
  const actor = req.staffAuth!;
  const now = new Date().toISOString();
  db.auditLogs.unshift({id:'audit-'+crypto.randomUUID(), timestamp:now, createdAt:now, userId:actor.user.id, userName:actor.user.fullName, action, module:'contacts', entityType:'contact', entityId:id, status:'success'});
}
function route(fn: (req:Request,res:Response)=>Promise<unknown>): RequestHandler {
  return (req,res,next:NextFunction) => {
    void fn(req,res).catch((err:any)=>{
      if(res.headersSent) return next(err);
      if (err?.code === '23503') return res.status(409).json({ok:false,error:'مشتری دارای سوابق مرتبط است و حذف یا تغییر آن ممکن نیست.'});
      if (err?.code === '40001' || err?.code === '40P01') return res.status(409).json({ok:false,error:'اطلاعات هم‌زمان تغییر کرد؛ دوباره تلاش کنید.'});
      if (err?.code === '23505') return res.status(409).json({ok:false,error:'رکورد تکراری است.'});
      if (err instanceof ContactError) return res.status(err.status).json({ok:false,error:err.message});
      return res.status(500).json({ok:false,error:'ثبت یا دریافت اطلاعات مشتری انجام نشد.'});
    });
  };
}

function requireManager(req: Request) {
  if (!req.staffAuth?.isSuperAdmin) throw new ContactError(403,'این تغییر نیازمند تأیید مدیر مجموعه است.');
}
function checkFields(b: Record<string,any>, allowed: readonly string[]) {
  for (const k of Object.keys(b)) if (!allowed.includes(k)) throw new ContactError(400,'فیلد نامعتبر: '+k);
}
function nonnegative(value: unknown, integer = true): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (integer && !Number.isSafeInteger(value))) throw new ContactError(400,'مقدار عددی نامعتبر است.');
  return value;
}
function selectedContacts(req: Request, db: CrmDatabase, ids: unknown): ContactRecord[] {
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || ids.some(id => typeof id !== 'string')) throw new ContactError(400,'فهرست مشتریان نامعتبر است.');
  const allowed = new Map(visible(req,db).map(c=>[c.id,c]));
  return [...new Set<string>(ids)].map(id=>{
    const c=allowed.get(id);
    if (!c) throw new ContactError(404,'یک یا چند مشتری یافت نشد.');
    return c;
  });
}
function applyCommercial(c: ContactRecord, db: CrmDatabase, b: Record<string,any>) {
  checkFields(b,['priceListId','allowedMethods','defaultMethod','cashDiscountPercent','creditLimit','creditTermDays','checkLimit','checkMaxDays','notes']);
  if (b.priceListId !== undefined) {
    const price=db.priceLists.find(p=>p.id===b.priceListId&&p.isActive);
    if(!price) throw new ContactError(400,'لیست قیمت فعال یافت نشد.');
    c.priceListId=price.id; c.gradeCode=price.code;
  }
  const p={...c.paymentProfile};
  if(b.allowedMethods!==undefined){
    if(!Array.isArray(b.allowedMethods)||!b.allowedMethods.length||b.allowedMethods.some((x:unknown)=>!['cash','credit','check'].includes(String(x)))) throw new ContactError(400,'روش پرداخت نامعتبر است.');
    p.allowedMethods=[...new Set<PaymentMethodType>(b.allowedMethods)];
  }
  if(b.defaultMethod!==undefined) p.defaultMethod=b.defaultMethod;
  if(p.defaultMethod===null || !p.allowedMethods.includes(p.defaultMethod)) throw new ContactError(400,'روش پیش‌فرض باید در روش‌های مجاز باشد.');
  for(const key of ['creditLimit','creditTermDays','checkLimit','checkMaxDays'] as const) if(b[key]!==undefined) p[key]=nonnegative(b[key]);
  if(b.cashDiscountPercent!==undefined){
    p.cashDiscountPercent=nonnegative(b.cashDiscountPercent,false);
    if(p.cashDiscountPercent>100) throw new ContactError(400,'درصد تخفیف نامعتبر است.');
  }
  if(p.creditLimit<p.creditUsed||p.checkLimit<p.activeChecksAmount) throw new ContactError(409,'سقف جدید کمتر از مبلغ استفاده‌شده است.');
  if(b.notes!==undefined) p.notes=clean(b.notes,2000);
  c.paymentProfile=p; c.updatedAt=new Date().toISOString();
}
function assertDeletable(db: CrmDatabase, c: ContactRecord) {
  if (c.portalAccount.enabled || c.externalId || c.accountingCode || c.sourceSystem==='sanatpish') throw new ContactError(409,'مشتری متصل به سایت یا حسابداری باید از مسیر بایگانی مدیریت شود.');
  const related: Array<{contactId?:string}[]> = [db.deals,db.inquiries,db.proformas,db.orders,db.finalInvoices,db.payments,db.cheques,db.creditReservations,db.shipments,db.returns,db.customerEvents,db.customerAddresses,db.customerRelatedPersons,db.customerSpecialPrices,db.activities,db.supportTickets,db.dailyTasks,db.factories,db.forzaRecords];
  if(related.some(rows=>rows?.some(row=>row.contactId===c.id)) || db.dossierNotes?.some(n=>n.entityType==='contact'&&n.entityId===c.id) || db.attachments?.some(n=>n.entityType==='contact'&&n.entityId===c.id)) throw new ContactError(409,'مشتری دارای پرونده یا سابقه مرتبط است؛ حذف مجاز نیست.');
}

/** Staged PostgreSQL-only API. Mount in the unified app only after all legacy
 * writers are disabled. No fallback to JSON and no remote website webhooks. */
export function createPostgresContactsRouter(
  repo: CustomerRepository = new PostgresCrmRepository(),
  auth: RequestHandler = requireStaffAuth,
  permission = requirePermission,
): Router {
  const router = Router();
  router.get('/api/crm/contacts',auth,permission('contacts','view'),route(async(req,res)=>{
    const db = await repo.read();
    res.json({ok:true,data:visible(req,db).map(safeContact)});
  }));
  router.post('/api/crm/contacts',auth,permission('contacts','create'),route(async(req,res)=>{
    const b = body(req);
    rejectProtectedChanges(b,true);
    const saved = await repo.update(['contacts','auditLogs'],d=>{
      const actor = req.staffAuth!;
      if ((b.priceListId !== undefined || b.gradeCode !== undefined) && !actor.isSuperAdmin) throw new ContactError(403,'انتخاب لیست قیمت اختصاصی نیازمند مجوز مدیر است.');
      const active = d.priceLists.filter(p=>p.isActive);
      const explicit = b.priceListId !== undefined || b.gradeCode !== undefined;
      const price = explicit ? active.find(p=>(b.priceListId===undefined||p.id===b.priceListId)&&(b.gradeCode===undefined||p.code===b.gradeCode)) : active.find(p=>p.isDefault)||active[0];
      if (!price) throw new ContactError(409,'لیست قیمت فعال یافت نشد.');
      const now = new Date().toISOString();
      const id = 'cnt-'+crypto.randomUUID();
      const customerCode = b.customerCode===undefined ? 'C-'+crypto.randomUUID() : clean(b.customerCode,100);
      if (!customerCode || d.contacts.some(c=>c.customerCode===customerCode)) throw new ContactError(409,'کد مشتری تکراری یا نامعتبر است.');
      const contact: ContactRecord = {
        id, sourceSystem:'crm', name:'', type:'person', owner:actor.user.fullName,
        customerCode, categories:[], priceListId:price.id, gradeCode:price.code,
        paymentProfile:{allowedMethods:['cash'],defaultMethod:'cash',cashDiscountPercent:0,creditLimit:0,creditUsed:0,creditTermDays:0,checkLimit:0,checkMaxDays:0,activeChecksCount:0,activeChecksAmount:0},
        portalAccount:{enabled:false,siteUrl:'https://sanatpish.com/panel',username:'',status:'not_created'},
        createdAtDate:formatPersianDateTime(),rawDate:now.slice(0,10),updatedAt:now,accentColor:'teal',
      };
      applyBasic(contact,b);
      if (!contact.name) throw new ContactError(400,'نام مشتری الزامی است.');
      contact.portalAccount.username=contact.mobile||contact.email||'';
      d.contacts.unshift(contact);
      recordAudit(d,req,'contact_created',id);
      return safeContact(contact);
    });
    res.status(201).json({ok:true,data:saved});
  }));
  router.patch('/api/crm/contacts/:id',auth,permission('contacts','edit'),route(async(req,res)=>{
    const b=body(req);
    rejectProtectedChanges(b);
    const saved=await repo.update(['contacts','auditLogs'],d=>{
      const c=getContact(req,d);
      applyBasic(c,b);
      recordAudit(d,req,'contact_updated',c.id);
      return safeContact(c);
    });
    res.json({ok:true,data:saved,webhookLog:null});
  }));
  router.delete('/api/crm/contacts/:id',auth,permission('contacts','delete'),route(async(req,res)=>{
    await repo.update(['contacts','auditLogs'],d=>{
      const c=getContact(req,d);
      assertDeletable(d,c);
      d.contacts=d.contacts.filter(x=>x.id!==c.id);
      recordAudit(d,req,'contact_deleted',c.id);
    });
    res.json({ok:true});
  }));

  router.patch('/api/crm/contacts/:id/commercial',auth,permission('contacts','edit'),route(async(req,res)=>{
    requireManager(req);
    const b=body(req);
    const saved=await repo.update(['contacts','auditLogs'],d=>{
      const c=getContact(req,d);
      applyCommercial(c,d,b);
      recordAudit(d,req,'contact_commercial_updated',c.id);
      return safeContact(c);
    });
    res.json({ok:true,data:saved});
  }));
  router.post('/api/crm/contacts/bulk-update',auth,permission('contacts','edit'),route(async(req,res)=>{
    requireManager(req);
    const b=body(req);
    checkFields(b,['ids','owner','priceListId','allowedMethods','defaultMethod']);
    const {ids,owner,...commercial}=b;
    const updatedCount=await repo.update(['contacts','auditLogs'],d=>{
      const contacts=selectedContacts(req,d,ids);
      if(owner!==undefined && !d.users.some(u=>u.isActive&&u.fullName===owner)) throw new ContactError(400,'کارشناس فعال یافت نشد.');
      for(const c of contacts){
        if(owner!==undefined) c.owner=owner;
        if(commercial.allowedMethods && commercial.defaultMethod===undefined && !commercial.allowedMethods.includes(c.paymentProfile.defaultMethod)) {
          applyCommercial(c,d,{...commercial,defaultMethod:commercial.allowedMethods[0]});
        } else applyCommercial(c,d,commercial);
        recordAudit(d,req,'contact_bulk_updated',c.id);
      }
      return contacts.length;
    });
    res.json({ok:true,updatedCount});
  }));
  router.post('/api/crm/contacts/bulk-delete',auth,permission('contacts','delete'),route(async(req,res)=>{
    const b=body(req);
    checkFields(b,['ids']);
    const deletedCount=await repo.update(['contacts','auditLogs'],d=>{
      const contacts=selectedContacts(req,d,b.ids);
      contacts.forEach(c=>assertDeletable(d,c));
      const ids=new Set(contacts.map(c=>c.id));
      d.contacts=d.contacts.filter(c=>!ids.has(c.id));
      for(const id of ids) recordAudit(d,req,'contact_deleted',id);
      return ids.size;
    });
    res.json({ok:true,deletedCount});
  }));
  router.get('/api/crm/contacts/:id/dossier',auth,permission('contacts','view'),route(async(req,res)=>{
    const db=await repo.read();
    const c=getContact(req,db);
    res.json({ok:true,data:{
      contact:safeContact(c),
      addresses:db.customerAddresses.filter(x=>x.contactId===c.id),
      relatedPersons:db.customerRelatedPersons.filter(x=>x.contactId===c.id),
      notes:db.dossierNotes.filter(x=>x.entityType==='contact'&&x.entityId===c.id),
    }});
  }));
  router.post('/api/crm/contacts/:id/addresses',auth,permission('contacts','edit'),route(async(req,res)=>{
    const b=body(req);
    checkFields(b,['label','city','address','postalCode','locationCoords','recipientName','recipientPhone','isDefault']);
    const saved=await repo.update(['customerAddresses','auditLogs'],d=>{
      const c=getContact(req,d);
      const entry:CustomerAddressRecord={id:'addr-'+crypto.randomUUID(),contactId:c.id,label:clean(b.label,100),address:clean(b.address,2000)};
      if(!entry.address||!entry.label) throw new ContactError(400,'عنوان و نشانی الزامی است.');
      for(const key of ['city','postalCode','locationCoords','recipientName','recipientPhone'] as const) if(b[key]!==undefined) entry[key]=clean(b[key],250);
      if(b.isDefault!==undefined&&typeof b.isDefault!=='boolean') throw new ContactError(400,'وضعیت نشانی نامعتبر است.');
      entry.isDefault=b.isDefault===true;
      if(entry.isDefault) for(const x of d.customerAddresses) if(x.contactId===c.id) x.isDefault=false;
      d.customerAddresses.unshift(entry);
      recordAudit(d,req,'contact_address_created',c.id);
      return entry;
    });
    res.status(201).json({ok:true,data:saved});
  }));
  router.post('/api/crm/contacts/:id/related-persons',auth,permission('contacts','edit'),route(async(req,res)=>{
    const b=body(req);
    checkFields(b,['fullName','roleTitle','roleLabel','mobile','email','note']);
    const saved=await repo.update(['customerRelatedPersons','auditLogs'],d=>{
      const c=getContact(req,d);
      if(!['buyer','technical','finance_manager','ceo','warehouse','other'].includes(b.roleTitle)) throw new ContactError(400,'سمت شخص نامعتبر است.');
      const entry:CustomerRelatedPersonRecord={id:'person-'+crypto.randomUUID(),contactId:c.id,fullName:clean(b.fullName,250),roleTitle:b.roleTitle,roleLabel:clean(b.roleLabel||b.roleTitle,250)};
      if(!entry.fullName) throw new ContactError(400,'نام شخص الزامی است.');
      for(const key of ['mobile','email','note'] as const) if(b[key]!==undefined) entry[key]=clean(b[key],500);
      d.customerRelatedPersons.unshift(entry);
      recordAudit(d,req,'contact_related_person_created',c.id);
      return entry;
    });
    res.status(201).json({ok:true,data:saved});
  }));
  router.post('/api/crm/contacts/:id/notes',auth,permission('contacts','edit'),route(async(req,res)=>{
    const b=body(req);
    checkFields(b,['content','isPinned']);
    const saved=await repo.update(['dossierNotes','auditLogs'],d=>{
      const c=getContact(req,d);
      const now=new Date().toISOString();
      const entry:DossierNoteRecord={id:'dnote-'+crypto.randomUUID(),entityType:'contact',entityId:c.id,content:clean(b.content,10000),isPinned:b.isPinned===true,authorUserId:req.staffAuth!.user.id,authorName:req.staffAuth!.user.fullName,createdAt:now,updatedAt:now};
      if(!entry.content) throw new ContactError(400,'متن یادداشت الزامی است.');
      d.dossierNotes.unshift(entry);
      recordAudit(d,req,'contact_note_created',c.id);
      return entry;
    });
    res.status(201).json({ok:true,data:saved});
  }));
  return router;
}
