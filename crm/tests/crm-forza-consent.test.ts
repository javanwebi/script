import test from 'node:test';
import assert from 'node:assert/strict';
import {readDossierForzaSummary} from '../server/dossierForzaSummary.ts';

test('FORZA CRM dossier fails closed without explicit share consent and never queries conversation content',async()=>{
 const statements:string[]=[];
 const client:any={query:async(sql:string)=>{statements.push(sql);return {rows:[{user_id:'fixture-user'}],rowCount:1};}};
 const result=await readDossierForzaSummary(client,'fixture-contact');
 assert.equal(result.status,'consent_required');
 assert.deepEqual(result.consultations,[]);
 assert.deepEqual(result.imageIdentifications,[]);
 assert.equal(statements.length,1);
 assert.equal(statements.some(sql=>/customer_ai_consultations|customer_image_identifications|messages|summary/i.test(sql)),false);
});
