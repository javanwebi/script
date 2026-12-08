import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import type { ContactRecord, CrmDatabase } from '../db.ts';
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
      if (c.portalAccount.enabled || c.externalId || c.accountingCode) throw new ContactError(409,'مشتری متصل به سایت یا حسابداری باید از مسیر بایگانی مدیریت شود.');
      d.contacts=d.contacts.filter(x=>x.id!==c.id);
      recordAudit(d,req,'contact_deleted',c.id);
    });
    res.json({ok:true});
  }));
  return router;
}
