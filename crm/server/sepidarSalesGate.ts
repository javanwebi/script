import type {CrmDatabase} from './db.ts';
import {checkSepidarSalesEvidence,readSepidarCustomerDossier} from './sepidarDurableSync.ts';
import {readSepidarResourceEnv} from './sepidarV101Customer.ts';
type SaleInput={items?:readonly {sku?:unknown}[];resources?:readonly ('prices'|'stock')[];creditContactId?:string;requireCredit?:boolean;creditAmount?:number;creditCurrency?:string};
type GateResult={ok:true}|{ok:false;code:string;error:string};
const fail=(code:string,error:string):GateResult=>({ok:false,code,error});
/** When configured for Sepidar sales, a missing key, missing source or stale read fails closed.
 * Drafts and recording actual cash receipts remain available. No writes to the vendor. */
export function sepidarSalesRequired(env:NodeJS.ProcessEnv) {
  return env.CRM_SEPIDAR_SYNC_ENABLED==='1'||env.CRM_SEPIDAR_SALES_REQUIRED==='1';
}
export async function checkSepidarSale(db:CrmDatabase,input:SaleInput,baseEnv:NodeJS.ProcessEnv=process.env):Promise<GateResult> {
  const env=readSepidarResourceEnv(baseEnv);
  if(!sepidarSalesRequired(env))return {ok:true};
  try {
    if(input.resources?.length){
      const lines=input.items??[];
      const codes:string[]=[];
      for(const line of lines){
        // Only server-maintained catalog accounting codes are trusted, never client-supplied codes.
        const matches=db.priceListItems.filter(p=>p.sku===line.sku&&p.isActive);
        if(matches.length!==1||!matches[0].accountingCode)return fail('SEPIDAR_ITEM_MAPPING_REQUIRED','کد حسابداری یکتای کالا در لیست قیمت CRM ثبت نشده است.');
        codes.push(matches[0].accountingCode);
      }
      const result=await checkSepidarSalesEvidence(env,codes,input.resources);
      if(result!=='recent')return fail('SEPIDAR_SALES_DATA_REQUIRED','قیمت یا موجودی تازه و منطبق با کد حسابداری کالا از سپیدار در دسترس نیست؛ عملیات قطعی انجام نشد.');
    }
    if(input.requireCredit){
      if(!input.creditContactId)return fail('SEPIDAR_CUSTOMER_REQUIRED','برای فروش اعتباری، پرونده مشتری متصل به سپیدار الزامی است.');
      const result=await readSepidarCustomerDossier(env,input.creditContactId);
      if(result.status!=='recent'||typeof result.customer?.remainder!=='number'||result.customer.remainder<=0)
        return fail('SEPIDAR_CREDIT_DATA_REQUIRED','اعتبار باقیمانده تازه و هویت تأییدشده مشتری از سپیدار در دسترس نیست.');
      if(input.creditAmount!==undefined){
        // Amount comparison is explicitly disabled until both source and CRM credit
        // currencies have been verified by the operator. Never assume a rial/toman ratio.
        const sourceCurrency=env.CRM_SEPIDAR_CREDIT_CURRENCY,profileCurrency=env.CRM_CREDIT_PROFILE_CURRENCY;
        const toRial=(amount:number,currency:unknown)=>currency==='IRR'?amount:currency==='TOMAN'?amount*10:NaN;
        const requested=toRial(input.creditAmount,input.creditCurrency);
        const source=toRial(result.customer.remainder,sourceCurrency);
        const contact=db.contacts.find(c=>c.id===input.creditContactId);
        const profileRemaining=toRial(Number(contact?.paymentProfile?.creditLimit)-Math.max(Number(contact?.paymentProfile?.creditUsed)||0,Number(contact?.currentDebt)||0),profileCurrency);
        const reserved=db.creditReservations.filter(r=>r.contactId===input.creditContactId&&r.status==='reserved')
          .reduce((sum,r)=>sum+toRial(r.amount,r.currency),0);
        if(![requested,source,profileRemaining,reserved].every(Number.isFinite)||requested<=0)
          return fail('SEPIDAR_CREDIT_CURRENCY_REQUIRED','واحد پول اعتبار سپیدار و پرونده CRM باید قبل از تأیید مالی مشخص و تأیید شود.');
        if(requested>Math.min(source,profileRemaining)-reserved)
          return fail('SEPIDAR_CREDIT_LIMIT_EXCEEDED','مبلغ درخواستی از اعتبار معتبر باقیمانده پس از رزروهای فعال بیشتر است.');
      }
    }
    return {ok:true};
  }catch{return fail('SEPIDAR_SALES_DATA_REQUIRED','دریافت وضعیت معتبر سپیدار ممکن نیست؛ عملیات قطعی انجام نشد.');}
}
