-- Additive only; preserve legacy quantity/status and require manual reconciliation.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_return_receipt_migration',0));
ALTER TABLE crm.returns ADD COLUMN IF NOT EXISTS quantity_applied boolean;
COMMENT ON COLUMN crm.returns.quantity_applied IS 'NULL: legacy quantity may already have been counted at request creation; false: new request awaits receipt; true: receipt applied once.';
COMMIT;
