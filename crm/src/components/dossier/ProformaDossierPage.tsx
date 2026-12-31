import React, { useState, useMemo } from 'react';
import {
  FileText,
  Printer,
  ArrowLeftRight,
  GitBranch,
  ShoppingCart,
  Repeat,
  User,
  ExternalLink,
  CheckCircle2,
  Lock,
  Loader2,
  X,
} from 'lucide-react';
import {
  CrmBootstrapData,
  EffectiveAuthInfo,
  PaymentMethodType,
  DossierAttachment,
  DossierEntityType,
  ProformaItem,
} from '../../types';
import { crmApi } from '../../services/crmApi';
import { formatCurrency, formatExactPersianDateTime, toPersianDigits } from '../../utils/persian';
import OfficialProformaDocument from '../OfficialProformaDocument';
import {
  DossierInlineComposer,
  DossierTopBar,
  formatFileSizeFa,
  QuickCommRow,
  UnifiedFeedItem,
  UnifiedTimelineFeed,
} from './DossierSharedBlocks';

import { PROFORMA_LABELS as STATUS_LABELS, resolveQuoteInquiry, quoteWorkspace } from '../../../shared/proformaWorkspace';

interface ProformaDossierPageProps {
  proforma: ProformaItem;
  effectiveAuth: EffectiveAuthInfo;
  bootstrap: CrmBootstrapData;
  isPinned: boolean;
  onTogglePin: () => void;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onOpenDossier: (type: DossierEntityType, id: string) => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

export default function ProformaDossierPage({
  proforma,
  effectiveAuth,
  bootstrap,
  isPinned,
  onTogglePin,
  onBack,
  onRefresh,
  onOpenDossier,
  onShowToast,
}: ProformaDossierPageProps) {
  const [showOfficialPrint, setShowOfficialPrint] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showRevisionForm, setShowRevisionForm] = useState(false);
  const [revisionReason, setRevisionReason] = useState('');
  const [workspace,setWorkspace]=useState<'overview'|'items'|'customer'|'delivery'|'revision'|'history'>('overview');
  const [paymentMethod,setPaymentMethod]=useState<PaymentMethodType | ''>(proforma.selectedPaymentMethod || '');
  const [shareUrl,setShareUrl]=useState('');
  const canEdit=effectiveAuth.isSuperAdmin||Boolean(effectiveAuth.permissions.proformas?.includes('edit'));
  const canOrder=effectiveAuth.isSuperAdmin||Boolean(effectiveAuth.permissions.orders?.includes('create'));
  const canReorder=effectiveAuth.isSuperAdmin||Boolean(effectiveAuth.permissions.settings?.includes('edit'));

  const linkedContact = useMemo(
    () =>
      bootstrap.contacts.find(
        (c) =>
          Boolean(proforma.contactId && c.id === proforma.contactId)
      ) || null,
    [bootstrap.contacts, proforma]
  );

  const versions = useMemo(
    () => (bootstrap.proformaVersions || []).filter((v: any) => v.proformaId === proforma.id),
    [bootstrap.proformaVersions, proforma.id]
  );

  const linkedOrder = useMemo(() => {
    if (!proforma.contactId) return null;
    const matches = (bootstrap.orders || []).filter((order: any) => order.proformaId === proforma.id && order.contactId === proforma.contactId && order.status!=='cancelled');
    return matches.length === 1 ? matches[0] : null;
  }, [bootstrap.orders, proforma.id, proforma.contactId]);

  const relatedInquiry=resolveQuoteInquiry(proforma,bootstrap.inquiries || []);
  const anyOrder=Boolean((bootstrap.orders||[]).some(o=>o.proformaId===proforma.id&&o.status!=='cancelled'));
  const flow=quoteWorkspace(proforma,anyOrder);
  const paymentOptions:PaymentMethodType[]=['cash',...(['credit','check'] as const).filter(m=>linkedContact?.paymentProfile?.allowedMethods?.includes(m))];
  const paymentLocked=proforma.status==='payment_completed'&&Boolean(proforma.selectedPaymentMethod);
  const pfNotes = useMemo(
    () =>
      (bootstrap.dossierNotes || []).filter(
        (n) => n.entityType === 'proforma' && n.entityId === proforma.id
      ),
    [bootstrap.dossierNotes, proforma.id]
  );

  const pfAttachments = useMemo(
    () =>
      (bootstrap.attachments || []).filter(
        (a) => a.entityType === 'proforma' && a.entityId === proforma.id
      ),
    [bootstrap.attachments, proforma.id]
  );

  const isLocked =
    proforma.status === 'customer_approved' ||
    proforma.status === 'payment_completed' ||
    proforma.status === 'final_invoice_issued';
  const currencyLabel = proforma.currency === 'IRR' ? 'ریال' : proforma.currency === 'TOMAN' ? 'تومان' : 'واحد پول نامشخص';

  const unifiedFeed = useMemo<UnifiedFeedItem[]>(() => {
    const out: UnifiedFeedItem[] = [];
    for (const tl of proforma.timeline || []) {
      out.push({
        id: `ptl-${tl.id}`,
        category: 'document',
        title: tl.action,
        details: tl.details,
        actor: tl.actor || 'فروش',
        timestamp: tl.timestamp,
        sortKey: proforma.updatedAt || proforma.createdAt,
      });
    }
    for (const v of versions) {
      out.push({
        id: `ver-${v.id}`,
        category: 'document',
        title: `نسخه اصلاحی v${toPersianDigits(v.versionNumber)} ثبت شد`,
        details: v.changeReason || v.reason || `مبلغ: ${formatCurrency(v.payableAmount, v.currency)}`,
        actor: v.createdBy || 'فروش',
        timestamp: new Date(v.createdAt).toLocaleString('fa-IR'),
        sortKey: v.createdAt,
      });
    }
    for (const n of pfNotes) {
      out.push({
        id: `pnote-${n.id}`,
        category: 'note',
        title: n.isPinned ? 'یادداشت پین‌شده پیش‌فاکتور' : 'یادداشت پیش‌فاکتور',
        details: n.content,
        actor: n.authorName,
        timestamp: new Date(n.createdAt).toLocaleString('fa-IR'),
        sortKey: n.createdAt,
        isPinned: n.isPinned,
        noteRecord: n,
      });
    }
    for (const att of pfAttachments) {
      out.push({
        id: `patt-${att.id}`,
        category: 'attachment',
        title: `فایل پیوست: ${att.fileName}`,
        details: `${formatFileSizeFa(att.sizeBytes)}${att.note ? ` · ${att.note}` : ''}`,
        actor: att.uploadedByName,
        timestamp: new Date(att.createdAt).toLocaleString('fa-IR'),
        sortKey: att.createdAt,
        attachmentRecord: att,
      });
    }
    return out;
  }, [proforma, versions, pfNotes, pfAttachments]);

  const handleConvertCurrency = async () => {
    if(!canEdit||!flow.draft||anyOrder||!['IRR','TOMAN'].includes(proforma.currency))return;
    setBusyAction('currency');
    try {
      const target = proforma.currency === 'TOMAN' ? 'IRR' : 'TOMAN';
      await crmApi.convertProformaCurrency(proforma.id, target);
      await onRefresh();
      onShowToast(`واحد پیش‌فاکتور با دقت به ${target === 'TOMAN' ? 'تومان' : 'ریال'} تبدیل شد.`);
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در تبدیل واحد پول', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revisionReason.trim()||!canEdit||!flow.canRevise) return;
    setBusyAction('revision');
    try {
      await crmApi.createProformaRevision(proforma.id, revisionReason.trim());
      setRevisionReason('');
      setShowRevisionForm(false);
      await onRefresh();
      onShowToast('نسخه اصلاحی جدید ثبت شد و سابقه نسخه قبلی حفظ گردید.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت نسخه اصلاحی', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConvertToOrder = async () => {
    if(!canOrder||!flow.canConvert||!paymentMethod||!paymentOptions.includes(paymentMethod)){onShowToast('وضعیت پیش‌فاکتور، دسترسی و روش پرداخت را بررسی کنید.','error');return;}
    setBusyAction('order');
    try {
      const res = await crmApi.createOrderFromProforma(proforma.id, {paymentMethod});
      await onRefresh();
      onShowToast(`سفارش ${res.data.orderNumber} از پیش‌فاکتور ایجاد شد.`);
      onOpenDossier('order', res.data.id);
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در تبدیل به سفارش', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDuplicateProforma = async () => {
    setBusyAction('reorder');
    try {
      const res = await crmApi.reorderToProforma({
        sourceType: 'proforma',
        sourceId: proforma.id,
        repriceWithCurrentList: false,
      });
      await onRefresh();
      onShowToast(`پیش‌فاکتور تکراری #${toPersianDigits(res.data.proformaSerial)} ساخته شد.`);
      onOpenDossier('proforma', res.data.id);
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در تکرار پیش‌فاکتور', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendWebsite=async()=>{
    if(!canEdit||!flow.draft||proforma.source!=='website_sanatpish'||!proforma.externalInquiryId)return;
    setBusyAction('send');
    try{await crmApi.sendProformaToCustomer(proforma.id);await onRefresh();onShowToast('پاسخ پیش‌فاکتور در سایت ثبت شد.');}catch(err:any){onShowToast(err?.message||'ارسال به سایت ناموفق بود','error');}finally{setBusyAction(null);}
  };
  const handleCopyPublicShareLink = async () => {
    if(!canEdit||!flow.canShare)return;
    setBusyAction('share');
    try {
      const res = await crmApi.generateProformaShareLink(proforma.id);
      const path=res.sharePath;
      if(!path||!res.shareToken)throw new Error('لینک معتبر دریافت نشد.');
      const publicUrl=new URL(path,window.location.origin);
      if(publicUrl.origin!==window.location.origin)throw new Error('نشانی اشتراک نامعتبر است.');
      setShareUrl(publicUrl.toString());
      await onRefresh();
      try { await navigator.clipboard.writeText(publicUrl.toString()); onShowToast('لینک کپی شد؛ برای مشتری ارسال کنید.'); }
      catch { onShowToast('لینک آماده است؛ آن را از کادر لینک کپی کنید.'); }
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ایجاد لینک اشتراک‌گذاری', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F6F6F7] min-h-0 overflow-hidden" dir="rtl">
      <DossierTopBar
        sectionLabel="استعلام و پیش‌فاکتور"
        title={`پیش‌فاکتور #${toPersianDigits(proforma.proformaSerial)}`}
        subtitle={`${proforma.buyer?.name || 'خریدار'} · ${STATUS_LABELS[proforma.status] || proforma.status} · ${formatCurrency(proforma.payableAmount, proforma.currency)}`}
        isPinned={isPinned}
        onTogglePin={onTogglePin}
        onBack={onBack}
        actions={<button type="button" onClick={()=>setShowOfficialPrint(true)} className="min-h-10 inline-flex items-center gap-2 px-3 rounded-lg border bg-white text-crm-g700 font-semibold text-xs"><Printer className="w-4 h-4"/>پیش‌نمایش سند CRM</button>}
      />

      <nav aria-label="بخش‌های پیش‌فاکتور" className="shrink-0 bg-white border-b px-3 py-2 md:px-6"><div className="max-w-[1440px] mx-auto grid grid-cols-3 lg:flex lg:flex-wrap gap-1">
        {([{id:'overview',label:'خلاصه و مسیر فروش'},{id:'items',label:'اقلام و قیمت‌ها'},{id:'customer',label:'خریدار و درخواست'},{id:'delivery',label:'ارسال و تأیید مشتری'},{id:'revision',label:'نسخه‌ها و اصلاح'},{id:'history',label:'پیوست و تاریخچه'}] as const).map(tab=><button type="button" key={tab.id} aria-current={workspace===tab.id?'page':undefined} onClick={()=>setWorkspace(tab.id)} className={`min-h-11 rounded-lg px-3 text-xs md:text-sm font-semibold ${workspace===tab.id?'bg-crm-brand-soft text-[#A74813]':'text-crm-g600 hover:bg-crm-g50'}`}>{tab.label}</button>)}
      </div></nav>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 md:p-5"><div className="max-w-[1440px] mx-auto space-y-4">
        {workspace==='overview'&&<section className="grid gap-4 lg:grid-cols-[1.5fr_1fr] items-start">
          <div className="bg-white rounded-xl border p-4 md:p-5 space-y-4">
            <div className="flex flex-wrap gap-2 items-center"><span className="bg-crm-brand-soft text-[#A74813] rounded-full px-3 py-1 text-xs font-bold">{STATUS_LABELS[proforma.status]||'وضعیت نامشخص'}</span><span className="rounded-full bg-crm-g50 px-3 py-1 text-xs">{proforma.source==='website_sanatpish'?'درخواست سایت':'ثبت داخلی CRM'}</span></div>
            <h2 className="font-bold text-base">{flow.next}</h2><p className="text-sm text-crm-g600">واحد مسئول: {flow.owner} {proforma.assignedExpert?' · '+proforma.assignedExpert:''}</p>
            {flow.exactExpired&&proforma.status!=='payment_completed'&&<p className="text-sm text-crm-warning">مهلت اعتبار ثبت‌شده پایان یافته است.</p>}
            {proforma.customerDecisionNote&&<p className="rounded-lg border p-3 text-sm whitespace-pre-wrap">نظر مشتری: {proforma.customerDecisionNote}</p>}
            {linkedOrder?<button type="button" onClick={()=>onOpenDossier('order',linkedOrder.id)} className="min-h-11 rounded-lg bg-[#E56B1E] text-white px-4 font-semibold text-sm">مشاهده سفارش {linkedOrder.orderNumber}</button>:anyOrder?<p className="text-sm text-crm-warning">سفارش مرتبط وجود دارد؛ پیوند مشتری و سند را بررسی کنید.</p>:flow.canConvert&&canOrder?<button type="button" onClick={()=>setWorkspace('delivery')} className="min-h-11 rounded-lg bg-[#E56B1E] text-white px-4 font-semibold text-sm">ادامه ثبت سفارش</button>:<button type="button" onClick={()=>setWorkspace(proforma.status==='revision_requested'||flow.exactExpired?'revision':'delivery')} className="min-h-11 rounded-lg border px-4 font-semibold text-sm">بررسی مرحله بعد</button>}
            <div className="grid grid-cols-2 gap-2 border-t pt-3">
              {([{id:'items',label:'اقلام',count:proforma.items.length},{id:'revision',label:'نسخه‌های قابل مشاهده',count:versions.length},{id:'history',label:'پیوست‌ها',count:pfAttachments.length}] as const).map(tab=><button type="button" key={tab.id} onClick={()=>setWorkspace(tab.id)} className="rounded-lg border p-3 text-right hover:border-[#E56B1E]"><span className="text-xs text-crm-g600">{tab.label}</span><b className="block text-lg mt-1">{toPersianDigits(tab.count)}</b></button>)}
            </div>
          </div>
          <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-crm-g800 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-crm-g400" />
                  <span>خلاصه مالی پیش‌فاکتور</span>
                </h3>
                {isLocked && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-crm-warning">
                    <Lock className="w-3 h-3" />
                    قیمت قفل‌شده
                  </span>
                )}
              </div>

              <div className="divide-y divide-crm-g100 text-xs">
                <div className="py-1.5 flex justify-between">
                  <span className="text-crm-g500">جمع کل اقلام</span>
                  <span className="font-semibold text-crm-g800 tabular-nums">
                    {formatCurrency(proforma.subtotal, proforma.currency)}
                  </span>
                </div>
                {proforma.discount > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-crm-g500">تخفیف</span>
                    <span className="font-semibold text-crm-danger tabular-nums">
                      -{formatCurrency(proforma.discount, proforma.currency)}
                    </span>
                  </div>
                )}
                {proforma.additions > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-crm-g500">اضافات / حمل</span>
                    <span className="font-semibold text-crm-g800 tabular-nums">
                      +{formatCurrency(proforma.additions, proforma.currency)}
                    </span>
                  </div>
                )}
                <div className="py-1.5 flex justify-between">
                  <span className="text-crm-g500">
                    ارزش افزوده ({proforma.taxEnabled ? `${toPersianDigits(proforma.taxPercent)}٪` : 'معاف'})
                  </span>
                  <span className="font-semibold text-crm-g800 tabular-nums">
                    {formatCurrency(proforma.taxAmount, proforma.currency)}
                  </span>
                </div>
                <div className="py-2 flex justify-between text-sm">
                  <span className="font-bold text-crm-g900">مبلغ قابل پرداخت</span>
                  <span className="font-extrabold text-[#E56B1E] tabular-nums">
                    {formatCurrency(proforma.payableAmount, proforma.currency)}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-crm-g100 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-crm-g500">تاریخ صدور</span>
                  <span className="font-medium text-crm-g800 tabular-nums">{toPersianDigits(proforma.issueDateJalali)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-crm-g500">اعتبار پیش‌فاکتور تا</span>
                  <span className="font-medium text-crm-g800 tabular-nums">
                    {formatExactPersianDateTime(proforma.priceValidityDate) || toPersianDigits(proforma.validUntilJalali)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-crm-g500">مهر روی پیش‌فاکتور</span>
                  <span className="font-medium text-crm-g600">بدون مهر</span>
                </div>
              </div>

              </div>
        </section>}
        {workspace==='items'&&(
            <div className="bg-white border border-crm-g200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-crm-g100 flex items-center justify-between">
                <h3 className="text-xs font-bold text-crm-g800">
                  اقلام پیش‌فاکتور ({toPersianDigits(proforma.items.length)} ردیف)
                </h3>
                <span className="text-[11px] text-crm-g500">واحد: {currencyLabel}</span>
              </div>
              <div className="md:hidden divide-y">{proforma.items.map((item,idx)=><div key={item.id||idx} className="p-3 space-y-2"><b className="text-sm">{item.title}</b><p className="text-xs text-crm-g500">{item.sku}</p><div className="grid grid-cols-2 gap-2 text-xs"><span>تعداد: {toPersianDigits(item.quantity)} {item.unit}</span><span>تخفیف: {toPersianDigits(item.discountPercent||0)}٪</span><span>فی: {formatCurrency(item.unitPrice,proforma.currency)}</span><b>جمع: {formatCurrency(item.totalPrice,proforma.currency)}</b></div></div>)}</div><div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-crm-g50 text-crm-g500 border-b border-crm-g200">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">#</th>
                      <th className="py-2.5 px-3 font-semibold">شرح کالا / کد</th>
                      <th className="py-2.5 px-3 font-semibold text-center">تعداد</th>
                      <th className="py-2.5 px-3 font-semibold text-left">فی واحد</th>
                      <th className="py-2.5 px-3 font-semibold text-center">تخفیف</th>
                      <th className="py-2.5 px-3 font-semibold text-left">مبلغ کل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-crm-g100">
                    {proforma.items.map((item, idx) => (
                      <tr key={item.id || idx} className="hover:bg-crm-g50/70">
                        <td className="py-2.5 px-3 text-crm-g400 tabular-nums">{toPersianDigits(idx + 1)}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-crm-g900">{item.title}</div>
                          {item.sku && <div className="text-[11px] font-mono text-crm-g400">{item.sku}</div>}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums">
                          {toPersianDigits(item.quantity)} {item.unit}
                        </td>
                        <td className="py-2.5 px-3 text-left tabular-nums text-crm-g700">
                          {formatCurrency(item.unitPrice, proforma.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums text-crm-g600">
                          {item.discountPercent ? `${toPersianDigits(item.discountPercent)}٪` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-left tabular-nums font-bold text-crm-g900">
                          {formatCurrency(item.totalPrice, proforma.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {proforma.notes && (
                <div className="px-4 py-3 bg-crm-g50 border-t border-crm-g100 text-xs text-crm-g600">
                  <span className="font-bold text-crm-g700 ml-1">توضیحات سند:</span>
                  {proforma.notes}
                </div>
              )}
            </div>

            )}
        {workspace==='customer'&&<section className="grid gap-4 lg:grid-cols-2">{/* Buyer & Linked Customer Card */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-crm-g800 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-crm-g400" />
                  مشخصات خریدار
                </span>
                {linkedContact && (
                  <button
                    type="button"
                    onClick={() => onOpenDossier('contact', linkedContact.id)}
                    className="text-[11px] font-semibold text-[#E56B1E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>پرونده کامل مشتری</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
              <div className="text-sm font-bold text-crm-g900">{proforma.buyer?.name}</div>
              {proforma.buyer?.companyName && (
                <div className="text-xs text-crm-g500">{proforma.buyer.companyName}</div>
              )}
              <QuickCommRow
                mobile={proforma.buyer?.mobile || proforma.buyer?.phone || linkedContact?.mobile}
                recipientName={proforma.buyer?.name || 'خریدار'}
                contactId={linkedContact?.id}
                onQuickSmsSent={onRefresh}
                onShowToast={onShowToast}
              />
            </div>

            
          <div className="bg-white border rounded-xl p-4 space-y-3"><h2 className="font-bold text-sm">درخواست مرجع و منشأ فروش</h2><p className="text-sm">{proforma.source==='website_sanatpish'?'سایت صنعت پیش':'ثبت داخلی CRM؛ کانال دقیق فقط از درخواست مرتبط مشخص می‌شود'}</p>
          {relatedInquiry?<><p className="text-sm">شماره درخواست: {relatedInquiry.code||relatedInquiry.id}</p><p className="text-xs text-crm-g600">کانال: {({website_sanatpish:'سایت',in_person:'حضوری',phone:'تلفنی',whatsapp:'واتساپ',forza:'فورزا'} as Record<string,string>)[relatedInquiry.channel||'']||'سایر / نامشخص'}</p></>:<p className="text-xs text-crm-g500">درخواست یکتای مرتبط در داده‌های قابل مشاهده یافت نشد؛ اتصال حدسی انجام نمی‌شود.</p>}
          {proforma.externalInquiryId&&<p className="text-xs break-all">شناسه درخواست سایت: {proforma.externalInquiryId}</p>}
          {!linkedContact&&<p className="text-xs text-crm-warning">پرونده مشتری با شناسه پایدار یافت نشد؛ شماره تماس به‌تنهایی ملاک اتصال نیست.</p>}
          </div></section>}
        {workspace==='delivery'&&<section className="grid gap-4 lg:grid-cols-2 items-start">
          <div className="bg-white border rounded-xl p-4 md:p-5 space-y-4"><h2 className="font-bold text-base">ارسال و پاسخ مشتری</h2>
            <p className="text-sm text-crm-g600">وضعیت: {STATUS_LABELS[proforma.status]||'نامشخص'}</p>
            {proforma.source==='website_sanatpish'&&proforma.externalInquiryId&&canEdit&&flow.draft&&<button type="button" disabled={busyAction!==null} onClick={()=>void handleSendWebsite()} className="min-h-11 w-full rounded-lg bg-[#E56B1E] text-white font-semibold text-sm">ارسال پاسخ به درخواست سایت</button>}
            {canEdit&&flow.canShare&&<button type="button" disabled={busyAction!==null} onClick={()=>void handleCopyPublicShareLink()} className="min-h-11 w-full rounded-lg border border-crm-brand-line text-[#A74813] font-semibold text-sm">ایجاد یا کپی لینک مشاهده مشتری</button>}
            {shareUrl&&<label className="block text-xs">لینک اختصاصی<input dir="ltr" readOnly value={shareUrl} onFocus={e=>e.currentTarget.select()} className="w-full min-h-11 mt-1 rounded border px-2 text-xs"/></label>}
            {proforma.customerDecidedAt&&<p className="text-xs text-crm-g600">آخرین پاسخ: {formatExactPersianDateTime(proforma.customerDecidedAt)}</p>}
            {proforma.customerDecisionNote&&<p className="text-sm whitespace-pre-wrap">نظر مشتری: {proforma.customerDecisionNote}</p>}
            <p className="text-xs text-crm-g500">ایجاد لینک به معنی مشاهده یا دریافت پیام توسط مشتری نیست.</p>
          </div>
          <div className="bg-white border rounded-xl p-4 md:p-5 space-y-4"><h2 className="font-bold text-base">تبدیل به سفارش</h2>
            {linkedOrder?<button type="button" onClick={()=>onOpenDossier('order',linkedOrder.id)} className="min-h-11 w-full rounded-lg bg-[#E56B1E] text-white font-semibold text-sm">باز کردن سفارش مرتبط</button>:flow.canConvert&&canOrder?<><label className="block text-sm">روش پرداخت واقعی<select value={paymentMethod} disabled={paymentLocked} onChange={e=>setPaymentMethod(e.target.value as PaymentMethodType|'')} className="mt-1 w-full min-h-11 border rounded-lg bg-white px-3"><option value="">انتخاب روش پرداخت</option>{paymentOptions.map(m=><option key={m} value={m}>{({cash:'نقدی',credit:'اعتباری',check:'چک'})[m]}</option>)}</select></label><p className="text-xs text-crm-g500">انتخاب روش پرداخت به معنی تأیید مالی یا رزرو اعتبار نیست.</p><button disabled={busyAction!==null||!paymentMethod||!paymentOptions.includes(paymentMethod)} type="button" onClick={()=>void handleConvertToOrder()} className="min-h-11 w-full rounded-lg bg-[#E56B1E] text-white font-semibold text-sm disabled:opacity-40">ثبت سفارش از پیش‌فاکتور</button></>:<p className="text-sm text-crm-g500">تبدیل به سفارش فقط پس از تأیید معتبر مشتری و با مجوز ثبت سفارش امکان‌پذیر است.</p>}
          </div>
        </section>}
        {workspace==='revision'&&<section className="grid gap-4 lg:grid-cols-2"><div className="bg-white border rounded-xl p-4 space-y-3"><h2 className="font-bold text-sm">اصلاح و عملیات سند</h2>
          {canEdit&&flow.canRevise?(
              <div className="pt-2 border-t border-crm-g100">
                <button
                  type="button"
                  onClick={() => setShowRevisionForm((v) => !v)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-crm-g200 text-xs font-semibold text-crm-g700 hover:bg-crm-g50 cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5 text-[#E56B1E]" />
                  <span>ثبت نسخه اصلاحی</span>
                </button>
                {showRevisionForm && (
                  <form onSubmit={handleCreateRevision} className="mt-2.5 p-2.5 bg-crm-g50 border border-crm-g200 rounded space-y-2">
                    <input
                      type="text"
                      value={revisionReason}
                      onChange={(e) => setRevisionReason(e.target.value)}
                      placeholder="علت صدور نسخه اصلاحی (مثلاً تغییر تعداد یا تخفیف)..."
                      className="w-full text-xs bg-white border border-crm-g200 rounded px-2.5 py-1.5"
                      required
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setShowRevisionForm(false)} className="text-xs text-crm-g500 cursor-pointer">
                        انصراف
                      </button>
                      <button type="submit" disabled={busyAction === 'revision'} className="px-3 py-1 rounded bg-[#2E2F33] text-white text-xs font-semibold cursor-pointer">
                        ذخیره نسخه
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ):<p className="text-xs text-crm-g500">اصلاح در وضعیت فعلی یا با سطح دسترسی شما مجاز نیست.</p>}
          {canEdit&&flow.draft&&!anyOrder&&['IRR','TOMAN'].includes(proforma.currency)&&<button type="button" disabled={busyAction!==null} onClick={()=>void handleConvertCurrency()} className="min-h-11 w-full rounded-lg border text-sm">تبدیل واحد به {proforma.currency==='TOMAN'?'ریال':'تومان'}</button>}
          {canReorder&&<button type="button" disabled={busyAction!==null} onClick={()=>void handleDuplicateProforma()} className="min-h-11 w-full rounded-lg border text-sm">ساخت پیش‌فاکتور جدید از این سند</button>}
        </div><div className="space-y-3">{/* Version History Card */}
            {versions.length > 0 && (
              <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-2.5">
                <h3 className="text-xs font-bold text-crm-g800 flex items-center gap-1.5">
                  <GitBranch className="w-4 h-4 text-crm-g400" />
                  <span>تاریخچه نسخه‌های پیش‌فاکتور ({toPersianDigits(versions.length)})</span>
                </h3>
                <div className="divide-y divide-crm-g100 text-xs">
                  {versions.map((v: any) => (
                    <div key={v.id} className="py-2">
                      <div className="flex justify-between font-semibold text-crm-g800">
                        <span>نسخه v{toPersianDigits(v.versionNumber)}</span>
                        <span className="tabular-nums">{formatCurrency(v.payableAmount, v.currency)}</span>
                      </div>
                      <div className="text-[11px] text-crm-g500 mt-0.5">{v.changeReason || v.reason || 'علت ثبت نشده'}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div></section>}
        {workspace==='history'&&<section className="space-y-4"><DossierInlineComposer
              entityType="proforma"
              entityId={proforma.id}
              contactId={linkedContact?.id}
              personName={proforma.buyer?.name}
              personMobile={proforma.buyer?.mobile || linkedContact?.mobile}
              proformaId={proforma.id}
              onChanged={onRefresh}
              onShowToast={onShowToast}
            />

            
<UnifiedTimelineFeed
              items={unifiedFeed}
              pinnedNotes={pfNotes.filter((n) => n.isPinned)}
              onTogglePinNote={async (note) => {
                await crmApi.updateDossierNote(note.id, { isPinned: !note.isPinned });
                await onRefresh();
              }}
              onDeleteNote={async (id) => {
                await crmApi.deleteDossierNote(id);
                await onRefresh();
              }}
              onDownloadAttachment={async (att: DossierAttachment) => {
                try {
                  await crmApi.downloadAttachmentBlob(att.id, att.fileName);
                } catch (err: any) {
                  onShowToast(err?.message || 'خطا در دانلود پیوست', 'error');
                }
              }}
              onDeleteAttachment={async (id) => {
                await crmApi.deleteAttachment(id);
                await onRefresh();
              }}
            />
          </section>}
      </div></div>

      {/* Official Qateh Seram Proforma Print/Preview Overlay */}
      {showOfficialPrint && (
        <div className="fixed inset-0 z-50 bg-crm-g900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="bg-[#2E2F33] text-white px-5 py-3 flex items-center justify-between">
              <span className="text-sm font-bold">
                پیش‌نمایش پیش‌فاکتور CRM #{toPersianDigits(proforma.proformaSerial)}
              </span>
              <button
                type="button"
                onClick={() => setShowOfficialPrint(false)}
                className="p-1 text-crm-g300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-6 bg-crm-g100">
              <OfficialProformaDocument
                proforma={proforma}
                seller={bootstrap.sellerProfile}
                mode="proforma"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
