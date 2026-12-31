// Read-model only: server validates every state change.
export const PROFORMA_LABELS:Record<string,string>={inquiry_new:'استعلام جدید',proforma_draft:'پیش‌نویس',draft:'پیش‌نویس',proforma_sent:'ارسال‌شده',sent:'ارسال‌شده',customer_approved:'تأیید مشتری',revision_requested:'نیازمند اصلاح',cart_ready:'آماده پرداخت',payment_completed:'پرداخت تکمیل‌شده',final_invoice_issued:'فاکتور صادرشده',rejected:'ردشده',expired:'منقضی'};
type Quote={id:string;contactId?:string;source?:string;externalInquiryId?:string;status:string;priceValidityDate?:string;selectedPaymentMethod?:string};
type Inquiry={id:string;code?:string;proformaId?:string;externalId?:string;contactId?:string;channel?:string};
export function resolveQuoteInquiry(quote:Quote,inquiries:Inquiry[]) {
 const match=inquiries.filter(i=>i.proformaId===quote.id&&(!quote.contactId||i.contactId===quote.contactId));
 if(match.length===1)return match[0];
 if(match.length>1)return undefined;
 if(quote.source!=='website_sanatpish'||!quote.externalInquiryId||!quote.contactId)return undefined;
 const external=inquiries.filter(i=>i.channel==='website_sanatpish'&&i.externalId===quote.externalInquiryId&&i.contactId===quote.contactId&&(!i.proformaId||i.proformaId===quote.id));
 return external.length===1?external[0]:undefined;
}
export function quoteWorkspace(quote:Quote, orderExists:boolean, now=Date.now()){
 const exactExpired=Boolean(quote.priceValidityDate&&(!Number.isFinite(Date.parse(quote.priceValidityDate))||Date.parse(quote.priceValidityDate)<=now));
 const draft=['draft','proforma_draft','inquiry_new'].includes(quote.status);
 const settled=['payment_completed','final_invoice_issued'].includes(quote.status);
 const sent=['sent','proforma_sent'].includes(quote.status);
 const canConvert=!orderExists&&(quote.status==='payment_completed'||(quote.status==='customer_approved'&&!exactExpired));
 const canShare=!orderExists&&(['draft','proforma_draft'].includes(quote.status)||(quote.status==='proforma_sent'&&!exactExpired));
 const canRevise=!orderExists&&!settled&&['proforma_draft','draft','proforma_sent','sent','revision_requested','customer_approved','expired','rejected'].includes(quote.status);
 const owner=orderExists?'فروش و انبار':quote.status==='final_invoice_issued'?'مالی':canConvert?'فروش':sent&&!exactExpired?'مشتری / کارشناس فروش':'فروش';
 const next=orderExists?'ادامه در پرونده سفارش':quote.status==='final_invoice_issued'?'بررسی سند فروش':canConvert?'انتخاب روش پرداخت واقعی و ثبت سفارش':quote.status==='revision_requested'?'بررسی علت اصلاح و ایجاد نسخه جدید':quote.status==='rejected'?'ثبت نتیجه پیگیری؛ سند رد شده است':quote.status==='expired'||exactExpired?'بررسی اعتبار و صدور نسخه جدید در صورت امکان':sent?'پیگیری پاسخ مشتری':draft?'بررسی قیمت و شرایط، سپس ارسال برای مشتری':'بررسی مرحله ثبت‌شده';
 return {canConvert,canShare,canRevise,draft,exactExpired,owner,next};
}
