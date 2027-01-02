import type { SqlClient } from '../../server/db/connection.ts';
import { CRM_NATIVE_INVENTORY_BINDING } from './inventoryReservationService.ts';
import { readOfficialInventory } from './officialQuotationStock.ts';

const SCALE = 1_000_000n;
function decimal(value: unknown): bigint | null {
  const match = String(value ?? '').match(/^(-?)(\d{1,16})(?:\.(\d{1,6}))?$/);
  if (!match) return null;
  const amount = BigInt(match[2]) * SCALE + BigInt((match[3] || '').padEnd(6, '0'));
  return match[1] === '-' ? -amount : amount;
}
function format(value: bigint): string {
  const negative = value < 0n ? '-' : '';
  const absolute = negative ? -value : value;
  return negative + String(absolute / SCALE) +
    (absolute % SCALE ? '.' + String(absolute % SCALE).padStart(6, '0').replace(/0+$/, '') : '');
}
const key = (...parts: unknown[]) => JSON.stringify(parts.map(value => String(value ?? '')));

/**
 * Read-only reconciliation. Official stock and native warehouse ledger are deliberately
 * separate sources. A cross-source match is emitted only for exact SKU/warehouse/unit identity.
 * Shipment dispatch and POD records have no source warehouse ID in the current schema, so
 * they are reported at SKU scope and never allocated to a warehouse by inference.
 */
export async function readInventoryReconciliation(client: SqlClient, binding: string) {
  const config = await client.query(`
    SELECT c.generation::text AS generation, c.state,
           s.last_success_at, s.state AS stock_state, s.generation::text AS stock_generation
      FROM crm.sepidyar_v1_sync_config c
      LEFT JOIN crm.sepidyar_v1_sync_resource_state s
        ON s.source_binding=c.source_binding AND s.resource='stockSummary' AND s.generation=c.generation
     WHERE c.id=1 AND c.enabled=true AND c.source_binding=$1
  `, [binding]);
  const source = config.rows[0] || null;
  const official = await readOfficialInventory(client, binding);
  const [ledger, reservations, movements, units] = await Promise.all([
    client.query(`
      SELECT l.sku,l.warehouse_name,l.location_id,
             COALESCE(SUM(l.quantity_delta),0)::text AS physical_internal,
             MAX(l.created_at) AS last_movement_at,
             COUNT(*)::int AS ledger_events
        FROM crm.inventory_stock_ledger l
       WHERE l.source_binding=$1
       GROUP BY l.sku,l.warehouse_name,l.location_id
       ORDER BY l.sku,l.warehouse_name,l.location_id
    `, [CRM_NATIVE_INVENTORY_BINDING]),
    client.query(`
      SELECT r.sku,r.location_id,
             COALESCE(loc.warehouse_name,'') AS warehouse_name,
             COALESCE(SUM(r.quantity_reserved) FILTER (WHERE COALESCE(r.note,'') NOT LIKE 'quarantine:%'),0)::text AS active_reserved,
             COALESCE(SUM(r.quantity_reserved) FILTER (WHERE COALESCE(r.note,'') LIKE 'quarantine:%'),0)::text AS quarantine,
             COUNT(*) FILTER (WHERE r.status='active' AND (r.expires_at IS NULL OR r.expires_at>now()))::int AS active_rows
        FROM crm.inventory_reservations r
        LEFT JOIN crm.inventory_locations loc ON loc.id=r.location_id AND loc.source_binding=r.source_binding
       WHERE r.source_binding=$1 AND r.status='active' AND (r.expires_at IS NULL OR r.expires_at>now())
       GROUP BY r.sku,r.location_id,loc.warehouse_name
    `, [CRM_NATIVE_INVENTORY_BINDING]),
    client.query(`
      SELECT l.sku,
        COALESCE(-SUM(l.quantity_delta) FILTER (WHERE l.event_type='ship' AND l.reference_type='shipment'),0)::text AS dispatched,
        COALESCE(SUM((l.note::jsonb->>'deliveredQuantity')::numeric) FILTER
          (WHERE l.event_type='count' AND l.reference_type='shipment_delivery'),0)::text AS delivered,
        COALESCE(SUM(l.quantity_delta) FILTER
          (WHERE l.event_type='return' AND l.reference_type='customer_return'),0)::text AS customer_returns,
        COALESCE(SUM(l.quantity_delta) FILTER
          (WHERE l.event_type='return' AND l.reference_type='supplier_return'),0)::text AS supplier_returns,
        MAX(l.created_at) FILTER (WHERE l.event_type='ship') AS last_dispatch_at,
        MAX(l.created_at) FILTER (WHERE l.event_type='count' AND l.reference_type='shipment_delivery') AS last_delivery_at
      FROM crm.inventory_stock_ledger l
      WHERE l.source_binding=$1
      GROUP BY l.sku
    `, [CRM_NATIVE_INVENTORY_BINDING]),
    client.query(`
      SELECT code,MIN(unit_title) AS unit_title,MIN(generation)::text AS generation,MAX(read_at) AS read_at
        FROM crm.sepidyar_v1_products
       WHERE source_binding=$1 AND generation=(SELECT generation FROM crm.sepidyar_v1_sync_config WHERE id=1 AND source_binding=$1)
       GROUP BY code HAVING COUNT(*)=1
    `, [binding]),
  ]);

  const reservationByLocation = new Map<string, {reserved: bigint; quarantine: bigint; activeRows: number}>();
  const unallocatedBySku = new Map<string, {reserved: bigint; quarantine: bigint}>();
  for (const row of reservations.rows) {
    const reserved = decimal(row.active_reserved) ?? 0n;
    const quarantine = decimal(row.quarantine) ?? 0n;
    const sku = String(row.sku);
    if (!row.location_id) {
      const current = unallocatedBySku.get(sku) || {reserved: 0n, quarantine: 0n};
      current.reserved += reserved; current.quarantine += quarantine; unallocatedBySku.set(sku, current);
    } else {
      const k = key(sku, row.location_id);
      const current = reservationByLocation.get(k) || {reserved: 0n, quarantine: 0n, activeRows: 0};
      current.reserved += reserved; current.quarantine += quarantine; current.activeRows += Number(row.active_rows || 0);
      reservationByLocation.set(k, current);
    }
  }
  const unitBySku = new Map(units.rows.map((row: any) => [String(row.code), row]));
  const internalRows = ledger.rows.map((row: any) => {
    const sku = String(row.sku), locationId = row.location_id ? String(row.location_id) : null;
    const reservation = locationId ? reservationByLocation.get(key(sku, locationId)) : undefined;
    const unallocated = unallocatedBySku.get(sku) || {reserved: 0n, quarantine: 0n};
    const physical = decimal(row.physical_internal);
    const reserved = reservation?.reserved ?? 0n;
    const quarantine = reservation?.quarantine ?? 0n;
    const isMovementBucket = ['خروج فیزیکی مرسوله','شاهد تحویل مشتری','قرنطینه مرجوعی مشتری'].includes(String(row.warehouse_name));
    const hasUnallocated = unallocated.reserved > 0n || unallocated.quarantine > 0n;
    const product = unitBySku.get(sku);
    const sellable = physical !== null && Boolean(product?.unit_title) && locationId !== null && !isMovementBucket && !hasUnallocated && physical >= reserved + quarantine
      ? format(physical - reserved - quarantine) : null;
    return {
      sku, warehouse: String(row.warehouse_name), locationId,
      unit: product?.unit_title || null,
      unitGeneration: product?.generation || null,
      physicalInternal: physical === null ? null : format(physical),
      activeReserved: format(reserved), quarantine: format(quarantine), sellable,
      sellableStatus: sellable === null ? 'unallocated_or_unverified' : 'verified_ledger_only',
      unallocatedReservedForSku: format(unallocated.reserved),
      unallocatedQuarantineForSku: format(unallocated.quarantine),
      lastMovementAt: row.last_movement_at, ledgerEvents: Number(row.ledger_events),
      warehouseAttribution: isMovementBucket ? 'movement_bucket_not_storage' : locationId ? 'location_bound' : 'warehouse_name_only',
    };
  });

  const officialMultiplicity = new Map<string, number>();
  for (const row of official.rows) {
    const identity = key(row.code, row.warehouse, row.unit);
    officialMultiplicity.set(identity, (officialMultiplicity.get(identity) || 0) + 1);
  }
  const officialRows = official.rows.map((row: any) => {
    const identity = key(row.code, row.warehouse, row.unit);
    const sourceKeys = officialMultiplicity.get(identity) || 0;
    const exact = sourceKeys === 1 ? internalRows.filter((internal: any) =>
      internal.sku === row.code && internal.warehouse === row.warehouse &&
      Boolean(internal.unit) && internal.unit.trim() === row.unit.trim() &&
      internal.warehouseAttribution === 'location_bound'
    ) : [];
    const physical = decimal(row.physical);
    const reserved = decimal(row.reserved);
    const remaining = row.remaining === null ? null : decimal(row.remaining);
    const sourceFresh = official.fresh === true && String(source?.stock_generation || '') === String(source?.generation || '');
    const internalPhysical = exact.length === 1 ? exact[0].physicalInternal : null;
    const internalSellable = exact.length === 1 ? exact[0].sellable : null;
    return {
      ...row,
      sourceGeneration: source?.generation ?? null,
      sourceLastSuccessAt: source?.last_success_at ?? null,
      sourceFresh,
      officialPhysical: physical === null ? null : format(physical),
      officialReservedAndCommitments: reserved === null ? null : format(reserved),
      officialSellable: !sourceFresh || remaining === null ? null : format(remaining),
      internalPhysicalMatched: internalPhysical,
      internalSellableMatched: internalSellable,
      internalMatch: sourceKeys > 1 ? 'ambiguous_multiple_official_keys' : exact.length === 1 ? 'exact_sku_warehouse_unit' : exact.length > 1 ? 'ambiguous_multiple_internal_locations' : 'no_exact_match',
    };
  });

  const skuTotals = movements.rows.map((row: any) => ({
    sku: String(row.sku),
    actualDispatchedSkuTotal: row.dispatched,
    documentedDeliveredSkuTotal: row.delivered,
    customerReturnsReceivedSkuTotal: row.customer_returns,
    supplierReturnsSkuTotal: row.supplier_returns,
    activeReservedWithoutWarehouse: format(unallocatedBySku.get(String(row.sku))?.reserved || 0n),
    quarantineWithoutWarehouse: format(unallocatedBySku.get(String(row.sku))?.quarantine || 0n),
    dispatchWarehouseAttribution: 'not_available_in_current_shipment_ledger',
    deliveryWarehouseAttribution: 'not_available_in_current_delivery_evidence',
    lastDispatchAt: row.last_dispatch_at,
    lastDeliveryAt: row.last_delivery_at,
  }));

  return {
    generatedAt: new Date().toISOString(),
    official: {
      configured: Boolean(source),
      generation: source?.generation ?? null,
      resourceState: source?.stock_state ?? null,
      lastSuccessAt: source?.last_success_at ?? null,
      readAt: official.readAt,
      fresh: official.fresh === true && String(source?.stock_generation || '') === String(source?.generation || ''),
      rows: officialRows,
    },
    internal: {binding: CRM_NATIVE_INVENTORY_BINDING, rows: internalRows},
    skuMovements: skuTotals,
    attributionLimitations: [
      'خروج فیزیکی و مدرک تحویل در Schema فعلی به انبار مبدأ متصل نیستند؛ فقط در سطح SKU گزارش می‌شوند.',
      'رزرو بدون location_id به انبار خاصی نسبت داده نمی‌شود و موجودی قابل فروش همان انبار را نامشخص می‌کند.',
      'تطبیق دو منبع فقط با SKU، نام دقیق انبار و واحد یکسان انجام می‌شود؛ تطبیق مبهم به‌صورت نامشخص می‌ماند.',
    ],
  };
}
