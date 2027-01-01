/** Sales channel is independent of request/fulfillment type. Unknown sources are never guessed. */
export type InquiryChannelGroup = 'website' | 'direct' | 'other';
export type InquiryWorkspace = 'all' | InquiryChannelGroup;
export const DIRECT_INQUIRY_CHANNELS = ['in_person', 'phone', 'messenger', 'manual', 'exhibition', 'referral', 'social'] as const;
export function isInquiryChannelGroup(value: unknown): value is InquiryChannelGroup {
  return value === 'website' || value === 'direct' || value === 'other';
}
export function inquiryChannelGroup(channel: unknown): InquiryChannelGroup {
  if (channel === 'website_sanatpish') return 'website';
  if (typeof channel === 'string' && (DIRECT_INQUIRY_CHANNELS as readonly string[]).includes(channel)) return 'direct';
  return 'other';
}
export function matchesInquiryChannelGroup(channel: unknown, group: InquiryChannelGroup): boolean {
  return inquiryChannelGroup(channel) === group;
}

/** Website-origin requests can only be created by the verified website intake adapter. */
export function isVerifiedWebsiteInquiryChannel(channel: unknown): boolean {
  return channel === 'website_sanatpish';
}
