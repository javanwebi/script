import assert from 'node:assert/strict';
import test from 'node:test';
import {assertCrmRuntimeDatabase, assertAdoptedCrmDatabase} from '../server/postgresConfig.ts';

const env = {DATA_BACKEND:'postgres',DATABASE_SCHEMA:'adopted',CRM_SHARED_DATABASE_APPROVED:'1',DATABASE_ENV:'production',NODE_ENV:'production',DATABASE_SSL:'require',CRM_DATABASE_NAME:'shared_fixture',DATABASE_URL:'postgresql://test:test@localhost/shared_fixture'};
test('adopted runtime needs explicit opt-in, exact database pin and production TLS',()=>{
  assert.deepEqual(assertCrmRuntimeDatabase(env),{mode:'adopted',databaseName:'shared_fixture'});
  for(const override of [{CRM_SHARED_DATABASE_APPROVED:'0'},{CRM_DATABASE_NAME:'wrong'},{DATABASE_SSL:'disable'},{DATABASE_ENV:'test'}]){
    assert.throws(()=>assertCrmRuntimeDatabase({...env,...override}),/CRM_/);
  }
  assert.equal(assertCrmRuntimeDatabase({...env,DATABASE_SCHEMA:'crm'}).mode,'crm');
});
test('adopted runtime verifies live database identity and CRM schema marker before use',async()=>{
  const mock=(row:object)=>({query:async(sql:string)=>{assert.match(sql,/current_database\(\).*crm\.schema_metadata/);return {rows:[row]};}});
  const good={database_name:'shared_fixture',storage_engine:'postgresql',supabase_compatible:true};
  await assertAdoptedCrmDatabase(mock(good),env);
  for(const row of [{...good,database_name:'wrong'},{...good,storage_engine:'json'},{...good,supabase_compatible:false}]){
    await assert.rejects(assertAdoptedCrmDatabase(mock(row),env),/CRM_ADOPTED_DATABASE_IDENTITY_OR_SCHEMA_INVALID/);
  }
});

import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifiedDatabaseCa,verifiedDatabaseUrl} from '../../server/db/connection.ts';

test('TLS uses the repository CA when CRM starts from its own working directory',()=>{
  const root=mkdtempSync(join(tmpdir(),'crm-ca-'));
  try{
    mkdirSync(join(root,'certs'));
    mkdirSync(join(root,'crm'));
    writeFileSync(join(root,'certs','supabase-root-2021-ca.crt'),'fixture CA');
    assert.equal(verifiedDatabaseCa({},root),'fixture CA');
    assert.equal(verifiedDatabaseCa({},join(root,'crm')),'fixture CA');
    assert.equal(verifiedDatabaseCa({DATABASE_CA_CERT:'explicit CA'},join(root,'crm')),'explicit CA');
    assert.throws(()=>verifiedDatabaseCa({},join(root,'unrelated')),/ENOENT/);
  }finally{rmSync(root,{recursive:true,force:true});}
});
test('URL options cannot override the verified PostgreSQL TLS options',()=>{
  const u=new URL(verifiedDatabaseUrl('postgresql://u:p@db/postgres?sslmode=no-verify&sslrootcert=wrong&ssl=true&application_name=crm'));
  for(const key of ['sslmode','sslrootcert','sslcert','sslkey','ssl'])assert.equal(u.searchParams.has(key),false);
  assert.equal(u.searchParams.get('application_name'),'crm');
  assert.equal(u.pathname,'/postgres');
});

import {readCrmReleaseRevision} from '../server/releaseRevision.ts';
test('health revision comes from the exact packaged CRM marker, not a guessed environment SHA',()=>{
  const root=mkdtempSync(join(tmpdir(),'crm-revision-'));
  try{
    assert.equal(readCrmReleaseRevision(root),null);
    mkdirSync(join(root,'dist'));
    const marker=join(root,'dist','release-revision.json');
    writeFileSync(marker,JSON.stringify({scope:'sanatpish-crm',revision:'a'.repeat(40)}));
    assert.equal(readCrmReleaseRevision(root),'a'.repeat(40));
    writeFileSync(marker,JSON.stringify({scope:'another-service',revision:'a'.repeat(40)}));
    assert.equal(readCrmReleaseRevision(root),null);
  }finally{rmSync(root,{recursive:true,force:true});}
});
