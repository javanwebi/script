import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { closeDatabase, database } from '../../server/db/connection.ts';
import {
  buildOutboxEvent,
  processOutboxBatch,
  addRealtimeClient,
  removeRealtimeClient,
  getRealtimeClientCount,
  validateClientToken,
  replayEventsAfterCursor,
  addPortalRealtimeClient,
  replayPortalEventsAfterCursor,
} from '../server/realtimeEventService.ts';

import type { DataScopeType } from '../server/db.ts';

function mockClient(id: string, auth: { userId: string | null; dataScope: DataScopeType | null; departmentId: string | null; permissions: Record<string, string[]>; isSuperAdmin: boolean }) {
  const received: string[] = [];
  const ws = {
    readyState: 1, // WebSocket.OPEN
    send: (message: string) => { received.push(message); },
  };
  addRealtimeClient(ws, auth, null);
  return { ws, received };
}

test('transactional outbox writes + delivers to authorized WebSocket clients on real PostgreSQL', async (t) => {
  const url = new URL(
    process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL ||
      process.env.CRM_WEBSITE_RECOVERY_TEST_DATABASE_URL ||
      'postgresql://invalid/invalid'
  );
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.ok(url.pathname.startsWith('/sanatpish_crm'));
  process.env.DATABASE_URL = url.toString();
  process.env.DATA_BACKEND = 'postgres';
  process.env.DATABASE_SCHEMA = 'adopted';
  process.env.DATABASE_ENV = 'test';
  process.env.DATABASE_SSL = 'disable';
  process.env.CRM_PREVIEW_MODE = '0';
  process.env.CRM_RUNTIME_BACKEND = 'postgres';

  const root = process.cwd();
  const migrationPath = path.join(root, 'crm', 'database', 'migrations', '010_crm_event_outbox_realtime.sql');
  const originalEnv = { ...process.env };

  try {
    // Migration 010 must run on real isolated PostgreSQL (idempotent).
    const migrationSql = await readFile(migrationPath, 'utf8');
    await database().query(migrationSql);

    // Two WebSocket clients with different data scopes.
    const allClient = mockClient('crm-ws-all', {
      userId: 'user-all',
      dataScope: 'all',
      departmentId: null,
      permissions: { proformas: ['view'] },
      isSuperAdmin: false,
    });
    const ownClient = mockClient('crm-ws-own', {
      userId: 'user-own',
      dataScope: 'own',
      departmentId: null,
      permissions: { proformas: ['view'] },
      isSuperAdmin: false,
    });
    const catalogClient = mockClient('crm-ws-catalog', {
      userId: 'user-catalog',
      dataScope: 'all',
      departmentId: null,
      permissions: { price_lists: ['view'] },
      isSuperAdmin: false,
    });
    const supplyClient = mockClient('crm-ws-supply', {
      userId: 'user-supply',
      dataScope: 'all',
      departmentId: null,
      permissions: { supply: ['view'] },
      isSuperAdmin: false,
    });
    const scopedContactClient = mockClient('crm-ws-contact-own', {
      userId: 'user-contact-own',
      dataScope: 'own',
      departmentId: null,
      permissions: { contacts: ['view'] },
      isSuperAdmin: false,
    });
    assert.equal(getRealtimeClientCount(), 5);

    // A business event is published through the transactional outbox
    // (descriptor built via buildOutboxEvent, inserted in same transaction
    // as business data by crmRepo.update).
    const event = buildOutboxEvent({
      eventType: 'proforma_created',
      aggregateType: 'proforma',
      aggregateId: 'pf-e2e-1',
      payload: {
        proformaId: 'pf-e2e-1',
        proformaSerial: 'PF-1001',
        status: 'inquiry_new',
        buyerName: 'مشتری تست',
        currency: 'IRR',
        source: 'website_sanatpish',
        createdAt: new Date().toISOString(),
      },
      correlationId: 'inq-e2e-1',
    });

    // The outbox row must be persisted in crm.event_outbox (simulating what
    // crmRepo.update does in the same transaction).
    await database().query(
      `INSERT INTO crm."event_outbox"(
        id, event_type, aggregate_type, aggregate_id, payload, version,
        created_at, processed_at, retry_count, correlation_id, causation_id
      ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        event.id,
        event.eventType,
        event.aggregateType,
        event.aggregateId,
        JSON.stringify(event.payload),
        event.version,
        event.createdAt,
        event.processedAt,
        event.retryCount,
        event.correlationId,
        event.causationId,
      ]
    );

    // Deliver the batch: authorized ('all' + proformas:view) client receives it;
    // 'own' scope client must not receive a proforma event it is not entitled to
    // (per-event authz: payload does not name user-own as owner/contact).
    // The isolated database may already contain pending rows from earlier
    // integration steps. Drain bounded batches until this event is processed,
    // rather than assuming it is within the first 100 rows.
    const pendingCount = await database().query(
      `SELECT count(*)::int AS total FROM crm."event_outbox" WHERE processed_at IS NULL`
    );
    const maxBatches = Math.max(2, Math.ceil(Number(pendingCount.rows[0]?.total || 0) / 100) + 2);
    for (let attempt = 0; attempt < maxBatches; attempt += 1) {
      await processOutboxBatch(database());
      const delivered = await database().query(
        `SELECT processed_at FROM crm."event_outbox" WHERE id=$1`,
        [event.id]
      );
      if (delivered.rows[0]?.processed_at) break;
    }

    assert.ok(
      allClient.received.some((m) => m.includes('"type":"proforma_created"')),
      'all-scope client with proformas:view must receive the proforma_created event'
    );
    assert.equal(
      ownClient.received.some((message) => {
        try { return JSON.parse(message).type === 'proforma_created'; } catch { return false; }
      }),
      false,
      'own-scope client must NOT receive a proforma event it is not entitled to'
    );

    // Sepidyar source events must use the same module keys as the protected
    // read routes: price_lists for catalog/reference data and supply for stock.
    await database().query(
      `INSERT INTO crm."event_outbox"(
        id,event_type,aggregate_type,aggregate_id,payload,version,
        created_at,processed_at,retry_count
      ) VALUES
        ('evt-sepidyar-catalog','sepidyar_resource_synced','price_lists','source:products',
         '{"resource":"products","rowCount":2}'::jsonb,1,now(),NULL,0),
        ('evt-sepidyar-supply','sepidyar_resource_synced','supply','source:stockSummary',
         '{"resource":"stockSummary","rowCount":4}'::jsonb,1,now(),NULL,0)`
    );
    await processOutboxBatch(database());
    assert.ok(catalogClient.received.some(message=>message.includes('evt-sepidyar-catalog')),
      'price_lists:view must receive catalog synchronization events');
    assert.ok(supplyClient.received.some(message=>message.includes('evt-sepidyar-supply')),
      'supply:view must receive inventory synchronization events');
    assert.equal(catalogClient.received.some(message=>message.includes('evt-sepidyar-supply')),false);
    assert.equal(supplyClient.received.some(message=>message.includes('evt-sepidyar-catalog')),false);
    await database().query(
      `INSERT INTO crm."event_outbox"(
        id,event_type,aggregate_type,aggregate_id,payload,version,
        created_at,processed_at,retry_count
      ) VALUES('evt-sepidyar-contact','sepidyar_resource_synced','contact','source:customers',
        '{"resource":"customers","generation":1,"rowCount":1,"readAt":"2026-12-29T00:00:00Z"}'::jsonb,
        1,now(),NULL,0)`
    );
    await processOutboxBatch(database());
    assert.ok(scopedContactClient.received.some(message=>message.includes('evt-sepidyar-contact')),
      'own-scope contacts:view may receive metadata-only invalidation without exposing source records');

    // Outbox row marked processed after delivery.
    const { rows: after } = await database().query(
      `SELECT processed_at FROM crm."event_outbox" WHERE id = $1`,
      [event.id]
    );
    assert.ok(after[0].processed_at, 'outbox row must be marked processed after delivery');

    // Replay cursor must follow (created_at, id), not lexicographic UUID order.
    // Random event IDs are not monotonic: this later event intentionally sorts
    // BEFORE the cursor ID lexically and must still be replayed after reconnect.
    await database().query(
      `INSERT INTO crm."event_outbox"(
        id, event_type, aggregate_type, aggregate_id, payload, version,
        created_at, processed_at, retry_count
      ) VALUES
        ('evt-z-cursor','proforma_updated','proforma','pf-cursor', '{"proformaId":"pf-cursor"}'::jsonb, 1, '2099-01-01T00:00:00Z', now(), 0),
        ('evt-a-later','proforma_updated','proforma','pf-later', '{"proformaId":"pf-later"}'::jsonb, 1, '2099-01-01T00:00:01Z', now(), 0)`
    );
    const replayed: string[] = [];
    const replaySocket = { readyState: 1, send: (message: string) => replayed.push(message) };
    await replayEventsAfterCursor(database(), replaySocket, {
      userId: 'user-all',
      dataScope: 'all',
      departmentId: null,
      permissions: { proformas: ['view'] },
      isSuperAdmin: false,
    }, 'evt-z-cursor');
    assert.equal(replayed.length, 1, 'replay must include later events even when their random IDs sort before the cursor');
    assert.ok(replayed[0].includes('"id":"evt-a-later"'));
    assert.ok(replayed[0].includes('"replayed":true'));

    const staffAdmin=mockClient('admin',{userId:'admin',dataScope:'all',departmentId:null,permissions:{'*':['*']},isSuperAdmin:true});
    const portalA:string[]=[];const portalB:string[]=[];
    const portalSocketA={readyState:1,send:(message:string)=>portalA.push(message)};
    const portalSocketB={readyState:1,send:(message:string)=>portalB.push(message)};
    await addPortalRealtimeClient(portalSocketA,'crm:customer-a',null);
    await addPortalRealtimeClient(portalSocketB,'crm:customer-b',null);
    await database().query(
      `INSERT INTO crm."event_outbox"(id,event_type,aggregate_type,aggregate_id,payload,version,created_at,processed_at,retry_count)
       VALUES('evt-portal-a','customer_workspace_changed','portal_customer','contact-a','{"customerKey":"crm:customer-a","privateName":"must-not-leak"}'::jsonb,1,now(),NULL,0)`
    );
    await processOutboxBatch(database());
    assert.equal(portalA.filter(message=>message.includes('customer_workspace_changed')).length,1);
    assert.equal(portalB.filter(message=>message.includes('customer_workspace_changed')).length,0);
    assert.equal(portalA.some(message=>message.includes('privateName')||message.includes('customerKey')||message.includes('contact-a')),false);
    assert.equal(staffAdmin.received.some(message=>message.includes('customer_workspace_changed')||message.includes('customerKey')),false,
      'customer-only outbox events must never be broadcast to staff, including super-admin sockets');
    await database().query(
      `INSERT INTO crm."event_outbox"(id,event_type,aggregate_type,aggregate_id,payload,version,created_at,processed_at,retry_count)
       VALUES
       ('evt-portal-cursor','noop','portal_customer','cursor-a','{"customerKey":"crm:customer-a"}'::jsonb,1,'2099-01-01T00:00:00Z',now(),0),
       ('evt-portal-cursor-b','noop','portal_customer','cursor-b','{"customerKey":"crm:customer-b"}'::jsonb,1,'2099-01-01T00:00:00Z',now(),0),
       ('evt-portal-replay-a','customer_workspace_changed','portal_customer','contact-a','{"customerKey":"crm:customer-a","privateName":"secret"}'::jsonb,1,'2099-01-02T00:00:00Z',now(),0),
       ('evt-portal-replay-b','customer_workspace_changed','portal_customer','contact-b','{"customerKey":"crm:customer-b"}'::jsonb,1,'2099-01-03T00:00:00Z',now(),0)`
    );
    const replayA:string[]=[];const replayB:string[]=[];const replayWrongCursor:string[]=[];
    const replaySocketA={readyState:1,send:(message:string)=>replayA.push(message)};
    const replaySocketB={readyState:1,send:(message:string)=>replayB.push(message)};
    const replaySocketWrong={readyState:1,send:(message:string)=>replayWrongCursor.push(message)};
    await replayPortalEventsAfterCursor(database(),replaySocketA,'crm:customer-a','evt-portal-cursor');
    await replayPortalEventsAfterCursor(database(),replaySocketB,'crm:customer-b','evt-portal-cursor-b');
    await replayPortalEventsAfterCursor(database(),replaySocketWrong,'crm:customer-b','evt-portal-cursor');
    const staffReplay:string[]=[];
    await replayEventsAfterCursor(database(),{readyState:1,send:(message:string)=>staffReplay.push(message)},
      {userId:'admin',dataScope:'all',departmentId:null,permissions:{'*':['*']},isSuperAdmin:true},'evt-portal-cursor');
    assert.equal(staffReplay.some(message=>message.includes('customerKey')||message.includes('customer_workspace_changed')||message.includes('portal_customer')),false,
      'staff may replay authorized staff events but never customer-only portal invalidations');
    assert.equal(replayA.length,1);assert.ok(replayA[0].includes('evt-portal-replay-a'));
    assert.equal(replayB.length,1);assert.ok(replayB[0].includes('evt-portal-replay-b'));
    assert.equal(replayWrongCursor.length,0);
    assert.equal(replayA[0].includes('secret')||replayA[0].includes('contact-a')||replayA[0].includes('customerKey'),false);
    removeRealtimeClient(replaySocketA);removeRealtimeClient(replaySocketB);
    removeRealtimeClient(portalSocketA);removeRealtimeClient(portalSocketB);
    removeRealtimeClient(staffAdmin.ws);

    // Dead-listener / disconnected-client cleanup.
    removeRealtimeClient(allClient.ws);
    assert.equal(getRealtimeClientCount(), 4, 'removing one client must leave the four other connected clients');
    removeRealtimeClient(ownClient.ws);
    removeRealtimeClient(catalogClient.ws);
    removeRealtimeClient(supplyClient.ws);
    removeRealtimeClient(scopedContactClient.ws);
    assert.equal(getRealtimeClientCount(), 0, 'all clients cleaned up');

    // Invalid bearer token must be rejected (validated against real CRM session store
    // via hashSessionToken + userSessions, not query strings).
    assert.equal(validateClientToken('invalid-token'), null);
    assert.equal(validateClientToken(''), null);
  } finally {
    await closeDatabase().catch(() => undefined);
    for (const k of Object.keys(process.env)) if (!(k in originalEnv)) delete process.env[k];
    Object.assign(process.env, originalEnv);
  }
});
