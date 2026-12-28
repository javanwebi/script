-- Dedicated storage for the Sepidyar Gateway v1 adapter.
-- Additive CRM-only migration. Credentials are ciphertext; no raw secrets are stored.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidyar_v1_sync_migration',0));

CREATE TABLE crm.sepidyar_v1_sync_config (
  id smallint PRIMARY KEY CHECK (id=1),
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  origin text NOT NULL CHECK (origin ~ '^https://[a-z0-9.-]+(:[0-9]{1,5})?
  resources text[] NOT NULL CHECK (
    cardinality(resources) BETWEEN 1 AND 4 AND
    resources <@ ARRAY['customers','products','stockSummary','warehouses']::text[]
  ),
  encrypted_credentials text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  generation bigint NOT NULL DEFAULT 1 CHECK (generation>0),
  lease_token uuid,
  lease_until timestamptz,
  state text NOT NULL CHECK (state IN ('pending','running','ok','partial','failed','authorization_required','disabled')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);

CREATE TABLE crm.sepidyar_v1_sync_resource_state (
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  resource text NOT NULL CHECK (resource IN ('customers','products','stockSummary','warehouses')),
  generation bigint NOT NULL CHECK (generation>0),
  state text NOT NULL CHECK (state IN ('pending','ok','stale','failed','authorization_required')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error_code text,
  last_row_count integer CHECK (last_row_count BETWEEN 0 AND 100000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_binding,resource)
);

CREATE TABLE crm.sepidyar_v1_sync_snapshots (
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  resource text NOT NULL CHECK (resource IN ('customers','products','stockSummary','warehouses')),
  generation bigint NOT NULL CHECK (generation>0),
  read_at timestamptz NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT now(),
  row_count integer NOT NULL CHECK (row_count BETWEEN 0 AND 100000),
  rows jsonb NOT NULL CHECK (jsonb_typeof(rows)='array'),
  PRIMARY KEY (source_binding,resource),
  CHECK (jsonb_array_length(rows)=row_count)
);

ALTER TABLE crm.sepidyar_v1_sync_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_sync_resource_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_sync_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_sync_config,crm.sepidyar_v1_sync_resource_state,crm.sepidyar_v1_sync_snapshots FROM PUBLIC;
COMMIT;
),
  resources text[] NOT NULL CHECK (
    cardinality(resources) BETWEEN 1 AND 4 AND
    resources <@ ARRAY['customers','products','stockSummary','warehouses']::text[]
  ),
  encrypted_credentials text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  generation bigint NOT NULL DEFAULT 1 CHECK (generation>0),
  lease_token uuid,
  lease_until timestamptz,
  state text NOT NULL CHECK (state IN ('pending','running','ok','partial','failed','authorization_required','disabled')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);

CREATE TABLE crm.sepidyar_v1_sync_resource_state (
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  resource text NOT NULL CHECK (resource IN ('customers','products','stockSummary','warehouses')),
  generation bigint NOT NULL CHECK (generation>0),
  state text NOT NULL CHECK (state IN ('pending','ok','stale','failed','authorization_required')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error_code text,
  last_row_count integer CHECK (last_row_count BETWEEN 0 AND 100000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_binding,resource)
);

CREATE TABLE crm.sepidyar_v1_sync_snapshots (
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  resource text NOT NULL CHECK (resource IN ('customers','products','stockSummary','warehouses')),
  generation bigint NOT NULL CHECK (generation>0),
  read_at timestamptz NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT now(),
  row_count integer NOT NULL CHECK (row_count BETWEEN 0 AND 100000),
  rows jsonb NOT NULL CHECK (jsonb_typeof(rows)='array'),
  PRIMARY KEY (source_binding,resource),
  CHECK (jsonb_array_length(rows)=row_count)
);

ALTER TABLE crm.sepidyar_v1_sync_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_sync_resource_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_sync_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_sync_config,crm.sepidyar_v1_sync_resource_state,crm.sepidyar_v1_sync_snapshots FROM PUBLIC;
COMMIT;
),
  resources text[] NOT NULL CHECK (
    cardinality(resources) BETWEEN 1 AND 4 AND
    resources <@ ARRAY['customers','products','stockSummary','warehouses']::text[]
  ),
  encrypted_credentials text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  generation bigint NOT NULL DEFAULT 1 CHECK (generation>0),
  lease_token uuid,
  lease_until timestamptz,
  state text NOT NULL CHECK (state IN ('pending','running','ok','partial','failed','authorization_required','disabled')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);

CREATE TABLE crm.sepidyar_v1_sync_resource_state (
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  resource text NOT NULL CHECK (resource IN ('customers','products','stockSummary','warehouses')),
  generation bigint NOT NULL CHECK (generation>0),
  state text NOT NULL CHECK (state IN ('pending','ok','stale','failed','authorization_required')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error_code text,
  last_row_count integer CHECK (last_row_count BETWEEN 0 AND 100000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_binding,resource)
);

CREATE TABLE crm.sepidyar_v1_sync_snapshots (
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  resource text NOT NULL CHECK (resource IN ('customers','products','stockSummary','warehouses')),
  generation bigint NOT NULL CHECK (generation>0),
  read_at timestamptz NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT now(),
  row_count integer NOT NULL CHECK (row_count BETWEEN 0 AND 100000),
  rows jsonb NOT NULL CHECK (jsonb_typeof(rows)='array'),
  PRIMARY KEY (source_binding,resource),
  CHECK (jsonb_array_length(rows)=row_count)
);

ALTER TABLE crm.sepidyar_v1_sync_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_sync_resource_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_sync_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_sync_config,crm.sepidyar_v1_sync_resource_state,crm.sepidyar_v1_sync_snapshots FROM PUBLIC;
COMMIT;
),
  resources text[] NOT NULL CHECK (
    cardinality(resources) BETWEEN 1 AND 4 AND
    resources <@ ARRAY['customers','products','stockSummary','warehouses']::text[]
  ),
  encrypted_credentials text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  generation bigint NOT NULL DEFAULT 1 CHECK (generation>0),
  lease_token uuid,
  lease_until timestamptz,
  state text NOT NULL CHECK (state IN ('pending','running','ok','partial','failed','authorization_required','disabled')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);

CREATE TABLE crm.sepidyar_v1_sync_resource_state (
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  resource text NOT NULL CHECK (resource IN ('customers','products','stockSummary','warehouses')),
  generation bigint NOT NULL CHECK (generation>0),
  state text NOT NULL CHECK (state IN ('pending','ok','stale','failed','authorization_required')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error_code text,
  last_row_count integer CHECK (last_row_count BETWEEN 0 AND 100000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_binding,resource)
);

CREATE TABLE crm.sepidyar_v1_sync_snapshots (
  source_binding text NOT NULL CHECK (length(source_binding)=64),
  resource text NOT NULL CHECK (resource IN ('customers','products','stockSummary','warehouses')),
  generation bigint NOT NULL CHECK (generation>0),
  read_at timestamptz NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT now(),
  row_count integer NOT NULL CHECK (row_count BETWEEN 0 AND 100000),
  rows jsonb NOT NULL CHECK (jsonb_typeof(rows)='array'),
  PRIMARY KEY (source_binding,resource),
  CHECK (jsonb_array_length(rows)=row_count)
);

ALTER TABLE crm.sepidyar_v1_sync_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_sync_resource_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidyar_v1_sync_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidyar_v1_sync_config,crm.sepidyar_v1_sync_resource_state,crm.sepidyar_v1_sync_snapshots FROM PUBLIC;
COMMIT;
