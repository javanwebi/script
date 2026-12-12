-- Disable direct PostgREST access to the retired website agency workspace.
-- This changes only grants for website API roles. It never deletes records,
-- changes RLS policies or customer roles, or revokes the service/backup roles.
begin;

do $$
declare
  relation_name text;
  relation_oid regclass;
  columns_sql text;
  api_role text;
begin
  foreach relation_name in array array[
    'agencies', 'agency_applications', 'agency_deposit_receipts',
    'agency_supply_requests', 'agency_messages'
  ] loop
    relation_oid := to_regclass(format('public.%I', relation_name));
    if relation_oid is null then
      raise exception 'Missing adopted agency table public.%', relation_name;
    end if;

    -- Table-level REVOKE does not cancel separate column-level GRANTs.
    select string_agg(quote_ident(attname), ', ' order by attnum)
      into columns_sql
      from pg_attribute
      where attrelid = relation_oid and attnum > 0 and not attisdropped;

    execute format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated', relation_name);
    execute format(
      'REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM PUBLIC, anon, authenticated',
      columns_sql, relation_name
    );

    -- Refuse a partial reduction (for example roles may have inherited grants).
    foreach api_role in array array['anon', 'authenticated'] loop
      if has_table_privilege(api_role, relation_oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         or has_any_column_privilege(api_role, relation_oid, 'SELECT,INSERT,UPDATE,REFERENCES') then
        raise exception 'Agency privileges remain on public.% for role %', relation_name, api_role;
      end if;
    end loop;
  end loop;
end
$$;

commit;
