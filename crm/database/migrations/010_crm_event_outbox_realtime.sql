-- Transactional Outbox for reliable real-time event publishing.
--
-- Purpose: When CRM mutates data (creates proforma, updates contact, etc.),
-- the event is written to crm.event_outbox within the SAME database transaction.
-- A background reader publishes these events to WebSocket/SSE clients via
-- PostgreSQL LISTEN/NOTIFY, guaranteeing at-least-once delivery without
-- losing events on crash.
--
-- Idempotency: Each event has a unique id. Consumers deduplicate by event id.
-- Ordering: created_at provides chronological order; consumers replay from
-- a cursor (last processed event id) after reconnect.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_event_outbox_migration',0));

CREATE TABLE IF NOT EXISTS crm."event_outbox" (
  "id" text PRIMARY KEY NOT NULL,
  "event_type" text NOT NULL,
  "aggregate_type" text NOT NULL,
  "aggregate_id" text NOT NULL,
  "payload" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "version" bigint NOT NULL DEFAULT 1,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "processed_at" timestamptz,
  "retry_count" integer NOT NULL DEFAULT 0,
  "correlation_id" text,
  "causation_id" text
);

COMMENT ON TABLE crm."event_outbox" IS 'Transactional outbox for reliable CRM real-time event publishing. Events are written in the same transaction as the data change.';
COMMENT ON COLUMN crm."event_outbox"."event_type" IS 'Type of event (e.g. inquiry_created, proforma_created, proforma_approved, contact_created, order_created)';
COMMENT ON COLUMN crm."event_outbox"."aggregate_type" IS 'Entity type (e.g. proforma, contact, order, inquiry)';
COMMENT ON COLUMN crm."event_outbox"."aggregate_id" IS 'ID of the aggregate entity';
COMMENT ON COLUMN crm."event_outbox"."payload" IS 'Event payload containing the changed data';
COMMENT ON COLUMN crm."event_outbox"."version" IS 'Event version for optimistic concurrency';
COMMENT ON COLUMN crm."event_outbox"."correlation_id" IS 'Correlation ID for tracing related events';
COMMENT ON COLUMN crm."event_outbox"."causation_id" IS 'ID of the event that caused this event';

CREATE INDEX IF NOT EXISTS "event_outbox_created_at_idx" ON crm."event_outbox"("created_at");
CREATE INDEX IF NOT EXISTS "event_outbox_processed_idx" ON crm."event_outbox"("processed_at") WHERE "processed_at" IS NULL;
CREATE INDEX IF NOT EXISTS "event_outbox_aggregate_idx" ON crm."event_outbox"("aggregate_type", "aggregate_id");

-- Channel for PostgreSQL LISTEN/NOTIFY
-- LISTEN crm_events;  -- used by the real-time event broadcaster
-- NOTIFY crm_events, '{"eventId":"...","eventType":"..."}';  -- published after INSERT

COMMIT;
