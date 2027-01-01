export type ProformaAmountIntegrity = {
  valid: boolean;
  issue: 'AMOUNT_MISSING_OR_ZERO'|'CURRENCY_UNVERIFIED'|'LINES_MISSING_OR_INVALID'|'LINE_TOTAL_MISMATCH'|null;
  netPrice: string|null;
  currencyRef: string|null;
  currencyTitle: string|null;
  itemCount: number;
  itemNetTotal: string;
};

/** Read-only, fail-closed check. A proforma is publishable only when its official net
 * total is positive, currency is resolved, every item is valid, and item net totals
 * exactly equal the official header net total. */
export async function readProformaAmountIntegrity(client:{query(sql:string,values?:unknown[]):Promise<{rows:Record<string,unknown>[]}>},binding:string,externalId:string):Promise<ProformaAmountIntegrity>{
  const result=await client.query(`
    SELECT d.net_price::text AS net_price,d.currency_ref::text AS currency_ref,currency.title AS currency_title,
           COUNT(i.external_id)::int AS item_count,
           COUNT(i.external_id) FILTER(WHERE i.item_ref IS NULL OR i.quantity IS NULL OR i.quantity<=0 OR i.net_price IS NULL)::int AS invalid_item_count,
           COALESCE(SUM(i.net_price),0)::text AS item_net_total,
           (COALESCE(SUM(i.net_price),0)=d.net_price) AS line_total_matches
      FROM crm.sepidyar_v1_sales_documents d
      LEFT JOIN crm.sepidyar_v1_reference_records currency
        ON currency.source_binding=d.source_binding AND currency.resource='currencies'
       AND currency.external_id=d.currency_ref
      LEFT JOIN crm.sepidyar_v1_sales_document_items i
        ON i.source_binding=d.source_binding AND i.resource='quotations'
       AND i.document_external_id=d.external_id
     WHERE d.source_binding=$1 AND d.resource='quotations' AND d.external_id=$2
     GROUP BY d.external_id,d.net_price,d.currency_ref,currency.title
  `,[binding,externalId]);
  const row=result.rows[0];
  if(!row)return {valid:false,issue:'AMOUNT_MISSING_OR_ZERO',netPrice:null,currencyRef:null,currencyTitle:null,itemCount:0,itemNetTotal:'0'};
  const netPrice=row.net_price===null||row.net_price===undefined?null:String(row.net_price);
  const currencyRef=row.currency_ref===null||row.currency_ref===undefined?null:String(row.currency_ref);
  const currencyTitle=typeof row.currency_title==='string'&&row.currency_title.trim()?row.currency_title:null;
  const itemCount=Number(row.item_count||0);
  const itemNetTotal=String(row.item_net_total??'0');
  const positive=netPrice!==null&&Number.isFinite(Number(netPrice))&&Number(netPrice)>0;
  let issue:ProformaAmountIntegrity['issue']=null;
  if(!positive)issue='AMOUNT_MISSING_OR_ZERO';
  else if(!currencyRef||!currencyTitle)issue='CURRENCY_UNVERIFIED';
  else if(itemCount===0||Number(row.invalid_item_count||0)>0)issue='LINES_MISSING_OR_INVALID';
  else if(row.line_total_matches!==true)issue='LINE_TOTAL_MISMATCH';
  return {valid:issue===null,issue,netPrice,currencyRef,currencyTitle,itemCount,itemNetTotal};
}
