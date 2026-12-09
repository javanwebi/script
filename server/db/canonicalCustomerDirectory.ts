/**
 * Canonical website customer directory shared by the existing admin API and
 * the upcoming unified CRM bridge. Keep identity and commercial fields owned
 * by the website tables; never treat staff profiles as customer accounts.
 */
export const canonicalCustomerDirectorySql = [
  "select 'crm:' || c.id as id, 'crm' as source, c.id as crm_id, c.auth_user_id as user_id,",
  "coalesce(nullif(u.full_name,''),c.name) as name, coalesce(nullif(u.company_name,''),c.company) as company,",
  "coalesce(nullif(u.phone,''),c.phone) as phone, coalesce(nullif(u.email,''),c.email) as email,",
  "coalesce(nullif(u.city,''),c.city) as city, coalesce(nullif(u.province,''),c.province) as province,",
  "coalesce(u.approved_b2b,c.approved_b2b,false) as approved_b2b,",
  "coalesce(u.grade_code,c.grade_code) as grade_code,",
  "coalesce(u.assigned_price_list_id,c.assigned_price_list_id) as assigned_price_list_id,",
  "case when u.id is null then c.credit_limit else u.credit_limit end as credit_limit,",
  "case when u.id is null then c.used_credit else u.credit_used end as credit_used,",
  "u.current_debt, c.notes, c.approval_status, u.username, u.last_login_at,",
  "coalesce(u.created_at,c.created_at) as created_at,",
  "case when u.id is null then false else true end as has_login",
  "from public.crm_customers c left join public.user_profiles u on u.id=c.auth_user_id",
  "where u.id is null or u.role::text not in ('super_admin','warehouse_operator','sales_manager')",
  "union all",
  "select 'profile:' || u.id as id, 'profile' as source, null::text as crm_id, u.id as user_id,",
  "u.full_name as name, u.company_name as company, u.phone, u.email, u.city, u.province,",
  "coalesce(u.approved_b2b,false) as approved_b2b, u.grade_code, u.assigned_price_list_id, u.credit_limit,",
  "u.credit_used, u.current_debt, null::text as notes,",
  "case when u.approved_b2b then 'approved' else 'pending' end as approval_status,",
  "u.username,u.last_login_at,u.created_at,true as has_login",
  "from public.user_profiles u",
  "where u.role::text not in ('super_admin','warehouse_operator','sales_manager')",
  "and not exists (select 1 from public.crm_customers c where c.auth_user_id=u.id)"
].join(' ');

/**
 * Read-only reconciliation. Call only when the private CRM schema exists.
 * Counts, not customer data, are returned. This does not create links, approve
 * accounts or assign price lists. A stale/suspended link is not a verified link.
 */
export const canonicalCustomerLinkReconciliationSql = `
WITH canonical AS (${canonicalCustomerDirectorySql}), valid_links AS (
  SELECT l.contact_id,l.website_customer_key
  FROM crm.website_customer_links l
  JOIN canonical c ON c.id=l.website_customer_key
  JOIN crm.contacts x ON x.id=l.contact_id
  WHERE x.source_system='sanatpish' AND x.external_id=c.id
    AND (x.portal_account_portal_user_id IS NULL OR x.portal_account_portal_user_id=c.user_id::text)
    AND (SELECT count(*) FROM crm.contacts d WHERE d.source_system='sanatpish' AND d.external_id=c.id)=1
)
SELECT
  (SELECT count(*)::int FROM canonical) AS canonical_customers,
  (SELECT count(*)::int FROM canonical c
   JOIN crm.website_customer_links l ON l.website_customer_key = c.id
   JOIN valid_links v ON v.contact_id=l.contact_id
   WHERE l.link_status = 'verified') AS verified_links,
  (SELECT count(*)::int FROM canonical c
   WHERE NOT EXISTS (SELECT 1 FROM crm.website_customer_links l
                     WHERE l.website_customer_key = c.id)) AS unlinked_customers,
  (SELECT count(*)::int FROM crm.website_customer_links l
   WHERE l.link_status <> 'verified') AS nonverified_links,
  (SELECT count(*)::int FROM crm.website_customer_links l
   WHERE NOT EXISTS (SELECT 1 FROM valid_links v
                     WHERE v.contact_id=l.contact_id)) AS stale_links,
  (SELECT count(*)::int FROM crm.contacts c
   WHERE c.source_system = 'sanatpish'
   AND NOT EXISTS (SELECT 1 FROM crm.website_customer_links l
                   WHERE l.contact_id = c.id)) AS unlinked_website_contacts
`;
