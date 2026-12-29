import { database } from '../../server/db/connection.ts';
type Query = (sql: string, values: [string, string, number]) => Promise<{rows: Record<string, unknown>[]}>;

const WEBSITE_SOURCE = 'sanatpish.com';
const PAGE_SIZE = 200;
const RECENT_SIZE = 30;
const CURSOR_PREFIX = 'site-pg-v1:';

export function usesAdoptedWebsiteInquirySource(env: NodeJS.ProcessEnv = process.env) {
  return env.CRM_RUNTIME_BACKEND === 'postgres' &&
    env.DATA_BACKEND === 'postgres' &&
    env.DATABASE_SCHEMA === 'adopted' &&
    Boolean(env.DATABASE_ENV) &&
    env.CRM_PREVIEW_MODE !== '1';
}

/** The shared adopted PostgreSQL store (public.price_inquiries) is reachable.
 * Website inquiries can be imported from it without Sepidar/OAuth credentials
 * or the legacy remote inquiry sync. Directory and orders sync still require
 * credentials, but a website request already committed to the shared database
 * must reach the CRM even when the site API key or OAuth token is missing. */
export function sharedWebsiteInquiryStoreAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DATABASE_SCHEMA === 'adopted' && Boolean(env.DATABASE_URL);
}

/** A shared local request is business intake, not the optional legacy HTTP
 * sync. Pausing the remote directory/transport must never strand a request
 * that the website has already committed. */
export function websitePollMode(shared: boolean, inquiryOnly: boolean, state: { pollingEnabled?: boolean; isPaused?: boolean } | undefined, hasCredentials: boolean): 'inquiry-only' | 'full' | 'skip' {
  const remoteEnabled = state?.pollingEnabled === true && state.isPaused !== true && hasCredentials;
  if (shared) return inquiryOnly || !remoteEnabled ? 'inquiry-only' : 'full';
  return remoteEnabled ? 'full' : 'skip';
}

export async function readAdoptedWebsiteInquiries(query: Query, cursor?: string) {
  // Rotate through bounded pages and revisit the newest rows on every cycle.
  // This catches newly created requests immediately and later revisions to older rows.
  const after = cursor?.startsWith(CURSOR_PREFIX) ? cursor.slice(CURSOR_PREFIX.length) : '';
  const projection = `select id, status::text as status,
         raw_payload->>'customerId' as "customerId",
         raw_payload->>'inquiryNumber' as "inquiryNumber",
         customer_name as "customerName", company_name as "companyName", phone,
         product_code as "productCode", product_name as "productName",
         quantity as "requestedQty", unit,
         coalesce(raw_payload->>'createdAt', created_at::text) as "createdAt",
         raw_payload->'items' as items, raw_payload->>'notes' as notes,
         raw_payload->>'customerDecision' as "customerDecision",
         raw_payload->>'customerDecisionAt' as "customerDecisionAt",
         raw_payload->'revision' as revision,
         raw_payload->'sepidarDocument' as "sepidarDocument"
       from public.price_inquiries
       where raw_payload->>'source' = $1
         and raw_payload->>'id' = id
         and nullif(btrim(raw_payload->>'customerId'), '') is not null
         and id > $2`;
  const [{rows}, {rows: recent}] = await Promise.all([
    query(projection + ' order by id limit $3', [WEBSITE_SOURCE, after, PAGE_SIZE]),
    query(projection + ' order by created_at desc, id desc limit $3', [WEBSITE_SOURCE, '', RECENT_SIZE]),
  ]);
  const lastId = rows.at(-1)?.id;
  if (rows.length && (typeof lastId !== 'string' || lastId === after)) {
    throw new Error('WEBSITE_INQUIRY_CURSOR_INVALID');
  }
  const byId = new Map<unknown, Record<string, unknown>>(
    [...recent, ...rows].map(row => [row.id, {...row, inquiryNumber: row.id}])
  );
  return {
    inquiries: [...byId.values()],
    sweepCount: rows.length,
    nextCursor: rows.length === PAGE_SIZE ? CURSOR_PREFIX + lastId : CURSOR_PREFIX,
  };
}


let listenerStarted = false;
let listenerConnecting = false;
let listenerClient: any = null;
let listenerRetry: NodeJS.Timeout | null = null;

/** Wake the CRM immediately after the website commits an inquiry namespace change.
 * The durable 15-second sweep remains the recovery path if LISTEN is disconnected.
 */
export function startAdoptedWebsiteInquiryListener(onChange: () => void) {
  if (!usesAdoptedWebsiteInquirySource() || listenerStarted) return;
  listenerStarted = true;

  const scheduleReconnect = () => {
    if (listenerRetry) clearTimeout(listenerRetry);
    listenerRetry = setTimeout(() => {
      listenerRetry = null;
      void connect();
    }, 5_000);
    listenerRetry.unref();
  };

  const connect = async () => {
    if (listenerConnecting || listenerClient) return;
    listenerConnecting = true;
    let client: any;
    try {
      client = await database().connect();
      await client.query('LISTEN sanatpish_portal_changes');
      listenerClient = client;
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        if (listenerClient === client) listenerClient = null;
        try { client.release(true); } catch {}
        scheduleReconnect();
      };
      client.on('notification', (message: {channel?: string; payload?: string}) => {
        if (message.channel !== 'sanatpish_portal_changes') return;
        try {
          const payload = JSON.parse(message.payload || '{}');
          if (payload.namespace !== 'atlas_admin_inquiries_v1') return;
        } catch {
          return;
        }
        try { onChange(); } catch {}
      });
      client.on('error', release);
      client.on('end', release);
    } catch {
      if (client) {
        try { client.release(true); } catch {}
      }
      scheduleReconnect();
    } finally {
      listenerConnecting = false;
    }
  };

  void connect();
}
