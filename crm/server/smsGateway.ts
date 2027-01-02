import { SmsGatewayConfigRecord, SmsProviderType } from './schemaV3.ts';
import { normalizeDigits, validateExternalHttpUrl } from './security.ts';

export const SMS_PROVIDER_LABELS: Record<SmsProviderType, string> = {
  kavenegar: 'کاوه‌نگار (Kavenegar)',
  melipayamak: 'ملی‌پیامک (MeliPayamak)',
  farazsms: 'فراز اس‌ام‌اس / IPPanel (FarazSMS)',
  smsir: 'اس‌ام‌اس‌دات‌آی‌آر (SMS.ir)',
  custom_http: 'وب‌سرویس عمومی / هر پنل پیامکی (HTTP REST)',
};

export interface SmsBalanceResult {
  ok: boolean;
  balanceRials?: number;
  balanceSmsCount?: number;
  message: string;
}

export interface SmsSendResult {
  ok: boolean;
  providerMessageId?: string;
  costRials?: number;
  status: 'sent' | 'delivered' | 'queued' | 'failed';
  statusText: string;
  error?: string;
}

function applyTemplatePlaceholders(
  template: string,
  vars: Record<string, string>
): string {
  let out = template || '';
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{${k}}`).join(v);
  }
  return out;
}

export function normalizeIranMobileForSms(raw: string): string {
  const digits = normalizeDigits(String(raw || '')).replace(/[^0-9]/g, '');
  if (digits.startsWith('98') && digits.length === 12) return `0${digits.slice(2)}`;
  if (digits.startsWith('9') && digits.length === 10) return `0${digits}`;
  return digits;
}

/**
 * Fetches live account balance from the configured SMS provider API.
 */
export async function fetchSmsProviderBalance(
  cfg: SmsGatewayConfigRecord
): Promise<SmsBalanceResult> {
  const apiKey = (cfg.apiKey || process.env.SMS_GATEWAY_API_KEY || '').trim();
  const username = (cfg.username || process.env.SMS_GATEWAY_USERNAME || '').trim();
  const password = (cfg.password || process.env.SMS_GATEWAY_PASSWORD || '').trim();
  const costPerPart = Math.max(100, Number(cfg.estimatedCostPerPartRials) || 1650);

  try {
    if (cfg.provider === 'kavenegar') {
      if (!apiKey) {
        return { ok: false, message: 'کلید API کاوه‌نگار وارد نشده است.' };
      }
      const url = `https://api.kavenegar.com/v1/${encodeURIComponent(apiKey)}/account/info.json`;
      const res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(9000) });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || (data?.return?.status && data.return.status !== 200)) {
        return {
          ok: false,
          message: data?.return?.message || `خطا از سرور کاوه‌نگار (کد ${res.status})`,
        };
      }
      const remainCredit = Number(data?.entries?.remaincredit ?? 0);
      return {
        ok: true,
        balanceRials: remainCredit,
        balanceSmsCount: Math.floor(remainCredit / costPerPart),
        message: 'اتصال به کاوه‌نگار برقرار و موجودی زنده دریافت شد.',
      };
    }

    if (cfg.provider === 'smsir') {
      if (!apiKey) {
        return { ok: false, message: 'کلید API پنل SMS.ir وارد نشده است.' };
      }
      const res = await fetch('https://api.sms.ir/v1/credit', {
        method: 'GET',
        headers: {
          'X-API-KEY': apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(9000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data?.status !== 1) {
        return {
          ok: false,
          message: data?.message || `خطا در استعلام موجودی SMS.ir (کد ${res.status})`,
        };
      }
      const creditCount = Number(data?.data ?? 0);
      return {
        ok: true,
        balanceSmsCount: Math.round(creditCount),
        balanceRials: Math.round(creditCount * costPerPart),
        message: 'اتصال به SMS.ir برقرار و اعتبار زنده دریافت شد.',
      };
    }

    if (cfg.provider === 'farazsms') {
      if (!apiKey) {
        return { ok: false, message: 'کلید API فراز اس‌ام‌اس (IPPanel) وارد نشده است.' };
      }
      const base = (cfg.baseUrl || 'https://api2.ippanel.com/api/v1').replace(/\/+$/, '');
      const checkUrl = validateExternalHttpUrl(base);
      if (!checkUrl.valid) {
        return { ok: false, message: checkUrl.error || 'آدرس وب‌سرویس معتبر نیست.' };
      }
      const res = await fetch(`${base}/sms/accounting/credit/show`, {
        method: 'GET',
        headers: {
          apikey: apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(9000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          message: data?.errorMessage || data?.message || `خطا در اتصال به فراز اس‌ام‌اس (کد ${res.status})`,
        };
      }
      const creditRials = Number(data?.data?.credit ?? data?.credit ?? 0);
      return {
        ok: true,
        balanceRials: Math.round(creditRials),
        balanceSmsCount: Math.floor(creditRials / costPerPart),
        message: 'اتصال به فراز اس‌ام‌اس برقرار و موجودی زنده استعلام شد.',
      };
    }

    if (cfg.provider === 'melipayamak') {
      if (!username || !password) {
        return { ok: false, message: 'نام کاربری و رمز عبور وب‌سرویس ملی‌پیامک الزامی است.' };
      }
      const res = await fetch('https://rest.payamak-panel.com/api/SendSMS/GetCredit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
        signal: AbortSignal.timeout(9000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data?.RetStatus !== 1) {
        return {
          ok: false,
          message: data?.StrRetStatus || `خطا در احراز هویت ملی‌پیامک (کد ${res.status})`,
        };
      }
      const creditCount = Number(data?.Value ?? 0);
      return {
        ok: true,
        balanceSmsCount: Math.round(creditCount),
        balanceRials: Math.round(creditCount * costPerPart),
        message: 'اتصال به ملی‌پیامک برقرار و تعداد پیامک باقی‌مانده دریافت شد.',
      };
    }

    if (cfg.provider === 'custom_http') {
      if (!cfg.customSendUrlTemplate) {
        return { ok: false, message: 'آدرس وب‌سرویس ارسال پیامک (URL) را وارد کنید.' };
      }
      const targetCheck = validateExternalHttpUrl(
        cfg.customBalanceUrl || cfg.customSendUrlTemplate.split('{')[0]
      );
      if (!targetCheck.valid) {
        return { ok: false, message: targetCheck.error || 'آدرس وب‌سرویس نامعتبر یا غیرمجاز است.' };
      }
      if (cfg.customBalanceUrl) {
        let headers: Record<string, string> = { Accept: 'application/json' };
        if (cfg.customHeadersJson) {
          try {
            const parsed = JSON.parse(
              applyTemplatePlaceholders(cfg.customHeadersJson, {
                apiKey,
                username,
                password,
              })
            );
            headers = { ...headers, ...parsed };
          } catch {
            // ignore header parse error
          }
        }
        const balUrl = applyTemplatePlaceholders(cfg.customBalanceUrl, {
          apiKey: encodeURIComponent(apiKey),
          username: encodeURIComponent(username),
          password: encodeURIComponent(password),
        });
        const res = await fetch(balUrl, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(9000),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            ok: false,
            message: `وب‌سرویس موجودی کد ${res.status} برگرداند.`,
          };
        }
        const rawBal = Number(
          data?.balance ?? data?.credit ?? data?.data?.credit ?? data?.remaincredit ?? 0
        );
        return {
          ok: true,
          balanceRials: rawBal > 10000 ? rawBal : rawBal * costPerPart,
          balanceSmsCount: rawBal > 10000 ? Math.floor(rawBal / costPerPart) : rawBal,
          message: 'اتصال به وب‌سرویس پیامکی سفارشی با موفقیت تایید شد.',
        };
      }
      return {
        ok: true,
        balanceRials: cfg.lastBalanceRials || 0,
        balanceSmsCount: cfg.lastBalanceSmsCount || 0,
        message: 'پیکربندی وب‌سرویس سفارشی معتبر و آماده ارسال است.',
      };
    }

    return { ok: false, message: 'سرویس‌دهنده پیامک پشتیبانی نشده است.' };
  } catch (err: any) {
    return {
      ok: false,
      message: `عدم پاسخ از سرور سرویس‌دهنده پیامک: ${err?.message || 'خطای شبکه'}`,
    };
  }
}


function verifiedProviderMessageId(value:unknown):string|null {
  if(typeof value!=='string'&&typeof value!=='number')return null;
  const id=String(value).trim();
  return id&&id!=='0'?id:null;
}
function acceptedSmsResult(provider:string,id:string,costRials:number):SmsSendResult {
  return {
    ok:true,providerMessageId:id,costRials,status:'queued',
    statusText:`درخواست توسط پنل ${provider} پذیرفته شد؛ تحویل پیامک تا دریافت رسید معتبر تأیید نشده است.`
  };
}

/**
 * Dispatches a real SMS via the configured provider (Kavenegar, MeliPayamak, FarazSMS, SMS.ir, or Custom HTTP).
 */
export async function dispatchRealSmsViaGateway(
  cfg: SmsGatewayConfigRecord,
  params: {
    to: string;
    from?: string;
    message: string;
  },
  request:typeof fetch=fetch
): Promise<SmsSendResult> {
  const apiKey = (cfg.apiKey || process.env.SMS_GATEWAY_API_KEY || '').trim();
  const username = (cfg.username || process.env.SMS_GATEWAY_USERNAME || '').trim();
  const password = (cfg.password || process.env.SMS_GATEWAY_PASSWORD || '').trim();
  const sender = (params.from || cfg.defaultSenderLine || process.env.SMS_GATEWAY_SENDER || '').trim();
  const receptor = normalizeIranMobileForSms(params.to);
  const message = String(params.message || '').trim();
  const parts = Math.max(1, Math.ceil(message.length / 70));
  const estCost = parts * Math.max(100, Number(cfg.estimatedCostPerPartRials) || 1650);

  if (!receptor || receptor.length < 10) {
    return {
      ok: false,
      status: 'failed',
      statusText: 'شماره موبایل گیرنده نامعتبر است',
      error: 'شماره موبایل گیرنده نامعتبر است.',
    };
  }

  const hasProviderCredentials=cfg.provider==='melipayamak'
    ? Boolean(username&&password)
    : cfg.provider==='custom_http'
      ? Boolean(cfg.customSendUrlTemplate)
      : Boolean(apiKey);
  if(!cfg.isConnected||!hasProviderCredentials){
    return {
      ok:false,status:'queued',
      statusText:'در صف داخلی؛ اتصال و اعتبارسنجی درگاه پیامک کامل نیست.',
      error:'تا تأیید اتصال و وجود اعتبارنامه معتبر، هیچ درخواستی به سرویس‌دهنده ارسال نمی‌شود.'
    };
  }

  try {
    if (cfg.provider === 'kavenegar') {
      const url = new URL(
        `https://api.kavenegar.com/v1/${encodeURIComponent(apiKey)}/sms/send.json`
      );
      url.searchParams.set('receptor', receptor);
      url.searchParams.set('message', message);
      if (sender) url.searchParams.set('sender', sender);

      const res = await request(url.toString(), {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await res.json().catch(() => ({}));
      const entry = Array.isArray(data?.entries) ? data.entries[0] : null;
      const providerId=verifiedProviderMessageId(entry?.messageid);
      if(!res.ok||data?.return?.status!==200||!providerId){
        return {ok:false,status:'failed',statusText:data?.return?.message||`پاسخ کاوه‌نگار شناسه پذیرش معتبر ندارد (کد ${res.status})`,
          error:data?.return?.message||'پذیرش پیامک توسط کاوه‌نگار قابل اثبات نیست.'};
      }
      return acceptedSmsResult('کاوه‌نگار',providerId,Number(entry?.cost||estCost));
    }

    if (cfg.provider === 'smsir') {
      const res = await request('https://api.sms.ir/v1/send/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-KEY': apiKey,
          Accept: 'application/json',
        },
        body: JSON.stringify({
          lineNumber: sender,
          messageText: message,
          mobiles: [receptor],
        }),
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await res.json().catch(() => ({}));
      const providerId=verifiedProviderMessageId(data?.data?.messageIds?.[0]);
      if(!res.ok||data?.status!==1||!providerId){
        return {ok:false,status:'failed',statusText:data?.message||`پاسخ SMS.ir شناسه پذیرش معتبر ندارد (کد ${res.status})`,
          error:data?.message||'پذیرش پیامک توسط SMS.ir قابل اثبات نیست.'};
      }
      return acceptedSmsResult('SMS.ir',providerId,Number(data?.data?.cost?data.data.cost*(cfg.estimatedCostPerPartRials||1650):estCost));
    }

    if (cfg.provider === 'farazsms') {
      const base = (cfg.baseUrl || 'https://api2.ippanel.com/api/v1').replace(/\/+$/, '');
      const checkUrl = validateExternalHttpUrl(base);
      if (!checkUrl.valid) {
        return {
          ok: false,
          status: 'failed',
          statusText: 'آدرس سرور فراز اس‌ام‌اس نامعتبر است',
          error: checkUrl.error,
        };
      }
      const res = await request(`${base}/sms/send/webservice/single`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: apiKey,
          Accept: 'application/json',
        },
        body: JSON.stringify({
          recipient: [receptor],
          sender,
          message,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await res.json().catch(() => ({}));
      const providerId=verifiedProviderMessageId(data?.data?.message_id??data?.data?.message_outbox_ids?.[0]);
      if(!res.ok||!providerId){
        return {ok:false,status:'failed',statusText:data?.errorMessage||data?.message||`پاسخ فراز اس‌ام‌اس شناسه پذیرش معتبر ندارد (کد ${res.status})`,
          error:data?.errorMessage||data?.message||'پذیرش پیامک توسط فراز اس‌ام‌اس قابل اثبات نیست.'};
      }
      return acceptedSmsResult('فراز اس‌ام‌اس',providerId,estCost);
    }

    if (cfg.provider === 'melipayamak') {
      const res = await request('https://rest.payamak-panel.com/api/SendSMS/SendSMS', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          to: receptor,
          from: sender,
          text: message,
          isFlash: false,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await res.json().catch(() => ({}));
      const providerId=verifiedProviderMessageId(data?.Value);
      if(!res.ok||data?.RetStatus!==1||!providerId){
        return {ok:false,status:'failed',statusText:data?.StrRetStatus||`پاسخ ملی‌پیامک شناسه پذیرش معتبر ندارد (کد ${res.status})`,
          error:data?.StrRetStatus||'پذیرش پیامک توسط ملی‌پیامک قابل اثبات نیست.'};
      }
      return acceptedSmsResult('ملی‌پیامک',providerId,estCost);
    }

    if (cfg.provider === 'custom_http') {
      const rawTemplate = (cfg.customSendUrlTemplate || '').trim();
      if (!rawTemplate) {
        return {
          ok: false,
          status: 'failed',
          statusText: 'آدرس وب‌سرویس سفارشی تنظیم نشده است',
          error: 'آدرس وب‌سرویس سفارشی را در تنظیمات وارد کنید.',
        };
      }

      const finalUrl = applyTemplatePlaceholders(rawTemplate, {
        to: encodeURIComponent(receptor),
        from: encodeURIComponent(sender),
        message: encodeURIComponent(message),
        apiKey: encodeURIComponent(apiKey),
        username: encodeURIComponent(username),
        password: encodeURIComponent(password),
      });

      const urlCheck = validateExternalHttpUrl(finalUrl);
      if (!urlCheck.valid) {
        return {
          ok: false,
          status: 'failed',
          statusText: 'آدرس وب‌سرویس غیرمجاز است',
          error: urlCheck.error,
        };
      }

      let headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (cfg.customHeadersJson) {
        try {
          const parsedHeaders = JSON.parse(
            applyTemplatePlaceholders(cfg.customHeadersJson, {
              apiKey,
              username,
              password,
              from: sender,
              to: receptor,
            })
          );
          headers = { ...headers, ...parsedHeaders };
        } catch {
          // ignore
        }
      }

      const method = cfg.customMethod === 'GET' ? 'GET' : 'POST';
      const bodyStr =
        method === 'POST' && cfg.customBodyTemplate
          ? applyTemplatePlaceholders(cfg.customBodyTemplate, {
              to: receptor,
              from: sender,
              message: message.replace(/"/g, '\\"'),
              apiKey,
              username,
              password,
            })
          : undefined;

      const res = await request(finalUrl, {
        method,
        headers,
        body: bodyStr,
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await res.json().catch(() => ({}));
      const providerId=verifiedProviderMessageId(data?.id??data?.messageId??data?.data?.id);
      if(!res.ok||!providerId){
        return {ok:false,status:'failed',statusText:data?.message||data?.error||`پاسخ وب‌سرویس شناسه پذیرش معتبر ندارد (کد ${res.status})`,
          error:data?.message||'پذیرش پیامک توسط وب‌سرویس سفارشی قابل اثبات نیست.'};
      }
      return acceptedSmsResult('وب‌سرویس سفارشی',providerId,estCost);
    }

    return {
      ok: false,
      status: 'failed',
      statusText: 'سرویس‌دهنده نامعتبر',
      error: 'سرویس‌دهنده نامعتبر است.',
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 'failed',
      statusText: `خطای ارتباط با درگاه پیامک: ${err?.message || 'خطای شبکه'}`,
      error: err?.message || 'خطای شبکه در ارتباط با پنل پیامکی',
    };
  }
}
