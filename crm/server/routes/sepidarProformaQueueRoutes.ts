import { readOfficialQuotationStock, readOfficialInventory } from '../officialQuotationStock.ts';
import { readDocumentPartyMap } from '../sepidarDocumentIdentity.ts';
import { createDocumentOriginResolver, normalizeDocumentSearch, isSepidarProformaDecisionExpired, sepidarProformaDecisionDeadline } from '../../shared/sepidarDocumentWorkspace.ts';
import { Router } from 'express';
import { transaction } from '../../../server/db/connection.ts';
import { filterRecordsByDataScope, hasStaffPermission, requireStaffAuth } from '../auth.ts';
import { crmRepo, redactSensitiveText } from '../db.ts';
import { isPortalCustomerKey } from '../customerPortalOperations.ts';
import { readProformaAmountIntegrity } from '../sepidarProformaAmountIntegrity.ts';
import { readInventoryReconciliation } from '../inventoryReconciliationService.ts';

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

  router.get('/api/crm/inventory/reconciliation', requireStaffAuth, async (req,res)=>{
    res.set('Cache-Control','no-store');
    const ctx=req.staffAuth!;
    if(!ctx.isSuperAdmin&&!hasStaffPermission(ctx,'supply','view'))return res.status(403).json({ok:false,code:'INVENTORY_RECONCILIATION_FORBIDDEN'});
    try{
      const data=await transaction(async client=>{
        const config=await client.query("SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true");
        if(!config.rows.length)return {generatedAt:new Date().toISOString(),official:{configured:false,fresh:false,generation:null,readAt:null,lastSuccessAt:null,rows:[]},internal:{rows:[]},skuMovements:[],attributionLimitations:['اتصال سپیدار فعال نیست؛ موجودی رسمی قابل تأیید نیست.']};
        return readInventoryReconciliation(client,String(config.rows[0].source_binding));
      });
      return res.json({ok:true,data});
    }catch(error){
      console.error('[inventory-reconciliation] read failed',(error as Error)?.message);
      return res.status(503).json({ok:false,code:'INVENTORY_RECONCILIATION_UNAVAILABLE',error:'گزارش تطبیقی موجودی فعلاً قابل دریافت نیست؛ مقادیر تأییدنشده پنهان نمی‌شوند.'});
    }
  });

  // Same projection and same FIFO rules as the document send gate.
  router.get('/api/crm/inventory/official-stock', requireStaffAuth, async (req,res)=>{
    res.set('Cache-Control','no-store');
    const ctx=req.staffAuth!;
    if(!ctx.isSuperAdmin&&!hasStaffPermission(ctx,'supply','view'))return res.status(403).json({ok:false,code:'OFFICIAL_STOCK_FORBIDDEN'});
    const q=normalizeDocumentSearch(req.query.q).slice(0,120);
    const page=Math.max(1,Math.min(100000,Number.parseInt(String(req.query.page||'1'),10)||1));
    const pageSize=50;
    try{
      const data=await transaction(async client=>{
        const config=await client.query("SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true");
        if(!config.rows.length)return {configured:false,fresh:false,readAt:null,rows:[],total:0};
        const snapshot=await readOfficialInventory(client,String(config.rows[0].source_binding));
        const rows=snapshot.rows.filter(r=>!q||normalizeDocumentSearch([r.code,r.title,r.warehouse,r.fiscalYear].join(' ')).includes(q));
        rows.sort((a,b)=>a.code.localeCompare(b.code,'fa',{numeric:true})||a.id.localeCompare(b.id));
        return {configured:true,fresh:snapshot.fresh,readAt:snapshot.readAt,rows:rows.slice((page-1)*pageSize,page*pageSize),total:rows.length};
      });
      return res.json({ok:true,data:{...data,page,pageSize}});
    }catch{return res.status(503).json({ok:false,code:'OFFICIAL_STOCK_UNAVAILABLE',error:'موجودی رسمی سپیدار قابل دریافت نیست.'});}
  });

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
    const resolveOrigin = createDocumentOriginResolver(
      hasStaffPermission(ctx, 'inquiries', 'view') ? filterRecordsByDataScope(ctx, db.inquiries, db) : [],
      hasStaffPermission(ctx, 'inquiries', 'view') && hasStaffPermission(ctx, 'proformas', 'view') ? filterRecordsByDataScope(ctx, db.proformas, db) : []
    );
    const contactIds = scopedContacts.filter(contact=>!contact.isArchived).map(contact => contact.id);
    const financial=Boolean(ctx.isSuperAdmin||ctx.commercialLimits?.canViewFinancials||hasStaffPermission(ctx,'finance','view')||hasStaffPermission(ctx,'finance','view_financials'));
    const rawSearch=normalizeDocumentSearch(req.query.q);
    const search=rawSearch?'%'+rawSearch.replace(/[\\%_]/g,character=>'\\'+character)+'%':null;
    if (!ctx.isSuperAdmin && contactIds.length === 0) {
      return res.json({ ok: true, data: [], total: 0, page, pageSize, stats: { needsReview: 0, readyToSend: 0, unmatched: 0, revisionRequested: 0, sent: 0, viewed: 0, approved: 0, rejected: 0, converted: null, approvedNotConverted: null } });
    }

    try {
      const result = await transaction(async client => {
        const config = await client.query(
          `SELECT cfg.source_binding,cfg.resources,cfg.generation,
             EXISTS(
               SELECT 1 FROM crm.sepidyar_v1_sync_resource_state rs
               WHERE rs.source_binding=cfg.source_binding AND rs.resource='invoices'
                 AND rs.generation=cfg.generation AND rs.state='ok'
                 AND rs.last_success_at>=now()-interval '15 minutes'
             ) AS invoice_resource_ready
           FROM crm.sepidyar_v1_sync_config cfg WHERE cfg.id=1 AND cfg.enabled=true`
        );
        if (!config.rows.length) return { configured: false, rows: [], total: 0, stats: { needsReview: 0, readyToSend: 0, unmatched: 0, revisionRequested: 0, sent: 0, viewed: 0, approved: 0, rejected: 0, converted: null, approvedNotConverted: null } };
        const binding = String(config.rows[0].source_binding);
        const invoiceResourceSelected=Array.isArray(config.rows[0].resources)&&config.rows[0].resources.includes('invoices')&&config.rows[0].invoice_resource_ready===true;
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
        const scopedPageSql=`${statusSql} AND ${scopeSql} AND $5::text[] IS NOT NULL AND $6::text[] IS NOT NULL AND (
          $7::text IS NULL OR d.document_number ILIKE $7 OR d.customer_name ILIKE $7 OR d.party_code ILIKE $7 OR d.note ILIKE $7
          OR EXISTS(
            SELECT 1 FROM crm.sepidyar_v1_sales_document_items search_item
            WHERE search_item.source_binding=d.source_binding AND search_item.resource='quotations'
              AND search_item.document_external_id=d.external_id
              AND (search_item.item_code ILIKE $7 OR search_item.item_title ILIKE $7)
          )
        )`;
        const scopedCountSql=`${countScopeSql} AND $3::text[] IS NOT NULL AND $4::text[] IS NOT NULL AND (
          $5::text IS NULL OR d.document_number ILIKE $5 OR d.customer_name ILIKE $5 OR d.party_code ILIKE $5 OR d.note ILIKE $5
          OR EXISTS(
            SELECT 1 FROM crm.sepidyar_v1_sales_document_items search_item
            WHERE search_item.source_binding=d.source_binding AND search_item.resource='quotations'
              AND search_item.document_external_id=d.external_id
              AND (search_item.item_code ILIKE $5 OR search_item.item_title ILIKE $5)
          )
        )`;
        const rows = await client.query(`
          SELECT q.external_document_id, q.contact_id, q.status, q.assigned_to_user_id,
                 q.reviewed_at, q.sent_at, q.viewed_at, q.customer_action, q.customer_note,q.customer_action_at,q.updated_at,
                 d.document_number, d.document_date, d.expiration_date, d.customer_name, d.note AS source_note,
                 d.customer_party_ref, d.net_price, d.price, d.currency_ref, currency.title AS currency_title, d.closed,
                 (q.source_fingerprint='missing_from_source' OR d.removed_from_source_at IS NOT NULL) AS source_missing,
                 c.name AS crm_customer_name, c.company_name AS crm_company_name, c.customer_code,
                 (grade.id IS NOT NULL) AS customer_grade_valid,
                 item_totals.item_count,
                 item_totals.item_net_total,
                 COALESCE(invoice_conversion.linked_invoice_count,0)::int AS linked_invoice_count,
                 event_log.events AS delivery_events,
                 CASE WHEN d.net_price>0 AND d.currency_ref IS NOT NULL AND currency.title IS NOT NULL
                        AND item_totals.item_count>0 AND item_totals.invalid_item_count=0
                        AND item_totals.line_total_matches
                      THEN true ELSE false END AS amount_valid,
                 CASE WHEN d.net_price IS NULL OR d.net_price<=0 THEN 'AMOUNT_MISSING_OR_ZERO'
                      WHEN d.currency_ref IS NULL OR currency.title IS NULL THEN 'CURRENCY_UNVERIFIED'
                      WHEN item_totals.item_count=0 OR item_totals.invalid_item_count>0 THEN 'LINES_MISSING_OR_INVALID'
                      WHEN NOT item_totals.line_total_matches THEN 'LINE_TOTAL_MISMATCH'
                      ELSE NULL END AS amount_integrity_issue
          FROM crm.sepidyar_v1_proforma_delivery q
          JOIN crm.sepidyar_v1_sales_documents d
            ON d.source_binding=q.source_binding AND d.resource='quotations'
           AND d.external_id=q.external_document_id
          LEFT JOIN crm.contacts c
            ON c.id=q.contact_id
          LEFT JOIN crm.price_lists grade
            ON grade.id=c.price_list_id AND grade.is_active IS TRUE AND grade.code IN ('A','B','C','D','E')
          LEFT JOIN crm.sepidyar_v1_reference_records currency
            ON currency.source_binding=d.source_binding AND currency.resource='currencies'
           AND currency.external_id=d.currency_ref
          LEFT JOIN LATERAL (
            SELECT COUNT(*)::int AS item_count,
                   COUNT(*) FILTER(WHERE i.item_ref IS NULL OR i.quantity IS NULL OR i.quantity<=0 OR i.net_price IS NULL)::int AS invalid_item_count,
                   COALESCE(SUM(i.net_price),0)::text AS item_net_total,
                   (COALESCE(SUM(i.net_price),0)=d.net_price) AS line_total_matches
              FROM crm.sepidyar_v1_sales_document_items i
             WHERE i.source_binding=d.source_binding AND i.resource='quotations'
               AND i.document_external_id=d.external_id
          ) item_totals ON TRUE
          LEFT JOIN LATERAL (
            SELECT count(*)::int AS linked_invoice_count
              FROM crm.sepidyar_v1_sales_documents invoice
             WHERE invoice.source_binding=d.source_binding AND invoice.resource='invoices'
               AND invoice.quotation_ref=d.external_id AND invoice.customer_party_ref=d.customer_party_ref
               AND invoice.removed_from_source_at IS NULL
          ) invoice_conversion ON TRUE
          LEFT JOIN LATERAL (
            SELECT json_agg(json_build_object(
              'eventType',e.event_type,'actorName',e.actor_name,'note',e.note,'createdAt',e.created_at
            ) ORDER BY e.created_at) AS events
            FROM crm.sepidyar_v1_proforma_delivery_events e
            WHERE e.source_binding=q.source_binding AND e.external_document_id=q.external_document_id
          ) event_log ON TRUE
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
            count(*) FILTER (WHERE q.status='revision_requested')::int AS revision_requested,
            count(*) FILTER (WHERE q.status='sent')::int AS sent,
            count(*) FILTER (WHERE q.status='viewed')::int AS viewed,
            count(*) FILTER (WHERE q.status='approved')::int AS approved,
            count(*) FILTER (WHERE q.status='rejected')::int AS rejected,
            count(*) FILTER (WHERE q.status='approved' AND EXISTS(
              SELECT 1 FROM crm.sepidyar_v1_sales_documents invoice
              WHERE invoice.source_binding=d.source_binding AND invoice.resource='invoices'
                AND invoice.quotation_ref=d.external_id AND invoice.customer_party_ref=d.customer_party_ref
                AND invoice.removed_from_source_at IS NULL
            ))::int AS converted,
            count(*) FILTER (WHERE q.status='approved' AND NOT EXISTS(
              SELECT 1 FROM crm.sepidyar_v1_sales_documents invoice
              WHERE invoice.source_binding=d.source_binding AND invoice.resource='invoices'
                AND invoice.quotation_ref=d.external_id AND invoice.customer_party_ref=d.customer_party_ref
                AND invoice.removed_from_source_at IS NULL
            ))::int AS approved_not_converted
          FROM crm.sepidyar_v1_proforma_delivery q
          JOIN crm.sepidyar_v1_sales_documents d
            ON d.source_binding=q.source_binding AND d.resource='quotations'
           AND d.external_id=q.external_document_id
          LEFT JOIN crm.contacts c
            ON c.id=q.contact_id
          WHERE q.source_binding=$1 AND d.removed_from_source_at IS NULL AND ${scopedCountSql}
        `, countValues);
        const operationalScopeSql=ctx.isSuperAdmin?'TRUE':`EXISTS(SELECT 1 FROM unnest($2::text[],$3::text[]) AS scoped(party,contact) WHERE scoped.contact=q.contact_id AND scoped.party=d.customer_party_ref::text)`;
        const operationalRows=await client.query(`
          SELECT q.contact_id,q.status,q.created_at,q.sent_at,q.viewed_at,q.customer_action_at,
                 q.customer_action,q.customer_note,d.note AS source_note,
                 EXISTS(SELECT 1 FROM crm.sepidyar_v1_sales_documents invoice
                   WHERE invoice.source_binding=d.source_binding AND invoice.resource='invoices'
                     AND invoice.quotation_ref=d.external_id AND invoice.customer_party_ref=d.customer_party_ref
                     AND invoice.removed_from_source_at IS NULL) AS converted
            FROM crm.sepidyar_v1_proforma_delivery q
            JOIN crm.sepidyar_v1_sales_documents d
              ON d.source_binding=q.source_binding AND d.resource='quotations'
             AND d.external_id=q.external_document_id
           WHERE q.source_binding=$1 AND d.removed_from_source_at IS NULL
             AND q.status NOT IN ('historical','historical_unmatched','closed_in_sepidar')
             AND ${operationalScopeSql}
        `,[binding,partyRefs,canonicalContactIds]);
        const freshnessRows=await client.query(`
          SELECT resource,state,last_success_at,last_row_count
            FROM crm.sepidyar_v1_sync_resource_state
           WHERE source_binding=$1 AND generation=$2 AND resource=ANY($3::text[])
        `,[binding,config.rows[0].generation,['quotations','invoices']]);
        const minutes=(from:unknown,to:unknown):number|null=>{
          const a=Date.parse(String(from||'')),b=Date.parse(String(to||''));
          return Number.isFinite(a)&&Number.isFinite(b)&&b>=a?(b-a)/60000:null;
        };
        const summarize=(values:number[])=>{
          const sorted=[...values].sort((a,b)=>a-b),n=sorted.length;
          return {sampleCount:n,averageMinutes:n?Number((sorted.reduce((a,b)=>a+b,0)/n).toFixed(1)):null,
            medianMinutes:n?Number((n%2?sorted[(n-1)/2]:(sorted[n/2-1]+sorted[n/2])/2).toFixed(1)):null};
        };
        const requestToDetection:number[]=[],detectionToSend:number[]=[],sendToView:number[]=[],sendToDecision:number[]=[],pendingAge:number[]=[];
        const channels={website:0,direct:0,other:0,unverified:0};
        const reasons=new Map<string,number>();
        let approvedCount=0,convertedCount=0,rejectedCount=0,revisionCount=0;
        const inquiryCreated=new Map<string,string>();
        for(const row of db.inquiries||[])if(row?.id&&row?.createdAt)inquiryCreated.set(String(row.id),String(row.createdAt));
        const websiteCreated=new Map<string,string>();
        for(const row of db.proformas||[])if(row?.id&&row?.createdAt)websiteCreated.set(String(row.id),String(row.createdAt));
        const now=Date.now();
        for(const row of operationalRows.rows){
          const origin=resolveOrigin(row.contact_id,row.source_note);
          if(origin?.channelGroup==='website')channels.website++;
          else if(origin?.channelGroup==='direct')channels.direct++;
          else if(origin?.channelGroup==='other')channels.other++;
          else channels.unverified++;
          if(origin){
            const created=origin.referenceType==='website_proforma'?websiteCreated.get(origin.inquiryId):inquiryCreated.get(origin.inquiryId);
            const delta=minutes(created,row.created_at);if(delta!==null)requestToDetection.push(delta);
          }
          const sendDelay=minutes(row.created_at,row.sent_at);if(sendDelay!==null)detectionToSend.push(sendDelay);
          const viewDelay=minutes(row.sent_at,row.viewed_at);if(viewDelay!==null)sendToView.push(viewDelay);
          const decisionDelay=minutes(row.sent_at,row.customer_action_at);if(decisionDelay!==null)sendToDecision.push(decisionDelay);
          if(['sent','viewed'].includes(String(row.status))&&row.sent_at){
            const age=minutes(row.sent_at,new Date(now).toISOString());if(age!==null)pendingAge.push(age);
          }
          if(row.status==='approved'){approvedCount++;if(row.converted)convertedCount++;}
          if(row.status==='rejected')rejectedCount++;
          if(row.status==='revision_requested')revisionCount++;
          if(['rejected','revision_requested'].includes(String(row.status))){
            const reason=String(row.customer_note||'علت توسط مشتری ثبت نشده').trim().slice(0,160);
            reasons.set(reason,(reasons.get(reason)||0)+1);
          }
          if(row.status==='approved'&&!row.converted){
            const reason='تأیید مشتری؛ هنوز فاکتور مرتبط با مرجع پیش‌فاکتور در سپیدار ثبت نشده';
            reasons.set(reason,(reasons.get(reason)||0)+1);
          }
          if(['sent','viewed'].includes(String(row.status))){
            const reason='منتظر تصمیم مشتری؛ هنوز تبدیل به فاکتور اثبات نشده';
            reasons.set(reason,(reasons.get(reason)||0)+1);
          }
        }
        const freshness=Object.fromEntries(freshnessRows.rows.map(row=>{
          const lastSuccessMs=row.last_success_at?Date.parse(String(row.last_success_at)):Number.NaN;
          const ageSeconds=Number.isFinite(lastSuccessMs)?Math.max(0,Math.floor((now-lastSuccessMs)/1000)):null;
          return [String(row.resource),{state:row.state,lastSuccessAt:row.last_success_at||null,rowCount:Number(row.last_row_count||0),
            ageSeconds,fresh:row.state==='ok'&&ageSeconds!==null&&ageSeconds<=900}];
        }));
        const operational={
          channelCounts:channels,
          conversion:{approvedCount,convertedCount,rejectedCount,revisionCount,ratePercent:approvedCount?Number((convertedCount/approvedCount*100).toFixed(1)):null},
          latency:{requestToCrmDocumentDetection:summarize(requestToDetection),documentDetectionToSend:summarize(detectionToSend),
            sendToCustomerView:summarize(sendToView),sendToCustomerDecision:summarize(sendToDecision),pendingSentAge:summarize(pendingAge)},
          nonConversionReasons:[...reasons.entries()].map(([reason,count])=>({reason,count})).sort((a,b)=>b.count-a.count).slice(0,8),
          sourceFreshness:freshness,sourceFreshnessThresholdSeconds:900,
        };
        const stock = rows.rows.length ? await readOfficialQuotationStock(client,binding) : new Map();
        return {
          configured: true,
          rows: rows.rows.map(row=>{
            const out={...row,identity_verified:canonical.get(String(row.customer_party_ref))===String(row.contact_id||'')};
            out.origin=out.identity_verified?resolveOrigin(String(row.contact_id),row.source_note):null;
            delete out.source_note;
            out.invoice_resource_selected=invoiceResourceSelected;
            out.stock=stock.get(String(row.external_document_id)) ?? {status:'unverified',expiresAt:null,items:[]};
            out.expires_at=sepidarProformaDecisionDeadline(row.sent_at,row.expiration_date);
            out.decision_expired=['sent','viewed'].includes(String(row.status))&&isSepidarProformaDecisionExpired(row.sent_at,row.expiration_date);
            if(!financial){delete out.net_price;delete out.price;delete out.item_net_total;}
            if(!out.identity_verified){delete out.customer_note;delete out.crm_customer_name;delete out.crm_company_name;delete out.customer_code;delete out.contact_id;}
            return out;
          }),
          total: Number(count.rows[0]?.total || 0),
          stats: {
            operational,
            needsReview: Number(count.rows[0]?.needs_review || 0),
            readyToSend: Number(count.rows[0]?.ready_to_send || 0),
            unmatched: Number(count.rows[0]?.unmatched || 0),
            revisionRequested: Number(count.rows[0]?.revision_requested || 0),
            sent: Number(count.rows[0]?.sent || 0),
            viewed: Number(count.rows[0]?.viewed || 0),
            approved: Number(count.rows[0]?.approved || 0),
            rejected: Number(count.rows[0]?.rejected || 0),
            converted: invoiceResourceSelected ? Number(count.rows[0]?.converted || 0) : null,
            approvedNotConverted: invoiceResourceSelected ? Number(count.rows[0]?.approved_not_converted || 0) : null,
          },
        };
      });
      if (!result.configured) {
        return res.json({ ok: true, configured: false, data: [], total: 0, page, pageSize,
          stats: { needsReview: 0, readyToSend: 0, unmatched: 0, revisionRequested: 0, sent: 0, viewed: 0, approved: 0, rejected: 0, converted: null, approvedNotConverted: null } });
      }
      return res.json({ ok: true, configured: true, data: result.rows, total: result.total, page, pageSize, stats: result.stats });
    } catch (error) {
      console.error('[sepidar-proforma-queue] read failed', redactSensitiveText(error instanceof Error ? error.message : String(error), 240));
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
          FOR SHARE OF d FOR UPDATE OF q
        `, [binding, externalId]);
        const row = found.rows[0];
        if (!row) return { error: 'NOT_FOUND' as const };
        if (row.closed === true || row.removed_from_source_at || row.source_fingerprint==='missing_from_source') return { error: 'CLOSED_IN_SEPIDAR' as const };
        const canonical=await readDocumentPartyMap(client,binding);
        const contactId=canonical.get(String(row.customer_party_ref));
        if(!contactId||contactId!==row.contact_id)return {error:'NOT_FOUND' as const};
        const contact = db.contacts.find(item => item.id === contactId);
        if (!contact || contact.isArchived || filterRecordsByDataScope(ctx, [contact], db).length === 0) return { error: 'NOT_FOUND' as const };
        const grade=contact.priceListId?db.priceLists.find(item=>item.id===contact.priceListId&&item.isActive&&['A','B','C','D','E'].includes(item.code)):undefined;
        if(!grade)return {error:'CUSTOMER_GRADE_REQUIRED' as const};
        const amount=await readProformaAmountIntegrity(client,binding,externalId);
        if(!amount.valid)return {error:'AMOUNT_INVALID' as const,amountIssue:amount.issue};
        if (row.status === 'ready_to_send') return { error: null as null, status: 'ready_to_send', deduplicated: true };
        if (row.status !== 'needs_review') return { error: 'INVALID_TRANSITION' as const, status: row.status };
        const stock=(await readOfficialQuotationStock(client,binding)).get(externalId);
        if(stock?.status!=='reserved'||!stock.expiresAt||Date.parse(stock.expiresAt)<=Date.now())return {error:'STOCK_BLOCKED' as const,stockStatus:stock?.status||'unverified'};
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
      if (updated.error === 'CUSTOMER_GRADE_REQUIRED') return res.status(409).json({ok:false,code:'CUSTOMER_GRADE_REQUIRED',error:'مشتری باید به یکی از گریدهای فعال A تا E متصل باشد؛ آماده‌سازی ارسال متوقف شد.'});
      if (updated.error === 'STOCK_BLOCKED') return res.status(409).json({ ok:false,code:'SEPIDAR_PROFORMA_STOCK_BLOCKED',stockStatus:updated.stockStatus,error:'موجودی قابل فروش یا اعتبار پیش‌فاکتور تأیید نشده است؛ ارسال مجاز نیست.' });
      if (updated.error === 'AMOUNT_INVALID') return res.status(409).json({ok:false,code:'SEPIDAR_PROFORMA_AMOUNT_INVALID',amountIssue:updated.amountIssue,error:'مبلغ خالص، ارز یا مجموع اقلام پیش‌فاکتور رسمی معتبر و منطبق نیست؛ آماده‌سازی ارسال ممنوع است.'});
      if (updated.error === 'INVALID_TRANSITION') return res.status(409).json({ ok: false, code: 'SEPIDAR_PROFORMA_INVALID_TRANSITION', status: updated.status });
      return res.json({ ok: true, data: updated });
    } catch (error) {
      console.error('[sepidar-proforma-queue] review failed', redactSensitiveText(error instanceof Error ? error.message : String(error), 240));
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
          FOR SHARE OF d FOR UPDATE OF q
        `, [binding, externalId]);
        const row = found.rows[0];
        if (!row) return { error: 'NOT_FOUND' as const };
        if (row.closed === true || row.removed_from_source_at || row.source_fingerprint==='missing_from_source') return { error: 'CLOSED_IN_SEPIDAR' as const };
        const canonical=await readDocumentPartyMap(client,binding);
        const contactId=canonical.get(String(row.customer_party_ref));
        if(!contactId||contactId!==row.contact_id)return {error:'NOT_FOUND' as const};
        const contact = db.contacts.find(item => item.id === contactId);
        if (!contact || contact.isArchived || filterRecordsByDataScope(ctx, [contact], db).length === 0) return { error: 'NOT_FOUND' as const };
        const grade=contact.priceListId?db.priceLists.find(item=>item.id===contact.priceListId&&item.isActive&&['A','B','C','D','E'].includes(item.code)):undefined;
        if(!grade)return {error:'CUSTOMER_GRADE_REQUIRED' as const};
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
        const amount=await readProformaAmountIntegrity(client,binding,externalId);
        if(!amount.valid)return {error:'AMOUNT_INVALID' as const,amountIssue:amount.issue};
        if (['sent','viewed','approved','rejected','revision_requested'].includes(String(row.status)))
          return { error: null as null, status: String(row.status), contactId, deduplicated: true };
        if (row.status !== 'ready_to_send') return { error: 'INVALID_TRANSITION' as const, status: row.status };
        const stock=(await readOfficialQuotationStock(client,binding)).get(externalId);
        if(stock?.status!=='reserved'||!stock.expiresAt||Date.parse(stock.expiresAt)<=Date.now())return {error:'STOCK_BLOCKED' as const,stockStatus:stock?.status||'unverified'};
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
        await client.query(`
          INSERT INTO crm."event_outbox"(id,event_type,aggregate_type,aggregate_id,payload,version,created_at,processed_at,retry_count)
          VALUES('evt-'||gen_random_uuid()::text,'customer_workspace_changed','portal_customer',$1,
                 jsonb_build_object('customerKey',$2::text),1,now(),NULL,0)
        `,[contactId,contact.portalAccount.portalUserId]);
        return { error: null as null, status: 'sent', contactId };
      });
      if (result.error === 'NOT_CONFIGURED') return res.status(503).json({ ok: false, code: 'SEPIDAR_SYNC_NOT_CONFIGURED' });
      if (result.error === 'NOT_FOUND') return res.status(404).json({ ok: false, code: 'SEPIDAR_PROFORMA_NOT_FOUND' });
      if (result.error === 'CLOSED_IN_SEPIDAR') return res.status(409).json({ ok: false, code: 'SEPIDAR_PROFORMA_CLOSED' });
      if (result.error === 'PORTAL_NOT_READY') return res.status(409).json({ ok: false, code: 'CUSTOMER_PORTAL_NOT_READY' });
      if (result.error === 'CUSTOMER_GRADE_REQUIRED') return res.status(409).json({ok:false,code:'CUSTOMER_GRADE_REQUIRED',error:'مشتری باید به یکی از گریدهای فعال A تا E متصل باشد؛ ارسال پیش‌فاکتور متوقف شد.'});
      if (result.error === 'PORTAL_IDENTITY_AMBIGUOUS') return res.status(409).json({ ok: false, code: 'CUSTOMER_PORTAL_LINK_AMBIGUOUS' });
      if (result.error === 'STOCK_BLOCKED') return res.status(409).json({ ok:false,code:'SEPIDAR_PROFORMA_STOCK_BLOCKED',stockStatus:result.stockStatus,error:'موجودی قابل فروش یا اعتبار پیش‌فاکتور تأیید نشده است؛ ارسال مجاز نیست.' });
      if (result.error === 'AMOUNT_INVALID') return res.status(409).json({ok:false,code:'SEPIDAR_PROFORMA_AMOUNT_INVALID',amountIssue:result.amountIssue,error:'مبلغ خالص، ارز یا مجموع اقلام پیش‌فاکتور رسمی معتبر و منطبق نیست؛ انتشار ممنوع است.'});
      if (result.error === 'INVALID_TRANSITION') return res.status(409).json({ ok: false, code: 'SEPIDAR_PROFORMA_INVALID_TRANSITION', status: result.status });
      return res.json({ ok: true, data: result });
    } catch (error) {
      console.error('[sepidar-proforma-queue] send failed', redactSensitiveText(error instanceof Error ? error.message : String(error), 240));
      return res.status(503).json({ ok: false, code: 'SEPIDAR_PROFORMA_SEND_FAILED' });
    }
  });

  return router;
}
