import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveQuoteInquiry,quoteWorkspace} from '../shared/proformaWorkspace.ts';
import {formatStructuredValue} from '../shared/structuredValue.ts';
const quote={id:'p1',contactId:'c1',source:'website_sanatpish',externalInquiryId:'q1',status:'proforma_draft'};
test('stable association never guesses across customers or multiple requests',()=>{
 assert.equal(resolveQuoteInquiry(quote,[{id:'a',contactId:'c2',externalId:'q1',channel:'website_sanatpish'}]),undefined);
 assert.equal(resolveQuoteInquiry(quote,[{id:'a',contactId:'c1',externalId:'q1',channel:'website_sanatpish'},{id:'b',contactId:'c1',externalId:'q1',channel:'website_sanatpish'}]),undefined);
 assert.equal(resolveQuoteInquiry(quote,[{id:'a',contactId:'c1',externalId:'q1',channel:'website_sanatpish'}])?.id,'a');
 assert.equal(resolveQuoteInquiry({...quote,source:'manual'},[{id:'a',contactId:'c1',externalId:'q1',channel:'website_sanatpish'}]),undefined);
});
test('order action requires customer confirmation and valid deadline; settled quotes remain convertible',()=>{
 assert.equal(quoteWorkspace(quote,false).canConvert,false);
 assert.equal(quoteWorkspace({...quote,status:'customer_approved',priceValidityDate:'2025-01-01'},false,Date.parse('2026-01-01')).canConvert,false);
 assert.equal(quoteWorkspace({...quote,status:'payment_completed',priceValidityDate:'2025-01-01'},false,Date.parse('2026-01-01')).canConvert,true);
 assert.equal(quoteWorkspace({...quote,status:'customer_approved'},true).canConvert,false);
});
test('expired, paid and linked quotes cannot be shared or casually revised',()=>{
 assert.equal(quoteWorkspace({...quote,status:'proforma_sent',priceValidityDate:'2025-01-01'},false,Date.parse('2026-01-01')).canShare,false);
 assert.equal(quoteWorkspace({...quote,status:'payment_completed'},false).canRevise,false);
 assert.equal(quoteWorkspace(quote,true).canShare,false);
});


test('Sepidar structured specifications render nested objects and arrays without object coercion',()=>{
 assert.equal(formatStructuredValue({brand:'Acme',dimensions:{width:10,height:20},options:['A','B'],empty:null}), 'brand: Acme · dimensions: width: 10 · height: 20 · options: A · B');
 assert.equal(formatStructuredValue([{code:'X1'},{code:'X2'}]),'code: X1 · code: X2');
 assert.equal(formatStructuredValue(null),'');
 assert.doesNotMatch(formatStructuredValue({nested:{value:1}}),/\\[object Object\\]/);
});
