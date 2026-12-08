import React, { useEffect, useState } from 'react';
import {
  Activity, AlertTriangle, CheckCircle2, Copy, KeyRound, Plus, RefreshCw,
  RotateCcw, ShieldCheck, Trash2, X
} from 'lucide-react';
import { API_INTEGRATION_MASTER_SCOPES, API_INTEGRATION_SCOPE_GROUPS, apiIntegrationScopeLabel } from '../../services/apiIntegrationScopes';
import { faDate, field, panel, primary, secondary, SectionTitle, securityApi } from './SecurityCenterShared';

type ApiClient = {
  id: string;
  clientId: string;
  name: string;
  scopes: string[];
  allowedIps: string[];
  active: boolean;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string | null;
};
type ApiEvent = {
  id: number;
  event_type: string;
  method: string;
  path: string;
  status_code: number;
  ip_address: string;
  created_at: string;
  client_name?: string | null;
  client_id?: string | null;
};
type Credentials = { clientId: string; clientSecret: string };
type ClientListResponse = { clients: ApiClient[] };
type EventListResponse = { events: ApiEvent[] };
type CreateResponse = { client: ApiClient; credentials: Credentials };

const baseUrl = () => window.location.origin + '/api/v1';
const parseIps = (value: string) => value.split(/[\s,;]+/).map(item => item.trim()).filter(Boolean);
const eventLabel = (value: string) => ({
  token_issued: 'صدور توکن',
  token_failed: 'تلاش ناموفق برای دریافت توکن',
  identity_read: 'بررسی مشخصات اتصال',
  health_check: 'بررسی سلامت API',
  request_failed: 'درخواست ناموفق',
}[value] || value);

export const ApiIntegrationManager: React.FC = () => {
  const [clients, setClients] = useState<ApiClient[]>([]);
  const [events, setEvents] = useState<ApiEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [name, setName] = useState('');
  const [allowedIps, setAllowedIps] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [scopes, setScopes] = useState<string[]>(['integration:health:read', 'integration:identity:read']);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [editingId, setEditingId] = useState('');
  const [editingScopes, setEditingScopes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<'clients' | 'activity'>('clients');

  async function load() {
    setLoading(true);
    try {
      const [clientData, eventData] = await Promise.all([
        securityApi<ClientListResponse>('/api/admin/api-integrations/clients'),
        securityApi<EventListResponse>('/api/admin/api-integrations/events?limit=30'),
      ]);
      setClients(clientData.clients || []);
      setEvents(eventData.events || []);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'دریافت اطلاعات مدیریت API ناموفق بود.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function copyValue(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(label + ' کپی شد.');
      setError('');
    } catch {
      setError('مرورگر اجازه کپی خودکار نداد؛ مقدار را به‌صورت دستی کپی کنید.');
    }
  }

  function toggleScope(value: string, current: string[], setCurrent: (next: string[]) => void) {
    setCurrent(current.includes(value) ? current.filter(item => item !== value) : [...current, value]);
  }

  async function createClient(event: React.FormEvent) {
    event.preventDefault();
    if (name.trim().length < 2 || scopes.length === 0) {
      setError('نام اتصال و حداقل یک مجوز لازم است.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const result = await securityApi<CreateResponse>('/api/admin/api-integrations/clients', 'POST', {
        name: name.trim(),
        scopes,
        allowedIps: parseIps(allowedIps),
        expiresAt: expiresAt ? new Date(expiresAt + 'T23:59:59').toISOString() : null,
      });
      setCredentials(result.credentials);
      setName('');
      setAllowedIps('');
      setExpiresAt('');
      setScopes(['integration:health:read', 'integration:identity:read']);
      setNotice('اتصال API ایجاد شد. Client Secret فقط همین یک‌بار نمایش داده می‌شود.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ساخت کلید API ناموفق بود.');
    } finally {
      setSaving(false);
    }
  }

  async function rotateSecret(client: ApiClient) {
    if (!window.confirm('رمز محرمانه اتصال «' + client.name + '» تعویض شود؟ توکن‌های قبلی فوراً باطل می‌شوند.')) return;
    setBusyId(client.id);
    setError('');
    try {
      const result = await securityApi<CreateResponse>('/api/admin/api-integrations/clients/' + client.id + '/rotate', 'POST');
      setCredentials(result.credentials);
      setNotice('رمز جدید صادر شد؛ رمز قبلی و تمام توکن‌های قبلی باطل شدند.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'تعویض رمز ناموفق بود.');
    } finally {
      setBusyId('');
    }
  }

  async function setClientActive(client: ApiClient, active: boolean) {
    setBusyId(client.id);
    setError('');
    try {
      await securityApi('/api/admin/api-integrations/clients/' + client.id, 'PATCH', { isActive: active });
      setNotice(active ? 'اتصال دوباره فعال شد.' : 'اتصال غیرفعال شد و توکن‌های آن باطل شدند.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'تغییر وضعیت اتصال ناموفق بود.');
    } finally {
      setBusyId('');
    }
  }

  async function revokeClient(client: ApiClient) {
    if (!window.confirm('دسترسی «' + client.name + '» به‌طور کامل لغو شود؟ این عملیات توکن‌های آن را نیز باطل می‌کند.')) return;
    setBusyId(client.id);
    setError('');
    try {
      await securityApi('/api/admin/api-integrations/clients/' + client.id, 'DELETE');
      setNotice('دسترسی اتصال لغو شد.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'لغو اتصال ناموفق بود.');
    } finally {
      setBusyId('');
    }
  }

  async function saveScopes(client: ApiClient) {
    if (editingScopes.length === 0) {
      setError('حداقل یک مجوز باید انتخاب شود.');
      return;
    }
    setBusyId(client.id);
    setError('');
    try {
      await securityApi('/api/admin/api-integrations/clients/' + client.id, 'PATCH', { scopes: editingScopes });
      setEditingId('');
      setNotice('مجوزهای اتصال به‌روزرسانی شد؛ توکن‌های قبلی باطل شدند و نرم‌افزار باید توکن جدید بگیرد.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ذخیره مجوزها ناموفق بود.');
    } finally {
      setBusyId('');
    }
  }

  return <section className={panel + ' space-y-5'}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <SectionTitle icon={KeyRound} title="مدیریت کلیدهای API خصوصی" subtitle="برای هر نرم‌افزار یک اتصال مستقل بسازید، مجوزها را محدود کنید و دسترسی را هر زمان لغو کنید." />
      <button type="button" onClick={() => void load()} disabled={loading} className={secondary}>
        <RefreshCw size={15} className={loading ? 'animate-spin' : ''}/> تازه‌سازی
      </button>
    </div>

    {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-800"><AlertTriangle size={16}/>{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-bold text-emerald-800">{notice}</div>}

    {credentials && <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-black text-emerald-900"><CheckCircle2 size={18}/> اطلاعات اتصال جدید</div>
        <button type="button" onClick={() => setCredentials(null)} aria-label="بستن" className="rounded-lg p-1 text-emerald-800 hover:bg-emerald-100"><X size={17}/></button>
      </div>
      <p className="mt-2 text-xs leading-6 text-emerald-800">Client Secret فقط اکنون نمایش داده شده است. آن را در مدیر رمزهای امن نرم‌افزار مقصد ذخیره کنید؛ بعداً امکان مشاهده دوباره آن وجود ندارد.</p>
      <div className="mt-3 space-y-2">
        <label className="block text-[11px] font-bold text-emerald-900">Client ID</label>
        <div className="flex min-w-0 items-center gap-2 rounded-xl border border-emerald-200 bg-white p-2">
          <code dir="ltr" className="min-w-0 flex-1 break-all text-xs">{credentials.clientId}</code>
          <button type="button" onClick={() => void copyValue(credentials.clientId, 'Client ID')} className={secondary}><Copy size={14}/> کپی</button>
        </div>
        <label className="block text-[11px] font-bold text-emerald-900">Client Secret</label>
        <div className="flex min-w-0 items-center gap-2 rounded-xl border border-emerald-200 bg-white p-2">
          <code dir="ltr" className="min-w-0 flex-1 break-all text-xs">{credentials.clientSecret}</code>
          <button type="button" onClick={() => void copyValue(credentials.clientSecret, 'Client Secret')} className={secondary}><Copy size={14}/> کپی</button>
        </div>
      </div>
    </div>}

    <div className="rounded-2xl border border-[#E8EAEE] bg-[#FAFBFC] p-4 sm:p-5">
      <div className="mb-4 flex items-center gap-2"><Plus size={18} className="text-[#E56B1E]"/><h4 className="text-sm font-black text-[#343B45]">ایجاد اتصال API جدید</h4></div>
      <form onSubmit={createClient} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-bold text-slate-600">نام نرم‌افزار یا سیستم
            <input className={field + ' mt-2'} value={name} onChange={event => setName(event.target.value)} maxLength={80} placeholder="مثلاً نرم‌افزار حسابداری صنعت پیش" required/>
          </label>
          <label className="block text-xs font-bold text-slate-600">تاریخ انقضا (اختیاری)
            <input className={field + ' mt-2'} type="date" value={expiresAt} onChange={event => setExpiresAt(event.target.value)} min={new Date().toISOString().slice(0, 10)}/>
          </label>
        </div>
        <label className="block text-xs font-bold text-slate-600">IPهای مجاز (اختیاری)
          <textarea className={field + ' mt-2 min-h-20'} dir="ltr" value={allowedIps} onChange={event => setAllowedIps(event.target.value)} placeholder="مثلاً 203.0.113.10&#10;در صورت خالی بودن، اتصال از هر IP با توکن معتبر مجاز است."/>
          <span className="mt-1 block text-[10px] font-normal text-slate-400">هر IP را در یک خط وارد کنید. فقط IPv4 و IPv6 دقیق پذیرفته می‌شود.</span>
        </label>
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div><h5 className="text-xs font-black text-slate-700">مجوزهای این اتصال</h5><p className="mt-1 text-[10px] text-slate-400">فقط دسترسی‌های موردنیاز همان نرم‌افزار را انتخاب کنید.</p></div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => setScopes(API_INTEGRATION_SCOPE_GROUPS.flatMap(group => group.scopes.map(scope => scope.value)))} className="text-[11px] font-bold text-[#7B838F] hover:underline">انتخاب همه مجوزهای تعریف‌شده</button>
              <button type="button" onClick={() => {setScopes([...API_INTEGRATION_MASTER_SCOPES]);if(!name.trim())setName('اتصال جامع صنعت پیش');setNotice('تمام مجوزهای عملیاتی API انتخاب شد.');setError('');}} className="rounded-lg bg-[#FFF0E5] px-3 py-2 text-[11px] font-black text-[#B34D10] hover:bg-[#FFE5D3]">انتخاب دسترسی جامع · Master API</button>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {API_INTEGRATION_SCOPE_GROUPS.map(group => <div key={group.id} className="rounded-xl border border-[#E7E9ED] bg-white p-3">
              <h6 className="text-xs font-black text-[#424A55]">{group.label}</h6>
              <p className="mb-2 mt-1 text-[10px] text-slate-400">{group.description}</p>
              <div className="space-y-2">
                {group.scopes.map(scope => <label key={scope.value} className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <input type="checkbox" className="h-4 w-4 accent-[#E56B1E]" checked={scopes.includes(scope.value)} onChange={() => toggleScope(scope.value, scopes, setScopes)}/>
                  <span>{scope.label}</span><code dir="ltr" className="mr-auto text-[9px] text-slate-400">{scope.value}</code>
                </label>)}
              </div>
            </div>)}
          </div>
          <p className="mt-2 rounded-lg bg-blue-50 p-2 text-[10px] leading-6 text-blue-800">دسترسی جامع، عملیات REST فعال کاتالوگ، مشتریان، استعلام، پیش‌فاکتور، سفارش، پرونده ۳۶۰ مشتری، پشتیبانی، انبار، گزارش و جست‌وجوی کاتالوگ FORZA را پوشش می‌دهد. دسترسی مستقیم به دیتابیس، سورس کد، فایل‌های محرمانه و کلید سرویس‌های هوش مصنوعی ارائه نمی‌شود. به‌روزرسانی کاتالوگ در این نسخه فقط مشخصات فنی SKU را تغییر می‌دهد.</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[10px] text-slate-400">Client Secret به‌صورت هش ذخیره می‌شود و فقط یک‌بار نمایش داده می‌شود.</span>
          <button type="submit" disabled={saving || loading || scopes.length === 0} className={primary}>
            <KeyRound size={15}/> {saving ? 'در حال ایجاد…' : 'ایجاد کلید و اتصال'}
          </button>
        </div>
      </form>
    </div>

    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h4 className="text-sm font-black text-[#343B45]">اتصال‌های ثبت‌شده</h4><p className="mt-1 text-[10px] text-slate-400">{clients.length.toLocaleString('fa-IR')} اتصال ثبت‌شده</p></div>
      <div className="flex rounded-xl border border-[#E5E7EB] bg-white p-1">
        <button type="button" onClick={() => setView('clients')} className={'rounded-lg px-3 py-2 text-xs font-bold ' + (view === 'clients' ? 'bg-[#FFF0E5] text-[#B34D10]' : 'text-slate-500')}>اتصال‌ها</button>
        <button type="button" onClick={() => setView('activity')} className={'rounded-lg px-3 py-2 text-xs font-bold ' + (view === 'activity' ? 'bg-[#FFF0E5] text-[#B34D10]' : 'text-slate-500')}>تاریخچه API</button>
      </div>
    </div>

    {view === 'clients' && <div className="space-y-3">
      {loading && <p className="rounded-xl bg-slate-50 p-5 text-center text-xs text-slate-500">در حال دریافت اتصال‌ها…</p>}
      {!loading && clients.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">هنوز هیچ اتصال API ساخته نشده است.</p>}
      {clients.map(client => <article key={client.id} className="rounded-2xl border border-[#E8EAEE] bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h5 className="text-sm font-black text-[#343B45]">{client.name}</h5><span className={'rounded-full px-2.5 py-1 text-[10px] font-bold ' + (client.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500')}>{client.active ? 'فعال' : 'غیرفعال'}</span></div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code dir="ltr" className="break-all text-[11px] text-slate-500">{client.clientId}</code>
              <button type="button" onClick={() => void copyValue(client.clientId, 'Client ID')} className="text-slate-400 hover:text-[#E56B1E]" aria-label="کپی Client ID"><Copy size={13}/></button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busyId === client.id} onClick={() => void setClientActive(client, !client.active)} className={secondary}>{client.active ? 'غیرفعال‌سازی' : 'فعال‌سازی'}</button>
            <button type="button" disabled={busyId === client.id || !client.active} onClick={() => void rotateSecret(client)} className={secondary}><RotateCcw size={14}/> تعویض Secret</button>
            <button type="button" disabled={busyId === client.id || !client.active} onClick={() => {setEditingId(editingId === client.id ? '' : client.id);setEditingScopes([...client.scopes]);}} className={secondary}>مجوزها</button>
            <button type="button" disabled={busyId === client.id || !client.active} onClick={() => void revokeClient(client)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-200 px-3 py-2 text-[11px] font-bold text-rose-700 hover:bg-rose-50"><Trash2 size={14}/> لغو</button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-[10px] text-slate-500">
          <span className="rounded-lg bg-slate-50 px-2 py-1">ایجاد: {faDate(client.createdAt || undefined)}</span>
          <span className="rounded-lg bg-slate-50 px-2 py-1">آخرین استفاده: {faDate(client.lastUsedAt || undefined)}</span>
          <span className="rounded-lg bg-slate-50 px-2 py-1">انقضا: {faDate(client.expiresAt || undefined)}</span>
          <span className="rounded-lg bg-slate-50 px-2 py-1">IP مجاز: {client.allowedIps.length ? client.allowedIps.join('، ') : 'بدون محدودیت IP'}</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {client.scopes.map(scope => <span key={scope} className="rounded-md bg-[#F4F5F7] px-2 py-1 text-[9px] text-slate-600">{apiIntegrationScopeLabel(scope)}</span>)}
        </div>
        {editingId === client.id && <div className="mt-4 rounded-xl border border-orange-200 bg-orange-50/50 p-3">
          <h6 className="mb-3 text-xs font-black text-slate-700">ویرایش مجوزهای اتصال</h6>
          <div className="grid gap-3 sm:grid-cols-2">
            {API_INTEGRATION_SCOPE_GROUPS.map(group => <div key={group.id} className="rounded-lg border border-orange-100 bg-white p-2">
              <p className="mb-2 text-[10px] font-black text-slate-500">{group.label}</p>
              <div className="space-y-2">
                {group.scopes.map(scope => <label key={scope.value} className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <input type="checkbox" className="h-4 w-4 accent-[#E56B1E]" checked={editingScopes.includes(scope.value)} onChange={() => toggleScope(scope.value, editingScopes, setEditingScopes)}/>
                  {scope.label}
                </label>)}
              </div>
            </div>)}
          </div>
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={busyId === client.id} onClick={() => void saveScopes(client)} className={primary}>ذخیره مجوزها</button>
            <button type="button" onClick={() => setEditingId('')} className={secondary}>انصراف</button>
          </div>
        </div>}
      </article>)}
    </div>}

    {view === 'activity' && <div className="overflow-x-auto rounded-xl border border-[#E8EAEE]">
      {loading ? <p className="p-5 text-center text-xs text-slate-500">در حال دریافت تاریخچه…</p> : events.length === 0 ? <p className="p-5 text-center text-xs text-slate-500">هنوز رویدادی ثبت نشده است.</p> : <table className="w-full min-w-[650px] text-right text-xs">
        <thead className="bg-slate-50 text-slate-500"><tr><th className="p-3">رویداد</th><th className="p-3">اتصال</th><th className="p-3">مسیر</th><th className="p-3">وضعیت</th><th className="p-3">زمان</th></tr></thead>
        <tbody>{events.map(event => <tr key={event.id} className="border-t border-slate-100"><td className="p-3 font-bold">{eventLabel(event.event_type)}</td><td className="p-3">{event.client_name || 'نامشخص'}</td><td className="p-3"><code dir="ltr">{event.method} {event.path}</code></td><td className="p-3"><span className={event.status_code >= 400 ? 'text-rose-700' : 'text-emerald-700'}>{event.status_code}</span></td><td className="p-3 whitespace-nowrap">{faDate(event.created_at)}</td></tr>)}</tbody>
      </table>}
    </div>}

    <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
      <div className="flex items-center gap-2 text-xs font-black text-blue-900"><ShieldCheck size={16}/> مشخصات اتصال REST</div>
      <div className="mt-3 grid gap-2 text-xs text-blue-900 sm:grid-cols-2">
        <p>Base URL: <code dir="ltr" className="break-all">{baseUrl()}</code></p>
        <p>Token URL: <code dir="ltr">/api/v1/auth/token</code></p>
        <p>Identity: <code dir="ltr">GET /api/v1/integrations/me</code></p>
        <p>Health: <code dir="ltr">GET /api/v1/integrations/ping</code></p>
        <p>استعلام‌ها: <code dir="ltr">GET /api/v1/inquiries</code></p>
        <p>پاسخ قیمت: <code dir="ltr">POST /api/v1/inquiries/:id/response</code></p>
      </div>
      <p className="mt-3 text-[10px] leading-6 text-blue-800">اتصال سروربه‌سرور، کاتالوگ، مشتریان، صف استعلام، ثبت پیش‌فاکتور، سفارش، تأیید پرداخت/اعتبار، انتشار فاکتور نهایی، پرونده ۳۶۰ مشتری و تیکت‌های پشتیبانی از APIهای عملیاتی استفاده می‌کنند. شناسایی تصویری/مارکینگ و مکالمه زنده FORZA هنوز endpoint پردازش خارجی ندارند. کلید به‌تنهایی دسترسی خام به سورس کد یا دیتابیس ایجاد نمی‌کند.</p>
    </div>
  </section>;
};
