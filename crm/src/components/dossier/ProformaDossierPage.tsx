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
  DollarSign,
} from 'lucide-react';
import {
  CrmBootstrapData,
  DossierAttachment,
  DossierEntityType,
  ProformaItem,
  AuthenticatedSession,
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
import { SalesCycleFlow, SalesCycleState } from '../../components/modules/SalesCycleFlow';

interface ProformaDossierPageProps {
  proforma: ProformaItem;
  bootstrap: CrmBootstrapData;
  session: AuthenticatedSession;
  isPinned: boolean;
  onTogglePin: () => void;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onOpenDossier: (type: DossierEntityType, id: string) => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

const STATUS_LABELS: Record<string, string> = {
  inquiry_new: 'استعلام جدید',
  proforma_draft: 'پیش‌نویس پیش‌فاکتور',
  proforma_sent: 'ارسال‌شده برای مشتری',
  draft: 'پیش‌نویس',
  sent: 'ارسال‌شده برای مشتری',
  customer_approved: 'تاییدشده توسط مشتری',
  revision_requested: 'نیازمند اصلاح',
  cart_ready: 'آماده پرداخت در سبد',
  payment_completed: 'پرداخت تکمیل‌شده',
  final_invoice_issued: 'فاکتور نهایی صادر شده',
  rejected: 'ردشده',
  expired: 'منقضی‌شده',
};

export default function ProformaDossierPage({
  proforma,
  bootstrap,
  session,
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
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'credit' | 'check' | null>(null);
  const [paidAmount, setPaidAmount] = useState<number | null>(null);
  const [paymentReference, setPaymentReference] = useState('');

  const linkedContact = useMemo(
    () =>
      bootstrap.contacts.find(
        (c) =>
          (proforma.contactId && c.id === proforma.contactId) ||
          (proforma.buyer?.mobile && c.mobile === proforma.buyer.mobile)
      ) || null,
    [bootstrap.contacts, proforma]
  );

  const versions = useMemo(
    () => (bootstrap.proformaVersions || []).filter((v: any) => v.proformaId === proforma.id),
    [bootstrap.proformaVersions, proforma.id]
  );

  const linkedOrder = useMemo(() => {
    if (!proforma.contactId) return null;
    const matches = (bootstrap.orders || []).filter((order: any) => order.proformaId === proforma.id && order.contactId === proforma.contactId);
    return matches.length === 1 ? matches[0] : null;
  }, [bootstrap.orders, proforma.id, proforma.contactId]);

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
        details: v.reason || `مبلغ: ${formatCurrency(v.payableAmount, v.currency)}`,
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
    if (!revisionReason.trim()) return;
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
    setBusyAction('order');
    try {
      const res = await crmApi.createOrderFromProforma(proforma.id, {});
      await onRefresh();
      onShowToast(`سفارش ${res.data.orderNumber} از پیش‌فاکتور ایجاد شد.`);
      onOpenDossier('order', res.data.id);
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در تبدیل به سفارش', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateDraft = async () => {
    setBusyAction('draft');
    try {
      const res = await crmApi.reorderToProforma({
        sourceType: 'proforma',
        sourceId: proforma.id,
        repriceWithCurrentList: false,
      });
      await onRefresh();
      onShowToast(`پیش‌فاکتور پیش‌نویس #${toPersianDigits(res.data.proformaSerial)} ساخته شد.`);
      onOpenDossier('proforma', res.data.id);
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ایجاد پیش‌نویس', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmPayment = async () => {
    if (!paymentMethod) {
      onShowToast('روش پرداخت را انتخاب کنید.', 'error');
      return;
    }
    if (!paidAmount || !Number.isFinite(paidAmount) || paidAmount <= 0) {
      onShowToast('مبلغ پرداخت معتبر نیست.', 'error');
      return;
    }
    setBusyAction('payment');
    try {
      await crmApi.confirmProformaPayment(proforma.id, {
        paymentMethod,
        paidAmount,
        paymentReference: paymentReference || undefined,
      });
      await onRefresh();
      setShowPaymentDialog(false);
      onShowToast(`پرداخت به مبلغ ${new Intl.NumberFormat('fa-IR').format(paidAmount)} با روش ${paymentMethod} تایید شد.`);
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در تایید پرداخت', 'error');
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

  const handleCopyPublicShareLink = async () => {
    setBusyAction('share');
    try {
      const res = await crmApi.generateProformaShareLink(proforma.id);
      const token = res.shareToken || res.data?.shareToken || '';
      const publicUrl = `${window.location.origin}/?proformaShare=${token}`;
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(publicUrl);
      }
      await onRefresh();
      onShowToast('لینک اختصاصی مشاهده و تایید آنلاین پیش‌فاکتور کپی شد (بدون نیاز به لاگین مشتری).');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ایجاد لینک اشتراک‌گذاری', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-[#f4f6f9] min-h-0 overflow-hidden" dir="rtl">
      <DossierTopBar
        sectionLabel="استعلام و پیش‌فاکتور"
        title={`پیش‌فاکتور #${toPersianDigits(proforma.proformaSerial)}`}
        subtitle={`${proforma.buyer?.name || 'خریدار'} · ${STATUS_LABELS[proforma.status] || proforma.status} · ${formatCurrency(proforma.payableAmount, proforma.currency)}`}
        isPinned={isPinned}
        onTogglePin={onTogglePin}
        onBack={onBack}
        actions={
          <>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleCopyPublicShareLink()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-teal-200 bg-teal-50 text-teal-900 hover:bg-teal-100 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              {busyAction === 'share' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E56B1E]" />
              ) : (
                <ExternalLink className="w-3.5 h-3.5 text-[#E56B1E]" />
              )}
              <span>کپی لینک تایید آنلاین مشتری</span>
            </button>

            <button
              type="button"
              onClick={() => setShowOfficialPrint(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-[#1c2841]" />
              <span>سند رسمی قطعه سرام</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleConvertCurrency()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:border-[#E56B1E] hover:text-[#E56B1E] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>تبدیل به {proforma.currency === 'TOMAN' ? 'ریال' : 'تومان'}</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleDuplicateProforma()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:border-[#E56B1E] hover:text-[#E56B1E] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {busyAction === 'reorder' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Repeat className="w-3.5 h-3.5" />}
              <span>تکرار پیش‌فاکتور</span>
            </button>

            {linkedOrder ? (
              <button
                type="button"
                onClick={() => onOpenDossier('order', linkedOrder.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1c2841] text-white text-xs font-semibold hover:bg-[#263659] cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-300" />
                <span>مشاهده سفارش {linkedOrder.orderNumber}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleConvertToOrder()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#E56B1E] hover:bg-[#c85612] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {busyAction === 'order' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShoppingCart className="w-3.5 h-3.5" />}
                <span>تبدیل به سفارش</span>
              </button>
            )}
          </>
        }
      />

      {/* Sales Cycle State Machine */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 mb-5">
        <SalesCycleFlow
          cycle={{
            id: proforma.id,
            proformaId: String(proforma.proformaSerial || proforma.id),
            status: proforma.status as any,
            customerName: proforma.buyer?.name || 'مشتری نامشخص',
            amount: proforma.payableAmount || 0,
            createdAt: proforma.createdAt || new Date().toISOString(),
            updatedAt: proforma.updatedAt || new Date().toISOString(),
            actions: [],
          }}
          userRoles={session.effective?.roleCodes || []}
          onTransition={(actionId) => {
            if (actionId === 'send_proforma') {
              void crmApi.sendProformaToCustomer(proforma.id).then(async () => {
                await onRefresh();
                onShowToast('پیش‌فاکتور به مشتری ارسال شد.');
              }).catch((err) => onShowToast(err?.message || 'خطا در ارسال پیش‌فاکتور', 'error'));
            } else if (actionId === 'complete_payment') {
              // Require explicit payment method and amount — no cash fallback, no full-payment assumption
              setPaymentMethod(null);
              setPaidAmount(null);
              setPaymentReference('');
              setShowPaymentDialog(true);
            } else if (actionId === 'issue_final_invoice') {
              void crmApi.issueFinalInvoice(proforma.id, true).then(async () => {
                await onRefresh();
                onShowToast('فاکتور نهایی صادر شد.');
              }).catch((err) => onShowToast(err?.message || 'خطا در صدور فاکتور', 'error'));
            } else if (actionId === 'convert_to_order') {
              void handleConvertToOrder();
            } else if (actionId === 'create_draft') {
              void handleCreateDraft();
            } else if (actionId === 'renew_proforma') {
              void handleDuplicateProforma();
            } else {
              // Unknown actions are silently ignored - no placeholder toasts
            }
          }}
          onViewDetail={(proformaId) => onOpenDossier('proforma', proformaId)}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* RIGHT RAIL */}
          <aside className="lg:col-span-4 space-y-4">
            {/* Financial Breakdown Card */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-slate-400" />
                  <span>خلاصه مالی پیش‌فاکتور</span>
                </h3>
                {isLocked && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                    <Lock className="w-3 h-3" />
                    قیمت قفل‌شده
                  </span>
                )}
              </div>

              <div className="divide-y divide-slate-100 text-xs">
                <div className="py-1.5 flex justify-between">
                  <span className="text-slate-500">جمع کل اقلام</span>
                  <span className="font-semibold text-slate-800 tabular-nums">
                    {formatCurrency(proforma.subtotal, proforma.currency)}
                  </span>
                </div>
                {proforma.discount > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-slate-500">تخفیف</span>
                    <span className="font-semibold text-rose-600 tabular-nums">
                      -{formatCurrency(proforma.discount, proforma.currency)}
                    </span>
                  </div>
                )}
                {proforma.additions > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-slate-500">اضافات / حمل</span>
                    <span className="font-semibold text-slate-800 tabular-nums">
                      +{formatCurrency(proforma.additions, proforma.currency)}
                    </span>
                  </div>
                )}
                <div className="py-1.5 flex justify-between">
                  <span className="text-slate-500">
                    ارزش افزوده ({proforma.taxEnabled ? `${toPersianDigits(proforma.taxPercent)}٪` : 'معاف'})
                  </span>
                  <span className="font-semibold text-slate-800 tabular-nums">
                    {formatCurrency(proforma.taxAmount, proforma.currency)}
                  </span>
                </div>
                <div className="py-2 flex justify-between text-sm">
                  <span className="font-bold text-slate-900">مبلغ قابل پرداخت</span>
                  <span className="font-extrabold text-[#E56B1E] tabular-nums">
                    {formatCurrency(proforma.payableAmount, proforma.currency)}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">تاریخ صدور</span>
                  <span className="font-medium text-slate-800 tabular-nums">{toPersianDigits(proforma.issueDateJalali)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">اعتبار پیش‌فاکتور تا</span>
                  <span className="font-medium text-slate-800 tabular-nums">
                    {formatExactPersianDateTime(proforma.priceValidityDate) || toPersianDigits(proforma.validUntilJalali)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">مهر روی پیش‌فاکتور</span>
                  <span className="font-medium text-slate-600">بدون مهر (طبق الگوی رسمی قطعه سرام)</span>
                </div>
              </div>

              {/* Create Revision Control */}
              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowRevisionForm((v) => !v)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5 text-[#E56B1E]" />
                  <span>ثبت نسخه اصلاحی (Revision)</span>
                </button>
                {showRevisionForm && (
                  <form onSubmit={handleCreateRevision} className="mt-2.5 p-2.5 bg-slate-50 border border-slate-200 rounded space-y-2">
                    <input
                      type="text"
                      value={revisionReason}
                      onChange={(e) => setRevisionReason(e.target.value)}
                      placeholder="علت صدور نسخه اصلاحی (مثلاً تغییر تعداد یا تخفیف)..."
                      className="w-full text-xs bg-white border border-slate-200 rounded px-2.5 py-1.5"
                      required
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setShowRevisionForm(false)} className="text-xs text-slate-500 cursor-pointer">
                        انصراف
                      </button>
                      <button type="submit" disabled={busyAction === 'revision'} className="px-3 py-1 rounded bg-[#1c2841] text-white text-xs font-semibold cursor-pointer">
                        ذخیره نسخه
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Payment Confirmation Dialog — requires explicit method and amount, no cash fallback */}
              {showPaymentDialog && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <DollarSign className="w-4 h-4 text-[#E56B1E]" />
                    <span>تایید پرداخت پیش‌فاکتور</span>
                  </h4>
                  <form onSubmit={(e) => { e.preventDefault(); handleConfirmPayment(); }} className="space-y-2">
                    <div className="flex gap-2">
                      <select
                        value={paymentMethod || ''}
                        onChange={(e) => setPaymentMethod(e.target.value as 'cash' | 'credit' | 'check')}
                        className="flex-1 text-xs bg-white border border-slate-200 rounded px-2 py-1.5"
                        required
                      >
                        <option value="">انتخاب روش پرداخت</option>
                        <option value="cash">نقدی</option>
                        <option value="credit">اعتباری</option>
                        <option value="check">چک</option>
                      </select>
                      <input
                        type="number"
                        value={paidAmount ?? ''}
                        onChange={(e) => setPaidAmount(e.target.value ? Number(e.target.value) : null)}
                        placeholder="مبلغ"
                        className="flex-1 text-xs bg-white border border-slate-200 rounded px-2 py-1.5"
                        required
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-1">مرجع پرداخت (اختیاری)</label>
                      <input
                        type="text"
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder="شماره مرجع / شماره چک / کد پیگیری"
                        className="w-full text-xs bg-white border border-slate-200 rounded px-2 py-1.5"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowPaymentDialog(false)}
                        className="text-xs text-slate-500 cursor-pointer hover:text-slate-700"
                      >
                        انصراف
                      </button>
                      <button
                        type="submit"
                        disabled={busyAction === 'payment' || !paymentMethod || !paidAmount}
                        className={`px-3 py-1 rounded text-white text-xs font-semibold cursor-pointer ${!paymentMethod || !paidAmount ? 'bg-slate-300 cursor-not-allowed' : 'bg-[#E56B1E] hover:bg-[#c85612]'}`}
                      >
                        {busyAction === 'payment' ? 'در حال تایید...' : 'تایید پرداخت'}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>

            {/* Buyer & Linked Customer Card */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-slate-400" />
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
              <div className="text-sm font-bold text-slate-900">{proforma.buyer?.name}</div>
              {proforma.buyer?.companyName && (
                <div className="text-xs text-slate-500">{proforma.buyer.companyName}</div>
              )}
              <QuickCommRow
                mobile={proforma.buyer?.mobile || proforma.buyer?.phone || linkedContact?.mobile}
                recipientName={proforma.buyer?.name || 'خریدار'}
                contactId={linkedContact?.id}
                onQuickSmsSent={onRefresh}
                onShowToast={onShowToast}
              />
            </div>

            {/* Version History Card */}
            {versions.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
                <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <GitBranch className="w-4 h-4 text-slate-400" />
                  <span>تاریخچه نسخه‌های پیش‌فاکتور ({toPersianDigits(versions.length)})</span>
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {versions.map((v: any) => (
                    <div key={v.id} className="py-2">
                      <div className="flex justify-between font-semibold text-slate-800">
                        <span>نسخه v{toPersianDigits(v.versionNumber)}</span>
                        <span className="tabular-nums">{formatCurrency(v.payableAmount, v.currency)}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{v.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>

          {/* LEFT MAIN WORKSPACE */}
          <main className="lg:col-span-8 space-y-5">
            {/* Proforma Items Table */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-800">
                  اقلام پیش‌فاکتور ({toPersianDigits(proforma.items.length)} ردیف)
                </h3>
                <span className="text-[11px] text-slate-500">واحد: {currencyLabel}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">#</th>
                      <th className="py-2.5 px-3 font-semibold">شرح کالا / کد</th>
                      <th className="py-2.5 px-3 font-semibold text-center">تعداد</th>
                      <th className="py-2.5 px-3 font-semibold text-left">فی واحد</th>
                      <th className="py-2.5 px-3 font-semibold text-center">تخفیف</th>
                      <th className="py-2.5 px-3 font-semibold text-left">مبلغ کل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {proforma.items.map((item, idx) => (
                      <tr key={item.id || idx} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 text-slate-400 tabular-nums">{toPersianDigits(idx + 1)}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{item.title}</div>
                          {item.sku && <div className="text-[11px] font-mono text-slate-400">{item.sku}</div>}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums">
                          {toPersianDigits(item.quantity)} {item.unit}
                        </td>
                        <td className="py-2.5 px-3 text-left tabular-nums text-slate-700">
                          {formatCurrency(item.unitPrice, proforma.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums text-slate-600">
                          {item.discountPercent ? `${toPersianDigits(item.discountPercent)}٪` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-left tabular-nums font-bold text-slate-900">
                          {formatCurrency(item.totalPrice, proforma.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {proforma.notes && (
                <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 text-xs text-slate-600">
                  <span className="font-bold text-slate-700 ml-1">توضیحات سند:</span>
                  {proforma.notes}
                </div>
              )}
            </div>

            <DossierInlineComposer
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
          </main>
        </div>
      </div>

      {/* Official Qateh Seram Proforma Print/Preview Overlay */}
      {showOfficialPrint && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="bg-[#1c2841] text-white px-5 py-3 flex items-center justify-between">
              <span className="text-sm font-bold">
                پیش‌نمایش رسمی پیش‌فاکتور قطعه سرام #{toPersianDigits(proforma.proformaSerial)}
              </span>
              <button
                type="button"
                onClick={() => setShowOfficialPrint(false)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-6 bg-slate-100">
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
