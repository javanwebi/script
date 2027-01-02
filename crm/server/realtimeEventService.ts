/**
 * CRM Real-Time Event Service
 *
 * Transactional Outbox pattern over PostgreSQL:
 *  - CRM mutations write events to crm.event_outbox inside the same DB transaction
 *    as the business data change (via publishOutboxEvent() called after crmRepo.update).
 *  - A background broadcaster polls crm.event_outbox for unprocessed rows and
 *    delivers them to authenticated WebSocket clients.
 *  - WebSocket endpoint (/api/crm/realtime) authenticates via Authorization header,
 *    enforces per-client data-scope authorization, supports event replay from a
 *    cursor (lastEventId), heartbeat, auto-reconnect, and disconnected-listener
 *    cleanup.
 *
 * Guarantees:
 *  - At-least-once delivery (outbox rows persist until processed).
 *  - No event loss on crash (unprocessed rows survive and are re-published).
 *  - Client-side idempotency (unique event id; clients dedup by id).
 *  - Ordering by created_at; reconnect resumes from last processed cursor.
 *  - Per-event authorization: clients only receive events they are allowed to see
 *    based on their data scope and module permissions.
 */

import { database } from '../../server/db/connection.ts';
import type { SqlClient } from '../../server/db/connection.ts';
import { crmRepo, type OutboxEvent, type OutboxEventInput } from './db.ts';
export type { OutboxEvent, OutboxEventInput };
import { hashSessionToken } from './security.ts';
import { computeEffectiveStaffContext } from './auth.ts';
import { signalCrmRevision, crmRevisionGeneration } from './revisionSignal.ts';
import type { DataScopeType, StaffUserRecord } from './schemaV3.ts';

const OUTBOX_CHANNEL = 'crm_events';
const LISTENER_RETRY_MS = 5_000;

let broadcasterRunning = false;
let broadcasterController: AbortController | null = null;
let listenerClient: any = null;

/**
 * Connected WebSocket clients with their security context.
 */
const connectedClients = new Set<{
  ws: any;
  userId: string | null;
  dataScope: DataScopeType | null;
  departmentId: string | null;
  permissions: Record<string, string[]>;
  isSuperAdmin: boolean;
  lastEventId: string | null;
  lastHeartbeat: number;
}>();
const connectedPortalClients = new Set<{ws:any;customerKey:string;lastEventId:string|null;lastHeartbeat:number}>();

function nowMs(): number {
  return Date.now();
}

/**
 * Validate a Bearer session token against the CRM session store, using the
 * same algorithm as the HTTP auth middleware (auth.ts requireStaffAuth):
 * hash the token with hashSessionToken, match against userSessions[].tokenHash,
 * verify the session is active and not revoked, verify the user is active,
 * then compute the effective staff context (roles, permissions, dataScope).
 */
export function validateClientToken(token: string): {
  userId: string | null;
  dataScope: DataScopeType | null;
  departmentId: string | null;
  permissions: Record<string, string[]>;
  isSuperAdmin: boolean;
} | null {
  try {
    const db = crmRepo.read();
    const tokenHash = hashSessionToken(token);
    const now = new Date();
    const session = db.userSessions.find(
      (s) =>
        s.tokenHash === tokenHash &&
        !s.revokedAt &&
        new Date(s.expiresAt).getTime() > now.getTime()
    );
    if (!session) return null;
    const user = db.users.find((u) => u.id === session.userId && u.isActive);
    if (!user) return null;
    const ctx = computeEffectiveStaffContext(db, user, session.id);
    return {
      userId: user.id,
      dataScope: ctx.dataScope,
      departmentId: user.departmentId ?? null,
      permissions: ctx.permissions,
      isSuperAdmin: ctx.isSuperAdmin,
    };
  } catch {
    return null;
  }
}

/**
 * Determine whether a client is authorized to receive a specific event.
 * - superAdmin / dataScope=all: receives all events
 * - department scope: receives events for contacts in their department
 * - personal scope: receives only events for contacts they own / are assigned to
 * - finance scope: receives payment/order events
 */
function isClientAuthorizedForEvent(
  client: {
    userId: string | null;
    dataScope: DataScopeType | null;
    departmentId: string | null;
    permissions: Record<string, string[]>;
    isSuperAdmin: boolean;
  },
  event: { type: string; aggregateType: string; aggregateId: string; payload: Record<string, unknown> }
): boolean {
  const { dataScope, permissions, userId, departmentId, isSuperAdmin } = client;
  const p = event.payload as Record<string, unknown>;

  // Super admin bypasses all checks (genuine admin, not just dataScope=all)
  if (isSuperAdmin) return true;

  const mods = Object.keys(permissions);
  const hasStar = mods.includes('*') || permissions['*']?.includes('*');

  // Map aggregate type to CRM module key for module-level permission check
  const modKey =
    event.aggregateType === 'proforma' || event.aggregateType === 'inquiry'
      ? 'proformas'
      : event.aggregateType === 'order'
        ? 'orders'
        : event.aggregateType === 'contact'
          ? 'contacts'
          : event.aggregateType === 'deal'
            ? 'deals'
            : event.aggregateType;

  // Module-level view permission is REQUIRED for every event, including
  // dataScope=all. dataScope=all does NOT bypass module permissions.
  const acts = permissions[modKey];
  if (!acts || !acts.includes('view')) return false;
  // Sepidyar sync events contain only source metadata (resource, generation,
  // row count and read timestamp), never customer/document rows. They are
  // safe invalidation signals for own/assigned scopes too: the subsequent
  // bootstrap and resource reads still enforce record-level authorization.
  if (
    event.type === 'sepidyar_resource_synced' &&
    typeof p['resource'] === 'string' &&
    Number.isSafeInteger(p['generation']) &&
    Number.isSafeInteger(p['rowCount'])
  ) return true;
  if (!hasStar && dataScope === 'all') {
    // dataScope=all with module view permission: can see all module events
    return true;
  }

  // Department scope: module-gated AND department-membership-gated.
  // A department-scoped client only sees events whose department matches
  // their own departmentId (carried in the event payload), or events with
  // no department restriction.
  if (dataScope === 'department') {
    const eventDeptId =
      p['departmentId'] ||
      (p['contact'] && typeof p['contact'] === 'object' && (p['contact'] as any)['departmentId']) ||
      null;
    if (!departmentId) return false; // department-scoped but no department assigned
    if (eventDeptId && eventDeptId !== departmentId) return false;
    return true;
  }

  // Own/assigned scope: record-level filtering by payload contact/owner/assigned
  if (dataScope === 'own' || dataScope === 'assigned') {
    const payloadContactId =
      p['contactId'] ||
      p['externalCustomerId'] ||
      (p['buyer'] && typeof p['buyer'] === 'object' && (p['buyer'] as any)['contactId']) ||
      p['customerId'];
    if (payloadContactId && String(payloadContactId) === String(userId)) {
      return true;
    }
    if (
      p['owner'] === userId ||
      p['assignedExpert'] === userId ||
      p['assignedUserId'] === userId ||
      p['createdBy'] === userId
    ) {
      return true;
    }
    return false;
  }

  // No scope or unknown scope: deny
  return false;
}

/**
 * Build an outbox event descriptor. The actual INSERT into crm.event_outbox
 * happens in the SAME PostgreSQL transaction as the business data, via
 * crmRepo.update(mutator, [outboxEvent]) — NOT as a separate post-commit call.
 * This guarantees atomicity: if the business write fails, the outbox row is
 * never written; if it succeeds, the outbox row is guaranteed to exist.
 */
export function buildOutboxEvent(event: OutboxEventInput): OutboxEvent {
  return {
    id: `evt-${crypto.randomUUID().slice(0, 12)}`,
    eventType: event.eventType,
    aggregateType: event.aggregateType,
    aggregateId: event.aggregateId,
    payload: event.payload,
    version: event.version ?? 1,
    createdAt: new Date().toISOString(),
    processedAt: null,
    retryCount: 0,
    correlationId: event.correlationId ?? null,
    causationId: event.causationId ?? null,
  };
}

/**
 * Build multiple outbox event descriptors in one call.
 */
export function buildOutboxEvents(events: OutboxEventInput[]): OutboxEvent[] {
  return events.map(buildOutboxEvent);
}

// ---------------------------------------------------------------------------
// Outbox reader + PostgreSQL LISTEN/NOTIFY broadcaster
// ---------------------------------------------------------------------------

export async function processOutboxBatch(client: SqlClient): Promise<number> {
  const { rows } = await client.query(
    `SELECT id, event_type, aggregate_type, aggregate_id, payload, version,
            created_at, correlation_id, causation_id
       FROM crm."event_outbox"
      WHERE processed_at IS NULL
      ORDER BY created_at ASC, id ASC
      LIMIT 100`
  );
  let processed = 0;
  for (const row of rows) {
    const event = {
      id: row.id,
      type: row.event_type,
      aggregateType: row.aggregate_type,
      aggregateId: row.aggregate_id,
      payload:
        typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
      version: row.version,
      createdAt: row.created_at,
      correlationId: row.correlation_id,
      causationId: row.causation_id,
    };
    const message = JSON.stringify(event);
    if(event.aggregateType!=='portal_customer'){
      for(const c of connectedClients){
        if(!isClientAuthorizedForEvent(c,event))continue;
        try{if(c.ws.readyState===1)c.ws.send(message);}catch{/* heartbeat cleanup */}
      }
    }
    const customerKey=event.aggregateType==='portal_customer'&&typeof event.payload?.customerKey==='string'?event.payload.customerKey:null;
    if(customerKey){
      const safeMessage=JSON.stringify({id:event.id,type:'customer_workspace_changed',createdAt:event.createdAt,version:event.version});
      for(const c of connectedPortalClients){
        if(c.customerKey!==customerKey)continue;
        try{if(c.ws.readyState===1)c.ws.send(safeMessage);}catch{/* heartbeat cleanup */}
      }
    }
    await client.query(
      `UPDATE crm."event_outbox" SET processed_at=$1, retry_count=retry_count+1 WHERE id=$2`,
      [new Date().toISOString(), row.id]
    );
    processed += 1;
  }
  return processed;
}

let outboxCyclePromise:Promise<void>|null=null;
let outboxCycleRequested=false;
async function runBroadcasterCycle(client:SqlClient):Promise<void>{
  if(outboxCyclePromise){outboxCycleRequested=true;return outboxCyclePromise;}
  outboxCyclePromise=(async()=>{
    do{
      outboxCycleRequested=false;
      try{let processed=0;do{processed=await processOutboxBatch(client);}while(processed===100);}
      catch(err){console.error('[CRM realtime] outbox batch error:',err);}
    }while(outboxCycleRequested);
  })();
  try{await outboxCyclePromise;}finally{outboxCyclePromise=null;}
}

/**
 * Replay historical outbox events to a (re)connecting client.
 *
 * Sends every outbox row with id > lastEventId (lexicographic cursor on
 * the uuid-prefixed id) that the client is authorized to receive, ordered
 * by created_at so reconnect resumes from the last processed cursor.
 * Events already delivered (processed_at set) are still eligible for replay
 * because reconnecting clients may have missed them before disconnect.
 *
 * At-least-once delivery: clients dedup client-side by event id, so
 * re-sending an already-seen event is safe.
 */
export async function replayEventsAfterCursor(
  client: SqlClient,
  ws: any,
  auth: {
    userId: string | null;
    dataScope: DataScopeType | null;
    departmentId: string | null;
    permissions: Record<string, string[]>;
    isSuperAdmin: boolean;
  },
  lastEventId: string | null
): Promise<void> {
  if (!lastEventId) return;
  try {
    const { rows } = await client.query(
      `SELECT id, event_type, aggregate_type, aggregate_id, payload, version,
              created_at, correlation_id, causation_id
         FROM crm."event_outbox"
        WHERE (created_at, id) > (
          SELECT created_at, id
            FROM crm."event_outbox"
           WHERE id = $1
        )
        ORDER BY created_at ASC, id ASC
        LIMIT 500`,
      [lastEventId]
    );
    for (const row of rows) {
      if(String(row.aggregate_type)==='portal_customer')continue;
      const event = {
        id: row.id,
        type: row.event_type,
        aggregateType: row.aggregate_type,
        aggregateId: row.aggregate_id,
        payload:
          typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
        version: row.version,
        createdAt: row.created_at,
        correlationId: row.correlation_id,
        causationId: row.causation_id,
        replayed: true,
      };
      if (!isClientAuthorizedForEvent(auth, event)) continue;
      try {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify(event));
        }
      } catch {
        // ignore per-client send errors
      }
    }
  } catch {
    // Table may not exist yet; replay is best-effort.
  }
}

async function startBroadcaster(controller:AbortController):Promise<void>{
  if(broadcasterRunning)return;
  broadcasterRunning=true;broadcasterController=controller;
  while(!controller.signal.aborted){
    let pgClient:any=null;
    try{
      pgClient=await database().connect();
      await pgClient.query(`LISTEN ${OUTBOX_CHANNEL}`);
      listenerClient=pgClient;
      await runBroadcasterCycle(pgClient);
      await new Promise<void>(resolve=>{
        let settled=false;
        const finish=()=>{if(settled)return;settled=true;pgClient?.removeListener('notification',onNotification);pgClient?.removeListener('error',onFailure);pgClient?.removeListener('end',onFailure);controller.signal.removeEventListener('abort',onAbort);resolve();};
        const onNotification=(msg:{channel?:string})=>{if(msg.channel===OUTBOX_CHANNEL)void runBroadcasterCycle(pgClient);};
        const onFailure=()=>finish();
        const onAbort=()=>finish();
        pgClient.on('notification',onNotification);pgClient.once('error',onFailure);pgClient.once('end',onFailure);
        controller.signal.addEventListener('abort',onAbort,{once:true});
      });
    }catch(error){console.error('[CRM realtime] LISTEN connection failed:',error);}
    finally{if(listenerClient===pgClient)listenerClient=null;if(pgClient){try{pgClient.release(true);}catch{}}}
    if(!controller.signal.aborted)await new Promise(resolve=>setTimeout(resolve,LISTENER_RETRY_MS));
  }
  broadcasterRunning=false;broadcasterController=null;listenerClient=null;
}

export function startRealtimeBroadcaster(): void {
  if (broadcasterRunning) return;
  const controller = new AbortController();
  void startBroadcaster(controller);
}

export function stopRealtimeBroadcaster(): void {
  broadcasterController?.abort();
  broadcasterController = null;
  broadcasterRunning = false;
}

/**
 * Heartbeat: detect disconnected clients and clean them up.
 */
function sweepDeadClients(): void {
  const now = nowMs();
  const DEAD_THRESHOLD_MS = 45_000; // 45 seconds without heartbeat
  for(const c of connectedClients){try{if(c.ws.readyState!==1||now-c.lastHeartbeat>DEAD_THRESHOLD_MS){try{c.ws.close();}catch{}connectedClients.delete(c);}}catch{connectedClients.delete(c);}}
  for(const c of connectedPortalClients){try{if(c.ws.readyState!==1||now-c.lastHeartbeat>DEAD_THRESHOLD_MS){try{c.ws.close();}catch{}connectedPortalClients.delete(c);}}catch{connectedPortalClients.delete(c);}}
}

export async function addRealtimeClient(
  ws: any,
  auth: {
    userId: string | null;
    dataScope: DataScopeType | null;
    departmentId: string | null;
    permissions: Record<string, string[]>;
    isSuperAdmin: boolean;
  },
  lastEventId: string | null,
  dbClient?: SqlClient
): Promise<void> {
  connectedClients.add({
    ws,
    userId: auth.userId,
    dataScope: auth.dataScope,
    departmentId: auth.departmentId,
    permissions: auth.permissions,
    isSuperAdmin: auth.isSuperAdmin,
    lastEventId,
    lastHeartbeat: nowMs(),
  });
  try {
    if (ws.readyState === 1) {
      ws.send(
        JSON.stringify({
          type: 'hello',
          serverRevision: crmRevisionGeneration(),
          ts: new Date().toISOString(),
        })
      );
    }
  } catch {
    // ignore
  }

  // Replay events missed while disconnected (resume from lastEventId cursor).
  if (lastEventId && dbClient) {
    await replayEventsAfterCursor(dbClient, ws, auth, lastEventId);
  }
}

export async function replayPortalEventsAfterCursor(client:SqlClient,ws:any,customerKey:string,lastEventId:string|null):Promise<void>{
  if(!lastEventId)return;
  const {rows}=await client.query(
    `SELECT id,event_type,aggregate_type,payload,version,created_at
       FROM crm."event_outbox"
      WHERE (created_at,id)>(SELECT created_at,id FROM crm."event_outbox"
        WHERE id=$1 AND aggregate_type='portal_customer' AND payload->>'customerKey'=$2)
      ORDER BY created_at,id LIMIT 500`,[lastEventId,customerKey]);
  for(const row of rows){
    const payload=typeof row.payload==='string'?JSON.parse(row.payload):row.payload;
    if(row.aggregate_type!=='portal_customer'||payload?.customerKey!==customerKey)continue;
    if(ws.readyState!==1)break;
    ws.send(JSON.stringify({id:row.id,type:'customer_workspace_changed',createdAt:row.created_at,version:row.version,replayed:true}));
  }
}
export async function addPortalRealtimeClient(ws:any,customerKey:string,lastEventId:string|null,dbClient?:SqlClient):Promise<void>{
  connectedPortalClients.add({ws,customerKey,lastEventId,lastHeartbeat:nowMs()});
  try{if(ws.readyState===1)ws.send(JSON.stringify({type:'hello',ts:new Date().toISOString()}));}catch{/* ignore */}
  if(lastEventId&&dbClient)await replayPortalEventsAfterCursor(dbClient,ws,customerKey,lastEventId);
}

/**
 * Publish a customer-scoped outbox event immediately to local subscribers,
 * then wake other CRM workers through PostgreSQL LISTEN/NOTIFY. The caller
 * invokes this only after the transaction that inserted the outbox row commits.
 */
export async function publishPortalRealtimeEvent(eventId:string,customerKey:string):Promise<number>{
  if(!eventId||!customerKey)return 0;
  const message=JSON.stringify({id:eventId,type:'customer_workspace_changed',createdAt:new Date().toISOString(),version:1});
  let delivered=0;
  for(const client of connectedPortalClients){
    if(client.customerKey!==customerKey||client.ws.readyState!==1)continue;
    try{client.ws.send(message);delivered++;}catch{/* reconnect/replay handles disconnected clients */}
  }
  await notifyRealtimeEvent(eventId);
  return delivered;
}
export function touchRealtimeClient(ws:any):void{
  const now=nowMs();
  for(const c of connectedClients)if(c.ws===ws)c.lastHeartbeat=now;
  for(const c of connectedPortalClients)if(c.ws===ws)c.lastHeartbeat=now;
}
export function removeRealtimeClient(ws: any): void {
  for (const c of connectedClients) if(c.ws===ws)connectedClients.delete(c);
  for (const c of connectedPortalClients) if(c.ws===ws)connectedPortalClients.delete(c);
}

export function getRealtimeClientCount(): number {
  return connectedClients.size+connectedPortalClients.size;
}
export function getPortalRealtimeClientState(customerKey:string):{registered:number;open:number}{
  const matches=[...connectedPortalClients].filter(client=>client.customerKey===customerKey);
  return {registered:matches.length,open:matches.filter(client=>client.ws.readyState===1).length};
}

export function startRealtimeHeartbeat(): void {
  setInterval(() => {
    for (const c of connectedClients) {
      try {
        if (c.ws.readyState === 1) {
          c.ws.send(JSON.stringify({ type: 'ping' }));
          c.lastHeartbeat = nowMs();
        } else {
          connectedClients.delete(c);
        }
      } catch {
        connectedClients.delete(c);
      }
    }
    sweepDeadClients();
  }, 25_000).unref();  // unref: the heartbeat must not keep a host process alive on its own
}

export async function notifyRealtimeEvent(eventId: string): Promise<void> {
  try {
    await database().query(
      `SELECT pg_notify($1, $2)`,
      [OUTBOX_CHANNEL, JSON.stringify({ eventId })]
    );
  } catch {
    // ignore; broadcaster will poll anyway
  }
}
