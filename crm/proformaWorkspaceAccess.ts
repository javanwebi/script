import type { EffectiveAuthInfo } from './src/types.ts';

type AccessContext = Pick<EffectiveAuthInfo, 'isSuperAdmin' | 'permissions'>;

export function getProformaWorkspaceAccess(auth?: AccessContext | null) {
  const admin = auth?.isSuperAdmin === true;
  const docs = admin || auth?.permissions?.proformas?.includes('view') === true;
  return {
    requests: docs || auth?.permissions?.inquiries?.includes('view') === true,
    docs,
    invoices: admin || auth?.permissions?.finance?.includes('view_financials') === true,
    publish: docs && (admin || auth?.permissions?.proformas?.includes('approve') === true),
  };
}

type WebsiteRequest = { sourceSystem?: string; externalId?: string; contactId?: string };
type LinkedContact = { id: string; accountingCode?: string };
type RelatedDocument = { relatedInquiryReference?: string; customerCode: string };

/** Incoming requests must already have been filtered to the staff member's data scope. */
export function filterWebsiteProformaDocuments<T extends RelatedDocument>(
  documents: T[], requests: WebsiteRequest[], contacts: LinkedContact[],
): T[] {
  const accountCodes = new Map(contacts.map((contact) => [contact.id, contact.accountingCode]));
  const references = new Map<string, string | undefined>();
  for (const request of requests) {
    if (request.sourceSystem !== 'sanatpish' || !request.externalId) continue;
    if (references.has(request.externalId)) {
      references.set(request.externalId, undefined);
      continue;
    }
    references.set(request.externalId, request.contactId ? accountCodes.get(request.contactId) : undefined);
  }
  return documents.filter((document) => {
    const expected = document.relatedInquiryReference && references.get(document.relatedInquiryReference);
    return Boolean(expected && expected === document.customerCode);
  });
}
