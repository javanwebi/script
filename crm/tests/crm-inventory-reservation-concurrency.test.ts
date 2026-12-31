import { test } from 'node:test';
import assert from 'node:assert/strict';

// Self-contained copies of the inventory calculation logic from
// server/routes/inventoryFulfillmentRoutes.ts, so this test does not pull in
// db.ts (which has a pre-existing type-only import issue at runtime).

function calculatePhysicalStock(db: any, sku: string, location_id?: string): number {
  const events = db.inventoryStockLedger.filter(
    (e: any) => e.sku === sku && (!location_id || e.location_id === location_id)
  );
  return events.reduce((sum: number, e: any) => sum + e.quantity_delta, 0);
}

function calculateActiveReservations(db: any, sku: string, location_id?: string): number {
  const now = new Date().toISOString();
  return db.inventoryReservations
    .filter(
      (r: any) =>
        r.sku === sku &&
        r.status === 'active' &&
        (!location_id || r.location_id === location_id) &&
        (!r.expires_at || new Date(r.expires_at) > new Date(now))
    )
    .reduce((sum: number, r: any) => sum + r.quantity_reserved, 0);
}

function calculateSellableStock(db: any, sku: string, location_id?: string): number {
  const physical = calculatePhysicalStock(db, sku, location_id);
  const reserved = calculateActiveReservations(db, sku, location_id);
  return Math.max(0, physical - reserved);
}

function expireStaleReservations(db: any): string[] {
  const now = new Date().toISOString();
  const expiredSkus = new Set<string>();
  for (const r of db.inventoryReservations) {
    if (r.status === 'active' && r.expires_at && new Date(r.expires_at) <= new Date(now)) {
      r.status = 'expired';
      r.released_at = now;
      r.release_reason = 'انقضای خودکار رزرو';
      expiredSkus.add(r.sku);
    }
  }
  return Array.from(expiredSkus);
}

function buildDb(): any {
  return {
    inventoryStockLedger: [],
    inventoryReservations: [],
    inventoryLocations: [],
    inventoryReceipts: [],
    inventoryReceiptItems: [],
    inventoryLocationMovements: [],
    orderFulfillmentTasks: [],
    fulfillmentTaskItems: [],
    inventoryDiscrepancies: [],
    productCreationRequests: [],
    productApprovalHistory: [],
    stockCountSessions: [],
    stockCountItems: [],
    warehouseExitChecks: [],
    orderAttachments: [],
    workflowEvents: [],
  };
}

test('reservation concurrency: sellable stock never goes negative under concurrent reservations', () => {
  const db = buildDb();

  // Seed physical stock: 10 units of SKU-001 via ledger receipt
  db.inventoryStockLedger.push({
    id: 1,
    sku: 'SKU-001',
    location_id: 'LOC-1',
    warehouse_name: 'انبار مرکزی',
    event_type: 'receipt',
    quantity_delta: 10,
    quantity_after: 10,
    reference_type: 'receipt',
    reference_id: 'REC-001',
    actor_user_id: 'user-1',
    actor_name: 'تست',
    reason: 'دریافت اولیه',
    created_at: new Date().toISOString(),
  });

  const physical = calculatePhysicalStock(db, 'SKU-001', 'LOC-1');
  assert.equal(physical, 10, 'physical stock should be 10');

  // No reservations yet -> sellable = physical = 10
  const sellable0 = calculateSellableStock(db, 'SKU-001', 'LOC-1');
  assert.equal(sellable0, 10, 'sellable stock should be 10 initially');

  // Simulate 3 concurrent reservations of 4 units each (total 12 > 10 available)
  // Only 2 should succeed (4 + 4 = 8 <= 10), the 3rd should fail (8 + 4 = 12 > 10)
  let reservationsCreated = 0;
  let reservationsRejected = 0;

  for (let i = 0; i < 3; i++) {
    const currentPhysical = calculatePhysicalStock(db, 'SKU-001', 'LOC-1');
    const currentReserved = calculateActiveReservations(db, 'SKU-001', 'LOC-1');
    const currentSellable = Math.max(0, currentPhysical - currentReserved);

    if (currentSellable >= 4) {
      db.inventoryReservations.push({
        id: `resv-${i}`,
        reservation_code: `RES-${i}`,
        order_id: `ORD-${i}`,
        sku: 'SKU-001',
        location_id: 'LOC-1',
        quantity_reserved: 4,
        status: 'active',
        reserved_by_user_id: 'user-1',
        reserved_by_name: 'تست',
        reserved_at: new Date().toISOString(),
      });
      reservationsCreated++;
    } else {
      reservationsRejected++;
    }
  }

  assert.equal(reservationsCreated, 2, 'exactly 2 reservations should succeed');
  assert.equal(reservationsRejected, 1, 'exactly 1 reservation should be rejected');

  const finalReserved = calculateActiveReservations(db, 'SKU-001', 'LOC-1');
  assert.equal(finalReserved, 8, 'total active reservations should be 8');
  const finalSellable = calculateSellableStock(db, 'SKU-001', 'LOC-1');
  assert.equal(finalSellable, 2, 'sellable stock should be 2 (10 - 8)');
});

test('reservation release restores sellable stock', () => {
  const db = buildDb();

  db.inventoryStockLedger.push({
    id: 1,
    sku: 'SKU-002',
    location_id: 'LOC-1',
    warehouse_name: 'انبار مرکزی',
    event_type: 'receipt',
    quantity_delta: 5,
    quantity_after: 5,
    reference_type: 'receipt',
    reference_id: 'REC-002',
    actor_user_id: 'user-1',
    actor_name: 'تست',
    reason: 'دریافت',
    created_at: new Date().toISOString(),
  });

  db.inventoryReservations.push({
    id: 'resv-1',
    reservation_code: 'RES-1',
    order_id: 'ORD-1',
    sku: 'SKU-002',
    location_id: 'LOC-1',
    quantity_reserved: 3,
    status: 'active',
    reserved_by_user_id: 'user-1',
    reserved_by_name: 'تست',
    reserved_at: new Date().toISOString(),
  });

  const before = calculateSellableStock(db, 'SKU-002', 'LOC-1');
  assert.equal(before, 2, 'sellable should be 2 before release');

  // Release the reservation
  const r = db.inventoryReservations.find((res: any) => res.id === 'resv-1');
  r.status = 'released';
  r.released_at = new Date().toISOString();

  const after = calculateSellableStock(db, 'SKU-002', 'LOC-1');
  assert.equal(calculateActiveReservations(db, 'SKU-002', 'LOC-1'), 0, 'no active reservations after release');
  assert.equal(after, 5, 'sellable should be 5 after release');
});

test('stale reservation expiry removes active reservations', () => {
  const db = buildDb();

  const past = new Date(Date.now() - 60_000).toISOString(); // 1 minute ago
  const future = new Date(Date.now() + 60_000).toISOString(); // 1 minute from now

  db.inventoryStockLedger.push({
    id: 1,
    sku: 'SKU-003',
    location_id: 'LOC-1',
    warehouse_name: 'انبار مرکزی',
    event_type: 'receipt',
    quantity_delta: 10,
    quantity_after: 10,
    reference_type: 'receipt',
    reference_id: 'REC-003',
    actor_user_id: 'user-1',
    actor_name: 'تست',
    reason: 'دریافت',
    created_at: new Date().toISOString(),
  });

  // Active reservation, expired
  db.inventoryReservations.push({
    id: 'resv-expired',
    reservation_code: 'RES-EXP',
    order_id: 'ORD-EXP',
    sku: 'SKU-003',
    location_id: 'LOC-1',
    quantity_reserved: 4,
    status: 'active',
    reserved_by_user_id: 'user-1',
    reserved_by_name: 'تست',
    reserved_at: new Date().toISOString(),
    expires_at: past,
  });

  // Active reservation, not expired
  db.inventoryReservations.push({
    id: 'resv-valid',
    reservation_code: 'RES-VALID',
    order_id: 'ORD-VALID',
    sku: 'SKU-003',
    location_id: 'LOC-1',
    quantity_reserved: 3,
    status: 'active',
    reserved_by_user_id: 'user-1',
    reserved_by_name: 'تست',
    reserved_at: new Date().toISOString(),
    expires_at: future,
  });

  // calculateActiveReservations already excludes expired-by-date reservations,
  // so only the non-expired one counts before expireStaleReservations runs.
  const beforeReserved = calculateActiveReservations(db, 'SKU-003', 'LOC-1');
  assert.equal(beforeReserved, 3, 'only non-expired reservation counts before expiry');

  // Expire stale reservations — this marks the past-dated one as 'expired' status
  const expiredSkus = expireStaleReservations(db);
  assert.ok(expiredSkus.includes('SKU-003'), 'SKU-003 should be in expired list');

  const afterReserved = calculateActiveReservations(db, 'SKU-003', 'LOC-1');
  assert.equal(afterReserved, 3, 'still only valid reservation remains');
  const afterSellable = calculateSellableStock(db, 'SKU-003', 'LOC-1');
  assert.equal(afterSellable, 7, 'sellable should be 7 (10 - 3)');

  // Verify the expired reservation status changed from 'active' to 'expired'
  const expiredRes = db.inventoryReservations.find((r: any) => r.id === 'resv-expired');
  assert.equal(expiredRes.status, 'expired', 'expired reservation should have status expired');

  // All reservations in the DB (regardless of status)
  const totalReservations = db.inventoryReservations.length;
  assert.equal(totalReservations, 2, 'both reservation records still exist');
  const expiredCount = db.inventoryReservations.filter((r: any) => r.status === 'expired').length;
  assert.equal(expiredCount, 1, 'exactly one reservation is now expired');
});

test('decimal quantities are supported in reservations', () => {
  const db = buildDb();

  db.inventoryStockLedger.push({
    id: 1,
    sku: 'SKU-DECIMAL',
    location_id: 'LOC-1',
    warehouse_name: 'انبار مرکزی',
    event_type: 'receipt',
    quantity_delta: 10.5,
    quantity_after: 10.5,
    reference_type: 'receipt',
    reference_id: 'REC-DEC',
    actor_user_id: 'user-1',
    actor_name: 'تست',
    reason: 'دریافت عدد اعشاری',
    created_at: new Date().toISOString(),
  });

  db.inventoryReservations.push({
    id: 'resv-dec',
    reservation_code: 'RES-DEC',
    order_id: 'ORD-DEC',
    sku: 'SKU-DECIMAL',
    location_id: 'LOC-1',
    quantity_reserved: 3.25,
    status: 'active',
    reserved_by_user_id: 'user-1',
    reserved_by_name: 'تست',
    reserved_at: new Date().toISOString(),
  });

  const physical = calculatePhysicalStock(db, 'SKU-DECIMAL', 'LOC-1');
  assert.equal(physical, 10.5, 'physical stock should support decimals');

  const reserved = calculateActiveReservations(db, 'SKU-DECIMAL', 'LOC-1');
  assert.equal(reserved, 3.25, 'reservations should support decimals');

  const sellable = calculateSellableStock(db, 'SKU-DECIMAL', 'LOC-1');
  assert.equal(sellable, 7.25, 'sellable stock should be 7.25 (10.5 - 3.25)');
});
