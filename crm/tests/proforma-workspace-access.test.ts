import test from 'node:test';
import assert from 'node:assert/strict';
import { filterWebsiteProformaDocuments, getProformaWorkspaceAccess } from '../proformaWorkspaceAccess.ts';

test('admin has all quote workspace access, while publication requires its dedicated staff permission', () => {
  assert.deepEqual(getProformaWorkspaceAccess({ isSuperAdmin: true, permissions: {} }),
    { requests: true, docs: true, invoices: true, publish: true });
  assert.equal(getProformaWorkspaceAccess().requests, false);
  assert.equal(getProformaWorkspaceAccess({ isSuperAdmin: false, permissions: { integrations: ['edit'] } }).publish, false);
  assert.equal(getProformaWorkspaceAccess({ isSuperAdmin: false, permissions: { proformas: ['view'] } }).publish, false);
  assert.equal(getProformaWorkspaceAccess({ isSuperAdmin: false, permissions: { proformas: ['approve'] } }).publish, false);
  assert.deepEqual(getProformaWorkspaceAccess({ isSuperAdmin: false, permissions: { proformas: ['view', 'approve'] } }),
    { requests: true, docs: true, invoices: false, publish: true });
  assert.deepEqual(getProformaWorkspaceAccess({ isSuperAdmin: false, permissions: { inquiries: ['view'] } }),
    { requests: true, docs: false, invoices: false, publish: false });
});

test('scoped documents require both the exact website inquiry reference and the linked customer ledger code', () => {
  const scoped = [
    { sourceSystem: 'sanatpish', externalId: 'site-in-scope', contactId: 'contact-a' },
    { sourceSystem: 'sanatpish', externalId: 'no-link', contactId: 'unknown' },
    { sourceSystem: 'manual', externalId: 'manual', contactId: 'contact-a' },
    { sourceSystem: 'sanatpish', externalId: 'duplicate', contactId: 'contact-a' },
    { sourceSystem: 'sanatpish', externalId: 'duplicate', contactId: 'contact-b' },
  ];
  const contacts = [{ id: 'contact-a', accountingCode: 'ledger-a' }, { id: 'contact-b', accountingCode: 'ledger-b' }];
  const valid = { relatedInquiryReference: 'site-in-scope', customerCode: 'ledger-a' };
  const documents = [
    valid,
    { ...valid, customerCode: 'ledger-b' },
    { ...valid, relatedInquiryReference: 'site-out-of-scope' },
    { ...valid, relatedInquiryReference: 'no-link' },
    { ...valid, relatedInquiryReference: 'manual' },
    { ...valid, relatedInquiryReference: 'duplicate' },
    { customerCode: 'ledger-a' },
  ];
  assert.deepEqual(filterWebsiteProformaDocuments(documents, scoped, contacts), [valid]);
});

test('request-only staff see the website proforma queue without the official-document tab', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const Workspace = (await import('../src/components/WebsiteProformaWorkspace.tsx')).default;
  const html = renderToStaticMarkup(createElement(Workspace, {
    inquiries: [
      { id: 'public-request', sourceSystem: 'sanatpish', externalId: 'site-7', customerName: 'Website customer', status: 'new' },
      { id: 'legacy', sourceSystem: 'manual', externalId: 'old-2', customerName: 'Hidden legacy customer', status: 'new' },
    ],
    access: getProformaWorkspaceAccess({ isSuperAdmin: false, permissions: { inquiries: ['view'] } }),
    documents: createElement('p', {}, 'Sensitive official documents'),
    onRefresh: async () => {},
  }));
  assert.match(html, /درخواست‌های پیش‌فاکتور سایت/);
  assert.match(html, /Website customer/);
  assert.match(html, /site-7/);
  assert.doesNotMatch(html, /Hidden legacy customer|Sensitive official documents|اسناد سپیدار/);
});
