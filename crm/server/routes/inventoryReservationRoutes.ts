import { Router } from 'express';
import { transaction, databaseEnabled } from '../../../server/db/connection.ts';
import { filterRecordsByDataScope, requirePermission, requireStaffAuth } from '../auth.ts';
import { crmRepo } from '../db.ts';
import {
  createReservation,
  CRM_NATIVE_INVENTORY_BINDING,
  InventoryReservationError,
  listReservations,
  releaseReservation,
  stockSummary,
} from '../inventoryReservationService.ts';
import { createOfficialStockCommitment, releaseOfficialStockCommitment, linkOfficialStockCommitmentToInvoice, OfficialCommitmentError } from '../officialStockCommitmentService.ts';

// Production API for atomic reservations. PostgreSQL is the only inventory source: when the
// database is not enabled the endpoints fail closed (503) instead of falling back to JSON.
function requireDatabase(res: any): boolean {
  if (databaseEnabled()) return true;
  res.status(503).json({ ok: false, code: 'INVENTORY_DATABASE_REQUIRED', error: 'سرویس موجودی به پایگاه داده PostgreSQL نیاز دارد.' });
  return false;
}

function sumOrderQuantities(values: unknown[]): string | null {
  let total = 0n;
  for (const value of values) {
    const text = String(value ?? 0).trim();
    if (!/^\d{1,12}(\.\d{1,3})?$/.test(text)) return null;
    const [whole, fraction = ''] = text.split('.');
    total += BigInt(whole) * 1000n + BigInt((fraction + '000').slice(0, 3));
  }
  const whole = total / 1000n;
  const fraction = (total % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return fraction ? whole.toString() + '.' + fraction : whole.toString();
}

function sendError(res: any, error: unknown) {
  if (error instanceof InventoryReservationError) {
    return res.status(error.status).json({ ok: false, code: error.code, error: error.message });
  }
  // Internal details are logged server-side only; the client receives a generic code.
  console.error('[inventory] reservation request failed', (error as Error)?.message);
  return res.status(500).json({ ok: false, code: 'INVENTORY_INTERNAL_ERROR', error: 'خطای داخلی سرویس موجودی.' });
}

export function createInventoryReservationRouter() {
  const router = Router();

  router.get('/api/crm/inventory/reservable-orders', requireStaffAuth, requirePermission('supply', 'view'), (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!requireDatabase(res)) return;
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const activeContactIds = new Set(
      filterRecordsByDataScope(ctx, db.contacts, db)
        .filter(contact => !contact.isArchived)
        .map(contact => String(contact.id))
    );
    const orders = filterRecordsByDataScope(ctx, db.orders, db)
      .filter(order => ['confirmed', 'in_progress'].includes(order.status) && Boolean(order.contactId) && activeContactIds.has(String(order.contactId)))
      .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime())
      .map(order => ({
        id: order.id,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        status: order.status,
        items: (order.items || []).map(item => ({
          sku: item.sku,
          title: item.title,
          quantity: item.quantity,
          suppliedQuantity: item.suppliedQuantity || 0,
        })),
      }));
    return res.json({ ok: true, data: orders });
  });

  router.get('/api/crm/inventory/reservations', requireStaffAuth, requirePermission('supply', 'view'), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!requireDatabase(res)) return;
    try {
      const ctx = req.staffAuth!;
      const db = crmRepo.read();
      const contactIds = filterRecordsByDataScope(ctx, db.contacts, db)
        .filter(contact => !contact.isArchived)
        .map(contact => contact.id);
      const orderIds = new Set(filterRecordsByDataScope(ctx, db.orders, db).map(order => String(order.id)));
      const data = await transaction((client) => listReservations(client, undefined, 200, contactIds));
      res.json({ ok: true, data: data.filter(row => orderIds.has(String(row.order_id || ''))) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get('/api/crm/inventory/stock-summary', requireStaffAuth, requirePermission('supply', 'view'), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!requireDatabase(res)) return;
    try {
      const data = await transaction((client) => stockSummary(client));
      res.json({ ok: true, data });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/api/crm/inventory/reservations', requireStaffAuth, requirePermission('supply', 'create'), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!requireDatabase(res)) return;
    const body = req.body || {};
    // The client may only request an active reservation; other states are workflow transitions.
    if (body.status !== undefined && body.status !== 'active') {
      return res.status(400).json({ ok: false, code: 'INVALID_STATUS_TRANSITION', error: 'وضعیت اولیه رزرو فقط فعال است.' });
    }
    const ctx = req.staffAuth!;
    const db = crmRepo.read();
    const orderId = body.order_id ? String(body.order_id) : null;
    const requestedContactId = body.contact_id ? String(body.contact_id) : null;
    if (!orderId) return res.status(400).json({ ok: false, code: 'RESERVATION_ORDER_REQUIRED', error: 'رزرو عملیاتی باید به یک سفارش معتبر متصل باشد.' });
    const visibleOrderIds = new Set(filterRecordsByDataScope(ctx, db.orders, db).map(item => String(item.id)));
    const order = db.orders.find(item => item.id === orderId && visibleOrderIds.has(String(item.id)));
    if (!order) return res.status(404).json({ ok: false, code: 'INVENTORY_ORDER_NOT_FOUND' });
    if (!['confirmed', 'in_progress'].includes(order.status)) {
      return res.status(409).json({ ok: false, code: 'INVENTORY_ORDER_NOT_RESERVABLE', error: 'فقط سفارش تأییدشده یا در حال اجرا قابل رزرو است.' });
    }
    if (!order.contactId) return res.status(409).json({ ok: false, code: 'INVENTORY_ORDER_CUSTOMER_REQUIRED' });
    if (requestedContactId && order.contactId !== requestedContactId) {
      return res.status(409).json({ ok: false, code: 'INVENTORY_ORDER_CUSTOMER_MISMATCH' });
    }
    const orderLines = order.items.filter(item => item.sku === String(body.sku || ''));
    if (!orderLines.length) return res.status(409).json({ ok: false, code: 'INVENTORY_SKU_NOT_IN_ORDER', error: 'این کد کالا در اقلام سفارش انتخاب‌شده وجود ندارد.' });
    const orderLineQuantity = sumOrderQuantities(orderLines.map(item => item.quantity));
    const alreadySuppliedQuantity = sumOrderQuantities(orderLines.map(item => item.suppliedQuantity || 0));
    if (!orderLineQuantity || Number(orderLineQuantity) <= 0 || alreadySuppliedQuantity === null) {
      return res.status(409).json({ ok: false, code: 'INVENTORY_ORDER_LINE_INVALID' });
    }
    const contactId = order.contactId;
    const expiresAt = body.expires_at ? new Date(String(body.expires_at)) : null;
    if (!expiresAt || !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
      return res.status(400).json({ ok: false, code: 'RESERVATION_EXPIRY_REQUIRED', error: 'زمان انقضای آینده برای رزرو الزامی است.' });
    }
    if (contactId) {
      const contact = db.contacts.find(item => item.id === contactId);
      if (!contact || contact.isArchived || filterRecordsByDataScope(ctx, [contact], db).length === 0) {
        return res.status(404).json({ ok: false, code: 'INVENTORY_CUSTOMER_NOT_FOUND' });
      }
    }
    try {
      const row = await transaction((client) =>
        createReservation(client, {
          reservationCode: String(body.reservation_code || ''),
          sku: String(body.sku || ''),
          quantity: body.quantity_reserved,
          locationId: body.location_id || null,
          orderId,
          contactId,
          orderLineQuantity,
          alreadySuppliedQuantity,
          expiresAt: expiresAt.toISOString(),
          reservedByUserId: ctx.user.id,
          reservedByName: ctx.user.fullName,
          note: typeof body.note === 'string' ? body.note.slice(0, 500) : null,
        })
      );
      res.status(201).json({ ok: true, data: row });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch('/api/crm/inventory/reservations/:id', requireStaffAuth, requirePermission('supply', 'edit'), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!requireDatabase(res)) return;
    const body = req.body || {};
    // Only release is a supported transition here. Fulfilment is owned by the fulfilment workflow.
    if (body.status !== 'released') {
      return res.status(400).json({ ok: false, code: 'INVALID_STATUS_TRANSITION', error: 'تنها تغییر مجاز، آزادسازی رزرو است.' });
    }
    const ctx = req.staffAuth!;
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    if (reason.length < 3) {
      return res.status(400).json({ ok: false, code: 'RESERVATION_RELEASE_REASON_REQUIRED', error: 'برای آزادسازی رزرو، علت حداقل سه نویسه‌ای لازم است.' });
    }
    const db = crmRepo.read();
    const allowedContactIds = new Set(
      filterRecordsByDataScope(ctx, db.contacts, db)
        .filter(contact => !contact.isArchived)
        .map(contact => String(contact.id))
    );
    const visibleOrderIds = new Set(filterRecordsByDataScope(ctx, db.orders, db).map(order => String(order.id)));
    try {
      const row = await transaction(async client => {
        const reservation = await client.query(
          "SELECT contact_id,order_id FROM crm.inventory_reservations WHERE id=$1 AND source_binding=$2 AND status='active' LIMIT 1",
          [String(req.params.id), CRM_NATIVE_INVENTORY_BINDING]
        );
        if (!reservation.rows[0] || !allowedContactIds.has(String(reservation.rows[0].contact_id || '')) || !visibleOrderIds.has(String(reservation.rows[0].order_id || ''))) {
          throw new InventoryReservationError('RESERVATION_NOT_ACTIVE', 'رزرو فعال پیدا نشد.', 404);
        }
        return releaseReservation(client, String(req.params.id), {
          userId: ctx.user.id,
          reason,
        });
      });
      res.json({ ok: true, data: row });
    } catch (error) {
      sendError(res, error);
    }
  });

  // Canonical warehouse holds are committed against the read-only Sepidar stock projection.
  // They are not written to the native adjustment ledger and are deducted exactly once by
  // readOfficialInventory; all reservations expire after 24 hours.
  router.get('/api/crm/inventory/official-commitments', requireStaffAuth, requirePermission('supply', 'view'), async (req,res)=>{
    res.set('Cache-Control','no-store');
    if(!requireDatabase(res))return;
    try{
      const ctx=req.staffAuth!,db=crmRepo.read();
      const allowedContacts=new Set(filterRecordsByDataScope(ctx,db.contacts,db).filter(contact=>!contact.isArchived).map(contact=>String(contact.id)));
      const allowedOrders=new Set(filterRecordsByDataScope(ctx,db.orders,db).map(order=>String(order.id)));
      const data=await transaction(async client=>{
        const config=await client.query('SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
        if(!config.rows.length)return [];
        const result=await client.query(`
          SELECT id,reservation_code,origin_type,origin_id,contact_id,item_ref,warehouse_ref,
                 fiscal_year_ref,tracing_ref,unit_title,quantity::text AS quantity,
                 CASE WHEN status='active' AND expires_at<=now() THEN 'expired' ELSE status END AS status,expires_at,
                 created_by_name,created_at,released_at,release_reason,
                 linked_document_resource,linked_document_external_id
            FROM crm.official_stock_commitments
           WHERE source_binding=$1
           ORDER BY created_at DESC,id
           LIMIT 500
        `,[config.rows[0].source_binding]);
        return result.rows.filter((row:any)=>
          (row.contact_id&&allowedContacts.has(String(row.contact_id))) &&
          (row.origin_type!=='warehouse_hold'||allowedOrders.has(String(row.origin_id)))
        );
      });
      return res.json({ok:true,data});
    }catch{return res.status(503).json({ok:false,code:'OFFICIAL_COMMITMENTS_UNAVAILABLE'});}
  });

  router.post('/api/crm/inventory/official-commitments', requireStaffAuth, requirePermission('supply', 'create'), async (req,res)=>{
    res.set('Cache-Control','no-store');
    if(!requireDatabase(res))return;
    const ctx=req.staffAuth!,db=crmRepo.read(),body=req.body||{};
    const orderId=typeof body.order_id==='string'?body.order_id:'';
    const reservationCode=typeof body.reservation_code==='string'?body.reservation_code.trim():'';
    const lines=Array.isArray(body.lines)?body.lines:[];
    if(!orderId||!/^[A-Za-z0-9._-]{1,80}$/.test(reservationCode)||!lines.length||lines.length>200){
      return res.status(400).json({ok:false,code:'OFFICIAL_COMMITMENT_INPUT_INVALID',error:'سفارش، کد رزرو و اقلام معتبر الزامی است.'});
    }
    const visibleOrders=new Set(filterRecordsByDataScope(ctx,db.orders,db).map(order=>String(order.id)));
    const order=db.orders.find(item=>String(item.id)===orderId&&visibleOrders.has(String(item.id)));
    if(!order)return res.status(404).json({ok:false,code:'INVENTORY_ORDER_NOT_FOUND'});
    if(!['confirmed','in_progress'].includes(order.status)||!order.contactId)return res.status(409).json({ok:false,code:'INVENTORY_ORDER_NOT_RESERVABLE',error:'فقط سفارش تأییدشده با مشتری فعال قابل رزرو است.'});
    const contact=db.contacts.find(item=>String(item.id)===String(order.contactId));
    if(!contact||contact.isArchived||filterRecordsByDataScope(ctx,[contact],db).length===0)return res.status(404).json({ok:false,code:'INVENTORY_CUSTOMER_NOT_FOUND'});
    const normalized=lines.map((line:any)=>({
      itemRef:String(line?.item_ref??''),warehouseRef:String(line?.warehouse_ref??''),
      fiscalYearRef:String(line?.fiscal_year_ref??''),tracingRef:line?.tracing_ref?String(line.tracing_ref):'',
      unitTitle:String(line?.unit_title??''),quantity:String(line?.quantity??'')
    }));
    if(normalized.some(line=>!/^[1-9]\d{0,14}$/.test(line.itemRef)||!/^[1-9]\d{0,14}$/.test(line.warehouseRef)||
      !/^[1-9]\d{0,14}$/.test(line.fiscalYearRef)||!/^[0-9]{0,15}$/.test(line.tracingRef)||!line.unitTitle.trim()||line.unitTitle.length>80||
      !/^\d{1,12}(\.\d{1,6})?$/.test(line.quantity)||Number(line.quantity)<=0)){
      return res.status(422).json({ok:false,code:'OFFICIAL_COMMITMENT_LINE_INVALID'});
    }
    try{
      const result=await transaction(async client=>{
        const config=await client.query('SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
        if(!config.rows.length)throw new OfficialCommitmentError('OFFICIAL_STOCK_NOT_CONFIGURED','اتصال موجودی سپیدار فعال نیست.',503);
        const binding=String(config.rows[0].source_binding);
        const itemRefs=[...new Set(normalized.map(line=>line.itemRef))];
        for(const itemRef of itemRefs)await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['official-order:'+orderId+':'+itemRef]);
        const products=await client.query(`
          SELECT external_id::text AS item_ref,code,is_active,sellable
            FROM crm.sepidyar_v1_products
           WHERE source_binding=$1 AND external_id=ANY($2::bigint[])
        `,[binding,itemRefs]);
        const productById=new Map(products.rows.map((row:any)=>[String(row.item_ref),row]));
        const quantityUnits=(value:unknown)=>{
          const match=String(value??'').match(/^(\d{1,12})(?:\.(\d{1,6}))?$/);
          if(!match)return null;
          return BigInt(match[1])*1000000n+BigInt((match[2]||'').padEnd(6,'0'));
        };
        const skuDemand=new Map<string,bigint>();
        for(const line of normalized){
          const product=productById.get(line.itemRef);
          if(!product||product.is_active!==true||product.sellable!==true)throw new OfficialCommitmentError('OFFICIAL_ITEM_NOT_SELLABLE','کالا در مرجع فعال و قابل فروش سپیدار تأیید نشد.',409);
          const orderLines=order.items.filter(item=>String(item.sku)===String(product.code));
          if(!orderLines.length)throw new OfficialCommitmentError('OFFICIAL_ITEM_NOT_IN_ORDER','کالای انتخاب‌شده با کد کالا در سفارش تطبیق ندارد.',409);
          const amount=quantityUnits(line.quantity);
          if(amount===null)throw new OfficialCommitmentError('INVALID_QUANTITY','مقدار رزرو معتبر نیست.',422);
          skuDemand.set(line.itemRef,(skuDemand.get(line.itemRef)||0n)+amount);
        }
        for(const [itemRef,requested] of skuDemand){
          const product=productById.get(itemRef);
          const orderLines=order.items.filter(item=>String(item.sku)===String(product.code));
          const orderedValues=orderLines.map(item=>quantityUnits(item.quantity));
          const suppliedValues=orderLines.map(item=>quantityUnits(item.suppliedQuantity||0));
          if(!orderLines.length||orderedValues.some(value=>value===null)||suppliedValues.some(value=>value===null)){
            throw new OfficialCommitmentError('ORDER_LINE_INVALID','مقدار قلم سفارش قابل راستی‌آزمایی نیست.',409);
          }
          const ordered=orderedValues.reduce((sum,value)=>sum+(value||0n),0n);
          const supplied=suppliedValues.reduce((sum,value)=>sum+(value||0n),0n);
          await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['official-order:'+orderId+':'+itemRef]);
          const held=await client.query(`
            SELECT COALESCE(SUM(quantity),0)::text AS quantity
              FROM crm.official_stock_commitments
             WHERE source_binding=$1 AND origin_type='warehouse_hold' AND origin_id=$2
               AND item_ref=$3 AND status='active' AND expires_at>now()
          `,[binding,orderId,itemRef]);
          const alreadyHeld=quantityUnits(held.rows[0]?.quantity||0);
          if(alreadyHeld===null||ordered<=supplied||requested>ordered-supplied-alreadyHeld){
            throw new OfficialCommitmentError('ORDER_LINE_QUANTITY_EXCEEDED','مقدار رزرو از مانده تأمین‌نشده همان قلم سفارش بیشتر است.',409);
          }
        }
        const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString();
        return createOfficialStockCommitment(client,{
          binding,reservationCode,originType:'warehouse_hold',originId:orderId,contactId:String(order.contactId),
          expiresAt,createdByUserId:ctx.user.id,createdByName:ctx.user.fullName,lines:normalized
        });
      });
      return res.status(201).json({ok:true,data:result,expiresInHours:24});
    }catch(error){
      if(error instanceof OfficialCommitmentError)return res.status(error.status).json({ok:false,code:error.code,error:error.message});
      return res.status(503).json({ok:false,code:'OFFICIAL_COMMITMENT_CREATE_FAILED'});
    }
  });

  router.patch('/api/crm/inventory/official-commitments/:id/release', requireStaffAuth, requirePermission('supply', 'edit'), async (req,res)=>{
    res.set('Cache-Control','no-store');
    if(!requireDatabase(res))return;
    const ctx=req.staffAuth!,reason=typeof req.body?.reason==='string'?req.body.reason.trim().slice(0,500):'';
    if(reason.length<3)return res.status(400).json({ok:false,code:'OFFICIAL_COMMITMENT_RELEASE_REASON_REQUIRED'});
    const db=crmRepo.read();
    const allowedContacts=new Set(filterRecordsByDataScope(ctx,db.contacts,db).filter(contact=>!contact.isArchived).map(contact=>String(contact.id)));
    const allowedOrders=new Set(filterRecordsByDataScope(ctx,db.orders,db).map(order=>String(order.id)));
    try{
      const row=await transaction(async client=>{
        const config=await client.query('SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true');
        if(!config.rows.length)throw new OfficialCommitmentError('OFFICIAL_STOCK_NOT_CONFIGURED','اتصال موجودی سپیدار فعال نیست.',503);
        const binding=String(config.rows[0].source_binding);
        const found=await client.query(`
          SELECT contact_id,origin_type,origin_id FROM crm.official_stock_commitments
           WHERE id=$1 AND source_binding=$2 AND status='active' AND expires_at>now() FOR UPDATE
        `,[String(req.params.id),binding]);
        const record=found.rows[0];
        if(!record||record.origin_type!=='warehouse_hold'||!record.contact_id||!allowedContacts.has(String(record.contact_id))||
          !allowedOrders.has(String(record.origin_id))){
          throw new OfficialCommitmentError('COMMITMENT_NOT_ACTIVE','رزرو فعال در محدوده دسترسی شما پیدا نشد.',404);
        }
        return releaseOfficialStockCommitment(client,{binding,id:String(req.params.id),actorUserId:ctx.user.id,reason});
      });
      return res.json({ok:true,data:row});
    }catch(error){
      if(error instanceof OfficialCommitmentError)return res.status(error.status).json({ok:false,code:error.code,error:error.message});
      return res.status(503).json({ok:false,code:'OFFICIAL_COMMITMENT_RELEASE_FAILED'});
    }
  });


  // A reviewer explicitly links an active warehouse hold to the exact synced Sepidar invoice.
  // The source remains read-only; the stable invoice external ID is stored on the CRM commitment.
  router.post('/api/crm/inventory/official-commitments/:id/link-invoice', requireStaffAuth, requirePermission('supply', 'edit'), async (req,res)=>{
    res.set('Cache-Control','no-store');
    if(!requireDatabase(res))return;
    const ctx=req.staffAuth!,body=req.body||{};
    const invoiceExternalId=String(body.invoice_external_id||'');
    const reason=typeof body.reason==='string'?body.reason.trim():'';
    if(!/^\d{1,15}$/.test(invoiceExternalId))return res.status(422).json({ok:false,code:'INVOICE_ID_INVALID'});
    if(reason.length<5||reason.length>500)return res.status(422).json({ok:false,code:'INVOICE_LINK_REASON_REQUIRED'});
    const db=crmRepo.read();
    const allowedContacts=new Set(filterRecordsByDataScope(ctx,db.contacts,db).filter(contact=>!contact.isArchived).map(contact=>String(contact.id)));
    const allowedOrders=new Set(filterRecordsByDataScope(ctx,db.orders,db).map(order=>String(order.id)));
    try{
      const data=await transaction(async client=>{
        const config=await client.query("SELECT source_binding FROM crm.sepidyar_v1_sync_config WHERE id=1 AND enabled=true");
        const binding=String(config.rows[0]?.source_binding||'');
        if(!/^[a-f0-9]{64}$/i.test(binding))throw new OfficialCommitmentError('OFFICIAL_STOCK_NOT_CONFIGURED','اتصال فعال سپیدار پیدا نشد.',503);
        const row=await client.query("SELECT contact_id,origin_type,origin_id FROM crm.official_stock_commitments WHERE id=$1 AND source_binding=$2",[String(req.params.id),binding]);
        const hold=row.rows[0];
        if(!hold||hold.origin_type!=='warehouse_hold'||!hold.contact_id||!allowedContacts.has(String(hold.contact_id))||!allowedOrders.has(String(hold.origin_id)))
          throw new OfficialCommitmentError('COMMITMENT_NOT_FOUND','رزرو در محدوده دسترسی شما پیدا نشد.',404);
        return linkOfficialStockCommitmentToInvoice(client,{binding,id:String(req.params.id),invoiceExternalId,actorUserId:ctx.user.id,reason});
      });
      return res.json({ok:true,data});
    }catch(error){
      if(error instanceof OfficialCommitmentError)return res.status(error.status).json({ok:false,code:error.code,error:error.message});
      return res.status(503).json({ok:false,code:'OFFICIAL_COMMITMENT_INVOICE_LINK_FAILED'});
    }
  });
  return router;
}
