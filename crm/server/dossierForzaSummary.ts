import type { SqlClient } from '../../server/db/connection.ts';
import { canonicalCustomerDirectorySql } from '../../server/db/canonicalCustomerDirectory.ts';

export async function readDossierForzaSummary(client: SqlClient, contactId: string) {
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
  const user=match.rows[0].user_id;
  const [consultations,images]=await Promise.all([
    client.query(`SELECT id,left(title,160) title,left(summary,800) summary,status,
        product_codes AS "productCodes",last_message_at AS "lastMessageAt"
      FROM public.customer_ai_consultations WHERE user_id=$1
      ORDER BY last_message_at DESC,id LIMIT 12`,[user]),
    client.query(`SELECT id,recognition_status AS status,left(detected_part_type,120) AS "partType",
        left(recognized_summary,400) AS summary,selected_product_code AS "selectedProductCode",
        matched_product_codes AS "matchedProductCodes",created_at AS "createdAt"
      FROM public.customer_image_identifications WHERE user_id=$1
      ORDER BY created_at DESC,id LIMIT 12`,[user]),
  ]);
  const codes=(value:unknown)=>Array.isArray(value)?value.filter((item):item is string=>typeof item==='string'&&item.trim().length>0&&item.length<=100).slice(0,12):[];
  return {status:'available' as const,
    consultations:consultations.rows.map(row=>({...row,productCodes:codes(row.productCodes)})),
    imageIdentifications:images.rows.map(row=>({...row,matchedProductCodes:codes(row.matchedProductCodes)})),
  };
}
