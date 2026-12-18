// Utility functions for Persian localization in Didar CRM

export function toPersianDigits(n: number | string): string {
  if (n === null || n === undefined) return '';
  const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return n.toString().replace(/\d/g, (d) => persianDigits[parseInt(d, 10)]);
}

export function formatIRR(amount: number): string {
  if (amount === 0) return '۰ IRR';
  const formatted = amount.toLocaleString('en-US');
  return `${toPersianDigits(formatted)} IRR`;
}

export type CrmCurrency = 'IRR' | 'TOMAN';

export function formatCurrency(amount: number, currency?: CrmCurrency | string | null): string {
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  const unit = code === 'TOMAN' ? 'تومان' : code === 'IRR' ? 'ریال'
    : code === 'USD' || code === 'EUR' ? code
      : 'واحد پول نامشخص';
  const value = Number(amount);
  const formatted = Number.isFinite(value) ? toPersianDigits(value.toLocaleString('en-US')) : 'مبلغ نامشخص';
  return `${formatted} ${unit}`;
}

/** Convert explicit TOMAN/IRR amounts to the smallest common unit; never guess. */
export function amountInRial(amount: unknown, currency?: CrmCurrency | string | null): number | null {
  if (amount === null || amount === undefined || amount === '') return null;
  const value = Number(amount);
  if (!Number.isFinite(value)) return null;
  if (currency === 'IRR') return value;
  if (currency === 'TOMAN') return value * 10;
  return null;
}

export function convertCurrency(amount: unknown, from?: CrmCurrency | string | null, to?: CrmCurrency | string | null): number | null {
  const amountRial = amountInRial(amount, from);
  if (amountRial === null) return null;
  if (to === 'IRR') return amountRial;
  if (to === 'TOMAN') return amountRial / 10;
  return null;
}

export function formatPersianNumber(n: number): string {
  return toPersianDigits(n.toLocaleString('en-US'));
}

export function formatExactPersianDateTime(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Tehran',
      hourCycle: 'h23',
    }).format(date);
  } catch {
    return null;
  }
}

export function toEnglishDigits(str: string): string {
  if (!str) return '';
  const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  return str
    .replace(/[۰-۹]/g, (w) => persianDigits.indexOf(w).toString())
    .replace(/[٠-٩]/g, (w) => arabicDigits.indexOf(w).toString());
}

const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const TEENS = [
  'ده',
  'یازده',
  'دوازده',
  'سیزده',
  'چهارده',
  'پانزده',
  'شانزده',
  'هفده',
  'هجده',
  'نوزده',
];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = [
  '',
  'صد',
  'دویست',
  'سیصد',
  'چهارصد',
  'پانصد',
  'ششصد',
  'هفتصد',
  'هشتصد',
  'نهصد',
];
const SCALES = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون'];

function threeDigitsToPersian(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) parts.push(HUNDREDS[h]);
  if (rem >= 10 && rem < 20) {
    parts.push(TEENS[rem - 10]);
  } else {
    const t = Math.floor(rem / 10);
    const o = rem % 10;
    if (t > 0) parts.push(TENS[t]);
    if (o > 0) parts.push(ONES[o]);
  }
  return parts.join(' و ');
}

export function numberToPersianWords(
  amount: number,
  currency?: CrmCurrency | string | null
): string {
  const unitLabel = currency === 'TOMAN' ? 'تومان' : currency === 'IRR' ? 'ریال'
    : currency === 'USD' || currency === 'EUR' ? currency : 'واحد پول نامشخص';
  const rounded = Math.round(Math.abs(Number(amount) || 0));
  if (rounded === 0) return `صفر ${unitLabel}`;

  const chunks: string[] = [];
  let remaining = rounded;
  let scaleIdx = 0;

  while (remaining > 0 && scaleIdx < SCALES.length) {
    const group = remaining % 1000;
    if (group > 0) {
      const groupWords = threeDigitsToPersian(group);
      const scale = SCALES[scaleIdx];
      chunks.unshift(scale ? `${groupWords} ${scale}` : groupWords);
    }
    remaining = Math.floor(remaining / 1000);
    scaleIdx += 1;
  }

  return `${chunks.join(' و ')} ${unitLabel}`;
}

export function formatJalaliDateClient(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .format(date)
      .replace(/-/g, '/');
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function addDaysJalaliClient(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(0, Number(days) || 0));
  return formatJalaliDateClient(d);
}

export function getTodayJalaliString(): string {
  return formatJalaliDateClient(new Date());
}


