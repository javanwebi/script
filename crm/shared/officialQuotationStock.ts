// A read-only projection of official Sepidar stock and outstanding quotations.
// Never decrement the physical ledger. Match source IDs, never names or SKU guesses.
export type SourceRow = Record<string, any>;
export type StockDecision = {status:'reserved'|'shortage'|'expired'|'converted'|'closed'|'unverified';expiresAt:string|null;items:Array<{code:string;required:string;available:string;reserved:string}>};
const SCALE=1000000n;
function qty(v:unknown):bigint|null {
  const m=String(v??'').match(/^(-?)(\d{1,16})(?:\.(\d{1,6}))?$/);
  if(!m)return null;
  return (m[1]==='-'?-1n:1n)*(BigInt(m[2])*SCALE+BigInt((m[3]||'').padEnd(6,'0')));
}
const fmt=(n:bigint)=>{const sign=n<0n?'-':'';const x=n<0n?-n:n;return sign+String(x/SCALE)+(x%SCALE?'.'+String(x%SCALE).padStart(6,'0').replace(/0+$/,''):'');};
const id=(v:unknown)=>/^\d+$/.test(String(v??''))?String(v):null;
function timestamp(v:unknown,endOfDay=false):number|null {
  const s=String(v??'').trim();
  // The vendor date-only expiry is inclusive in Tehran. Naive timestamps are
  // interpreted in the accounting office timezone, not the server timezone.
  if(!/^20\d{2}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,7})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(s))return null;
  const date=s.length===10?s+(endOfDay?'T23:59:59.999+03:30':'T00:00:00+03:30'):s.replace(' ','T')+(/(?:Z|[+-]\d{2}:\d{2})$/.test(s)?'':'+03:30');
  const t=Date.parse(date);return Number.isFinite(t)?t:null;
}
function key(r:SourceRow,year:unknown,warehouse:unknown):string|null {
  const item=id(r.item_ref), stock=id(warehouse), fiscal=id(year), unit=String(r.unit_title??'').trim();
  if(!item||!stock||!fiscal||!unit)return null;
  return JSON.stringify([item,stock,fiscal,id(r.tracing_ref)||'',unit]);
}
export type OfficialStockRow={id:string;itemRef:string;warehouseRef:string;fiscalYearRef:string;code:string;title:string;warehouse:string;fiscalYear:string;tracingRef:string;unit:string;physical:string;reserved:string;remaining:string|null;status:'verified'|'unverified'};
export function projectOfficialInventory(input:{documents:SourceRow[];lines:SourceRow[];balances:SourceRow[];fresh:boolean;stockReadAt:unknown;now:number}):{decisions:Map<string,StockDecision>;rows:OfficialStockRow[]} {
  const result=new Map<string,StockDecision>(), stock=new Map<string,bigint>(), unknownStockItems=new Set<string>();
  const blockedItems=new Set<string>();
  const originalStock=new Map<string,bigint>(), metadata=new Map<string,SourceRow>();
  let unknownDemand=false;
  const stocksAt=Date.parse(String(input.stockReadAt??''));
  const docs=new Map(input.documents.filter(d=>d.resource==='quotations').map(d=>[String(d.external_id),d]));
  const invoicesByQuote=new Map<string,SourceRow[]>();
  for(const i of input.documents.filter(d=>d.resource==='invoices')){const k=String(i.quotation_ref);const a=invoicesByQuote.get(k)||[];a.push(i);invoicesByQuote.set(k,a);}
  const linesByDoc=new Map<string,SourceRow[]>(), invoiceLines=new Map<string,SourceRow[]>();
  for(const line of input.lines) {
    const dest=line.resource==='quotations'?linesByDoc:invoiceLines, k=String(line.document_external_id);
    const rows=dest.get(k)||[];rows.push(line);dest.set(k,rows);
  }
  for(const b of input.balances) {
    const k=key(b,b.fiscal_year_ref,b.warehouse_ref), amount=qty(b.quantity);
    if(!k||amount===null){unknownStockItems.add(String(b.item_ref));continue;}
    stock.set(k,(stock.get(k)||0n)+amount);
    originalStock.set(k,stock.get(k)!);
    metadata.set(k,b);
  }
  // Unverified active lines block the affected item so a younger quote cannot
  // silently consume its stock. Exact trace/unit/warehouse matching is mandatory.
  const entries:Array<{doc:SourceRow;decision:StockDecision;at:number;lines:Array<{k:string;amount:bigint;code:string;item:string}>;unverified:boolean;repeatCustomer:boolean}>=[];
  for(const [docId,d] of docs) {
    const expiry=timestamp(d.expiration_date,true), approved=d.delivery_status==='approved';
    const decision:StockDecision={status:'unverified',expiresAt:expiry===null?null:new Date(expiry).toISOString(),items:[]};
    result.set(docId,decision);
    const lines=linesByDoc.get(docId)||[];
    const candidates=invoicesByQuote.get(docId)||[];
    const linked=candidates.filter(i=>String(i.customer_party_ref)===String(d.customer_party_ref));
    // Closed and expired quotations no longer hold stock, unless an invoice
    // for the same quote exists but its stock effect is not yet verified.
    if(!candidates.length&&d.closed===true){decision.status='closed';continue;}
    if(!candidates.length&&expiry!==null&&expiry<=input.now&&!approved){decision.status='expired';continue;}
    if(!lines.length)unknownDemand=true;
    let unverified=!input.fresh||expiry===null||!lines.length||candidates.length!==linked.length;
    const quoteLineIds=new Set(lines.map(l=>String(l.external_id)));
    if(linked.some(i=>(invoiceLines.get(String(i.external_id))||[]).some(il=>!quoteLineIds.has(String(il.quotation_item_ref)))))unverified=true;
    const at=timestamp(d.creation_date)??timestamp(d.document_date);
    if(at===null)unverified=true;
    // Returning customers with a prior official Sepidar invoice receive priority;
    // within each customer tier, valid quotations remain FIFO by source creation time.
    const repeatCustomer=at!==null&&input.documents.some(candidate=>candidate.resource==='invoices'&&String(candidate.customer_party_ref)===String(d.customer_party_ref)&&(()=>{const invoiceAt=timestamp(candidate.creation_date)??timestamp(candidate.document_date);return invoiceAt!==null&&invoiceAt<at;})());
    const grouped=new Map<string,{k:string;amount:bigint;code:string;item:string}>();
    for(const line of lines) {
      const item=String(line.item_ref), k=key(line,d.fiscal_year_ref,line.stock_ref), requested=qty(line.quantity);
      if(!k||requested===null||requested<=0n){if(!id(line.item_ref))unknownDemand=true;blockedItems.add(item);unverified=true;continue;}
      let remaining=requested;
      for(const invoice of linked) {
        const invoiceAt=timestamp(invoice.last_modification_date)??timestamp(invoice.creation_date);
        const matched=(invoiceLines.get(String(invoice.external_id))||[]).filter(il=>String(il.quotation_item_ref)===String(line.external_id));
        // A header link alone is not proof that this specific line was invoiced.
        for(const il of matched) {
          const count=qty(il.quantity), ik=key(il,invoice.fiscal_year_ref,il.stock_ref);
          if(invoiceAt===null||!Number.isFinite(stocksAt)||stocksAt<invoiceAt||count===null||count<=0n||ik!==k){
            unverified=true;blockedItems.add(item);continue;
          }
          remaining-=count;
        }
      }
      if(remaining<0n){unverified=true;blockedItems.add(item);remaining=0n;}
      if(remaining===0n)continue;
      // A closed/expired quote with an exact partial conversion releases its
      // unconverted remainder. If mapping is ambiguous, hold it for review.
      if(linked.length&&(d.closed===true||(expiry!==null&&expiry<=input.now&&!approved))){
        const allLinkedLines=linked.flatMap(i=>invoiceLines.get(String(i.external_id))||[]);
        if(allLinkedLines.some(il=>!id(il.quotation_item_ref))){unverified=true;blockedItems.add(item);}
        if(!unverified)continue;
      }
      if(!stock.has(k)||unknownStockItems.has(item)){unverified=true;blockedItems.add(item);}
      const prev=grouped.get(k);grouped.set(k,{k,amount:(prev?.amount||0n)+remaining,code:String(line.item_code||item),item});
    }
    const demand=[...grouped.values()];
    if(!demand.length&&!unverified){decision.status=linked.length?'converted':d.closed?'closed':'unverified';continue;}
    if(unverified)for(const l of demand)blockedItems.add(l.item);
    entries.push({doc:d,decision,at:at??0,lines:demand,unverified,repeatCustomer});
  }
  entries.sort((a,b)=>Number(b.repeatCustomer)-Number(a.repeatCustomer)||a.at-b.at||(BigInt(String(a.doc.external_id))<BigInt(String(b.doc.external_id))?-1:1));
  for(const e of entries) {
    let shortage=false;
    for(const l of e.lines) {
      const raw=stock.get(l.k)||0n, available=raw>0n?raw:0n, reserved=available<l.amount?available:l.amount;
      if(reserved<l.amount)shortage=true;
      stock.set(l.k,raw-reserved);
      e.decision.items.push({code:l.code,required:fmt(l.amount),available:fmt(available),reserved:fmt(reserved)});
    }
    e.decision.status=unknownDemand||e.unverified||e.lines.some(l=>blockedItems.has(l.item))?'unverified':shortage?'shortage':'reserved';
  }
  const rows:OfficialStockRow[]=[...originalStock].map(([k,physical])=>{
    const [itemRef,warehouseRef,fiscalYearRef,tracingRef,unit]=JSON.parse(k) as string[];
    const b=metadata.get(k)!;
    const free=stock.get(k)!;
    const verified=input.fresh&&!unknownDemand&&!blockedItems.has(itemRef)&&!unknownStockItems.has(itemRef)&&physical>=0n;
    return {id:k,itemRef,warehouseRef,fiscalYearRef,code:String(b.item_code||itemRef),title:String(b.item_title||''),warehouse:String(b.stock_title||warehouseRef),fiscalYear:String(b.fiscal_year_title||fiscalYearRef),tracingRef,unit,physical:fmt(physical),reserved:fmt(physical-free),remaining:verified?fmt(free>0n?free:0n):null,status:verified?'verified':'unverified'};
  });
  return {decisions:result,rows};
}
export function projectOfficialQuotationStock(input:Parameters<typeof projectOfficialInventory>[0]):Map<string,StockDecision>{
  return projectOfficialInventory(input).decisions;
}
