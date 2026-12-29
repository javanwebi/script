/**
 * Proven Sepidyar authentication contract:
 * POST /api/auth/Authentication/Login { username, password }
 * POST /api/v1/Party/Get { take, skip } with Authorization: Bearer <JWT>
 *
 * This client deliberately does not use API keys, legacy endpoints, or write APIs.
 */
export class SepidyarLoginError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}

export type SepidyarParty = {
  partyId: number;
  code: string | null;
  name: string;
  lastName: string;
  phone: string | null;
  address: string | null;
  zipCode: string | null;
  maximumCredit: number | null;
  isCustomer: boolean;
  partyType: string | null;
  title: string | null;
  email: string | null;
  economicCode: string | null;
  identificationCode: string | null;
  cityTitle: string | null;
  provinceTitle: string | null;
};

type Json = Record<string, unknown>;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_CUSTOMERS = 100_000;
const PAGE_SIZE = 100;

function object(value: unknown): value is Json {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function pickText(value: unknown, max = 500): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  return text && text.length <= max && !/[\x00-\x1f\x7f]/.test(text) ? text : null;
}
function tokenFrom(value: unknown, depth = 0): string | null {
  if (depth > 5 || !object(value)) return null;
  const tokenKeys = ['accessToken', 'access_token', 'token', 'jwt', 'bearerToken'];
  for (const key of tokenKeys) {
    const candidate = value[key];
    if (typeof candidate === 'string' && candidate.length >= 20 && candidate.length <= 8192) return candidate;
  }
  for (const key of ['data', 'result', 'payload', 'authentication']) {
    const found = tokenFrom(value[key], depth + 1);
    if (found) return found;
  }
  return null;
}
async function readJson(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new SepidyarLoginError(response.status === 401 || response.status === 403
      ? 'SEPIDYAR_AUTH_REJECTED' : 'SEPIDYAR_HTTP_FAILED');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, text = '';
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new SepidyarLoginError('SEPIDYAR_RESPONSE_TOO_LARGE');
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof SepidyarLoginError) throw error;
    throw new SepidyarLoginError('SEPIDYAR_RESPONSE_INVALID');
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
export function normalizeSepidyarParty(value: unknown): SepidyarParty {
  if (!object(value) || !Number.isSafeInteger(value.partyId) || typeof value.name !== 'string') {
    throw new SepidyarLoginError('SEPIDYAR_PARTY_MAPPING_INVALID');
  }
  const credit = value.maximumCredit;
  const parsedCredit = typeof credit === 'number' ? credit
    : typeof credit === 'string' && credit.trim() && Number.isFinite(Number(credit)) ? Number(credit) : null;
  return {
    partyId: value.partyId as number,
    code: pickText(value.code, 100),
    name: pickText(value.name, 200) ?? '',
    lastName: pickText(value.lastName, 200) ?? '',
    phone: pickText(value.phone, 80),
    address: pickText(value.address, 1000),
    zipCode: pickText(value.zipCode, 30),
    maximumCredit: parsedCredit !== null && Number.isFinite(parsedCredit) ? parsedCredit : null,
    isCustomer: value.isCustomer === true,
    partyType: pickText(value.type, 80),
    title: pickText(value.title, 200),
    email: pickText(value.email, 254),
    economicCode: pickText(value.economicCode, 100),
    identificationCode: pickText(value.identificationCode, 100),
    cityTitle: pickText(value.cityTitle, 120),
    provinceTitle: pickText(value.provinceTitle, 120),
  };
}
export type SepidyarClientOptions = {
  origin: string;
  username: string;
  password: string;
  request?: typeof fetch;
  /** Temporary, explicitly opt-in test mode for the single operator-verified HTTP gateway. */
  allowInsecureHttpForTesting?: boolean;
};

/** Login afresh per sync cycle; JWT is never returned, logged, or persisted. */
export async function fetchAllSepidyarCustomers(options: SepidyarClientOptions): Promise<SepidyarParty[]> {
  const { username, password } = options;
  // Temporary test exception: only the exact, operator-verified gateway may use HTTP,
  // and only when explicitly opted in by server-side configuration. Never accept arbitrary HTTP.
  const testHttpOrigin = options.origin === 'http://78.39.83.109:8585' &&
    options.allowInsecureHttpForTesting === true;
  const secureHttpsOrigin = /^https:\/\/[a-z0-9.-]+(?::443)?$/i.test(options.origin);
  if (!testHttpOrigin && !secureHttpsOrigin) {
    throw new SepidyarLoginError('SEPIDYAR_ORIGIN_NOT_ALLOWED');
  }
  if (!username || username.length > 200 || !password || password.length > 500) {
    throw new SepidyarLoginError('SEPIDYAR_CREDENTIALS_INVALID');
  }
  const request = options.request ?? fetch;
  const base = options.origin.replace(/\/$/, '');
  const login = await request(new URL('/api/auth/Authentication/Login', base), {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }), redirect: 'manual', cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  }).catch(() => { throw new SepidyarLoginError('SEPIDYAR_LOGIN_UNAVAILABLE'); });
  const loginBody = await readJson(login);
  if (!object(loginBody) || loginBody.success === false || loginBody.statusCode && Number(loginBody.statusCode) >= 400) {
    throw new SepidyarLoginError('SEPIDYAR_LOGIN_REJECTED');
  }
  const token = tokenFrom(loginBody);
  if (!token) throw new SepidyarLoginError('SEPIDYAR_LOGIN_TOKEN_MISSING');

  const byId = new Map<number, SepidyarParty>();
  for (let skip = 0; skip < MAX_CUSTOMERS; skip += PAGE_SIZE) {
    const response = await request(new URL('/api/v1/Party/Get', base), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ take: PAGE_SIZE, skip }),
      redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(20000),
    }).catch(() => { throw new SepidyarLoginError('SEPIDYAR_PARTY_READ_UNAVAILABLE'); });
    const body = await readJson(response);
    if (!object(body) || body.success === false || !object(body.data) || !Array.isArray(body.data.party)) {
      throw new SepidyarLoginError('SEPIDYAR_PARTY_RESPONSE_INVALID');
    }
    const rows = body.data.party;
    if (rows.length > PAGE_SIZE) throw new SepidyarLoginError('SEPIDYAR_PARTY_PAGE_INVALID');
    for (const raw of rows) {
      const party = normalizeSepidyarParty(raw);
      const previous = byId.get(party.partyId);
      if (previous && JSON.stringify(previous) !== JSON.stringify(party)) {
        throw new SepidyarLoginError('SEPIDYAR_PARTY_ID_CONFLICT');
      }
      byId.set(party.partyId, party);
    }
    if (rows.length < PAGE_SIZE) return [...byId.values()].filter(row => row.isCustomer)
      .sort((a, b) => a.partyId - b.partyId);
  }
  throw new SepidyarLoginError('SEPIDYAR_CUSTOMER_LIMIT_EXCEEDED');
}
