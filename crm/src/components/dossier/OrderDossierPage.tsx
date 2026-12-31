import React, { useState, useMemo } from 'react';
import {
  Package,
  CreditCard,
  Truck,
  Warehouse,
  RotateCcw,
  FileCheck2,
  Repeat,
  User,
  ExternalLink,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Loader2,
  Plus,
} from 'lucide-react';
import {
  CrmBootstrapData,
  DossierAttachment,
  DossierEntityType,
} from '../../types';
import { crmApi } from '../../services/crmApi';
import { convertCurrency, formatCurrency, toPersianDigits } from '../../utils/persian';
import {
  CustomFieldsCard,
  DossierInlineComposer,
  DossierTopBar,
  formatFileSizeFa,
  QuickCommRow,
  UnifiedFeedItem,
  UnifiedTimelineFeed,
} from './DossierSharedBlocks';
import { OrderFulfillmentPipeline } from '../../components/modules/OrderFulfillmentPipeline';

interface OrderDossierPageProps {
  order: any;
  bootstrap: CrmBootstrapData;
  session: { effective?: { roleCodes?: string[] } };
  isPinned: boolean;
  onTogglePin: () => void;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onOpenDossier: (type: DossierEntityType, id: string) => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

const FIN_LABELS: Record<string, string> = {
  unpaid: 'پرداخت‌نشده',
  partial: 'پرداخت جزئی',
  paid: 'تسویه‌شده',
  credit_approved: 'تایید اعتبار',
};

const SUPPLY_LABELS: Record<string, string> = {
  pending: 'در انتظار بررسی انبار',
  checking: 'در حال بررسی موجودی',
  shortage: 'کسری موجودی',
  ready: 'آماده تحویل',
};

const SHIP_LABELS: Record<string, string> = {
  not_shipped: 'ارسال‌نشده',
  partially_shipped: 'ارسال جزئی',
  delivered: 'تحویل کامل',
  delayed: 'دارای تأخیر',
};

export default function OrderDossierPage({
  order,
  bootstrap,
  session,
  isPinned,
  onTogglePin,
  onBack,
  onRefresh,
  onOpenDossier,
  onShowToast,
}: OrderDossierPageProps) {
  const [activeSubPanel, setActiveSubPanel] = useState<null | 'payment' | 'supply' | 'shipment' | 'return'>(null);
  const [reordering, setReordering] = useState(false);
  const [issuingInvoice, setIssuingInvoice] = useState(false);
  const [includeStamp, setIncludeStamp] = useState(false);
  const [savingAction, setSavingAction] = useState(false);

  // Payment quick form
  const [payAmount, setPayAmount] = useState(String(order.payableAmount || 0));
  const [payMethod, setPayMethod] = useState('');
  const [payRef, setPayRef] = useState('');

  // Shipment quick form
  const [carrierName, setCarrierName] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [shipPartial, setShipPartial] = useState(false);

  // Supply quick form
  const [supplyTitle, setSupplyTitle] = useState(order.items?.[0]?.title || '');
  const [supplyQty, setSupplyQty] = useState(String(order.items?.[0]?.quantity || 1));

  // Return quick form
  const [returnReason, setReturnReason] = useState('');
  const [returnRefund, setReturnRefund] = useState('0');

  const linkedContact = useMemo(
    () =>
      bootstrap.contacts.find(
        (c) => Boolean(order.contactId && c.id === order.contactId)
      ) || null,
    [bootstrap.contacts, order]
  );

  const orderPayments = useMemo(
    () => (bootstrap.payments || []).filter((p: any) => p.orderId === order.id),
    [bootstrap.payments, order.id]
  );

  const orderSupply = useMemo(
    () => (bootstrap.supplyRequests || []).filter((s: any) => s.orderId === order.id),
    [bootstrap.supplyRequests, order.id]
  );

  const orderShipments = useMemo(
    () => (bootstrap.shipments || []).filter((s: any) => s.orderId === order.id),
    [bootstrap.shipments, order.id]
  );

  const orderReturns = useMemo(
    () => (bootstrap.returns || []).filter((r: any) => r.orderId === order.id),
    [bootstrap.returns, order.id]
  );

  const orderInvoice = useMemo(() => {
    if (!order.contactId) return null;
    const customerInvoices = bootstrap.finalInvoices.filter((invoice) => invoice.contactId === order.contactId);
    if (order.finalInvoiceId) return customerInvoices.find((invoice) => invoice.id === order.finalInvoiceId) || null;
    if (order.externalOrderId) {
      const externalMatches = customerInvoices.filter((invoice: any) => invoice.externalOrderId === order.externalOrderId);
      if (externalMatches.length === 1) return externalMatches[0];
      if (externalMatches.length > 1) return null;
    }
    if (!order.proformaId) return null;
    const ordersForProforma = (bootstrap.orders || []).filter((candidate: any) => candidate.proformaId === order.proformaId);
    if (ordersForProforma.length !== 1) return null;
    const proformaMatches = customerInvoices.filter((invoice: any) => invoice.proformaId === order.proformaId);
    return proformaMatches.length === 1 ? proformaMatches[0] : null;
  }, [bootstrap.finalInvoices, bootstrap.orders, order]);

  const orderNotes = useMemo(
    () =>
      (bootstrap.dossierNotes || []).filter(
        (n) => n.entityType === 'order' && n.entityId === order.id
      ),
    [bootstrap.dossierNotes, order.id]
  );

  const orderAttachments = useMemo(
    () =>
      (bootstrap.attachments || []).filter(
        (a) => a.entityType === 'order' && a.entityId === order.id
      ),
    [bootstrap.attachments, order.id]
  );

  const approvedPayments = orderPayments.filter((payment: any) => payment.verificationStatus === 'approved');
  const convertedPayments = approvedPayments.map((payment: any) => convertCurrency(payment.amount, payment.currency, order.currency));
  const unclassifiedPaymentCount = convertedPayments.filter((amount) => amount === null).length;
  const verifiedPaid = convertedPayments.reduce((sum: number, amount) => sum + (amount ?? 0), 0);
  const remainingAmount = unclassifiedPaymentCount > 0 ? NaN : Math.max(0, (Number(order.payableAmount) || 0) - verifiedPaid);

  const unifiedFeed = useMemo<UnifiedFeedItem[]>(() => {
    const out: UnifiedFeedItem[] = [];
    for (const h of order.history || []) {
      out.push({
        id: `oh-${h.id}`,
        category: 'document',
        title: h.action,
        details: h.note,
        actor: h.actor || 'سیستم',
        timestamp: h.timestamp,
        sortKey: order.updatedAt || order.createdAt || '2000-01-01',
      });
    }
    for (const p of orderPayments) {
      out.push({
        id: `opay-${p.id}`,
        category: 'finance',
        title: `پرداخت ${formatCurrency(p.amount, p.currency)} (${p.method})`,
        details: `وضعیت: ${p.verificationStatus === 'approved' ? 'تاییدشده' : p.verificationStatus === 'rejected' ? 'ردشده' : 'در انتظار تایید مالی'}`,
        actor: p.recordedBy || 'فروش/مالی',
        timestamp: new Date(p.createdAt).toLocaleString('fa-IR'),
        sortKey: p.createdAt,
      });
    }
    for (const sh of orderShipments) {
      out.push({
        id: `osh-${sh.id}`,
        category: 'document',
        title: `مرسوله ${sh.carrierName || sh.method} ${sh.trackingCode ? `(${sh.trackingCode})` : ''}`,
        details: `وضعیت ارسال: ${sh.status}${sh.isPartial ? ' · ارسال جزئی' : ''}`,
        actor: sh.createdBy || 'انبار/ارسال',
        timestamp: new Date(sh.createdAt).toLocaleString('fa-IR'),
        sortKey: sh.createdAt,
      });
    }
    for (const n of orderNotes) {
      out.push({
        id: `onote-${n.id}`,
        category: 'note',
        title: n.isPinned ? 'یادداشت پین‌شده سفارش' : 'یادداشت سفارش',
        details: n.content,
        actor: n.authorName,
        timestamp: new Date(n.createdAt).toLocaleString('fa-IR'),
        sortKey: n.createdAt,
        isPinned: n.isPinned,
        noteRecord: n,
      });
    }
    for (const att of orderAttachments) {
      out.push({
        id: `oatt-${att.id}`,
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
  }, [order, orderPayments, orderShipments, orderNotes, orderAttachments]);

  const handleReorder = async () => {
    setReordering(true);
    try {
      const res = await crmApi.reorderToProforma({
        sourceType: 'order',
        sourceId: order.id,
        repriceWithCurrentList: true,
      });
      await onRefresh();
      onShowToast(`پیش‌فاکتور تکراری #${toPersianDigits(res.data.proformaSerial)} ساخته شد.`);
      onOpenDossier('proforma', res.data.id);
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در تکرار سفارش', 'error');
    } finally {
      setReordering(false);
    }
  };

  const handleIssueInvoice = async () => {
    setIssuingInvoice(true);
    try {
      const res = await crmApi.issueOrderFinalInvoice(order.id, includeStamp);
      await onRefresh();
      onShowToast(`فاکتور نهایی #${toPersianDigits(res.data.invoiceSerial)} صادر شد.`);
    } catch (err: any) {
      onShowToast(err?.message || 'امکان صدور فاکتور نهایی وجود ندارد.', 'error');
    } finally {
      setIssuingInvoice(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payMethod) {
      onShowToast('روش پرداخت را صریحاً انتخاب کنید.', 'error');
      return;
    }
    if (order.currency !== 'IRR' && order.currency !== 'TOMAN') {
      onShowToast('ثبت پرداخت ممکن نیست؛ ارز سفارش مشخص نیست.', 'error');
      return;
    }
    setSavingAction(true);
    try {
      await crmApi.recordPayment({
        orderId: order.id,
        contactId: order.contactId,
        customerName: order.customerName,
        method: payMethod,
        amount: Number(payAmount) || 0,
        currency: order.currency,
        referenceNumber: payRef.trim() || undefined,
      });
      setActiveSubPanel(null);
      setPayRef('');
      setPayMethod('');
      await onRefresh();
      onShowToast('پرداخت ثبت شد و در انتظار تایید واحد مالی است.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت پرداخت', 'error');
    } finally {
      setSavingAction(false);
    }
  };

  const handleCreateSupply = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAction(true);
    try {
      await crmApi.createSupplyRequest({
        orderId: order.id,
        title: supplyTitle.trim() || 'اقلام سفارش',
        requestedQty: Number(supplyQty) || 1,
      });
      setActiveSubPanel(null);
      await onRefresh();
      onShowToast('درخواست تأمین انبار ثبت شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت درخواست تأمین', 'error');
    } finally {
      setSavingAction(false);
    }
  };

  const handleCreateShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAction(true);
    try {
      await crmApi.createShipment({
        orderId: order.id,
        method: 'freight',
        carrierName: carrierName.trim() || 'باربری',
        trackingCode: trackingCode.trim() || undefined,
        isPartial: shipPartial,
      });
      setActiveSubPanel(null);
      setCarrierName('');
      setTrackingCode('');
      await onRefresh();
      onShowToast('مرسوله ارسال با موفقیت ثبت شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت ارسال', 'error');
    } finally {
      setSavingAction(false);
    }
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnReason.trim()) return;
    setSavingAction(true);
    try {
      await crmApi.createReturn({
        type: 'partial_return',
        orderId: order.id,
        invoiceId: orderInvoice?.id,
        contactId: order.contactId,
        customerName: order.customerName,
        reasonDetails: returnReason.trim(),
        refundAmount: Number(returnRefund) || 0,
      });
      setActiveSubPanel(null);
      setReturnReason('');
      await onRefresh();
      onShowToast('درخواست مرجوعی بدون حذف سابقه فروش ثبت شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت مرجوعی', 'error');
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-[#f4f6f9] min-h-0 overflow-hidden" dir="rtl">
      <DossierTopBar
        sectionLabel="سفارش‌ها و ارسال"
        title={`سفارش ${order.orderNumber}`}
        subtitle={`${order.customerName} · ${formatCurrency(order.payableAmount, order.currency)}`}
        isPinned={isPinned}
        onTogglePin={onTogglePin}
        onBack={onBack}
        actions={
          <>
            <button
              type="button"
              onClick={() => void handleReorder()}
              disabled={reordering}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 bg-white text-slate-700 hover:border-[#E56B1E] hover:text-[#E56B1E] text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {reordering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Repeat className="w-3.5 h-3.5" />}
              <span>تکرار این سفارش</span>
            </button>
            {order.proformaId && (
              <button
                type="button"
                onClick={() => onOpenDossier('proforma', order.proformaId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1c2841] text-white text-xs font-semibold hover:bg-[#263659] cursor-pointer whitespace-nowrap"
              >
                <span>پیش‌فاکتور مرجع</span>
              </button>
            )}
          </>
        }
      />

      {/* 4-Pillar Operational Status Strip */}
      <div className="bg-white border-b border-slate-200 px-4 md:px-6 py-3">
        <div className="max-w-[1440px] mx-auto grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-between">
            <span className="text-slate-500">وضعیت سفارش</span>
            <span className="font-bold text-slate-900">
              {order.status === 'completed' ? 'تکمیل‌شده' : order.status === 'cancelled' ? 'لغوشده' : 'تاییدشده / در جریان'}
            </span>
          </div>
          <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-between">
            <span className="text-slate-500">وضعیت مالی</span>
            <span
              className={`font-bold ${
                order.financialStatus === 'paid' || order.financialStatus === 'credit_approved'
                  ? 'text-emerald-700'
                  : 'text-amber-700'
              }`}
            >
              {FIN_LABELS[order.financialStatus] || order.financialStatus}
            </span>
          </div>
          <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-between">
            <span className="text-slate-500">تأمین انبار</span>
            <span
              className={`font-bold ${
                order.supplyStatus === 'shortage'
                  ? 'text-rose-700'
                  : order.supplyStatus === 'ready'
                  ? 'text-emerald-700'
                  : 'text-slate-800'
              }`}
            >
              {SUPPLY_LABELS[order.supplyStatus] || order.supplyStatus}
            </span>
          </div>
          <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-between">
            <span className="text-slate-500">ارسال و تحویل</span>
            <span
              className={`font-bold ${
                order.shippingStatus === 'delivered'
                  ? 'text-emerald-700'
                  : order.shippingStatus === 'delayed'
                  ? 'text-rose-700'
                  : 'text-slate-800'
              }`}
            >
              {SHIP_LABELS[order.shippingStatus] || order.shippingStatus}
            </span>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* RIGHT RAIL */}
          <aside className="lg:col-span-4 space-y-4">
            {/* Financial & Actions Card */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-slate-400" />
                <span>خلاصه مالی و اقدامات عملیاتی</span>
              </h3>

              <div className="divide-y divide-slate-100 text-xs">
                <div className="py-1.5 flex justify-between">
                  <span className="text-slate-500">مبلغ قابل پرداخت</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {formatCurrency(order.payableAmount, order.currency)}
                  </span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-slate-500">پرداخت تاییدشده مالی</span>
                  <span className="font-bold text-emerald-700 tabular-nums">
                    {formatCurrency(verifiedPaid, order.currency)}
                  </span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-slate-500">مانده تسویه‌نشده</span>
                  <span className="font-bold text-amber-700 tabular-nums">
                    {formatCurrency(remainingAmount, order.currency)}
                  </span>
                </div>
              </div>
              {unclassifiedPaymentCount > 0 && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] leading-5 text-amber-900">{toPersianDigits(unclassifiedPaymentCount)} پرداخت تأییدشده ارز سازگار یا معتبر ندارد؛ ماندهٔ سفارش برای جلوگیری از محاسبهٔ نادرست نامشخص نشان داده شده است.</p>}

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setActiveSubPanel(activeSubPanel === 'payment' ? null : 'payment')}
                  className="px-2.5 py-2 rounded-md border border-slate-200 text-xs font-semibold text-slate-700 hover:border-[#E56B1E] hover:text-[#E56B1E] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>ثبت پرداخت</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubPanel(activeSubPanel === 'supply' ? null : 'supply')}
                  className="px-2.5 py-2 rounded-md border border-slate-200 text-xs font-semibold text-slate-700 hover:border-[#E56B1E] hover:text-[#E56B1E] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Warehouse className="w-3.5 h-3.5" />
                  <span>درخواست انبار</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubPanel(activeSubPanel === 'shipment' ? null : 'shipment')}
                  className="px-2.5 py-2 rounded-md border border-slate-200 text-xs font-semibold text-slate-700 hover:border-[#E56B1E] hover:text-[#E56B1E] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>ثبت مرسوله</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubPanel(activeSubPanel === 'return' ? null : 'return')}
                  className="px-2.5 py-2 rounded-md border border-slate-200 text-xs font-semibold text-rose-700 hover:border-rose-300 hover:bg-rose-50 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>ثبت مرجوعی</span>
                </button>
              </div>

              {/* Final Invoice Block */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                {orderInvoice ? (
                  <div className="p-2.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
                    <span className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      فاکتور نهایی #{toPersianDigits(orderInvoice.invoiceSerial)}
                    </span>
                    <span className="text-[11px]">{orderInvoice.includeStamp ? 'با مهر' : 'بدون مهر'}</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeStamp}
                        onChange={(e) => setIncludeStamp(e.target.checked)}
                      />
                      <span>درج مهر رسمی روی فاکتور نهایی</span>
                    </label>
                    <button
                      type="button"
                      disabled={issuingInvoice}
                      onClick={() => void handleIssueInvoice()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#E56B1E] hover:bg-[#c85612] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {issuingInvoice ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileCheck2 className="w-3.5 h-3.5" />}
                      <span>صدور فاکتور نهایی فروش</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Order Fulfillment Pipeline — warehouse status flow with state machine */}
              <OrderFulfillmentPipeline
                order={{
                  id: order.id,
                  orderNumber: order.orderNumber || order.id,
                  customerName: order.customerName,
                  status: order.status as any,
                  amount: Number(order.payableAmount || 0),
                  itemsCount: order.items?.length || 0,
                  createdAt: order.createdAt || new Date().toISOString(),
                  updatedAt: order.updatedAt || new Date().toISOString(),
                  shipmentStatus: order.shippingStatus as any,
                  paymentStatus: order.financialStatus === 'paid' ? 'approved' : order.financialStatus === 'unpaid' ? 'pending' : 'rejected',
                }}
                userRoles={session.effective?.roleCodes || []}
                onStatusChange={async (orderId, newStatus) => {
                  try {
                    await crmApi.updateOrder(orderId, { status: newStatus });
                    await onRefresh();
                    onShowToast(`وضعیت سفارش به ${newStatus} تغییر یافت.`);
                  } catch (err: any) {
                    onShowToast(err?.message || 'خطا در تغییر وضعیت سفارش', 'error');
                  }
                }}
                onViewDetail={(orderId) => onOpenDossier('order', orderId)}
              />

              {/* Contextual Mini-Forms */}
              {activeSubPanel === 'payment' && (
                <form onSubmit={handleRecordPayment} className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="font-bold text-slate-800">ثبت پرداخت جدید (در انتظار تایید مالی)</div>
                  <input
                    type="number"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="مبلغ"
                    className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 tabular-nums"
                    required
                  />
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5"
                  >
                    <option value="" disabled>روش پرداخت را انتخاب کنید</option>
                    <option value="bank_transfer">کارت به کارت / پایا / شبا</option>
                    <option value="cash">نقدی / کارتخوان</option>
                    <option value="check">چک صیادی</option>
                  </select>
                  <input
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="شماره پیگیری بانکی یا سریال چک..."
                    className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 tabular-nums"
                  />
                  <button
                    type="submit"
                    disabled={savingAction}
                    className="w-full py-1.5 rounded bg-[#1c2841] text-white font-semibold cursor-pointer"
                  >
                    {savingAction ? 'در حال ثبت...' : 'ثبت پرداخت'}
                  </button>
                </form>
              )}

              {activeSubPanel === 'supply' && (
                <form onSubmit={handleCreateSupply} className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="font-bold text-slate-800">استعلام موجودی / درخواست تأمین انبار</div>
                  <input
                    type="text"
                    value={supplyTitle}
                    onChange={(e) => setSupplyTitle(e.target.value)}
                    placeholder="نام کالا..."
                    className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5"
                    required
                  />
                  <input
                    type="number"
                    value={supplyQty}
                    onChange={(e) => setSupplyQty(e.target.value)}
                    placeholder="تعداد درخواستی"
                    className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 tabular-nums"
                    required
                  />
                  <button type="submit" disabled={savingAction} className="w-full py-1.5 rounded bg-[#1c2841] text-white font-semibold cursor-pointer">
                    ارسال به واحد انبار
                  </button>
                </form>
              )}

              {activeSubPanel === 'shipment' && (
                <form onSubmit={handleCreateShipment} className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="font-bold text-slate-800">ثبت مرسوله و بارنامه ارسال</div>
                  <input
                    type="text"
                    value={carrierName}
                    onChange={(e) => setCarrierName(e.target.value)}
                    placeholder="نام باربری / تیپاکس / پیک..."
                    className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5"
                    required
                  />
                  <input
                    type="text"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value)}
                    placeholder="شماره بارنامه / کد رهگیری..."
                    className="w-full bg-white border border-slate-200 rounded px-2.5 py-1.5 tabular-nums"
                  />
                  <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={shipPartial} onChange={(e) => setShipPartial(e.target.checked)} />
                    <span>ارسال جزئی (بخشی از سفارش)</span>
                  </label>
                  <button type="submit" disabled={savingAction} className="w-full py-1.5 rounded bg-[#E56B1E] text-white font-semibold cursor-pointer">
                    ثبت مرسوله
                  </button>
                </form>
              )}

              {activeSubPanel === 'return' && (
                <form onSubmit={handleCreateReturn} className="p-3 rounded-md bg-rose-50/70 border border-rose-200 space-y-2 text-xs">
                  <div className="font-bold text-rose-900">ثبت مرجوعی (بدون حذف سفارش اصلی)</div>
                  <textarea
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    rows={2}
                    placeholder="علت مرجوعی یا اصلاح سفارش..."
                    className="w-full bg-white border border-rose-200 rounded px-2.5 py-1.5"
                    required
                  />
                  <input
                    type="number"
                    value={returnRefund}
                    onChange={(e) => setReturnRefund(e.target.value)}
                    placeholder="مبلغ عودت / بستانکاری"
                    className="w-full bg-white border border-rose-200 rounded px-2.5 py-1.5 tabular-nums"
                  />
                  <button type="submit" disabled={savingAction} className="w-full py-1.5 rounded bg-rose-600 text-white font-semibold cursor-pointer">
                    ثبت درخواست مرجوعی
                  </button>
                </form>
              )}
            </div>

            {/* Linked Customer Card */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-slate-400" />
                  مشتری سفارش
                </span>
                {linkedContact && (
                  <button
                    type="button"
                    onClick={() => onOpenDossier('contact', linkedContact.id)}
                    className="text-[11px] font-semibold text-[#E56B1E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>پرونده مشتری</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
              <div className="text-sm font-bold text-slate-900">{order.customerName}</div>
              {order.deliveryAddress && (
                <p className="text-xs text-slate-500 leading-relaxed">{order.deliveryAddress}</p>
              )}
              <QuickCommRow
                mobile={order.phone || linkedContact?.mobile}
                recipientName={order.customerName}
                contactId={linkedContact?.id}
                onQuickSmsSent={onRefresh}
                onShowToast={onShowToast}
              />
            </div>

            <CustomFieldsCard
              entityType="order"
              entityId={order.id}
              definitions={bootstrap.customFieldDefinitions || []}
              values={order.customFields || {}}
              onChanged={onRefresh}
              onShowToast={onShowToast}
            />
          </aside>

          {/* LEFT MAIN WORKSPACE */}
          <main className="lg:col-span-8 space-y-5">
            {/* Order Line Items Table */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-[#E56B1E]" />
                  <span>اقلام سفارش ({toPersianDigits((order.items || []).length)} ردیف)</span>
                </h3>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  تأمین: {toPersianDigits(orderSupply.length)} · مرسوله: {toPersianDigits(orderShipments.length)} · مرجوعی: {toPersianDigits(orderReturns.length)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">کالا / کد</th>
                      <th className="py-2.5 px-3 font-semibold text-center">سفارش</th>
                      <th className="py-2.5 px-3 font-semibold text-center">ارسال‌شده</th>
                      <th className="py-2.5 px-3 font-semibold text-center">مرجوعی</th>
                      <th className="py-2.5 px-3 font-semibold text-left">قیمت واحد</th>
                      <th className="py-2.5 px-3 font-semibold text-left">جمع ردیف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(order.items || []).map((item: any, idx: number) => (
                      <tr key={item.id || idx} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{item.title}</div>
                          {item.sku && <div className="text-[11px] font-mono text-slate-400">{item.sku}</div>}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums font-medium">
                          {toPersianDigits(item.quantity)} {item.unit || 'عدد'}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums text-emerald-700 font-semibold">
                          {toPersianDigits(item.shippedQuantity || 0)}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums text-rose-600">
                          {toPersianDigits(item.returnedQuantity || 0)}
                        </td>
                        <td className="py-2.5 px-3 text-left tabular-nums text-slate-700">
                          {formatCurrency(item.unitPrice, order.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-left tabular-nums font-bold text-slate-900">
                          {formatCurrency(item.totalPrice, order.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <DossierInlineComposer
              entityType="order"
              entityId={order.id}
              contactId={linkedContact?.id}
              personName={order.customerName}
              personMobile={order.phone || linkedContact?.mobile}
              orderId={order.id}
              onChanged={onRefresh}
              onShowToast={onShowToast}
            />

            <UnifiedTimelineFeed
              items={unifiedFeed}
              pinnedNotes={orderNotes.filter((n) => n.isPinned)}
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
    </div>
  );
}
