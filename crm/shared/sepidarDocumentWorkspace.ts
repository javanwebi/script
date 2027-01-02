import { inquiryChannelGroup } from "./inquiryChannels.ts";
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

// Accounting staff copy this exact reference from a CRM inquiry into the
// Sepidyar quotation note. It is read back from the existing GET sync; never
// guess the originating request from a customer's name, date or amount.
export type DocumentInquiryOrigin = {
  inquiryId: string;
  inquiryCode: string;
  channelGroup: 'website' | 'direct' | 'other';
  referenceType?: 'website_proforma';
};
type OriginInquiry = { id: string; code: string; contactId?: string; channel?: string };
type WebsiteIntake = { id: string; source?: string; contactId?: string; externalInquiryId?: string; externalId?: string; proformaSerial?: number };
export function documentInquiryMarker(id: unknown, type: 'inquiry' | 'website_proforma' = 'inquiry'): string | null {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id)
    ? '[CRM-' + (type==='website_proforma'?'PF':'REQ') + ':' + id + ']' : null;
}
export function createDocumentOriginResolver(inquiries: readonly OriginInquiry[], websiteIntakes: readonly WebsiteIntake[] = []) {
  const index = new Map<string, { contactId?:string; origin:DocumentInquiryOrigin } | null>();
  const add=(key:string,contactId:string|undefined,origin:DocumentInquiryOrigin)=>index.set(key,index.has(key)?null:{contactId,origin});
  for (const row of inquiries) {
    if (!documentInquiryMarker(row.id) || !row.code) continue;
    add('REQ:'+row.id,row.contactId,{inquiryId:row.id,inquiryCode:row.code,channelGroup:inquiryChannelGroup(row.channel)});
  }
  // The website's intake is also represented as a website proforma in the CRM.
  // Use its actual record ID, not the UI's synthetic website:... inbox row ID.
  for(const row of websiteIntakes) {
    if(row.source!=='website_sanatpish'||!documentInquiryMarker(row.id,'website_proforma'))continue;
    const code=row.externalInquiryId||row.externalId||(row.proformaSerial!=null?'PF-'+row.proformaSerial:'');
    if(!code)continue;
    add('PF:'+row.id,row.contactId,{inquiryId:row.id,inquiryCode:code,channelGroup:'website',referenceType:'website_proforma'});
  }
  return (contactId: unknown, ...notes: unknown[]): DocumentInquiryOrigin | null => {
    if (typeof contactId !== 'string' || !contactId) return null;
    const ids = new Set<string>();
    for (const note of notes) {
      if (typeof note !== 'string') continue;
      for (const match of note.matchAll(/\[CRM-(REQ|PF):([A-Za-z0-9_-]{1,128})\]/g)) ids.add(match[1]+':'+match[2]);
    }
    if (ids.size !== 1) return null;
    const row = index.get([...ids][0]);
    if (!row || row.contactId !== contactId) return null;
    return row.origin;
  };
}
export function documentOriginLabel(origin: DocumentInquiryOrigin | null | undefined): string {
  if (!origin) return 'منشأ درخواست مشخص نشده';
  const channel = origin.channelGroup === 'website' ? 'درخواست سایت'
    : origin.channelGroup === 'direct' ? 'فروش حضوری و تلفنی' : 'سایر کانال‌ها';
  return channel + ' · ' + origin.inquiryCode;
}


export const SEPIDAR_CUSTOMER_DECISION_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The customer may decide until the earlier of the source expiry or 24h after publication. */
export function sepidarProformaDecisionDeadline(sentAt: unknown, sourceExpiration: unknown): string | null {
  const sent = sentAt instanceof Date ? sentAt.getTime() : Date.parse(String(sentAt ?? ''));
  if (!Number.isFinite(sent)) return null;
  const internalDeadline = sent + SEPIDAR_CUSTOMER_DECISION_WINDOW_MS;
  const rawSourceExpiration=String(sourceExpiration??'').trim();
  const isoDate=sourceExpiration instanceof Date || /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(rawSourceExpiration);
  const sourceYear=Number(rawSourceExpiration.slice(0,4));
  const sourceDeadline = sourceExpiration instanceof Date
    ? sourceExpiration.getTime()
    : isoDate && sourceYear>=1900 && sourceYear<=2200 ? Date.parse(rawSourceExpiration) : Number.NaN;
  if(rawSourceExpiration && !Number.isFinite(sourceDeadline)) return null;
  const deadline = Number.isFinite(sourceDeadline) ? Math.min(internalDeadline, sourceDeadline) : internalDeadline;
  return Number.isFinite(deadline) ? new Date(deadline).toISOString() : null;
}

export function isSepidarProformaDecisionExpired(
  sentAt: unknown,
  sourceExpiration: unknown,
  now: number = Date.now(),
): boolean {
  const deadline = sepidarProformaDecisionDeadline(sentAt, sourceExpiration);
  return !deadline || Date.parse(deadline) <= now;
}
