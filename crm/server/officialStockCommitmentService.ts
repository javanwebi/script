import {createHash} from 'node:crypto';
import type {SqlClient} from '../../server/db/connection.ts';
import {readOfficialInventory} from './officialQuotationStock.ts';
import {readDocumentPartyMap} from './sepidarDocumentIdentity.ts';
export type OfficialCommitmentLine={itemRef:string;warehouseRef:string;fiscalYearRef:string;tracingRef?:string|null;unitTitle:string;quantity:string|number};
export type OfficialCommitmentInput={binding:string;reservationCode:string;originType:'website_request'|'direct_sale'|'warehouse_hold';originId:string;contactId?:string|null;expiresAt:string;createdByUserId?:string|null;createdByName?:string|null;lines:OfficialCommitmentLine[]};
export class OfficialCommitmentError extends Error {constructor(public code:string,message:string,public status:number){super(message);}}
const SCALE=1000000n;
function amount(v:string|number,allowZero=false){const s=String(v).trim(),m=s.match(/^(\d{1,16})(?:\.(\d{1,6}))?$/);if(!m)throw new OfficialCommitmentError('INVALID_QUANTITY','مقدار رزرو باید مثبت و حداکثر با شش رقم اعشار باشد.',422);const n=BigInt(m[1])*SCALE+BigInt((m[2]||'').padEnd(6,'0'));if(n<0n||(!allowZero&&n===0n))throw new OfficialCommitmentError('INVALID_QUANTITY','مقدار رزرو باید بیشتر از صفر باشد.',422);return n;}
const key=(x:{itemRef:string;warehouseRef:string;fiscalYearRef:string;tracingRef?:string|null;unitTitle:string})=>JSON.stringify([String(x.itemRef),String(x.warehouseRef),String(x.fiscalYearRef),String(x.tracingRef||''),x.unitTitle.trim()]);
const fmt=(n:bigint)=>String(n/SCALE)+(n%SCALE?'.'+String(n%SCALE).padStart(6,'0').replace(/0+$/,''):'');
const validId=(v:string)=>/^\d{1,40}$/.test(v);
export async function createOfficialStockCommitment(client:SqlClient,input:OfficialCommitmentInput){
 if(!/^[a-f0-9]{64}$/i.test(input.binding)||!/^[A-Za-z0-9._-]{1,80}$/.test(input.reservationCode)||!input.originId?.trim()||!['website_request','direct_sale','warehouse_hold'].includes(input.originType)||!Array.isArray(input.lines)||input.lines.length===0||input.lines.length>200)throw new OfficialCommitmentError('INVALID_COMMITMENT','اطلاعات رزرو یا اقلام معتبر نیست.',422);
 const expires=Date.parse(input.expiresAt);if(!Number.isFinite(expires)||expires<=Date.now())throw new OfficialCommitmentError('INVALID_EXPIRY','زمان انقضای رزرو باید در آینده باشد.',422);
 const grouped=new Map<string,{line:OfficialCommitmentLine;quantity:bigint}>();
 for(const line of input.lines){if(!line||typeof line!=='object'||!validId(line.itemRef)||!validId(line.warehouseRef)||!validId(line.fiscalYearRef)||(line.tracingRef&&!validId(line.tracingRef))||typeof line.unitTitle!=='string'||!line.unitTitle.trim()||line.unitTitle.length>80)throw new OfficialCommitmentError('INVALID_STOCK_KEY','شناسه کالا، انبار، سال مالی، ردیابی یا واحد معتبر نیست.',422);const k=key(line),q=amount(line.quantity),old=grouped.get(k);grouped.set(k,{line,quantity:(old?.quantity||0n)+q});}
 for(const k of [...grouped.keys()].sort())await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['official-stock:'+input.binding+':'+k]);
 await client.query("UPDATE crm.official_stock_commitments SET status='expired',released_at=now(),release_reason='expired' WHERE source_binding=$1 AND status='active' AND expires_at<=now()",[input.binding]);
 const inventory=await readOfficialInventory(client,input.binding);
 if(!inventory.fresh)throw new OfficialCommitmentError('OFFICIAL_STOCK_STALE','داده موجودی سپیدار تازه و کامل نیست؛ رزرو انجام نشد.',409);
 const rows=new Map<string,(typeof inventory.rows)[number]>(inventory.rows.map(r=>[r.id,r] as const));
 for(const [k,v] of grouped){const stock=rows.get(k);if(!stock||stock.status!=='verified'||stock.remaining===null)throw new OfficialCommitmentError('OFFICIAL_STOCK_UNVERIFIED','کالا، انبار، سال مالی یا واحد با موجودی تأییدشده سپیدار تطبیق ندارد.',409);if(amount(String(stock.remaining),true)<v.quantity)throw new OfficialCommitmentError('INSUFFICIENT_OFFICIAL_STOCK','موجودی آزاد پس از تعهدهای CRM کافی نیست.',409);}
 const inserted=[];
 for(const [k,v] of grouped){const l=v.line,id='osc-'+createHash('sha256').update(input.binding+'\0'+input.reservationCode+'\0'+k).digest('hex').slice(0,28);
  const result=await client.query("INSERT INTO crm.official_stock_commitments (id,source_binding,reservation_code,origin_type,origin_id,contact_id,item_ref,warehouse_ref,fiscal_year_ref,tracing_ref,unit_title,quantity,status,expires_at,created_by_user_id,created_by_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::numeric,'active',$13,$14,$15) RETURNING id,reservation_code,item_ref,warehouse_ref,fiscal_year_ref,tracing_ref,unit_title,quantity::text,status,expires_at",[id,input.binding,input.reservationCode,input.originType,input.originId,input.contactId||null,l.itemRef,l.warehouseRef,l.fiscalYearRef,l.tracingRef||'',l.unitTitle.trim(),fmt(v.quantity),input.expiresAt,input.createdByUserId||null,input.createdByName||null]);
  inserted.push(result.rows[0]);
 }
 return inserted;
}
export async function releaseOfficialStockCommitment(client:SqlClient,input:{binding:string;id:string;actorUserId?:string|null;reason:string}){
 if(typeof input.reason!=='string'||input.reason.trim().length<3||input.reason.trim().length>500)throw new OfficialCommitmentError('RELEASE_REASON_REQUIRED','علت آزادسازی رزرو الزامی است.',422);
 const found=await client.query("SELECT id,item_ref,warehouse_ref,fiscal_year_ref,tracing_ref,unit_title FROM crm.official_stock_commitments WHERE id=$1 AND source_binding=$2 AND status='active'",[input.id,input.binding]);
 if(!found.rows[0])throw new OfficialCommitmentError('COMMITMENT_NOT_ACTIVE','رزرو فعال پیدا نشد.',404);
 const row=found.rows[0],k=key({itemRef:String(row.item_ref),warehouseRef:String(row.warehouse_ref),fiscalYearRef:String(row.fiscal_year_ref),tracingRef:String(row.tracing_ref||''),unitTitle:String(row.unit_title)});
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['official-stock:'+input.binding+':'+k]);
 const result=await client.query("UPDATE crm.official_stock_commitments SET status='released',released_at=now(),released_by_user_id=$3,release_reason=$4 WHERE id=$1 AND source_binding=$2 AND status='active' RETURNING id,status,released_at",[input.id,input.binding,input.actorUserId||null,input.reason.trim()]);
 if(result.rowCount!==1)throw new OfficialCommitmentError('COMMITMENT_NOT_ACTIVE','رزرو هم‌زمان تغییر کرده است؛ صفحه را تازه‌سازی کنید.',409);
 return result.rows[0];
}
/**
 * Fulfil a CRM hold only against an explicitly selected, already-synced Sepidar invoice.
 * The caller is the authorized human reviewer; this service verifies source identity,
 * customer ownership, exact stock key, invoice quantity, and duplicate allocation.
 * No Sepidar write is performed.
 */
export async function linkOfficialStockCommitmentToInvoice(client:SqlClient,input:{
 binding:string;id:string;invoiceExternalId:string;actorUserId?:string|null;reason:string;
}){
 const invoiceId=String(input.invoiceExternalId||'');
 if(!/^\d{1,15}$/.test(invoiceId))throw new OfficialCommitmentError('INVOICE_ID_INVALID','شناسه رسمی فاکتور معتبر نیست.',422);
 const reason=String(input.reason||'').trim();
 if(reason.length<5||reason.length>500)throw new OfficialCommitmentError('INVOICE_LINK_REASON_REQUIRED','توضیح تطبیق فاکتور با سفارش الزامی است.',422);
 const found=await client.query(`
  SELECT id,status,contact_id,item_ref,warehouse_ref,fiscal_year_ref,tracing_ref,unit_title,
         quantity::text AS quantity,expires_at,linked_document_resource,linked_document_external_id
    FROM crm.official_stock_commitments
   WHERE id=$1 AND source_binding=$2
   FOR UPDATE
 `,[input.id,input.binding]);
 const hold=found.rows[0];
 if(!hold)throw new OfficialCommitmentError('COMMITMENT_NOT_FOUND','رزرو پیدا نشد.',404);
 if(hold.linked_document_resource==='invoices'&&String(hold.linked_document_external_id)===invoiceId&&hold.status==='active'){
  return {id:hold.id,status:'active',invoiceExternalId:invoiceId,idempotent:true};
 }
 if(hold.linked_document_resource==='invoices'&&hold.linked_document_external_id)
  throw new OfficialCommitmentError('COMMITMENT_ALREADY_LINKED','این رزرو قبلاً به فاکتور دیگری متصل شده است؛ ابتدا علت و وضعیت آن را بررسی کنید.',409);
 if(hold.status!=='active'||!hold.expires_at||new Date(hold.expires_at).getTime()<=Date.now())
  throw new OfficialCommitmentError('COMMITMENT_NOT_ACTIVE','فقط رزرو فعال و معتبر قابل تطبیق با فاکتور است.',409);
 if(!hold.contact_id)throw new OfficialCommitmentError('COMMITMENT_CUSTOMER_REQUIRED','رزرو به پرونده مشتری متصل نیست.',409);
 const stockKey=key({itemRef:String(hold.item_ref),warehouseRef:String(hold.warehouse_ref),fiscalYearRef:String(hold.fiscal_year_ref),tracingRef:String(hold.tracing_ref||''),unitTitle:String(hold.unit_title)});
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['official-stock:'+input.binding+':'+stockKey]);
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['official-invoice:'+input.binding+':'+invoiceId]);
 const docs=await client.query(`
  SELECT external_id::text AS external_id,customer_party_ref::text AS customer_party_ref,
         fiscal_year_ref::text AS fiscal_year_ref,removed_from_source_at
    FROM crm.sepidyar_v1_sales_documents
   WHERE source_binding=$1 AND resource='invoices' AND external_id=$2
   FOR SHARE
 `,[input.binding,invoiceId]);
 const doc=docs.rows[0];
 if(!doc||doc.removed_from_source_at)throw new OfficialCommitmentError('OFFICIAL_INVOICE_NOT_FOUND','فاکتور در آخرین داده معتبر سپیدار پیدا نشد.',404);
 if(String(doc.fiscal_year_ref||'')!==String(hold.fiscal_year_ref))throw new OfficialCommitmentError('INVOICE_FISCAL_YEAR_MISMATCH','سال مالی فاکتور با رزرو یکسان نیست.',409);
 const partyMap=await readDocumentPartyMap(client,input.binding,[String(hold.contact_id)]);
 if(partyMap.get(String(doc.customer_party_ref))!==String(hold.contact_id))
  throw new OfficialCommitmentError('INVOICE_CUSTOMER_MISMATCH','مالکیت فاکتور با پرونده مشتری رزرو یکسان نیست.',409);
 const line=await client.query(`
  SELECT COALESCE(SUM(quantity),0)::text AS quantity
    FROM crm.sepidyar_v1_sales_document_items
   WHERE source_binding=$1 AND resource='invoices' AND document_external_id=$2
     AND item_ref=$3 AND stock_ref=$4
     AND COALESCE(tracing_ref,0)=COALESCE(NULLIF($5,'')::bigint,0)
     AND btrim(COALESCE(unit_title,''))=btrim($6)
 `,[input.binding,invoiceId,String(hold.item_ref),String(hold.warehouse_ref),String(hold.tracing_ref||''),String(hold.unit_title)]);
 const invoiceQty=amount(String(line.rows[0]?.quantity??'0'),true);
 const heldQty=amount(String(hold.quantity));
 const allocated=await client.query(`
  SELECT COALESCE(SUM(quantity),0)::text AS quantity
    FROM crm.official_stock_commitments
   WHERE source_binding=$1 AND status IN ('active','fulfilled') AND linked_document_resource='invoices'
     AND linked_document_external_id=$2 AND item_ref=$3 AND warehouse_ref=$4
     AND fiscal_year_ref=$5 AND tracing_ref=$6 AND unit_title=$7 AND id<>$8
 `,[input.binding,invoiceId,String(hold.item_ref),String(hold.warehouse_ref),String(hold.fiscal_year_ref),String(hold.tracing_ref||''),String(hold.unit_title),String(hold.id)]);
 const alreadyAllocated=amount(String(allocated.rows[0]?.quantity??'0'),true);
 if(invoiceQty===0n||alreadyAllocated+heldQty>invoiceQty)
  throw new OfficialCommitmentError('INVOICE_LINE_QUANTITY_INSUFFICIENT','قلم دقیق فاکتور برای پوشش این رزرو کافی نیست یا قبلاً به رزرو دیگری تخصیص یافته است.',409);
 const updated=await client.query(`
  UPDATE crm.official_stock_commitments
     SET release_reason=$3,linked_document_resource='invoices',linked_document_external_id=$4
   WHERE id=$1 AND source_binding=$2 AND status='active' AND expires_at>now()
   RETURNING id,status,linked_document_resource,linked_document_external_id
 `,[String(hold.id),input.binding,reason,invoiceId]);
 if(updated.rowCount!==1)throw new OfficialCommitmentError('COMMITMENT_NOT_ACTIVE','رزرو هم‌زمان تغییر کرده یا منقضی شده است.',409);
 return {...updated.rows[0],idempotent:false,holdRemainsActive:true};
}
