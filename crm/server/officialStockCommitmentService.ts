import {createHash} from 'node:crypto';
import type {SqlClient} from '../../server/db/connection.ts';
import {readOfficialInventory} from './officialQuotationStock.ts';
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
export async function releaseOfficialStockCommitment(client:SqlClient,input:{binding:string;id:string;actorUserId?:string|null;reason:string;status?:'released'|'fulfilled';linkedDocumentResource?:'quotations'|'invoices'|null;linkedDocumentExternalId?:string|null}){
 const found=await client.query("SELECT id,item_ref,warehouse_ref,fiscal_year_ref,tracing_ref,unit_title FROM crm.official_stock_commitments WHERE id=$1 AND source_binding=$2 AND status='active'",[input.id,input.binding]);
 if(!found.rows[0])throw new OfficialCommitmentError('COMMITMENT_NOT_ACTIVE','رزرو فعال پیدا نشد.',404);
 const row=found.rows[0],k=key({itemRef:String(row.item_ref),warehouseRef:String(row.warehouse_ref),fiscalYearRef:String(row.fiscal_year_ref),tracingRef:String(row.tracing_ref||''),unitTitle:String(row.unit_title)});
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['official-stock:'+input.binding+':'+k]);
 const result=await client.query("UPDATE crm.official_stock_commitments SET status=$3,released_at=now(),released_by_user_id=$4,release_reason=$5,linked_document_resource=$6,linked_document_external_id=$7 WHERE id=$1 AND source_binding=$2 AND status='active' RETURNING id,status,released_at",[input.id,input.binding,input.status||'released',input.actorUserId||null,input.reason,input.linkedDocumentResource||null,input.linkedDocumentExternalId||null]);
 if(result.rowCount!==1)throw new OfficialCommitmentError('COMMITMENT_NOT_ACTIVE','رزرو هم‌زمان تغییر کرده است؛ صفحه را تازه‌سازی کنید.',409);
 return result.rows[0];
}