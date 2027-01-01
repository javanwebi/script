import {test} from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentOriginResolver, documentInquiryMarker, documentOriginLabel } from '../shared/sepidarDocumentWorkspace.ts';

const web={id:'inq-web',code:'WEB-123',contactId:'customer-1',channel:'website_sanatpish'};
const direct={id:'inq-phone',code:'CRM-456',contactId:'customer-1',channel:'phone'};
const resolve=createDocumentOriginResolver([web,direct]);
test('explicit stable CRM marker from matching customer resolves online and direct channels',()=>{
  assert.equal(documentInquiryMarker(web.id),'[CRM-REQ:inq-web]');
  assert.deepEqual(resolve('customer-1','accounting info [CRM-REQ:inq-web]'),{inquiryId:web.id,inquiryCode:web.code,channelGroup:'website'});
  assert.equal(documentOriginLabel(resolve('customer-1','[CRM-REQ:inq-phone]')),'فروش حضوری و تلفنی · CRM-456');
});
test('unmarked, other customer, conflicting, hidden and duplicate identities never guess',()=>{
  assert.equal(resolve('customer-1','WEB-123'),null);
  assert.equal(resolve('customer-2','[CRM-REQ:inq-web]'),null);
  assert.equal(resolve('customer-1','[CRM-REQ:inq-web]','[CRM-REQ:inq-phone]'),null);
  assert.equal(createDocumentOriginResolver([])('customer-1','[CRM-REQ:inq-web]'),null);
  assert.equal(createDocumentOriginResolver([web,web])('customer-1','[CRM-REQ:inq-web]'),null);
  assert.equal(documentInquiryMarker('bad]'),null);
});
test('invoice can inherit the exact linked quotation marker; conflicting markers fail closed',()=>{
  assert.equal(resolve('customer-1','invoice text','[CRM-REQ:inq-web]')?.channelGroup,'website');
  assert.equal(resolve('customer-1','[CRM-REQ:inq-phone]','[CRM-REQ:inq-web]'),null);
});
test('actual website intake proforma uses its own typed reference, never synthetic inbox IDs',()=>{
  const p={id:'pf-1',source:'website_sanatpish',contactId:'customer-1',externalInquiryId:'TRACK-789'};
  const bySource=createDocumentOriginResolver([],[p]);
  assert.equal(documentInquiryMarker(p.id,'website_proforma'),'[CRM-PF:pf-1]');
  assert.deepEqual(bySource('customer-1','[CRM-PF:pf-1]'),{inquiryId:'pf-1',inquiryCode:'TRACK-789',channelGroup:'website',referenceType:'website_proforma'});
  assert.equal(bySource('customer-2','[CRM-PF:pf-1]'),null);
  assert.equal(bySource('customer-1','[CRM-REQ:pf-1]'),null);
  assert.equal(createDocumentOriginResolver([],[{...p,source:'manual'}])('customer-1','[CRM-PF:pf-1]'),null);
});
