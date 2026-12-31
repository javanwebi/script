import { Router } from 'express';
import { transaction, databaseEnabled } from '../../../server/db/connection.ts';
import { hasStaffPermission, requireStaffAuth } from '../auth.ts';
import {
  createReservation,
  InventoryReservationError,
  listReservations,
  releaseReservation,
  stockSummary,
} from '../inventoryReservationService.ts';

// Production API for atomic reservations. PostgreSQL is the only inventory source: when the
// database is not enabled the endpoints fail closed (503) instead of falling back to JSON.
function requireDatabase(res: any): boolean {
  if (databaseEnabled()) return true;
  res.status(503).json({ ok: false, code: 'INVENTORY_DATABASE_REQUIRED', error: 'سرویس موجودی به پایگاه داده PostgreSQL نیاز دارد.' });
  return false;
}

function sendError(res: any, error: unknown) {
  if (error instanceof InventoryReservationError) {
    return res.status(error.status).json({ ok: false, code: error.code, error: error.message });
  }
  // Internal details are logged server-side only; the client receives a generic code.
  console.error('[inventory] reservation request failed', (error as Error)?.message);
  return res.status(500).json({ ok: false, code: 'INVENTORY_INTERNAL_ERROR', error: 'خطای داخلی سرویس موجودی.' });
}

export function createInventoryReservationRouter() {
  const router = Router();

  router.get('/api/crm/inventory/reservations', requireStaffAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!requireDatabase(res)) return;
    try {
      const data = await transaction((client) => listReservations(client));
      res.json({ ok: true, data });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get('/api/crm/inventory/stock-summary', requireStaffAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!requireDatabase(res)) return;
    try {
      const data = await transaction((client) => stockSummary(client));
      res.json({ ok: true, data });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/api/crm/inventory/reservations', requireStaffAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!requireDatabase(res)) return;
    const body = req.body || {};
    // The client may only request an active reservation; other states are workflow transitions.
    if (body.status !== undefined && body.status !== 'active') {
      return res.status(400).json({ ok: false, code: 'INVALID_STATUS_TRANSITION', error: 'وضعیت اولیه رزرو فقط فعال است.' });
    }
    const ctx = req.staffAuth!;
    try {
      const row = await transaction((client) =>
        createReservation(client, {
          reservationCode: String(body.reservation_code || ''),
          sku: String(body.sku || ''),
          quantity: body.quantity_reserved,
          locationId: body.location_id || null,
          orderId: body.order_id || null,
          contactId: body.contact_id || null,
          expiresAt: body.expires_at || null,
          reservedByUserId: ctx.user.id,
          reservedByName: ctx.user.fullName,
          note: typeof body.note === 'string' ? body.note.slice(0, 500) : null,
        })
      );
      res.status(201).json({ ok: true, data: row });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch('/api/crm/inventory/reservations/:id', requireStaffAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!requireDatabase(res)) return;
    const body = req.body || {};
    // Only release is a supported transition here. Fulfilment is owned by the fulfilment workflow.
    if (body.status !== 'released') {
      return res.status(400).json({ ok: false, code: 'INVALID_STATUS_TRANSITION', error: 'تنها تغییر مجاز، آزادسازی رزرو است.' });
    }
    const ctx = req.staffAuth!;
    if (!(ctx.isSuperAdmin || hasStaffPermission(ctx, 'orders', 'edit'))) {
      return res.status(403).json({ ok: false, code: 'INVENTORY_PERMISSION_REQUIRED' });
    }
    try {
      const row = await transaction((client) =>
        releaseReservation(client, String(req.params.id), {
          userId: ctx.user.id,
          reason: typeof body.reason === 'string' ? body.reason.slice(0, 500) : 'released',
        })
      );
      res.json({ ok: true, data: row });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
