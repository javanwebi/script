import { readDocumentPartyMap } from '../sepidarDocumentIdentity.ts';
import { normalizeDocumentSearch } from '../../shared/sepidarDocumentWorkspace.ts';
import { Router } from 'express';
import { transaction } from '../../../server/db/connection.ts';
import { filterRecordsByDataScope, hasStaffPermission, requireStaffAuth } from '../auth.ts';
import { crmRepo } from '../db.ts';
import { isPortalCustomerKey } from '../customerPortalOperations.ts';

const PAGE_SIZE_MAX = 100;
const DOCUMENT_ID = /^\d{1,15}$/;

function canView(ctx: NonNullable<import('express').Request['staffAuth']>) {
  return ctx.isSuperAdmin || hasStaffPermission(ctx, 'proformas', 'view');
}
function canReview(ctx: NonNullable<import('express').Request['staffAuth']>) {
  return ctx.isSuperAdmin || hasStaffPermission(ctx, 'proformas', 'edit');
}

export function createSepidarProformaQueueRouter() {
  const router = Router();

  router.get('/api/crm/sepidar/proforma-queue', requireStaffAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const ctx = req.staffAuth!;
    if (!canView(ctx)) return res.status(403).json({ ok: false, code: 'SEPIDAR_PROFORMA_QUEUE_FORBIDDEN' });

    const pageRaw = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
    const sizeRaw = typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : 50;
    const page = Number.isSafeInteger(pageRaw) && pageRaw > 0 ? Math.min(pageRaw, 100000) : 1;
    const pageSize = Number.isSafeInteger(sizeRaw) && sizeRaw > 0 ? Math.min(sizeRaw, PAGE_SIZE_MAX) : 50;
    const offset = (page - 1) * pageSize;
    const requestedStatus = typeof req.query.status === 'string' ? req.query.status : '';
    const allowedStatuses = new Set([
      'historical','historical_unmatched','closed_in_sepidar','unmatched','needs_review','ready_to_send',
      'sent','viewed','approved','rejected','revision_requested'
    ]);
    if (requestedStatus && requestedStatus !== 'all' && !allowedStatuses.has(requestedStatus)) {
      return res.status(400).json({ ok: false, code: 'SEPIDAR_PROFORMA_QUEUE_STATUS_INVALID' });
    }

    const db = crmRepo.read();
    const scopedContacts = filterRecordsByDataScope(ctx, db.contacts, db);
    const contactIds = scopedContacts.filter(contact=>!contact.isArchived).map(contact => contact.id);
    const financial=Boolean(ctx.isSuperAdmin||ctx.commercialLimits.canViewFinancials);
    const rawSearch=normalizeDocumentSearch(req.query.q);
    const search=rawSearch?'%'+rawSearch.replace(/[\\%_]/g,character=>'\\'+character)+'%':null;
    if (!ctx.isSuperAdmin && contactIds.length === 0) {
      return res.json({ ok: true, data: [], total: 0, page, pageSize, stats: { needsReview: 0, readyToSend: 0, unmatched: 0, revisionRequested: 0 } });
    }

    try {
      const result = await transaction(async client => {
        const config = await client.query(
          'SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true'
        );
        if (!config.rows.length) return { configured: false, rows: [], total: 0, stats: { needsReview: 0, readyToSend: 0, unmatched: 0 } };
        const binding = String(config.rows[0].source_binding);
        const canonical=await readDocumentPartyMap(client,binding,contactIds);
        const partyRefs=[...canonical.keys()];
        const canonicalContactIds=[...canonical.values()];
        const scopeSql=ctx.isSuperAdmin?'TRUE':`EXISTS(SELECT 1 FROM unnest($5::text[],$6::text[]) AS scoped(party,contact) WHERE scoped.contact=q.contact_id AND scoped.party=d.customer_party_ref::text)`;
        const countScopeSql=ctx.isSuperAdmin?'TRUE':`EXISTS(SELECT 1 FROM unnest($3::text[],$4::text[]) AS scoped(party,contact) WHERE scoped.contact=q.contact_id AND scoped.party=d.customer_party_ref::text)`;
        const statusParam=requestedStatus||null;
        const statusSql="($2::text='all' OR ($2::text IS NULL AND q.status IN ('unmatched','needs_review','ready_to_send','revision_requested')) OR q.status=$2)";
        const values=ctx.isSuperAdmin?[binding,statusParam,pageSize,offset,[],[],search]:[binding,statusParam,pageSize,offset,partyRefs,canonicalContactIds,search];
        const pageOffsetIndex=4;
        const pageLimitIndex=3;
        const countValues=ctx.isSuperAdmin?[binding,statusParam,[],[],search]:[binding,statusParam,partyRefs,canonicalContactIds,search];
        // Keep parameter types known even when the super-admin branch does not use a scope.
        const scopedPageSql=statusSql+' AND '+scopeSql+' AND $5::text[] IS NOT NULL AND $6::text[] IS NOT NULL AND ($7::text IS NULL OR d.document_number ILIKE $7 OR d.customer_name ILIKE $7 OR d.party_code ILIKE $7)';
        const scopedCountSql=countScopeSql+' AND $3::text[] IS NOT NULL AND $4::text[] IS NOT NULL AND ($5::text IS NULL OR d.document_number ILIKE $5 OR d.customer_name ILIKE $5 OR d.party_code ILIKE $5)';
        const rows = await client.query(`
          SELECT q.external_document_id, q.contact_id, q.status, q.assigned_to_user_id,
                 q.reviewed_at, q.sent_at, q.viewed_at, q.customer_action, q.customer_note,q.customer_action_at,q.updated_at,
                 d.document_number, d.document_date, d.expiration_date, d.customer_name,
                 d.customer_party_ref, d.net_price, d.price, d.currency_ref, currency.title AS currency_title, d.closed,
                 (q.source_fingerprint='missing_from_source' OR d.removed_from_source_at IS NOT NULL) AS source_missing,
                 c.name AS crm_customer_name, c.company_name AS crm_company_name, c.customer_code,
                 (SELECT count(*)::int FROM crm.sepidyar_v1_sales_document_items i
                  WHERE i.source_binding=d.source_binding AND i.resource=d.resource
                    AND i.document_external_id=d.external_id) AS item_count
          FROM crm.sepidyar_v1_proforma_delivery q
          JOIN crm.sepidyar_v1_sales_documents d
            ON d.source_binding=q.source_binding AND d.resource='quotations'
           AND d.external_id=q.external_document_id
          LEFT JOIN crm.contacts c
            ON c.id=q.contact_id
          LEFT JOIN crm.sepidyar_v1_reference_records currency
            ON currency.source_binding=d.source_binding AND currency.resource='currencies'
           AND currency.external_id=d.currency_ref
          WHERE q.source_binding=$1 AND d.removed_from_source_at IS NULL AND ${scopedPageSql}
          ORDER BY CASE q.status
            WHEN 'unmatched' THEN 0 WHEN 'needs_review' THEN 1 WHEN 'ready_to_send' THEN 2
            WHEN 'sent' THEN 3 WHEN 'viewed' THEN 4 ELSE 5 END,
            d.document_date DESC NULLS LAST, q.external_document_id DESC
          LIMIT $${pageLimitIndex} OFFSET $${pageOffsetIndex}
        `, values);
        const count = await client.query(`
          SELECT count(*) FILTER(WHERE ${statusSql})::int AS total,
            count(*) FILTER (WHERE q.status='needs_review')::int AS needs_review,
            count(*) FILTER (WHERE q.status='ready_to_send')::int AS ready_to_send,
            count(*) FILTER (WHERE q.status='unmatched')::int AS unmatched,
        count(*) FILTER (WHERE q.status='revision_requested')::int AS revision_requested
          FROM crm.sepidyar_v1_proforma_delivery q
          JOIN crm.sepidyar_v1_sales_documents d
            ON d.source_binding=q.source_binding AND d.resource='quotations'
           AND d.external_id=q.external_document_id
          LEFT JOIN crm.contacts c
            ON c.id=q.contact_id
          WHERE q.source_binding=$1 AND d.removed_from_source_at IS NULL AND ${scopedCountSql}
        `, countValues);
        return {
          configured: true,
          rows: rows.rows.map(row=>{const out={...row,identity_verified:canonical.get(String(row.customer_party_ref))===String(row.contact_id||'')};if(!financial){delete out.net_price;delete out.price;}if(!out.identity_verified){delete out.customer_note;delete out.crm_customer_name;delete out.crm_company_name;delete out.customer_code;delete out.contact_id;}return out;}),
          total: Number(count.rows[0]?.total || 0),
          stats: {
            needsReview: Number(count.rows[0]?.needs_review || 0),
            readyToSend: Number(count.rows[0]?.ready_to_send || 0),
            unmatched: Number(count.rows[0]?.unmatched || 0),
            revisionRequested: Number(count.rows[0]?.revision_requested || 0),
          },
        };
      });
      if (!result.configured) {
        return res.json({ ok: true, configured: false, data: [], total: 0, page, pageSize,
          stats: { needsReview: 0, readyToSend: 0, unmatched: 0 } });
      }
      return res.json({ ok: true, configured: true, data: result.rows, total: result.total, page, pageSize, stats: result.stats });
    } catch {
      return res.status(503).json({ ok: false, code: 'SEPIDAR_PROFORMA_QUEUE_UNAVAILABLE' });
    }
  });

  router.post('/api/crm/sepidar/proforma-queue/:id/ready', requireStaffAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const ctx = req.staffAuth!;
    if (!canReview(ctx)) return res.status(403).json({ ok: false, code: 'SEPIDAR_PROFORMA_REVIEW_FORBIDDEN' });
    const externalId = String(req.params.id || '');
    if (!DOCUMENT_ID.test(externalId)) return res.status(400).json({ ok: false, code: 'SEPIDAR_PROFORMA_ID_INVALID' });

    const db = crmRepo.read();
    try {
      const updated = await transaction(async client => {
        const config = await client.query(
          'SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true'
        );
        if (!config.rows.length) return { error: 'NOT_CONFIGURED' as const };
        const binding = String(config.rows[0].source_binding);
        const found = await client.query(`
          SELECT q.status, q.contact_id, d.customer_party_ref,d.closed,d.removed_from_source_at,q.source_fingerprint
          FROM crm.sepidyar_v1_proforma_delivery q
          JOIN crm.sepidyar_v1_sales_documents d
            ON d.source_binding=q.source_binding AND d.resource='quotations'
           AND d.external_id=q.external_document_id
          WHERE q.source_binding=$1 AND q.external_document_id=$2
          FOR UPDATE OF q
        `, [binding, externalId]);
        const row = found.rows[0];
        if (!row) return { error: 'NOT_FOUND' as const };
        if (row.closed === true || row.removed_from_source_at || row.source_fingerprint==='missing_from_source') return { error: 'CLOSED_IN_SEPIDAR' as const };
        const canonical=await readDocumentPartyMap(client,binding);
        const contactId=canonical.get(String(row.customer_party_ref));
        if(!contactId||contactId!==row.contact_id)return {error:'NOT_FOUND' as const};
        const contact = db.contacts.find(item => item.id === contactId);
        if (!contact || contact.isArchived || filterRecordsByDataScope(ctx, [contact], db).length === 0) return { error: 'NOT_FOUND' as const };
        if (row.status !== 'needs_review') return { error: 'INVALID_TRANSITION' as const, status: row.status };
        await client.query(`
          UPDATE crm.sepidyar_v1_proforma_delivery
          SET status='ready_to_send', reviewed_by_user_id=$3, reviewed_at=now(),
              contact_id=$4, updated_at=now()
          WHERE source_binding=$1 AND external_document_id=$2
        `, [binding, externalId, ctx.user.id, contactId]);
        await client.query(`
          INSERT INTO crm.sepidyar_v1_proforma_delivery_events
            (source_binding,external_document_id,contact_id,event_type,actor_user_id,actor_name)
          VALUES($1,$2,$3,'ready_to_send',$4,$5)
        `, [binding, externalId, contactId, ctx.user.id, ctx.user.fullName]);
        return { error: null as null, status: 'ready_to_send' };
      });
      if (updated.error === 'NOT_CONFIGURED') return res.status(503).json({ ok: false, code: 'SEPIDAR_SYNC_NOT_CONFIGURED' });
      if (updated.error === 'NOT_FOUND') return res.status(404).json({ ok: false, code: 'SEPIDAR_PROFORMA_NOT_FOUND' });
      if (updated.error === 'CLOSED_IN_SEPIDAR') return res.status(409).json({ ok: false, code: 'SEPIDAR_PROFORMA_CLOSED' });
      if (updated.error === 'INVALID_TRANSITION') return res.status(409).json({ ok: false, code: 'SEPIDAR_PROFORMA_INVALID_TRANSITION', status: updated.status });
      return res.json({ ok: true, data: updated });
    } catch {
      return res.status(503).json({ ok: false, code: 'SEPIDAR_PROFORMA_REVIEW_FAILED' });
    }
  });


  router.post('/api/crm/sepidar/proforma-queue/:id/send', requireStaffAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const ctx = req.staffAuth!;
    if (!canReview(ctx)) return res.status(403).json({ ok: false, code: 'SEPIDAR_PROFORMA_SEND_FORBIDDEN' });
    const externalId = String(req.params.id || '');
    if (!DOCUMENT_ID.test(externalId)) return res.status(400).json({ ok: false, code: 'SEPIDAR_PROFORMA_ID_INVALID' });

    const db = crmRepo.read();
    try {
      const result = await transaction(async client => {
        const config = await client.query(
          'SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true'
        );
        if (!config.rows.length) return { error: 'NOT_CONFIGURED' as const };
        const binding = String(config.rows[0].source_binding);
        const found = await client.query(`
          SELECT q.status, q.contact_id, d.customer_party_ref,d.closed,d.removed_from_source_at,q.source_fingerprint
          FROM crm.sepidyar_v1_proforma_delivery q
          JOIN crm.sepidyar_v1_sales_documents d
            ON d.source_binding=q.source_binding AND d.resource='quotations'
           AND d.external_id=q.external_document_id
          WHERE q.source_binding=$1 AND q.external_document_id=$2
          FOR UPDATE OF q
        `, [binding, externalId]);
        const row = found.rows[0];
        if (!row) return { error: 'NOT_FOUND' as const };
        if (row.closed === true || row.removed_from_source_at || row.source_fingerprint==='missing_from_source') return { error: 'CLOSED_IN_SEPIDAR' as const };
        const canonical=await readDocumentPartyMap(client,binding);
        const contactId=canonical.get(String(row.customer_party_ref));
        if(!contactId||contactId!==row.contact_id)return {error:'NOT_FOUND' as const};
        const contact = db.contacts.find(item => item.id === contactId);
        if (!contact || contact.isArchived || filterRecordsByDataScope(ctx, [contact], db).length === 0) return { error: 'NOT_FOUND' as const };
        if (!contact.portalAccount?.enabled || contact.portalAccount.status !== 'active' ||
            typeof contact.portalAccount.portalUserId !== 'string' || !isPortalCustomerKey(contact.portalAccount.portalUserId)) {
          return { error: 'PORTAL_NOT_READY' as const };
        }
        const portalMatches = db.contacts.filter(item =>
          item.portalAccount?.enabled === true &&
          item.portalAccount.status === 'active' &&
          item.portalAccount.portalUserId === contact.portalAccount?.portalUserId
        );
        if (portalMatches.length !== 1 || portalMatches[0]?.id !== contact.id) {
          return { error: 'PORTAL_IDENTITY_AMBIGUOUS' as const };
        }
        if (row.status !== 'ready_to_send') return { error: 'INVALID_TRANSITION' as const, status: row.status };
        await client.query(`
          UPDATE crm.sepidyar_v1_proforma_delivery
          SET status='sent', sent_by_user_id=$3, sent_at=now(), contact_id=$4, updated_at=now()
          WHERE source_binding=$1 AND external_document_id=$2
        `, [binding, externalId, ctx.user.id, contactId]);
        await client.query(`
          INSERT INTO crm.sepidyar_v1_proforma_delivery_events
            (source_binding,external_document_id,contact_id,event_type,actor_user_id,actor_name)
          VALUES($1,$2,$3,'sent',$4,$5)
        `, [binding, externalId, contactId, ctx.user.id, ctx.user.fullName]);
        return { error: null as null, status: 'sent', contactId };
      });
      if (result.error === 'NOT_CONFIGURED') return res.status(503).json({ ok: false, code: 'SEPIDAR_SYNC_NOT_CONFIGURED' });
      if (result.error === 'NOT_FOUND') return res.status(404).json({ ok: false, code: 'SEPIDAR_PROFORMA_NOT_FOUND' });
      if (result.error === 'CLOSED_IN_SEPIDAR') return res.status(409).json({ ok: false, code: 'SEPIDAR_PROFORMA_CLOSED' });
      if (result.error === 'PORTAL_NOT_READY') return res.status(409).json({ ok: false, code: 'CUSTOMER_PORTAL_NOT_READY' });
      if (result.error === 'PORTAL_IDENTITY_AMBIGUOUS') return res.status(409).json({ ok: false, code: 'CUSTOMER_PORTAL_LINK_AMBIGUOUS' });
      if (result.error === 'INVALID_TRANSITION') return res.status(409).json({ ok: false, code: 'SEPIDAR_PROFORMA_INVALID_TRANSITION', status: result.status });
      return res.json({ ok: true, data: result });
    } catch {
      return res.status(503).json({ ok: false, code: 'SEPIDAR_PROFORMA_SEND_FAILED' });
    }
  });

  return router;
}
