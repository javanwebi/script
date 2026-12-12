import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adoptedDatabase } from './adopted.fixture';
import { readAdoptedDocument, writeAdoptedDocument, persistAdoptedUsers } from '../../server/db/adopted';
import type { SqlClient } from '../../server/db/connection';
import { serializeWebsiteInquiryItems } from '../../server/db/websiteInquiryItems';
import { mapRemoteInquiryItems } from '../../crm/server/websiteInquiryItems';

test('single and multi-item website requests retain exact SKU details across the database and CRM handoff', async () => {
  const db = await adoptedDatabase();
  const sql = db as unknown as SqlClient;
  try {
    const authUserId = '11111111-1111-4111-8111-111111111111';
    const customerId = 'website-buyer';
    await db.query('insert into auth.users(id,phone,phone_confirmed_at) values($1,$2,now())', [authUserId, '989120000001']);
    await persistAdoptedUsers(sql, [{ id: customerId, authUserId, fullName: 'Fixture Buyer', role: 'retail' }]);
    const item = (n: number) => ({
      productCode: 'SKU-' + n, productName: 'Part ' + n, quantity: n,
      accountingCode: 'ACC-' + n, vitrinCode: 'VIT-' + n, variantSize: n + ' mm',
      technicalSpecs: [{ key: 'عرض', value: n + ' mm', irrelevant: 'not transferred' }, { unrelated: 'discard' }],
      notes: 'Note ' + n, unitPrice: 12345, stock: 100,
    });
    const request = (id: string, units: number[]) => ({
      id, inquiryNumber: id, customerId, customerName: 'Fixture Buyer',
      productCode: 'SKU-' + units[0], productName: 'Part ' + units[0],
      status: 'pending', requestedQty: units.reduce((a, b) => a + b, 0), items: units.map(item),
    });
    const key = 'atlas_admin_inquiries_v1';
    await db.exec('begin');
    await writeAdoptedDocument(sql, key, [request('INQ-SINGLE', [2]), request('INQ-MULTI', [3, 5])], 'global');
    await db.exec('commit');
    const requests = await readAdoptedDocument(sql, key, 'global');
    for (const [id, units] of [['INQ-SINGLE', [2]], ['INQ-MULTI', [3, 5]]] as const) {
      const row = requests.find((entry: { id: string }) => entry.id === id);
      assert.equal(row.customerId, customerId);
      assert.equal(row.status, 'pending');
      const transport = serializeWebsiteInquiryItems(row.items);
      assert.equal(Object.hasOwn(transport[0], 'unitPrice'), false);
      assert.equal(Object.hasOwn(transport[0], 'stock'), false);
      assert.deepEqual(transport[0].technicalSpecs, [{ key: 'عرض', value: units[0] + ' mm' }]);
      const crmItems = mapRemoteInquiryItems({ ...row, items: transport });
      assert.deepEqual(crmItems.map(({sku, quantity, accountingCode, vitrinCode, size, technicalSpecs, note, unitPrice, totalPrice}) =>
        ({sku, quantity, accountingCode, vitrinCode, size, technicalSpecs, note, unitPrice, totalPrice})),
        units.map(n => ({sku: 'SKU-' + n, quantity: n, accountingCode: 'ACC-' + n, vitrinCode: 'VIT-' + n, size: n + ' mm', technicalSpecs: 'عرض: ' + n + ' mm', note: 'Note ' + n, unitPrice: 0, totalPrice: 0})));
    }
  } finally { await db.close(); }
});
