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
