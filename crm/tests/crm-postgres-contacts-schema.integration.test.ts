import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express, { type RequestHandler } from 'express';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { database, closeDatabase } from '../../server/db/connection.ts';
import { PostgresCrmRepository } from '../server/postgresRepository.ts';
import pg from 'pg';
import { adoptedDatabase } from '../../tests/database/adopted.fixture';
import { createPostgresContactsRouter } from '../server/routes/postgresContactsRoutes.ts';

test('customer HTTP flow commits against the CRM migration schema', async t => {
  const externalUrl = process.env.CRM_SCHEMA_TEST_DATABASE_URL;
  const url = new URL(externalUrl || 'postgresql://fixture:fixture@127.0.0.1:1/sanatpish_crm_schema_ci');
  assert.ok(['127.0.0.1','localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/sanatpish_crm_schema_ci');
  if (!externalUrl) {
    const db = await adoptedDatabase();
    t.after(() => db.close());
    await db.exec(await fs.readFile('crm/database/migrations/0001_crm_relational_foundation.sql','utf8'));
    const query = async (statement: string, values?: unknown[]) => {
      const result = await db.query(statement, values);
      return { ...result, rowCount: result.rows.length || result.affectedRows || 0 };
    };
    t.mock.method(pg.Pool.prototype,'query',query);
    t.mock.method(pg.Pool.prototype,'connect',async () => ({query,release() {}}));
  }
  process.env.DATABASE_URL=url.toString();
  process.env.DATA_BACKEND='postgres';
  process.env.DATABASE_SCHEMA='adopted';
  process.env.DATABASE_ENV='test';
  process.env.DATABASE_SSL='disable';
  process.env.CRM_PREVIEW_MODE='0';
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'crm-contact-schema-'));
  const mappingPath=path.join(directory,'map.md');
  const map=await fs.readFile(path.join(process.cwd(),'crm/docs/POSTGRESQL_FIELD_MAPPING.md'),'utf8');
  // Exercise the real table definitions for these module roots. This is not a full-schema import test.
  await fs.writeFile(mappingPath,map.split('\n').filter(l=>/^-\s+(meta\.|contacts\[\]|priceLists\[\]|auditLogs\[\]|customerAddresses\[\]|customerRelatedPersons\[\]|dossierNotes\[\])/.test(l)).join('\n'));
  const repo=new PostgresCrmRepository({mappingPath});
  const auth:RequestHandler=(req,_res,next)=>{
    const actor=String(req.headers['x-test-actor']||'Manager');
    req.staffAuth={user:{id:'staff-'+actor,fullName:actor},isSuperAdmin:actor==='Manager',dataScope:'own'} as any;
    next();
  };
  const app=express();
  app.use(express.json());
  app.use(createPostgresContactsRouter(repo,auth,()=> (_req,_res,next)=>next()));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  const call=async(method:string,url:string,data?:unknown,actor='Manager')=>{
    const response=await fetch(base+url,{method,headers:{'content-type':'application/json','x-test-actor':actor},...(data===undefined?{}:{body:JSON.stringify(data)})});
    return {status:response.status,body:await response.json()};
  };
  try {
    await database().query("INSERT INTO crm.schema_metadata(id,schema_version,storage_engine,supabase_compatible,updated_at,admin_claimed) VALUES(1,'3.0.0','postgresql',true,'initial',false) ON CONFLICT(id) DO NOTHING");
    await database().query("INSERT INTO crm.price_lists(id,code,name,description,discount_percent_from_base,currency,is_default,is_active,last_source,last_synced_at,updated_at) VALUES('ci-a','A','A','fixture',0,'IRR',true,true,'manual','initial','initial')");
    await database().query("INSERT INTO crm.staff_users(id,auth_user_id,full_name,username,email,data_scope,commercial_limits_max_discount_percent,commercial_limits_min_price_percent_of_base,commercial_limits_max_deal_amount,commercial_limits_can_approve_credit,commercial_limits_can_approve_payment,commercial_limits_can_issue_final_invoice,commercial_limits_can_view_financials,commercial_limits_can_view_cost_and_profit,is_active,created_at,updated_at,revision) VALUES('staff-Manager','11111111-1111-4111-8111-111111111111','Manager','manager','manager@example.invalid','all',100,0,1000000,true,true,true,true,true,true,'initial','initial',1)");
    const created=await call('POST','/api/crm/contacts',{name:'CI Factory',categories:['industrial']});
    assert.equal(created.status,201,JSON.stringify(created.body));
    const id=created.body.data.id;
    const endpoint='/api/crm/contacts/'+id;
    const changed=await call('PATCH',endpoint+'/commercial',{allowedMethods:['cash','credit'],defaultMethod:'credit',creditLimit:1000,creditTermDays:30});
    assert.equal(changed.status,200,JSON.stringify(changed.body));
    const address=await call('POST',endpoint+'/addresses',{label:'Factory',address:'CI street',isDefault:true});
    assert.equal(address.status,201,JSON.stringify(address.body));
    const note=await call('POST',endpoint+'/notes',{content:'CI note'});
    assert.equal(note.status,201,JSON.stringify(note.body));
    const persisted=await database().query("SELECT name,payment_profile_credit_limit::text AS credit, payment_profile_default_method AS method FROM crm.contacts WHERE id=$1",[id]);
    assert.deepEqual(persisted.rows,[{name:'CI Factory',credit:'1000',method:'credit'}]);
    const dossier=await call('GET',endpoint+'/dossier');
    assert.equal(dossier.status,200,JSON.stringify(dossier.body));
    assert.equal(dossier.body.data.addresses.length,1);
    assert.equal(dossier.body.data.notes.length,1);
    const reopened = await new PostgresCrmRepository({mappingPath}).read();
    assert.equal(reopened.contacts.find(contact => contact.id === id)?.name, 'CI Factory');
    assert.equal(reopened.dossierNotes.find(note => note.entityType === 'contact' && note.entityId === id)?.content,'CI note');
    assert.equal((await call('GET',endpoint+'/dossier',undefined,'Other')).status,404);
    assert.equal((await call('DELETE',endpoint)).status,409);
    assert.equal((await database().query("SELECT count(*)::int AS n FROM crm.audit_logs WHERE entity_id=$1",[id])).rows[0].n,4);
  } finally {
    await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    await closeDatabase();
    await fs.rm(directory,{recursive:true,force:true});
  }
});
