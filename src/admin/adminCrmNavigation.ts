export const CRM_WORKSPACE_PATH = '/crm/';

const legacyPaths = new Set(['guest-quotes', 'inquiries', 'orders', 'crm', 'customers', 'grading', 'credit']);
const legacyTabs = new Set(['guest_quotes', 'pricing_inquiries', 'inquiries', 'orders', 'crm', 'customers', 'customer_grading']);

export function isLegacySalesAdminPath(pathname: string): boolean {
  const match = /^\/admin\/([^/]+)(?:\/|$)/.exec(pathname);
  return Boolean(match && legacyPaths.has(match[1]));
}

export function isLegacySalesAdminTab(tab: string): boolean {
  return legacyTabs.has(tab);
}

/** The website's retired agency workspace and ranking never mount. */
export function isRetiredAgencyAdminPath(pathname: string): boolean {
  return /^\/admin\/(?:agencies|demo-agencies|reports\/top-agencies)(?:\/|$)/i.test(pathname);
}
