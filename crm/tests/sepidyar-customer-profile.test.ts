import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSourceFields,readSepidyarV1CustomerProfile} from '../server/sepidyarCustomerProfile.ts';

test('source profile excludes unapproved fields and nested gateway metadata',()=>{
 assert.deepEqual(projectSourceFields({name:'Test',partyId:1,secret:'never',email:{unexpected:'value'}},['name','partyId','email']),{name:'Test',partyId:1});
});
test('source profile binds exact customer and separates finance permissions',async()=>{
 const rows=[
  {resource:'customers',read_at:'2026-12-30',records:[{partyId:501,name:'Test',registrationCode:'REG',website:'https://example.test',maximumCredit:1000,discountRate:3,unexpected:'private'}]},
  {resource:'partyPhones',read_at:'2026-12-30',records:[{partyPhoneId:1,partyRef:501,phone:'02112345678',isMain:1}]},
  {resource:'partyAddresses',read_at:'2026-12-30',records:[{partyAddressId:2,partyRef:501,address:'Test address',zipCode:'123'}]}
 ];
 const client={query:async(sql:string,values:unknown[]=[])=>{
   assert.match(sql,/s\.source_binding=\$1/);
   assert.match(sql,/=\$2/);
   assert.deepEqual(values,['binding','501']);
   return {rows};
 }};
 const limited=await readSepidyarV1CustomerProfile(client,'binding','501',false);
 assert.equal(limited.status,'ok');
 assert.equal(limited.customer?.registrationCode,'REG');
 assert.equal(limited.customer?.maximumCredit,undefined);
 assert.equal(limited.customer?.unexpected,undefined);
 assert.equal(limited.phones[0].phone,'02112345678');
 assert.equal(limited.addresses[0].zipCode,'123');
 const authorized=await readSepidyarV1CustomerProfile(client,'binding','501',true);
 assert.equal(authorized.customer?.maximumCredit,1000);
 assert.equal(authorized.customer?.discountRate,3);
});
test('complete source snapshot without the customer is marked missing',async()=>{
 const result=await readSepidyarV1CustomerProfile({query:async()=>({rows:[{resource:'customers',records:[]}]})},'binding','501',false);
 assert.equal(result.status,'missing_in_source');
 assert.equal(result.customer,null);
});
