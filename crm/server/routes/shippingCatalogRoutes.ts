import crypto from 'node:crypto';
import {Router,type Request,type Response} from 'express';
import {database,transaction} from '../../../server/db/connection.ts';
import {parseShippingCarrier,parseShippingService,shippingUuid} from '../../../server/db/shippingCatalog.ts';
import {requireStaffAuth,requirePermission} from '../auth.ts';
export function createShippingCatalogRouter(){
 const router=Router();
 const root='/api/crm/shipping-catalog';
 const carrierFields='id,name,active,revision,updated_at AS "updatedAt"';
 const serviceFields='id,carrier_id AS "carrierId",name,description,fee_mode AS "feeMode",fee_toman::int AS "feeToman",active,revision,updated_at AS "updatedAt"';
 const read=[requireStaffAuth,requirePermission('shipping','view')];
 const write=[requireStaffAuth,requirePermission('shipping','edit')];
 const fail=(res:Response,error:unknown)=>{
  const e=error as {code?:string;status?:number};
  if(e.code==='23505')return res.status(409).json({ok:false,error:'این نام قبلاً ثبت شده است.'});
  if(e.code==='23503')return res.status(400).json({ok:false,error:'شرکت حمل معتبر نیست.'});
  return res.status(503).json({ok:false,error:'کاتالوگ حمل‌ونقل در دسترس نیست یا مهاجرت دیتابیس هنوز اجرا نشده است.'});
 };
 router.get(root,...read,async(_req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  try{
   const [carriers,services]=await Promise.all([database().query('SELECT '+carrierFields+' FROM crm.shipping_carriers ORDER BY name,id'),database().query('SELECT '+serviceFields+' FROM crm.shipping_services ORDER BY carrier_id,name,id')]);
   res.json({ok:true,carriers:carriers.rows,services:services.rows});
  }catch(e){fail(res,e);}
 });
 const save=(kind:'carrier'|'service',editing:boolean)=>async(req:Request,res:Response)=>{
  const id=editing?req.params.id:crypto.randomUUID();
  const revision=req.body?.expectedRevision;
  if(!shippingUuid(id) || (editing&&(!Number.isSafeInteger(revision)||revision<1)))return res.status(400).json({ok:false,error:'شناسه یا نسخه معتبر نیست.'});
  const input={...req.body};delete input.expectedRevision;
  const carrier=kind==='carrier'?parseShippingCarrier(input):null;
  const service=kind==='service'?parseShippingService(input):null;
  if(!carrier&&!service)return res.status(400).json({ok:false,error:'نام، تعرفه یا وضعیت ارسال معتبر نیست.'});
  try {
   const result=await transaction(async client=>{
    const actor=req.staffAuth!.user.id;
    if(carrier){
     return editing?client.query('UPDATE crm.shipping_carriers SET name=$2,active=$3,updated_by=$4,updated_at=now(),revision=revision+1 WHERE id=$1 AND revision=$5 RETURNING '+carrierFields,[id,carrier.name,carrier.active,actor,revision]):
      client.query('INSERT INTO crm.shipping_carriers(id,name,active,updated_by) VALUES($1,$2,$3,$4) RETURNING '+carrierFields,[id,carrier.name,carrier.active,actor]);
    }
    const s=service!;
    return editing?client.query('UPDATE crm.shipping_services SET carrier_id=$2,name=$3,description=$4,fee_mode=$5,fee_toman=$6,active=$7,updated_by=$8,updated_at=now(),revision=revision+1 WHERE id=$1 AND revision=$9 RETURNING '+serviceFields,[id,s.carrierId,s.name,s.description,s.feeMode,s.feeToman,s.active,actor,revision]):
     client.query('INSERT INTO crm.shipping_services(id,carrier_id,name,description,fee_mode,fee_toman,active,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING '+serviceFields,[id,s.carrierId,s.name,s.description,s.feeMode,s.feeToman,s.active,actor]);
   });
   if(result.rowCount!==1)return res.status(409).json({ok:false,error:'اطلاعات تغییر کرده یا پیدا نشد؛ صفحه را تازه کنید.'});
   return res.status(editing?200:201).json({ok:true,data:result.rows[0]});
  }catch(e){return fail(res,e);}
 };
 router.post(root+'/carriers',...write,requirePermission('shipping','create'),save('carrier',false));
 router.patch(root+'/carriers/:id',...write,save('carrier',true));
 router.post(root+'/services',...write,requirePermission('shipping','create'),save('service',false));
 router.patch(root+'/services/:id',...write,save('service',true));
 return router;
}
