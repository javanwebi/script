import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {database,closeDatabase} from '../../server/db/connection.ts';
import type {SepidyarParty} from '../server/sepidyarLoginClient.ts';
import {applySepidyarContactSync,planSepidyarContactSync} from '../server/sepidyarContactSync.ts';

test('Sepidyar contact sync creates, updates and refuses manual accounting-code collisions on isolated PostgreSQL',async()=>{
  const url=new URL(process.env.CRM_ROUNDTRIP_TEST_DATABASE_URL||'postgresql://invalid/invalid');
  assert.ok(['127.0.0.1','localhost'].includes(url.hostname));
  assert.equal(url.pathname,'/sanatpish_crm');
  Object.assign(process.env,{DATABASE_URL:url.toString(),DATA_BACKEND:'postgres',DATABASE_SCHEMA:'crm',
    DATABASE_ENV:'test',DATABASE_SSL:'disable',CRM_RUNTIME_BACKEND:'postgres',CRM_PREVIEW_MODE:'0'});
  const origin='https://sepidyar-fixture.example.test',username='ci-sync-'+randomUUID();
  const code='CI-SP-'+randomUUID().replace(/-/g,'').slice(0,12);
  const party:SepidyarParty={partyId:9000000001,code,name:'CI Sepidyar Customer',lastName:'Fixture',
    phone:'09120000000',address:'Fixture address',zipCode:'00000',maximumCredit:123456,isCustomer:true,
    partyType:'person',title:null,email:'fixture@example.test',economicCode:null,identificationCode:'CI-ID',
    cityTitle:'Yazd',provinceTitle:'Yazd'};
  const client=await database().connect();
  let contactId:string|null=null;
  try{
    await client.query('BEGIN');
    const oldRevision=(await client.query('SELECT updated_at FROM crm.schema_metadata WHERE id=1')).rows[0].updated_at;
    const first=await planSepidyarContactSync(client,[{...party,code}],origin,username);
    assert.equal(first.create,1);assert.equal(first.conflict,0);
    const created=await applySepidyarContactSync(client,[{...party,code}],origin,username,first.digest);
    assert.equal(created.created,1);assert.equal(created.updated,0);
    const newRevision=(await client.query('SELECT updated_at FROM crm.schema_metadata WHERE id=1')).rows[0].updated_at;
    assert.notEqual(newRevision,oldRevision);
    const saved=(await client.query('SELECT id,name,source_system,external_id,accounting_code,phone,address,payment_profile_credit_limit,price_list_id FROM crm.contacts WHERE external_id=$1',[first.rows[0].externalId])).rows[0];
    assert.ok(saved);contactId=saved.id;
    assert.equal(saved.source_system,'sepidyar_v1');assert.equal(saved.accounting_code,code);
    assert.equal(saved.phone,party.phone);assert.equal(saved.address,party.address);
    assert.equal(Number(saved.payment_profile_credit_limit),party.maximumCredit);
    assert.equal(saved.price_list_id,null);

    // CRM-owned note: must survive every Sepidar synchronization (explicit field ownership).
    const crmNote='CRM manual note '+randomUUID();
    await client.query('UPDATE crm.contacts SET description=$2 WHERE id=$1',[contactId,crmNote]);
    const changed={...party,name:'Updated CI Customer',maximumCredit:654321};
    const second=await planSepidyarContactSync(client,[{...changed,code}],origin,username);
    assert.equal(second.update,1);
    const updated=await applySepidyarContactSync(client,[{...changed,code}],origin,username,second.digest);
    assert.equal(updated.updated,1);
    const after=(await client.query('SELECT name,payment_profile_credit_limit FROM crm.contacts WHERE id=$1',[contactId])).rows[0];
    assert.equal(after.name,'Updated CI Customer Fixture');assert.equal(Number(after.payment_profile_credit_limit),654321);
    const notes=(await client.query('SELECT description,source_description FROM crm.contacts WHERE id=$1',[contactId])).rows[0];
    assert.equal(notes.description,crmNote,'Sepidar sync must not overwrite the CRM-owned description');
    assert.ok(notes.source_description===null||notes.source_description.startsWith('Sepidyar party type:')||notes.source_description===undefined,'source text stored in source_description');

    await client.query("UPDATE crm.contacts SET source_system='excel',external_id=$2 WHERE id=$1",[contactId,'ci-manual-'+randomUUID()]);
    const collision=await planSepidyarContactSync(client,[{...party,code}],origin,username);
    assert.equal(collision.conflict,1);
    assert.equal(collision.rows[0].reason,'accounting_code_already_in_use');
    await client.query('ROLLBACK');
  }catch(error){
    await client.query('ROLLBACK').catch(()=>undefined);
    throw error;
  }finally{
    client.release();
    await closeDatabase();
  }
});
