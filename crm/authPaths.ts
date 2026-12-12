// Keep the operational CRM session endpoints under the CRM-owned proxy prefix.
export const crmAuthBase = (preview: boolean) => preview ? '/api/crm-preview/auth' : '/api/crm/auth';
