import type { SqlClient } from './connection';

type PublishedDocument = Record<string, unknown> & { id: string };
type PublishedRow = { document: PublishedDocument; total: number };

const publishedForCustomer = `
  FROM public.price_inquiries
  WHERE COALESCE(crm_customer_id, raw_payload->>'customerId')=$1
    AND (
      status::text IN ('answered','approved','rejected','expired','converted_to_order')
      OR (status::text='quoted' AND raw_payload->>'status'='answered')
    )
    AND raw_payload->'sepidarDocument'->>'source'='sepidar'
    AND raw_payload->'sepidarDocument'->>'type'='proforma'
    AND raw_payload->'sepidarDocument'->>'relatedInquiryReference'=id
    AND coalesce(raw_payload->'sepidarDocument'->>'id','')<>''
    AND coalesce(raw_payload->'sepidarDocument'->>'customerCode','')<>''
    AND raw_payload->'sepidarDocument'->>'currency' IN ('IRR','TOMAN')
`;

export async function listPublishedCustomerProformas(client: SqlClient, customerId: string, limit: number, offset: number) {
  const count = await client.query<{ total: number }>(`SELECT count(*)::int AS total ${publishedForCustomer}`, [customerId]);
  const result = await client.query<PublishedRow>(
    `SELECT raw_payload->'sepidarDocument' AS document ${publishedForCustomer}
     ORDER BY created_at DESC NULLS LAST, id DESC LIMIT $2 OFFSET $3`, [customerId,limit,offset],
  );
  return { items: result.rows.map(row => row.document), total: count.rows[0].total, limit, offset };
}

export async function getPublishedCustomerProforma(client: SqlClient, customerId: string, documentId: string) {
  const result = await client.query<PublishedRow>(
    `SELECT raw_payload->'sepidarDocument' AS document ${publishedForCustomer}
      AND raw_payload->'sepidarDocument'->>'id'=$2 LIMIT 2`,
    [customerId,documentId],
  );
  return result.rows.length === 1 ? result.rows[0].document : null;
}
