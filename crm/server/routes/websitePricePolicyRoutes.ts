import { Router, type Request, type Response, type NextFunction } from 'express';
import { database,transaction } from '../../../server/db/connection.ts';
import { requireStaffAuth } from '../auth.ts';
import { parseWebsitePriceGrade, effectiveWebsiteSaleMode } from '../websitePricePolicy.ts';

const grades = 'code,adjustment_basis_points AS "adjustmentBasisPoints",active,revision,updated_at AS "updatedAt"';
const assignments = 'contact_id AS "contactId",grade_code AS "gradeCode",revision,updated_at AS "updatedAt"';
const policy = 'requested_mode AS "requestedMode",revision,updated_at AS "updatedAt"';
const validRevision = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 2147483647;
const strictKeys = (body: unknown, keys: string[]) =>
  !!body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).every(key => keys.includes(key));
const failure = (res: Response, status: number, error: string) => res.status(status).json({ok:false,error});
const unavailable = (res:Response) => failure(res,503,'تنظیمات فروش وب‌سایت در دسترس نیست یا مهاجرت دیتابیس هنوز اجرا نشده است.');

export function requireWebsitePriceManager(req: Request,res: Response,next: NextFunction) {
  res.setHeader('Cache-Control','private, no-store');
  if (req.staffAuth?.isSuperAdmin !== true) return failure(res,403,'تنظیم قیمت سایت فقط در اختیار مدیر است.');
  next();
}

export function createWebsitePricePolicyRouter() {
  const router = Router();
  const root = '/api/crm/website-price-policy';
  const manager = [requireStaffAuth,requireWebsitePriceManager];
  router.get(root,...manager,async(_req,res)=>{
    try{
      const [settings, tiers] = await Promise.all([
        database().query('SELECT '+policy+' FROM crm.website_sale_policy WHERE id=1'),
        database().query('SELECT '+grades+' FROM crm.website_price_grades ORDER BY code'),
      ]);
      if(settings.rows.length!==1)return unavailable(res);
      // Live price evidence is not yet wired. Never present a manager preference as rollout readiness.
      return res.json({ok:true,data:{...settings.rows[0],effectiveMode:effectiveWebsiteSaleMode(settings.rows[0].requestedMode,false),grades:tiers.rows}});
    }catch{return unavailable(res);}
  });
  router.put(root,...manager,async(req,res)=>{
    const {requestedMode,expectedRevision}=req.body || {};
    if(!strictKeys(req.body,['requestedMode','expectedRevision'])||!validRevision(expectedRevision)||expectedRevision===0||
      !['quote_only','display_price'].includes(requestedMode))return failure(res,400,'حالت فروش یا نسخهٔ تنظیم معتبر نیست.');
    if(requestedMode==='display_price')return failure(res,409,'تا اتصال و تأیید منبع قیمت سپیدار، سایت در حالت درخواست پیش‌فاکتور می‌ماند.');
    try{
      const saved=await database().query('UPDATE crm.website_sale_policy SET requested_mode=$1,updated_by=$2,updated_at=now(),revision=revision+1 WHERE id=1 AND revision=$3 RETURNING '+policy,[requestedMode,req.staffAuth!.user.id,expectedRevision]);
      return saved.rows.length===1 ? res.json({ok:true,data:{...saved.rows[0],effectiveMode:'quote_only'}}) : failure(res,409,'تنظیم تغییر کرده است؛ دوباره بارگذاری کنید.');
    }catch{return unavailable(res);}
  });
  router.put(root+'/grades/:code',...manager,async(req,res)=>{
    const {adjustmentBasisPoints,active,expectedRevision}=req.body || {};
    const grade=parseWebsitePriceGrade({code:req.params.code,adjustmentBasisPoints,active});
    if(!strictKeys(req.body,['adjustmentBasisPoints','active','expectedRevision'])||!grade||!validRevision(expectedRevision))
      return failure(res,400,'گرید، درصد یا نسخه معتبر نیست.');
    try{
      const input=[grade.code,grade.adjustmentBasisPoints,grade.active,req.staffAuth!.user.id];
      const saved=expectedRevision===0
        ? await database().query('INSERT INTO crm.website_price_grades(code,adjustment_basis_points,active,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT(code) DO NOTHING RETURNING '+grades,input)
        : await database().query('UPDATE crm.website_price_grades SET adjustment_basis_points=$2,active=$3,updated_by=$4,updated_at=now(),revision=revision+1 WHERE code=$1 AND revision=$5 RETURNING '+grades,[...input,expectedRevision]);
      return saved.rows.length===1 ? res.json({ok:true,data:saved.rows[0]}) : failure(res,409,'گرید تغییر کرده است؛ دوباره بارگذاری کنید.');
    }catch{return unavailable(res);}
  });
  router.get(root+'/customers/:id',...manager,async(req,res)=>{
    const id=String(req.params.id || '').trim();
    if(!id||id.length>160)return failure(res,400,'شناسهٔ پرونده معتبر نیست.');
    try{
      const data=await database().query('SELECT '+assignments+' FROM crm.website_customer_price_grades WHERE contact_id=$1',[id]);
      return res.json({ok:true,data:data.rows[0] || {contactId:id,gradeCode:null,revision:0}});
    }catch{return unavailable(res);}
  });
  router.put(root+'/customers/:id',...manager,async(req,res)=>{
    const id=String(req.params.id || '').trim();
    const {gradeCode,expectedRevision}=req.body || {};
    const validGrade=gradeCode===null || parseWebsitePriceGrade({code:gradeCode,active:true,adjustmentBasisPoints:0});
    if(!id||id.length>160||!strictKeys(req.body,['gradeCode','expectedRevision'])||!validGrade||!validRevision(expectedRevision))
      return failure(res,400,'شناسهٔ پرونده، گرید یا نسخه معتبر نیست.');
    try{
      const saved=await transaction(async client=>{
        const contact=await client.query('SELECT id FROM crm.contacts WHERE id=$1 FOR KEY SHARE',[id]);
        if(contact.rows.length!==1)return {status:404};
        if(gradeCode!==null){
          const selected=await client.query('SELECT code FROM crm.website_price_grades WHERE code=$1 AND active FOR SHARE',[gradeCode]);
          if(selected.rows.length!==1)return {status:409};
        }
        const values=[id,gradeCode,req.staffAuth!.user.id];
        const assigned=expectedRevision===0
          ? await client.query('INSERT INTO crm.website_customer_price_grades(contact_id,grade_code,updated_by) VALUES($1,$2,$3) ON CONFLICT(contact_id) DO NOTHING RETURNING '+assignments,values)
          : await client.query('UPDATE crm.website_customer_price_grades SET grade_code=$2,updated_by=$3,updated_at=now(),revision=revision+1 WHERE contact_id=$1 AND revision=$4 RETURNING '+assignments,[...values,expectedRevision]);
        return {status:assigned.rows.length===1 ? 200 : 409,data:assigned.rows[0]};
      });
      if(saved.status===404)return failure(res,404,'پروندهٔ مشتری پیدا نشد.');
      if(saved.status!==200)return failure(res,409,'گرید فعال نیست یا تنظیم تغییر کرده؛ دوباره بارگذاری کنید.');
      return res.json({ok:true,data:saved.data});
    }catch{return unavailable(res);}
  });
  return router;
}
