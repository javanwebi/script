import {projectOfficialInventory} from '../shared/officialQuotationStock.ts';
type Client={query(sql:string,values?:unknown[]):Promise<{rows:any[]}>};
/** Single statement snapshot: all clients see the same priority ordering, and
 * a source sync never changes the stock ledger in this projection. */
export async function readOfficialInventory(client:Client,binding:string){
 const result=await client.query(`
  SELECT
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('resource',d.resource,'external_id',d.external_id::text,'customer_party_ref',d.customer_party_ref::text,'quotation_ref',d.quotation_ref::text,'fiscal_year_ref',d.fiscal_year_ref::text,'document_date',d.document_date,'creation_date',d.creation_date,'last_modification_date',d.last_modification_date,'expiration_date',d.expiration_date,'closed',d.closed,'delivery_status',q.status)), '[]'::jsonb)
     FROM crm.sepidyar_v1_sales_documents d LEFT JOIN crm.sepidyar_v1_proforma_delivery q ON d.resource='quotations' AND q.source_binding=d.source_binding AND q.external_document_id=d.external_id
     WHERE d.source_binding=$1 AND d.resource IN ('quotations','invoices') AND d.removed_from_source_at IS NULL) AS documents,
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('resource',i.resource,'document_external_id',i.document_external_id::text,'external_id',i.external_id::text,'item_ref',i.item_ref::text,'stock_ref',i.stock_ref::text,'tracing_ref',i.tracing_ref::text,'quantity',i.quantity::text,'unit_title',i.unit_title,'item_code',i.item_code,'quotation_item_ref',i.quotation_item_ref::text)), '[]'::jsonb)
     FROM crm.sepidyar_v1_sales_document_items i JOIN crm.sepidyar_v1_sales_documents d ON d.source_binding=i.source_binding AND d.resource=i.resource AND d.external_id=i.document_external_id AND d.removed_from_source_at IS NULL
     WHERE i.source_binding=$1 AND i.resource IN ('quotations','invoices')) AS lines,
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('item_ref',b.item_ref::text,'warehouse_ref',b.warehouse_ref::text,'tracing_ref',b.tracing_ref::text,'fiscal_year_ref',b.fiscal_year_ref::text,'unit_title',b.unit_title,'quantity',b.quantity::text,'item_code',b.item_code,'item_title',b.item_title,'stock_title',b.stock_title,'fiscal_year_title',b.fiscal_year_title)), '[]'::jsonb)
     FROM crm.sepidyar_v1_stock_balances b WHERE b.source_binding=$1 AND b.generation=c.generation) AS balances,
    (SELECT min(b.read_at) FROM crm.sepidyar_v1_stock_balances b WHERE b.source_binding=$1 AND b.generation=c.generation) AS stock_read_at,
    (SELECT count(*)=3 FROM crm.sepidyar_v1_sync_resource_state s
     WHERE s.source_binding=$1 AND s.generation=c.generation AND s.resource IN ('quotations','invoices','stockSummary') AND s.state='ok'
       AND s.last_success_at>=now()-interval '10 minutes') AS fresh,
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('item_ref',x.item_ref,'warehouse_ref',x.warehouse_ref,'fiscal_year_ref',x.fiscal_year_ref,'tracing_ref',x.tracing_ref,'unit_title',x.unit_title,'quantity',x.quantity::text)), '[]'::jsonb)
       FROM crm.official_stock_commitments x WHERE x.source_binding=$1 AND x.status='active' AND x.expires_at>now()) AS commitments,
    now() AS now
  FROM crm.sepidyar_v1_sync_config c WHERE c.id=1 AND c.enabled AND c.source_binding=$1
 `,[binding]);
 const r=result.rows[0];
 const projection=projectOfficialInventory({documents:r?.documents||[],lines:r?.lines||[],balances:r?.balances||[],fresh:r?.fresh===true,stockReadAt:r?.stock_read_at,now:r?new Date(r.now).getTime():Date.now()});
 const scale=1000000n;
 const units=(v:unknown)=>{const m=String(v??'').match(/^(\d{1,16})(?:\.(\d{1,6}))?$/);return m?BigInt(m[1])*scale+BigInt((m[2]||'').padEnd(6,'0')):null;};
 const format=(n:bigint)=>String(n/scale)+(n%scale?'.'+String(n%scale).padStart(6,'0').replace(/0+$/,''):'');
 const held=new Map<string,bigint>();
 for(const x of (r?.commitments||[])){const k=JSON.stringify([String(x.item_ref),String(x.warehouse_ref),String(x.fiscal_year_ref),String(x.tracing_ref||''),String(x.unit_title||'').trim()]);const q=units(x.quantity);if(q!==null)held.set(k,(held.get(k)||0n)+q);}
 projection.rows=projection.rows.map(row=>{const commitment=held.get(row.id)||0n;if(commitment===0n||row.remaining===null)return row;const free=units(row.remaining);if(free===null||free<commitment)return {...row,remaining:null,status:'unverified' as const,reserved:format((units(row.reserved)||0n)+commitment)};return {...row,remaining:format(free-commitment),reserved:format((units(row.reserved)||0n)+commitment)};});
 return {...projection,fresh:r?.fresh===true,readAt:r?.stock_read_at||null};
}

export async function readOfficialQuotationStock(client:Client,binding:string){
 return (await readOfficialInventory(client,binding)).decisions;
}
