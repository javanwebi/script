-- Explicit public/storefront code metadata for each catalog SKU.
-- Additive and non-destructive: existing SKU keys, pricing, stock and reservations stay unchanged.
begin;

do $$begin
 if to_regclass('public.catalog_variants') is null then
  raise exception 'Expected public.catalog_variants before adding SKU code metadata.';
 end if;
end$$;

alter table public.catalog_variants
 add column if not exists accounting_code text,
 add column if not exists vitrin_code text,
 add column if not exists vitrin_code_aliases jsonb not null default '[]'::jsonb;

create index if not exists idx_catalog_variants_accounting_code
 on public.catalog_variants(accounting_code)
 where active is true and accounting_code is not null;

create index if not exists idx_catalog_variants_vitrin_code
 on public.catalog_variants(vitrin_code)
 where active is true and vitrin_code is not null;

create index if not exists idx_catalog_variants_vitrin_code_aliases
 on public.catalog_variants using gin(vitrin_code_aliases);

comment on column public.catalog_variants.accounting_code is
 'Owner-confirmed accounting/inventory code for this exact SKU; may differ from the internal primary key.';
comment on column public.catalog_variants.vitrin_code is
 'Owner-confirmed public storefront/vitrin code for this exact SKU.';
comment on column public.catalog_variants.vitrin_code_aliases is
 'Additional exact storefront code aliases that resolve to this SKU.';

commit;
