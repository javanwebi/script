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
  return router;
}
