import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, PackageCheck, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { canAct, canViewModule } from '../../navigation';
import type { EffectiveAuthInfo } from '../../types';
import { crmApi } from '../../services/crmApi';
import { toPersianDigits } from '../../utils/persian';

type TabId = 'tasks' | 'exit' | 'receipts' | 'discrepancies' | 'stock' | 'official';
type Row = Record<string, any>;

const TABS: { id: TabId; label: string }[] = [
  { id: 'tasks', label: 'کارهای انبار' },
  { id: 'exit', label: 'بررسی خروج' },
  { id: 'receipts', label: 'رسید ورودی' },
  { id: 'discrepancies', label: 'مغایرت موجودی' },
  { id: 'official', label: 'موجودی سپیدار و تعهد رسمی' },
  { id: 'stock', label: 'دفتر عملیات داخلی' },
];

const TASK_STATUS: Record<string, string> = {
  new: 'جدید', assigned: 'واگذار شده', picking: 'در حال جمع‌آوری', quality_check: 'کنترل کیفی',
  ready_for_shipping: 'آماده ارسال', shipped: 'ارسال شده', completed: 'تکمیل شده', cancelled: 'لغو شده',
};
const TASK_NEXT: Record<string, string[]> = {
  new: ['assigned', 'cancelled'], assigned: ['picking', 'cancelled'], picking: ['quality_check', 'cancelled'],
  quality_check: ['ready_for_shipping', 'cancelled'], ready_for_shipping: ['shipped', 'cancelled'], shipped: ['completed'],
};
const PRIORITY: Record<string, string> = { low: 'کم', normal: 'عادی', high: 'بالا', urgent: 'فوری' };
const QUALITY: Record<string, string> = { pending: 'در انتظار', passed: 'تأیید', failed: 'رد', rework: 'اصلاح' };
const SUPPLY: Record<string, string> = {
  needs_check: 'نیازمند بررسی', available: 'موجود', reserved: 'رزرو شده', shortage: 'کمبود',
  needs_procurement: 'نیاز به خرید', procuring: 'در حال خرید', ready_for_delivery: 'آماده تحویل', out_of_stock: 'ناموجود',
};
const REASON: Record<string, string> = {
  data_entry: 'خطای ثبت', theft: 'سرقت', damage: 'آسیب‌دیدگی', expired: 'انقضا', misplacement: 'جابه‌جایی',
  system_error: 'خطای سیستم', other: 'سایر',
};

const todayCode = (prefix: string) => {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${prefix}-${stamp}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
};
const num = (v: unknown) => { if(v===null||v===undefined||v==='')return '—';const parsed=Number(v);return Number.isFinite(parsed)?toPersianDigits(parsed.toLocaleString('en-US')):'—'; };
const dateText = (v: unknown) => { if(!v)return '—';const raw=String(v);const parsed=new Date(raw.length===10?raw+'T12:00:00+03:30':raw);return Number.isFinite(parsed.getTime())?new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit',hour:raw.length>10?'2-digit':undefined,minute:raw.length>10?'2-digit':undefined}).format(parsed):'تاریخ نامعتبر'; };

function StatusPill({ tone, children }: { tone: 'blue' | 'emerald' | 'orange' | 'rose' | 'slate'; children: React.ReactNode }) {
  const cls: Record<string, string> = {
    blue: 'bg-crm-info-soft text-crm-info', emerald: 'bg-crm-success-soft text-crm-success',
    orange: 'bg-crm-brand-soft text-crm-brand-hover', rose: 'bg-crm-danger-soft text-crm-danger', slate: 'bg-crm-canvas text-crm-ink',
  };
  return <span className={`inline-flex items-center h-6 px-2.5 rounded-full text-[12px] font-semibold whitespace-nowrap ${cls[tone]}`}>{children}</span>;
}

function taskTone(status: string) {
  if (status === 'completed' || status === 'shipped') return 'emerald' as const;
  if (status === 'cancelled') return 'rose' as const;
  if (status === 'new') return 'slate' as const;
  return 'blue' as const;
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1.5 min-w-0">
      <span className="text-[13px] font-semibold text-crm-ink-strong">{label}</span>
      {children}
      {hint && <span className="block text-[12px] text-crm-ink-muted">{hint}</span>}
    </label>
  );
}

function Notice({ tone, children }: { tone: 'error' | 'ok'; children: React.ReactNode }) {
  return (
    <div className={`rounded-lg px-3.5 py-2.5 text-[13px] font-semibold border ${tone === 'error' ? 'bg-crm-danger-soft text-crm-danger border-crm-danger/20' : 'bg-crm-success-soft text-crm-success border-crm-success/20'}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

/** Section wrapper: a single card on every breakpoint, with a form header action. */
function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="crm-section">
      <div className="crm-section-head">
        <h2 className="crm-section-title">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Desktop table on md+, stacked cards below md. */
function RecordList<T extends Row>({ rows, empty, columns, card }: {
  rows: T[];
  empty: string;
  columns: { key: string; label: string; render: (r: T) => React.ReactNode }[];
  card: (r: T) => React.ReactNode;
}) {
  if (rows.length === 0) return <div className="empty-state py-10">{empty}</div>;
  return (
    <>
      <div className="hidden md:block overflow-x-auto">
        <table className="crm-table">
          <thead>
            <tr>{columns.map((c) => <th key={c.key} className="text-right font-semibold px-3.5 py-2.5">{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={String(r.id ?? i)}>
                {columns.map((c) => <td key={c.key} className="px-3.5 py-3 align-middle text-right">{c.render(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="md:hidden divide-y divide-crm-line">
        {rows.map((r, i) => <li key={String(r.id ?? i)} className="p-4">{card(r)}</li>)}
      </ul>
    </>
  );
}

export default function WarehouseOperationsView({ onShowToast,effectiveAuth,initialTab }: { onShowToast: (msg: string, type?: 'success' | 'error') => void;effectiveAuth?:EffectiveAuthInfo;initialTab?:TabId }) {
  const canShipping=canViewModule(effectiveAuth,'shipping'),canSupply=canViewModule(effectiveAuth,'supply');
  const canCreateReservations=canAct(effectiveAuth,'supply','create');
  const canReleaseReservations=canAct(effectiveAuth,'supply','edit');
  const canCreateShipping=canAct(effectiveAuth,'shipping','create');
  const canEditShipping=canAct(effectiveAuth,'shipping','edit');
  const visibleTabs=TABS.filter(t=>['tasks','exit'].includes(t.id)?canShipping:canSupply);
  const [tab, setTab] = useState<TabId>(initialTab&&visibleTabs.some(item=>item.id===initialTab)?initialTab:(canShipping?'tasks':'official'));
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Row[]>([]);
  const [exitChecks, setExitChecks] = useState<Row[]>([]);
  const [receipts, setReceipts] = useState<Row[]>([]);
  const [discrepancies, setDiscrepancies] = useState<Row[]>([]);
  const [ledger, setLedger] = useState<Row[]>([]);
  const [locations, setLocations] = useState<Row[]>([]);
  const [reservableOrders, setReservableOrders] = useState<Row[]>([]);
  const [skuFilter, setSkuFilter] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const results = await Promise.allSettled([
        canShipping?crmApi.fulfillmentTasks():Promise.resolve({data:[]}),
        canShipping?crmApi.warehouseExitChecks():Promise.resolve({data:[]}),
        canSupply?crmApi.warehouseReceipts():Promise.resolve({data:[]}),
        canSupply?crmApi.warehouseDiscrepancies():Promise.resolve({data:[]}),
        canSupply?crmApi.warehouseLedger(''):Promise.resolve({data:[]}),
        canSupply?crmApi.warehouseLocations():Promise.resolve({data:[]}),
        canSupply?crmApi.getReservableOrders():Promise.resolve({data:[]}),
      ]);
      const setters=[setTasks,setExitChecks,setReceipts,setDiscrepancies,setLedger,setLocations,setReservableOrders];
      const names=['کارهای انبار','بررسی خروج','رسید ورودی','مغایرت','دفتر داخلی','جانمایی','سفارش‌های قابل رزرو'];
      const failures:string[]=[];
      results.forEach((r,i)=>{
        if(r.status==='fulfilled')setters[i](r.value.data||[]);
        else{setters[i]([]);failures.push(names[i]);}
      });
      if(failures.length)setLoadError('دسترسی یا بارگذاری این بخش‌ها ممکن نیست: '+failures.join('، '));
    } catch (err: any) {
      setLoadError(err?.message || 'خطا در بارگذاری اطلاعات انبار');
    } finally {
      setLoading(false);
    }
  }, [canSupply,canShipping]);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<unknown>, okMsg: string) => {
    setBusy(true);
    try {
      await action();
      onShowToast(okMsg, 'success');
      await load();
      return true;
    } catch (err: any) {
      onShowToast(err?.message || 'عملیات ناموفق بود', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const reloadLedger = async (sku: string) => {
    try {
      const res = await crmApi.warehouseLedger(sku.trim());
      setLedger(res.data || []);
    } catch (err: any) {
      onShowToast(err?.message || 'خطا در خواندن دفتر موجودی', 'error');
    }
  };

  const openTasks = useMemo(() => tasks.filter((t) => !['completed', 'cancelled'].includes(String(t.status))).length, [tasks]);
  const locationName = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of locations) map.set(String(l.id), `${l.warehouse_name} · ${l.location_code}`);
    return (id: unknown) => (id ? map.get(String(id)) || String(id) : '—');
  }, [locations]);

  return (
    <div className="crm-page">
      <header className="crm-page-header">
        <div className="min-w-0">
          <h1 className="crm-page-title">عملیات انبار</h1>
          <p className="crm-page-sub">
            {loading ? 'در حال بارگذاری…' : [canShipping?`${toPersianDigits(openTasks)} کار باز · ${toPersianDigits(exitChecks.length)} بررسی خروج`:'',canSupply?`${toPersianDigits(discrepancies.length)} مغایرت ثبت‌شده`:''].filter(Boolean).join(' · ')}
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="btn-secondary" disabled={loading}>
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          <span>به‌روزرسانی</span>
        </button>
      </header>

      {loadError && <Notice tone="error">{loadError}</Notice>}

      <div className="crm-tabs" role="tablist" aria-label="بخش‌های انبار">
        {visibleTabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {canShipping && tab === 'tasks' && (
        <TasksPanel
          tasks={tasks}
          busy={busy}
          canCreate={canCreateShipping}
          canEdit={canEditShipping}
          onAdvance={(id, status) => run(() => crmApi.fulfillmentUpdateTask(id, { status }), `وضعیت به «${TASK_STATUS[status]}» تغییر کرد.`)}
          onCreate={(body) => run(() => crmApi.fulfillmentCreateTask(body), 'کار انبارداری ثبت شد.')}
          onSaveItem={(taskId, itemId, patch) => run(() => crmApi.fulfillmentUpdateItem(taskId, itemId, patch), 'قلم کار ذخیره شد.')}
        />
      )}

      {canShipping && tab === 'exit' && (
        <ExitPanel
          rows={exitChecks}
          busy={busy}
          canCreate={canCreateShipping}
          canReview={canEditShipping}
          onCreate={(body) => run(() => crmApi.warehouseCreateExitCheck(body), 'بررسی خروج ثبت شد.')}
          onReview={(id,status)=>run(()=>crmApi.warehouseReviewExitCheck(id,status),'نتیجه کنترل خروج ثبت شد.')}
        />
      )}

      {canSupply && tab === 'receipts' && (
        <ReceiptsPanel
          rows={receipts}
          busy={busy}
          canCreate={canCreateReservations}
          onCreate={(body) => run(() => crmApi.warehouseCreateReceipt(body), 'رسید ورودی ثبت شد.')}
        />
      )}

      {canSupply && tab === 'discrepancies' && (
        <DiscrepancyPanel
          rows={discrepancies}
          locations={locations}
          locationName={locationName}
          busy={busy}
          canCreate={canCreateReservations}
          onCreate={(body) => run(() => crmApi.warehouseCreateDiscrepancy(body), 'مغایرت ثبت شد.')}
        />
      )}

      {canSupply && tab === 'official' && (
        <OfficialStockPanel
          canCreate={canCreateReservations}
          canRelease={canReleaseReservations}
          orders={reservableOrders}
          busy={busy}
          onCreate={(body) => run(() => crmApi.createOfficialCommitment(body), 'رزرو رسمی سپیدار برای ۲۴ ساعت ثبت شد.')}
        />
      )}

      {canSupply && tab === 'stock' && (
        <StockPanel
          rows={ledger}
          locations={locations}
          locationName={locationName}
          sku={skuFilter}
          onSku={setSkuFilter}
          onSearch={() => void reloadLedger(skuFilter)}
          busy={busy}
          canEdit={canReleaseReservations}
          onAdjust={(body) => run(() => crmApi.warehouseAdjustStock(body), 'موجودی تعدیل شد.')}
        />
      )}
    </div>
  );
}


/* Official source stock: separate from the native movement ledger. */
function OfficialStockPanel({canCreate,canRelease,orders,busy,onCreate}:{canCreate:boolean;canRelease:boolean;orders:Row[];busy:boolean;onCreate:(body:Record<string,unknown>)=>Promise<boolean>}){
  const [search,setSearch]=useState('');
  const [q,setQ]=useState('');
  const [page,setPage]=useState(1);
  const [reload,setReload]=useState(0);
  const [data,setData]=useState<Awaited<ReturnType<typeof crmApi.officialStock>>['data']|null>(null);
  const [error,setError]=useState('');
  const [pending,setPending]=useState(true);
  const [commitments,setCommitments]=useState<Row[]>([]);
  const [releaseReason,setReleaseReason]=useState<Record<string,string>>({});
  const [orderId,setOrderId]=useState('');
  const [stockId,setStockId]=useState('');
  const [quantity,setQuantity]=useState('1');
  const [reservationCode,setReservationCode]=useState(()=>todayCode('RSV'));

  useEffect(()=>{
    const controller=new AbortController();
    setPending(true);setError('');
    Promise.all([crmApi.officialStock(page,q,controller.signal),crmApi.officialCommitments(controller.signal)]).then(([stock,holds])=>{
      if(!controller.signal.aborted){setData(stock.data);setCommitments(holds.data||[]);}
    }).catch(e=>{if(!controller.signal.aborted)setError(e?.message||'دریافت موجودی و تعهدهای رسمی ممکن نیست.');})
    .finally(()=>{if(!controller.signal.aborted)setPending(false);});
    return ()=>controller.abort();
  },[page,q,reload]);

  const quantityText=(v:unknown)=>v==null?'—':toPersianDigits(String(v));
  const orderOptions=useMemo(()=>orders.filter(order=>['confirmed','in_progress'].includes(String(order.status))),[orders]);
  const selectedOrder=orderOptions.find(order=>String(order.id)===orderId);
  const verifiedStock=(data?.rows||[]).filter(row=>row.status==='verified'&&Number(row.remaining)>0);
  const selectedStock=verifiedStock.find(row=>String(row.id)===stockId);
  const orderLines=selectedOrder&&selectedStock
    ? (Array.isArray(selectedOrder.items)?selectedOrder.items:[]).filter((line:Row)=>String(line.sku)===String(selectedStock.code))
    : [];
  const orderQuantity=orderLines.reduce((sum:number,line:Row)=>sum+Number(line.quantity||0),0);
  const suppliedQuantity=orderLines.reduce((sum:number,line:Row)=>sum+Number(line.suppliedQuantity||0),0);
  const alreadyHeld=commitments.filter(row=>row.status==='active'&&row.origin_type==='warehouse_hold'&&
    String(row.origin_id)===orderId&&String(row.item_ref)===String(selectedStock?.itemRef)&&Date.parse(String(row.expires_at||''))>Date.now())
    .reduce((sum:number,row:Row)=>sum+Number(row.quantity||0),0);
  const orderRemaining=Math.max(0,orderQuantity-suppliedQuantity-alreadyHeld);
  const stockRemaining=Number(selectedStock?.remaining||0);
  const maxQuantity=Math.min(orderRemaining,stockRemaining);
  const stockOptions=verifiedStock.filter(row=>{
    if(!selectedOrder)return false;
    return (Array.isArray(selectedOrder.items)?selectedOrder.items:[]).some((line:Row)=>String(line.sku)===String(row.code)&&Number(line.quantity||0)>Number(line.suppliedQuantity||0));
  });

  const create=async(event:React.FormEvent)=>{
    event.preventDefault();setError('');
    const amount=Number(quantity);
    if(!reservationCode.trim()||!selectedOrder||!selectedStock||!Number.isFinite(amount)||amount<=0||!data?.configured||!data.fresh){
      setError('اتصال و snapshot تازه سپیدار، سفارش، کالای معتبر و مقدار مثبت الزامی است.');return;
    }
    if(amount>maxQuantity){setError('مقدار رزرو از مانده سفارش یا موجودی آزاد سپیدار بیشتر است.');return;}
    const ok=await onCreate({
      order_id:orderId,
      reservation_code:reservationCode.trim(),
      lines:[{
        item_ref:selectedStock.itemRef,
        warehouse_ref:selectedStock.warehouseRef,
        fiscal_year_ref:selectedStock.fiscalYearRef,
        tracing_ref:selectedStock.tracingRef||'',
        unit_title:selectedStock.unit,
        quantity:String(quantity),
      }],
    });
    if(ok){
      setReservationCode(todayCode('RSV'));setOrderId('');setStockId('');setQuantity('1');
      setReload(value=>value+1);
    }
  };

  const release=async(row:Row)=>{
    const reason=(releaseReason[String(row.id)]||'').trim();
    if(reason.length<3){setError('برای آزادسازی رزرو، علت حداقل سه نویسه‌ای لازم است.');return;}
    if(!window.confirm('رزرو از موجودی آزاد سپیدار با علت ثبت‌شده آزاد شود؟'))return;
    try{
      await crmApi.releaseOfficialCommitment(String(row.id),reason);
      setReleaseReason(value=>({...value,[String(row.id)]:''}));
      setReload(value=>value+1);
      setError('');
    }catch(e:any){setError(e?.message||'آزادسازی تعهد رسمی انجام نشد.');}
  };
  const orderLabel=(row:Row)=>{
    const order=orders.find(item=>String(item.id)===String(row.origin_id));
    return order?order.orderNumber+' · '+order.customerName:String(row.origin_id||'—');
  };
  const dateLabel=(value:unknown)=>{
    if(!value)return '—';const parsed=new Date(String(value));
    return Number.isFinite(parsed.getTime())?parsed.toLocaleString('fa-IR',{timeZone:'Asia/Tehran'}):'تاریخ نامعتبر';
  };

  return <div className="space-y-4">
    <Panel title="موجودی رسمی سپیدار و مانده قابل رزرو">
      <div className="px-4 py-3 space-y-3">
        <p className="text-sm text-crm-ink-muted">موجودی فیزیکی فقط از snapshot کامل سپیدار خوانده می‌شود. تعهدهای فعال CRM یک‌بار از مانده آزاد کسر می‌شوند؛ دفتر تعدیلات دستی در بخش جداگانه قرار دارد.</p>
        <form className="flex flex-wrap gap-2" onSubmit={event=>{event.preventDefault();setPage(1);setQ(search.trim());setReload(value=>value+1);}}>
          <input className="input-crm flex-1 min-w-0" value={search} onChange={event=>setSearch(event.target.value)} placeholder="کد کالا، نام، انبار یا سال مالی" aria-label="جستجوی موجودی رسمی"/>
          <button type="submit" className="btn-secondary">جستجو</button>
          <button type="button" className="btn-secondary" onClick={()=>setReload(value=>value+1)} disabled={pending}><RefreshCw className="w-4 h-4"/> به‌روزرسانی</button>
        </form>
        {pending&&<p role="status" className="text-sm text-crm-ink-muted">در حال دریافت snapshot رسمی…</p>}
        {error&&<Notice tone="error">{error}</Notice>}
        {data&&!data.configured&&<Notice tone="error">اتصال سپیدار فعال نیست؛ رزرو رسمی غیرفعال است.</Notice>}
        {data?.configured&&!data.fresh&&<Notice tone="error">snapshot موجودی تازه و کامل نیست؛ هیچ رزرو جدیدی مجاز نیست.</Notice>}
        {data?.readAt&&<p className="text-xs text-crm-ink-muted">آخرین خواندن موجودی: {dateLabel(data.readAt)}</p>}
      </div>
      {data?.configured&&<RecordList rows={data.rows} empty="موجودی مطابق جستجو یافت نشد." columns={[
        {key:'item',label:'کالا',render:r=><><div className="font-semibold">{r.title||r.code}</div><div className="text-xs text-crm-ink-muted" dir="ltr">{r.code} · شناسه {r.itemRef}</div></>},
        {key:'warehouse',label:'انبار / سال مالی',render:r=><>{r.warehouse}<div className="text-xs text-crm-ink-muted">{r.fiscalYear}{r.tracingRef?' · ردیابی '+r.tracingRef:''}</div></>},
        {key:'unit',label:'واحد',render:r=>r.unit},
        {key:'physical',label:'موجودی سپیدار',render:r=>quantityText(r.physical)},
        {key:'reserved',label:'رزرو و تعهد',render:r=>quantityText(r.reserved)},
        {key:'remaining',label:'مانده قابل رزرو',render:r=>r.status==='verified'?<span className="font-semibold">{quantityText(r.remaining)}</span>:<StatusPill tone="orange">نیازمند بررسی</StatusPill>}
      ]} card={r=><div className="space-y-2"><div className="font-semibold">{r.title||r.code}</div><div className="text-xs text-crm-ink-muted">{r.code} · {r.warehouse} · {r.fiscalYear} · {r.unit}</div><div className="grid grid-cols-3 gap-2 text-sm"><span>فیزیکی: {quantityText(r.physical)}</span><span>تعهد: {quantityText(r.reserved)}</span><span>آزاد: {r.status==='verified'?quantityText(r.remaining):'نامشخص'}</span></div></div>}/>}
      {data?.configured&&<div className="flex flex-wrap items-center justify-between px-4 py-3 gap-2">
        <span className="text-xs text-crm-ink-muted">{quantityText(data.total)} ردیف · صفحه {quantityText(page)}</span>
        <div className="flex gap-2"><button className="btn-secondary" disabled={page<=1} onClick={()=>setPage(value=>value-1)}>قبلی</button><button className="btn-secondary" disabled={page*data.pageSize>=data.total} onClick={()=>setPage(value=>value+1)}>بعدی</button></div>
      </div>}
    </Panel>

    {canCreate&&<Panel title="رزرو رسمی برای سفارش تأییدشده">
      <form onSubmit={create} className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5">
        <Field label="کد رزرو"><input className="input-crm w-full" value={reservationCode} onChange={event=>setReservationCode(event.target.value)} /></Field>
        <Field label="سفارش / مشتری"><select className="input-crm w-full" value={orderId} onChange={event=>{setOrderId(event.target.value);setStockId('');}}><option value="">انتخاب سفارش</option>{orderOptions.map(order=><option key={order.id} value={order.id}>{order.orderNumber} · {order.customerName}</option>)}</select></Field>
        <Field label="کالای رسمی و محل موجودی"><select className="input-crm w-full" value={stockId} onChange={event=>setStockId(event.target.value)} disabled={!orderId}><option value="">انتخاب کالا / انبار</option>{stockOptions.map(row=><option key={row.id} value={row.id}>{row.code} · {row.warehouse} · {row.fiscalYear} · آزاد {quantityText(row.remaining)}</option>)}</select></Field>
        <Field label="مقدار رزرو" hint={selectedStock?'حداکثر '+quantityText(maxQuantity)+' بر اساس مانده سفارش و موجودی رسمی':'فقط موجودی تأییدشده قابل انتخاب است'}><input className="input-crm w-full" type="number" min="0.000001" step="0.000001" max={maxQuantity||undefined} value={quantity} onChange={event=>setQuantity(event.target.value)} /></Field>
        <div className="flex items-end"><button type="submit" className="crm-primary-action w-full" disabled={busy||pending||!data?.configured||!data.fresh||!selectedOrder||!selectedStock||!quantity||Number(quantity)>maxQuantity}><Plus className="inline h-4 w-4 ml-1"/>ثبت رزرو ۲۴ ساعته</button></div>
      </form>
      <div className="px-4 pb-3 text-xs text-crm-ink-muted">رزرو فقط با تطبیق کد کالای سپیدار با قلم سفارش ثبت می‌شود؛ شناسه انبار، سال مالی و واحد دقیق حفظ می‌شوند. انقضا در سرور دقیقاً ۲۴ ساعت است.</div>
    </Panel>}

    <Panel title="تعهدهای رسمی و رزروهای عملیاتی CRM">
      <div className="px-4 py-3 text-sm text-crm-ink-muted">این تعهدها در همان projection موجودی سپیدار کسر شده‌اند؛ رزروهای پیش‌فاکتور و نگهداشت انبار دوباره از دفتر تعدیلات دستی کم نمی‌شوند.</div>
      <RecordList rows={commitments} empty="تعهد رسمی یا رزرو عملیاتی ثبت نشده است." columns={[
        {key:'code',label:'کد رزرو',render:r=><><strong>{r.reservation_code}</strong><div className="text-xs text-crm-ink-muted">{r.origin_type==='website_request'?'درخواست سایت':r.origin_type==='direct_sale'?'فروش مستقیم':'نگهداشت انبار'}</div></>},
        {key:'order',label:'سفارش / مشتری',render:r=>orderLabel(r)},
        {key:'item',label:'کالا / انبار',render:r=><><span dir="ltr">{r.item_ref}</span><div className="text-xs text-crm-ink-muted">{r.warehouse_ref} · {r.fiscal_year_ref} · {r.unit_title}</div></>},
        {key:'qty',label:'مقدار',render:r=>quantityText(r.quantity)},
        {key:'expiry',label:'اعتبار',render:r=>dateLabel(r.expires_at)},
        {key:'status',label:'وضعیت',render:r=><StatusPill tone={r.status==='active'?'blue':r.status==='fulfilled'?'emerald':'slate'}>{r.status==='active'?'فعال':r.status==='fulfilled'?'تکمیل‌شده':r.status==='expired'?'منقضی':'آزادشده'}</StatusPill>},
        {key:'release',label:'آزادسازی',render:r=>r.status==='active'&&canRelease?<div className="flex gap-2 min-w-[220px]"><input className="input-crm min-w-0 w-32" value={releaseReason[String(r.id)]||''} onChange={event=>setReleaseReason(value=>({...value,[String(r.id)]:event.target.value}))} placeholder="علت" aria-label="علت آزادسازی"/><button className="btn-secondary" type="button" disabled={(releaseReason[String(r.id)]||'').trim().length<3} onClick={()=>void release(r)}>آزادسازی</button></div>:<span className="text-xs text-crm-ink-muted">{r.release_reason||'—'}</span>}
      ]} card={r=><div className="space-y-2"><div className="font-semibold">{r.reservation_code} · {quantityText(r.quantity)} {r.unit_title}</div><div className="text-xs text-crm-ink-muted">{orderLabel(r)} · کالا {r.item_ref} · انبار {r.warehouse_ref} · {dateLabel(r.expires_at)}</div>{r.status==='active'&&canRelease?<div className="flex gap-2"><input className="input-crm min-w-0 flex-1" value={releaseReason[String(r.id)]||''} onChange={event=>setReleaseReason(value=>({...value,[String(r.id)]:event.target.value}))} placeholder="علت آزادسازی"/><button className="btn-secondary" type="button" disabled={(releaseReason[String(r.id)]||'').trim().length<3} onClick={()=>void release(r)}>آزادسازی</button></div>:<div className="text-xs text-crm-ink-muted">{r.release_reason||'—'}</div>}</div>}/>
    </Panel>
  </div>;
}

/* ---------------- Tasks ---------------- */

function TasksPanel({ tasks, busy, canCreate, canEdit, onAdvance, onCreate, onSaveItem }: {
  tasks: Row[];
  busy: boolean;
  canCreate: boolean;
  canEdit: boolean;
  onAdvance: (id: string, status: string) => Promise<boolean>;
  onCreate: (body: Row) => Promise<boolean>;
  onSaveItem: (taskId: string, itemId: string, patch: Row) => Promise<boolean>;
}) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ task_code: todayCode('FT'), order_id: '', contact_id: '', assigned_to_name: '', priority: 'normal' });
  const [openId, setOpenId] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onCreate({ ...form, contact_id: form.contact_id || null, assigned_to_name: form.assigned_to_name || null });
    if (ok) {
      setShowForm(false);
      setForm({ task_code: todayCode('FT'), order_id: '', contact_id: '', assigned_to_name: '', priority: 'normal' });
    }
  };

  return (
    <div className="space-y-4">
      <Panel
        title="کارهای انبارداری سفارش‌ها"
        action={canCreate ? (
          <button type="button" className="btn-primary" onClick={() => setShowForm((v) => !v)}>
            <Plus className="w-4 h-4" />
            <span>کار جدید</span>
          </button>
        ) : undefined}
      >
        {showForm && canCreate && (
          <form onSubmit={submit} className="p-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5 border-b border-crm-line bg-crm-canvas/60">
            <Field label="کد کار"><input className="input-crm" dir="ltr" required value={form.task_code} onChange={(e) => setForm({ ...form, task_code: e.target.value })} /></Field>
            <Field label="شماره سفارش"><input className="input-crm" dir="ltr" required value={form.order_id} onChange={(e) => setForm({ ...form, order_id: e.target.value })} /></Field>
            <Field label="شناسه مشتری (اختیاری)"><input className="input-crm" dir="ltr" value={form.contact_id} onChange={(e) => setForm({ ...form, contact_id: e.target.value })} /></Field>
            <Field label="مسئول انجام"><input className="input-crm" value={form.assigned_to_name} onChange={(e) => setForm({ ...form, assigned_to_name: e.target.value })} /></Field>
            <Field label="اولویت">
              <select className="input-crm" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <div className="md:col-span-2 xl:col-span-5 flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>انصراف</button>
              <button type="submit" className="btn-primary" disabled={busy}>ثبت کار</button>
            </div>
          </form>
        )}
        <RecordList
          rows={tasks}
          empty="کار انبارداری ثبت نشده است."
          columns={[
            { key: 'code', label: 'کد کار', render: (r) => <span dir="ltr" className="font-semibold">{r.task_code}</span> },
            { key: 'order', label: 'سفارش', render: (r) => <span dir="ltr">{r.order_id}</span> },
            { key: 'who', label: 'مسئول', render: (r) => r.assigned_to_name || '—' },
            { key: 'prio', label: 'اولویت', render: (r) => PRIORITY[r.priority] || r.priority },
            { key: 'status', label: 'وضعیت', render: (r) => <StatusPill tone={taskTone(r.status)}>{TASK_STATUS[r.status] || r.status}</StatusPill> },
            { key: 'act', label: 'اقدام', render: (r) => <TaskActions row={r} busy={busy} canEdit={canEdit} onAdvance={onAdvance} /> },
          ]}
          card={(r) => (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-crm-ink-strong" dir="ltr">{r.task_code}</div>
                  <div className="text-[13px] text-crm-ink-muted">سفارش <span dir="ltr">{r.order_id}</span> · {r.assigned_to_name || 'بدون مسئول'}</div>
                </div>
                <StatusPill tone={taskTone(r.status)}>{TASK_STATUS[r.status] || r.status}</StatusPill>
              </div>
              <TaskActions row={r} busy={busy} canEdit={canEdit} onAdvance={onAdvance} wide />
            </div>
          )}
        />
      </Panel>

      {tasks.length > 0 && (
        <Panel title="اقلام کار">
          <ul className="divide-y divide-crm-line">
            {tasks.slice(0, 50).map((t) => (
              <li key={String(t.id)}>
                <button
                  type="button"
                  onClick={() => setOpenId(openId === String(t.id) ? null : String(t.id))}
                  className="w-full min-h-[48px] px-4 flex items-center justify-between gap-3 text-right hover:bg-crm-canvas"
                  aria-expanded={openId === String(t.id)}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <PackageCheck className="w-4 h-4 text-crm-brand shrink-0" />
                    <span dir="ltr" className="font-semibold text-[14px]">{t.task_code}</span>
                  </span>
                  {openId === String(t.id) ? <ChevronUp className="w-4 h-4 text-crm-ink-muted" /> : <ChevronDown className="w-4 h-4 text-crm-ink-muted" />}
                </button>
                {openId === String(t.id) && <fieldset disabled={!canEdit} className="min-w-0"><TaskItems taskId={String(t.id)} busy={busy} onSave={onSaveItem} /></fieldset>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function TaskActions({ row, busy, canEdit, onAdvance, wide = false }: { row: Row; busy: boolean; canEdit: boolean; onAdvance: (id: string, status: string) => Promise<boolean>; wide?: boolean }) {
  const next = TASK_NEXT[String(row.status)] || [];
  if (next.length === 0) return <span className="text-[12px] text-crm-ink-muted">بسته شده</span>;
  if (!canEdit) return <span className="text-[12px] text-crm-ink-muted">فقط مشاهده</span>;
  return (
    <div className={`flex flex-wrap gap-1.5 ${wide ? '' : 'justify-start'}`}>
      {next.map((s) => (
        <button
          key={s}
          type="button"
          disabled={busy}
          onClick={() => void onAdvance(String(row.id), s)}
          className={`min-h-[36px] px-3 rounded-lg text-[13px] font-bold border transition-colors disabled:opacity-50 ${
            s === 'cancelled' ? 'border-crm-danger/30 text-crm-danger hover:bg-crm-danger-soft' : 'border-crm-brand/40 text-crm-brand-hover hover:bg-crm-brand-soft'
          }`}
        >
          {s === 'cancelled' ? 'لغو کار' : `→ ${TASK_STATUS[s]}`}
        </button>
      ))}
    </div>
  );
}

function TaskItems({ taskId, busy, onSave }: { taskId: string; busy: boolean; onSave: (taskId: string, itemId: string, patch: Row) => Promise<boolean> }) {
  const [items, setItems] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const res = await crmApi.fulfillmentItems(taskId);
      setItems(res.data || []);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'خطا در خواندن اقلام');
    }
  }, [taskId]);
  useEffect(() => { void reload(); }, [reload]);

  if (error) return <div className="px-4 pb-4"><Notice tone="error">{error}</Notice></div>;
  if (!items) return <div className="px-4 pb-4 text-[13px] text-crm-ink-muted">در حال بارگذاری اقلام…</div>;
  if (items.length === 0) return <div className="px-4 pb-4 text-[13px] text-crm-ink-muted">این کار قلمی ندارد.</div>;

  return (
    <div className="px-4 pb-4 space-y-3">
      {items.map((it) => (
        <ItemEditor
          key={String(it.id)}
          item={it}
          busy={busy}
          onSave={async (patch) => {
            const ok = await onSave(taskId, String(it.id), patch);
            if (ok) await reload();
          }}
        />
      ))}
    </div>
  );
}

function ItemEditor({ item, busy, onSave }: { item: Row; busy: boolean; onSave: (patch: Row) => Promise<void> }) {
  const [picked, setPicked] = useState(String(item.quantity_picked ?? 0));
  const [checked, setChecked] = useState(String(item.quantity_checked ?? 0));
  const [shipped, setShipped] = useState(String(item.quantity_shipped ?? 0));
  const [quality, setQuality] = useState(String(item.quality_status || 'pending'));
  const [supply, setSupply] = useState(String(item.supply_status || 'needs_check'));
  return (
    <div className="rounded-xl border border-crm-line p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-bold text-[14px] truncate">{item.title || item.sku}</div>
          <div className="text-[12px] text-crm-ink-muted" dir="ltr">{item.sku} · درخواست {num(item.quantity_requested)}</div>
        </div>
        <StatusPill tone={item.quality_status === 'passed' ? 'emerald' : item.quality_status === 'failed' ? 'rose' : 'slate'}>{QUALITY[String(item.quality_status)] || 'در انتظار'}</StatusPill>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="جمع‌آوری شده"><input className="input-crm text-center tabular-nums" inputMode="decimal" dir="ltr" value={picked} onChange={(e) => setPicked(e.target.value)} /></Field>
        <Field label="کنترل شده"><input className="input-crm text-center tabular-nums" inputMode="decimal" dir="ltr" value={checked} onChange={(e) => setChecked(e.target.value)} /></Field>
        <Field label="ارسال شده"><input className="input-crm text-center tabular-nums" inputMode="decimal" dir="ltr" value={shipped} onChange={(e) => setShipped(e.target.value)} /></Field>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="وضعیت تأمین">
          <select className="input-crm" value={supply} onChange={(e) => setSupply(e.target.value)}>
            {Object.entries(SUPPLY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="وضعیت کیفی">
          <select className="input-crm" value={quality} onChange={(e) => setQuality(e.target.value)}>
            {Object.entries(QUALITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          disabled={busy}
          className="btn-primary"
          onClick={() => void onSave({
            quantity_picked: Number(picked), quantity_checked: Number(checked), quantity_shipped: Number(shipped),
            supply_status: supply, quality_status: quality,
          })}
        >
          ذخیره قلم
        </button>
      </div>
    </div>
  );
}

/* ---------------- Exit checks ---------------- */

function ExitPanel({ rows, busy, canCreate, canReview, onCreate,onReview }: { rows: Row[]; busy: boolean; canCreate: boolean; canReview: boolean; onCreate: (body: Row) => Promise<boolean>;onReview:(id:string,status:'passed'|'failed'|'rework')=>Promise<boolean> }) {
  const [form, setForm] = useState({ check_code: todayCode('EXC'), order_id: '', shipment_id: '', items_passed: '0', items_failed: '0', failure_reason: '', note: '' });
  const failed = Number(form.items_failed) > 0;
  const exitStatus=(r:Row)=><StatusPill tone={r.status==='passed'?'emerald':r.status==='pending'?'slate':'rose'}>{{passed:'تأیید',failed:'رد',pending:'در انتظار بررسی',rework:'نیازمند اصلاح'}[String(r.status) as 'passed'|'failed'|'pending'|'rework']||'نامشخص'}</StatusPill>;
  const review=(r:Row)=>canReview&&r.status==='pending'?<div className="flex flex-wrap gap-2"><button disabled={busy||Number(r.items_checked)<=0||Number(r.items_failed)!==0||Number(r.items_passed)!==Number(r.items_checked)} className="btn-secondary" onClick={()=>void onReview(String(r.id),'passed')}>تأیید خروج</button><button disabled={busy} className="btn-secondary" onClick={()=>void onReview(String(r.id),'rework')}>نیازمند اصلاح</button></div>:null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onCreate({
      ...form, items_checked:Number(form.items_passed)+Number(form.items_failed), items_passed: Number(form.items_passed), items_failed: Number(form.items_failed),
      failure_reason: failed ? form.failure_reason || null : null, note: form.note || null,
    });
    if (ok) setForm({ ...form, check_code: todayCode('EXC'), items_passed: '0', items_failed: '0', failure_reason: '', note: '' });
  };
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-start">
      <Panel title="ثبت بررسی خروج از انبار">
        <fieldset disabled={!canCreate} className="contents">
        <div className="px-4 pt-3 text-xs leading-6 text-crm-ink-muted">این دفتر فقط رویدادهای داخلی و تعدیلات مجاز CRM را ثبت می‌کند؛ موجودی رسمی سپیدار را تغییر نمی‌دهد و جایگزین snapshot رسمی نیست.</div>
        <form onSubmit={submit} className="p-4 space-y-3">
          <p className="text-[13px] text-crm-ink-muted leading-6">
            تا وقتی آخرین بررسی خروج این مرسوله «تأیید» نشده باشد، ثبت خروج مرسوله در بخش ارسال مسدود است.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="کد بررسی"><input className="input-crm" dir="ltr" required value={form.check_code} onChange={(e) => setForm({ ...form, check_code: e.target.value })} /></Field>
            <Field label="شماره سفارش"><input className="input-crm" dir="ltr" required value={form.order_id} onChange={(e) => setForm({ ...form, order_id: e.target.value })} /></Field>
            <Field label="شماره مرسوله" hint="شناسه مرسوله‌ای که این بررسی برای آن انجام می‌شود."><input className="input-crm" dir="ltr" required value={form.shipment_id} onChange={(e) => setForm({ ...form, shipment_id: e.target.value })} /></Field>
            
            <Field label="اقلام تأیید شده"><input className="input-crm tabular-nums" inputMode="numeric" dir="ltr" value={form.items_passed} onChange={(e) => setForm({ ...form, items_passed: e.target.value })} /></Field>
            <Field label="اقلام ردشده"><input className="input-crm tabular-nums" inputMode="numeric" dir="ltr" value={form.items_failed} onChange={(e) => setForm({ ...form, items_failed: e.target.value })} /></Field>
          </div>
          {failed && (
            <Field label="دلیل رد">
              <input className="input-crm" required value={form.failure_reason} onChange={(e) => setForm({ ...form, failure_reason: e.target.value })} />
            </Field>
          )}
          <Field label="یادداشت"><input className="input-crm" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          <div className="flex justify-end">
            <button type="submit" className="btn-primary" disabled={busy||!Number.isSafeInteger(Number(form.items_passed))||!Number.isSafeInteger(Number(form.items_failed))||Number(form.items_passed)<0||Number(form.items_failed)<0||Number(form.items_passed)+Number(form.items_failed)<=0}><ShieldCheck className="w-4 h-4" />ثبت بررسی</button>
          </div>
        </form>
        {!canCreate&&<div className="px-4 pb-4 text-xs text-crm-ink-muted">برای ثبت بررسی خروج، مجوز ایجاد در بخش ارسال لازم است.</div>}
        </fieldset>
      </Panel>
      <Panel title="بررسی‌های اخیر">
        <RecordList
          rows={rows}
          empty="بررسی خروجی ثبت نشده است."
          columns={[
            { key: 'code', label: 'کد', render: (r) => <span dir="ltr" className="font-semibold">{r.check_code}</span> },
            { key: 'order', label: 'سفارش / مرسوله', render: (r) => <span dir="ltr">{r.order_id} / {r.shipment_id}</span> },
            { key: 'ok', label: 'تأیید / رد', render: (r) => `${num(r.items_passed)} / ${num(r.items_failed)}` },
            { key: 'st', label: 'نتیجه', render: (r) => exitStatus(r) },
            { key: 'at', label: 'زمان', render: (r) => dateText(r.checked_at) },
            { key:'action',label:'اقدام',render:review },
          ]}
          card={(r) => (
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold" dir="ltr">{r.check_code}</div>
                <div className="text-[13px] text-crm-ink-muted" dir="ltr">{r.order_id} / {r.shipment_id}</div>
                <div className="text-[12px] text-crm-ink-muted mt-1">{dateText(r.checked_at)} · {r.checked_by_name || '—'}</div>
              </div>
              <div className="space-y-2">{exitStatus(r)}{review(r)}</div>
            </div>
          )}
        />
      </Panel>
    </div>
  );
}

/* ---------------- Receipts ---------------- */

function ReceiptsPanel({ rows, busy, canCreate, onCreate }: { rows: Row[]; busy: boolean; canCreate: boolean; onCreate: (body: Row) => Promise<boolean> }) {
  const blankItem = () => ({ sku: '', title: '', unit: '', expected_qty: '', received_qty: '', unit_price_rial: '' });
  const [form, setForm] = useState({ receipt_code: todayCode('RC'), supplier_name: '', purchase_reference: '', warehouse_name: '', receipt_date: new Date().toISOString().slice(0, 10), note: '' });
  const [items, setItems] = useState<Row[]>([blankItem()]);
  const setItem = (i: number, patch: Row) => setItems(items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onCreate({
      ...form,
      supplier_name: form.supplier_name || null,
      purchase_reference: form.purchase_reference || null,
      note: form.note || null,
      items: items.map((it) => ({
        sku: it.sku, title: it.title || null, unit: it.unit || null,
        expected_qty: it.expected_qty === '' ? null : Number(it.expected_qty),
        received_qty: Number(it.received_qty),
        unit_price_rial: it.unit_price_rial === '' ? null : Number(it.unit_price_rial),
      })),
    });
    if (ok) {
      setForm({ ...form, receipt_code: todayCode('RC'), supplier_name: '', purchase_reference: '', note: '' });
      setItems([blankItem()]);
    }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-start">
      <Panel title="ثبت رسید ورودی کالا">
        <fieldset disabled={!canCreate} className="contents">
        <form onSubmit={submit} className="p-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="شماره رسید"><input className="input-crm" dir="ltr" required value={form.receipt_code} onChange={(e) => setForm({ ...form, receipt_code: e.target.value })} /></Field>
            <Field label="انبار"><input className="input-crm" required value={form.warehouse_name} onChange={(e) => setForm({ ...form, warehouse_name: e.target.value })} /></Field>
            <Field label="تأمین‌کننده"><input className="input-crm" value={form.supplier_name} onChange={(e) => setForm({ ...form, supplier_name: e.target.value })} /></Field>
            <Field label="شماره خرید / حواله"><input className="input-crm" dir="ltr" value={form.purchase_reference} onChange={(e) => setForm({ ...form, purchase_reference: e.target.value })} /></Field>
            <Field label="تاریخ رسید"><input className="input-crm" dir="ltr" type="date" value={form.receipt_date} onChange={(e) => setForm({ ...form, receipt_date: e.target.value })} /></Field>
          </div>
          <div className="space-y-2">
            <div className="text-[13px] font-bold">اقلام رسید</div>
            {items.map((it, i) => (
              <div key={i} className="rounded-lg border border-crm-line p-3 grid gap-2 grid-cols-2 md:grid-cols-6">
                <input className="input-crm col-span-2 md:col-span-2" dir="ltr" placeholder="کد کالا (SKU)" required value={it.sku} onChange={(e) => setItem(i, { sku: e.target.value })} />
                <input className="input-crm col-span-2 md:col-span-2" placeholder="نام کالا" value={it.title} onChange={(e) => setItem(i, { title: e.target.value })} />
                <input className="input-crm" inputMode="decimal" dir="ltr" placeholder="مورد انتظار" value={it.expected_qty} onChange={(e) => setItem(i, { expected_qty: e.target.value })} />
                <input className="input-crm" inputMode="decimal" dir="ltr" placeholder="دریافتی" required value={it.received_qty} onChange={(e) => setItem(i, { received_qty: e.target.value })} />
                <div className="col-span-2 md:col-span-6 flex justify-end">
                  {items.length > 1 && (
                    <button type="button" className="text-[13px] font-semibold text-crm-danger hover:underline" onClick={() => setItems(items.filter((_, idx) => idx !== i))}>حذف قلم</button>
                  )}
                </div>
              </div>
            ))}
            <button type="button" className="btn-secondary" onClick={() => setItems([...items, blankItem()])}><Plus className="w-4 h-4" />افزودن قلم</button>
          </div>
          <div className="flex justify-end">
            <button type="submit" className="btn-primary" disabled={busy}>ثبت رسید</button>
          </div>
        </form>
        {!canCreate&&<div className="px-4 pb-4 text-xs text-crm-ink-muted">برای ثبت رسید ورودی، مجوز ایجاد در بخش تأمین لازم است.</div>}
        </fieldset>
      </Panel>
      <Panel title="رسیدهای ثبت‌شده">
        <RecordList
          rows={rows}
          empty="رسید ورودی ثبت نشده است."
          columns={[
            { key: 'code', label: 'شماره رسید', render: (r) => <span dir="ltr" className="font-semibold">{r.receipt_code}</span> },
            { key: 'sup', label: 'تأمین‌کننده', render: (r) => r.supplier_name || '—' },
            { key: 'wh', label: 'انبار', render: (r) => r.warehouse_name },
            { key: 'date', label: 'تاریخ', render: (r) => dateText(r.receipt_date) },
            { key: 'st', label: 'وضعیت', render: (r) => <StatusPill tone="blue">{r.status || 'ثبت‌شده'}</StatusPill> },
          ]}
          card={(r) => (
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold" dir="ltr">{r.receipt_code}</div>
                <div className="text-[13px] text-crm-ink-muted">{r.supplier_name || 'بدون تأمین‌کننده'} · {r.warehouse_name}</div>
                <div className="text-[12px] text-crm-ink-muted mt-1">{dateText(r.receipt_date)}</div>
              </div>
              <StatusPill tone="blue">{r.status || 'ثبت‌شده'}</StatusPill>
            </div>
          )}
        />
      </Panel>
    </div>
  );
}

/* ---------------- Discrepancies ---------------- */

function DiscrepancyPanel({ rows, locations, locationName, busy, canCreate, onCreate }: {
  rows: Row[]; locations: Row[]; locationName: (id: unknown) => string; busy: boolean; canCreate: boolean; onCreate: (body: Row) => Promise<boolean>;
}) {
  const [form, setForm] = useState({ discrepancy_code: todayCode('DS'), sku: '', location_id: '', system_qty: '', physical_qty: '', reason_category: 'data_entry', reason_details: '' });
  const diff = form.system_qty !== '' && form.physical_qty !== '' ? Number(form.physical_qty) - Number(form.system_qty) : null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onCreate({
      ...form, system_qty: Number(form.system_qty), physical_qty: Number(form.physical_qty), location_id: form.location_id || null,
    });
    if (ok) setForm({ ...form, discrepancy_code: todayCode('DS'), sku: '', system_qty: '', physical_qty: '', reason_details: '' });
  };
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-start">
      <Panel title="ثبت مغایرت موجودی">
        <fieldset disabled={!canCreate} className="contents">
        <form onSubmit={submit} className="p-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="کد مغایرت"><input className="input-crm" dir="ltr" required value={form.discrepancy_code} onChange={(e) => setForm({ ...form, discrepancy_code: e.target.value })} /></Field>
            <Field label="کد کالا (SKU)"><input className="input-crm" dir="ltr" required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
            <Field label="مکان انبارش">
              <select className="input-crm" required value={form.location_id} onChange={(e) => setForm({ ...form, location_id: e.target.value })}>
                <option value="">انتخاب مکان</option>
                {locations.map((l) => <option key={String(l.id)} value={String(l.id)}>{l.warehouse_name} · {l.location_code}</option>)}
              </select>
            </Field>
            <Field label="علت"><select className="input-crm" value={form.reason_category} onChange={(e) => setForm({ ...form, reason_category: e.target.value })}>{Object.entries(REASON).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="موجودی سیستم"><input className="input-crm tabular-nums" inputMode="decimal" dir="ltr" required value={form.system_qty} onChange={(e) => setForm({ ...form, system_qty: e.target.value })} /></Field>
            <Field label="موجودی شمارش‌شده"><input className="input-crm tabular-nums" inputMode="decimal" dir="ltr" required value={form.physical_qty} onChange={(e) => setForm({ ...form, physical_qty: e.target.value })} /></Field>
          </div>
          <div className="rounded-lg bg-crm-canvas px-3.5 py-2.5 text-[13px] flex justify-between">
            <span className="text-crm-ink-muted">اختلاف محاسبه‌شده</span>
            <span className={`font-bold tabular-nums ${diff && diff !== 0 ? 'text-crm-danger' : ''}`}>{diff === null ? '—' : num(diff)}</span>
          </div>
          <Field label="شرح">
            <textarea className="input-crm min-h-[80px]" value={form.reason_details} onChange={(e) => setForm({ ...form, reason_details: e.target.value })} />
          </Field>
          <div className="flex justify-end">
            <button type="submit" className="btn-primary" disabled={busy}>ثبت مغایرت</button>
          </div>
        </form>
        {!canCreate&&<div className="px-4 pb-4 text-xs text-crm-ink-muted">برای ثبت مغایرت، مجوز ایجاد در بخش تأمین لازم است.</div>}
        </fieldset>
      </Panel>
      <Panel title="مغایرت‌های ثبت‌شده">
        <RecordList
          rows={rows}
          empty="مغایرتی ثبت نشده است."
          columns={[
            { key: 'code', label: 'کد', render: (r) => <span dir="ltr" className="font-semibold">{r.discrepancy_code}</span> },
            { key: 'sku', label: 'کالا', render: (r) => <span dir="ltr">{r.sku}</span> },
            { key: 'loc', label: 'مکان', render: (r) => locationName(r.location_id) },
            { key: 'qty', label: 'سیستم / شمارش', render: (r) => `${num(r.system_qty)} / ${num(r.physical_qty)}` },
            { key: 'diff', label: 'اختلاف', render: (r) => <span className={`font-bold tabular-nums ${Number(r.difference_qty) !== 0 ? 'text-crm-danger' : ''}`}>{num(r.difference_qty)}</span> },
            { key: 'reason', label: 'علت', render: (r) => REASON[r.reason_category] || r.reason_category },
          ]}
          card={(r) => (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="font-bold" dir="ltr">{r.discrepancy_code} · {r.sku}</div>
                <span className={`font-bold tabular-nums ${Number(r.difference_qty) !== 0 ? 'text-crm-danger' : ''}`}>{num(r.difference_qty)}</span>
              </div>
              <div className="text-[13px] text-crm-ink-muted">{locationName(r.location_id)} · {REASON[r.reason_category] || r.reason_category}</div>
              <div className="text-[12px] text-crm-ink-muted tabular-nums">سیستم {num(r.system_qty)} · شمارش {num(r.physical_qty)}</div>
            </div>
          )}
        />
      </Panel>
    </div>
  );
}

/* ---------------- Stock ledger ---------------- */

function StockPanel({ rows, locations, locationName, sku, onSku, onSearch, busy, canEdit, onAdjust }: {
  rows: Row[]; locations: Row[]; locationName: (id: unknown) => string; sku: string; onSku: (v: string) => void; onSearch: () => void; busy: boolean; canEdit: boolean;
  onAdjust: (body: Row) => Promise<boolean>;
}) {
  const [form, setForm] = useState({ sku: '', quantity_delta: '', warehouse_name: '', location_id: '', actor_name: '', reason: '', note: '' });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onAdjust({
      ...form, quantity_delta: Number(form.quantity_delta), warehouse_name: form.warehouse_name || null,
      location_id: form.location_id || null, actor_name: form.actor_name || null, reason: form.reason || null, note: form.note || null,
    });
    if (ok) setForm({ ...form, quantity_delta: '', reason: '', note: '' });
  };
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-start">
      <Panel title="دفتر تعدیلات دستی موجودی">
        <fieldset disabled={!canEdit} className="contents">
        <form onSubmit={submit} className="p-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="کد کالا (SKU)"><input className="input-crm" dir="ltr" required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
            <Field label="مقدار تغییر" hint="برای کاهش، عدد منفی وارد کنید."><input className="input-crm tabular-nums" inputMode="decimal" dir="ltr" required value={form.quantity_delta} onChange={(e) => setForm({ ...form, quantity_delta: e.target.value })} /></Field>
            <Field label="انبار"><input className="input-crm" value={form.warehouse_name} onChange={(e) => setForm({ ...form, warehouse_name: e.target.value })} /></Field>
            <Field label="مکان">
              <select className="input-crm" value={form.location_id} onChange={(e) => setForm({ ...form, location_id: e.target.value })}>
                <option value="">بدون مکان مشخص</option>
                {locations.map((l) => <option key={String(l.id)} value={String(l.id)}>{l.warehouse_name} · {l.location_code}</option>)}
              </select>
            </Field>
            <Field label="ثبت‌کننده"><input className="input-crm" value={form.actor_name} onChange={(e) => setForm({ ...form, actor_name: e.target.value })} /></Field>
            <Field label="علت"><input className="input-crm" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
          </div>
          <div className="flex justify-end">
            <button type="submit" className="btn-primary" disabled={busy}>ثبت تعدیل</button>
          </div>
        </form>
        {!canEdit&&<div className="px-4 pb-4 text-xs text-crm-ink-muted">برای تعدیل دستی موجودی، مجوز ویرایش انبار لازم است.</div>}
        </fieldset>
      </Panel>
      <Panel
        title="دفتر موجودی"
        action={
          <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); onSearch(); }}>
            <input className="input-crm h-10 w-40" dir="ltr" placeholder="فیلتر SKU" value={sku} onChange={(e) => onSku(e.target.value)} aria-label="فیلتر کد کالا" />
            <button type="submit" className="btn-secondary h-10">اعمال</button>
          </form>
        }
      >
        <RecordList
          rows={rows}
          empty="حرکتی برای نمایش وجود ندارد."
          columns={[
            { key: 'at', label: 'زمان', render: (r) => dateText(r.created_at) },
            { key: 'sku', label: 'کالا', render: (r) => <span dir="ltr">{r.sku}</span> },
            { key: 'loc', label: 'مکان', render: (r) => locationName(r.location_id) },
            { key: 'delta', label: 'تغییر', render: (r) => <span className={`font-bold tabular-nums ${Number(r.quantity_delta) < 0 ? 'text-crm-danger' : 'text-crm-success'}`}>{Number(r.quantity_delta) > 0 ? '+' : ''}{num(r.quantity_delta)}</span> },
            { key: 'after', label: 'مانده', render: (r) => <span className="tabular-nums">{num(r.quantity_after)}</span> },
            { key: 'ev', label: 'نوع', render: (r) => r.event_type || '—' },
          ]}
          card={(r) => (
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold" dir="ltr">{r.sku}</div>
                <div className="text-[12px] text-crm-ink-muted">{dateText(r.created_at)} · {locationName(r.location_id)}</div>
              </div>
              <div className="text-left">
                <div className={`font-bold tabular-nums ${Number(r.quantity_delta) < 0 ? 'text-crm-danger' : 'text-crm-success'}`}>{Number(r.quantity_delta) > 0 ? '+' : ''}{num(r.quantity_delta)}</div>
                <div className="text-[12px] text-crm-ink-muted tabular-nums">مانده {num(r.quantity_after)}</div>
              </div>
            </div>
          )}
        />
      </Panel>
    </div>
  );
}
