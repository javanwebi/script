import type {Request,Response} from 'express';
import { database, databaseEnabled, type SqlClient } from './connection';
import { getPortalIdentity } from '../../api/portal';

export type ShippingCarrierInput = { name:string; active:boolean };
export type ShippingServiceInput = { carrierId:string; name:string; description:string; feeMode:'fixed'|'collect'; feeToman:number; active:boolean };
export const shippingUuid = (v:unknown): v is string => typeof v==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const textField = (v:unknown,max:number) => typeof v==='string' && v.trim().length>0 && v.trim().length<=max;
export function parseShippingCarrier(v:unknown):ShippingCarrierInput|null {
 if (!v || typeof v!=='object' || Array.isArray(v)) return null;
 const x=v as Record<string,unknown>;
 if(Object.keys(x).some(k=>!['name','active'].includes(k)) || !textField(x.name,120) || typeof x.active!=='boolean')return null;
 return {name:(x.name as string).trim(),active:x.active};
}
export function parseShippingService(v:unknown):ShippingServiceInput|null {
 if (!v || typeof v!=='object' || Array.isArray(v)) return null;
 const x=v as Record<string,unknown>;
 if(Object.keys(x).some(k=>!['carrierId','name','description','feeMode','feeToman','active'].includes(k)) ||
 !shippingUuid(x.carrierId) || !textField(x.name,120) || typeof x.description!=='string' || x.description.length>500 ||
 (x.feeMode!=='fixed' && x.feeMode!=='collect') || typeof x.feeToman!=='number' || !Number.isSafeInteger(x.feeToman) || x.feeToman<0 || x.feeToman>1000000000 ||
 (x.feeMode==='collect' && x.feeToman!==0) || typeof x.active!=='boolean')return null;
 return {carrierId:x.carrierId,name:(x.name as string).trim(),description:x.description.trim(),feeMode:x.feeMode,feeToman:x.feeToman,active:x.active};
}
export async function listCustomerShippingServices(client:SqlClient) {
 const result=await client.query(`SELECT s.id,c.name AS "carrierName",s.name,s.description,
 s.fee_mode AS "feeMode",s.fee_toman::int AS "feeToman",s.revision,c.revision AS "carrierRevision"
 FROM crm.shipping_services s JOIN crm.shipping_carriers c ON c.id=s.carrier_id
 WHERE s.active AND c.active ORDER BY c.name,s.name,s.id`);
 return result.rows;
}
export async function customerShippingCatalogApi(req:Request,res:Response) {
 res.setHeader('Cache-Control','private, no-store');
 try {
  if(!databaseEnabled())return res.status(503).json({success:false,code:'SHIPPING_CATALOG_NOT_READY'});
  const identity=await getPortalIdentity(req);
  if(!identity.user || identity.staff)return res.status(401).json({success:false,code:'AUTH_REQUIRED'});
  return res.json({success:true,services:await listCustomerShippingServices(database())});
 } catch {
  return res.status(503).json({success:false,code:'SHIPPING_CATALOG_UNAVAILABLE'});
 }
}
