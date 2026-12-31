import { Router } from 'express';
import { databaseEnabled, transaction } from '../../../server/db/connection.ts';
import { requireStaffAuth } from '../auth.ts';
import { readDossierForzaSummary } from '../dossierForzaSummary.ts';

export function createDossierForzaRouter() {
  const router = Router();
  router.get('/api/crm/contacts/:id/dossier-forza-summary', requireStaffAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!databaseEnabled()) {
      return res.status(503).json({ ok: false, code: 'DOSSIER_DATABASE_REQUIRED', error: 'خلاصه پرونده به پایگاه داده نیاز دارد.' });
    }
    try {
      const data = await transaction((client) => readDossierForzaSummary(client, String(req.params.id)));
      res.json({ ok: true, data });
    } catch (error) {
      console.error('[dossier] forza summary failed', (error as Error)?.message);
      res.status(500).json({ ok: false, code: 'DOSSIER_INTERNAL_ERROR' });
    }
  });
  return router;
}
