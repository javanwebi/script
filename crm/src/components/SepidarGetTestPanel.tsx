import { useEffect, useRef, useState, type FormEvent } from 'react';
import { crmApi } from '../services/crmApi';

const messages: Record<string, string> = {
  sample_read: 'نمونه خوانده شد و شناسه‌ها معتبرند؛ هنوز وارد CRM نشده است.',
  sample_shape_mismatch: 'ساختار نمونه یا شناسه‌ها با تنظیمات این بخش مطابقت ندارند.',
  json_read: 'پاسخ JSON دریافت شد. این فقط آزمون خواندن است؛ اطلاعاتی وارد کارپوشه نشد.',
  http_rejected: 'سپیدار پاسخ موفق نداد. مسیر و روش احراز هویت را با مستندات تطبیق دهید.',
  unexpected_response: 'پاسخ JSON قابل بررسی نبود. مسیر آزمایشی باید یک نمونهٔ کوچک برگرداند.',
  invalid_credentials: 'فیلدهای لازم را دوباره بررسی کنید.',
  unavailable: 'آزمون خواندن انجام نشد. دسترسی سرور آزمایشی به سپیدار را بررسی کنید.',
  not_configured: 'مسیر GET رسمی هنوز پیکربندی نشده است.',
};

const datasetLabels: Record<string, string> = {
  customers: 'مشتریان', invoices: 'فاکتورهای نهایی', proformas: 'پیش‌فاکتورها',
  products: 'کالاها', prices: 'قیمت‌ها', warehouses: 'انبارها', stock: 'موجودی',
};

export function SepidarGetTestPanel() {
  const [config, setConfig] = useState<{ enabled: boolean; apiKey: boolean; loginToken: boolean; datasets: string[] } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dataset, setDataset] = useState('');
  const [message, setMessage] = useState('');
  const key = useRef<HTMLInputElement>(null);
  const token = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    crmApi.sepidarGetTestStatus().then(result => { if (active) setConfig(result.data); })
      .catch(() => { if (active) setMessage('تنظیمات آزمایش سپیدار در دسترس نیست یا دسترسی مدیریتی ندارید.'); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !config?.enabled) return;
    const apiKey = key.current?.value;
    const loginToken = token.current?.value;
    if (key.current) key.current.value = '';
    if (token.current) token.current.value = '';
    setBusy(true);
    setMessage('');
    try {
      const result = await crmApi.sepidarRunGetTest({ apiKey, loginToken, dataset: dataset || undefined });
      setMessage((messages[result.data.outcome] || messages.unavailable) +
        (result.data.sampleCount === undefined ? '' : ' تعداد رکورد: ' + result.data.sampleCount + '.') +
        (result.data.httpStatus ? ' (HTTP ' + result.data.httpStatus + ')' : ''));
    } catch { setMessage(messages.unavailable); }
    finally { setBusy(false); }
  }
  return (
    <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4" aria-labelledby="sepidar-test-title">
      <h2 className="font-bold" id="sepidar-test-title">سپیدار: آزمون فقط‌خواندنی</h2>
      <p>این فرم برای یک آزمون GET است. کلید و توکن ذخیره نمی‌شوند و هیچ داده‌ای به سپیدار یا پروندهٔ مشتری نوشته نمی‌شود.</p>
      {!loaded && <p role="status">در حال بررسی تنظیمات آزمایش…</p>}
      {loaded && config && !config.enabled && <p role="status">{messages.not_configured}</p>}
      {config?.enabled && <form onSubmit={submit} className="space-y-3" autoComplete="off">
        {config.apiKey && <label className="block">API Key
          <input ref={key} type="password" dir="ltr" autoComplete="off" maxLength={2048} required className="block w-full rounded border p-2" />
        </label>}
        {config.loginToken && <label className="block">Login Token
          <input ref={token} type="password" dir="ltr" autoComplete="off" maxLength={2048} required className="block w-full rounded border p-2" />
        </label>}
        {config.datasets?.length > 0 && <label className="block">نمونهٔ کدام بخش خوانده شود؟
          <select value={dataset} onChange={event => setDataset(event.target.value)} className="block w-full rounded border p-2">
            <option value="">فقط تست اتصال</option>
            {config.datasets.map(kind => <option key={kind} value={kind}>{datasetLabels[kind] || kind}</option>)}
          </select>
        </label>}
        <button type="submit" disabled={busy} className="rounded bg-teal-700 px-3 py-2 text-white disabled:opacity-50">
          {busy ? 'در حال خواندن…' : 'تست GET سپیدار'}
        </button>
      </form>}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
