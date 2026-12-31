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
  EffectiveAuthInfo,
  CrmModuleKey,
  CrmActionKey,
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

import { ORDER_LABELS, FIN_LABELS, SUPPLY_LABELS, SHIP_LABELS, displayStatus, describeOrder, availableOrderLine } from '../../../shared/orderWorkspace';

interface OrderDossierPageProps {
  order: any;
  effectiveAuth: EffectiveAuthInfo;
  onNavigate: (module: string) => void;
  bootstrap: CrmBootstrapData;
  isPinned: boolean;
  onTogglePin: () => void;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onOpenDossier: (type: DossierEntityType, id: string) => void;
  onShowToast: (msg: string, type?: 'success' | 'error') => void;
}

export default function OrderDossierPage({
  order,
  effectiveAuth,
  onNavigate,
  bootstrap,
  isPinned,
  onTogglePin,
  onBack,
  onRefresh,
  onOpenDossier,
  onShowToast,
}: OrderDossierPageProps) {
  const [workspace,setWorkspace] = useState<'overview'|'items'|'payment'|'supply'|'shipment'|'return'|'history'>('overview');
  const can = (module: CrmModuleKey, action: CrmActionKey) => effectiveAuth.isSuperAdmin || Boolean(effectiveAuth.permissions[module]?.includes(action));
  const allowed = {payment:can('finance','create')||can('orders','create')||can('proformas','edit'),supply:can('supply','create'),shipment:can('shipping','create'),return:can('returns','create')};
  const canIssue = can('invoices','issue_final_invoice') || effectiveAuth.commercialLimits.canIssueFinalInvoice;
  const guidance=describeOrder(order);
  const [reordering, setReordering] = useState(false);
  const [issuingInvoice, setIssuingInvoice] = useState(false);
  const [includeStamp, setIncludeStamp] = useState(false);
  const [savingAction, setSavingAction] = useState(false);

  // Payment quick form
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('');
  const [payRef, setPayRef] = useState('');

  // Shipment quick form
  const [carrierName, setCarrierName] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [shipQuantities, setShipQuantities] = useState<Record<string,string>>({});
  const [returnQuantities, setReturnQuantities] = useState<Record<string,string>>({});
  const [shippingMethod,setShippingMethod]=useState('freight');
  const [returnCategory,setReturnCategory]=useState('mismatch');

  // Supply quick form
  const [supplyLineId, setSupplyLineId] = useState('');
  const [supplyQty, setSupplyQty] = useState('1');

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

  const lines: {line:any;available:ReturnType<typeof availableOrderLine>}[] = (order.items || []).map((line:any)=>({line,available:availableOrderLine(line,orderShipments,orderReturns)}));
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
    if (!allowed.payment || !Number.isSafeInteger(Number(payAmount)) || Number(payAmount)<=0) {onShowToast('مبلغ پرداخت باید عدد صحیح مثبت باشد و دسترسی ثبت پرداخت لازم است.','error');return;}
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
    const selected = lines.find(({line})=>line.id===supplyLineId);
    if(!allowed.supply || !selected || !Number.isSafeInteger(Number(supplyQty)) || Number(supplyQty)<1 || Number(supplyQty)>selected.available.supply) {onShowToast('قلم معتبر و تعداد قابل تأمین را انتخاب کنید.','error');return;}
    setSavingAction(true);
    try {
      await crmApi.createSupplyRequest({
        orderId: order.id,
        sku: selected.line.sku || undefined,
        title: selected.line.title,
        requestedQty: Number(supplyQty) || 1,
      });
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
    const items=lines.filter(({line})=>Number(shipQuantities[line.id])>0).map(({line})=>({orderItemId:line.id,sku:line.sku,quantity:Number(shipQuantities[line.id])}));
    if(!allowed.shipment || !items.length || items.some(item=>!Number.isSafeInteger(item.quantity)||item.quantity>(lines.find(({line})=>line.id===item.orderItemId)?.available.ship||0)) || (shippingMethod!=='in_person_pickup'&&(!carrierName.trim()||!trackingCode.trim()))) {onShowToast('اقلام، تعداد و اطلاعات حمل را بررسی کنید.','error');return;}
    setSavingAction(true);
    try {
      await crmApi.createShipment({
        orderId: order.id,
        method: shippingMethod,
        carrierName: carrierName.trim() || undefined,
        trackingCode: trackingCode.trim() || undefined,
        items,
      });
      setCarrierName('');
      setTrackingCode('');
      await onRefresh();
      setShipQuantities({});
      onShowToast('مرسوله ثبت شد. مرحله کنترل خروج و تحویل را در عملیات ارسال بررسی کنید.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت ارسال', 'error');
    } finally {
      setSavingAction(false);
    }
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    const items=lines.filter(({line})=>Number(returnQuantities[line.id])>0).map(({line})=>({sku:line.sku,quantity:Number(returnQuantities[line.id])}));
    if(!allowed.return || !returnReason.trim() || !items.length || items.some(it=>!it.sku || !Number.isSafeInteger(it.quantity) || lines.filter(({line})=>line.sku===it.sku).length!==1 || it.quantity>(lines.find(({line})=>line.sku===it.sku)?.available.return||0))) {onShowToast('اقلام تحویل‌شده، تعداد معتبر و علت مرجوعی را مشخص کنید.','error');return;}
    setSavingAction(true);
    try {
      await crmApi.createReturn({
        type: 'partial_return',
        orderId: order.id,
        invoiceId: order.finalInvoiceId || undefined,
        items,
        reasonCategory:returnCategory,
        contactId: order.contactId,
        customerName: order.customerName,
        reasonDetails: returnReason.trim(),
        refundAmount: Number(returnRefund) || 0,
      });
      setReturnReason('');
      setReturnQuantities({});
      await onRefresh();
      onShowToast('درخواست مرجوعی بدون حذف سابقه فروش ثبت شد.');
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در ثبت مرجوعی', 'error');
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-[#F6F6F7] min-h-0 overflow-hidden" dir="rtl">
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-crm-g200 bg-white text-crm-g700 hover:border-[#E56B1E] hover:text-[#E56B1E] text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {reordering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Repeat className="w-3.5 h-3.5" />}
              <span>تکرار این سفارش</span>
            </button>
            {order.proformaId && (
              <button
                type="button"
                onClick={() => onOpenDossier('proforma', order.proformaId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#2E2F33] text-white text-xs font-semibold hover:bg-[#263659] cursor-pointer whitespace-nowrap"
              >
                <span>پیش‌فاکتور مرجع</span>
              </button>
            )}
          </>
        }
      />

      {/* 4-Pillar Operational Status Strip */}
      <div className="bg-white border-b border-crm-g200 px-4 md:px-6 py-3">
        <div className="max-w-[1440px] mx-auto grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-2.5 rounded-md bg-crm-g50 border border-crm-g200 flex items-center justify-between">
            <span className="text-crm-g500">وضعیت سفارش</span>
            <span className="font-bold text-crm-g900">
              {displayStatus(ORDER_LABELS,order.status)}
            </span>
          </div>
          <div className="p-2.5 rounded-md bg-crm-g50 border border-crm-g200 flex items-center justify-between">
            <span className="text-crm-g500">وضعیت مالی</span>
            <span
              className={`font-bold ${
                order.financialStatus === 'paid' || order.financialStatus === 'credit_approved'
                  ? 'text-crm-success'
                  : 'text-crm-warning'
              }`}
            >
              {displayStatus(FIN_LABELS,order.financialStatus)}
            </span>
          </div>
          <div className="p-2.5 rounded-md bg-crm-g50 border border-crm-g200 flex items-center justify-between">
            <span className="text-crm-g500">تأمین انبار</span>
            <span
              className={`font-bold ${
                order.supplyStatus === 'shortage'
                  ? 'text-crm-danger'
                  : order.supplyStatus === 'ready'
                  ? 'text-crm-success'
                  : 'text-crm-g800'
              }`}
            >
              {displayStatus(SUPPLY_LABELS,order.supplyStatus)}
            </span>
          </div>
          <div className="p-2.5 rounded-md bg-crm-g50 border border-crm-g200 flex items-center justify-between">
            <span className="text-crm-g500">ارسال و تحویل</span>
            <span
              className={`font-bold ${
                order.shippingStatus === 'delivered'
                  ? 'text-crm-success'
                  : order.shippingStatus === 'delayed'
                  ? 'text-crm-danger'
                  : 'text-crm-g800'
              }`}
            >
              {displayStatus(SHIP_LABELS,order.shippingStatus)}
            </span>
          </div>
        </div>
      </div>

      <nav aria-label="بخش‌های سفارش" className="bg-white border-b px-3 py-2 md:px-6 shrink-0">
        <div className="max-w-[1440px] mx-auto grid grid-cols-3 sm:grid-cols-4 lg:flex lg:flex-wrap gap-1">
          {([{id:'overview',label:'خلاصه و مسیر سفارش'},{id:'items',label:'اقلام'},{id:'payment',label:'مالی'},{id:'supply',label:'انبار'},{id:'shipment',label:'ارسال و تحویل'},{id:'return',label:'مرجوعی'},{id:'history',label:'پیوست و تاریخچه'}] as const).map(tab=><button type="button" key={tab.id} aria-current={workspace===tab.id?'page':undefined} onClick={()=>setWorkspace(tab.id)} className={`min-h-11 px-3 rounded-lg text-xs md:text-sm font-semibold ${workspace===tab.id?'bg-crm-brand-soft text-[#A74813]':'text-crm-g600 hover:bg-crm-g50'}`}>{tab.label}</button>)}
        </div>
      </nav>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 md:p-5">
        <div className="max-w-[1440px] mx-auto space-y-4">
          {workspace==='overview'&&<section className="grid gap-3 lg:grid-cols-[1.7fr_1fr] items-start">
            <div className="rounded-xl border bg-white p-4 md:p-5 space-y-4">
              <h2 className="text-sm font-bold text-crm-g800">اقدام بعدی پیشنهادی</h2>
              <p className="text-base font-bold text-crm-g900 leading-relaxed">{guidance.next}</p>
              <p className="text-sm text-crm-g600">واحد مسئول: {guidance.owner}</p>
              {guidance.target!=='overview'&&<button type="button" onClick={()=>setWorkspace(guidance.target)} className="min-h-11 px-4 rounded-lg bg-[#E56B1E] text-white text-sm font-bold">مشاهده مرحله</button>}
              <div className="grid grid-cols-2 gap-2 border-t pt-3">
                {([{id:'items',label:'اقلام سفارش',count:lines.length},{id:'supply',label:'درخواست‌های انبار',count:orderSupply.length},{id:'shipment',label:'مرسوله‌ها',count:orderShipments.length},{id:'return',label:'مرجوعی‌ها',count:orderReturns.length}] as const).map(t=><button type="button" key={t.id} onClick={()=>setWorkspace(t.id)} className="text-right rounded-lg border p-3 hover:border-[#E56B1E]"><span className="text-xs text-crm-g600">{t.label}</span><b className="block text-lg mt-1">{toPersianDigits(t.count)}</b></button>)}
              </div>
              <p className="text-xs text-crm-g500">تعدادها در محدوده داده‌های قابل مشاهده‌اند. مجوز عملیات و کنترل نهایی خروج را سرور تعیین می‌کند.</p>
            </div>
            <div className="space-y-4">{/* Linked Customer Card */}
            <div className="bg-white border border-crm-g200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-crm-g800 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-crm-g400" />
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
              <div className="text-sm font-bold text-crm-g900">{order.customerName}</div>
              {order.deliveryAddress && (
                <p className="text-xs text-crm-g500 leading-relaxed">{order.deliveryAddress}</p>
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
          </div>
          </section>}
          {workspace==='items'&&(
            <div className="bg-white border border-crm-g200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-crm-g100 flex items-center justify-between">
                <h3 className="text-xs font-bold text-crm-g800 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-[#E56B1E]" />
                  <span>اقلام سفارش ({toPersianDigits((order.items || []).length)} ردیف)</span>
                </h3>
                <span className="text-[11px] text-crm-g500 tabular-nums">
                  تأمین: {toPersianDigits(orderSupply.length)} · مرسوله: {toPersianDigits(orderShipments.length)} · مرجوعی: {toPersianDigits(orderReturns.length)}
                </span>
              </div>
              <div className="md:hidden divide-y">{lines.map(({line})=><div key={line.id} className="p-3 space-y-1"><b className="text-sm">{line.title}</b><p className="text-xs text-crm-g500">{line.sku}</p><div className="grid grid-cols-2 gap-2 text-xs"><span>تعداد: {toPersianDigits(line.quantity)}</span><span>ارسال: {toPersianDigits(line.shippedQuantity||0)}</span><span>مرجوعی: {toPersianDigits(line.returnedQuantity||0)}</span><span>جمع: {formatCurrency(line.totalPrice,order.currency)}</span></div></div>)}</div><div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-crm-g50 text-crm-g500 border-b border-crm-g200">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">کالا / کد</th>
                      <th className="py-2.5 px-3 font-semibold text-center">سفارش</th>
                      <th className="py-2.5 px-3 font-semibold text-center">ارسال‌شده</th>
                      <th className="py-2.5 px-3 font-semibold text-center">مرجوعی</th>
                      <th className="py-2.5 px-3 font-semibold text-left">قیمت واحد</th>
                      <th className="py-2.5 px-3 font-semibold text-left">جمع ردیف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-crm-g100">
                    {(order.items || []).map((item: any, idx: number) => (
                      <tr key={item.id || idx} className="hover:bg-crm-g50/70">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-crm-g900">{item.title}</div>
                          {item.sku && <div className="text-[11px] font-mono text-crm-g400">{item.sku}</div>}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums font-medium">
                          {toPersianDigits(item.quantity)} {item.unit || 'عدد'}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums text-crm-success font-semibold">
                          {toPersianDigits(item.shippedQuantity || 0)}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums text-crm-danger">
                          {toPersianDigits(item.returnedQuantity || 0)}
                        </td>
                        <td className="py-2.5 px-3 text-left tabular-nums text-crm-g700">
                          {formatCurrency(item.unitPrice, order.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-left tabular-nums font-bold text-crm-g900">
                          {formatCurrency(item.totalPrice, order.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            )}
          {(['payment','supply','shipment','return'] as const).some(id=>id===workspace)&&<section className="grid gap-4 xl:grid-cols-2 items-start">
            <div className="min-w-0 bg-white rounded-xl border p-4 md:p-5 space-y-4">
              <h2 className="font-bold text-base">{workspace==='payment'?'مالی و پرداخت':workspace==='supply'?'درخواست تأمین':workspace==='shipment'?'مرسوله و ارسال':'خدمات پس از فروش'}</h2>
              {workspace==='payment'&&<div className="space-y-3"><div className="divide-y divide-crm-g100 text-xs">
                <div className="py-1.5 flex justify-between">
                  <span className="text-crm-g500">مبلغ قابل پرداخت</span>
                  <span className="font-bold text-crm-g900 tabular-nums">
                    {formatCurrency(order.payableAmount, order.currency)}
                  </span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-crm-g500">پرداخت تاییدشده مالی</span>
                  <span className="font-bold text-crm-success tabular-nums">
                    {formatCurrency(verifiedPaid, order.currency)}
                  </span>
                </div>
                <div className="py-1.5 flex justify-between">
                  <span className="text-crm-g500">مانده تسویه‌نشده</span>
                  <span className="font-bold text-crm-warning tabular-nums">
                    {formatCurrency(remainingAmount, order.currency)}
                  </span>
                </div>
              </div>
              {unclassifiedPaymentCount > 0 && <p role="status" className="rounded-lg border border-crm-warning-soft bg-crm-warning-soft p-2 text-[11px] leading-5 text-crm-warning">{toPersianDigits(unclassifiedPaymentCount)} پرداخت تأییدشده ارز سازگار یا معتبر ندارد؛ ماندهٔ سفارش برای جلوگیری از محاسبهٔ نادرست نامشخص نشان داده شده است.</p>}

              
{/* Final Invoice Block */}
              <div className="pt-3 border-t border-crm-g100 space-y-2">
                {orderInvoice ? (
                  <div className="p-2.5 rounded-md bg-crm-success-soft border border-crm-success-soft text-xs text-crm-success flex items-center justify-between">
                    <span className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-crm-success" />
                      فاکتور نهایی #{toPersianDigits(orderInvoice.invoiceSerial)}
                    </span>
                    <span className="text-[11px]">{orderInvoice.includeStamp ? 'با مهر' : 'بدون مهر'}</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-xs text-crm-g600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeStamp}
                        onChange={(e) => setIncludeStamp(e.target.checked)}
                      />
                      <span>درج مهر روی فاکتور داخلی CRM</span>
                    </label>
                    <button
                      type="button"
                      disabled={issuingInvoice || !canIssue || !['paid','credit_approved'].includes(order.financialStatus)}
                      onClick={() => void handleIssueInvoice()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#E56B1E] hover:bg-[#B4501A] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {issuingInvoice ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileCheck2 className="w-3.5 h-3.5" />}
                      <span>صدور فاکتور داخلی CRM</span>
                    </button>
                  </div>
                )}
              </div>

              </div>}
              {!allowed[workspace as keyof typeof allowed]&&<p className="text-sm text-crm-g500">ثبت عملیات در این بخش به مجوز مربوط نیاز دارد. سوابق قابل مشاهده را بررسی کنید.</p>}
              {/* Contextual Mini-Forms */}
              {workspace === 'payment' && allowed.payment && (
                <form onSubmit={handleRecordPayment} className="p-3 rounded-md bg-crm-g50 border border-crm-g200 space-y-2 text-xs">
                  <div className="font-bold text-crm-g800">ثبت پرداخت جدید (در انتظار تایید مالی)</div>
                  <input
                    type="number"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="مبلغ"
                    className="w-full bg-white border border-crm-g200 rounded px-2.5 py-1.5 tabular-nums"
                    required
                  />
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full bg-white border border-crm-g200 rounded px-2.5 py-1.5"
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
                    className="w-full bg-white border border-crm-g200 rounded px-2.5 py-1.5 tabular-nums"
                  />
                  <button
                    type="submit"
                    disabled={savingAction}
                    className="w-full py-1.5 rounded bg-[#2E2F33] text-white font-semibold cursor-pointer"
                  >
                    {savingAction ? 'در حال ثبت...' : 'ثبت پرداخت'}
                  </button>
                </form>
              )}

              {workspace === 'supply' && allowed.supply && (
                <form onSubmit={handleCreateSupply} className="p-3 rounded-md bg-crm-g50 border border-crm-g200 space-y-2 text-xs">
                  <div className="font-bold text-crm-g800">استعلام موجودی / درخواست تأمین انبار</div>
                  <label className="block space-y-1">قلم سفارش<select value={supplyLineId} onChange={e=>setSupplyLineId(e.target.value)} className="w-full min-h-11 bg-white border border-crm-g200 rounded px-2" required><option value="">انتخاب کالا</option>{lines.filter(({available})=>available.supply>0).map(({line,available})=><option key={line.id} value={line.id}>{line.title} · {line.sku} · مانده {toPersianDigits(available.supply)}</option>)}</select></label>
                  <input
                    type="number"
                    value={supplyQty}
                    onChange={(e) => setSupplyQty(e.target.value)}
                    placeholder="تعداد درخواستی"
                    className="w-full bg-white border border-crm-g200 rounded px-2.5 py-1.5 tabular-nums"
                    required
                  />
                  <button type="submit" disabled={savingAction} className="w-full py-1.5 rounded bg-[#2E2F33] text-white font-semibold cursor-pointer">
                    ارسال به واحد انبار
                  </button>
                </form>
              )}

              {workspace === 'shipment' && allowed.shipment && (
                <form onSubmit={handleCreateShipment} className="p-3 rounded-md bg-crm-g50 border border-crm-g200 space-y-2 text-xs">
                  <div className="font-bold text-crm-g800">ثبت مرسوله و بارنامه ارسال</div>
                  <label className="block">روش تحویل<select value={shippingMethod} onChange={e=>setShippingMethod(e.target.value)} className="w-full min-h-11 bg-white border rounded px-2"><option value="freight">باربری</option><option value="in_person_pickup">تحویل حضوری</option></select></label>
                  <input
                    type="text"
                    value={carrierName}
                    onChange={(e) => setCarrierName(e.target.value)}
                    placeholder="نام حامل"
                    className="w-full bg-white border border-crm-g200 rounded px-2.5 py-1.5"
                    required={shippingMethod!=='in_person_pickup'}
                  />
                  <input
                    type="text"
                    value={trackingCode}
                    onChange={(e) => setTrackingCode(e.target.value)}
                    required={shippingMethod!=='in_person_pickup'} placeholder="شماره بارنامه / کد رهگیری..."
                    className="w-full bg-white border border-crm-g200 rounded px-2.5 py-1.5 tabular-nums"
                  />
                  <div className="space-y-2"><p className="font-semibold">انتخاب اقلام و تعداد</p>{lines.filter(({line,available})=>available.ship>0 && line.id).map(({line,available})=><label key={line.id} className="flex items-center gap-2 border rounded-lg bg-white p-2"><span className="flex-1 min-w-0">{line.title}<small className="block text-crm-g500">{line.sku} · حداکثر {toPersianDigits(available.ship)}</small></span><input aria-label={'تعداد '+line.title} type="number" min="0" max={available.ship} step="1" value={shipQuantities[line.id]||''} onChange={e=>setShipQuantities(state=>({...state,[line.id]:e.target.value}))} className="w-20 min-h-10 border rounded px-2" /></label>)}</div>
                  <button type="submit" disabled={savingAction} className="w-full py-1.5 rounded bg-[#E56B1E] text-white font-semibold cursor-pointer">
                    ثبت مرسوله
                  </button>
                </form>
              )}

              {workspace === 'return' && allowed.return && (
                <form onSubmit={handleCreateReturn} className="p-3 rounded-md bg-crm-danger-soft/70 border border-crm-danger-soft space-y-2 text-xs">
                  <div className="font-bold text-crm-danger">ثبت مرجوعی (بدون حذف سفارش اصلی)</div>
                  <div className="space-y-2"><p className="font-semibold">انتخاب اقلام و تعداد</p>{lines.filter(({line,available})=>available.return>0 && line.sku && lines.filter(candidate=>candidate.line.sku===line.sku).length===1).map(({line,available})=><label key={line.id} className="flex items-center gap-2 border rounded-lg bg-white p-2"><span className="flex-1 min-w-0">{line.title}<small className="block text-crm-g500">{line.sku} · حداکثر {toPersianDigits(available.return)}</small></span><input aria-label={'تعداد '+line.title} type="number" min="0" max={available.return} step="1" value={returnQuantities[line.id]||''} onChange={e=>setReturnQuantities(state=>({...state,[line.id]:e.target.value}))} className="w-20 min-h-10 border rounded px-2" /></label>)}</div>
                  <label className="block">دلیل مرجوعی<select value={returnCategory} onChange={e=>setReturnCategory(e.target.value)} className="w-full min-h-11 bg-white border rounded px-2"><option value="mismatch">عدم تطابق</option><option value="defect">عیب کالا</option><option value="customer_change">تغییر نظر مشتری</option><option value="shipping_damage">آسیب حمل</option><option value="delay">تأخیر</option><option value="other">سایر</option></select></label>
                  <textarea
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    rows={2}
                    placeholder="علت مرجوعی یا اصلاح سفارش..."
                    className="w-full bg-white border border-crm-danger-soft rounded px-2.5 py-1.5"
                    required
                  />
                  <input
                    type="number"
                    value={returnRefund}
                    onChange={(e) => setReturnRefund(e.target.value)}
                    placeholder="مبلغ عودت / بستانکاری"
                    className="w-full bg-white border border-crm-danger-soft rounded px-2.5 py-1.5 tabular-nums"
                  />
                  <button type="submit" disabled={savingAction} className="w-full py-1.5 rounded bg-crm-danger text-white font-semibold cursor-pointer">
                    ثبت درخواست مرجوعی
                  </button>
                </form>
              )}
            </div>
            <div className="bg-white border rounded-xl p-4 md:p-5 space-y-3 min-w-0">
              <h2 className="font-bold text-sm">سوابق و ادامه فرایند</h2>
              {workspace==='payment'&&can('finance','view')&&<button type="button" onClick={()=>onNavigate('finance')} className="text-[#A74813] font-semibold text-sm underline">میز کار مالی و تأیید پرداخت</button>}
              {workspace==='supply'&&can('supply','view')&&<button type="button" onClick={()=>onNavigate('warehouse-ops')} className="text-[#A74813] font-semibold text-sm underline">میز کار انبار و کنترل موجودی</button>}
              {workspace==='shipment'&&can('shipping','view')&&<button type="button" onClick={()=>onNavigate('orders-shipping')} className="text-[#A74813] font-semibold text-sm underline">مرسوله‌ها و ثبت تحویل</button>}
              {workspace==='supply'&&orderSupply.map((entry:any)=><div key={entry.id} className="p-3 border rounded-lg text-sm"><b>{entry.title}</b><p className="text-xs text-crm-g500">{entry.code} · {toPersianDigits(entry.requestedQty)} · {({needs_check:'نیازمند بررسی',available:'موجود',reserved:'رزروشده',shortage:'کسری',needs_procurement:'نیازمند خرید',procuring:'در حال تأمین',ready_for_delivery:'آماده تحویل',out_of_stock:'ناموجود'} as Record<string,string>)[entry.status]||'وضعیت نامشخص'}</p></div>)}
              {workspace==='shipment'&&orderShipments.map((entry:any)=><div key={entry.id} className="p-3 border rounded-lg text-sm"><b>{entry.code} · {entry.carrierName||'تحویل حضوری'}</b><p className="text-xs text-crm-g500">{entry.trackingCode||'بدون کد رهگیری'} · {({preparing:'آماده‌سازی',ready:'آماده کنترل خروج',in_transit:'در مسیر',delivered:'تحویل‌شده',delayed:'با تأخیر',cancelled:'لغوشده'} as Record<string,string>)[entry.status]||'وضعیت نامشخص'}</p></div>)}
              {workspace==='return'&&orderReturns.map((entry:any)=><div key={entry.id} className="p-3 border rounded-lg text-sm"><b>{entry.code} · {entry.reasonDetails}</b><p className="text-xs text-crm-g500">{({open:'درخواست ثبت‌شده',inspecting:'در حال بررسی',approved:'تأییدشده',rejected:'ردشده',closed:'بسته‌شده'} as Record<string,string>)[entry.status]||'وضعیت نامشخص'}</p></div>)}
              {workspace==='payment'&&orderPayments.map((entry:any)=><div key={entry.id} className="p-3 border rounded-lg text-sm"><b>{formatCurrency(entry.amount,entry.currency)}</b><p className="text-xs text-crm-g500">{entry.verificationStatus==='approved'?'تأییدشده':entry.verificationStatus==='rejected'?'ردشده':'در انتظار بررسی'}</p></div>)}
              {({payment:orderPayments,supply:orderSupply,shipment:orderShipments,return:orderReturns} as Record<string,any[]>)[workspace]?.length===0&&<p className="text-xs text-crm-g500">سابقه قابل مشاهده‌ای وجود ندارد.</p>}
            </div>
          </section>}
          {workspace==='history'&&<section className="space-y-4"><DossierInlineComposer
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
          </section>}
        </div>
      </div>
    </div>
  );
}
