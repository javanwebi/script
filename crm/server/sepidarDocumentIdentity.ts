import {resolveDocumentPartyMap} from '../shared/sepidarDocumentWorkspace.ts';
type Sql={query:(sql:string,params?:any[])=>Promise<{rows:any[]}>};
export async function readDocumentPartyMap(client:Sql,binding:string,visibleIds?:readonly string[]){
 const links=await client.query(`SELECT l.contact_id::text AS contact_id,l.source_customer_id::text AS party FROM crm.sepidar_customer_links l JOIN crm.contacts c ON c.id=l.contact_id WHERE l.source_binding=$1`,[binding]);
 const native=await client.query(`SELECT id::text AS contact_id,external_id FROM crm.contacts WHERE source_system='sepidyar_v1' AND external_id LIKE $1`,['sepidyar:'+binding+':%']);
 return resolveDocumentPartyMap(binding,links.rows,native.rows,visibleIds);
}
