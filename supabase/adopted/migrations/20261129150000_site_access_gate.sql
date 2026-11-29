-- Private preview access gate for the public storefront.
-- The shared password is stored only as a scrypt hash and per-password salt.
begin;

do $$begin
 if to_regclass('public.system_settings') is null then
  raise exception 'Expected public.system_settings before installing the site access gate.';
 end if;
end$$;

alter table public.system_settings
 add column if not exists site_access_enabled boolean not null default true,
 add column if not exists site_access_password_hash text,
 add column if not exists site_access_password_salt text,
 add column if not exists site_access_version bigint not null default 1,
 add column if not exists site_access_updated_at timestamptz not null default now();

insert into public.system_settings(id,site_access_enabled,site_access_version,site_access_updated_at)
select 'global',true,1,now()
where not exists(select 1 from public.system_settings)
on conflict(id) do nothing;

comment on column public.system_settings.site_access_enabled is
 'Owner-controlled shared-password gate for the public storefront preview.';
comment on column public.system_settings.site_access_password_hash is
 'scrypt hash for the shared storefront access password; never expose through admin settings APIs.';
comment on column public.system_settings.site_access_password_salt is
 'Random salt for the shared storefront access password; never expose through admin settings APIs.';
comment on column public.system_settings.site_access_version is
 'Monotonic revision invalidating all existing storefront access cookies after a gate change.';
comment on column public.system_settings.site_access_updated_at is
 'Timestamp of the latest owner-controlled storefront access change.';

commit;
