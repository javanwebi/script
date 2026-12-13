import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('both customer panels hide price spreadsheet exports without dropping order PDFs', () => {
  for (const name of ['AccountPage', 'ConsumerDashboardPage']) {
    const source = read('src/pages/' + name + '.tsx');
    assert.doesNotMatch(source, /handleDownloadMyPriceListExcel|allowExcelPriceListDownload|downloadCurrentCustomerPriceListExcel/);
    assert.match(source, /invoiceDocumentUrl/);
    assert.match(source, /q\.customerId === currentUser\.id/);
  }
  assert.doesNotMatch(read('src/services/pricingCreditService.ts'), /downloadCurrentCustomerPriceListExcel/);
});

test('the quote list is owner-scoped and the store link is separate from confirmed logout', () => {
  assert.match(read('src/components/portal/PortalInquiries.tsx'), /item\.customerId === currentUser\.id/);
  const shell = read('src/components/portal/PortalShell.tsx');
  assert.match(shell, /Link to="\/products" className="portal-store-link"/);
  assert.match(shell, /if \(!\(await logout\(\)\)\) throw/);
});
