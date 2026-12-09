import crypto from 'node:crypto';
import { Router, type Request, type Response, type RequestHandler } from 'express';
import { database, transaction, type SqlClient } from '../../../server/db/connection.ts';
import { canonicalCustomerDirectorySql, canonicalCustomerLinkReconciliationSql } from '../../../server/db/canonicalCustomerDirectory.ts';
import { requireStaffAuth } from '../auth.ts';

export class CanonicalLinkError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
type Actor = { id: string; fullName: string };
type CanonicalIdentity = { id: string; user_id: string | null };
type ContactIdentity = { id: string; source_system: string | null; external_id: string | null; portal_account_portal_user_id: string | null };
type ExistingLink = { contact_id: string; website_customer_key: string; link_status: string };

export function assertCanonicalLinkIdentity(customer: CanonicalIdentity, contact: ContactIdentity, candidateCount: number) {
  // No name/phone guessing, raw external ID aliasing or implicit account linking.
  if (contact.source_system !== 'sanatpish' || contact.external_id !== customer.id || candidateCount !== 1)
    throw new CanonicalLinkError(409, 'CRM_CANONICAL_IDENTITY_UNVERIFIED');
  if (contact.portal_account_portal_user_id && contact.portal_account_portal_user_id !== customer.user_id)
    throw new CanonicalLinkError(409, 'CRM_CANONICAL_AUTH_MISMATCH');
}

export function classifyExistingLink(links: ExistingLink[], customerKey: string, contactId: string): 'new' | 'verified' {
  if (!links.length) return 'new';
  if (links.length === 1 && links[0].contact_id === contactId && links[0].website_customer_key === customerKey && links[0].link_status === 'verified') return 'verified';
  throw new CanonicalLinkError(409, 'CRM_CANONICAL_LINK_CONFLICT');
}

export function validateCanonicalLinkInput(input: unknown): { websiteCustomerKey: string; contactId: string } {
  const b = input as Record<string, unknown> | null;
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => !['websiteCustomerKey','contactId'].includes(k)))
    throw new CanonicalLinkError(400, 'CRM_CANONICAL_BAD_INPUT');
  const { websiteCustomerKey, contactId } = b;
  if (typeof websiteCustomerKey !== 'string' || !/^(crm:[^\s\x00-\x1f]{1,160}|profile:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(websiteCustomerKey)
      || typeof contactId !== 'string' || !contactId || contactId.length > 200 || /[\s\x00-\x1f]/.test(contactId))
    throw new CanonicalLinkError(400, 'CRM_CANONICAL_BAD_INPUT');
  return { websiteCustomerKey, contactId };
}

/** The caller must own a transaction. No canonical customer or contact data
 * is copied, updated or created here. Both identities must already exist. */
export async function verifyCanonicalCustomerLink(client: SqlClient, input: unknown, actor: Actor) {
  const { websiteCustomerKey, contactId } = validateCanonicalLinkInput(input);
  await client.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_runtime_write',0))");
  const metadata = await client.query('SELECT id FROM crm.schema_metadata WHERE id=1 FOR UPDATE');
  if (!metadata.rowCount) throw new CanonicalLinkError(503, 'CRM_CANONICAL_SCHEMA_NOT_READY');
  const customers = await client.query('SELECT id,user_id FROM (' + canonicalCustomerDirectorySql + ') c WHERE c.id=$1', [websiteCustomerKey]);
  if (customers.rows.length !== 1) throw new CanonicalLinkError(404, 'CRM_CANONICAL_CUSTOMER_NOT_FOUND');
  const contacts = await client.query('SELECT id,source_system,external_id,portal_account_portal_user_id FROM crm.contacts WHERE id=$1 FOR UPDATE', [contactId]);
  if (contacts.rows.length !== 1) throw new CanonicalLinkError(404, 'CRM_CANONICAL_CONTACT_NOT_FOUND');
  const matches = await client.query("SELECT count(*)::int AS n FROM crm.contacts WHERE source_system='sanatpish' AND external_id=$1", [websiteCustomerKey]);
  assertCanonicalLinkIdentity(customers.rows[0], contacts.rows[0], matches.rows[0].n);
  const links = await client.query('SELECT contact_id,website_customer_key,link_status FROM crm.website_customer_links WHERE contact_id=$1 OR website_customer_key=$2 FOR UPDATE', [contactId,websiteCustomerKey]);
  if (classifyExistingLink(links.rows, websiteCustomerKey, contactId) === 'verified') return { contactId, websiteCustomerKey, status: 'verified', created: false };
  await client.query("INSERT INTO crm.website_customer_links(contact_id,website_customer_key,link_status,verified_at) VALUES($1,$2,'verified',now())", [contactId,websiteCustomerKey]);
  const now = new Date().toISOString();
  await client.query("INSERT INTO crm.audit_logs(id,timestamp,created_at,user_id,user_name,action,module,entity_type,entity_id,status) VALUES($1,$2,$2,$3,$4,'canonical_customer_link_verified','contacts','contact',$5,'success')", ['audit-'+crypto.randomUUID(),now,actor.id,actor.fullName,contactId]);
  await client.query('UPDATE crm.schema_metadata SET updated_at=$1 WHERE id=1', [now]);
  return { contactId, websiteCustomerKey, status: 'verified', created: true };
}

/** Create a CRM-only dossier projection, never a second website customer.
 * Commercial mapping must already be reconciled in both schemas. No implicit
 * price list or new account; nonzero or unknown credit needs a separate mapping.
 * Caller owns the transaction and must have verified manager authorization. */
export async function createCanonicalCustomerDossier(client: SqlClient, input: unknown, actor: Actor) {
  const b=input as Record<string,unknown>|null;
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==1)
    throw new CanonicalLinkError(400,'CRM_CANONICAL_BAD_INPUT');
  const {websiteCustomerKey}=validateCanonicalLinkInput({websiteCustomerKey:b.websiteCustomerKey,contactId:'new-dossier'});
  await client.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_runtime_write',0))");
  const metadata=await client.query('SELECT id FROM crm.schema_metadata WHERE id=1 FOR UPDATE');
  if(!metadata.rowCount)throw new CanonicalLinkError(503,'CRM_CANONICAL_SCHEMA_NOT_READY');
  const customers=await client.query('SELECT * FROM ('+canonicalCustomerDirectorySql+') c WHERE c.id=$1',[websiteCustomerKey]);
  if(customers.rows.length!==1)throw new CanonicalLinkError(404,'CRM_CANONICAL_CUSTOMER_NOT_FOUND');
  const c=customers.rows[0];
  const links=await client.query(`
    SELECT l.contact_id,l.link_status,x.source_system,x.external_id,x.portal_account_portal_user_id
    FROM crm.website_customer_links l JOIN crm.contacts x ON x.id=l.contact_id
    WHERE l.website_customer_key=$1 FOR UPDATE OF l,x`,[websiteCustomerKey]);
  const exact=await client.query("SELECT count(*)::int AS n FROM crm.contacts WHERE source_system='sanatpish' AND external_id=$1",[websiteCustomerKey]);
  if(links.rows.length){
    const l=links.rows[0];
    if(links.rows.length!==1||l.link_status!=='verified')throw new CanonicalLinkError(409,'CRM_CANONICAL_LINK_CONFLICT');
    assertCanonicalLinkIdentity(c,{...l,id:l.contact_id},exact.rows[0].n);
    return {contactId:String(l.contact_id),websiteCustomerKey,status:'verified',created:false};
  }
  // Existing CRM records with matching raw/prefixed identity, account ID,
  // phone or email are sent for reconciliation, never automatically merged.
  const possible=await client.query(`
    SELECT x.id FROM crm.contacts x WHERE
      (x.source_system='sanatpish' AND x.external_id=ANY($1::text[]))
      OR ($2::text IS NOT NULL AND x.portal_account_portal_user_id=$2)
      OR ($3::text<>'' AND right(regexp_replace(translate(coalesce(x.mobile,''),'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789'),'[^0-9]','','g'),10)=$3)
      OR ($3::text<>'' AND right(regexp_replace(translate(coalesce(x.phone,''),'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789'),'[^0-9]','','g'),10)=$3)
      OR ($4::text<>'' AND lower(btrim(coalesce(x.email,'')))=$4)
      LIMIT 1`,[[websiteCustomerKey,websiteCustomerKey.slice(websiteCustomerKey.indexOf(':')+1),c.user_id].filter(Boolean),c.user_id||null,String(c.phone||'').replace(/[۰-۹]/g,x=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(x))).replace(/[٠-٩]/g,x=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(x))).replace(/[^0-9]/g,'').slice(-10),String(c.email||'').trim().toLowerCase()]);
  if(possible.rowCount)throw new CanonicalLinkError(409,'CRM_CANONICAL_EXISTING_DOSSIER');
  const phone=String(c.phone||'').replace(/[۰-۹]/g,x=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(x))).replace(/[٠-٩]/g,x=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(x))).replace(/[^0-9]/g,'').slice(-10);
  const email=String(c.email||'').trim().toLowerCase();
  const duplicate=await client.query(`
    SELECT d.id FROM (${canonicalCustomerDirectorySql}) d
    WHERE d.id<>$1 AND (
      ($2::text<>'' AND right(regexp_replace(translate(coalesce(d.phone,''),'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789'),'[^0-9]','','g'),10)=$2)
      OR ($3::text<>'' AND lower(btrim(coalesce(d.email,'')))=$3)
      OR ($4::uuid IS NOT NULL AND d.user_id=$4::uuid)
    ) LIMIT 1`,[websiteCustomerKey,phone,email,c.user_id||null]);
  if(duplicate.rowCount)throw new CanonicalLinkError(409,'CRM_CANONICAL_DUPLICATE_SOURCE');

  if(c.has_login||c.user_id)throw new CanonicalLinkError(409,'CRM_CANONICAL_PORTAL_REVIEW_REQUIRED');
  if(!String(c.name||'').trim())throw new CanonicalLinkError(409,'CRM_CANONICAL_NAME_REQUIRED');
  // Require exact existing price-list ID, grade and currency in both schemas.
  // Never invent a default or assume an unmatched A/B/C code is equivalent.
  if(!c.assigned_price_list_id||!c.grade_code)throw new CanonicalLinkError(409,'CRM_CANONICAL_PRICE_MAPPING_REQUIRED');
  const price=await client.query(`
    SELECT p.id,p.code FROM crm.price_lists p JOIN public.price_lists w ON w.id::text=p.id
    WHERE p.id=$1 AND p.code=$2 AND p.is_active AND w.is_active AND w.currency::text=p.currency
    FOR SHARE OF p,w`,[c.assigned_price_list_id,c.grade_code]);
  if(price.rows.length!==1)throw new CanonicalLinkError(409,'CRM_CANONICAL_PRICE_MAPPING_REQUIRED');
  // Existing balances must not be fabricated or rounded between currencies.
  if(c.credit_limit==null||c.credit_used==null||Number(c.credit_limit)!==0||Number(c.credit_used)!==0||
      (c.current_debt!=null&&Number(c.current_debt)!==0)||c.approved_b2b===true)
    throw new CanonicalLinkError(409,'CRM_CANONICAL_COMMERCIAL_REVIEW_REQUIRED');
  const id='cnt-'+crypto.randomUUID();
  const now=new Date().toISOString();
  const date=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tehran'}).format(new Date(now));
  await client.query(`
    INSERT INTO crm.contacts(
      id,source_system,external_id,approved_b2_b,approval_status,name,type,company_name,mobile,email,city,
      customer_code,owner,price_list_id,grade_code,payment_profile_default_method,
      payment_profile_cash_discount_percent,payment_profile_credit_limit,payment_profile_credit_used,
      payment_profile_credit_term_days,payment_profile_check_limit,payment_profile_check_max_days,
      payment_profile_active_checks_count,payment_profile_active_checks_amount,
      portal_account_enabled,portal_account_site_url,portal_account_username,portal_account_status,
      created_at_date,raw_date,updated_at,accent_color
    ) VALUES($1,'sanatpish',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
      'cash',0,0,0,0,0,0,0,0,false,'https://sanatpish.com/panel','','not_created',$15,$16,$17,'teal')`,
      [id,websiteCustomerKey,c.approved_b2b,c.approval_status,c.name,c.company?'company':'person',c.company,c.phone,c.email,c.city,'C-'+crypto.randomUUID(),actor.fullName,price.rows[0].id,price.rows[0].code,date,now.slice(0,10),now]);
  await client.query("INSERT INTO crm.contacts_payment_profile_allowed_methods(parent_id,position,value) VALUES($1,0,'cash')",[id]);
  await client.query("INSERT INTO crm.website_customer_links(contact_id,website_customer_key,link_status,verified_at) VALUES($1,$2,'verified',now())",[id,websiteCustomerKey]);
  await client.query("INSERT INTO crm.audit_logs(id,timestamp,created_at,user_id,user_name,action,module,entity_type,entity_id,status) VALUES($1,$2,$2,$3,$4,'canonical_customer_dossier_created','contacts','contact',$5,'success')",['audit-'+crypto.randomUUID(),now,actor.id,actor.fullName,id]);
  await client.query('UPDATE crm.schema_metadata SET updated_at=$1 WHERE id=1',[now]);
  return {contactId:id,websiteCustomerKey,status:'verified',created:true};
}

const manager: RequestHandler = (req,res,next) => {
  if (!req.staffAuth?.isSuperAdmin) return res.status(403).json({ok:false,code:'CRM_CANONICAL_MANAGER_ONLY'});
  res.setHeader('Cache-Control','private, no-store');
  next();
};
const handle = (fn:(req:Request,res:Response)=>Promise<unknown>): RequestHandler => (req,res,next) => {
  void fn(req,res).catch((e:any)=>{
    if(res.headersSent) return next(e);
    if(e instanceof CanonicalLinkError) return res.status(e.status).json({ok:false,code:e.code});
    if(['23505','23503','40001','40P01'].includes(e?.code)) return res.status(409).json({ok:false,code:'CRM_CANONICAL_CONFLICT'});
    return res.status(503).json({ok:false,code:'CRM_CANONICAL_UNAVAILABLE'});
  });
};

/** Staged manager-only API. Mount only in explicit non-preview PostgreSQL
 * mode. Does not replace the legacy contacts endpoints or permit auto-import. */
export function createCanonicalCustomerLinksRouter(auth:RequestHandler=requireStaffAuth) {
  const router = Router();
  router.get('/api/crm/canonical-customers/reconciliation',auth,manager,handle(async(_req,res)=>{
    const data = await database().query(canonicalCustomerLinkReconciliationSql);
    res.json({ok:true,data:data.rows[0]});
  }));
  router.get('/api/crm/canonical-customers',auth,manager,handle(async(req,res)=>{
    const page = Math.max(1,Math.min(100000,Number.parseInt(String(req.query.page||1),10)||1));
    const data = await database().query(`
      SELECT c.id,c.name,c.company,c.has_login,c.approved_b2b,c.approval_status,c.grade_code,
             c.assigned_price_list_id,l.contact_id,l.link_status,
             (SELECT count(*)::int FROM crm.contacts x WHERE x.source_system='sanatpish' AND x.external_id=c.id) AS exact_candidates,
             (SELECT CASE WHEN count(*)=1 AND bool_and(x.portal_account_portal_user_id IS NULL OR coalesce(x.portal_account_portal_user_id=c.user_id::text,false)) THEN min(x.id) END FROM crm.contacts x WHERE x.source_system='sanatpish' AND x.external_id=c.id) AS exact_candidate_id
      FROM (${canonicalCustomerDirectorySql}) c
      LEFT JOIN crm.website_customer_links l ON l.website_customer_key=c.id
      ORDER BY c.id LIMIT 51 OFFSET $1`, [(page-1)*50]);
    res.json({ok:true,data:data.rows.slice(0,50),page,hasMore:data.rows.length>50});
  }));
  router.post('/api/crm/canonical-customers/links',auth,manager,handle(async(req,res)=>{
    if (!req.is('application/json')) throw new CanonicalLinkError(415,'CRM_CANONICAL_BAD_INPUT');
    const actor=req.staffAuth!.user;
    const data=await transaction(client=>verifyCanonicalCustomerLink(client,req.body,actor));
    res.status(data.created?201:200).json({ok:true,data});
  }));
  router.post('/api/crm/canonical-customers/dossiers',auth,manager,handle(async(req,res)=>{
    if(!req.is('application/json'))throw new CanonicalLinkError(415,'CRM_CANONICAL_BAD_INPUT');
    const data=await transaction(client=>createCanonicalCustomerDossier(client,req.body,req.staffAuth!.user));
    res.status(data.created?201:200).json({ok:true,data});
  }));
  return router;
}
