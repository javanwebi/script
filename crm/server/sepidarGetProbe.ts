export const sepidarSampleKinds = ['customers', 'invoices', 'proformas', 'products', 'prices', 'warehouses', 'stock'] as const;
type SampleKind = typeof sepidarSampleKinds[number];
type Sample = { url: string; listPath: string; identityField: string };
type Settings = { url: string; samples?: Partial<Record<SampleKind, Sample>>; apiKeyHeader?: string; tokenHeader?: string; tokenScheme?: 'raw' | 'bearer' };
type Result = { outcome: 'not_configured' | 'invalid_credentials' | 'http_rejected' | 'unexpected_response' | 'unavailable' | 'json_read' | 'sample_read' | 'sample_shape_mismatch'; httpStatus?: number; sampleCount?: number };
const safeSegment = /^(?!__proto__$|prototype$|constructor$)[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
function hasUnsafeQuery(url: URL) {
  return [...url.searchParams.keys()].some(k => /token|auth|secret|password|api[-_]?key|method/i.test(k));
}

function sampleSettings(raw: string | undefined, base: URL): Settings['samples'] | null {
  if (!raw) return undefined;
  if (raw.length > 12288) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const samples: NonNullable<Settings['samples']> = {};
    for (const [kind, val] of Object.entries(data)) {
      if (!(sepidarSampleKinds as readonly string[]).includes(kind) || !val || typeof val !== 'object') return null;
      const { path, listPath, identityField } = val as Record<string, unknown>;
      if (typeof path !== 'string' || !/^\/(?![\/\\])/.test(path) || /[\\\r\n]/.test(path) || path.length > 2048 ||
          typeof listPath !== 'string' || listPath.length > 260 ||
          (listPath !== '' && !listPath.split('.').every(s => safeSegment.test(s))) ||
          typeof identityField !== 'string' || !safeSegment.test(identityField)) return null;
      const url = new URL(path, base.origin);
      if (url.origin !== base.origin || url.hash || url.username || url.password || hasUnsafeQuery(url)) return null;
      samples[kind as SampleKind] = { url: url.href, listPath, identityField };
    }
    return samples;
  } catch { return null; }
}

function inspectSample(body: unknown, sample: Sample): Record<string, unknown>[] | undefined {
  let records = body;
  for (const key of sample.listPath ? sample.listPath.split('.') : []) {
    if (!records || typeof records !== 'object' || !Object.hasOwn(records, key)) return undefined;
    records = (records as Record<string, unknown>)[key];
  }
  if (!Array.isArray(records) || records.length > 100) return undefined;
  const ids = new Set<string>();
  for (const row of records) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || !Object.hasOwn(row, sample.identityField)) return undefined;
    const id = row[sample.identityField];
    if (!(typeof id === 'string' && id.trim().length > 0 && id.length <= 256) &&
        !(typeof id === 'number' && Number.isSafeInteger(id))) return undefined;
    const key = String(id).trim();
    if (ids.has(key)) return undefined;
    ids.add(key);
  }
  return records as Record<string, unknown>[];
}

export function configuredSepidarSamples(config: Settings | null): SampleKind[] {
  return sepidarSampleKinds.filter(kind => Boolean(config?.samples?.[kind]));
}

const headerName = /^[a-zA-Z][a-zA-Z0-9-]{0,62}$/;
const forbiddenHeaders = /^(?:host|cookie|set-cookie|content-length|content-type|connection|transfer-encoding|forwarded|x-forwarded-.*|proxy-.*|sec-.*|accept|cache-control|origin|referer|x-http-method.*|x-method-override|x-original-url|x-rewrite-url)$/i;

export function readSepidarProbeSettings(env: NodeJS.ProcessEnv = process.env): Settings | null {
  if (env.CRM_SEPIDAR_GET_TEST !== '1') return null;
  let url: URL;
  try { url = new URL(env.CRM_SEPIDAR_GET_TEST_URL ?? ''); } catch { return null; }
  // Trusted operator configuration only; never take a destination from the browser.
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) return null;
  if (hasUnsafeQuery(url)) return null;
  const apiKeyHeader = env.CRM_SEPIDAR_API_KEY_HEADER || undefined;
  const tokenHeader = env.CRM_SEPIDAR_LOGIN_TOKEN_HEADER || undefined;
  const tokenScheme = env.CRM_SEPIDAR_LOGIN_TOKEN_SCHEME;
  if (!apiKeyHeader && !tokenHeader) return null;
  if ([apiKeyHeader, tokenHeader].some(h => h && (!headerName.test(h) || forbiddenHeaders.test(h)))) return null;
  if (apiKeyHeader && tokenHeader && apiKeyHeader.toLowerCase() === tokenHeader.toLowerCase()) return null;
  if (tokenHeader ? tokenScheme !== 'raw' && tokenScheme !== 'bearer' : Boolean(tokenScheme)) return null;
  const samples = sampleSettings(env.CRM_SEPIDAR_SAMPLE_READS_JSON, url);
  if (samples === null) return null;
  return { url: url.href, samples, apiKeyHeader, tokenHeader, tokenScheme: tokenScheme as Settings['tokenScheme'] };
}

const valueIsSafe = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 2048 && /^[!-~]+$/.test(value);

export async function runSepidarGetProbe(
  config: Settings | null,
  input: unknown,
  request: typeof fetch = fetch,
  onSample?: (rows: readonly Record<string, unknown>[]) => void,
): Promise<Result> {
  if (!config) return { outcome: 'not_configured' };
  const creds = input as { apiKey?: unknown; loginToken?: unknown; dataset?: unknown } | null;
  const requested = creds?.dataset;
  const sample = typeof requested === 'string' && configuredSepidarSamples(config).includes(requested as SampleKind)
    ? config.samples![requested as SampleKind] : undefined;
  if (requested !== undefined && !sample) return { outcome: 'not_configured' };
  if ((config.apiKeyHeader && !valueIsSafe(creds?.apiKey)) ||
      (config.tokenHeader && !valueIsSafe(creds?.loginToken))) return { outcome: 'invalid_credentials' };
  const headers = new Headers({ Accept: 'application/json' });
  if (config.apiKeyHeader) headers.set(config.apiKeyHeader, creds!.apiKey as string);
  if (config.tokenHeader) {
    const token = creds!.loginToken as string;
    headers.set(config.tokenHeader, config.tokenScheme === 'bearer' ? 'Bearer ' + token : token);
  }
  try {
    const response = await request(sample?.url ?? config.url, {
      method: 'GET', headers, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(6000),
    });
    if (!response.ok || response.status === 204 || !/\bjson\b/i.test(response.headers.get('content-type') ?? '')) {
      await response.body?.cancel().catch(() => undefined);
      return { outcome: response.ok ? 'unexpected_response' : 'http_rejected', httpStatus: response.status };
    }
    const reader = response.body?.getReader();
    if (!reader) return { outcome: 'unexpected_response', httpStatus: response.status };
    let bytes = 0, samples = '';
    const decoder = new TextDecoder('utf-8', { fatal: true });
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 65536) return { outcome: 'unexpected_response', httpStatus: response.status };
        samples += decoder.decode(value, { stream: true });
      }
      const result = JSON.parse(samples + decoder.decode());
      if (sample) {
        const rows = inspectSample(result, sample);
        if (rows !== undefined) onSample?.(rows);
        return rows === undefined
          ? { outcome: 'sample_shape_mismatch', httpStatus: response.status }
          : { outcome: 'sample_read', httpStatus: response.status, sampleCount: rows.length };
      }
      return { outcome: result !== null && typeof result === 'object' ? 'json_read' : 'unexpected_response',
        httpStatus: response.status };
    } catch { return { outcome: 'unexpected_response', httpStatus: response.status }; }
    finally { await reader.cancel().catch(() => undefined); }
  } catch {
    // Don't expose the provider URL, response body, headers, or received credentials.
    return { outcome: 'unavailable' };
  }
}

export function isSepidarInLegacyAccounting(provider: unknown, baseUrl: unknown, env = process.env): boolean {
  if (typeof provider === 'string' && /سپ[یي]دار|sepidar/i.test(provider.normalize('NFKC').replace(/[\s\u200c\u200d_-]/g, ''))) return true;
  try {
    if (typeof baseUrl !== 'string' || !env.CRM_SEPIDAR_GET_TEST_URL) return false;
    return new URL(baseUrl).hostname === new URL(env.CRM_SEPIDAR_GET_TEST_URL).hostname;
  } catch { return false; }
}
