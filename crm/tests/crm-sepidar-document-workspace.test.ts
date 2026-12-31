import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveDocumentPartyMap,normalizeDocumentSearch,documentConversionLabel,ACTIONABLE_QUEUE_STATUSES} from '../shared/sepidarDocumentWorkspace.ts';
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
