import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerCrmReadOnlyApi } from '../server/db/crmReadOnlyApi';

test('both customer workspaces no longer ship a bulk price-list download', () => {
  for (const filename of ['AccountPage.tsx', 'ConsumerDashboardPage.tsx']) {
    const source = readFileSync(new URL('../src/pages/' + filename, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /handleDownloadMyPriceListExcel|XLSX|sepidar\/prices|اکسل لیست قیمت من/);
    assert.match(source, /href=\{(?:activeOrder|order|ord)\.invoiceDocumentUrl\}/);
  }
});

test('legacy bulk endpoint rejects directly without CRM calls or session access; SKU prices and documents stay independent', () => {
  const routes = new Map<string, Function>();
  registerCrmReadOnlyApi({get:(path: string, handler: Function) => routes.set(path, handler)} as any);
  let status = 200, body: unknown;
  const res = {setHeader(){},status(code: number){status=code;return this;},json(data: unknown){body=data;return this;}};
  routes.get('/api/portal/sepidar/prices')!({},res);
  assert.equal(status,410);
  assert.deepEqual(body,{success:false,code:'CUSTOMER_PRICE_EXPORT_DISABLED'});
  assert.equal(typeof routes.get('/api/portal/sepidar/products/:sku/price'),'function');
  assert.equal(typeof routes.get('/api/portal/sepidar/proformas/:id'),'function');
});
