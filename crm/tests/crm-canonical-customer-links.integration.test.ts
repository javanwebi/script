import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import pg from 'pg';
import { verifyCanonicalCustomerLink, createCanonicalCustomerDossier, CanonicalLinkError } from '../server/routes/canonicalCustomerLinksRoutes.ts';
import { canonicalCustomerDirectorySql, canonicalCustomerLinkReconciliationSql } from '../../server/db/canonicalCustomerDirectory.ts';

test('canonical bridge uses actual PostgreSQL constraints and rolls back atomically',async()=>{
  const url=new URL(process.env.CRM_CANONICAL_TEST_DATABASE_URL||'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1','localhost'].includes(url.hostname));
  assert.equal(url.pathname,'/sanatpish_crm_canonical_ci');
  const client=new pg.Client({connectionString:url.toString()});
  await client.connect();
  const actor={id:'ci-manager',fullName:'CI Manager'};
  const key='crm:website-1';
  const link={websiteCustomerKey:key,contactId:'contact-1'};
  const count=async(table:'website_customer_links'|'audit_logs')=>Number((await client.query('SELECT count(*) FROM crm.'+table)).rows[0].count);
  const inTx=async<T>(fn:()=>Promise<T>,commit=true)=>{
    await client.query('BEGIN');
    try{const data=await fn();await client.query(commit?'COMMIT':'ROLLBACK');return data;}
    catch(e){await client.query('ROLLBACK');throw e;}
  };
  try{
    await client.query(`
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.user_profiles(
        id uuid PRIMARY KEY, full_name text, company_name text, phone text, email text, city text, province text,
        approved_b2b boolean, grade_code text, assigned_price_list_id text, credit_limit numeric, credit_used numeric,
        current_debt numeric, username text, last_login_at timestamptz, created_at timestamptz, role text
      );
      CREATE TABLE public.crm_customers(
        id text PRIMARY KEY,auth_user_id uuid,name text,company text,phone text,email text,city text,province text,
        approved_b2b boolean,grade_code text,assigned_price_list_id text,credit_limit numeric,used_credit numeric,
        notes text,approval_status text,created_at timestamptz
      );
      CREATE TABLE public.price_lists(id text PRIMARY KEY,currency text,is_active boolean);
      INSERT INTO public.user_profiles(id,full_name,role) VALUES
        ('11111111-1111-4111-8111-111111111111','Staff','super_admin'),
        ('22222222-2222-4222-8222-222222222222','Retail','customer');
      INSERT INTO public.crm_customers(id,name,approved_b2b,approval_status) VALUES('website-1','Real customer',false,'pending');
    `);
    await client.query(await fs.readFile('crm/database/migrations/0001_crm_relational_foundation.sql','utf8'));
    await client.query("INSERT INTO crm.schema_metadata(id,schema_version,storage_engine,supabase_compatible,updated_at,admin_claimed) VALUES(1,'3.0.0','postgresql',true,'initial',false)");
    await client.query("INSERT INTO crm.staff_users(id,auth_user_id,full_name,username,email,data_scope,commercial_limits_max_discount_percent,commercial_limits_min_price_percent_of_base,commercial_limits_max_deal_amount,commercial_limits_can_approve_credit,commercial_limits_can_approve_payment,commercial_limits_can_issue_final_invoice,commercial_limits_can_view_financials,commercial_limits_can_view_cost_and_profit,is_active,created_at,updated_at,revision) VALUES('ci-manager','11111111-1111-4111-8111-111111111111','CI Manager','manager','manager@example.invalid','all',100,0,1000000,true,true,true,true,true,true,'initial','initial',1)");
    await client.query("INSERT INTO crm.price_lists(id,code,name,description,discount_percent_from_base,currency,is_active,last_source,last_synced_at,updated_at) VALUES('ci-a','A','A','fixture',0,'IRR',true,'manual','initial','initial')");
    await client.query(`
      INSERT INTO crm.contacts(
        id,source_system,external_id,name,type,owner,price_list_id,grade_code,
        payment_profile_default_method,payment_profile_cash_discount_percent,payment_profile_credit_limit,
        payment_profile_credit_used,payment_profile_credit_term_days,payment_profile_check_limit,
        payment_profile_check_max_days,payment_profile_active_checks_count,payment_profile_active_checks_amount,
        portal_account_enabled,portal_account_site_url,portal_account_username,portal_account_status,
        created_at_date,raw_date,updated_at
      ) VALUES('contact-1','sanatpish',$1,'Existing dossier','person','CI Manager','ci-a','A',
        'cash',0,0,0,0,0,0,0,0,false,'https://sanatpish.com/panel','','not_created','initial','initial','initial')
    `,[key]);
    const rows=(await client.query(canonicalCustomerDirectorySql)).rows;
    assert.deepEqual(rows.map(r=>r.id).sort(),[key,'profile:22222222-2222-4222-8222-222222222222']);
    assert.equal((await client.query(canonicalCustomerLinkReconciliationSql)).rows[0].unlinked_customers,2);
    const before=(await client.query('SELECT * FROM public.crm_customers ORDER BY id')).rows;
    const contactsBefore=(await client.query('SELECT * FROM crm.contacts ORDER BY id')).rows;
    const run=()=>verifyCanonicalCustomerLink(client,link,actor);
    assert.equal((await inTx(run,false)).created,true);
    assert.equal(await count('website_customer_links'),0);
    assert.equal(await count('audit_logs'),0);
    assert.equal((await inTx(run)).created,true);
    assert.equal((await inTx(run)).created,false);
    assert.equal(await count('website_customer_links'),1);
    assert.equal(await count('audit_logs'),1);
    assert.equal((await client.query(canonicalCustomerLinkReconciliationSql)).rows[0].verified_links,1);
    await assert.rejects(inTx(()=>verifyCanonicalCustomerLink(client,{...link,websiteCustomerKey:'profile:11111111-1111-4111-8111-111111111111'},actor)),e=>e instanceof CanonicalLinkError&&e.code==='CRM_CANONICAL_CUSTOMER_NOT_FOUND');
    await client.query("UPDATE crm.website_customer_links SET link_status='suspended'");
    await assert.rejects(inTx(run),e=>e instanceof CanonicalLinkError&&e.code==='CRM_CANONICAL_LINK_CONFLICT');
    assert.equal(await count('audit_logs'),1);
    assert.deepEqual((await client.query('SELECT * FROM public.crm_customers ORDER BY id')).rows,before);
    assert.deepEqual((await client.query('SELECT * FROM crm.contacts ORDER BY id')).rows,contactsBefore);
    // A real unlinked manual website customer cannot get a commercial dossier
    // until the exact shared price assignment exists.
    await client.query("INSERT INTO public.crm_customers(id,name,phone,approved_b2b,approval_status,credit_limit,used_credit) VALUES('website-2','New customer','09120000000',false,'pending',0,0)");
    const input={websiteCustomerKey:'crm:website-2'};
    const create=()=>createCanonicalCustomerDossier(client,input,actor);
    await assert.rejects(inTx(create),e=>e instanceof CanonicalLinkError&&e.code==='CRM_CANONICAL_PRICE_MAPPING_REQUIRED');
    await client.query("INSERT INTO public.price_lists VALUES('ci-a','IRR',true)");
    await client.query("UPDATE public.crm_customers SET grade_code='A',assigned_price_list_id='ci-a' WHERE id='website-2'");
    const original=(await client.query("SELECT * FROM public.crm_customers WHERE id='website-2'")).rows;
    assert.equal((await inTx(create,false)).created,true);
    assert.equal(await count('website_customer_links'),1);
    assert.equal(await count('audit_logs'),1);
    const created=await inTx(create);
    assert.equal(created.created,true);
    assert.deepEqual(await inTx(create),{...created,created:false});
    assert.equal(await count('website_customer_links'),2);
    assert.equal(await count('audit_logs'),2);
    const dossier=(await client.query("SELECT external_id,approval_status,approved_b2_b,price_list_id,portal_account_enabled FROM crm.contacts WHERE id=$1",[created.contactId])).rows[0];
    assert.deepEqual(dossier,{external_id:'crm:website-2',approval_status:'pending',approved_b2_b:false,price_list_id:'ci-a',portal_account_enabled:false});
    assert.deepEqual((await client.query("SELECT * FROM public.crm_customers WHERE id='website-2'")).rows,original);
    await client.query("INSERT INTO public.crm_customers(id,name,phone,approved_b2b,approval_status,credit_limit,used_credit,grade_code,assigned_price_list_id) VALUES('website-3','Potential duplicate','۰۹۱۲۰۰۰۰۰۰۰',false,'pending',0,0,'A','ci-a')");
    await assert.rejects(inTx(()=>createCanonicalCustomerDossier(client,{websiteCustomerKey:'crm:website-3'},actor)),e=>e instanceof CanonicalLinkError&&e.code==='CRM_CANONICAL_EXISTING_DOSSIER');
    assert.equal(await count('website_customer_links'),2);
  }finally{await client.end();}
});
