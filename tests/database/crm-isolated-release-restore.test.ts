import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile,readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { adoptedDatabase } from './adopted.fixture';
import { persistAdoptedUsers,writeAdoptedDocument } from '../../server/db/adopted';
import type { SqlClient } from '../../server/db/connection';

test('isolated release rehearsal restores the original CRM data and schema from a pre-migration snapshot',async()=>{
 const db=await adoptedDatabase();
 let restored:PGlite|undefined;
 const sql=db as unknown as SqlClient;
 const folder='crm/database/migrations';
 const customerId='fixture-backup-owner',authUserId='11111111-1111-4111-8111-111111111111';
 try{
   const files=(await readdir(folder)).filter(f=>/^000[1-5]_.+\.sql$/.test(f)).sort();
   assert.equal(files.length,5);
   for(const file of files.slice(0,4))await db.exec(await readFile(folder+'/'+file,'utf8'));
   await db.query('insert into auth.users(id,phone,phone_confirmed_at) values($1,$2,now())',[authUserId,'989120000001']);
   await persistAdoptedUsers(sql,[{id:customerId,authUserId,fullName:'Release fixture customer',role:'retail'}]);
   await db.exec('BEGIN');
   await writeAdoptedDocument(sql,'atlas_admin_inquiries_v1',[{
     id:'INQ-BACKUP',customerId,customerName:'Release fixture customer',
     status:'pending',productCode:'SKU-44',productName:'Fixture part',requestedQty:2,
     items:[{productCode:'SKU-44',quantity:2}],
   }],'global');
   await db.exec('COMMIT');
   const verifyBusinessRows=async(connection:PGlite)=>({
     customer:(await connection.query('SELECT id,full_name FROM public.user_profiles WHERE id=$1',[authUserId])).rows,
     quote:(await connection.query("SELECT id,status::text,items FROM public.price_inquiries WHERE id='INQ-BACKUP'")).rows,
   });
   const before=await verifyBusinessRows(db);
   assert.equal(before.customer.length,1);
   assert.equal(before.quote.length,1);
   const backup=await db.dumpDataDir('gzip');
   const backupSha=createHash('sha256').update(Buffer.from(await backup.arrayBuffer())).digest('hex');
   assert.match(backupSha,/^[a-f0-9]{64}$/);
   await db.exec(await readFile(folder+'/'+files[4],'utf8'));
   assert.deepEqual(await verifyBusinessRows(db),before);
   assert.equal((await db.query('SELECT requested_mode FROM crm.website_sale_policy')).rows[0].requested_mode,'quote_only');
   await db.exec("insert into crm.website_price_grades(code,adjustment_basis_points,updated_by) values('A',500,'fixture')");
   restored=new PGlite({loadDataDir:backup,extensions:{pgcrypto,pg_trgm}});
   assert.deepEqual(await verifyBusinessRows(restored),before);
   assert.equal((await restored.query("SELECT to_regclass('crm.website_price_grades') AS grade_table")).rows[0].grade_table,null);
   assert.equal((await restored.query("SELECT to_regclass('crm.quote_checkout_settlements')::text AS settlement_table")).rows[0].settlement_table,'crm.quote_checkout_settlements');
 }finally{
   await restored?.close();
   await db.close();
 }
});
