import type { SqlClient } from '../../server/db/connection.ts';
import { canonicalCustomerDirectorySql } from './dossierCanonicalCustomerDirectory.ts';

export async function readDossierForzaSummary(client:SqlClient,contactId:string){
  const match=await client.query<{user_id:string}>(`
    SELECT c.user_id
      FROM crm.website_customer_links l
      JOIN crm.contacts x ON x.id=l.contact_id
      JOIN (${canonicalCustomerDirectorySql}) c ON c.id=l.website_customer_key
      JOIN public.user_profiles p ON p.id=c.user_id AND p.status::text='active'
      JOIN auth.users u ON u.id=c.user_id
     WHERE l.contact_id=$1 AND l.link_status='verified' AND l.verified_at IS NOT NULL
       AND x.source_system='sanatpish' AND x.external_id=c.id
       AND (x.portal_account_portal_user_id IS NULL OR x.portal_account_portal_user_id=c.user_id::text)
       AND (SELECT count(*) FROM crm.contacts d WHERE d.source_system='sanatpish' AND d.external_id=c.id)=1
  `,[contactId]);
  if(match.rows.length!==1)return {status:'not_linked' as const,consultations:[],imageIdentifications:[]};
  // Ownership is verified, but no explicit customer consent record currently
  // authorizes CRM staff to read AI conversation or image-recognition content.
  // Fail closed; do not expose summaries, titles, images, or raw messages.
  return {status:'consent_required' as const,consultations:[],imageIdentifications:[]};
}
