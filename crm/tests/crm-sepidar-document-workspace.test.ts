import test from 'node:test';
import {changedSepidyarDocumentPartyRefs,publishSepidyarDocumentOwnerEvents} from '../server/sepidyarV1SyncService.ts';
import assert from 'node:assert/strict';
import {resolveDocumentPartyMap,normalizeDocumentSearch,documentConversionLabel,ACTIONABLE_QUEUE_STATUSES,sepidarProformaDecisionDeadline,isSepidarProformaDecisionExpired} from '../shared/sepidarDocumentWorkspace.ts';
test('explicit customer link outranks imported duplicate even outside staff scope',()=>{
 const imported=[{contact_id:'native',external_id:'sepidyar:b:123'}];
 const links=[{contact_id:'approved',party:'123'}];
 assert.equal(resolveDocumentPartyMap('b',links,imported).get('123'),'approved');
 assert.equal(resolveDocumentPartyMap('b',links,imported,['native']).size,0);
});
test('ambiguous party or contact fails closed before applying visibility',()=>{
 assert.equal(resolveDocumentPartyMap('b',[{contact_id:'a',party:'123'},{contact_id:'b',party:'123'}],[],['a']).size,0);
 assert.equal(resolveDocumentPartyMap('b',[{contact_id:'a',party:'123'},{contact_id:'a',party:'456'}],[]).size,0);
 assert.equal(resolveDocumentPartyMap('b',[],[{contact_id:'a',external_id:'sepidyar:b:1'},{contact_id:'b',external_id:'sepidyar:b:1'}],['a']).size,0);
});
test('source binding cannot cross source identity',()=>{
 assert.equal(resolveDocumentPartyMap('b',[],[{contact_id:'a',external_id:'sepidyar:c:1'}]).size,0);
});
test('normalize Persian and Arabic search digits',()=>assert.equal(normalizeDocumentSearch('  ۱۲۳-٤٥٦  '),'123-456'));
test('closed is not conversion; explicit recorded invoice is the only positive signal',()=>{
 assert.equal(documentConversionLabel({resource:'quotations',closed:true,invoice_resource_selected:true,linked_invoice_count:0}),'فاکتور مرتبط یافت نشد');
 assert.equal(documentConversionLabel({resource:'quotations',invoice_resource_selected:true,linked_invoice_count:1}),'فاکتور مرتبط ثبت شده');
 assert.equal(documentConversionLabel({resource:'quotations',invoice_resource_selected:false,linked_invoice_count:1}),'داده فاکتورها کامل نیست');
 assert.equal(documentConversionLabel({resource:'invoices'}),null);
 assert.ok(ACTIONABLE_QUEUE_STATUSES.includes('revision_requested'));
});

test('customer decision deadline is the earlier of 24 hours after sending and Sepidar source expiry',()=>{
 const sent='2027-01-01T10:00:00.000Z';
 assert.equal(sepidarProformaDecisionDeadline(sent,null),'2027-01-02T10:00:00.000Z');
 assert.equal(sepidarProformaDecisionDeadline(sent,'2027-01-01T18:00:00.000Z'),'2027-01-01T18:00:00.000Z');
 assert.equal(sepidarProformaDecisionDeadline(sent,'2027-01-03T18:00:00.000Z'),'2027-01-02T10:00:00.000Z');
 assert.equal(sepidarProformaDecisionDeadline(null,null),null);
 assert.equal(sepidarProformaDecisionDeadline(sent,'1405/10/11'),null);
});
test('approval is blocked after 24 hours or the official source expiry, and missing send evidence fails closed',()=>{
 const sent='2027-01-01T10:00:00.000Z';
 assert.equal(isSepidarProformaDecisionExpired(sent,null,Date.parse('2027-01-02T09:59:59.999Z')),false);
 assert.equal(isSepidarProformaDecisionExpired(sent,null,Date.parse('2027-01-02T10:00:00.000Z')),true);
 assert.equal(isSepidarProformaDecisionExpired(sent,'2027-01-01T12:00:00.000Z',Date.parse('2027-01-01T12:00:00.000Z')),true);
 assert.equal(isSepidarProformaDecisionExpired(null,null,Date.parse('2027-01-01T10:00:00.000Z')),true);
});

test('Sepidyar owner push diff suppresses first import and identical snapshots',()=>{
 const first=[{quotationID:10,customerPartyRef:700,note:'initial',quotationItem:[{quotationItemID:1,quantity:2}]}];
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',null,first),[]);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',[],first),['700']);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',first,first),[]);
 const sameWithJsonbKeyOrder=[{customerPartyRef:700,quotationID:10,note:'initial',quotationItem:[{quantity:2,quotationItemID:1}]}];
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',first,sameWithJsonbKeyOrder),[],'JSONB object key order must not create false changes');
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',first,[{...first[0],note:'changed'}]),['700']);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',[{quotationID:13,customerPartyRef:700,note:'old'}],[{quotationID:13,customerPartyRef:701,note:'new'}]),['700','701']);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('invoices',[{invoiceID:11,customerPartyRef:701}],[]),['701']);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('returnedInvoices',[{returnedInvoiceID:12,customerPartyRef:702}],[{returnedInvoiceID:12,customerPartyRef:702,quantity:1}]),['702']);
});
test('Sepidyar owner push diff rejects unstable IDs and deduplicates party owners',()=>{
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',[{quotationID:'10',customerPartyRef:700}],[{quotationID:'10',customerPartyRef:700,note:'x'}]),[]);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('customers',[{partyId:1}],[{partyId:1,name:'x'}]),[]);
 assert.deepEqual(changedSepidyarDocumentPartyRefs('quotations',[{quotationID:1,customerPartyRef:700},{quotationID:2,customerPartyRef:700}],[{quotationID:1,customerPartyRef:700,note:'x'},{quotationID:2,customerPartyRef:700,note:'y'}]),['700']);
});
test('Sepidyar owner outbox targets only exact active portal identities',async()=>{
 const statements:any[]=[];
 const client:any={query:async(sql:string,values:any[]=[])=>{
   statements.push({sql,values});
   if(sql.includes('SELECT DISTINCT c.id AS contact_id'))return {rows:[{contact_id:'contact-a',customer_key:'user-a'}],rowCount:1};
   return {rows:[],rowCount:1};
 }};
 const count=await publishSepidyarDocumentOwnerEvents(client,'binding-1','quotations',8,['700']);
 assert.equal(count,1);
 assert.match(statements[0].sql,/source_customer_id=ANY\(\$2::text\[\]\)/);
 assert.deepEqual(statements[0].values,['binding-1',['700']]);
 assert.match(statements[1].sql,/customer_workspace_changed/);
 assert.deepEqual(statements[1].values,['contact-a','user-a','quotations',8,'binding-1']);
 assert.equal(JSON.stringify(statements[1].values).includes('secret'),false);
});
