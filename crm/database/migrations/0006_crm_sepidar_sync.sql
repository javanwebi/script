-- Additive, CRM schema only. Apply in disposable CI first; production requires separate approval.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_sepidar_sync_migration',0));
CREATE TABLE crm.sepidar_sync_config (
  id smallint PRIMARY KEY CHECK(id=1),
  source_binding text NOT NULL CHECK(length(source_binding)=64),
  resources text[] NOT NULL CHECK(cardinality(resources) BETWEEN 1 AND 7),
  encrypted_credentials text,
  enabled boolean NOT NULL DEFAULT false,
  generation bigint NOT NULL DEFAULT 1 CHECK(generation>0),
  lease_token uuid,
  lease_until timestamptz,
  state text NOT NULL CHECK(state IN ('pending','running','ok','partial','failed','authorization_required','disabled')),
  last_attempt_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT enabled OR encrypted_credentials IS NOT NULL),
  CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);
CREATE TABLE crm.sepidar_sync_snapshots (
  source_binding text NOT NULL CHECK(length(source_binding)=64),
  resource text NOT NULL,
  generation bigint NOT NULL CHECK(generation>0),
  read_at timestamptz NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT now(),
  row_count integer NOT NULL CHECK(row_count BETWEEN 0 AND 100000),
  rows jsonb NOT NULL CHECK(jsonb_typeof(rows)='array'),
  PRIMARY KEY(source_binding,resource),
  CHECK(jsonb_array_length(rows)=row_count)
);
ALTER TABLE crm.sepidar_sync_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm.sepidar_sync_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm.sepidar_sync_config,crm.sepidar_sync_snapshots FROM PUBLIC;
COMMIT;
