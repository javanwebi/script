import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const api = readFileSync('server/db/guestQuoteWarehouseApi.ts', 'utf8');

test('guest proforma items retain the selected SKU size and model for warehouse review', () => {
  assert.match(api, /nullif\(v\.size,''\) as size,nullif\(v\.model,''\) as model/);
  assert.match(api, /nullif\(v->>'size',''\) as size,\s*nullif\(v->>'model',''\) as model/);
  assert.match(api, /concat_ws\(' · ',size,model\)/);
  assert.match(api, /name \|\| ' — ' \|\| concat_ws\(' · ',size,model\)/);
});
