type WebsiteContact = {
  id: string;
  sourceSystem?: string | null;
  externalId?: string | null;
  portalAccount?: { portalUserId?: string | null } | null;
};

export function resolveWebsiteInquiryOwner<T extends WebsiteContact>(
  contacts: readonly T[], customerId: unknown,
): T | undefined {
  const exactId = typeof customerId === 'string' ? customerId.trim() : '';
  if (!exactId) return undefined;
  const matches = contacts.filter(contact =>
    (contact.sourceSystem === 'sanatpish' && contact.externalId === exactId) ||
    contact.portalAccount?.portalUserId === exactId);
  return matches.length === 1 ? matches[0] : undefined;
}

export function linkPreviouslyUnassignedWebsiteInquiry(
  inquiry: { contactId?: string; updatedAt: string },
  owner: WebsiteContact | undefined, now: string,
): boolean {
  if (inquiry.contactId || !owner) return false;
  inquiry.contactId = owner.id;
  inquiry.updatedAt = now;
  return true;
}
