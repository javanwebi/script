// Atomic inventory reservations on PostgreSQL.
//
// Invariants:
//  - sellable(sku, location) = physical ledger sum - active, unexpired reservations, computed in SQL numeric.
//  - Every reservation runs inside the caller's transaction and takes a transaction-scoped advisory
//    lock per (source binding, sku). Two concurrent reservations for the same SKU are serialized, so
//    the check and the insert are one atomic step: stock can never be oversold.
//  - The lock is per SKU (not per location) on purpose: a location-less request checks all
//    locations, so a per-location lock would not serialize it against location-specific requests.
//  - Release/expiry use the same lock, so a release cannot interleave with a competing reservation.
//  - No JSON snapshot or in-memory copy participates. PostgreSQL is the only inventory source.

import { createHash } from 'crypto';
import type { SqlClient } from '../../server/db/connection.ts';

export const CRM_NATIVE_INVENTORY_BINDING = createHash('sha256').update('crm-native-inventory\0v1').digest('hex');

export type InventoryErrorCode =
  | 'INVALID_QUANTITY'
  | 'INVALID_SKU'
  | 'INVALID_RESERVATION_CODE'
  | 'INSUFFICIENT_SELLABLE_STOCK'
  | 'DUPLICATE_RESERVATION_CODE'
  | 'RESERVATION_NOT_FOUND'
  | 'RESERVATION_NOT_ACTIVE'
  | 'ORDER_LINE_CONTEXT_REQUIRED'
  | 'ORDER_LINE_QUANTITY_EXCEEDED';

export class InventoryReservationError extends Error {
  constructor(public readonly code: InventoryErrorCode, message: string, public readonly status: number) {
    super(message);
  }
}

export type CreateReservationInput = {
  binding?: string;
  reservationCode: string;
  sku: string;
  quantity: string | number;
  locationId?: string | null;
  orderId?: string | null;
  contactId?: string | null;
  orderLineQuantity?: string | number;
  alreadySuppliedQuantity?: string | number;
  expiresAt?: string | null;
  reservedByUserId?: string | null;
  reservedByName?: string | null;
  note?: string | null;
};

const SKU_PATTERN = /^[A-Za-z0-9._\-\/]{1,64}$/;
const CODE_PATTERN = /^[A-Za-z0-9._\-]{1,64}$/;
const QUANTITY_PATTERN = /^\d{1,12}(\.\d{1,3})?$/;

export function parsePositiveQuantity(value: string | number): string {
  const text = String(value).trim();
  if (!QUANTITY_PATTERN.test(text) || Number(text) <= 0) {
    throw new InventoryReservationError('INVALID_QUANTITY', 'مقدار رزرو باید عدد مثبت معتبر باشد.', 422);
  }
  return text;
}

export function validateSku(sku: string): string {
  if (!SKU_PATTERN.test(sku)) throw new InventoryReservationError('INVALID_SKU', 'کد کالا نامعتبر است.', 422);
  return sku;
}

// One lock per binding and SKU. hashtextextended gives a stable 64-bit key.
async function lockSku(client: SqlClient, binding: string, sku: string) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`inventory:${binding}:${sku}`]);
}

// Expires reservations past their expiry for one SKU, inside the caller's locked transaction.
async function expireStaleForSku(client: SqlClient, binding: string, sku: string) {
  await client.query(
    `UPDATE crm.inventory_reservations
        SET status = 'expired', released_at = now(), release_reason = 'expired'
      WHERE source_binding = $1 AND sku = $2 AND status = 'active'
        AND expires_at IS NOT NULL AND expires_at <= now()`,
    [binding, sku]
  );
}

// Availability for one SKU, computed in SQL numeric inside the caller's locked transaction.
//  - total:    SKU-wide physical stock minus every active unexpired reservation (pinned or general).
//  - location: for a location-pinned request, that location's physical stock minus reservations pinned to
//              it. General reservations are not counted here, because they are checked against `total`.
// A request must satisfy both. The two checks are exact: if every location keeps
// pinned <= physical and the SKU total covers all reservations, a feasible assignment of general
// reservations to locations always exists, so no mixed set of requests can oversell.
export async function availability(
  client: SqlClient,
  binding: string,
  sku: string,
  locationId?: string | null
): Promise<{ total: string; location: string | null }> {
  const result = await client.query<{ total: string; location: string | null }>(
    `SELECT
       (COALESCE((SELECT SUM(l.quantity_delta) FROM crm.inventory_stock_ledger l
                   WHERE l.source_binding = $1 AND l.sku = $2), 0)
      - COALESCE((SELECT SUM(r.quantity_reserved) FROM crm.inventory_reservations r
                   WHERE r.source_binding = $1 AND r.sku = $2 AND r.status = 'active'
                     AND (r.expires_at IS NULL OR r.expires_at > now())), 0))::text AS total,
       CASE WHEN $3::text IS NULL THEN NULL ELSE (
         COALESCE((SELECT SUM(l.quantity_delta) FROM crm.inventory_stock_ledger l
                    WHERE l.source_binding = $1 AND l.sku = $2 AND l.location_id = $3), 0)
       - COALESCE((SELECT SUM(r.quantity_reserved) FROM crm.inventory_reservations r
                    WHERE r.source_binding = $1 AND r.sku = $2 AND r.status = 'active'
                      AND r.location_id = $3
                      AND (r.expires_at IS NULL OR r.expires_at > now())), 0)
       )::text END AS location`,
    [binding, sku, locationId || null]
  );
  return { total: result.rows[0]?.total ?? '0', location: result.rows[0]?.location ?? null };
}

// Sellable quantity across all locations (kept for callers that need the SKU total).
export async function sellableStock(client: SqlClient, binding: string, sku: string): Promise<string> {
  return (await availability(client, binding, sku, null)).total;
}

export async function createReservation(client: SqlClient, input: CreateReservationInput) {
  const binding = input.binding || CRM_NATIVE_INVENTORY_BINDING;
  if (!CODE_PATTERN.test(input.reservationCode || '')) {
    throw new InventoryReservationError('INVALID_RESERVATION_CODE', 'کد رزرو نامعتبر است.', 422);
  }
  const sku = validateSku(input.sku);
  const quantity = parsePositiveQuantity(input.quantity);

  await lockSku(client, binding, sku);
  await expireStaleForSku(client, binding, sku);

  if (input.orderId) {
    if (input.orderLineQuantity === undefined || input.orderLineQuantity === null) {
      throw new InventoryReservationError('ORDER_LINE_CONTEXT_REQUIRED', 'برای رزرو متصل به سفارش، مقدار همان قلم سفارش الزامی است.', 422);
    }
    const orderLine = String(input.orderLineQuantity);
    const supplied = String(input.alreadySuppliedQuantity ?? 0);
    if (!QUANTITY_PATTERN.test(orderLine) || !/^\d{1,12}(\.\d{1,3})?$/.test(supplied)) {
      throw new InventoryReservationError('ORDER_LINE_CONTEXT_REQUIRED', 'مقدار قلم سفارش نامعتبر است.', 422);
    }
    const orderAvailability = await client.query<{ allowed: boolean }>(
      `SELECT ($5::numeric <= GREATEST(
         $3::numeric - $4::numeric - COALESCE(SUM(r.quantity_reserved),0), 0
       )) AS allowed
         FROM crm.inventory_reservations r
        WHERE r.source_binding=$1 AND r.order_id=$2 AND r.sku=$6
          AND r.status='active' AND (r.expires_at IS NULL OR r.expires_at > now())`,
      [binding, input.orderId, orderLine, supplied, quantity, sku]
    );
    if (orderAvailability.rows[0]?.allowed !== true) {
      throw new InventoryReservationError('ORDER_LINE_QUANTITY_EXCEEDED', 'تعداد رزرو از مقدار تأمین‌نشده این قلم سفارش بیشتر است.', 409);
    }
  }

  const available = await availability(client, binding, sku, input.locationId || null);
  // Keep the comparison in PostgreSQL numeric: JS Number rounds large decimal balances and can
  // approve a reservation that is fractionally larger than the true available quantity.
  const totalCheck = await client.query<{ allowed: boolean }>(
    'SELECT $1::numeric >= $2::numeric AS allowed', [available.total, quantity]
  );
  if (totalCheck.rows[0]?.allowed !== true) {
    throw new InventoryReservationError(
      'INSUFFICIENT_SELLABLE_STOCK',
      `موجودی قابل فروش کافی نیست (قابل رزرو: ${available.total}).`,
      409
    );
  }
  if (input.locationId) {
    const locationCheck = await client.query<{ allowed: boolean }>(
      'SELECT $1::numeric >= $2::numeric AS allowed', [available.location ?? '0', quantity]
    );
    if (locationCheck.rows[0]?.allowed !== true) {
    throw new InventoryReservationError(
      'INSUFFICIENT_SELLABLE_STOCK',
      `موجودی قابل فروش در محل ${input.locationId} کافی نیست (قابل رزرو: ${available.location}).`,
      409
    );
    }
  }

  const id = `rsv-${createHash('sha256').update(binding + '\0' + input.reservationCode).digest('hex').slice(0, 24)}`;
  try {
    const inserted = await client.query(
      `INSERT INTO crm.inventory_reservations (
         id, source_binding, reservation_code, order_id, contact_id, sku, location_id,
         quantity_reserved, status, reserved_by_user_id, reserved_by_name, reserved_at, expires_at, note
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::numeric,'active',$9,$10,now(),$11,$12)
       RETURNING id, reservation_code, sku, location_id, quantity_reserved::text AS quantity_reserved, status, reserved_at, expires_at`,
      [
        id, binding, input.reservationCode, input.orderId || null, input.contactId || null, sku,
        input.locationId || null, quantity, input.reservedByUserId || null, input.reservedByName || null,
        input.expiresAt || null, input.note || null,
      ]
    );
    return inserted.rows[0];
  } catch (error: any) {
    if (error?.code === '23505') {
      throw new InventoryReservationError('DUPLICATE_RESERVATION_CODE', 'این کد رزرو قبلاً ثبت شده است.', 409);
    }
    throw error;
  }
}

export async function releaseReservation(
  client: SqlClient,
  reservationId: string,
  actor: { userId?: string | null; reason?: string | null },
  binding: string = CRM_NATIVE_INVENTORY_BINDING
) {
  const found = await client.query<{ sku: string }>(
    'SELECT sku FROM crm.inventory_reservations WHERE id = $1 AND source_binding = $2',
    [reservationId, binding]
  );
  if (!found.rows[0]) throw new InventoryReservationError('RESERVATION_NOT_FOUND', 'رزرو یافت نشد.', 404);
  await lockSku(client, binding, found.rows[0].sku);

  const updated = await client.query(
    `UPDATE crm.inventory_reservations
        SET status = 'released', released_at = now(), released_by_user_id = $3, release_reason = $4
      WHERE id = $1 AND source_binding = $2 AND status = 'active'
      RETURNING id, status`,
    [reservationId, binding, actor.userId || null, actor.reason || null]
  );
  if (updated.rowCount !== 1) {
    throw new InventoryReservationError('RESERVATION_NOT_ACTIVE', 'فقط رزرو فعال قابل آزادسازی است.', 409);
  }
  return updated.rows[0];
}

export async function listReservations(
  client: SqlClient,
  binding: string = CRM_NATIVE_INVENTORY_BINDING,
  limit = 200,
  contactIds?: string[]
) {
  if (contactIds && contactIds.length === 0) return [];
  const scopeClause = contactIds ? 'AND contact_id = ANY($3::text[])' : '';
  const params = contactIds
    ? [binding, Math.min(Math.max(limit, 1), 500), contactIds]
    : [binding, Math.min(Math.max(limit, 1), 500)];
  const result = await client.query(
    `SELECT id, reservation_code, order_id, contact_id, sku, location_id,
            quantity_reserved::text AS quantity_reserved, status, reserved_by_name, reserved_at, expires_at,
            released_at, release_reason
       FROM crm.inventory_reservations
      WHERE source_binding = $1 ${scopeClause}
      ORDER BY reserved_at DESC, id
      LIMIT $2`,
    params
  );
  return result.rows;
}

export async function stockSummary(client: SqlClient, binding: string = CRM_NATIVE_INVENTORY_BINDING) {
  const result = await client.query(
    `WITH skus AS (
        SELECT DISTINCT sku FROM crm.inventory_stock_ledger WHERE source_binding = $1
        UNION
        SELECT DISTINCT sku FROM crm.inventory_reservations WHERE source_binding = $1
     )
     SELECT s.sku,
            COALESCE((SELECT SUM(l.quantity_delta) FROM crm.inventory_stock_ledger l
                       WHERE l.source_binding = $1 AND l.sku = s.sku), 0)::text AS physical,
            COALESCE((SELECT SUM(r.quantity_reserved) FROM crm.inventory_reservations r
                       WHERE r.source_binding = $1 AND r.sku = s.sku AND r.status = 'active'
                         AND (r.expires_at IS NULL OR r.expires_at > now())), 0)::text AS reserved,
            (COALESCE((SELECT SUM(l.quantity_delta) FROM crm.inventory_stock_ledger l
                        WHERE l.source_binding = $1 AND l.sku = s.sku), 0)
             - COALESCE((SELECT SUM(r.quantity_reserved) FROM crm.inventory_reservations r
                          WHERE r.source_binding = $1 AND r.sku = s.sku AND r.status = 'active'
                            AND (r.expires_at IS NULL OR r.expires_at > now())), 0))::text AS sellable
       FROM skus s
      ORDER BY s.sku`,
    [binding]
  );
  return result.rows.map((row: any) => ({
    sku: row.sku,
    physical: row.physical,
    reserved: row.reserved,
    sellable: row.sellable,
  }));
}
