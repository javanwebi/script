DO $$
DECLARE table_count int; fk_count int;
BEGIN
  SELECT count(*) INTO table_count FROM information_schema.tables WHERE table_schema='crm' AND table_type='BASE TABLE';
  IF table_count <> 134 THEN RAISE EXCEPTION 'expected 134 tables, found %', table_count; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='crm' AND data_type IN ('json','jsonb')) THEN RAISE EXCEPTION 'Unexpected JSON storage column'; END IF;
  SELECT count(*) INTO fk_count FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='crm' AND c.contype='f';
  IF fk_count <> 154 THEN RAISE EXCEPTION 'expected 154 CRM-internal foreign keys, found %', fk_count; END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_namespace source_ns ON source_ns.oid = c.connamespace
    JOIN pg_class target_table ON target_table.oid = c.confrelid
    JOIN pg_namespace target_ns ON target_ns.oid = target_table.relnamespace
    WHERE c.contype = 'f'
      AND source_ns.nspname = 'crm'
      AND target_ns.nspname <> 'crm'
  ) THEN
    RAISE EXCEPTION 'CRM foreign keys must reference CRM-owned tables only';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='crm' AND column_name LIKE '%discount%' AND data_type='bigint') THEN RAISE EXCEPTION 'Invalid discount numeric type'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='crm' AND table_name='staff_users' AND column_name='auth_user_id' AND data_type='uuid') THEN RAISE EXCEPTION 'CRM staff must map to Supabase Auth user IDs'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='crm' AND table_name='staff_users' AND column_name IN ('password_hash','password_reset_token_hash','password_reset_expires_at')) THEN RAISE EXCEPTION 'CRM must not store password credentials'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='crm' AND table_name='user_sessions' AND column_name IN ('token_hash','access_token','refresh_token')) THEN RAISE EXCEPTION 'CRM must not store Supabase session tokens'; END IF;
END $$;
CREATE ROLE crm_ci_unprivileged NOLOGIN;
SET ROLE crm_ci_unprivileged;
DO $$ BEGIN
  IF has_schema_privilege(current_user, 'crm', 'USAGE') THEN RAISE EXCEPTION 'CRM schema leaked to PUBLIC'; END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='crm' AND c.relname='contacts' AND has_table_privilege(current_user,c.oid,'SELECT')) THEN RAISE EXCEPTION 'Contacts leaked to PUBLIC'; END IF;
END $$;
RESET ROLE;
DROP ROLE crm_ci_unprivileged;
SELECT count(*) AS crm_tables FROM information_schema.tables WHERE table_schema='crm' AND table_type='BASE TABLE';
