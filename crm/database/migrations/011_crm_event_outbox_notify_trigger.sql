-- Wake the CRM real-time outbox broadcaster only after the event transaction commits.
-- PostgreSQL delivers NOTIFY payloads after COMMIT, so clients never observe
-- an event whose business transaction later rolls back.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sanatpish:crm_event_outbox_notify_trigger',0));

CREATE OR REPLACE FUNCTION crm.notify_event_outbox_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, crm
AS $$
BEGIN
  PERFORM pg_notify(
    'crm_events',
    json_build_object('eventId', NEW.id, 'eventType', NEW.event_type)::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS event_outbox_notify_insert ON crm.event_outbox;
CREATE TRIGGER event_outbox_notify_insert
AFTER INSERT ON crm.event_outbox
FOR EACH ROW
EXECUTE FUNCTION crm.notify_event_outbox_insert();

COMMIT;
