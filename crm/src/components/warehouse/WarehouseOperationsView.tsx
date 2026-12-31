import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, PackageCheck, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { crmApi } from '../../services/crmApi';
import { toPersianDigits } from '../../utils/persian';

type TabId = 'tasks' | 'exit' | 'receipts' | 'discrepancies' | 'stock';
type Row = Record<string, any>;

const TABS: { id: TabId; label: string }[] = [
  { id: 'tasks', label: 'کارهای انبار' },
  { id: 'exit', label: 'بررسی خروج' },
  { id: 'receipts', label: 'رسید ورودی' },
  { id: 'discrepancies', label: 'مغایرت موجودی' },
  { id: 'stock', label: 'دفتر موجودی' },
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
const num = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : toPersianDigits(Number(v).toLocaleString('en-US')));
const dateText = (v: unknown) => (v ? toPersianDigits(String(v).slice(0, 16).replace('T', ' ')) : '—');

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

export default function WarehouseOperationsView({ onShowToast }: { onShowToast: (msg: string, type?: 'success' | 'error') => void }) {
  const [tab, setTab] = useState<TabId>('tasks');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Row[]>([]);
  const [exitChecks, setExitChecks] = useState<Row[]>([]);
  const [receipts, setReceipts] = useState<Row[]>([]);
  const [discrepancies, setDiscrepancies] = useState<Row[]>([]);
  const [ledger, setLedger] = useState<Row[]>([]);
  const [locations, setLocations] = useState<Row[]>([]);
  const [skuFilter, setSkuFilter] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [t, e, r, d, l, loc] = await Promise.all([
        crmApi.fulfillmentTasks(), crmApi.warehouseExitChecks(), crmApi.warehouseReceipts(),
        crmApi.warehouseDiscrepancies(), crmApi.warehouseLedger(''), crmApi.warehouseLocations(),
      ]);
      setTasks(t.data || []);
      setExitChecks(e.data || []);
      setReceipts(r.data || []);
      setDiscrepancies(d.data || []);
      setLedger(l.data || []);
      setLocations(loc.data || []);
    } catch (err: any) {
      setLoadError(err?.message || 'خطا در بارگذاری اطلاعات انبار');
    } finally {
      setLoading(false);
    }
  }, []);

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
            {loading ? 'در حال بارگذاری…' : `${toPersianDigits(openTasks)} کار باز · ${toPersianDigits(exitChecks.length)} بررسی خروج · ${toPersianDigits(discrepancies.length)} مغایرت ثبت‌شده`}
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="btn-secondary" disabled={loading}>
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          <span>به‌روزرسانی</span>
        </button>
      </header>

      {loadError && <Notice tone="error">{loadError}</Notice>}

      <div className="crm-tabs" role="tablist" aria-label="بخش‌های انبار">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'tasks' && (
        <TasksPanel
          tasks={tasks}
          busy={busy}
          onAdvance={(id, status) => run(() => crmApi.fulfillmentUpdateTask(id, { status }), `وضعیت به «${TASK_STATUS[status]}» تغییر کرد.`)}
          onCreate={(body) => run(() => crmApi.fulfillmentCreateTask(body), 'کار انبارداری ثبت شد.')}
          onSaveItem={(taskId, itemId, patch) => run(() => crmApi.fulfillmentUpdateItem(taskId, itemId, patch), 'قلم کار ذخیره شد.')}
        />
      )}

      {tab === 'exit' && (
        <ExitPanel
          rows={exitChecks}
          busy={busy}
          onCreate={(body) => run(() => crmApi.warehouseCreateExitCheck(body), 'بررسی خروج ثبت شد.')}
        />
      )}

      {tab === 'receipts' && (
        <ReceiptsPanel
          rows={receipts}
          busy={busy}
          onCreate={(body) => run(() => crmApi.warehouseCreateReceipt(body), 'رسید ورودی ثبت شد.')}
        />
      )}

      {tab === 'discrepancies' && (
        <DiscrepancyPanel
          rows={discrepancies}
          locations={locations}
          locationName={locationName}
          busy={busy}
          onCreate={(body) => run(() => crmApi.warehouseCreateDiscrepancy(body), 'مغایرت ثبت شد.')}
        />
      )}

      {tab === 'stock' && (
        <StockPanel
          rows={ledger}
          locations={locations}
          locationName={locationName}
          sku={skuFilter}
          onSku={setSkuFilter}
          onSearch={() => void reloadLedger(skuFilter)}
          busy={busy}
          onAdjust={(body) => run(() => crmApi.warehouseAdjustStock(body), 'موجودی تعدیل شد.')}
        />
      )}
    </div>
  );
}

/* ---------------- Tasks ---------------- */

function TasksPanel({ tasks, busy, onAdvance, onCreate, onSaveItem }: {
  tasks: Row[];
  busy: boolean;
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
        action={
          <button type="button" className="btn-primary" onClick={() => setShowForm((v) => !v)}>
            <Plus className="w-4 h-4" />
            <span>کار جدید</span>
          </button>
        }
      >
        {showForm && (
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
            { key: 'act', label: 'اقدام', render: (r) => <TaskActions row={r} busy={busy} onAdvance={onAdvance} /> },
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
              <TaskActions row={r} busy={busy} onAdvance={onAdvance} wide />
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
                {openId === String(t.id) && <TaskItems taskId={String(t.id)} busy={busy} onSave={onSaveItem} />}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function TaskActions({ row, busy, onAdvance, wide = false }: { row: Row; busy: boolean; onAdvance: (id: string, status: string) => Promise<boolean>; wide?: boolean }) {
  const next = TASK_NEXT[String(row.status)] || [];
  if (next.length === 0) return <span className="text-[12px] text-crm-ink-muted">بسته شده</span>;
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

function ExitPanel({ rows, busy, onCreate }: { rows: Row[]; busy: boolean; onCreate: (body: Row) => Promise<boolean> }) {
  const [form, setForm] = useState({ check_code: todayCode('EXC'), order_id: '', shipment_id: '', checked_by_name: '', items_passed: '0', items_failed: '0', failure_reason: '', note: '' });
  const failed = Number(form.items_failed) > 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onCreate({
      ...form, items_passed: Number(form.items_passed), items_failed: Number(form.items_failed),
      failure_reason: failed ? form.failure_reason || null : null, note: form.note || null,
    });
    if (ok) setForm({ ...form, check_code: todayCode('EXC'), items_passed: '0', items_failed: '0', failure_reason: '', note: '' });
  };
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-start">
      <Panel title="ثبت بررسی خروج از انبار">
        <form onSubmit={submit} className="p-4 space-y-3">
          <p className="text-[13px] text-crm-ink-muted leading-6">
            تا وقتی آخرین بررسی خروج این مرسوله «تأیید» نشده باشد، ثبت خروج مرسوله در بخش ارسال مسدود است.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="کد بررسی"><input className="input-crm" dir="ltr" required value={form.check_code} onChange={(e) => setForm({ ...form, check_code: e.target.value })} /></Field>
            <Field label="شماره سفارش"><input className="input-crm" dir="ltr" required value={form.order_id} onChange={(e) => setForm({ ...form, order_id: e.target.value })} /></Field>
            <Field label="شماره مرسوله" hint="شناسه مرسوله‌ای که این بررسی برای آن انجام می‌شود."><input className="input-crm" dir="ltr" required value={form.shipment_id} onChange={(e) => setForm({ ...form, shipment_id: e.target.value })} /></Field>
            <Field label="بررسی‌کننده"><input className="input-crm" value={form.checked_by_name} onChange={(e) => setForm({ ...form, checked_by_name: e.target.value })} /></Field>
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
            <button type="submit" className="btn-primary" disabled={busy}><ShieldCheck className="w-4 h-4" />ثبت بررسی</button>
          </div>
        </form>
      </Panel>
      <Panel title="بررسی‌های اخیر">
        <RecordList
          rows={rows}
          empty="بررسی خروجی ثبت نشده است."
          columns={[
            { key: 'code', label: 'کد', render: (r) => <span dir="ltr" className="font-semibold">{r.check_code}</span> },
            { key: 'order', label: 'سفارش / مرسوله', render: (r) => <span dir="ltr">{r.order_id} / {r.shipment_id}</span> },
            { key: 'ok', label: 'تأیید / رد', render: (r) => `${num(r.items_passed)} / ${num(r.items_failed)}` },
            { key: 'st', label: 'نتیجه', render: (r) => <StatusPill tone={r.status === 'passed' ? 'emerald' : 'rose'}>{r.status === 'passed' ? 'تأیید' : 'رد'}</StatusPill> },
            { key: 'at', label: 'زمان', render: (r) => dateText(r.checked_at) },
          ]}
          card={(r) => (
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold" dir="ltr">{r.check_code}</div>
                <div className="text-[13px] text-crm-ink-muted" dir="ltr">{r.order_id} / {r.shipment_id}</div>
                <div className="text-[12px] text-crm-ink-muted mt-1">{dateText(r.checked_at)} · {r.checked_by_name || '—'}</div>
              </div>
              <StatusPill tone={r.status === 'passed' ? 'emerald' : 'rose'}>{r.status === 'passed' ? 'تأیید' : 'رد'}</StatusPill>
            </div>
          )}
        />
      </Panel>
    </div>
  );
}

/* ---------------- Receipts ---------------- */

function ReceiptsPanel({ rows, busy, onCreate }: { rows: Row[]; busy: boolean; onCreate: (body: Row) => Promise<boolean> }) {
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

function DiscrepancyPanel({ rows, locations, locationName, busy, onCreate }: {
  rows: Row[]; locations: Row[]; locationName: (id: unknown) => string; busy: boolean; onCreate: (body: Row) => Promise<boolean>;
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

function StockPanel({ rows, locations, locationName, sku, onSku, onSearch, busy, onAdjust }: {
  rows: Row[]; locations: Row[]; locationName: (id: unknown) => string; sku: string; onSku: (v: string) => void; onSearch: () => void; busy: boolean;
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
      <Panel title="تعدیل دستی موجودی">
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
