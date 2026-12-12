import { Router } from 'express';

/** The old Didar endpoints do not implement CRM permissions or gateway confirmation. */
export function createRetiredSmsRouter() {
  const router = Router();
  router.all(['/api/didar/sms', '/api/didar/sms/send'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(410).json({
      ok: false,
      code: 'LEGACY_SMS_ROUTE_RETIRED',
      error: 'مسیر قدیمی پیامک غیرفعال است؛ از بخش پیامک CRM استفاده کنید.',
    });
  });
  return router;
}
