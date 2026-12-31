// Explicit source identity wins over imported identities. Ambiguity fails closed.
export type SourceLink={contact_id:string;party:string};
export type ImportedContact={contact_id:string;external_id?:string|null};
export function resolveDocumentPartyMap(binding:string,links:SourceLink[],imported:ImportedContact[],visibleIds?:readonly string[]){
 const visible=visibleIds?new Set(visibleIds):null;
 const byParty=new Map<string,Set<string>>(), contactLinks=new Map<string,Set<string>>();
 for(const l of links){if(!/^\d{1,10}$/.test(l.party))continue;const p=byParty.get(l.party)||new Set<string>();p.add(l.contact_id);byParty.set(l.party,p);const c=contactLinks.get(l.contact_id)||new Set<string>();c.add(l.party);contactLinks.set(l.contact_id,c);}
 const native=new Map<string,Set<string>>(),prefix='sepidyar:'+binding+':';
 for(const c of imported){if(contactLinks.has(c.contact_id)||!c.external_id?.startsWith(prefix))continue;const party=c.external_id.slice(prefix.length);if(!/^\d{1,10}$/.test(party)||byParty.has(party))continue;const v=native.get(party)||new Set<string>();v.add(c.contact_id);native.set(party,v);}
 const result=new Map<string,string>();
 for(const [party,ids] of [...byParty,...native]){if(ids.size!==1)continue;const id=[...ids][0];if((contactLinks.get(id)?.size||0)>1||visible&&!visible.has(id))continue;result.set(party,id);}
 return result;
}
export function normalizeDocumentSearch(value:unknown){
 return typeof value==='string'?value.trim().slice(0,120).replace(/[۰-۹٠-٩]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.includes(d)?'۰۱۲۳۴۵۶۷۸۹'.indexOf(d):'٠١٢٣٤٥٦٧٨٩'.indexOf(d))):'';
}
export const ACTIONABLE_QUEUE_STATUSES=['unmatched','needs_review','ready_to_send','revision_requested'] as const;
export function documentConversionLabel(row:{resource:string;linked_invoice_count?:number|null;invoice_resource_selected?:boolean;delivery_status?:string|null;closed?:boolean|null}){
 if(row.resource!=='quotations')return null;
 if(!row.invoice_resource_selected)return 'داده فاکتورها کامل نیست';
 if(Number(row.linked_invoice_count)>0)return 'فاکتور مرتبط ثبت شده';
 return 'فاکتور مرتبط یافت نشد';
}
