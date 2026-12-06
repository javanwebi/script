-- Private server-to-server API clients, short-lived access tokens and audit events.
-- Additive only: does not modify existing customer, catalog, order or financial records.
begin;

do $$begin
 if to_regclass('public.user_profiles') is null
    or to_regclass('public.catalog_families') is null
    or to_regclass('app_private.schema_change_log') is null then
  raise exception 'Expected the adopted Sanat Pish schema and migration log; refusing to migrate.';
 end if;
end$$;

create schema if not exists app_private;

create table if not exists app_private.api_integration_clients (
 id uuid primary key default gen_random_uuid(),
 client_id text not null unique,
 name text not null check (char_length(name) between 2 and 80),
 secret_salt text not null,
 secret_hash text not null,
 scopes text[] not null default '{}',
 allowed_ips text[] not null default '{}',
 is_active boolean not null default true,
 expires_at timestamptz,
 created_by uuid references auth.users(id) on delete set null,
 last_used_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint api_integration_clients_scopes_nonempty check (cardinality(scopes) > 0),
 constraint api_integration_clients_allowed_ips_limit check (cardinality(allowed_ips) <= 50)
);
create index if not exists idx_api_integration_clients_active
 on app_private.api_integration_clients(is_active,created_at desc);

create table if not exists app_private.api_integration_tokens (
 id uuid primary key default gen_random_uuid(),
 client_pk uuid not null references app_private.api_integration_clients(id) on delete cascade,
 token_hash text not null unique,
 scopes text[] not null default '{}',
 expires_at timestamptz not null,
 created_ip text not null default '',
 created_at timestamptz not null default now(),
 last_used_at timestamptz,
 revoked_at timestamptz
);
create index if not exists idx_api_integration_tokens_client_expiry
 on app_private.api_integration_tokens(client_pk,expires_at desc)
 where revoked_at is null;
create index if not exists idx_api_integration_tokens_expiry
 on app_private.api_integration_tokens(expires_at)
 where revoked_at is null;

create table if not exists app_private.api_integration_events (
 id bigserial primary key,
 client_pk uuid references app_private.api_integration_clients(id) on delete set null,
 event_type text not null,
 method text not null default '',
 path text not null default '',
 status_code integer not null default 0,
 ip_address text not null default '',
 created_at timestamptz not null default now()
);
create index if not exists idx_api_integration_events_created
 on app_private.api_integration_events(created_at desc);
create index if not exists idx_api_integration_events_client_created
 on app_private.api_integration_events(client_pk,created_at desc);

alter table app_private.api_integration_clients enable row level security;
alter table app_private.api_integration_tokens enable row level security;
alter table app_private.api_integration_events enable row level security;
revoke all on app_private.api_integration_clients from public,anon,authenticated;
revoke all on app_private.api_integration_tokens from public,anon,authenticated;
revoke all on app_private.api_integration_events from public,anon,authenticated;
revoke all on sequence app_private.api_integration_events_id_seq from public,anon,authenticated;

comment on table app_private.api_integration_clients is
 'Owner-managed server-to-server API clients. Client secrets are scrypt hashes and are never readable through PostgREST.';
comment on table app_private.api_integration_tokens is
 'Short-lived opaque bearer tokens stored only as SHA-256 hashes and revocable per client.';
comment on table app_private.api_integration_events is
 'Minimal API integration audit trail. Never stores request bodies, secrets, tokens or customer payloads.';

commit;
