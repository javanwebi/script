// Real-service concurrency tests for atomic inventory reservations on isolated PostgreSQL.
// These call the production service (server/inventoryReservationService.ts) against PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { database, closeDatabase } from '../../server/db/connection.ts';
import {
  createReservation,
  InventoryReservationError,
  releaseReservation,
  listReservations,
  sellableStock,
  stockSummary,
} from '../server/inventoryReservationService.ts';

function configureIsolatedDatabase() {
  const url = new URL(process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL || 'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'reservation tests run only on local disposable PostgreSQL');
  assert.equal(url.pathname, '/sanatpish_crm');
  Object.assign(process.env, {
    DATABASE_URL: url.toString(), DATA_BACKEND: 'postgres', DATABASE_SCHEMA: 'crm',
    DATABASE_ENV: 'test', DATABASE_SSL: 'disable', CRM_RUNTIME_BACKEND: 'postgres', CRM_PREVIEW_MODE: '0',
  });
}

// Each run uses its own source binding so fixtures never mix with other data.
const binding = createHash('sha256').update('reservation-ci\0' + randomUUID()).digest('hex');

async function seedStock(sku: string, quantity: number, locationId: string | null = null) {
  const client = await database().connect();
  try {
    await client.query(
      `INSERT INTO crm.inventory_stock_ledger
         (source_binding, sku, location_id, warehouse_name, event_type, quantity_delta, quantity_after, reference_type, reference_id, reason)
       VALUES ($1,$2,$3,'WH-CI','receipt',$4,$4,'receipt',$5,'ci fixture')`,
      [binding, sku, locationId, quantity, 'ci-' + randomUUID()]
    );
  } finally {
    client.release();
  }
}

// Runs one reservation in its own transaction on its own connection.
async function reserveInTransaction(sku: string, quantity: string, code: string) {
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    const row = await createReservation(client, { binding, reservationCode: code, sku, quantity });
    await client.query('COMMIT');
    return { ok: true as const, row };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof InventoryReservationError) return { ok: false as const, code: error.code };
    throw error;
  } finally {
    client.release();
  }
}

async function cleanup() {
  const client = await database().connect();
  try {
    await client.query('DELETE FROM crm.inventory_reservations WHERE source_binding = $1', [binding]);
    await client.query('DELETE FROM crm.inventory_stock_ledger WHERE source_binding = $1', [binding]);
  } finally {
    client.release();
  }
}

configureIsolatedDatabase();

test('concurrent reservations never oversell: 25 racing requests for 10 units succeed exactly 10 times', async () => {
  const sku = 'CI-RACE-' + randomUUID().slice(0, 8);
  await seedStock(sku, 10);
  try {
    const attempts = Array.from({ length: 25 }, (_, i) => reserveInTransaction(sku, '1', `RACE-${sku}-${i}`));
    const results = await Promise.all(attempts);
    const succeeded = results.filter((r) => r.ok).length;
    const rejected = results.filter((r) => !r.ok && r.code === 'INSUFFICIENT_SELLABLE_STOCK').length;
    assert.equal(succeeded, 10, 'exactly the available quantity must be reserved');
    assert.equal(rejected, 15, 'every other request must be rejected for insufficient stock');

    const client = await database().connect();
    try {
      assert.equal(await sellableStock(client, binding, sku), '0');
    } finally {
      client.release();
    }
  } finally {
    await cleanup();
  }
});

test('duplicate reservation codes are rejected without consuming stock', async () => {
  const sku = 'CI-DUP-' + randomUUID().slice(0, 8);
  await seedStock(sku, 5);
  try {
    const code = 'DUP-' + randomUUID().slice(0, 8);
    assert.equal((await reserveInTransaction(sku, '2', code)).ok, true);
    const second = await reserveInTransaction(sku, '2', code);
    assert.deepEqual(second, { ok: false, code: 'DUPLICATE_RESERVATION_CODE' });
    const client = await database().connect();
    try {
      assert.equal(await sellableStock(client, binding, sku), '3');
    } finally {
      client.release();
    }
  } finally {
    await cleanup();
  }
});

test('decimal quantities are exact, and release restores sellable stock exactly once', async () => {
  const sku = 'CI-DEC-' + randomUUID().slice(0, 8);
  await seedStock(sku, 1.5);
  try {
    const first = await reserveInTransaction(sku, '1.2', 'DEC-' + sku);
    assert.equal(first.ok, true);
    const tooMuch = await reserveInTransaction(sku, '0.5', 'DEC2-' + sku);
    assert.deepEqual(tooMuch, { ok: false, code: 'INSUFFICIENT_SELLABLE_STOCK' });
    const fits = await reserveInTransaction(sku, '0.3', 'DEC3-' + sku);
    assert.equal(fits.ok, true, '0.3 fits exactly into 1.5 - 1.2');

    const client = await database().connect();
    try {
      await client.query('BEGIN');
      await releaseReservation(client, first.row.id, { reason: 'ci' }, binding);
      await client.query('COMMIT');
      assert.equal(await sellableStock(client, binding, sku), '1.2');
      await client.query('BEGIN');
      await assert.rejects(
        releaseReservation(client, first.row.id, { reason: 'again' }, binding),
        (error: any) => error instanceof InventoryReservationError && error.code === 'RESERVATION_NOT_ACTIVE'
      );
      await client.query('ROLLBACK');
      assert.equal(await sellableStock(client, binding, sku), '1.2', 'a second release must not restore stock again');
    } finally {
      client.release();
    }
  } finally {
    await cleanup();
  }
});

test('expired reservations stop blocking stock', async () => {
  const sku = 'CI-EXP-' + randomUUID().slice(0, 8);
  await seedStock(sku, 4);
  try {
    const client = await database().connect();
    try {
      await client.query('BEGIN');
      await createReservation(client, {
        binding, reservationCode: 'EXP-' + sku, sku, quantity: '4',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      });
      await client.query('COMMIT');
      assert.equal((await reserveInTransaction(sku, '4', 'EXP2-' + sku)).ok, true, 'expired hold must not block a new reservation');
      assert.equal(await sellableStock(client, binding, sku), '0');
      const summary = (await stockSummary(client, binding)).find((row: any) => row.sku === sku);
      assert.equal(summary?.physical, '4');
    } finally {
      client.release();
    }
  } finally {
    await cleanup();
  }
});

test('reservation ledger can be restricted to the exact visible customer dossiers', async () => {
  const sku = 'CI-SCOPE-' + randomUUID().slice(0, 8);
  await seedStock(sku, 10);
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    await createReservation(client, { binding, reservationCode: 'SCOPE-A-' + sku, sku, quantity: '1', contactId: 'contact-a' });
    await createReservation(client, { binding, reservationCode: 'SCOPE-B-' + sku, sku, quantity: '1', contactId: 'contact-b' });
    await client.query('COMMIT');
    const onlyA = await listReservations(client, binding, 200, ['contact-a']);
    const onlyB = await listReservations(client, binding, 200, ['contact-b']);
    const none = await listReservations(client, binding, 200, []);
    assert.equal(onlyA.length, 1);
    assert.equal(onlyA[0].contact_id, 'contact-a');
    assert.equal(onlyB.length, 1);
    assert.equal(onlyB[0].contact_id, 'contact-b');
    assert.deepEqual(none, []);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); await cleanup(); }
});

test('order-linked reservations cannot exceed outstanding order-line quantity', async () => {
  const sku = 'CI-ORDER-' + randomUUID().slice(0, 8);
  await seedStock(sku, 20);
  const orderId = 'ORDER-' + randomUUID().slice(0, 8);
  const reserveOrder = async (quantity: string, code: string) => {
    const client = await database().connect();
    try {
      await client.query('BEGIN');
      const row = await createReservation(client, {
        binding, reservationCode: code, sku, quantity, orderId,
        orderLineQuantity: '5', alreadySuppliedQuantity: '2',
      });
      await client.query('COMMIT');
      return { ok: true as const, row };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (error instanceof InventoryReservationError) return { ok: false as const, code: error.code };
      throw error;
    } finally { client.release(); }
  };
  try {
    assert.equal((await reserveOrder('2', 'ORD-A-' + sku)).ok, true);
    assert.deepEqual(await reserveOrder('2', 'ORD-B-' + sku), { ok: false, code: 'ORDER_LINE_QUANTITY_EXCEEDED' });
    assert.equal((await reserveOrder('1', 'ORD-C-' + sku)).ok, true);
    assert.deepEqual(await reserveOrder('0.1', 'ORD-D-' + sku), { ok: false, code: 'ORDER_LINE_QUANTITY_EXCEEDED' });
    const client = await database().connect();
    try {
      assert.equal(await sellableStock(client, binding, sku), '17');
    } finally { client.release(); }
  } finally { await cleanup(); }
});

test('decimal order-line reservation limits are compared exactly in PostgreSQL numeric', async () => {
  const sku = 'CI-ORDER-DEC-' + randomUUID().slice(0, 8);
  await seedStock(sku, 1);
  const orderId = 'ORDER-DEC-' + randomUUID().slice(0, 8);
  const reserve = async (quantity: string, code: string) => {
    const client = await database().connect();
    try {
      await client.query('BEGIN');
      const row = await createReservation(client, {
        binding, reservationCode: code, sku, quantity, orderId,
        orderLineQuantity: '0.3', alreadySuppliedQuantity: '0.1',
      });
      await client.query('COMMIT');
      return { ok: true as const, row };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (error instanceof InventoryReservationError) return { ok: false as const, code: error.code };
      throw error;
    } finally { client.release(); }
  };
  try {
    assert.equal((await reserve('0.2', 'ORD-DEC-A-' + sku)).ok, true);
    assert.deepEqual(await reserve('0.001', 'ORD-DEC-B-' + sku), { ok: false, code: 'ORDER_LINE_QUANTITY_EXCEEDED' });
  } finally { await cleanup(); }
});

test('order-linked reservation requires exact outstanding line context', async () => {
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    await assert.rejects(
      createReservation(client, { binding, reservationCode: 'ORD-NO-CONTEXT', sku: 'CI-ORDER-CTX', quantity: '1', orderId: 'ORDER-CTX' }),
      (error: any) => error instanceof InventoryReservationError && error.code === 'ORDER_LINE_CONTEXT_REQUIRED'
    );
    await client.query('ROLLBACK');
  } finally { client.release(); }
});


test('large decimal stock comparisons remain exact and never round a shortfall into an approval', async () => {
  const sku = 'CI-PRECISION-' + randomUUID().slice(0, 8);
  const client = await database().connect();
  try {
    await client.query(
      `INSERT INTO crm.inventory_stock_ledger
         (source_binding, sku, warehouse_name, event_type, quantity_delta, quantity_after, reference_type, reference_id, reason)
       VALUES ($1,$2,'WH-CI','receipt',$3::numeric,$3::numeric,'receipt',$4,'precision fixture')`,
      [binding, sku, '999999999999.998', 'precision-' + randomUUID()]
    );
    await client.query('BEGIN');
    await assert.rejects(
      createReservation(client, {
        binding, reservationCode: 'PREC-' + sku, sku, quantity: '999999999999.999',
      }),
      (error: any) => error instanceof InventoryReservationError && error.code === 'INSUFFICIENT_SELLABLE_STOCK'
    );
    await client.query('ROLLBACK');
    const summary = (await stockSummary(client, binding)).find((row: any) => row.sku === sku);
    assert.equal(summary?.physical, '999999999999.998');
    assert.equal(summary?.sellable, '999999999999.998');
  } finally {
    client.release();
    await cleanup();
  }
});

test('invalid quantities and SKUs are rejected before any write', async () => {
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    await assert.rejects(createReservation(client, { binding, reservationCode: 'BAD-1', sku: 'CI-BAD', quantity: '0' }),
      (e: any) => e.code === 'INVALID_QUANTITY');
    await assert.rejects(createReservation(client, { binding, reservationCode: 'BAD-2', sku: 'bad sku;drop', quantity: '1' }),
      (e: any) => e.code === 'INVALID_SKU');
    await assert.rejects(createReservation(client, { binding, reservationCode: 'bad code!', sku: 'CI-BAD', quantity: '1' }),
      (e: any) => e.code === 'INVALID_RESERVATION_CODE');
    await client.query('ROLLBACK');
  } finally {
    client.release();
    await closeDatabase();
  }
});

async function reserveAtLocation(sku: string, quantity: string, code: string, locationId: string | null) {
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    const row = await createReservation(client, { binding, reservationCode: code, sku, quantity, locationId });
    await client.query('COMMIT');
    return { ok: true as const, row };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof InventoryReservationError) return { ok: false as const, code: error.code };
    throw error;
  } finally {
    client.release();
  }
}

// Regression for the mixed general/location defect. A general reservation consumes stock from any
// location, so a later location-pinned request must also respect the SKU-wide total.
test('a general reservation blocks a later location-pinned reservation of the same stock', async () => {
  const sku = 'CI-MIX-' + randomUUID().slice(0, 8);
  await seedStock(sku, 10, 'LOC-A');
  try {
    assert.equal((await reserveAtLocation(sku, '10', 'MIX-GEN-' + sku, null)).ok, true, 'general reservation takes all stock');
    const pinned = await reserveAtLocation(sku, '1', 'MIX-PIN-' + sku, 'LOC-A');
    assert.deepEqual(pinned, { ok: false, code: 'INSUFFICIENT_SELLABLE_STOCK' });
  } finally {
    await cleanup();
  }
});

test('a location-pinned reservation cannot exceed its own location stock even when the SKU total has room', async () => {
  const sku = 'CI-LOC-' + randomUUID().slice(0, 8);
  await seedStock(sku, 4, 'LOC-A');
  await seedStock(sku, 6, 'LOC-B');
  try {
    // Total is 10, but LOC-A only holds 4.
    assert.deepEqual(await reserveAtLocation(sku, '5', 'LOC-OVER-' + sku, 'LOC-A'), { ok: false, code: 'INSUFFICIENT_SELLABLE_STOCK' });
    assert.equal((await reserveAtLocation(sku, '4', 'LOC-FIT-' + sku, 'LOC-A')).ok, true);
    // LOC-A is now full; the 6 units at LOC-B and no others remain.
    assert.deepEqual(await reserveAtLocation(sku, '1', 'LOC-A-AGAIN-' + sku, 'LOC-A'), { ok: false, code: 'INSUFFICIENT_SELLABLE_STOCK' });
    assert.equal((await reserveAtLocation(sku, '6', 'GEN-REST-' + sku, null)).ok, true, 'general reservation uses the remaining total');
    assert.deepEqual(await reserveAtLocation(sku, '1', 'GEN-EXTRA-' + sku, null), { ok: false, code: 'INSUFFICIENT_SELLABLE_STOCK' });
  } finally {
    await cleanup();
  }
});

test('concurrent mixed general and pinned requests never exceed total or location stock', async () => {
  const sku = 'CI-MIXRACE-' + randomUUID().slice(0, 8);
  await seedStock(sku, 4, 'LOC-A');
  await seedStock(sku, 6, 'LOC-B');
  try {
    const attempts = Array.from({ length: 30 }, (_, i) =>
      reserveAtLocation(sku, '1', `MR-${sku}-${i}`, i % 3 === 0 ? 'LOC-A' : i % 3 === 1 ? 'LOC-B' : null)
    );
    const results = await Promise.all(attempts);
    const succeeded = results.filter((r) => r.ok).length;
    assert.equal(succeeded, 10, 'total stock is 10; no request may succeed beyond it');
    const client = await database().connect();
    try {
      const pinnedA = (await client.query(
        "SELECT COALESCE(SUM(quantity_reserved),0)::text AS q FROM crm.inventory_reservations WHERE source_binding=$1 AND sku=$2 AND status='active' AND location_id='LOC-A'",
        [binding, sku])).rows[0].q;
      assert.ok(Number(pinnedA) <= 4, 'LOC-A pinned reservations must not exceed LOC-A stock');
      assert.equal(await sellableStock(client, binding, sku), '0');
    } finally {
      client.release();
    }
  } finally {
    await cleanup();
  }
});
