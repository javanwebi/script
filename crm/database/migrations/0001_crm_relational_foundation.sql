-- DRAFT: additive CRM schema for the EXISTING sanatpish.com Supabase database.
-- Never create or target a separate CRM database/project.
-- No source data or secrets are included. Review grants, identity mapping and importer before production.

BEGIN;

DO $crm$
BEGIN
  IF to_regclass('public.user_profiles') IS NULL THEN
    RAISE EXCEPTION 'Refusing CRM migration: expected public.user_profiles is missing; wrong database?';
  END IF;
  IF to_regclass('auth.users') IS NULL THEN
    RAISE EXCEPTION 'Refusing CRM migration: expected Supabase auth.users is missing; wrong database?';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'crm') THEN
    RAISE EXCEPTION 'Refusing CRM migration: schema crm already exists; inspect it before proceeding.';
  END IF;
END $crm$;

CREATE SCHEMA crm;

REVOKE ALL ON SCHEMA crm FROM PUBLIC;

CREATE TABLE crm."schema_metadata" (
  "id" smallint DEFAULT 1 PRIMARY KEY NOT NULL CHECK ("id" = 1),
  "schema_version" text NOT NULL,
  "storage_engine" text DEFAULT 'postgresql' NOT NULL CHECK ("storage_engine" = 'postgresql'),
  "supabase_compatible" boolean NOT NULL,
  "updated_at" text NOT NULL,
  "admin_claimed" boolean
);

CREATE TABLE crm."seller_profile" (
  "id" smallint DEFAULT 1 PRIMARY KEY NOT NULL CHECK ("id" = 1),
  "name" text NOT NULL,
  "national_id" text NOT NULL,
  "economic_code" text NOT NULL,
  "registration_or_national_no" text NOT NULL,
  "postal_code" text NOT NULL,
  "phone" text NOT NULL,
  "fax" text NOT NULL,
  "address" text NOT NULL,
  "default_tax_enabled" boolean NOT NULL,
  "default_tax_percent" numeric NOT NULL,
  "default_validity_days" bigint NOT NULL,
  "next_proforma_serial" bigint NOT NULL,
  "next_invoice_serial" bigint NOT NULL,
  "logo_image_data_url" text,
  "stamp_image_data_url" text,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."sanatpish_config" (
  "id" smallint DEFAULT 1 PRIMARY KEY NOT NULL CHECK ("id" = 1),
  "base_url" text NOT NULL,
  "client_id" text NOT NULL,
  "client_secret_ref" text,
  "last_sync_at" text,
  "last_sync_status" text CHECK ("last_sync_status" IN ('idle', 'success', 'error')),
  "last_sync_message" text
);

CREATE TABLE crm."sanatpish_config_connected_scopes" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."sanatpish_config" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."sync_state" (
  "id" smallint DEFAULT 1 PRIMARY KEY NOT NULL CHECK ("id" = 1),
  "polling_enabled" boolean NOT NULL,
  "is_paused" boolean NOT NULL,
  "interval_seconds" bigint NOT NULL,
  "is_currently_polling" boolean NOT NULL,
  "last_poll_at" text,
  "last_successful_poll_at" text,
  "last_successful_poll_iso" text,
  "last_recovery_at" text,
  "last_inquiry_cursor" text,
  "consecutive_failures" numeric NOT NULL,
  "last_error" text,
  "stats_total_polls" numeric NOT NULL,
  "stats_new_inquiries_imported" numeric NOT NULL,
  "stats_new_customers_imported" numeric NOT NULL,
  "stats_conflicts_recovered" numeric NOT NULL
);

CREATE TABLE crm."proformas" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "source_system" text CHECK ("source_system" IN ('sanatpish', 'crm')),
  "external_id" text,
  "external_revision" bigint,
  "proforma_serial" bigint NOT NULL,
  "final_invoice_id" text,
  "final_invoice_serial" bigint,
  "external_inquiry_id" text,
  "external_quote_id" text,
  "external_order_id" text,
  "deal_id" text,
  "contact_id" text,
  "external_customer_id" text,
  "assigned_expert" text,
  "source" text NOT NULL CHECK ("source" IN ('website_sanatpish', 'manual')),
  "status" text NOT NULL CHECK ("status" IN ('inquiry_new', 'proforma_draft', 'proforma_sent', 'customer_approved', 'revision_requested', 'payment_completed', 'final_invoice_issued', 'expired', 'rejected')),
  "issue_date_jalali" text NOT NULL,
  "valid_until_jalali" text NOT NULL,
  "validity_days" bigint NOT NULL,
  "buyer_name" text NOT NULL,
  "buyer_company_name" text,
  "buyer_economic_code" text,
  "buyer_registration_or_national_no" text,
  "buyer_phone" text,
  "buyer_mobile" text,
  "buyer_postal_code" text,
  "buyer_address" text,
  "subtotal" numeric NOT NULL,
  "additions" numeric NOT NULL,
  "discount" numeric NOT NULL,
  "tax_enabled" boolean NOT NULL,
  "tax_percent" numeric NOT NULL,
  "tax_amount" numeric NOT NULL,
  "payable_amount" numeric NOT NULL,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "sales_term_mode" text NOT NULL CHECK ("sales_term_mode" IN ('cash', 'non_cash')),
  "selected_payment_method" text CHECK ("selected_payment_method" IN ('cash', 'credit', 'check')),
  "payment_reference" text,
  "paid_amount" numeric,
  "paid_at" text,
  "notes" text NOT NULL,
  "customer_request_note" text,
  "include_stamp_on_final_invoice" boolean NOT NULL,
  "site_response_submitted_at" text,
  "site_response_status" text CHECK ("site_response_status" IN ('not_submitted', 'submitted', 'conflict_retried', 'error')),
  "site_response_message" text,
  "share_token_hash" text,
  "shared_at" text,
  "customer_decision_note" text,
  "customer_decided_at" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL,
  "sent_at" text,
  "approved_at" text,
  "finalized_at" text
);

CREATE TABLE crm."proformas_items" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "sku" text NOT NULL,
  "accounting_code" text,
  "vitrin_code" text,
  "brand" text,
  "size" text,
  "model" text,
  "technical_specs" text,
  "title" text NOT NULL,
  "quantity" numeric NOT NULL,
  "unit" text NOT NULL,
  "unit_price" numeric NOT NULL,
  "discount_percent" numeric,
  "total_price" numeric NOT NULL,
  "price_source" text NOT NULL CHECK ("price_source" IN ('manual', 'price_list', 'sanatpish_catalog', 'sepidar')),
  "note" text,
  FOREIGN KEY ("parent_id") REFERENCES crm."proformas" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."proformas_allowed_payment_methods" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL CHECK ("value" IN ('cash', 'credit', 'check')),
  FOREIGN KEY ("parent_id") REFERENCES crm."proformas" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."proformas_timeline" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "action" text NOT NULL,
  "actor" text NOT NULL,
  "timestamp" text NOT NULL,
  "details" text,
  FOREIGN KEY ("parent_id") REFERENCES crm."proformas" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."proforma_versions" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "proforma_id" text NOT NULL,
  "version_number" bigint NOT NULL,
  "proforma_serial" bigint NOT NULL,
  "status_at_snapshot" text NOT NULL,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "subtotal" numeric NOT NULL,
  "additions" numeric NOT NULL,
  "discount" numeric NOT NULL,
  "tax_enabled" boolean NOT NULL,
  "tax_percent" numeric NOT NULL,
  "tax_amount" numeric NOT NULL,
  "payable_amount" numeric NOT NULL,
  "notes" text NOT NULL,
  "change_reason" text NOT NULL,
  "created_by" text NOT NULL,
  "created_at" text NOT NULL,
  UNIQUE ("proforma_id", "version_number")
);

CREATE TABLE crm."proforma_versions_items" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "sku" text NOT NULL,
  "accounting_code" text,
  "vitrin_code" text,
  "brand" text,
  "size" text,
  "model" text,
  "technical_specs" text,
  "title" text NOT NULL,
  "quantity" numeric NOT NULL,
  "unit" text NOT NULL,
  "unit_price" numeric NOT NULL,
  "discount_percent" numeric,
  "total_price" numeric NOT NULL,
  "price_source" text NOT NULL CHECK ("price_source" IN ('manual', 'price_list', 'sanatpish_catalog')),
  "note" text,
  FOREIGN KEY ("parent_id") REFERENCES crm."proforma_versions" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."final_invoices" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "invoice_serial" bigint NOT NULL,
  "proforma_id" text NOT NULL,
  "proforma_serial" bigint NOT NULL,
  "external_inquiry_id" text,
  "external_order_id" text,
  "contact_id" text,
  "external_customer_id" text,
  "deal_id" text,
  "assigned_expert" text,
  "source" text NOT NULL CHECK ("source" IN ('website_sanatpish', 'manual')),
  "issue_date_jalali" text NOT NULL,
  "buyer_name" text NOT NULL,
  "buyer_company_name" text,
  "buyer_economic_code" text,
  "buyer_registration_or_national_no" text,
  "buyer_phone" text,
  "buyer_mobile" text,
  "buyer_postal_code" text,
  "buyer_address" text,
  "subtotal" numeric NOT NULL,
  "additions" numeric NOT NULL,
  "discount" numeric NOT NULL,
  "tax_enabled" boolean NOT NULL,
  "tax_percent" numeric NOT NULL,
  "tax_amount" numeric NOT NULL,
  "payable_amount" numeric NOT NULL,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "payment_method" text NOT NULL CHECK ("payment_method" IN ('cash', 'credit', 'check')),
  "payment_reference" text,
  "paid_amount" numeric NOT NULL,
  "paid_at" text,
  "include_stamp" boolean NOT NULL,
  "notes" text NOT NULL,
  "published_to_site_status" text NOT NULL CHECK ("published_to_site_status" IN ('pending_site_api', 'published')),
  "accounting_status" text CHECK ("accounting_status" IN ('draft', 'ready_for_accounting', 'pending_accounting', 'registered', 'error', 'needs_revision', 'voided_or_returned')),
  "accounting_document_no" text,
  "order_id" text,
  "voided_reason" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL,
  UNIQUE ("invoice_serial")
);

CREATE TABLE crm."final_invoices_items" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "sku" text NOT NULL,
  "accounting_code" text,
  "vitrin_code" text,
  "brand" text,
  "size" text,
  "model" text,
  "technical_specs" text,
  "title" text NOT NULL,
  "quantity" numeric NOT NULL,
  "unit" text NOT NULL,
  "unit_price" numeric NOT NULL,
  "discount_percent" numeric,
  "total_price" numeric NOT NULL,
  "price_source" text NOT NULL CHECK ("price_source" IN ('manual', 'price_list', 'sanatpish_catalog')),
  "note" text,
  FOREIGN KEY ("parent_id") REFERENCES crm."final_invoices" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."customer_events" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "contact_id" text NOT NULL,
  "external_customer_id" text,
  "event_type" text NOT NULL CHECK ("event_type" IN ('inquiry', 'proforma', 'customer_decision', 'order', 'payment', 'invoice', 'portal_message', 'call_request', 'support', 'sales_followup', 'correspondence', 'forza_event')),
  "title" text NOT NULL,
  "details" text,
  "actor" text NOT NULL,
  "source_system" text NOT NULL CHECK ("source_system" IN ('sanatpish', 'crm', 'webhook')),
  "related_proforma_id" text,
  "related_invoice_id" text,
  "related_deal_id" text,
  "external_event_id" text,
  "timestamp" text NOT NULL,
  "occurred_at" text NOT NULL
);

CREATE TABLE crm."api_audit_logs" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "timestamp" text NOT NULL,
  "created_at" text NOT NULL,
  "direction" text NOT NULL CHECK ("direction" IN ('OUTBOUND_SANATPISH', 'INBOUND_WEBHOOK', 'POLLER')),
  "method" text NOT NULL,
  "path" text NOT NULL,
  "status_code" numeric NOT NULL,
  "duration_ms" bigint NOT NULL,
  "outcome" text NOT NULL CHECK ("outcome" IN ('success', 'error', 'conflict_retry')),
  "summary" text NOT NULL,
  "request_preview" text,
  "response_preview" text
);

CREATE TABLE crm."settings_lists" (
  "id" smallint DEFAULT 1 PRIMARY KEY NOT NULL CHECK ("id" = 1),
  "contact_config_allow_duplicate_contact" boolean,
  "ticketing_config_sla_hours_urgent" numeric,
  "ticketing_config_sla_hours_normal" numeric,
  "ticketing_config_auto_assign_to_owner" boolean,
  "payment_settings_online_gateway_provider" text CHECK ("payment_settings_online_gateway_provider" IN ('zarinpal', 'mellat', 'saman', 'parsian', 'none')),
  "payment_settings_merchant_id_masked" text,
  "payment_settings_enable_online_payment_link" boolean,
  "payment_settings_require_sayad_verification_for_cheques" boolean,
  "payment_settings_default_credit_days" bigint,
  "sms_group_rule_config_requires_manager_approval" boolean,
  "sms_group_rule_config_threshold_number" numeric
);

CREATE TABLE crm."settings_lists_sales_reps" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."settings_lists_lost_reasons" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "count" bigint NOT NULL,
  "is_default" boolean NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_lead_sources" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "deals" numeric NOT NULL,
  "revenue" numeric NOT NULL,
  "cost" numeric,
  "is_active" boolean,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_crm_users" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "role" text NOT NULL,
  "status" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_contact_segments" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "color" text NOT NULL,
  "show_in_contact_form" boolean NOT NULL,
  "show_in_deal_form" boolean NOT NULL,
  "show_in_card_form" boolean NOT NULL,
  "count" bigint NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_activity_types" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "icon" text NOT NULL,
  "default_duration_minutes" bigint NOT NULL,
  "is_active" boolean NOT NULL,
  "show_in_activity_form" boolean NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_ticketing_config_departments" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."settings_lists_reservation_slots" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "duration_minutes" bigint NOT NULL,
  "capacity_per_slot" numeric NOT NULL,
  "days_of_week" text NOT NULL,
  "time_window" text NOT NULL,
  "assigned_expert" text NOT NULL,
  "is_active" boolean NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_reservations" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "slot_id" text NOT NULL,
  "slot_title" text NOT NULL,
  "customer_name" text NOT NULL,
  "customer_mobile" text NOT NULL,
  "date_jalali" text NOT NULL,
  "time" text NOT NULL,
  "expert_name" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('confirmed', 'completed', 'cancelled')),
  "notes" text,
  "created_at" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_web_forms" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "target_pipeline_id" text NOT NULL,
  "default_lead_source" text NOT NULL,
  "assigned_expert" text NOT NULL,
  "submit_button_label" text NOT NULL,
  "submissions_count" bigint NOT NULL,
  "is_active" boolean NOT NULL,
  "created_at" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_web_forms_fields" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" bigint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "key" text NOT NULL,
  "label" text NOT NULL,
  "required" boolean NOT NULL,
  "type" text NOT NULL CHECK ("type" IN ('text', 'tel', 'textarea', 'select')),
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists_web_forms" ("row_id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."settings_lists_surveys" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "trigger_event" text NOT NULL CHECK ("trigger_event" IN ('after_order_delivery', 'after_ticket_closed', 'manual_sms')),
  "question_text" text NOT NULL,
  "scale_type" text NOT NULL CHECK ("scale_type" IN ('csat_5', 'nps_10')),
  "is_active" boolean NOT NULL,
  "responses_count" bigint NOT NULL,
  "average_score" numeric NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_survey_responses" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "survey_id" text NOT NULL,
  "survey_title" text NOT NULL,
  "customer_name" text NOT NULL,
  "score" numeric NOT NULL,
  "max_score" numeric NOT NULL,
  "comment" text,
  "created_at" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_product_units" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."settings_lists_product_categories" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."settings_lists_note_templates" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "category" text NOT NULL,
  "content" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."settings_lists_payment_settings_bank_accounts" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "bank_name" text NOT NULL,
  "account_owner" text NOT NULL,
  "card_number" text NOT NULL,
  "sheba_number" text NOT NULL,
  "account_number" text,
  "is_default" boolean NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."settings_lists" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."price_lists" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "code" text NOT NULL,
  "name" text NOT NULL,
  "description" text NOT NULL,
  "discount_percent_from_base" numeric NOT NULL,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "is_default" boolean,
  "is_active" boolean NOT NULL,
  "last_source" text NOT NULL CHECK ("last_source" IN ('manual', 'excel', 'accounting_api')),
  "last_synced_at" text NOT NULL,
  "updated_at" text NOT NULL,
  UNIQUE ("code")
);

CREATE TABLE crm."price_list_items" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "sku" text NOT NULL,
  "accounting_code" text,
  "title" text NOT NULL,
  "category" text NOT NULL,
  "unit" text NOT NULL,
  "stock_quantity" numeric NOT NULL,
  "base_price" numeric NOT NULL,
  "description" text,
  "is_active" boolean NOT NULL,
  "updated_at" text NOT NULL,
  UNIQUE ("sku")
);

CREATE TABLE crm."price_list_items_prices" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "map_key" text NOT NULL,
  "value" numeric NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."price_list_items" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","map_key")
);

CREATE TABLE crm."customer_special_prices" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "contact_id" text NOT NULL,
  "sku" text NOT NULL,
  "title" text NOT NULL,
  "special_price" numeric NOT NULL,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "min_qty" numeric,
  "valid_until_jalali" text,
  "approved_by" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."price_history" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "sku" text NOT NULL,
  "price_list_id" text,
  "old_price" numeric NOT NULL,
  "new_price" numeric NOT NULL,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "source" text NOT NULL CHECK ("source" IN ('manual', 'excel', 'accounting_api')),
  "changed_by" text NOT NULL,
  "changed_at" text NOT NULL
);

CREATE TABLE crm."contacts" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "source_system" text CHECK ("source_system" IN ('sanatpish', 'crm', 'excel')),
  "external_id" text,
  "external_revision" bigint,
  "approved_b2_b" boolean,
  "approval_status" text,
  "current_debt" numeric,
  "last_external_sync_at" text,
  "name" text NOT NULL,
  "type" text NOT NULL CHECK ("type" IN ('person', 'company')),
  "company_name" text,
  "mobile" text,
  "email" text,
  "phone" text,
  "customer_code" text,
  "accounting_code" text,
  "national_or_economic_id" text,
  "city" text,
  "address" text,
  "description" text,
  "role" text,
  "field_of_activity" text,
  "owner" text NOT NULL,
  "visibility_permission" text,
  "price_list_id" text,
  "grade_code" text,
  "commercial_data_status" text NOT NULL DEFAULT 'not_linked' CHECK ("commercial_data_status" IN ('not_linked', 'linked', 'needs_review')),
  "commercial_data_synced_at" text,
  "payment_profile_default_method" text NOT NULL CHECK ("payment_profile_default_method" IN ('cash', 'credit', 'check')),
  "payment_profile_cash_discount_percent" numeric NOT NULL,
  "payment_profile_credit_limit" numeric NOT NULL,
  "payment_profile_credit_used" numeric NOT NULL,
  "payment_profile_credit_term_days" bigint NOT NULL,
  "payment_profile_check_limit" numeric NOT NULL,
  "payment_profile_check_max_days" bigint NOT NULL,
  "payment_profile_active_checks_count" bigint NOT NULL,
  "payment_profile_active_checks_amount" numeric NOT NULL,
  "payment_profile_notes" text,
  "portal_account_enabled" boolean NOT NULL,
  "portal_account_site_url" text NOT NULL,
  "portal_account_username" text NOT NULL,
  "portal_account_portal_user_id" text,
  "portal_account_invite_token_hash" text,
  "portal_account_status" text NOT NULL CHECK ("portal_account_status" IN ('not_created', 'active', 'suspended')),
  "portal_account_activated_at" text,
  "portal_account_last_synced_at" text,
  "created_at_date" text NOT NULL,
  "raw_date" text NOT NULL,
  "updated_at" text NOT NULL,
  "accent_color" text CHECK ("accent_color" IN ('teal', 'salmon')),
  "is_starred" boolean,
  "recurring_followup_enabled" boolean,
  "recurring_followup_interval_days" bigint,
  "recurring_followup_next_due_date" text,
  "recurring_followup_next_due_raw_date" text,
  "recurring_followup_last_completed_at" text,
  "recurring_followup_note" text,
  "recurring_followup_owner_user_id" text,
  "recurring_followup_owner_name" text,
  "recurring_followup_updated_at" text
);

CREATE TABLE crm."contacts_categories" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."contacts" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."contacts_payment_profile_allowed_methods" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL CHECK ("value" IN ('cash', 'credit', 'check')),
  FOREIGN KEY ("parent_id") REFERENCES crm."contacts" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."contacts_custom_fields" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "field_key" text NOT NULL,
  "text_value" text,
  "number_value" numeric,
  "date_value" date,
  "boolean_value" boolean,
  FOREIGN KEY ("parent_id") REFERENCES crm."contacts" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","field_key"),
  CHECK (num_nonnulls("text_value","number_value","date_value","boolean_value") <= 1)
);

CREATE TABLE crm."customer_addresses" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "contact_id" text NOT NULL,
  "label" text NOT NULL,
  "city" text,
  "address" text NOT NULL,
  "postal_code" text,
  "location_coords" text,
  "recipient_name" text,
  "recipient_phone" text,
  "is_default" boolean
);

CREATE TABLE crm."customer_related_persons" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "contact_id" text NOT NULL,
  "full_name" text NOT NULL,
  "role_title" text NOT NULL CHECK ("role_title" IN ('buyer', 'technical', 'finance_manager', 'ceo', 'warehouse', 'other')),
  "role_label" text NOT NULL,
  "mobile" text,
  "email" text,
  "note" text
);

CREATE TABLE crm."customer_merge_logs" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "primary_contact_id" text NOT NULL,
  "merged_contact_id" text NOT NULL,
  "merged_contact_name" text NOT NULL,
  "transferred_counts_deals" bigint NOT NULL,
  "transferred_counts_proformas" bigint NOT NULL,
  "transferred_counts_orders" bigint NOT NULL,
  "transferred_counts_invoices" bigint NOT NULL,
  "transferred_counts_events" bigint NOT NULL,
  "merged_by" text NOT NULL,
  "reason" text,
  "created_at" text NOT NULL
);

CREATE TABLE crm."pipelines" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "name" text NOT NULL,
  "deal_success_rate" boolean,
  "rotten_rate_all" boolean
);

CREATE TABLE crm."pipelines_stages" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "order" bigint NOT NULL,
  "description" text,
  "success_rate" numeric,
  "stagnant_indicator" boolean,
  "rotten_indicator" boolean,
  FOREIGN KEY ("parent_id") REFERENCES crm."pipelines" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."deals" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "code" numeric NOT NULL,
  "title" text NOT NULL,
  "contact_id" text,
  "customer_name" text NOT NULL,
  "company_name" text,
  "price_list_id" text,
  "grade_code" text,
  "payment_method" text CHECK ("payment_method" IN ('cash', 'credit', 'check')),
  "amount" numeric NOT NULL,
  "currency" text NOT NULL,
  "stage_id" text NOT NULL,
  "stage_name" text,
  "pipeline_id" text NOT NULL,
  "pipeline_name" text,
  "status" text NOT NULL CHECK ("status" IN ('Won', 'Lost', 'Pending')),
  "source" text CHECK ("source" IN ('manual', 'website_sanatpish', 'sms')),
  "accounting_sync_status" text CHECK ("accounting_sync_status" IN ('not_synced', 'synced', 'error')),
  "accounting_invoice_no" text,
  "has_warning" boolean,
  "warning_reason" text,
  "created_at" text NOT NULL,
  "updated_at" text,
  "expected_close_date" text,
  "phone" text,
  "email" text,
  "owner" text,
  "creator" text,
  "lead_source" text,
  "next_activity_note" text,
  "address" text,
  "field_of_activity" text,
  "postal_code" text,
  "visibility_permission" text CHECK ("visibility_permission" IN ('responsible_only', 'all_users')),
  "notes" text,
  "description" text,
  "products" text,
  "buyer_info_id" text,
  "buyer_info_name" text,
  "buyer_info_is_new" boolean,
  "buyer_info_company" text,
  "buyer_info_mobile" text,
  "buyer_info_email" text,
  "buyer_info_phone" text,
  "buyer_info_send_sms" boolean,
  "buyer_info_customer_code" text,
  "buyer_info_landline" text,
  "buyer_info_description" text,
  "buyer_info_role" text,
  "buyer_info_field_of_activity" text,
  "buyer_info_owner" text,
  "buyer_info_price_list_id" text,
  "buyer_info_grade_code" text,
  "buyer_info_payment_profile_default_method" text CHECK ("buyer_info_payment_profile_default_method" IN ('cash', 'credit', 'check')),
  "buyer_info_payment_profile_cash_discount_percent" numeric,
  "buyer_info_payment_profile_credit_limit" numeric,
  "buyer_info_payment_profile_credit_used" numeric,
  "buyer_info_payment_profile_credit_term_days" bigint,
  "buyer_info_payment_profile_check_limit" numeric,
  "buyer_info_payment_profile_check_max_days" bigint,
  "buyer_info_payment_profile_active_checks_count" bigint,
  "buyer_info_payment_profile_active_checks_amount" numeric,
  "buyer_info_payment_profile_notes" text,
  "is_contact_deleted" boolean,
  "next_activity_type" text CHECK ("next_activity_type" IN ('call', 'meeting', 'task', 'email')),
  "next_activity_title" text,
  "next_activity_due_date" text,
  "next_activity_overdue" boolean,
  "website_order_id" text,
  "lost_reason" text
);

CREATE TABLE crm."deals_tags" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."deals" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."deals_product_list" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "code" text,
  "price" numeric NOT NULL,
  "quantity" numeric NOT NULL,
  "unit" text,
  "description" text,
  "discount" numeric,
  "discount_type" text CHECK ("discount_type" IN ('amount', 'percent')),
  "tax" numeric,
  "final_price" numeric,
  FOREIGN KEY ("parent_id") REFERENCES crm."deals" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."deals_buyer_info_categories" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."deals" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."deals_buyer_info_payment_profile_allowed_methods" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL CHECK ("value" IN ('cash', 'credit', 'check')),
  FOREIGN KEY ("parent_id") REFERENCES crm."deals" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."deals_activities" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "note" text NOT NULL,
  "date" text NOT NULL,
  "is_done" boolean,
  FOREIGN KEY ("parent_id") REFERENCES crm."deals" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."deals_custom_fields" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "field_key" text NOT NULL,
  "text_value" text,
  "number_value" numeric,
  "date_value" date,
  "boolean_value" boolean,
  FOREIGN KEY ("parent_id") REFERENCES crm."deals" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","field_key"),
  CHECK (num_nonnulls("text_value","number_value","date_value","boolean_value") <= 1)
);

CREATE TABLE crm."deals_related_users" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."deals" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."inquiries" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "code" text NOT NULL,
  "source_system" text NOT NULL CHECK ("source_system" IN ('sanatpish', 'crm', 'forza')),
  "external_id" text,
  "dedupe_key" text,
  "channel" text NOT NULL CHECK ("channel" IN ('website_sanatpish', 'in_person', 'phone', 'exhibition', 'referral', 'messenger', 'social', 'accounting', 'forza', 'manual')),
  "contact_id" text,
  "customer_name" text NOT NULL,
  "company_name" text,
  "phone" text,
  "assigned_user_id" text,
  "assigned_expert" text,
  "priority" text NOT NULL CHECK ("priority" IN ('low', 'normal', 'high', 'urgent')),
  "status" text NOT NULL CHECK ("status" IN ('new', 'reviewing', 'technical_check', 'supply_check', 'pricing', 'proforma_ready', 'converted', 'cancelled')),
  "notes" text,
  "sla_deadline_at" text NOT NULL,
  "deal_id" text,
  "proforma_id" text,
  "sepidar_document_id" text,
  "sepidar_document_number" text,
  "sepidar_pdf_url" text,
  "sepidar_document_synced_at" text,
  "customer_decision" text CHECK ("customer_decision" IN ('accepted', 'rejected')),
  "customer_decision_at" text,
  "created_by" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL,
  "revision" bigint NOT NULL
);

CREATE TABLE crm."inquiries_items" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "sku" text NOT NULL,
  "accounting_code" text,
  "vitrin_code" text,
  "brand" text,
  "size" text,
  "model" text,
  "technical_specs" text,
  "title" text NOT NULL,
  "quantity" numeric NOT NULL,
  "unit" text NOT NULL,
  "unit_price" numeric NOT NULL,
  "discount_percent" numeric,
  "total_price" numeric NOT NULL,
  "price_source" text NOT NULL CHECK ("price_source" IN ('manual', 'price_list', 'sanatpish_catalog')),
  "note" text,
  FOREIGN KEY ("parent_id") REFERENCES crm."inquiries" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."inquiries_attachments" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "name" text NOT NULL,
  "url" text,
  "size_bytes" bigint,
  FOREIGN KEY ("parent_id") REFERENCES crm."inquiries" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."inquiries_history" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "action" text NOT NULL,
  "actor" text NOT NULL,
  "timestamp" text NOT NULL,
  "note" text,
  FOREIGN KEY ("parent_id") REFERENCES crm."inquiries" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."orders" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "order_number" text NOT NULL,
  "source_system" text NOT NULL CHECK ("source_system" IN ('sanatpish', 'crm')),
  "external_order_id" text,
  "channel" text NOT NULL CHECK ("channel" IN ('website_sanatpish', 'in_person', 'phone', 'exhibition', 'referral', 'messenger', 'social', 'accounting', 'forza', 'manual')),
  "contact_id" text,
  "customer_name" text NOT NULL,
  "company_name" text,
  "phone" text,
  "deal_id" text,
  "proforma_id" text,
  "proforma_serial" bigint,
  "final_invoice_id" text,
  "assigned_user_id" text,
  "assigned_expert" text,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "subtotal" numeric NOT NULL,
  "discount" numeric NOT NULL,
  "tax_enabled" boolean NOT NULL,
  "tax_percent" numeric NOT NULL,
  "tax_amount" numeric NOT NULL,
  "shipping_cost" numeric NOT NULL,
  "payable_amount" numeric NOT NULL,
  "payment_terms_summary" text NOT NULL,
  "payment_method" text NOT NULL CHECK ("payment_method" IN ('cash', 'bank_transfer', 'credit', 'check', 'installment', 'mixed', 'agreed')),
  "financial_status" text NOT NULL CHECK ("financial_status" IN ('unpaid', 'pending_verification', 'partially_paid', 'credit_approved', 'paid')),
  "supply_status" text NOT NULL CHECK ("supply_status" IN ('pending_check', 'checking', 'shortage', 'procuring', 'partial_ready', 'ready')),
  "shipping_status" text NOT NULL CHECK ("shipping_status" IN ('not_shipped', 'preparing', 'ready_to_ship', 'partially_shipped', 'shipped', 'delivered', 'delayed')),
  "status" text NOT NULL CHECK ("status" IN ('draft', 'confirmed', 'in_progress', 'completed', 'cancelled', 'returned')),
  "price_locked" boolean NOT NULL,
  "requested_delivery_date" text,
  "agreed_delivery_date" text,
  "actual_delivery_date" text,
  "recipient_name" text,
  "recipient_phone" text,
  "delivery_address" text,
  "delivery_location" text,
  "notes" text,
  "created_by" text NOT NULL,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL,
  "revision" bigint NOT NULL,
  UNIQUE ("order_number")
);

CREATE TABLE crm."orders_items" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "sku" text NOT NULL,
  "accounting_code" text,
  "vitrin_code" text,
  "brand" text,
  "size" text,
  "model" text,
  "technical_specs" text,
  "title" text NOT NULL,
  "quantity" numeric NOT NULL,
  "unit" text NOT NULL,
  "unit_price" numeric NOT NULL,
  "discount_percent" numeric,
  "total_price" numeric NOT NULL,
  "price_source" text NOT NULL CHECK ("price_source" IN ('manual', 'price_list', 'sanatpish_catalog')),
  "note" text,
  "supplied_quantity" numeric NOT NULL,
  "shipped_quantity" numeric NOT NULL,
  "returned_quantity" numeric NOT NULL,
  "supply_status" text NOT NULL CHECK ("supply_status" IN ('available', 'needs_check', 'reserved', 'shortage', 'needs_procurement', 'procuring', 'ready_for_delivery', 'out_of_stock')),
  FOREIGN KEY ("parent_id") REFERENCES crm."orders" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."orders_payment_legs" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "method" text NOT NULL CHECK ("method" IN ('cash', 'bank_transfer', 'credit', 'check', 'installment', 'agreed')),
  "amount" numeric NOT NULL,
  "due_date_jalali" text,
  "reference_no" text,
  "cheque_no" text,
  "bank_name" text,
  "note" text,
  "status" text NOT NULL CHECK ("status" IN ('pending', 'verified', 'rejected')),
  FOREIGN KEY ("parent_id") REFERENCES crm."orders" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."orders_history" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "action" text NOT NULL,
  "actor" text NOT NULL,
  "timestamp" text NOT NULL,
  "note" text,
  FOREIGN KEY ("parent_id") REFERENCES crm."orders" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."payments" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "code" text NOT NULL,
  "contact_id" text,
  "customer_name" text NOT NULL,
  "order_id" text,
  "proforma_id" text,
  "invoice_id" text,
  "method" text NOT NULL CHECK ("method" IN ('cash', 'bank_transfer', 'credit', 'check', 'installment', 'mixed', 'agreed')),
  "amount" numeric NOT NULL,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "reference_number" text,
  "bank_name" text,
  "paid_date_jalali" text NOT NULL,
  "data_source" text NOT NULL CHECK ("data_source" IN ('crm_manual', 'crm_temp', 'accounting_verified')),
  "verification_status" text NOT NULL CHECK ("verification_status" IN ('pending', 'approved', 'rejected')),
  "verified_by_user_id" text,
  "verified_by_name" text,
  "verified_at" text,
  "decision_reason" text,
  "notes" text,
  "created_by" text NOT NULL,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL,
  "revision" bigint NOT NULL
);

CREATE TABLE crm."payments_legs" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "method" text NOT NULL CHECK ("method" IN ('cash', 'bank_transfer', 'credit', 'check', 'installment', 'agreed')),
  "amount" numeric NOT NULL,
  "due_date_jalali" text,
  "reference_no" text,
  "cheque_no" text,
  "bank_name" text,
  "note" text,
  "status" text NOT NULL CHECK ("status" IN ('pending', 'verified', 'rejected')),
  FOREIGN KEY ("parent_id") REFERENCES crm."payments" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."cheques" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "kind" text NOT NULL CHECK ("kind" IN ('cheque', 'installment')),
  "contact_id" text,
  "customer_name" text NOT NULL,
  "order_id" text,
  "payment_id" text,
  "cheque_number" text,
  "sayyad_id" text,
  "bank_name" text,
  "amount" numeric NOT NULL,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "due_date_jalali" text NOT NULL,
  "due_date_iso" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('pending', 'cleared', 'bounced', 'overdue', 'cancelled')),
  "data_source" text NOT NULL CHECK ("data_source" IN ('crm_manual', 'accounting_verified')),
  "notes" text,
  "created_by" text NOT NULL,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."credit_reservations" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "contact_id" text NOT NULL,
  "customer_name" text NOT NULL,
  "order_id" text,
  "proforma_id" text,
  "amount" numeric NOT NULL,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "status" text NOT NULL CHECK ("status" IN ('reserved', 'consumed', 'released')),
  "approved_by" text,
  "note" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."supply_requests" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "code" text NOT NULL,
  "order_id" text,
  "inquiry_id" text,
  "proforma_id" text,
  "sku" text NOT NULL,
  "title" text NOT NULL,
  "requested_qty" numeric NOT NULL,
  "available_qty" numeric,
  "reserved_qty" numeric,
  "status" text NOT NULL CHECK ("status" IN ('needs_check', 'available', 'reserved', 'shortage', 'needs_procurement', 'procuring', 'ready_for_delivery', 'out_of_stock')),
  "stock_source" text NOT NULL CHECK ("stock_source" IN ('crm_unverified', 'warehouse_checked', 'accounting_synced')),
  "reservation_expires_at" text,
  "expected_supply_date" text,
  "supplier_name" text,
  "requested_by" text NOT NULL,
  "responded_by" text,
  "response_note" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."shipments" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "code" text NOT NULL,
  "order_id" text NOT NULL,
  "order_number" text NOT NULL,
  "contact_id" text,
  "customer_name" text NOT NULL,
  "method" text NOT NULL CHECK ("method" IN ('in_person_pickup', 'courier', 'freight', 'post', 'company_van', 'other')),
  "carrier_name" text,
  "tracking_code" text,
  "parcel_number" text,
  "shipping_cost" numeric NOT NULL,
  "recipient_name" text NOT NULL,
  "recipient_phone" text NOT NULL,
  "delivery_address" text NOT NULL,
  "delivery_location" text,
  "requested_delivery_date" text,
  "agreed_delivery_date" text,
  "actual_delivered_date" text,
  "status" text NOT NULL CHECK ("status" IN ('preparing', 'ready', 'in_transit', 'delivered', 'delayed', 'cancelled')),
  "delay_reason" text,
  "receipt_note" text,
  "is_partial" boolean NOT NULL,
  "created_by" text NOT NULL,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."shipments_items" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "order_item_id" text NOT NULL,
  "sku" text NOT NULL,
  "title" text NOT NULL,
  "quantity" numeric NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."shipments" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."returns" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "code" text NOT NULL,
  "type" text NOT NULL CHECK ("type" IN ('inquiry_cancel', 'proforma_cancel', 'order_cancel', 'partial_return', 'full_return', 'exchange')),
  "order_id" text,
  "order_number" text,
  "proforma_id" text,
  "invoice_id" text,
  "contact_id" text,
  "customer_name" text NOT NULL,
  "reason_category" text NOT NULL CHECK ("reason_category" IN ('defect', 'mismatch', 'customer_change', 'shipping_damage', 'delay', 'other')),
  "reason_details" text NOT NULL,
  "technical_inspection_note" text,
  "resolution" text NOT NULL CHECK ("resolution" IN ('pending', 'exchange', 'refund_requested', 'accounting_credit_note', 'rejected')),
  "status" text NOT NULL CHECK ("status" IN ('open', 'inspecting', 'approved', 'rejected', 'completed')),
  "refund_amount" numeric,
  "satisfaction_followup_note" text,
  "created_by" text NOT NULL,
  "decided_by" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."returns_items" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "sku" text NOT NULL,
  "title" text NOT NULL,
  "quantity" numeric NOT NULL,
  "unit_price" numeric NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."returns" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."activities" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "title" text NOT NULL,
  "type" text NOT NULL CHECK ("type" IN ('call', 'incoming_call', 'meeting', 'in_person_visit', 'price_followup', 'proforma_followup', 'payment_followup', 'credit_followup', 'supply_followup', 'shipping_followup', 'factory_visit', 'after_sales', 'internal_task', 'message', 'invoice', 'shipping', 'financial', 'note')),
  "date" text NOT NULL,
  "raw_date" text NOT NULL,
  "time" text,
  "duration_minutes" bigint,
  "priority" text NOT NULL CHECK ("priority" IN ('low', 'normal', 'high')),
  "is_done" boolean NOT NULL,
  "outcome" text,
  "description" text,
  "owner_user_id" text,
  "owner" text NOT NULL,
  "contact_id" text,
  "person_name" text,
  "person_mobile" text,
  "company_name" text,
  "deal_id" text,
  "deal_title" text,
  "order_id" text,
  "proforma_id" text,
  "has_reminder" boolean,
  "is_recurring" boolean,
  "recurrence_pattern" text CHECK ("recurrence_pattern" IN ('none', 'daily', 'weekly', 'monthly')),
  "created_by" text NOT NULL,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."notifications" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "user_id" text,
  "title" text NOT NULL,
  "body" text,
  "severity" text NOT NULL CHECK ("severity" IN ('info', 'warning', 'urgent')),
  "target_module" text,
  "related_entity_id" text,
  "is_read" boolean NOT NULL,
  "created_at" text NOT NULL
);

CREATE TABLE crm."support_tickets" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "code" text NOT NULL,
  "contact_id" text,
  "customer_name" text NOT NULL,
  "channel" text NOT NULL CHECK ("channel" IN ('website_sanatpish', 'in_person', 'phone', 'exhibition', 'referral', 'messenger', 'social', 'accounting', 'forza', 'manual')),
  "subject" text NOT NULL,
  "description" text NOT NULL,
  "priority" text NOT NULL CHECK ("priority" IN ('low', 'normal', 'high', 'urgent')),
  "status" text NOT NULL CHECK ("status" IN ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
  "assigned_expert" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."support_tickets_messages" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "sender" text NOT NULL,
  "body" text NOT NULL,
  "timestamp" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."support_tickets" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."sms_messages" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "recipient_name" text NOT NULL,
  "recipient_mobile" text NOT NULL,
  "recipient_company" text,
  "recipient_id" text,
  "sender_number" text NOT NULL,
  "message" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('delivered', 'sent', 'queued', 'failed')),
  "status_text" text NOT NULL,
  "date" text NOT NULL,
  "time" text NOT NULL,
  "parts_count" bigint NOT NULL,
  "cost" numeric NOT NULL,
  "sender_user" text NOT NULL,
  "deal_title" text,
  "deal_id" text,
  "batch_id" text,
  "failure_reason" text,
  "provider_message_id" text,
  "category" text CHECK ("category" IN ('service', 'promotional'))
);

CREATE TABLE crm."sms_received" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "sender_mobile" text NOT NULL,
  "sender_name" text,
  "sender_company" text,
  "sender_contact_id" text,
  "receiver_number" text,
  "message" text NOT NULL,
  "date" text NOT NULL,
  "time" text NOT NULL,
  "is_read" boolean NOT NULL,
  "converted_to_deal" boolean,
  "deal_id" text,
  "receiver_line" text,
  "converted_to_deal_id" text,
  "converted_to_deal_title" text
);

CREATE TABLE crm."sms_templates" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "title" text NOT NULL,
  "category" text NOT NULL,
  "message" text NOT NULL,
  "parts_count" bigint NOT NULL,
  "characters_count" bigint NOT NULL,
  "usage_count" bigint
);

CREATE TABLE crm."sms_templates_tags" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."sms_templates" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."sms_lines" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "number" text NOT NULL,
  "provider" text NOT NULL,
  "type" text NOT NULL CHECK ("type" IN ('service', 'promotional')),
  "status" text NOT NULL CHECK ("status" IN ('active', 'pending')),
  "name" text NOT NULL,
  "is_default" boolean
);

CREATE TABLE crm."sms_automation_rules" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "title" text NOT NULL,
  "pipeline_id" text NOT NULL,
  "pipeline_name" text NOT NULL,
  "stage_id" text NOT NULL,
  "stage_name" text NOT NULL,
  "template_id" text,
  "template_title" text,
  "message" text NOT NULL,
  "sender_number" text NOT NULL,
  "is_active" boolean NOT NULL,
  "send_to" text NOT NULL CHECK ("send_to" IN ('buyer', 'owner', 'custom'))
);

CREATE TABLE crm."sms_gateway_config" (
  "id" smallint DEFAULT 1 PRIMARY KEY NOT NULL CHECK ("id" = 1),
  "provider" text NOT NULL CHECK ("provider" IN ('kavenegar', 'melipayamak', 'farazsms', 'smsir', 'custom_http')),
  "provider_label" text NOT NULL,
  "api_key_ref" text,
  "username" text,
  "password_ref" text,
  "default_sender_line" text NOT NULL,
  "base_url" text,
  "custom_send_url_template" text,
  "custom_method" text CHECK ("custom_method" IN ('GET', 'POST')),
  "custom_body_template" text,
  "custom_balance_url" text,
  "webhook_secret_ref" text,
  "is_connected" boolean NOT NULL,
  "last_balance_rials" numeric NOT NULL,
  "last_balance_sms_count" bigint NOT NULL,
  "estimated_cost_per_part_rials" numeric NOT NULL,
  "last_checked_at" text,
  "last_error" text,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."sms_gateway_config_custom_headers_json_headers" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "header_name" text NOT NULL,
  "value_template" text,
  "secret_ref" text,
  FOREIGN KEY ("parent_id") REFERENCES crm."sms_gateway_config" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","header_name")
);

CREATE TABLE crm."daily_tasks" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "title" text NOT NULL,
  "description" text,
  "assigned_to_user_id" text NOT NULL,
  "assigned_to_name" text NOT NULL,
  "assigned_by_user_id" text NOT NULL,
  "assigned_by_name" text NOT NULL,
  "due_date_jalali" text NOT NULL,
  "due_raw_date" text NOT NULL,
  "priority" text NOT NULL CHECK ("priority" IN ('low', 'normal', 'high', 'urgent')),
  "status" text NOT NULL CHECK ("status" IN ('todo', 'in_progress', 'completed', 'blocked')),
  "completion_report" text,
  "completed_at" text,
  "contact_id" text,
  "contact_name" text,
  "deal_id" text,
  "deal_title" text,
  "order_id" text,
  "proforma_id" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."cards" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "title" text NOT NULL,
  "description" text,
  "pipeline_id" text NOT NULL,
  "pipeline_name" text NOT NULL,
  "stage_id" text NOT NULL,
  "stage_name" text NOT NULL,
  "owner" text NOT NULL,
  "owner_user_id" text,
  "person_name" text,
  "company_name" text,
  "related_deal_title" text,
  "related_deal_id" text,
  "due_date" text,
  "due_time" text,
  "has_warning" boolean,
  "created_at" text NOT NULL,
  "updated_at" text
);

CREATE TABLE crm."card_pipelines" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "name" text NOT NULL,
  "rotten_rate_all" boolean NOT NULL,
  "warning_limit" boolean NOT NULL,
  "updated_at" text
);

CREATE TABLE crm."card_pipelines_stages" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "title" text NOT NULL,
  "order" bigint NOT NULL,
  "description" text NOT NULL,
  "stagnant_indicator" boolean NOT NULL,
  "rotten_indicator" boolean NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."card_pipelines" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."automation_rules" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "name" text NOT NULL,
  "description" text NOT NULL,
  "trigger_event" text NOT NULL CHECK ("trigger_event" IN ('site_inquiry_created', 'inquiry_sla_overdue', 'proforma_expiring_soon', 'inactive_customer', 'order_shortage_detected', 'payment_pending_verification', 'discount_over_limit', 'shipment_delayed', 'cheque_due_soon')),
  "condition_threshold_hours" numeric,
  "condition_inactive_days" bigint,
  "action_type" text NOT NULL CHECK ("action_type" IN ('assign_expert', 'notify_manager', 'create_activity', 'notify_department', 'queue_sms')),
  "target_role_code" text,
  "target_expert_name" text,
  "action_message_template" text NOT NULL,
  "is_active" boolean NOT NULL,
  "execution_count" bigint NOT NULL,
  "last_run_at" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."automation_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "rule_id" text NOT NULL,
  "rule_name" text NOT NULL,
  "dedupe_key" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('executed', 'skipped_duplicate', 'error')),
  "summary" text NOT NULL,
  "executed_at" text NOT NULL,
  UNIQUE ("dedupe_key")
);

CREATE TABLE crm."sales_goals" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "user_id" text,
  "user_name" text NOT NULL,
  "department_id" text,
  "department_name" text,
  "metric_type" text NOT NULL CHECK ("metric_type" IN ('revenue', 'new_customers', 'deals_won', 'conversion_rate', 'response_speed_hours', 'activities')),
  "target_value" numeric NOT NULL,
  "period_label" text NOT NULL,
  "currency" text CHECK ("currency" IN ('IRR', 'TOMAN')),
  "notes" text,
  "created_by" text NOT NULL,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."commission_rules" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "name" text NOT NULL,
  "rate_percent" numeric NOT NULL,
  "basis" text NOT NULL CHECK ("basis" IN ('collected_sales', 'confirmed_sales', 'profit_margin')),
  "brand_filter" text,
  "category_filter" text,
  "exclude_cancelled_and_returned" boolean NOT NULL,
  "is_active" boolean NOT NULL,
  "created_at" text NOT NULL
);

CREATE TABLE crm."commission_records" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "user_id" text,
  "user_name" text NOT NULL,
  "period_label" text NOT NULL,
  "order_id" text,
  "invoice_id" text,
  "base_amount" numeric NOT NULL,
  "rate_percent" numeric NOT NULL,
  "commission_amount" numeric NOT NULL,
  "currency" text NOT NULL CHECK ("currency" IN ('IRR', 'TOMAN')),
  "status" text NOT NULL CHECK ("status" IN ('calculated', 'approved', 'paid', 'voided_return')),
  "approved_by" text,
  "paid_at" text,
  "note" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."factories" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "contact_id" text NOT NULL,
  "name" text NOT NULL,
  "branch_or_city" text,
  "industry_type" text,
  "address" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."factories_machines" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "hall_name" text,
  "production_line_name" text NOT NULL,
  "line_type" text,
  "machine_name" text NOT NULL,
  "model" text,
  "manufacturer" text,
  "serial_number" text,
  "nameplate_ref" text,
  "created_at" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."factories" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."factories_machines_parts" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" bigint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "part_name" text NOT NULL,
  "part_type" text NOT NULL CHECK ("part_type" IN ('belt', 'pulley', 'bearing', 'seal', 'chain', 'other')),
  "sku" text,
  "technical_specs" text NOT NULL,
  "replacement_interval_days" bigint NOT NULL,
  "quantity_per_unit" numeric NOT NULL,
  "is_critical_or_rare" boolean NOT NULL,
  "last_purchased_at" text,
  "next_estimated_need_at" text,
  "notes" text,
  FOREIGN KEY ("parent_id") REFERENCES crm."factories_machines" ("row_id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."factories_machines_parts_allowed_brands" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" bigint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."factories_machines_parts" ("row_id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."factories_machines_maintenance_logs" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" bigint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "date_jalali" text NOT NULL,
  "issue" text NOT NULL,
  "action" text NOT NULL,
  "actor" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."factories_machines" ("row_id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."forza_records" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "contact_id" text,
  "customer_name" text,
  "machine_id" text,
  "event_type" text NOT NULL CHECK ("event_type" IN ('image_identification', 'belt_marking_ocr', 'cross_reference', 'engineering_selection', 'failure_analysis', 'nameplate_recognition')),
  "detected_code" text,
  "summary" text NOT NULL,
  "source_system" text NOT NULL CHECK ("source_system" IN ('forza_webhook', 'crm_manual')),
  "external_event_id" text,
  "created_at" text NOT NULL
);

CREATE TABLE crm."forza_records_recommended_skus" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."forza_records" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."departments" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "name" text NOT NULL,
  "code" text NOT NULL,
  "manager_user_id" text,
  "description" text,
  "is_active" boolean NOT NULL,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL,
  UNIQUE ("code")
);

CREATE TABLE crm."roles" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "code" text NOT NULL,
  "name" text NOT NULL,
  "description" text NOT NULL,
  "is_system" boolean NOT NULL,
  "default_data_scope" text NOT NULL CHECK ("default_data_scope" IN ('own', 'department', 'assigned', 'all')),
  "default_commercial_limits_max_discount_percent" numeric NOT NULL,
  "default_commercial_limits_min_price_percent_of_base" numeric NOT NULL,
  "default_commercial_limits_max_deal_amount" numeric NOT NULL,
  "default_commercial_limits_can_approve_credit" boolean NOT NULL,
  "default_commercial_limits_can_approve_payment" boolean NOT NULL,
  "default_commercial_limits_can_issue_final_invoice" boolean NOT NULL,
  "default_commercial_limits_can_view_financials" boolean NOT NULL,
  "default_commercial_limits_can_view_cost_and_profit" boolean NOT NULL,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL,
  UNIQUE ("code")
);

CREATE TABLE crm."roles_permissions" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "map_key" text NOT NULL CHECK ("map_key" IN ('workspace', 'contacts', 'inquiries', 'deals', 'proformas', 'orders', 'invoices', 'finance', 'price_lists', 'supply', 'shipping', 'returns', 'activities', 'sms', 'reports', 'goals', 'automation', 'industrial', 'staff', 'settings', 'integrations')),
  "value" text NOT NULL CHECK ("value" IN ('view', 'create', 'edit', 'approve', 'cancel', 'archive', 'delete', 'print', 'download', 'export_excel', 'view_financials', 'view_cost_profit', 'edit_price', 'apply_discount', 'approve_credit', 'approve_payment', 'issue_final_invoice')),
  FOREIGN KEY ("parent_id") REFERENCES crm."roles" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","map_key","value")
);

CREATE TABLE crm."staff_users" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "auth_user_id" uuid NOT NULL UNIQUE,
  "full_name" text NOT NULL,
  "username" text NOT NULL,
  "email" text NOT NULL,
  "mobile" text,
  "job_title" text,
  "department_id" text,
  "data_scope" text NOT NULL CHECK ("data_scope" IN ('own', 'department', 'assigned', 'all')),
  "commercial_limits_max_discount_percent" numeric NOT NULL,
  "commercial_limits_min_price_percent_of_base" numeric NOT NULL,
  "commercial_limits_max_deal_amount" numeric NOT NULL,
  "commercial_limits_can_approve_credit" boolean NOT NULL,
  "commercial_limits_can_approve_payment" boolean NOT NULL,
  "commercial_limits_can_issue_final_invoice" boolean NOT NULL,
  "commercial_limits_can_view_financials" boolean NOT NULL,
  "commercial_limits_can_view_cost_and_profit" boolean NOT NULL,
  "is_active" boolean NOT NULL,
  "is_primary_admin" boolean,
  "last_login_at" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL,
  "revision" bigint NOT NULL,
  UNIQUE ("username"),
  UNIQUE ("email")
);

CREATE TABLE crm."staff_users_role_ids" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."staff_users" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."staff_users_permission_overrides" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "map_key" text NOT NULL CHECK ("map_key" IN ('workspace', 'contacts', 'inquiries', 'deals', 'proformas', 'orders', 'invoices', 'finance', 'price_lists', 'supply', 'shipping', 'returns', 'activities', 'sms', 'reports', 'goals', 'automation', 'industrial', 'staff', 'settings', 'integrations')),
  "value" text NOT NULL CHECK ("value" IN ('view', 'create', 'edit', 'approve', 'cancel', 'archive', 'delete', 'print', 'download', 'export_excel', 'view_financials', 'view_cost_profit', 'edit_price', 'apply_discount', 'approve_credit', 'approve_payment', 'issue_final_invoice')),
  FOREIGN KEY ("parent_id") REFERENCES crm."staff_users" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","map_key","value")
);

CREATE TABLE crm."user_sessions" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "user_id" text NOT NULL,
  "auth_session_id" uuid NOT NULL,
  "user_agent" text,
  "ip_address" text,
  "created_at" text NOT NULL,
  "last_active_at" text NOT NULL,
  "expires_at" text NOT NULL,
  "revoked_at" text,
  UNIQUE ("auth_session_id")
);

CREATE TABLE crm."approval_requests" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "type" text NOT NULL CHECK ("type" IN ('discount_limit', 'price_override', 'deal_amount_limit', 'credit_approval', 'payment_confirmation', 'final_invoice_request', 'return_approval')),
  "status" text NOT NULL CHECK ("status" IN ('pending', 'approved', 'rejected')),
  "entity_type" text NOT NULL CHECK ("entity_type" IN ('proforma', 'deal', 'order', 'payment', 'return', 'contact')),
  "entity_id" text NOT NULL,
  "entity_title" text NOT NULL,
  "requested_by_user_id" text NOT NULL,
  "requested_by_name" text NOT NULL,
  "reason" text NOT NULL,
  "requested_value" numeric,
  "allowed_limit" numeric,
  "decision_by_user_id" text,
  "decision_by_name" text,
  "decision_note" text,
  "decided_at" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."audit_logs" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "timestamp" text NOT NULL,
  "created_at" text NOT NULL,
  "user_id" text,
  "user_name" text NOT NULL,
  "action" text NOT NULL,
  "module" text NOT NULL,
  "entity_type" text,
  "entity_id" text,
  "status" text NOT NULL CHECK ("status" IN ('success', 'denied', 'failed')),
  "ip_address" text,
  "reason" text,
  "details" text
);

CREATE TABLE crm."failed_jobs" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "job_type" text NOT NULL CHECK ("job_type" IN ('sanatpish_sync', 'webhook_outbound', 'accounting_push', 'sms_dispatch')),
  "target" text NOT NULL,
  "payload_preview" text NOT NULL,
  "error_message" text NOT NULL,
  "retry_count" bigint NOT NULL,
  "max_retries" numeric NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('pending_retry', 'resolved', 'exhausted')),
  "created_at" text NOT NULL,
  "last_attempt_at" text NOT NULL
);

CREATE TABLE crm."webhook_inbox" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "source_system" text DEFAULT 'sanatpish' NOT NULL,
  "status" text DEFAULT 'received' NOT NULL CHECK ("status" IN ('received','processing','processed','failed')),
  "received_at" timestamptz DEFAULT now() NOT NULL,
  "processed_at" timestamptz,
  "attempts" integer DEFAULT 0 NOT NULL CHECK ("attempts" >= 0),
  "last_error" text
);

CREATE TABLE crm."system_settings" (
  "id" smallint DEFAULT 1 PRIMARY KEY NOT NULL CHECK ("id" = 1),
  "company_name" text NOT NULL,
  "default_currency" text NOT NULL CHECK ("default_currency" IN ('TOMAN', 'IRR')),
  "currency_rounding_policy" text NOT NULL CHECK ("currency_rounding_policy" IN ('round_nearest_integer')),
  "sms_provider_status" text NOT NULL CHECK ("sms_provider_status" IN ('not_connected', 'connected')),
  "sms_provider_name" text,
  "online_gateway_contract_status" text NOT NULL CHECK ("online_gateway_contract_status" IN ('contract_only_not_connected')),
  "updated_at" text NOT NULL
);

CREATE TABLE crm."system_settings_pricing_priority_order" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL CHECK ("value" IN ('customer_special', 'price_list_grade', 'manual_override', 'base_price')),
  FOREIGN KEY ("parent_id") REFERENCES crm."system_settings" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."system_settings_industries" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."system_settings" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."system_settings_customer_types" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."system_settings" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."system_settings_sales_channels" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL CHECK ("id" IN ('website_sanatpish', 'in_person', 'phone', 'exhibition', 'referral', 'messenger', 'social', 'accounting', 'forza', 'manual')),
  "label" text NOT NULL,
  "is_active" boolean NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."system_settings" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."system_settings_shipping_methods" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "label" text NOT NULL,
  "is_active" boolean NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."system_settings" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."accounting_config" (
  "id" smallint DEFAULT 1 PRIMARY KEY NOT NULL CHECK ("id" = 1),
  "provider_name" text NOT NULL,
  "base_url" text NOT NULL,
  "auth_type" text NOT NULL CHECK ("auth_type" IN ('bearer', 'api_key_header', 'basic', 'query_param')),
  "auth_header_name" text NOT NULL,
  "api_key_or_token_ref" text,
  "basic_username" text,
  "endpoints_pull_prices_path" text NOT NULL,
  "endpoints_pull_customer_balance_path" text NOT NULL,
  "endpoints_push_customer_path" text NOT NULL,
  "endpoints_push_invoice_path" text NOT NULL,
  "field_mapping_sku_field" text NOT NULL,
  "field_mapping_title_field" text NOT NULL,
  "field_mapping_unit_field" text NOT NULL,
  "field_mapping_stock_field" text NOT NULL,
  "field_mapping_base_price_field" text NOT NULL,
  "field_mapping_grade_a_field" text NOT NULL,
  "field_mapping_grade_b_field" text NOT NULL,
  "field_mapping_grade_c_field" text NOT NULL,
  "field_mapping_grade_d_field" text NOT NULL,
  "field_mapping_grade_e_field" text NOT NULL,
  "auto_sync_enabled" boolean NOT NULL,
  "sync_interval_minutes" bigint NOT NULL,
  "incoming_webhook_secret_ref" text,
  "last_sync_at" text,
  "last_sync_status" text CHECK ("last_sync_status" IN ('idle', 'success', 'error')),
  "last_sync_message" text
);

CREATE TABLE crm."accounting_logs" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "timestamp" text NOT NULL,
  "direction" text NOT NULL CHECK ("direction" IN ('INBOUND', 'OUTBOUND')),
  "resource" text NOT NULL CHECK ("resource" IN ('price_lists', 'customer', 'invoice', 'balance', 'connection_test')),
  "mode" text NOT NULL CHECK ("mode" IN ('live', 'simulation', 'webhook')),
  "status" text NOT NULL CHECK ("status" IN ('success', 'error')),
  "affected_count" bigint NOT NULL,
  "summary" text NOT NULL,
  "payload_preview" text
);

CREATE TABLE crm."website_integration" (
  "id" smallint DEFAULT 1 PRIMARY KEY NOT NULL CHECK ("id" = 1),
  "site_name" text NOT NULL,
  "site_url" text NOT NULL,
  "framework" text NOT NULL CHECK ("framework" IN ('React')),
  "webhook_url" text NOT NULL,
  "webhook_secret_ref" text
);

CREATE TABLE crm."website_integration_subscribed_events" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."website_integration" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."website_integration_api_keys" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "name" text NOT NULL,
  "preview" text NOT NULL,
  "hash" text NOT NULL,
  "created_at" text NOT NULL,
  "last_used_at" text,
  "is_active" boolean NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."website_integration" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."website_integration_api_keys_scopes" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" bigint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."website_integration_api_keys" ("row_id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."website_integration_webhook_logs" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" smallint NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "id" text NOT NULL,
  "timestamp" text NOT NULL,
  "event" text NOT NULL,
  "target_url" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('delivered', 'queued_demo', 'failed')),
  "http_status" numeric,
  "summary" text NOT NULL,
  "payload_preview" text,
  FOREIGN KEY ("parent_id") REFERENCES crm."website_integration" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position"),
  UNIQUE ("parent_id","id")
);

CREATE TABLE crm."import_logs" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "date" text NOT NULL,
  "row_count" bigint NOT NULL,
  "created_count" bigint NOT NULL,
  "updated_count" bigint NOT NULL,
  "author" text NOT NULL,
  "entity_type" text NOT NULL CHECK ("entity_type" IN ('contacts', 'price_list', 'products', 'companies', 'deals')),
  "target_name" text,
  "status" text NOT NULL CHECK ("status" IN ('انجام شده', 'ناموفق')),
  "file_name" text NOT NULL
);

CREATE TABLE crm."export_logs" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "date" text NOT NULL,
  "entity_type" text NOT NULL,
  "count" bigint NOT NULL,
  "author" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('ready')),
  "file_name" text NOT NULL
);

CREATE TABLE crm."custom_field_definitions" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "entity_type" text NOT NULL CHECK ("entity_type" IN ('contact', 'deal', 'order')),
  "label" text NOT NULL,
  "key" text NOT NULL,
  "field_type" text NOT NULL CHECK ("field_type" IN ('text', 'number', 'date', 'select', 'checkbox')),
  "required" boolean,
  "created_by" text NOT NULL,
  "created_at" text NOT NULL,
  UNIQUE ("key")
);

CREATE TABLE crm."custom_field_definitions_options" (
  "row_id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "parent_id" text NOT NULL,
  "position" integer NOT NULL CHECK ("position" >= 0),
  "value" text NOT NULL,
  FOREIGN KEY ("parent_id") REFERENCES crm."custom_field_definitions" ("id") ON DELETE CASCADE,
  UNIQUE ("parent_id", "position")
);

CREATE TABLE crm."attachments" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "entity_type" text NOT NULL CHECK ("entity_type" IN ('contact', 'deal', 'order', 'proforma')),
  "entity_id" text NOT NULL,
  "file_name" text NOT NULL,
  "stored_file_name" text NOT NULL,
  "mime_type" text NOT NULL,
  "size_bytes" bigint NOT NULL,
  "category" text NOT NULL CHECK ("category" IN ('receipt', 'catalog', 'photo', 'contract', 'waybill', 'other')),
  "note" text,
  "uploaded_by_user_id" text NOT NULL,
  "uploaded_by_name" text NOT NULL,
  "created_at" text NOT NULL
);

CREATE TABLE crm."pinned_records" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "user_id" text NOT NULL,
  "entity_type" text NOT NULL CHECK ("entity_type" IN ('contact', 'deal', 'order', 'proforma')),
  "entity_id" text NOT NULL,
  "title" text NOT NULL,
  "subtitle" text,
  "pinned_at" text NOT NULL,
  UNIQUE ("user_id", "entity_type", "entity_id")
);

CREATE TABLE crm."dossier_notes" (
  "id" text PRIMARY KEY NOT NULL,
  "position" integer NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  "entity_type" text NOT NULL CHECK ("entity_type" IN ('contact', 'deal', 'order', 'proforma')),
  "entity_id" text NOT NULL,
  "content" text NOT NULL,
  "is_pinned" boolean NOT NULL,
  "author_user_id" text NOT NULL,
  "author_name" text NOT NULL,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);

CREATE TABLE crm."website_customer_links" (
  "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "contact_id" text NOT NULL,
  "website_customer_key" text NOT NULL,
  "link_status" text DEFAULT 'pending' NOT NULL CHECK ("link_status" IN ('pending','verified','suspended')),
  "verified_at" timestamptz,
  UNIQUE ("contact_id"),
  UNIQUE ("website_customer_key"),
  FOREIGN KEY ("contact_id") REFERENCES crm.contacts(id) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE crm."website_catalog_links" (
  "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY NOT NULL,
  "price_list_item_id" text NOT NULL,
  "website_sku_id" text NOT NULL,
  "accounting_code" text,
  "vitrin_code" text,
  "verified_at" timestamptz,
  UNIQUE ("price_list_item_id"),
  UNIQUE ("website_sku_id"),
  FOREIGN KEY ("price_list_item_id") REFERENCES crm.price_list_items(id) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE crm."integration_outbox" (
  "id" text PRIMARY KEY NOT NULL,
  "event_type" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" text NOT NULL,
  "destination" text NOT NULL,
  "idempotency_key" text NOT NULL,
  "entity_revision" bigint NOT NULL CHECK ("entity_revision" >= 0),
  "status" text DEFAULT 'pending' NOT NULL CHECK ("status" IN ('pending','processing','delivered','failed')),
  "attempts" integer DEFAULT 0 NOT NULL CHECK ("attempts" >= 0),
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "next_attempt_at" timestamptz DEFAULT now() NOT NULL,
  "delivered_at" timestamptz,
  "last_error" text,
  UNIQUE ("destination","idempotency_key")
);

ALTER TABLE crm."price_list_items_prices" ADD FOREIGN KEY ("map_key") REFERENCES crm.price_lists(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."contacts_custom_fields" ADD FOREIGN KEY ("field_key") REFERENCES crm.custom_field_definitions("key") DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."deals_custom_fields" ADD FOREIGN KEY ("field_key") REFERENCES crm.custom_field_definitions("key") DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."proformas" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."proformas" ADD FOREIGN KEY ("deal_id") REFERENCES crm."deals"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."proformas" ADD FOREIGN KEY ("final_invoice_id") REFERENCES crm."final_invoices"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."proforma_versions" ADD FOREIGN KEY ("proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."final_invoices" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."final_invoices" ADD FOREIGN KEY ("deal_id") REFERENCES crm."deals"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."final_invoices" ADD FOREIGN KEY ("proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."final_invoices" ADD FOREIGN KEY ("order_id") REFERENCES crm."orders"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."customer_events" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."customer_events" ADD FOREIGN KEY ("related_proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."customer_events" ADD FOREIGN KEY ("related_invoice_id") REFERENCES crm."final_invoices"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."customer_events" ADD FOREIGN KEY ("related_deal_id") REFERENCES crm."deals"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."customer_special_prices" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."price_history" ADD FOREIGN KEY ("price_list_id") REFERENCES crm."price_lists"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."contacts" ADD FOREIGN KEY ("price_list_id") REFERENCES crm."price_lists"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."customer_addresses" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."customer_related_persons" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."customer_merge_logs" ADD FOREIGN KEY ("primary_contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."deals" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."deals" ADD FOREIGN KEY ("price_list_id") REFERENCES crm."price_lists"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."inquiries" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."inquiries" ADD FOREIGN KEY ("deal_id") REFERENCES crm."deals"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."inquiries" ADD FOREIGN KEY ("proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."inquiries" ADD FOREIGN KEY ("assigned_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."orders" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."orders" ADD FOREIGN KEY ("deal_id") REFERENCES crm."deals"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."orders" ADD FOREIGN KEY ("proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."orders" ADD FOREIGN KEY ("final_invoice_id") REFERENCES crm."final_invoices"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."orders" ADD FOREIGN KEY ("assigned_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."payments" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."payments" ADD FOREIGN KEY ("proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."payments" ADD FOREIGN KEY ("order_id") REFERENCES crm."orders"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."payments" ADD FOREIGN KEY ("invoice_id") REFERENCES crm."final_invoices"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."payments" ADD FOREIGN KEY ("verified_by_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."cheques" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."cheques" ADD FOREIGN KEY ("order_id") REFERENCES crm."orders"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."cheques" ADD FOREIGN KEY ("payment_id") REFERENCES crm."payments"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."credit_reservations" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."credit_reservations" ADD FOREIGN KEY ("proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."credit_reservations" ADD FOREIGN KEY ("order_id") REFERENCES crm."orders"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."supply_requests" ADD FOREIGN KEY ("proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."supply_requests" ADD FOREIGN KEY ("order_id") REFERENCES crm."orders"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."supply_requests" ADD FOREIGN KEY ("inquiry_id") REFERENCES crm."inquiries"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."shipments" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."shipments" ADD FOREIGN KEY ("order_id") REFERENCES crm."orders"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."returns" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."returns" ADD FOREIGN KEY ("proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."returns" ADD FOREIGN KEY ("order_id") REFERENCES crm."orders"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."returns" ADD FOREIGN KEY ("invoice_id") REFERENCES crm."final_invoices"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."activities" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."activities" ADD FOREIGN KEY ("deal_id") REFERENCES crm."deals"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."activities" ADD FOREIGN KEY ("proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."activities" ADD FOREIGN KEY ("order_id") REFERENCES crm."orders"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."activities" ADD FOREIGN KEY ("owner_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."notifications" ADD FOREIGN KEY ("user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."support_tickets" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."sms_messages" ADD FOREIGN KEY ("deal_id") REFERENCES crm."deals"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."sms_received" ADD FOREIGN KEY ("deal_id") REFERENCES crm."deals"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."daily_tasks" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."daily_tasks" ADD FOREIGN KEY ("deal_id") REFERENCES crm."deals"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."daily_tasks" ADD FOREIGN KEY ("proforma_id") REFERENCES crm."proformas"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."daily_tasks" ADD FOREIGN KEY ("order_id") REFERENCES crm."orders"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."daily_tasks" ADD FOREIGN KEY ("assigned_to_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."daily_tasks" ADD FOREIGN KEY ("assigned_by_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."cards" ADD FOREIGN KEY ("owner_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."cards" ADD FOREIGN KEY ("related_deal_id") REFERENCES crm."deals"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."automation_runs" ADD FOREIGN KEY ("rule_id") REFERENCES crm."automation_rules"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."sales_goals" ADD FOREIGN KEY ("department_id") REFERENCES crm."departments"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."sales_goals" ADD FOREIGN KEY ("user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."commission_records" ADD FOREIGN KEY ("order_id") REFERENCES crm."orders"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."commission_records" ADD FOREIGN KEY ("invoice_id") REFERENCES crm."final_invoices"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."commission_records" ADD FOREIGN KEY ("user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."factories" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."forza_records" ADD FOREIGN KEY ("contact_id") REFERENCES crm."contacts"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."staff_users" ADD FOREIGN KEY ("department_id") REFERENCES crm."departments"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."user_sessions" ADD FOREIGN KEY ("user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."approval_requests" ADD FOREIGN KEY ("requested_by_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."approval_requests" ADD FOREIGN KEY ("decision_by_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."audit_logs" ADD FOREIGN KEY ("user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."attachments" ADD FOREIGN KEY ("uploaded_by_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."pinned_records" ADD FOREIGN KEY ("user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE crm."dossier_notes" ADD FOREIGN KEY ("author_user_id") REFERENCES crm."staff_users"(id) DEFERRABLE INITIALLY DEFERRED;

CREATE UNIQUE INDEX "contacts_external_id_unique" ON crm."contacts" ("external_id") WHERE "external_id" IS NOT NULL AND "external_id" <> '';

CREATE UNIQUE INDEX "inquiries_external_id_unique" ON crm."inquiries" ("external_id") WHERE "external_id" IS NOT NULL AND "external_id" <> '';

CREATE UNIQUE INDEX "orders_external_order_id_unique" ON crm."orders" ("external_order_id") WHERE "external_order_id" IS NOT NULL AND "external_order_id" <> '';

CREATE UNIQUE INDEX "proformas_external_quote_id_unique" ON crm."proformas" ("external_quote_id") WHERE "external_quote_id" IS NOT NULL AND "external_quote_id" <> '';

CREATE UNIQUE INDEX "forza_records_external_event_id_unique" ON crm."forza_records" ("external_event_id") WHERE "external_event_id" IS NOT NULL AND "external_event_id" <> '';

ALTER TABLE crm."staff_users_role_ids" ADD FOREIGN KEY ("value") REFERENCES crm.roles(id) DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX "sanatpish_config_connected_scopes_parent_id_idx" ON crm."sanatpish_config_connected_scopes" ("parent_id");

CREATE INDEX "proformas_contact_id_idx" ON crm."proformas" ("contact_id");

CREATE INDEX "proformas_deal_id_idx" ON crm."proformas" ("deal_id");

CREATE INDEX "proformas_final_invoice_id_idx" ON crm."proformas" ("final_invoice_id");

CREATE INDEX "proformas_status_idx" ON crm."proformas" ("status");

CREATE INDEX "proformas_items_parent_id_idx" ON crm."proformas_items" ("parent_id");

CREATE INDEX "proformas_allowed_payment_methods_parent_id_idx" ON crm."proformas_allowed_payment_methods" ("parent_id");

CREATE INDEX "proformas_timeline_parent_id_idx" ON crm."proformas_timeline" ("parent_id");

CREATE INDEX "proforma_versions_proforma_id_idx" ON crm."proforma_versions" ("proforma_id");

CREATE INDEX "proforma_versions_items_parent_id_idx" ON crm."proforma_versions_items" ("parent_id");

CREATE INDEX "final_invoices_contact_id_idx" ON crm."final_invoices" ("contact_id");

CREATE INDEX "final_invoices_deal_id_idx" ON crm."final_invoices" ("deal_id");

CREATE INDEX "final_invoices_proforma_id_idx" ON crm."final_invoices" ("proforma_id");

CREATE INDEX "final_invoices_order_id_idx" ON crm."final_invoices" ("order_id");

CREATE INDEX "final_invoices_items_parent_id_idx" ON crm."final_invoices_items" ("parent_id");

CREATE INDEX "customer_events_contact_id_idx" ON crm."customer_events" ("contact_id");

CREATE INDEX "customer_events_related_proforma_id_idx" ON crm."customer_events" ("related_proforma_id");

CREATE INDEX "customer_events_related_invoice_id_idx" ON crm."customer_events" ("related_invoice_id");

CREATE INDEX "customer_events_related_deal_id_idx" ON crm."customer_events" ("related_deal_id");

CREATE INDEX "settings_lists_sales_reps_parent_id_idx" ON crm."settings_lists_sales_reps" ("parent_id");

CREATE INDEX "settings_lists_lost_reasons_parent_id_idx" ON crm."settings_lists_lost_reasons" ("parent_id");

CREATE INDEX "settings_lists_lead_sources_parent_id_idx" ON crm."settings_lists_lead_sources" ("parent_id");

CREATE INDEX "settings_lists_crm_users_parent_id_idx" ON crm."settings_lists_crm_users" ("parent_id");

CREATE INDEX "settings_lists_crm_users_status_idx" ON crm."settings_lists_crm_users" ("status");

CREATE INDEX "settings_lists_contact_segments_parent_id_idx" ON crm."settings_lists_contact_segments" ("parent_id");

CREATE INDEX "settings_lists_activity_types_parent_id_idx" ON crm."settings_lists_activity_types" ("parent_id");

CREATE INDEX "settings_lists_ticketing_config_departments_pa_3f55ed2f" ON crm."settings_lists_ticketing_config_departments" ("parent_id");

CREATE INDEX "settings_lists_reservation_slots_parent_id_idx" ON crm."settings_lists_reservation_slots" ("parent_id");

CREATE INDEX "settings_lists_reservations_parent_id_idx" ON crm."settings_lists_reservations" ("parent_id");

CREATE INDEX "settings_lists_reservations_status_idx" ON crm."settings_lists_reservations" ("status");

CREATE INDEX "settings_lists_web_forms_parent_id_idx" ON crm."settings_lists_web_forms" ("parent_id");

CREATE INDEX "settings_lists_web_forms_fields_parent_id_idx" ON crm."settings_lists_web_forms_fields" ("parent_id");

CREATE INDEX "settings_lists_surveys_parent_id_idx" ON crm."settings_lists_surveys" ("parent_id");

CREATE INDEX "settings_lists_survey_responses_parent_id_idx" ON crm."settings_lists_survey_responses" ("parent_id");

CREATE INDEX "settings_lists_product_units_parent_id_idx" ON crm."settings_lists_product_units" ("parent_id");

CREATE INDEX "settings_lists_product_categories_parent_id_idx" ON crm."settings_lists_product_categories" ("parent_id");

CREATE INDEX "settings_lists_note_templates_parent_id_idx" ON crm."settings_lists_note_templates" ("parent_id");

CREATE INDEX "settings_lists_payment_settings_bank_accounts__852b1462" ON crm."settings_lists_payment_settings_bank_accounts" ("parent_id");

CREATE INDEX "price_list_items_prices_parent_id_idx" ON crm."price_list_items_prices" ("parent_id");

CREATE INDEX "customer_special_prices_contact_id_idx" ON crm."customer_special_prices" ("contact_id");

CREATE INDEX "price_history_price_list_id_idx" ON crm."price_history" ("price_list_id");

CREATE INDEX "contacts_price_list_id_idx" ON crm."contacts" ("price_list_id");

CREATE INDEX "contacts_categories_parent_id_idx" ON crm."contacts_categories" ("parent_id");

CREATE INDEX "contacts_payment_profile_allowed_methods_parent_id_idx" ON crm."contacts_payment_profile_allowed_methods" ("parent_id");

CREATE INDEX "contacts_custom_fields_parent_id_idx" ON crm."contacts_custom_fields" ("parent_id");

CREATE INDEX "customer_addresses_contact_id_idx" ON crm."customer_addresses" ("contact_id");

CREATE INDEX "customer_related_persons_contact_id_idx" ON crm."customer_related_persons" ("contact_id");

CREATE INDEX "customer_merge_logs_primary_contact_id_idx" ON crm."customer_merge_logs" ("primary_contact_id");

CREATE INDEX "pipelines_stages_parent_id_idx" ON crm."pipelines_stages" ("parent_id");

CREATE INDEX "deals_contact_id_idx" ON crm."deals" ("contact_id");

CREATE INDEX "deals_price_list_id_idx" ON crm."deals" ("price_list_id");

CREATE INDEX "deals_status_idx" ON crm."deals" ("status");

CREATE INDEX "deals_tags_parent_id_idx" ON crm."deals_tags" ("parent_id");

CREATE INDEX "deals_product_list_parent_id_idx" ON crm."deals_product_list" ("parent_id");

CREATE INDEX "deals_buyer_info_categories_parent_id_idx" ON crm."deals_buyer_info_categories" ("parent_id");

CREATE INDEX "deals_buyer_info_payment_profile_allowed_metho_f600385b" ON crm."deals_buyer_info_payment_profile_allowed_methods" ("parent_id");

CREATE INDEX "deals_activities_parent_id_idx" ON crm."deals_activities" ("parent_id");

CREATE INDEX "deals_custom_fields_parent_id_idx" ON crm."deals_custom_fields" ("parent_id");

CREATE INDEX "deals_related_users_parent_id_idx" ON crm."deals_related_users" ("parent_id");

CREATE INDEX "inquiries_contact_id_idx" ON crm."inquiries" ("contact_id");

CREATE INDEX "inquiries_deal_id_idx" ON crm."inquiries" ("deal_id");

CREATE INDEX "inquiries_proforma_id_idx" ON crm."inquiries" ("proforma_id");

CREATE INDEX "inquiries_assigned_user_id_idx" ON crm."inquiries" ("assigned_user_id");

CREATE INDEX "inquiries_status_idx" ON crm."inquiries" ("status");

CREATE INDEX "inquiries_items_parent_id_idx" ON crm."inquiries_items" ("parent_id");

CREATE INDEX "inquiries_attachments_parent_id_idx" ON crm."inquiries_attachments" ("parent_id");

CREATE INDEX "inquiries_history_parent_id_idx" ON crm."inquiries_history" ("parent_id");

CREATE INDEX "orders_contact_id_idx" ON crm."orders" ("contact_id");

CREATE INDEX "orders_deal_id_idx" ON crm."orders" ("deal_id");

CREATE INDEX "orders_proforma_id_idx" ON crm."orders" ("proforma_id");

CREATE INDEX "orders_final_invoice_id_idx" ON crm."orders" ("final_invoice_id");

CREATE INDEX "orders_assigned_user_id_idx" ON crm."orders" ("assigned_user_id");

CREATE INDEX "orders_status_idx" ON crm."orders" ("status");

CREATE INDEX "orders_items_parent_id_idx" ON crm."orders_items" ("parent_id");

CREATE INDEX "orders_payment_legs_parent_id_idx" ON crm."orders_payment_legs" ("parent_id");

CREATE INDEX "orders_payment_legs_status_idx" ON crm."orders_payment_legs" ("status");

CREATE INDEX "orders_history_parent_id_idx" ON crm."orders_history" ("parent_id");

CREATE INDEX "payments_contact_id_idx" ON crm."payments" ("contact_id");

CREATE INDEX "payments_proforma_id_idx" ON crm."payments" ("proforma_id");

CREATE INDEX "payments_order_id_idx" ON crm."payments" ("order_id");

CREATE INDEX "payments_invoice_id_idx" ON crm."payments" ("invoice_id");

CREATE INDEX "payments_verified_by_user_id_idx" ON crm."payments" ("verified_by_user_id");

CREATE INDEX "payments_legs_parent_id_idx" ON crm."payments_legs" ("parent_id");

CREATE INDEX "payments_legs_status_idx" ON crm."payments_legs" ("status");

CREATE INDEX "cheques_contact_id_idx" ON crm."cheques" ("contact_id");

CREATE INDEX "cheques_order_id_idx" ON crm."cheques" ("order_id");

CREATE INDEX "cheques_payment_id_idx" ON crm."cheques" ("payment_id");

CREATE INDEX "cheques_status_idx" ON crm."cheques" ("status");

CREATE INDEX "credit_reservations_contact_id_idx" ON crm."credit_reservations" ("contact_id");

CREATE INDEX "credit_reservations_proforma_id_idx" ON crm."credit_reservations" ("proforma_id");

CREATE INDEX "credit_reservations_order_id_idx" ON crm."credit_reservations" ("order_id");

CREATE INDEX "credit_reservations_status_idx" ON crm."credit_reservations" ("status");

CREATE INDEX "supply_requests_proforma_id_idx" ON crm."supply_requests" ("proforma_id");

CREATE INDEX "supply_requests_order_id_idx" ON crm."supply_requests" ("order_id");

CREATE INDEX "supply_requests_inquiry_id_idx" ON crm."supply_requests" ("inquiry_id");

CREATE INDEX "supply_requests_status_idx" ON crm."supply_requests" ("status");

CREATE INDEX "shipments_contact_id_idx" ON crm."shipments" ("contact_id");

CREATE INDEX "shipments_order_id_idx" ON crm."shipments" ("order_id");

CREATE INDEX "shipments_status_idx" ON crm."shipments" ("status");

CREATE INDEX "shipments_items_parent_id_idx" ON crm."shipments_items" ("parent_id");

CREATE INDEX "returns_contact_id_idx" ON crm."returns" ("contact_id");

CREATE INDEX "returns_proforma_id_idx" ON crm."returns" ("proforma_id");

CREATE INDEX "returns_order_id_idx" ON crm."returns" ("order_id");

CREATE INDEX "returns_invoice_id_idx" ON crm."returns" ("invoice_id");

CREATE INDEX "returns_status_idx" ON crm."returns" ("status");

CREATE INDEX "returns_items_parent_id_idx" ON crm."returns_items" ("parent_id");

CREATE INDEX "activities_contact_id_idx" ON crm."activities" ("contact_id");

CREATE INDEX "activities_deal_id_idx" ON crm."activities" ("deal_id");

CREATE INDEX "activities_proforma_id_idx" ON crm."activities" ("proforma_id");

CREATE INDEX "activities_order_id_idx" ON crm."activities" ("order_id");

CREATE INDEX "activities_owner_user_id_idx" ON crm."activities" ("owner_user_id");

CREATE INDEX "notifications_user_id_idx" ON crm."notifications" ("user_id");

CREATE INDEX "support_tickets_contact_id_idx" ON crm."support_tickets" ("contact_id");

CREATE INDEX "support_tickets_status_idx" ON crm."support_tickets" ("status");

CREATE INDEX "support_tickets_messages_parent_id_idx" ON crm."support_tickets_messages" ("parent_id");

CREATE INDEX "sms_messages_deal_id_idx" ON crm."sms_messages" ("deal_id");

CREATE INDEX "sms_messages_status_idx" ON crm."sms_messages" ("status");

CREATE INDEX "sms_received_deal_id_idx" ON crm."sms_received" ("deal_id");

CREATE INDEX "sms_templates_tags_parent_id_idx" ON crm."sms_templates_tags" ("parent_id");

CREATE INDEX "sms_lines_status_idx" ON crm."sms_lines" ("status");

CREATE INDEX "sms_gateway_config_custom_headers_json_headers_8ac92e3a" ON crm."sms_gateway_config_custom_headers_json_headers" ("parent_id");

CREATE INDEX "daily_tasks_contact_id_idx" ON crm."daily_tasks" ("contact_id");

CREATE INDEX "daily_tasks_deal_id_idx" ON crm."daily_tasks" ("deal_id");

CREATE INDEX "daily_tasks_proforma_id_idx" ON crm."daily_tasks" ("proforma_id");

CREATE INDEX "daily_tasks_order_id_idx" ON crm."daily_tasks" ("order_id");

CREATE INDEX "daily_tasks_assigned_to_user_id_idx" ON crm."daily_tasks" ("assigned_to_user_id");

CREATE INDEX "daily_tasks_assigned_by_user_id_idx" ON crm."daily_tasks" ("assigned_by_user_id");

CREATE INDEX "daily_tasks_status_idx" ON crm."daily_tasks" ("status");

CREATE INDEX "cards_owner_user_id_idx" ON crm."cards" ("owner_user_id");

CREATE INDEX "cards_related_deal_id_idx" ON crm."cards" ("related_deal_id");

CREATE INDEX "card_pipelines_stages_parent_id_idx" ON crm."card_pipelines_stages" ("parent_id");

CREATE INDEX "automation_runs_rule_id_idx" ON crm."automation_runs" ("rule_id");

CREATE INDEX "automation_runs_status_idx" ON crm."automation_runs" ("status");

CREATE INDEX "sales_goals_department_id_idx" ON crm."sales_goals" ("department_id");

CREATE INDEX "sales_goals_user_id_idx" ON crm."sales_goals" ("user_id");

CREATE INDEX "commission_records_order_id_idx" ON crm."commission_records" ("order_id");

CREATE INDEX "commission_records_invoice_id_idx" ON crm."commission_records" ("invoice_id");

CREATE INDEX "commission_records_user_id_idx" ON crm."commission_records" ("user_id");

CREATE INDEX "commission_records_status_idx" ON crm."commission_records" ("status");

CREATE INDEX "factories_contact_id_idx" ON crm."factories" ("contact_id");

CREATE INDEX "factories_machines_parent_id_idx" ON crm."factories_machines" ("parent_id");

CREATE INDEX "factories_machines_parts_parent_id_idx" ON crm."factories_machines_parts" ("parent_id");

CREATE INDEX "factories_machines_parts_allowed_brands_parent_id_idx" ON crm."factories_machines_parts_allowed_brands" ("parent_id");

CREATE INDEX "factories_machines_maintenance_logs_parent_id_idx" ON crm."factories_machines_maintenance_logs" ("parent_id");

CREATE INDEX "forza_records_contact_id_idx" ON crm."forza_records" ("contact_id");

CREATE INDEX "forza_records_recommended_skus_parent_id_idx" ON crm."forza_records_recommended_skus" ("parent_id");

CREATE INDEX "roles_permissions_parent_id_idx" ON crm."roles_permissions" ("parent_id");

CREATE INDEX "staff_users_department_id_idx" ON crm."staff_users" ("department_id");

CREATE INDEX "staff_users_role_ids_parent_id_idx" ON crm."staff_users_role_ids" ("parent_id");

CREATE INDEX "staff_users_permission_overrides_parent_id_idx" ON crm."staff_users_permission_overrides" ("parent_id");

CREATE INDEX "user_sessions_user_id_idx" ON crm."user_sessions" ("user_id");

CREATE INDEX "approval_requests_requested_by_user_id_idx" ON crm."approval_requests" ("requested_by_user_id");

CREATE INDEX "approval_requests_decision_by_user_id_idx" ON crm."approval_requests" ("decision_by_user_id");

CREATE INDEX "approval_requests_status_idx" ON crm."approval_requests" ("status");

CREATE INDEX "audit_logs_user_id_idx" ON crm."audit_logs" ("user_id");

CREATE INDEX "audit_logs_status_idx" ON crm."audit_logs" ("status");

CREATE INDEX "failed_jobs_status_idx" ON crm."failed_jobs" ("status");

CREATE INDEX "webhook_inbox_status_idx" ON crm."webhook_inbox" ("status");

CREATE INDEX "system_settings_pricing_priority_order_parent_id_idx" ON crm."system_settings_pricing_priority_order" ("parent_id");

CREATE INDEX "system_settings_industries_parent_id_idx" ON crm."system_settings_industries" ("parent_id");

CREATE INDEX "system_settings_customer_types_parent_id_idx" ON crm."system_settings_customer_types" ("parent_id");

CREATE INDEX "system_settings_sales_channels_parent_id_idx" ON crm."system_settings_sales_channels" ("parent_id");

CREATE INDEX "system_settings_shipping_methods_parent_id_idx" ON crm."system_settings_shipping_methods" ("parent_id");

CREATE INDEX "accounting_logs_status_idx" ON crm."accounting_logs" ("status");

CREATE INDEX "website_integration_subscribed_events_parent_id_idx" ON crm."website_integration_subscribed_events" ("parent_id");

CREATE INDEX "website_integration_api_keys_parent_id_idx" ON crm."website_integration_api_keys" ("parent_id");

CREATE INDEX "website_integration_api_keys_scopes_parent_id_idx" ON crm."website_integration_api_keys_scopes" ("parent_id");

CREATE INDEX "website_integration_webhook_logs_parent_id_idx" ON crm."website_integration_webhook_logs" ("parent_id");

CREATE INDEX "website_integration_webhook_logs_status_idx" ON crm."website_integration_webhook_logs" ("status");

CREATE INDEX "import_logs_status_idx" ON crm."import_logs" ("status");

CREATE INDEX "export_logs_status_idx" ON crm."export_logs" ("status");

CREATE INDEX "custom_field_definitions_options_parent_id_idx" ON crm."custom_field_definitions_options" ("parent_id");

CREATE INDEX "attachments_uploaded_by_user_id_idx" ON crm."attachments" ("uploaded_by_user_id");

CREATE INDEX "pinned_records_user_id_idx" ON crm."pinned_records" ("user_id");

CREATE INDEX "dossier_notes_author_user_id_idx" ON crm."dossier_notes" ("author_user_id");

CREATE INDEX "website_customer_links_contact_id_idx" ON crm."website_customer_links" ("contact_id");

CREATE INDEX "integration_outbox_status_idx" ON crm."integration_outbox" ("status");

CREATE OR REPLACE FUNCTION crm.touch_schema_revision()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, crm
AS $crm_revision$
BEGIN
  UPDATE crm.schema_metadata
  SET updated_at = clock_timestamp()::text
  WHERE id = 1;
  RETURN NULL;
END;
$crm_revision$;

DO $crm_revision_triggers$
DECLARE
  target_table record;
BEGIN
  FOR target_table IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'crm' AND tablename <> 'schema_metadata'
  LOOP
    EXECUTE format(
      'CREATE TRIGGER crm_revision_touch AFTER INSERT OR UPDATE OR DELETE ON crm.%I FOR EACH STATEMENT EXECUTE FUNCTION crm.touch_schema_revision()',
      target_table.tablename
    );
  END LOOP;
END;
$crm_revision_triggers$;

REVOKE ALL ON FUNCTION crm.touch_schema_revision() FROM PUBLIC;

REVOKE ALL ON ALL TABLES IN SCHEMA crm FROM PUBLIC;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA crm FROM PUBLIC;

COMMIT;

