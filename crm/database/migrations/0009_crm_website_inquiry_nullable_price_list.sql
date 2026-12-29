-- Allow website-intake contacts to be created without a price list when no
-- valid price list exists (e.g. a database with no price lists).
--
-- Root cause: sanatpishClient pre-filled contacts.price_list_id with the
-- hardcoded fallback 'pl-grade-e'. When that price list is absent, inserting a
-- website contact into crm.contacts violates contacts_price_list_id_fkey and the
-- inquiry never becomes a CRM proforma.
--
-- Fix: never invent a price list. If no valid price list matches, leave the
-- contact unassigned (price_list_id = NULL) so the sales unit can assign one
-- later. The FK to crm.price_lists(id) is preserved: any non-null value must
-- still reference an existing price list; NULL is explicitly permitted.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_website_inquiry_nullable_price_list',0));
ALTER TABLE crm."contacts" ALTER COLUMN "price_list_id" DROP NOT NULL;
COMMENT ON COLUMN crm."contacts"."price_list_id" IS 'NULL: website intake contact created with no valid price list; sales unit assigns a price list later. Non-null must reference crm.price_lists(id).';
COMMIT;
