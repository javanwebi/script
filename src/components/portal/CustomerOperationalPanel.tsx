import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, LoaderCircle, Package, RefreshCw, Truck } from 'lucide-react';
import { fetchCustomerPortalOperations, type CustomerOperationalOrder, type CustomerOperationalResult, type CustomerOperationalShipment } from '../../services/customerPortalOperations';

const orderStatuses: Record<string, string> = {
  draft: 'پیش‌نویس', confirmed: 'تأیید سفارش', in_progress: 'در حال انجام', completed: 'تکمیل‌شده',
  cancelled: 'لغوشده', returned: 'مرجوع‌شده',
};
const supplyStatuses: Record<string, string> = {
  pending_check: 'در انتظار بررسی انبار', checking: 'در حال بررسی موجودی', shortage: 'کسری موجودی',
  procuring: 'در حال تأمین', partial_ready: 'بخشی آماده؛ باقی در حال تأمین', ready: 'آماده‌سازی کامل',
};
const shippingStatuses: Record<string, string> = {
  not_shipped: 'هنوز ارسال نشده', preparing: 'در حال آماده‌سازی', ready_to_ship: 'آماده ارسال / مراجعه',
  partially_shipped: 'ارسال بخشی از سفارش', shipped: 'ارسال شده', delivered: 'تحویل کامل', delayed: 'دارای تأخیر',
};
const itemStatuses: Record<string, string> = {
  available: 'موجود', needs_check: 'در انتظار بررسی', reserved: 'رزرو شده', shortage: 'کسری موجودی',
  needs_procurement: 'نیازمند تأمین', procuring: 'در حال تأمین', ready_for_delivery: 'آماده تحویل', out_of_stock: 'ناموجود',
};
const shipmentStatuses: Record<string, string> = {
  preparing: 'در حال آماده‌سازی', ready: 'آماده تحویل / ارسال', in_transit: 'در مسیر ارسال',
  delivered: 'تحویل‌شده', delayed: 'با تأخیر', cancelled: 'لغوشده',
};
const methods: Record<string, string> = {
  in_person_pickup: 'مراجعه حضوری', courier: 'پیک', freight: 'باربری', post: 'پست', company_van: 'خودروی شرکت', other: 'روش دیگر',
};
const faDate = (value?: string | null) => {
  if (!value) return 'ثبت نشده';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('fa-IR');
};
const digits = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
const latest = (items: CustomerOperationalShipment[]) => [...items].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

function OrderCard({ order, shipments, includeShipments = true }: { order: CustomerOperationalOrder; shipments: CustomerOperationalShipment[]; includeShipments?: boolean }) {
  const parcels = includeShipments ? latest(shipments.filter(item => item.externalOrderId === order.externalOrderId)) : [];
  return <article className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><p className="text-[11px] font-semibold text-slate-500">شماره سفارش</p><bdi dir="ltr" className="mt-1 block break-all text-base font-black text-slate-900">{order.orderNumber}</bdi></div>
      <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700">{orderStatuses[order.status] || 'وضعیت ثبت‌شده در CRM'}</span>
    </header>
    <div className="mt-4 grid gap-2 sm:grid-cols-2">
      <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">انبار و تأمین</p><p className="mt-1 text-sm font-bold text-slate-800">{supplyStatuses[order.supplyStatus] || 'در انتظار به‌روزرسانی انبار'}</p></div>
      <div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">آماده‌سازی و ارسال</p><p className="mt-1 text-sm font-bold text-slate-800">{shippingStatuses[order.shippingStatus] || 'وضعیت ارسال ثبت نشده'}</p></div>
    </div>
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      <span>تحویل درخواستی: {faDate(order.requestedDeliveryDate)}</span><span>زمان تأییدشده: {faDate(order.agreedDeliveryDate)}</span>
      {order.actualDeliveryDate && <span className="font-bold text-emerald-700">تحویل: {faDate(order.actualDeliveryDate)}</span>}
    </div>
    <div className="mt-4 space-y-2">
      {order.items.map((item, index) => <div key={`${item.sku}-${index}`} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs">
        <span className="min-w-0 flex-1 font-semibold text-slate-800">{item.title}<small className="mr-2 text-slate-500" dir="ltr">{item.sku}</small></span>
        <span className="text-slate-600">{digits(item.shippedQuantity)} از {digits(item.quantity)} ارسال</span>
        <span className="text-slate-500">{itemStatuses[item.supplyStatus] || 'در حال بررسی'}</span>
      </div>)}
    </div>
    {parcels.length > 0 && <div className="mt-4 border-t border-slate-100 pt-3">
      <h4 className="flex items-center gap-2 text-xs font-black text-slate-800"><Truck size={15}/> مرسوله‌های مرتبط ({digits(parcels.length)})</h4>
      <div className="mt-2 space-y-2">{parcels.map(parcel => <div key={parcel.id} className="rounded-xl border border-slate-200 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><bdi dir="ltr" className="text-xs font-bold">{parcel.code}</bdi><span className="text-xs font-bold text-teal-800">{shipmentStatuses[parcel.status] || 'وضعیت ثبت‌شده'}</span></div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600"><span>{methods[parcel.method] || 'روش ارسال ثبت‌شده'}</span>{parcel.carrierName && <span>{parcel.carrierName}</span>}{parcel.trackingCode && <span>رهگیری: <bdi dir="ltr" className="font-bold">{parcel.trackingCode}</bdi></span>}</div>
        {parcel.status === 'delayed' && parcel.delayReason && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-900">علت تأخیر: {parcel.delayReason}</p>}
        {parcel.isPartial && <p className="mt-2 text-xs font-semibold text-sky-800">این مرسوله بخشی از سفارش است.</p>}
        {parcel.status === 'delivered' && <p className="mt-2 text-xs font-semibold text-emerald-700">تحویل ثبت‌شده: {faDate(parcel.actualDeliveredDate)}</p>}
      </div>)}</div>
    </div>}
    <p className="mt-3 text-[10px] text-slate-400">آخرین تغییر عملیاتی: {faDate(order.updatedAt)}</p>
  </article>;
}

function ShipmentCard({ shipment }: { shipment: CustomerOperationalShipment }) {
  const isComplete = shipment.status === 'delivered';
  return <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
    <div className="flex items-start justify-between gap-3"><div><p className="text-[11px] text-slate-500">مرسوله · سفارش {shipment.orderNumber}</p><bdi dir="ltr" className="mt-1 block text-sm font-black">{shipment.code}</bdi></div><span className={'rounded-full px-3 py-1.5 text-xs font-bold '+(isComplete?'bg-emerald-50 text-emerald-800':shipment.status==='delayed'?'bg-amber-50 text-amber-900':'bg-sky-50 text-sky-900')}>{shipmentStatuses[shipment.status] || 'وضعیت ثبت‌شده'}</span></div>
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600"><span>{methods[shipment.method] || 'روش ارسال ثبت‌شده'}</span>{shipment.carrierName && <span>حمل‌کننده: {shipment.carrierName}</span>}{shipment.trackingCode && <span>کد رهگیری: <bdi dir="ltr" className="font-bold text-slate-900">{shipment.trackingCode}</bdi></span>}</div>
    {shipment.delayReason && shipment.status === 'delayed' && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900"><AlertTriangle className="ml-1 inline" size={14}/>علت تأخیر: {shipment.delayReason}</p>}
    <div className="mt-3 space-y-1 border-t border-slate-100 pt-3">{shipment.items.map((item, index) => <p key={`${item.sku}-${index}`} className="text-xs text-slate-700">{item.title} · {digits(item.quantity)} عدد</p>)}</div>
    <p className="mt-3 flex items-center gap-1 text-[10px] text-slate-400"><Clock3 size={12}/> آخرین به‌روزرسانی: {faDate(shipment.updatedAt)}</p>
  </article>;
}

export function CustomerOperationalPanel({ view }: { view: 'orders' | 'shipments' }) {
  const [data, setData] = useState<CustomerOperationalResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError('');
    try { setData(await fetchCustomerPortalOperations(signal)); }
    catch (cause) {
      if (signal?.aborted) return;
      setError(cause instanceof Error ? cause.message : 'CUSTOMER_OPERATIONS_UNAVAILABLE');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [load]);

  const errorText: Record<string, string> = {
    PORTAL_SESSION_REQUIRED: 'نشست معتبر پیدا نشد. دوباره وارد حساب خود شوید.',
    CUSTOMER_SESSION_REQUIRED: 'این بخش فقط برای نشست مشتری فعال در دسترس است.',
    PORTAL_CUSTOMER_ID_UNAVAILABLE: 'شناسه معتبر حساب مشتری در نشست پیدا نشد؛ اطلاعات خصوصی نمایش داده نمی‌شود.',
    CRM_CUSTOMER_LINK_AMBIGUOUS: 'ارتباط حساب با پرونده CRM یکتا نیست؛ برای جلوگیری از نمایش اطلاعات اشتباه، داده‌ای بارگذاری نشد.',
    CUSTOMER_OWNERSHIP_AMBIGUOUS: 'پرونده CRM یکتا نیست؛ پشتیبانی باید ارتباط مالکیت را بررسی کند.',
    CUSTOMER_OPERATIONS_NOT_CONFIGURED: 'ارتباط امن پنل با CRM روی سرور تنظیم نشده است.',
    CUSTOMER_OPERATIONS_AUTH_FAILED: 'دسترسی امن CRM برقرار نشد؛ مدیر سامانه باید کلید سرور را بررسی کند.',
    CUSTOMER_OPERATIONS_DISCONNECTED: 'ارتباط با سرور CRM قطع شد. اتصال را بررسی و دوباره تلاش کنید.',
    CUSTOMER_OPERATIONS_RESPONSE_INVALID: 'پاسخ CRM با هویت همین حساب تطبیق نکرد؛ اطلاعات نمایش داده نشد.',
    CUSTOMER_OPERATIONS_UNAVAILABLE: 'اطلاعات عملیاتی موقتاً در دسترس نیست.',
  };
  const orders = data?.orders || [];
  const shipments = data?.shipments || [];
  const openShipments = shipments.filter(item => item.status !== 'cancelled');
  return <section dir="rtl" aria-busy={loading} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-[10px] font-bold tracking-wide text-teal-800">پیوند امن نشست مشتری با پرونده CRM</p><h3 className="mt-1 flex items-center gap-2 text-base font-black text-slate-900">{view === 'orders' ? <Package size={18}/> : <Truck size={18}/>} {view === 'orders' ? 'وضعیت عملیاتی سفارش‌ها' : 'مرسوله‌های ثبت‌شده در CRM'}</h3><p className="mt-1 text-xs text-slate-500">وضعیت‌ها از پرونده انبار و ارسال خوانده می‌شوند.</p></div>
      <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 disabled:opacity-50"><RefreshCw size={14} className={loading?'animate-spin':''}/> تازه‌سازی</button>
    </header>
    {loading && <div role="status" className="mt-4 flex items-center gap-2 rounded-xl bg-white p-4 text-sm text-slate-600"><LoaderCircle size={18} className="animate-spin text-teal-700"/>در حال دریافت امن اطلاعات سفارش و مرسوله…</div>}
    {!loading && error && <div role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><p className="flex items-center gap-2 font-bold"><AlertTriangle size={17}/>{errorText[error] || 'خواندن وضعیت عملیاتی انجام نشد. دوباره تلاش کنید.'}</p><button type="button" onClick={() => void load()} className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold">تلاش دوباره</button></div>}
    {!loading && !error && data?.state === 'unlinked' && <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm leading-6 text-slate-600">پرونده یکتای CRM به حساب تأییدشده شما پیوند نخورده است. تا زمان بررسی و ثبت ارتباط معتبر، هیچ سفارش یا مرسوله خصوصی نمایش داده نمی‌شود.</div>}
    {!loading && !error && data?.state === 'empty' && <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm leading-6 text-slate-600">برای این پرونده سفارش عملیاتی قابل نمایش ثبت نشده است.</div>}
    {!loading && !error && data?.state === 'ready' && view === 'orders' && <div className="mt-4 grid gap-3 xl:grid-cols-2">{orders.map(order => <OrderCard key={order.externalOrderId} order={order} shipments={shipments}/>)}</div>}
    {!loading && !error && data?.state === 'ready' && view === 'shipments' && <>
      {openShipments.length > 0 ? <div className="mt-4 grid gap-3 xl:grid-cols-2">{openShipments.map(shipment => <ShipmentCard key={shipment.id} shipment={shipment}/>)}</div> : <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-600">هنوز مرسوله‌ای ثبت نشده است؛ وضعیت تأمین و آماده‌سازی سفارش‌ها در زیر آمده است.</div>}
      <div className="mt-4 grid gap-3 xl:grid-cols-2">{orders.map(order => <OrderCard key={order.externalOrderId} order={order} shipments={shipments} includeShipments={false}/>)}</div>
    </>}
    {!loading && !error && data?.state === 'ready' && orders.length === 0 && <div className="mt-4 rounded-xl bg-white p-4 text-sm text-slate-600"><CheckCircle2 size={16} className="ml-1 inline text-teal-700"/>اطلاعات به‌روز است؛ سفارش قابل پیوند به حساب سایت ثبت نشده است.</div>}
  </section>;
}
