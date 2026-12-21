import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clock3, LoaderCircle, Package, RefreshCw, Search, Truck } from 'lucide-react';
import { fetchCustomerPortalOperations, type CustomerOperationalOrder, type CustomerOperationalResult, type CustomerOperationalShipment, type CustomerOperationsQuery } from '../../services/customerPortalOperations';

const orderStatuses: Record<string, string> = { draft: 'پیش‌نویس', confirmed: 'تأیید سفارش', in_progress: 'در حال انجام', completed: 'تکمیل‌شده', cancelled: 'لغوشده', returned: 'مرجوع‌شده' };
const supplyStatuses: Record<string, string> = { pending_check: 'در انتظار بررسی انبار', checking: 'در حال بررسی موجودی', shortage: 'کسری موجودی', procuring: 'در حال تأمین', partial_ready: 'بخشی آماده؛ باقی در حال تأمین', ready: 'آماده‌سازی کامل' };
const shippingStatuses: Record<string, string> = { not_shipped: 'هنوز ارسال نشده', preparing: 'در حال آماده‌سازی', ready_to_ship: 'آماده ارسال / مراجعه', partially_shipped: 'ارسال بخشی از سفارش', shipped: 'ارسال شده', delivered: 'تحویل کامل', delayed: 'دارای تأخیر' };
const itemStatuses: Record<string, string> = { available: 'موجود', needs_check: 'در انتظار بررسی', reserved: 'رزرو شده', shortage: 'کسری موجودی', needs_procurement: 'نیازمند تأمین', procuring: 'در حال تأمین', ready_for_delivery: 'آماده تحویل', out_of_stock: 'ناموجود' };
const shipmentStatuses: Record<string, string> = { preparing: 'در حال آماده‌سازی', ready: 'آماده تحویل / ارسال', in_transit: 'در مسیر ارسال', delivered: 'تحویل‌شده', delayed: 'با تأخیر', cancelled: 'لغوشده' };
const methods: Record<string, string> = { in_person_pickup: 'مراجعه حضوری', courier: 'پیک', freight: 'باربری', post: 'پست', company_van: 'خودروی شرکت', other: 'روش دیگر' };
const financialStatuses: Record<string, string> = { unpaid: 'پرداخت‌نشده', pending_verification: 'در انتظار تأیید مالی', partially_paid: 'پرداخت بخشی', credit_approved: 'اعتبار تأییدشده', paid: 'تسویه‌شده' };
const paymentMethods: Record<string, string> = { cash: 'نقدی', bank_transfer: 'حواله بانکی', credit: 'اعتباری', check: 'چک', installment: 'اقساطی', mixed: 'ترکیبی', agreed: 'طبق توافق' };
const proformaStatuses: Record<string, string> = { inquiry_new: 'استعلام جدید', proforma_draft: 'پیش‌نویس پیش‌فاکتور', proforma_sent: 'ارسال‌شده برای تأیید', customer_approved: 'تأیید مشتری', revision_requested: 'درخواست اصلاح', payment_completed: 'پرداخت‌شده', final_invoice_issued: 'فاکتور نهایی صادرشده', expired: 'منقضی‌شده', rejected: 'ردشده' };
const faDate = (value?: string | null) => { if (!value) return 'ثبت نشده'; const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('fa-IR'); };
const digits = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
const money = (value: number, currency?: string | null) => `${digits(value)} ${currency === 'TOMAN' ? 'تومان' : currency === 'IRR' ? 'ریال' : 'واحد پول نامشخص'}`;

type CustomerOperationalPanelProps = {
  view: 'orders' | 'shipments';
  sessionKey: string;
  legacyOrders?: Array<{ id: string; invoiceDocumentUrl?: string | null }>;
  onPrintReceipt?: (externalOrderId: string) => void;
  onReorder?: (externalOrderId: string) => void;
};
function OrderCard({ order, legacyOrder, onPrintReceipt, onReorder }: { order: CustomerOperationalOrder; legacyOrder?: { invoiceDocumentUrl?: string | null }; onPrintReceipt?: () => void; onReorder?: () => void }) {
  const stage = ({ draft: 0, confirmed: 1, in_progress: 2, completed: 3 } as Record<string, number>)[order.status] ?? -1;
  const closed = order.status === 'cancelled' || order.status === 'returned';
  const stages = ['ثبت سفارش', 'تأیید سفارش', 'آماده‌سازی', 'تحویل'];
  return <article className="group min-w-0 overflow-hidden rounded-2xl border border-slate-200 border-r-4 border-r-[#E56B1E] bg-white shadow-sm transition-shadow hover:shadow-md">
    <div className="p-4 sm:p-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><p className="text-[11px] font-bold text-slate-500">شماره سفارش</p><bdi dir="ltr" className="mt-1 block [overflow-wrap:anywhere] text-lg font-black tracking-tight text-slate-950">{order.orderNumber}</bdi></div>
      <div className="text-left"><span className={'inline-flex rounded-full px-3 py-1.5 text-xs font-extrabold '+(closed ? 'bg-slate-100 text-slate-600' : order.status === 'completed' ? 'bg-emerald-50 text-emerald-800' : 'bg-orange-50 text-orange-800')}>{orderStatuses[order.status] || 'وضعیت ثبت‌شده در CRM'}</span><p className="mt-2 text-sm font-black text-slate-900">{money(order.payableAmount, order.currency)}</p></div>
    </header>
    <div className="mt-5 rounded-xl bg-slate-50 px-3 py-4">
      <ol aria-label="مراحل سفارش" className="grid grid-cols-4 gap-1">
        {stages.map((label, index) => <li key={label} className="flex min-w-0 flex-col items-center gap-2 text-center">
          <span className={'grid h-7 w-7 place-items-center rounded-full border text-xs font-black '+(closed ? 'border-slate-200 bg-white text-slate-400' : index < stage ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : index === stage ? 'border-[#E56B1E] bg-[#E56B1E] text-white shadow-[0_0_0_3px_rgba(229,107,30,.12)]' : 'border-slate-200 bg-white text-slate-400')}>{index < stage && !closed ? '✓' : index + 1}</span>
          <span className={'text-[10px] font-bold leading-4 sm:text-xs '+(!closed && index === stage ? 'text-[#B94E12]' : 'text-slate-500')}>{label}</span>
        </li>)}
      </ol>
    </div>
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600"><span className="font-bold text-slate-900">{money(order.payableAmount, order.currency)}</span><span>مالی: {financialStatuses[order.financialStatus] || 'در انتظار به‌روزرسانی'}</span><span>پرداخت: {paymentMethods[order.paymentMethod] || 'ثبت نشده'}</span></div>
    {(order.proformaSerial || order.invoiceNumber) && <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{order.proformaSerial && <span>پیش‌فاکتور {digits(order.proformaSerial)}{order.proformaStatus ? ` · ${proformaStatuses[order.proformaStatus] || 'وضعیت ثبت‌شده'}` : ''}</span>}{order.proformaSerial && order.invoiceNumber && <span> · </span>}{order.invoiceNumber && <span>فاکتور {order.invoiceNumber}{order.invoiceDate ? ` · ${faDate(order.invoiceDate)}` : ''}</span>}</div>}
    <div className="mt-4 grid gap-2 sm:grid-cols-2"><div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">انبار و تأمین</p><p className="mt-1 text-sm font-bold text-slate-800">{supplyStatuses[order.supplyStatus] || 'در انتظار به‌روزرسانی انبار'}</p></div><div className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-slate-500">آماده‌سازی و ارسال</p><p className="mt-1 text-sm font-bold text-slate-800">{shippingStatuses[order.shippingStatus] || 'وضعیت ارسال ثبت نشده'}</p></div></div>
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600"><span>تحویل درخواستی: {faDate(order.requestedDeliveryDate)}</span><span>زمان تأییدشده: {faDate(order.agreedDeliveryDate)}</span>{order.actualDeliveryDate && <span className="font-bold text-emerald-700">تحویل: {faDate(order.actualDeliveryDate)}</span>}</div>
    <div className="mt-3 space-y-2">{order.items.map((item, index) => <div key={`${item.sku}-${index}`} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs"><span className="min-w-0 flex-1 font-semibold text-slate-800">{item.title}<small className="mr-2 text-slate-500" dir="ltr">{item.sku}</small></span><span className="text-slate-600">{digits(item.shippedQuantity)} از {digits(item.quantity)} ارسال</span><span className="text-slate-500">{itemStatuses[item.supplyStatus] || 'در حال بررسی'}</span></div>)}</div>
    <p className="mt-4 rounded-xl border-r-4 border-[#E56B1E] bg-orange-50 p-3 text-xs leading-6 text-slate-800"><b>اقدام بعدی شما: </b>{order.nextAction}</p>
    {(legacyOrder?.invoiceDocumentUrl || (onPrintReceipt && legacyOrder) || (onReorder && legacyOrder)) && <div className="mt-3 flex flex-wrap gap-2 text-xs">{legacyOrder?.invoiceDocumentUrl && <a href={legacyOrder.invoiceDocumentUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-orange-50 px-3 py-2 font-bold text-orange-900">دانلود فاکتور نهایی</a>}{onPrintReceipt && legacyOrder && <button type="button" onClick={onPrintReceipt} className="rounded-lg border px-3 py-2 font-bold">مشاهده و چاپ رسید</button>}{onReorder && legacyOrder && <button type="button" onClick={onReorder} className="rounded-lg border px-3 py-2 font-bold">درخواست پیش‌فاکتور مجدد</button>}</div>}
    <p className="mt-4 border-t border-slate-100 pt-3 text-[10px] text-slate-400">آخرین تغییر عملیاتی: {faDate(order.updatedAt)}</p>
    </div>
  </article>;
}
function ShipmentCard({ shipment }: { shipment: CustomerOperationalShipment }) {
  const complete = shipment.status === 'delivered';
  return <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-[11px] text-slate-500">مرسوله · سفارش {shipment.orderNumber}</p><bdi dir="ltr" className="mt-1 block text-sm font-black">{shipment.code}</bdi></div><span className={'rounded-full px-3 py-1.5 text-xs font-bold '+(complete?'bg-emerald-50 text-emerald-800':shipment.status==='delayed'?'bg-amber-50 text-amber-900':'bg-sky-50 text-sky-900')}>{shipmentStatuses[shipment.status] || 'وضعیت ثبت‌شده'}</span></div>
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600"><span>{methods[shipment.method] || 'روش ارسال ثبت‌شده'}</span>{shipment.carrierName && <span>حمل‌کننده: {shipment.carrierName}</span>}{shipment.trackingCode && <span>کد رهگیری: <bdi dir="ltr" className="font-bold text-slate-900">{shipment.trackingCode}</bdi></span>}</div>
    {shipment.delayReason && shipment.status === 'delayed' && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900"><AlertTriangle className="ml-1 inline" size={14}/>علت تأخیر: {shipment.delayReason}</p>}
    <p className="mt-3 rounded-xl border-r-4 border-[#E56B1E] bg-orange-50 p-3 text-xs leading-6 text-slate-800"><b>پیگیری بعدی: </b>{shipment.status === 'delivered' ? 'تحویل در پرونده ثبت شده است.' : shipment.status === 'in_transit' ? shipment.trackingCode ? 'کد رهگیری بالا را نزد شرکت حمل دنبال کنید.' : 'برای دریافت کد رهگیری با واحد فروش تماس بگیرید.' : shipment.status === 'delayed' ? 'در صورت تغییر زمان تحویل، با پشتیبانی فروش هماهنگ کنید.' : 'روش تحویل و زمان آماده‌بودن را با واحد فروش هماهنگ کنید.'}</p>
    <div className="mt-3 space-y-1 border-t border-slate-100 pt-3">{shipment.items.map((item, index) => <p key={`${item.sku}-${index}`} className="text-xs text-slate-700">{item.title} · {digits(item.quantity)} عدد</p>)}</div>
    <p className="mt-3 text-[10px] text-slate-400">آخرین تغییر: {faDate(shipment.updatedAt)}{shipment.actualDeliveredDate ? ` · تحویل: ${faDate(shipment.actualDeliveredDate)}` : ''}</p>
  </article>;
}

export function CustomerOperationalPanel({ view, sessionKey, legacyOrders = [], onPrintReceipt, onReorder }: CustomerOperationalPanelProps) {
  const [data, setData] = useState<CustomerOperationalResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState<CustomerOperationsQuery['sort']>('recent');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [debouncedQ, setDebouncedQ] = useState('');
  useEffect(() => { const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 250); return () => window.clearTimeout(timer); }, [q]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setData(null);
    const query: CustomerOperationsQuery = { resource: view, page, pageSize: 20, q: debouncedQ, status, sort };
    void fetchCustomerPortalOperations(query, controller.signal).then(result => { if (!controller.signal.aborted) setData(result); }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'CUSTOMER_OPERATIONS_UNAVAILABLE');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [view, sessionKey, page, debouncedQ, status, sort, refresh]);
  const setFilter = (setter: (value: any) => void, value: any) => { setter(value); setPage(1); };
  const errorText: Record<string, string> = {
    PORTAL_SESSION_REQUIRED: 'نشست معتبر پیدا نشد. دوباره وارد حساب خود شوید.', CUSTOMER_SESSION_REQUIRED: 'برای مشاهده سفارش‌های قطعی و مرسوله‌ها با حساب مشتری فعال وارد شوید.',
    PORTAL_CUSTOMER_ID_UNAVAILABLE: 'شناسه معتبر حساب مشتری در نشست پیدا نشد؛ اطلاعات خصوصی نمایش داده نمی‌شود.', CUSTOMER_LINK_AMBIGUOUS: 'ارتباط حساب با پرونده CRM یکتا نیست؛ اطلاعات بارگذاری نشد.',
    CUSTOMER_OWNERSHIP_AMBIGUOUS: 'پرونده CRM یکتا نیست؛ پشتیبانی باید ارتباط مالکیت را بررسی کند.', CUSTOMER_OPERATIONS_NOT_CONFIGURED: 'ارتباط امن پنل با CRM روی سرور تنظیم نشده است.',
    CUSTOMER_OPERATIONS_AUTH_FAILED: 'دسترسی امن CRM برقرار نشد؛ مدیر سامانه باید کلید سرور را بررسی کند.', CUSTOMER_OPERATIONS_DISCONNECTED: 'ارتباط با سرور CRM قطع شد. دوباره تلاش کنید.',
    CUSTOMER_OPERATIONS_RESPONSE_INVALID: 'ساختار پاسخ CRM معتبر نیست؛ اطلاعات نمایش داده نشد.', CUSTOMER_OPERATIONS_UNAVAILABLE: 'اطلاعات عملیاتی موقتاً در دسترس نیست.',
  };
  const accessDenied = ['PORTAL_SESSION_REQUIRED', 'CUSTOMER_SESSION_REQUIRED', 'PORTAL_CUSTOMER_ID_UNAVAILABLE'].includes(error);
  if (!loading && accessDenied) return <section dir="rtl" className="w-full min-w-0 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-950" role="alert"><h3 className="font-black">{view === 'orders' ? 'سفارش‌های قطعی' : 'مرسوله‌ها'}</h3><p className="mt-1">{errorText[error]}</p></section>;
  const records = data?.records || [];
  const pageCount = Math.max(1, Math.ceil((data?.total || 0) / 20));
  const orders = view === 'orders' ? records as CustomerOperationalOrder[] : [];
  const shipments = view === 'shipments' ? records as CustomerOperationalShipment[] : [];
  const selectClass = 'min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700';
  return <section dir="rtl" aria-busy={loading} className="w-full min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-extrabold tracking-wide text-[#E56B1E]">پیگیری شفاف و مرحله‌به‌مرحله</p><h3 className="mt-1 flex items-center gap-2 text-lg font-black text-slate-950">{view === 'orders' ? <Package size={18}/> : <Truck size={18}/>} {view === 'orders' ? 'سفارش‌های قطعی و اقدام بعدی' : 'مرسوله‌ها و پیگیری ارسال'}</h3><p className="mt-1 text-xs leading-5 text-slate-500">وضعیت مالی، تأمین کالا، ارسال و اقدام بعدی هر سفارش در یک مسیر مشخص.</p></div><button type="button" onClick={() => setRefresh(n => n + 1)} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 disabled:opacity-50"><RefreshCw size={14} className={loading ? 'animate-spin' : ''}/> تازه‌سازی</button></header>
    <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><label className="relative sm:col-span-2"><Search size={15} className="absolute right-3 top-3 text-slate-400"/><input value={q} maxLength={120} onChange={e => setFilter(setQ, e.target.value)} placeholder="جست‌وجوی شماره سفارش، کالا یا کد رهگیری" className={`${selectClass} w-full pr-9`} aria-label="جست‌وجو"/></label><select aria-label="فیلتر وضعیت" value={status} onChange={e => setFilter(setStatus, e.target.value)} className={selectClass}><option value="">همه وضعیت‌ها</option>{(view === 'orders' ? [...Object.entries(orderStatuses), ...Object.entries(supplyStatuses), ...Object.entries(shippingStatuses)] : Object.entries(shipmentStatuses)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><select aria-label="مرتب‌سازی" value={sort} onChange={e => setFilter(setSort, e.target.value as CustomerOperationsQuery['sort'])} className={selectClass}><option value="recent">جدیدترین تغییر</option><option value="oldest">قدیمی‌ترین</option><option value="number">شماره</option></select></div>
    {loading && <div role="status" className="mt-4 flex items-center gap-2 rounded-xl bg-white p-4 text-sm text-slate-600"><LoaderCircle size={18} className="animate-spin text-[#E56B1E]"/>در حال دریافت صفحهٔ اطلاعات…</div>}
    {!loading && error && <div role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><p className="flex items-center gap-2 font-bold"><AlertTriangle size={17}/>{errorText[error] || 'خواندن وضعیت عملیاتی انجام نشد. دوباره تلاش کنید.'}</p><button type="button" onClick={() => setRefresh(n => n + 1)} className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold">تلاش دوباره</button></div>}
    {!loading && !error && data?.state === 'unlinked' && <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm leading-6 text-slate-600">پروندهٔ یکتای CRM به حساب تأییدشده پیوند نخورده است؛ اطلاعات خصوصی نمایش داده نمی‌شود.</div>}
    {!loading && !error && data?.state !== 'unlinked' && records.length === 0 && <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-600"><CheckCircle2 size={16} className="ml-1 inline text-teal-700"/>{data?.total ? 'نتیجه‌ای برای این جست‌وجو و فیلتر پیدا نشد.' : view === 'orders' ? 'سفارشی برای نمایش ثبت نشده است.' : 'مرسوله‌ای برای نمایش ثبت نشده است.'}</div>}
    {!loading && !error && orders.length > 0 && <div className="mt-4 grid w-full min-w-0 grid-cols-1 gap-4">{orders.map(order => {
      const legacyOrder = legacyOrders.find(item => item.id === order.externalOrderId);
      return <OrderCard key={order.externalOrderId} order={order} legacyOrder={legacyOrder}
        onPrintReceipt={legacyOrder && onPrintReceipt ? () => onPrintReceipt(order.externalOrderId) : undefined}
        onReorder={legacyOrder && onReorder ? () => onReorder(order.externalOrderId) : undefined}/>;
    })}</div>}
    {!loading && !error && shipments.length > 0 && <div className="mt-4 grid w-full min-w-0 grid-cols-1 gap-4">{shipments.map(shipment => <ShipmentCard key={shipment.id} shipment={shipment}/>)}</div>}
    {!loading && !error && data && data.total > 0 && <nav aria-label="صفحه‌بندی" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-3 text-xs"><span className="text-slate-600">{digits((page - 1) * 20 + 1)}–{digits(Math.min(page * 20, data.total))} از {digits(data.total)} مورد</span><div className="flex items-center gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 font-bold disabled:opacity-40"><ChevronRight size={15}/>قبلی</button><span>صفحهٔ {digits(page)} از {digits(pageCount)}</span><button type="button" disabled={page >= pageCount} onClick={() => setPage(p => p + 1)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 font-bold disabled:opacity-40">بعدی<ChevronLeft size={15}/></button></div></nav>}
    {!loading && !error && <p className="mt-3 flex items-center gap-1 text-[10px] text-slate-400"><Clock3 size={12}/>داده‌ها بر اساس ارتباط شناسه‌ای با همین حساب نمایش داده می‌شوند.</p>}
  </section>;
}
