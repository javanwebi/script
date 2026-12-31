// Seeds the singleton CRM configuration rows required by the adopted relational runtime.
// Every insert is ON CONFLICT DO NOTHING: an existing production-shaped row is never overwritten.
// Only for disposable integration databases.
export async function seedRuntimeSingletons(database: { query: (sql: string, values?: unknown[]) => Promise<unknown> }): Promise<void> {
  await database.query(`INSERT INTO crm.seller_profile (
    id,name,national_id,economic_code,registration_or_national_no,postal_code,
    phone,fax,address,default_tax_enabled,default_tax_percent,default_validity_days,
    next_proforma_serial,next_invoice_serial,updated_at
  ) VALUES (1,'CI Seller','', '', '', '', '', '', '', false,0,1,1,1,now()::text)
  ON CONFLICT (id) DO NOTHING`);
  await database.query(`INSERT INTO crm.system_settings (
    id,company_name,default_currency,currency_rounding_policy,
    sms_provider_status,online_gateway_contract_status,updated_at
  ) VALUES (
    1,'Sanat Pish CI','TOMAN','round_nearest_integer',
    'not_connected','contract_only_not_connected',now()::text
  ) ON CONFLICT (id) DO NOTHING`);
  await database.query(`INSERT INTO crm.accounting_config (
    id,provider_name,base_url,auth_type,auth_header_name,
    endpoints_pull_prices_path,endpoints_pull_customer_balance_path,
    endpoints_push_customer_path,endpoints_push_invoice_path,
    field_mapping_sku_field,field_mapping_title_field,field_mapping_unit_field,
    field_mapping_stock_field,field_mapping_base_price_field,
    field_mapping_grade_a_field,field_mapping_grade_b_field,
    field_mapping_grade_c_field,field_mapping_grade_d_field,
    field_mapping_grade_e_field,auto_sync_enabled,sync_interval_minutes
  ) VALUES (
    1,'CI disabled','https://ci.invalid','bearer','Authorization',
    '/prices','/balances','/customers','/invoices',
    'sku','title','unit','stock','price',
    'gradeA','gradeB','gradeC','gradeD','gradeE',false,60
  ) ON CONFLICT (id) DO NOTHING`);
  await database.query(`INSERT INTO crm.website_integration (
    id,site_name,site_url,framework,webhook_url,webhook_secret_ref
  ) VALUES (
    1,'Sanat Pish CI','https://ci.invalid','React',
    'https://ci.invalid/webhook',NULL
  ) ON CONFLICT (id) DO NOTHING`);
  await database.query(`INSERT INTO crm.sanatpish_config (
    id,base_url,client_id,last_sync_status
  ) VALUES (1,'https://ci.invalid','ci-test','idle')
  ON CONFLICT (id) DO NOTHING`);
  await database.query(`INSERT INTO crm.sync_state (
    id,polling_enabled,is_paused,interval_seconds,is_currently_polling,
    consecutive_failures,stats_total_polls,stats_new_inquiries_imported,
    stats_new_customers_imported,stats_conflicts_recovered
  ) VALUES (1,false,false,60,false,0,0,0,0,0)
  ON CONFLICT (id) DO NOTHING`);
  await database.query(`INSERT INTO crm.settings_lists (id)
  VALUES (1) ON CONFLICT (id) DO NOTHING`);
  await database.query(`INSERT INTO crm.sms_gateway_config (
    id,provider,provider_label,default_sender_line,is_connected,
    last_balance_rials,last_balance_sms_count,estimated_cost_per_part_rials,updated_at
  ) VALUES (1,'kavenegar','CI disabled fixture','',false,0,0,0,now()::text)
  ON CONFLICT (id) DO NOTHING`);
}
