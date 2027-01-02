import SepidarOperationalPanel from './SepidarOperationalPanel';
import React, { useState, useEffect } from 'react';
import {
  ShoppingCart,
  Package,
  Truck,
  RotateCcw,
  FileCheck2,
  Plus,
  AlertCircle,
  CheckCircle2,
  X,
  Printer,
} from 'lucide-react';
import { AuthenticatedSession, CrmBootstrapData } from '../types';
import { crmApi } from '../services/crmApi';
import { canAct, canViewModule } from '../navigation';
import { formatPersianNumber, toPersianDigits } from '../utils/persian';

interface OrdersShippingViewProps {
  bootstrap: CrmBootstrapData;
  session: AuthenticatedSession;
  initialTab?: 'orders' | 'supply' | 'shipping' | 'returns';
  onRefresh: () => Promise<void>;
  onOpenOrderDossier?: (orderId: string) => void;
  modulePageData?: any[];
  modulePageKey?: string;
  onNavigate?: (route: string) => void;
}

const SUPPLY_STATUS_MAP: Record<string, string> = {
  needs_check: 'نیازمند بررسی موجودی',
  available: 'موجود در انبار',
  reserved: 'رزرو شده',
  shortage: 'کسری موجودی',
  needs_procurement: 'نیازمند تأمین / خرید',
  procuring: 'در حال تأمین',
  ready_for_delivery: 'آماده تحویل',
  out_of_stock: 'ناموجود',
};

const SHIP_STATUS_MAP: Record<string, string> = {
  preparing: 'در حال آماده‌سازی',
  ready: 'آماده ارسال',
  in_transit: 'در مسیر ارسال',
  delivered: 'تحویل شده',
  delayed: 'دارای تأخیر',
  cancelled: 'لغوشده',
};

export default function OrdersShippingView({
  bootstrap,
  session,
  initialTab = 'orders',
  onRefresh,
  onOpenOrderDossier,
  modulePageData,
  modulePageKey,
  onNavigate,
}: OrdersShippingViewProps) {
  const [tab, setTab] = useState<'orders' | 'supply' | 'shipping' | 'returns'>(initialTab);
  // Sync tab with initialTab when route changes (e.g. navigating between orders-supply, orders-shipping)
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [exitSlipTarget, setExitSlipTarget] = useState<{ order: any; shipment?: any } | null>(null);

  // Supply modal
  const [showSupplyModal, setShowSupplyModal] = useState(false);
  const [supOrderId, setSupOrderId] = useState('');
  const [supSku, setSupSku] = useState('');
  const [supTitle, setSupTitle] = useState('');
  const [supQty, setSupQty] = useState(1);
  const [supLineId, setSupLineId] = useState('');
  const [shipQuantities, setShipQuantities] = useState<Record<string, number>>({});

  // Shipment modal
  const [showShipModal, setShowShipModal] = useState(false);
  const [shipOrderId, setShipOrderId] = useState('');
  const [shipMethod, setShipMethod] = useState<'in_person_pickup' | 'courier' | 'freight' | 'post' | 'company_van'>('freight');
  const [shipCarrier, setShipCarrier] = useState('');
  const [shipTracking, setShipTracking] = useState('');
  const [shipRequestedDate, setShipRequestedDate] = useState('');
  const [shipAgreedDate, setShipAgreedDate] = useState('');
  const [shipRecipient, setShipRecipient] = useState('');
  const [shipPhone, setShipPhone] = useState('');
  const [shipAddress, setShipAddress] = useState('');
  const [shipIsPartial, setShipIsPartial] = useState(false);

  // Return modal
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [retOrderId, setRetOrderId] = useState('');
  const [retType, setRetType] = useState<'partial_return' | 'full_return' | 'order_cancel' | 'exchange'>('partial_return');
  const [retReasonCat, setRetReasonCat] = useState<'defect' | 'mismatch' | 'customer_change' | 'shipping_damage' | 'delay' | 'other'>('mismatch');
  const [retReason, setRetReason] = useState('');
  const [retRefund, setRetRefund] = useState(0);
  const [retQuantities,setRetQuantities]=useState<Record<string,number>>({});
  const [returnReceiptNotes,setReturnReceiptNotes]=useState<Record<string,string>>({});

  const allOrders = bootstrap.orders || [];
  const orders = modulePageKey === 'orders' && modulePageData ? modulePageData : bootstrap.orders || [];
  const supplyRequests = modulePageKey === 'supplyRequests' && modulePageData ? modulePageData : bootstrap.supplyRequests || [];
  const shipments = modulePageKey === 'shipments' && modulePageData ? modulePageData : bootstrap.shipments || [];
  const returnsList = modulePageKey === 'returns' && modulePageData ? modulePageData : bootstrap.returns || [];
  const selectedSupplyLine = (bootstrap.orders || []).find((order: any) => order.id === supOrderId)?.items.find((item: any) => item.id === supLineId);
  const approvedProformasWithoutOrder = (bootstrap.proformas || []).filter(
    (p) =>
      ['customer_approved', 'payment_completed'].includes(p.status) &&
      !allOrders.some((o: any) => o.proformaId === p.id)
  );

  const canCreateOrders = canAct(session.effective, 'orders', 'create');
  const canCreateSupply = canAct(session.effective, 'supply', 'create');
  const canEditSupply = canAct(session.effective, 'supply', 'edit');
  const canCreateShipping = canAct(session.effective, 'shipping', 'create');
  const canEditShipping = canAct(session.effective, 'shipping', 'edit');
  const canCreateReturns = canAct(session.effective, 'returns', 'create');
  const canEditReturns = canAct(session.effective, 'returns', 'approve');
  const canReceiveReturns = canAct(session.effective, 'returns', 'edit');
  const canIssueInvoice = session.effective.isSuperAdmin ||
    session.effective.commercialLimits.canIssueFinalInvoice ||
    canAct(session.effective, 'invoices', 'issue_final_invoice');

  const handleCreateOrderFromProforma = async (proformaId: string) => {
    if (!canCreateOrders) return;
    setBusyId(proformaId);
    setNotice(null);
    try {
      const res = await crmApi.createOrderFromProforma(proformaId);
      setNotice({ type: 'ok', text: `سفارش ${res.data.orderNumber} از پیش‌فاکتور ایجاد شد.` });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ایجاد سفارش' });
    } finally {
      setBusyId(null);
    }
  };

  const handleIssueInvoice = async (orderId: string, includeStamp: boolean) => {
    if (!canIssueInvoice) return;
    setBusyId(orderId);
    setNotice(null);
    try {
      const res = await crmApi.issueOrderFinalInvoice(orderId, includeStamp);
      setNotice({
        type: 'ok',
        text: `فاکتور نهایی #${toPersianDigits(res.data?.invoiceSerial || '')} با موفقیت صادر شد.`,
      });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در صدور فاکتور نهایی' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateSupply = async (e: React.FormEvent) => {
    if (!canCreateSupply) return;
    e.preventDefault();
    try {
      const order = allOrders.find((item: any) => item.id === supOrderId);
      const line = order?.items.find((item: any) => item.id === supLineId);
      if (!order || !line) {
        setNotice({ type: 'err', text: 'برای درخواست موجودی، سفارش و قلم واقعی آن را انتخاب کنید.' });
        return;
      }
      const remaining = Math.max(0, Number(line.quantity) - Number(line.suppliedQuantity || 0));
      if (Number(supQty) < 1 || Number(supQty) > remaining) {
        setNotice({ type: 'err', text: `تعداد باید بین ۱ و ${remaining} قلم باقیمانده باشد.` });
        return;
      }
      await crmApi.createSupplyRequest({
        orderId: order.id,
        sku: line.sku,
        title: line.title,
        requestedQty: Number(supQty),
      });
      setShowSupplyModal(false);
      setSupSku('');
      setSupTitle('');
      setSupQty(1);
      setNotice({ type: 'ok', text: 'درخواست بررسی موجودی / تأمین ثبت شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت درخواست تأمین' });
    }
  };

  const handleUpdateSupplyStatus = async (id: string, status: string) => {
    if (!canEditSupply) return;
    setBusyId(id);
    try {
      await crmApi.updateSupplyRequest(id, { status });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در بروزرسانی وضعیت تأمین' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateShipment = async (e: React.FormEvent) => {
    if (!canCreateShipping) return;
    e.preventDefault();
    if (!shipOrderId) {
      setNotice({ type: 'err', text: 'انتخاب سفارش الزامی است.' });
      return;
    }
    const selectedOrder = allOrders.find((order: any) => order.id === shipOrderId);
    if (shipMethod === 'in_person_pickup' && selectedOrder?.supplyStatus !== 'ready') {
      setNotice({ type: 'err', text: 'تحویل حضوری فقط پس از اعلام آمادگی کامل انبار مجاز است.' });
      return;
    }
    if (shipMethod !== 'in_person_pickup' && (!shipCarrier.trim() || !shipTracking.trim())) {
      setNotice({ type: 'err', text: 'برای ارسال بیرونی، نام حمل‌کننده و کد رهگیری واقعی را وارد کنید.' });
      return;
    }
    try {
      const selectedItems = (selectedOrder?.items || []).filter((item: any) => Number(shipQuantities[item.id]) > 0)
        .map((item: any) => ({ orderItemId: item.id, sku: item.sku, title: item.title, quantity: Number(shipQuantities[item.id]) }));
      if (!selectedItems.length) {
        setNotice({ type: 'err', text: 'حداقل یک قلم و تعداد مثبت برای مرسوله انتخاب کنید.' });
        return;
      }
      await crmApi.createShipment({
        orderId: shipOrderId,
        items: selectedItems,
        method: shipMethod,
        carrierName: shipCarrier || undefined,
        trackingCode: shipTracking || undefined,
        requestedDeliveryDate: shipRequestedDate || undefined,
        agreedDeliveryDate: shipAgreedDate || undefined,
        recipientName: shipRecipient || undefined,
        recipientPhone: shipPhone || undefined,
        deliveryAddress: shipAddress || undefined,
        isPartial: shipIsPartial,
      });
      setShowShipModal(false);
      setShipTracking('');
      setNotice({ type: 'ok', text: 'مرسوله ارسال با موفقیت ثبت شد.' });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در ثبت مرسوله' });
    }
  };

  const handleUpdateShipment = async (id: string, status: string) => {
    if (!canEditShipping) return;
    const delayReason = status === 'delayed' ? window.prompt('علت تأخیر را ثبت کنید')?.trim() : undefined;
    if (status === 'delayed' && !delayReason) {
      setNotice({ type: 'err', text: 'ثبت علت تأخیر الزامی است.' });
      return;
    }
    const shipment = (modulePageKey === 'shipments' && modulePageData ? modulePageData : bootstrap.shipments || []).find((item:any) => item.id === id);
    if(status === 'delivered'){
      if(!shipment){setNotice({type:'err',text:'اطلاعات مرسوله برای ثبت تحویل در دسترس نیست.'});return;}
      const proofReference=window.prompt('شماره رسید، امضای دیجیتال یا شناسه مدرک تحویل را وارد کنید')?.trim();
      if(!proofReference){setNotice({type:'err',text:'بدون مرجع مدرک تحویل، ثبت تحویل قطعی مجاز نیست.'});return;}
      const skuGroups=new Map<string,{title:string;quantity:number}>();
      for(const item of shipment.items||[]){
        const current=skuGroups.get(String(item.sku))||{title:String(item.title||item.sku),quantity:0};
        current.quantity+=Number(item.quantity||0);skuGroups.set(String(item.sku),current);
      }
      const deliveredItems:any[]=[];
      for(const [sku,group] of [...skuGroups.entries()].sort((a,b)=>a[0].localeCompare(b[0]))){
        const value=window.prompt('مقدار تحویل‌شده '+group.title+' (حداکثر '+group.quantity+')',String(group.quantity));
        if(value===null)return;
        const quantity=Number(value);
        if(!Number.isFinite(quantity)||quantity<=0){setNotice({type:'err',text:'مقدار تحویل باید عدد مثبت باشد.'});return;}
        deliveredItems.push({sku,quantity});
      }
      setBusyId(id);
      try{
        const result=await crmApi.recordShipmentDelivery(id,{delivery_id:crypto.randomUUID(),proof_reference:proofReference,
          delivered_at:new Date().toISOString(),items:deliveredItems});
        setNotice({type:'ok',text:result.data?.status==='delivered'?'تحویل کامل با مدرک ثبت شد.':'تحویل جزئی ثبت شد؛ مرسوله تا تکمیل اقلام در وضعیت مسیر باقی می‌ماند.'});
        await onRefresh();
      }catch(err:any){setNotice({type:'err',text:err?.message||'ثبت مدرک تحویل انجام نشد.'});}
      finally{setBusyId(null);}
      return;
    }
    setBusyId(id);
    try {
      await crmApi.updateShipment(id, { status, delayReason });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'خطا در بروزرسانی وضعیت ارسال' });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    if (!canCreateReturns) return;
    e.preventDefault();
    const ord = allOrders.find((o: any) => o.id === retOrderId);
    if (!ord) { setNotice({ type: 'err', text: 'سفارش مرتبط را انتخاب کنید.' }); return; }
    const selected = retType==='order_cancel'?[]:(ord.items||[]).map((item:any)=>{
      const maximum=Math.max(0,Number(item.shippedQuantity||0)-Number(item.returnedQuantity||0));
      return {sku:item.sku,title:item.title,quantity:retType==='full_return'?maximum:Number(retQuantities[item.id]||0)};
    }).filter((item:any)=>item.quantity>0);
    if(retType!=='order_cancel'&&!selected.length){setNotice({type:'err',text:'تعداد اقلام تحویل‌شده برای مرجوعی را انتخاب کنید.'});return;}
    try {
      await crmApi.createReturn({type:retType,orderId:ord.id,contactId:ord.contactId,
        reasonCategory:retReasonCat,reasonDetails:retReason,refundAmount:retType==='order_cancel'?0:Number(retRefund)||0,items:selected});
      setShowReturnModal(false);setRetReason('');setRetQuantities({});setRetRefund(0);
      setNotice({type:'ok',text:'درخواست ثبت شد؛ تعداد برگشتی فقط پس از تأیید و دریافت کالا تغییر می‌کند.'});
      await onRefresh();
    } catch (err:any) {setNotice({type:'err',text:err?.message||'خطا در ثبت مرجوعی'});}
  };

  const handleReceiveReturn = async (id:string) => {
    if(!canReceiveReturns)return;
    setBusyId(id);setNotice(null);
    try{
      const result=await crmApi.receiveCustomerReturn(id);
      const count=result.data?.items?.length||0;
      setNotice({type:'ok',text:'دریافت '+count+' قلم در انبار ثبت و تا پایان بازرسی قرنطینه شد.'});
      await onRefresh();
    }catch(err:any){setNotice({type:'err',text:err?.message||'ثبت دریافت فیزیکی مرجوعی ناموفق بود.'});}
    finally{setBusyId(null);}
  };
  const handleUpdateReturn = async (id:string,status:string,resolution?:string,technicalInspectionNote?:string) => {
    if (!canEditReturns) return;
    setBusyId(id);
    try {
      await crmApi.updateReturn(id,{status,...(resolution?{resolution}:{}),...(technicalInspectionNote?{technicalInspectionNote}:{})});
      setNotice({type:'ok',text:'وضعیت مرجوعی بروزرسانی شد.'});await onRefresh();
    }catch(err:any){setNotice({type:'err',text:err?.message||'خطا در بروزرسانی مرجوعی'});}
    finally{setBusyId(null);}
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-[1600px] mx-auto" dir="rtl">
      {/* Header + Tabs */}
      <div className="crm-orders-heading flex flex-col gap-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-crm-g900">
            {({orders:'سفارش‌ها',supply:'درخواست‌های تأمین',shipping:'ارسال و تحویل',returns:'لغو و مرجوعی'})[tab]}
          </h1>
          <p className="text-xs text-crm-g500 mt-0.5">
            {({orders:'ثبت و پیگیری سفارش‌های تأییدشده',supply:'بررسی موجودی و تأمین اقلام سفارش',shipping:'پیگیری مرسوله تا تحویل',returns:'بررسی درخواست و دریافت کالای برگشتی'})[tab]}
          </p>
        </div>

        <div className="crm-source-tabs">
          {([
            { id: 'orders', route: 'orders', module: 'orders', label: 'سفارش‌ها', icon: ShoppingCart },
            { id: 'supply', route: 'orders-supply', module: 'supply', label: 'انبار و تأمین', icon: Package },
            { id: 'shipping', route: 'orders-shipping', module: 'shipping', label: 'ارسال و تحویل', icon: Truck },
            { id: 'returns', route: 'orders-returns', module: 'returns', label: 'لغو و مرجوعی', icon: RotateCcw },
          ] as const).filter(t => canViewModule(session.effective, t.module)).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => { if (tab !== t.id) { if (onNavigate) onNavigate(t.route); else setTab(t.id); } }}
              >
                <Icon className="w-4 h-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-lg px-4 py-2.5 text-xs flex items-center justify-between border ${
            notice.type === 'ok'
              ? 'bg-crm-success-soft border-crm-success-soft text-crm-success'
              : 'bg-crm-danger-soft border-crm-danger-soft text-crm-danger'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold cursor-pointer">
            بستن
          </button>
        </div>
      )}

      {/* TAB 1: ORDERS */}
      {tab === 'orders' && (
        <div className="space-y-4">
          {approvedProformasWithoutOrder.length > 0 && canCreateOrders && (
            <div className="bg-crm-brand-soft border border-crm-brand-line rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-crm-brand-hover font-semibold">
                {toPersianDigits(approvedProformasWithoutOrder.length)} پیش‌فاکتور تاییدشده آماده تبدیل به سفارش هستند:
              </span>
              <div className="flex flex-wrap gap-2">
                {approvedProformasWithoutOrder.slice(0, 4).map((pf) => (
                  <button
                    key={pf.id}
                    type="button"
                    disabled={busyId === pf.id}
                    onClick={() => handleCreateOrderFromProforma(pf.id)}
                    className="px-2.5 py-1.5 bg-[#E56B1E] hover:bg-[#B4501A] text-white rounded-lg font-bold cursor-pointer"
                  >
                    ایجاد سفارش از پیش‌فاکتور #{toPersianDigits(pf.proformaSerial)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
                <tr>
                  <th className="py-3 px-3">شماره سفارش</th>
                  <th className="py-3 px-3">مشتری و کانال</th>
                  <th className="py-3 px-3">مبلغ نهایی</th>
                  <th className="py-3 px-3">وضعیت مالی</th>
                  <th className="py-3 px-3">تأمین و ارسال</th>
                  <th className="py-3 px-3">فاکتور نهایی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-crm-g400">
                      هنوز سفارشی ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  orders.map((ord: any) => (
                    <tr key={ord.id} className="hover:bg-crm-g50/70">
                      <td className="py-3 px-3 font-mono font-bold text-crm-g800">
                        {onOpenOrderDossier ? (
                          <button
                            type="button"
                            onClick={() => onOpenOrderDossier(ord.id)}
                            className="text-[#2E2F33] hover:text-[#E56B1E] underline decoration-crm-g300 underline-offset-2 cursor-pointer"
                          >
                            {ord.orderNumber}
                          </button>
                        ) : (
                          ord.orderNumber
                        )}
                        {ord.priceLocked && (
                          <span className="block text-[10px] font-sans text-crm-g400">قیمت قفل‌شده</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-crm-g900">{ord.customerName}</div>
                        <div className="text-[11px] text-crm-g500">
                          {ord.companyName || ord.channel} — {toPersianDigits((ord.items || []).length)} قلم
                        </div>
                      </td>
                      <td className="py-3 px-3 tabular-nums font-bold text-crm-g900">
                        {formatPersianNumber(ord.payableAmount)}{' '}
                        <span className="text-[11px] font-normal text-crm-g500">
                          {ord.currency === 'IRR' ? 'ریال' : ord.currency === 'TOMAN' ? 'تومان' : 'واحد پول نامشخص'}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded bg-crm-g100 text-crm-g700 border border-crm-g200 text-[11px]">
                          {ord.financialStatus}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-[11px] text-crm-g600 space-y-0.5">
                        <div>تأمین: {ord.supplyStatus}</div>
                        <div>ارسال: {ord.shippingStatus}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {onOpenOrderDossier && (
                            <button
                              type="button"
                              onClick={() => onOpenOrderDossier(ord.id)}
                              className="px-2.5 py-1.5 bg-crm-brand-soft hover:bg-[#E56B1E] text-crm-brand-hover hover:text-white border border-crm-brand-line rounded-lg text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              پرونده کامل
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const relatedShip = shipments.find((s: any) => s.orderId === ord.id);
                              setExitSlipTarget({ order: ord, shipment: relatedShip });
                            }}
                            className="px-2.5 py-1.5 bg-crm-g100 hover:bg-crm-g200 text-crm-g800 border border-crm-g300 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>برگ خروج انبار</span>
                          </button>
                          {ord.finalInvoiceId ? (
                            <span className="text-crm-success font-bold flex items-center gap-1 text-[11px]">
                              <FileCheck2 className="w-3.5 h-3.5" />
                              فاکتور صادر شده
                            </span>
                          ) : canIssueInvoice ? (
                            <button
                              type="button"
                              disabled={busyId === ord.id}
                              onClick={() => handleIssueInvoice(ord.id, true)}
                              className="px-2.5 py-1.5 bg-[#2E2F33] hover:bg-[#2E2F33] text-white rounded-lg text-[11px] font-semibold cursor-pointer"
                            >
                              صدور فاکتور نهایی
                            </button>
                          ) : (
                            <span className="text-crm-g400 text-[11px]">نیازمند مجوز مالی</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: SUPPLY / WAREHOUSE */}
      {tab === 'supply' && (
        <div className="space-y-3">
          <SepidarOperationalPanel resource="stock" />
          {canCreateSupply && <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowSupplyModal(true)}
              className="px-3.5 py-2 bg-[#E56B1E] hover:bg-[#B4501A] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت درخواست بررسی موجودی / تأمین</span>
            </button>
          </div>}
          <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
                <tr>
                  <th className="py-3 px-3">کد / سفارش</th>
                  <th className="py-3 px-3">کالا و کد فنی</th>
                  <th className="py-3 px-3">تعداد درخواستی</th>
                  <th className="py-3 px-3">منبع موجودی</th>
                  <th className="py-3 px-3">وضعیت تأمین</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {supplyRequests.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-crm-g400">
                      درخواست تأمینی ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  supplyRequests.map((s: any) => (
                    <tr key={s.id}>
                      <td className="py-3 px-3 font-mono font-bold text-crm-g700">
                        <div>{s.code}</div>
                        {(() => { const linkedOrder = allOrders.find((order: any) => order.id === s.orderId); return linkedOrder ? <button type="button" onClick={() => onOpenOrderDossier?.(linkedOrder.id)} className="mt-1 text-[10px] font-sans text-crm-brand-hover underline">{linkedOrder.orderNumber} · {linkedOrder.customerName}</button> : <span className="text-[10px] font-sans text-crm-danger">پیوند سفارش نامعتبر</span>; })()}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-crm-g900">{s.title}</div>
                        <div className="text-[11px] font-mono text-crm-g500">{s.sku}</div>
                      </td>
                      <td className="py-3 px-3 tabular-nums font-semibold">
                        {toPersianDigits(s.requestedQty)}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-crm-g500">{s.stockSource}</td>
                      <td className="py-3 px-3">
                        <select
                          value={s.status}
                          disabled={busyId === s.id || !canEditSupply}
                          onChange={(e) => handleUpdateSupplyStatus(s.id, e.target.value)}
                          className="px-2 py-1 border border-crm-g200 rounded text-xs bg-white"
                        >
                          {Object.entries(SUPPLY_STATUS_MAP).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: SHIPPING */}
      {tab === 'shipping' && (
        <div className="space-y-3">
          {canCreateShipping && <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowShipModal(true)}
              className="px-3.5 py-2 bg-[#E56B1E] hover:bg-[#B4501A] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت مرسوله / ارسال سفارش</span>
            </button>
          </div>}
          <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
                <tr>
                  <th className="py-3 px-3">کد مرسوله و سفارش</th>
                  <th className="py-3 px-3">مشتری و گیرنده</th>
                  <th className="py-3 px-3">باربری / کد رهگیری</th>
                  <th className="py-3 px-3">تاریخ‌های تحویل</th>
                  <th className="py-3 px-3">وضعیت و چاپ حواله</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {shipments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-crm-g400">
                      مرسوله‌ای ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  shipments.map((sh: any) => (
                    <tr key={sh.id}>
                      <td className="py-3 px-3">
                        <div className="font-mono font-bold text-crm-g800">{sh.code}</div>
                        <div className="text-[11px] text-crm-g500">
                          سفارش: {sh.orderNumber} {sh.isPartial ? '(ارسال جزئی)' : '(کامل)'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-crm-g900">{sh.customerName}</div>
                        <div className="text-[11px] text-crm-g500">
                          تحویل‌گیرنده: {sh.recipientName || '—'}
                        </div>
                        <ul className="mt-1 space-y-0.5 text-[10px] text-crm-g600">
                          {(sh.items || []).map((item: any, index: number) => <li key={`${item.orderItemId || item.sku}-${index}`}>{item.title}: {toPersianDigits(item.quantity)}</li>)}
                        </ul>
                      </td>
                      <td className="py-3 px-3">
                        <div>{sh.carrierName || sh.method}</div>
                        {sh.trackingCode && (
                          <div className="font-mono text-[11px] text-crm-brand-hover">{sh.trackingCode}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-crm-g600 space-y-0.5">
                        <div>درخواستی: {sh.requestedDeliveryDate || '—'}</div>
                        <div>توافقی: {sh.agreedDeliveryDate || '—'}</div>
                        <div>واقعی: {sh.actualDeliveredDate || '—'}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <select
                            value={sh.status}
                            disabled={busyId === sh.id || !canEditShipping}
                            onChange={(e) => handleUpdateShipment(sh.id, e.target.value)}
                            className="px-2 py-1 border border-crm-g200 rounded text-xs bg-white"
                          >
                            {Object.entries(SHIP_STATUS_MAP).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const ord = allOrders.find((o: any) => o.id === sh.orderId) || {
                                orderNumber: sh.orderNumber,
                                customerName: sh.customerName,
                                items: [],
                              };
                              setExitSlipTarget({ order: ord, shipment: sh });
                            }}
                            className="px-2.5 py-1 bg-[#2E2F33] hover:bg-[#2E2F33] text-white rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>چاپ برگ خروج / بارنامه</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: RETURNS */}
      {tab === 'returns' && (
        <div className="space-y-3">
          {canCreateReturns && <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowReturnModal(true)}
              className="px-3.5 py-2 bg-crm-danger hover:bg-crm-danger text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت درخواست لغو / مرجوعی</span>
            </button>
          </div>}
          <div className="bg-white border border-crm-g200 rounded-xl overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-crm-g50 border-b border-crm-g200 text-crm-g600">
                <tr>
                  <th className="py-3 px-3">کد و نوع</th>
                  <th className="py-3 px-3">مشتری و سفارش</th>
                  <th className="py-3 px-3">علت</th>
                  <th className="py-3 px-3">مبلغ بازگشت</th>
                  <th className="py-3 px-3">وضعیت رسیدگی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-crm-g100">
                {returnsList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-crm-g400">
                      مورد لغو یا مرجوعی ثبت نشده است.
                    </td>
                  </tr>
                ) : (
                  returnsList.map((rt: any) => (
                    <tr key={rt.id}>
                      <td className="py-3 px-3">
                        <div className="font-mono font-bold text-crm-g800">{rt.code}</div>
                        <div className="text-[11px] text-crm-g500">{rt.type}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-crm-g900">{rt.customerName}</div>
                        <div className="text-[11px] text-crm-g500">{rt.orderNumber || '—'}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-crm-g800">{rt.reasonCategory}</div>
                        <div className="text-[11px] text-crm-g500">{rt.reasonDetails}</div>
                      </td>
                      <td className="py-3 px-3 tabular-nums font-semibold">
                        {formatPersianNumber(rt.refundAmount || 0)}
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={rt.status}
                          disabled={busyId === rt.id || !canEditReturns}
                          onChange={(e) => handleUpdateReturn(rt.id,e.target.value,e.target.value==='rejected'?'rejected':undefined,returnReceiptNotes[rt.id])}
                          className="px-2 py-1 border border-crm-g200 rounded text-xs bg-white"
                        >
                          <option value="open" disabled={rt.status!=='open'}>ثبت شده</option>
                          <option value="inspecting" disabled={!['open','inspecting'].includes(rt.status)}>در حال بررسی فنی</option>
                          <option value="approved" disabled={!['open','inspecting','approved'].includes(rt.status)||['pending','rejected'].includes(rt.resolution)}>تأیید شده</option>
                          <option value="rejected" disabled={rt.status==='completed'}>رد شده</option>
                          <option value="completed" disabled={!['approved','completed'].includes(rt.status)||(['partial_return','full_return','exchange'].includes(rt.type)&&!rt.warehouseReceiptAt)}>دریافت و تکمیل شده</option>
                        </select>
                        {rt.quantityApplied===undefined&&['partial_return','full_return','exchange'].includes(rt.type)&&<div className="text-[11px] text-crm-warning mt-1">درخواست قدیمی؛ نیازمند تطبیق دستی</div>}
                        {!['completed','rejected'].includes(rt.status)&&<div className="mt-2 space-y-2">
                          <select aria-label="نتیجه رسیدگی مرجوعی" value={rt.resolution||'pending'} disabled={busyId===rt.id || !canEditReturns}
                            onChange={e=>handleUpdateReturn(rt.id,rt.status,e.target.value)}
                            className="block w-full px-2 py-1 border border-crm-g200 rounded text-xs">
                            <option value="pending">نتیجه رسیدگی مشخص نشده</option><option value="exchange">تعویض کالا</option>
                            <option value="refund_requested">درخواست بازگشت وجه</option><option value="accounting_credit_note">درخواست سند اصلاحی</option>
                          </select>
                          {rt.status==='approved'&&['partial_return','full_return','exchange'].includes(rt.type)&&
                            <input aria-label="توضیحات دریافت کالای برگشتی" placeholder="شرح دریافت و بررسی کالای برگشتی" value={returnReceiptNotes[rt.id]??rt.technicalInspectionNote??''}
                              onChange={e=>setReturnReceiptNotes(old=>({...old,[rt.id]:e.target.value}))} disabled={!canEditReturns} className="w-full px-2 py-1 border rounded text-xs"/>}
                          { ['partial_return','full_return','exchange'].includes(rt.type)&&rt.status==='approved'&&(rt.warehouseReceiptAt
                            ? <div className="text-[11px] text-crm-success mt-1">دریافت انبار ثبت شده؛ کالا در قرنطینه است.</div>
                            : <button type="button" disabled={!canReceiveReturns||busyId===rt.id} onClick={()=>void handleReceiveReturn(rt.id)} className="mt-1 w-full px-2.5 py-2 rounded-lg bg-crm-brand-soft text-crm-brand-hover font-bold border border-crm-brand-line disabled:opacity-50">ثبت دریافت فیزیکی در انبار و قرنطینه</button>)}
                        </div>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Printable Official Warehouse Exit Slip & Waybill Modal (A4) */}
      {exitSlipTarget && (
        <div className="fixed inset-0 bg-crm-g900/60 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-4xl overflow-hidden shadow-2xl my-6">
            <div className="px-5 py-3 bg-[#2E2F33] text-white flex items-center justify-between print:hidden">
              <span className="text-sm font-bold">
                چاپ رسمی برگ خروج کالا از انبار و رسید تحویل باربری — سفارش {exitSlipTarget.order?.orderNumber}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-1.5 bg-[#E56B1E] hover:bg-[#B4501A] text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>چاپ A4 / ذخیره PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExitSlipTarget(null)}
                  className="p-1.5 text-crm-g300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-5 text-xs text-crm-g900 max-h-[82vh] overflow-y-auto print:max-h-none print:overflow-visible">
              {/* Header */}
              <div className="border-2 border-crm-g800 rounded-lg p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  {bootstrap.sellerProfile?.logoImageDataUrl && (
                    <img
                      src={bootstrap.sellerProfile.logoImageDataUrl}
                      alt="لوگوی شرکت"
                      className="h-14 w-auto object-contain"
                    />
                  )}
                  <div>
                    <div className="text-base font-extrabold text-crm-g900">
                      {bootstrap.sellerProfile?.name || 'صنعت پیشه / قطعه سرام'}
                    </div>
                    <div className="text-[11px] text-crm-g600 mt-0.5">
                      {bootstrap.sellerProfile?.address || ''}{' '}
                      {bootstrap.sellerProfile?.phone
                        ? `| تلفن: ${toPersianDigits(bootstrap.sellerProfile.phone)}`
                        : ''}
                    </div>
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-sm font-extrabold bg-crm-g900 text-white px-4 py-1.5 rounded">
                    برگ رسمی خروج کالا از انبار و رسید تحویل باربری
                  </div>
                  <div className="text-[11px] text-crm-g700 mt-1 font-mono">
                    شماره سفارش: <strong>{exitSlipTarget.order?.orderNumber || '—'}</strong> | شماره حواله:{' '}
                    <strong>{exitSlipTarget.shipment?.code || `WH-${exitSlipTarget.order?.orderNumber || ''}`}</strong>
                  </div>
                </div>
              </div>

              {/* Recipient & Carrier Details */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-crm-g50 border border-crm-g400 rounded-lg p-3.5">
                <div>
                  <span className="text-crm-g500">خریدار / شرکت: </span>
                  <strong className="text-crm-g900">
                    {exitSlipTarget.order?.customerName}{' '}
                    {exitSlipTarget.order?.companyName ? `(${exitSlipTarget.order.companyName})` : ''}
                  </strong>
                </div>
                <div>
                  <span className="text-crm-g500">نام تحویل‌گیرنده: </span>
                  <strong className="text-crm-g900">
                    {exitSlipTarget.shipment?.recipientName || exitSlipTarget.order?.customerName || '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-crm-g500">تلفن هماهنگی: </span>
                  <strong className="font-mono">
                    {toPersianDigits(
                      exitSlipTarget.shipment?.recipientPhone || exitSlipTarget.order?.phone || '—'
                    )}
                  </strong>
                </div>
                <div>
                  <span className="text-crm-g500">روش ارسال و باربری: </span>
                  <strong className="text-crm-g900">
                    {exitSlipTarget.shipment?.carrierName || exitSlipTarget.shipment?.method || 'تحویل انبار / باربری'}
                  </strong>
                </div>
                <div>
                  <span className="text-crm-g500">شماره بارنامه / رهگیری: </span>
                  <strong className="font-mono text-crm-brand-hover">
                    {exitSlipTarget.shipment?.trackingCode || '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-crm-g500">تاریخ صدور برگ خروج: </span>
                  <strong className="font-mono">
                    {new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                    }).format(new Date())}
                  </strong>
                </div>
                <div className="sm:col-span-3">
                  <span className="text-crm-g500">آدرس مقصد تحویل: </span>
                  <strong className="text-crm-g900">
                    {exitSlipTarget.shipment?.deliveryAddress || 'طبق آدرس ثبت‌شده در پرونده مشتری'}
                  </strong>
                </div>
              </div>

              {/* Items Table */}
              <table className="w-full text-right text-xs border-collapse border border-crm-g800">
                <thead>
                  <tr className="bg-crm-g100 border-b border-crm-g800 font-bold">
                    <th className="border border-crm-g400 py-2 px-2 w-12 text-center">ردیف</th>
                    <th className="border border-crm-g400 py-2 px-2">کد فنی / SKU</th>
                    <th className="border border-crm-g400 py-2 px-2">شرح کامل کالا / قطعه</th>
                    <th className="border border-crm-g400 py-2 px-2 text-center">واحد</th>
                    <th className="border border-crm-g400 py-2 px-2 text-center">تعداد کل سفارش</th>
                    <th className="border border-crm-g400 py-2 px-2 text-center">تعداد تحویلی در این حواله</th>
                    <th className="border border-crm-g400 py-2 px-2">کنترل کیفی (QC) و ملاحظات بسته‌بندی</th>
                  </tr>
                </thead>
                <tbody>
                  {(exitSlipTarget.order?.items || []).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-crm-g500">
                        اقلام سفارش در شرح پرونده ثبت شده است.
                      </td>
                    </tr>
                  ) : (
                    (exitSlipTarget.order?.items || []).map((item: any, idx: number) => (
                      <tr key={idx} className="border-b border-crm-g300">
                        <td className="border border-crm-g300 py-2.5 px-2 text-center font-mono">
                          {toPersianDigits(idx + 1)}
                        </td>
                        <td className="border border-crm-g300 py-2.5 px-2 font-mono">{item.sku || '—'}</td>
                        <td className="border border-crm-g300 py-2.5 px-2 font-bold">{item.title}</td>
                        <td className="border border-crm-g300 py-2.5 px-2 text-center">{item.unit || 'عدد'}</td>
                        <td className="border border-crm-g300 py-2.5 px-2 text-center font-mono font-bold">
                          {toPersianDigits(item.quantity || 1)}
                        </td>
                        <td className="border border-crm-g300 py-2.5 px-2 text-center font-mono font-extrabold text-crm-brand-hover">
                          {toPersianDigits(item.quantity || 1)}
                        </td>
                        <td className="border border-crm-g300 py-2.5 px-2 text-crm-g600">
                          سالم و کنترل‌شده — آماده بارگیری
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              {/* 3 Official Signature Boxes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
                <div className="border border-crm-g400 rounded-lg p-3.5 min-h-[115px] flex flex-col justify-between">
                  <div className="font-bold text-crm-g800">۱. مهر و امضای مسئول انبار / تحویل‌دهنده</div>
                  {bootstrap.sellerProfile?.stampImageDataUrl && (
                    <img
                      src={bootstrap.sellerProfile.stampImageDataUrl}
                      alt="مهر انبار"
                      className="h-14 w-auto object-contain self-center"
                    />
                  )}
                  <div className="text-[10px] text-crm-g500">تایید خروج فیزیکی و سلامت اقلام</div>
                </div>
                <div className="border border-crm-g400 rounded-lg p-3.5 min-h-[115px] flex flex-col justify-between">
                  <div className="font-bold text-crm-g800">۲. نام، تاریخ و امضای راننده / مامور باربری</div>
                  <div className="text-[10px] text-crm-g500">
                    اقلام فوق صحیح و سالم جهت حمل تحویل گرفته شد.
                  </div>
                </div>
                <div className="border border-crm-g400 rounded-lg p-3.5 min-h-[115px] flex flex-col justify-between">
                  <div className="font-bold text-crm-g800">۳. نام، تاریخ، مهر و امضای تحویل‌گیرنده (مشتری)</div>
                  <div className="text-[10px] text-crm-g500">
                    اقلام فوق منطبق با سفارش، صحیح و سالم تحویل گردید.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Supply Modal */}
      {showSupplyModal && canCreateSupply && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">درخواست بررسی موجودی / تأمین</span>
              <button type="button" onClick={() => setShowSupplyModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSupply} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">سفارش مرتبط (الزامی)</label>
                <select
                  required
                  value={supOrderId}
                  onChange={(e) => { setSupOrderId(e.target.value); setSupLineId(''); }}
                  className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                >
                  <option value="">انتخاب سفارش</option>
                  {allOrders.map((o: any) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} — {o.customerName}
                    </option>
                  ))}
                </select>
              </div>
              <label className="block font-semibold">قلم واقعی سفارش
                <select required value={supLineId} onChange={(e) => {
                  const line = allOrders.find((order: any) => order.id === supOrderId)?.items.find((item: any) => item.id === e.target.value);
                  setSupLineId(e.target.value); setSupSku(line?.sku || ''); setSupTitle(line?.title || '');
                  setSupQty(line ? Math.max(1, Number(line.quantity) - Number(line.suppliedQuantity || 0)) : 1);
                }} className="mt-1 w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white" disabled={!supOrderId}>
                  <option value="">انتخاب کالا از سفارش</option>
                  {(allOrders.find((order: any) => order.id === supOrderId)?.items || []).map((item: any) => <option key={item.id} value={item.id}>{item.title} · {item.sku || 'بدون SKU'} · تعداد {item.quantity}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label>کد / SKU<input readOnly value={supSku} className="mt-1 w-full px-3 py-2 border border-crm-g300 rounded-lg bg-crm-g50" /></label>
                <label>تعداد بررسی<input type="number" min={1} max={Math.max(1, Number(selectedSupplyLine?.quantity || 1) - Number(selectedSupplyLine?.suppliedQuantity || 0))} required value={supQty} onChange={(e) => setSupQty(Number(e.target.value))} className="mt-1 w-full px-3 py-2 border border-crm-g300 rounded-lg" /></label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSupplyModal(false)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer"
                >
                  ثبت درخواست
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shipment Modal */}
      {showShipModal && canCreateShipping && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-lg overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">ثبت مرسوله ارسال</span>
              <button type="button" onClick={() => setShowShipModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateShipment} className="p-4 space-y-3 text-xs">
              <select
                required
                value={shipOrderId}
                onChange={(e) => {
                  const order = allOrders.find((item: any) => item.id === e.target.value);
                  setShipOrderId(e.target.value);
                  setShipQuantities(Object.fromEntries((order?.items || []).map((item: any) => [item.id, Math.max(0, Number(item.quantity) - Number(item.shippedQuantity || 0))])));
                }}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >
                <option value="">انتخاب سفارش *</option>
                {allOrders.map((o: any) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} — {o.customerName} · {['paid', 'credit_approved'].includes(o.financialStatus) ? 'مالی مجاز' : 'منتظر تأیید مالی'}
                  </option>
                ))}
              </select>
              {shipOrderId && <fieldset className="rounded-lg border border-crm-g200 p-3 space-y-2"><legend className="px-1 font-bold">اقلام و تعداد تحویل از سفارش</legend>
                {(allOrders.find((order: any) => order.id === shipOrderId)?.items || []).map((item: any) => {
                  const maximum = Math.max(0, Number(item.quantity) - Number(item.shippedQuantity || 0));
                  return <label key={item.id} className="flex items-center justify-between gap-3 rounded bg-crm-g50 p-2"><span className="min-w-0"><span className="block truncate font-semibold">{item.title}</span><span className="text-crm-g500">{item.sku || 'بدون SKU'} · باقیمانده {toPersianDigits(maximum)}</span></span><input aria-label={`تعداد ${item.title}`} type="number" min={0} max={maximum} value={shipQuantities[item.id] ?? 0} onChange={(event) => setShipQuantities((old) => ({...old, [item.id]: Math.min(maximum, Math.max(0, Number(event.target.value) || 0))}))} className="w-20 rounded border border-crm-g300 px-2 py-2 text-center" /></label>;
                })}
              </fieldset>}
              {shipOrderId && !['paid', 'credit_approved'].includes(allOrders.find((order: any) => order.id === shipOrderId)?.financialStatus) && <p role="alert" className="rounded-lg border border-crm-warning bg-crm-warning-soft p-3 text-crm-warning">ارسال این سفارش تا تأیید پرداخت یا اعتبار، از سمت سرور نیز مسدود است.</p>}
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={shipMethod}
                  onChange={(e) => setShipMethod(e.target.value as any)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                >
                  <option value="freight">باربری</option>
                  <option value="courier">پیک</option>
                  <option value="post">پست / تیپاکس</option>
                  <option value="in_person_pickup">تحویل حضوری</option>
                  <option value="company_van">خودرو شرکت</option>
                </select>
                <input
                  type="text"
                  placeholder="نام باربری / شرکت حمل"
                  value={shipCarrier}
                  onChange={(e) => setShipCarrier(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="کد رهگیری / شماره بارنامه"
                  value={shipTracking}
                  onChange={(e) => setShipTracking(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg font-mono"
                />
                <input
                  type="text"
                  placeholder="تحویل‌گیرنده"
                  value={shipRecipient}
                  onChange={(e) => setShipRecipient(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="تاریخ تحویل درخواستی (مثال: 1404/02/15)"
                  value={shipRequestedDate}
                  onChange={(e) => setShipRequestedDate(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg"
                />
                <input
                  type="text"
                  placeholder="تاریخ تحویل توافقی"
                  value={shipAgreedDate}
                  onChange={(e) => setShipAgreedDate(e.target.value)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg"
                />
              </div>
              <input
                type="text"
                placeholder="آدرس مقصد"
                value={shipAddress}
                onChange={(e) => setShipAddress(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shipIsPartial}
                  onChange={(e) => setShipIsPartial(e.target.checked)}
                />
                <span>این مرسوله ارسال جزئی (بخشی از سفارش) است</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowShipModal(false)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#E56B1E] text-white font-bold rounded-lg cursor-pointer"
                >
                  ثبت مرسوله
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Return Modal */}
      {showReturnModal && canCreateReturns && (
        <div className="fixed inset-0 bg-crm-g900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-crm-g200 w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 bg-[#2E2F33] text-white flex justify-between items-center">
              <span className="text-sm font-bold">ثبت لغو یا مرجوعی (غیرمخرب)</span>
              <button type="button" onClick={() => setShowReturnModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateReturn} className="p-4 space-y-3 text-xs">
              <select
                required
                value={retOrderId}
                onChange={(e) => {setRetOrderId(e.target.value);setRetQuantities({});setRetRefund(0);}}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg bg-white"
              >
                <option value="">انتخاب سفارش مرتبط *</option>
                {allOrders.map((o: any) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} — {o.customerName}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={retType}
                  onChange={(e) => {setRetType(e.target.value as any);setRetQuantities({});setRetRefund(0);}}
                  className="px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                >
                  <option value="partial_return">مرجوعی جزئی</option>
                  <option value="full_return">مرجوعی کامل</option>
                  <option value="order_cancel">لغو سفارش</option>
                  <option value="exchange">تعویض کالا</option>
                </select>
                <select
                  value={retReasonCat}
                  onChange={(e) => setRetReasonCat(e.target.value as any)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg bg-white"
                >
                  <option value="mismatch">عدم تطابق فنی</option>
                  <option value="defect">خرابی / نقص</option>
                  <option value="shipping_damage">آسیب در حمل</option>
                  <option value="delay">تأخیر در تحویل</option>
                  <option value="customer_change">انصراف مشتری</option>
                  <option value="other">سایر</option>
                </select>
              </div>
              {retType!=='order_cancel'&&retOrderId&&<div className="space-y-2 max-h-44 overflow-y-auto rounded-lg border border-crm-g200 p-2">
                {(allOrders.find((o:any)=>o.id===retOrderId)?.items||[]).map((item:any)=>{
                  const maximum=Math.max(0,Number(item.shippedQuantity||0)-Number(item.returnedQuantity||0));
                  return <label key={item.id} className="flex items-center justify-between gap-2 rounded bg-crm-g50 p-2">
                    <span className="min-w-0"><span className="block font-semibold truncate">{item.title}</span><span className="text-crm-g500">تحویل‌شده و مرجوع‌نشده: {toPersianDigits(maximum)}</span></span>
                    <input aria-label={'تعداد مرجوعی '+item.title} type="number" min={0} max={maximum} step={1} disabled={retType==='full_return'||maximum===0}
                      value={retType==='full_return'?maximum:retQuantities[item.id]??0}
                      onChange={e=>setRetQuantities(old=>({...old,[item.id]:Math.min(maximum,Math.max(0,Math.floor(Number(e.target.value)||0)))}))}
                      className="w-16 border rounded px-2 py-1 text-center"/>
                  </label>;
                })}
              </div>}
              {retType!=='order_cancel'&&<input
                type="number"
                min={0}
                aria-label="مبلغ پیشنهادی بازگشت وجه"
                placeholder={'مبلغ پیشنهادی ('+(allOrders.find((o:any)=>o.id===retOrderId)?.currency==='IRR'?'ریال':'تومان')+')'}
                value={retRefund}
                onChange={(e) => setRetRefund(Number(e.target.value))}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg tabular-nums"
              />}
              <p className="text-crm-g500">مبلغ صرفاً پیشنهادی است؛ بازپرداخت و سند حسابداری خودکار ثبت نمی‌شود.</p>
              <textarea
                rows={2}
                required
                placeholder="شرح دقیق علت مرجوعی یا لغو *"
                value={retReason}
                onChange={(e) => setRetReason(e.target.value)}
                className="w-full px-3 py-2 border border-crm-g300 rounded-lg"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowReturnModal(false)}
                  className="px-3 py-2 border border-crm-g300 rounded-lg cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-crm-danger text-white font-bold rounded-lg cursor-pointer"
                >
                  ثبت سند مرجوعی
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
