import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { adoptedDatabase } from './adopted.fixture';
import { persistAdoptedUsers } from '../../server/db/adopted';
import type { SqlClient } from '../../server/db/connection';
import { readDossierForzaSummary } from '../../crm/server/dossierForzaSummary';

test('verified CRM dossier reads only its website customer’s FORZA summary and metadata',async()=>{
 const db=await adoptedDatabase();
 const client=db as unknown as SqlClient;
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
 try{
   await db.exec(await readFile('crm/database/migrations/0001_crm_relational_foundation.sql','utf8'));
   await db.query('insert into auth.users(id,phone,phone_confirmed_at) values($1,$2,now()),($3,$4,now())',[a,'989120000001',b,'989120000002']);
   await persistAdoptedUsers(client,[
     {id:'buyer-a',authUserId:a,fullName:'Buyer A',role:'retail'},{id:'buyer-b',authUserId:b,fullName:'Buyer B',role:'retail'},
   ]);
   const canonical=(await db.query<{id:string}>("select coalesce((select 'crm:'||id from public.crm_customers where auth_user_id=$1 limit 1),'profile:'||$1::uuid) as id",[a])).rows[0].id;
   await db.query(`INSERT INTO crm.contacts(
     id,source_system,external_id,name,type,owner,payment_profile_cash_discount_percent,payment_profile_credit_limit,
     payment_profile_credit_used,payment_profile_credit_term_days,payment_profile_check_limit,payment_profile_check_max_days,
     payment_profile_active_checks_count,payment_profile_active_checks_amount,portal_account_enabled,portal_account_site_url,
     portal_account_username,portal_account_status,portal_account_portal_user_id,created_at_date,raw_date,updated_at)
     VALUES('contact-a','sanatpish',$1,'Buyer A','person','sales',0,0,0,0,0,0,0,0,false,'','','not_created',$2,'today','today','today')`,[canonical,a]);
   await db.query(`INSERT INTO public.customer_ai_consultations(user_id,id,title,summary,messages,product_codes,message_count)
     VALUES($1,'shared-id','Belt discussion','Looking for a belt','["raw transcript not transferred"]','["SKU-A"]',1),
     ($2,'shared-id','Other customer','Other consultation','[]','["SKU-B"]',1)`,[a,b]);
   await db.query(`INSERT INTO public.customer_image_identifications(user_id,device_image_id,image_sha256,mime_type,file_size,
     original_name,recognition_status,detected_part_type,recognized_summary,selected_product_code,matched_product_codes,recognition_result)
     VALUES($1,'device-a','secret-hash','image/png',60,'personal-filename.png','completed','belt','Pattern identified','SKU-A','["SKU-A"]','{"private":"not transferred"}'),
     ($2,'device-b','other-hash','image/png',60,'other.png','completed','pulley','Other result','SKU-B','["SKU-B"]','{}')`,[a,b]);
   assert.equal((await readDossierForzaSummary(client,'contact-a')).status,'not_linked');
   await db.query("insert into crm.website_customer_links(contact_id,website_customer_key,link_status,verified_at) values('contact-a',$1,'verified',now())",[canonical]);
   const summary=await readDossierForzaSummary(client,'contact-a');
   assert.equal(summary.status,'available');
   assert.deepEqual(summary.consultations.map(row=>row.summary),['Looking for a belt']);
   assert.deepEqual(summary.imageIdentifications.map(row=>row.selectedProductCode),['SKU-A']);
   assert.doesNotMatch(JSON.stringify(summary),/Other consultation|SKU-B|raw transcript|personal-filename|secret-hash|not transferred/);
   await db.query("update crm.contacts set portal_account_portal_user_id=$1 where id='contact-a'",[b]);
   assert.equal((await readDossierForzaSummary(client,'contact-a')).status,'not_linked');
   await db.query("update crm.contacts set portal_account_portal_user_id=$1 where id='contact-a'",[a]);
   await db.exec("update crm.website_customer_links set link_status='suspended' where contact_id='contact-a'");
   assert.equal((await readDossierForzaSummary(client,'contact-a')).status,'not_linked');
 }finally{await db.close();}
});
