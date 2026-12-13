import assert from 'node:assert/strict';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import {
  buildCatalogFilter,
  catalogListFields,
  positive,
} from '../server/db/catalogApi';
import { sendCatalogJson } from '../server/db/compactJson';
import { publicCatalog } from '../src/utils/catalogPrivacy';

function responseMock(initialHeaders: Record<string, string> = {}) {
  const headers = new Map<string, string>(
    Object.entries(initialHeaders).map(([key, value]) => [key.toLowerCase(), value])
  );
  let body: Buffer | undefined;
  const response: any = {
    headersSent: false,
    destroyed: false,
    writableEnded: false,
    setHeader(key: string, value: string) {
      headers.set(key.toLowerCase(), value);
    },
    removeHeader(key: string) {
      headers.delete(key.toLowerCase());
    },
    getHeader(key: string) {
      return headers.get(key.toLowerCase());
    },
    vary(value: string) {
      const existing = (headers.get('vary') || '').split(',').map(item => item.trim()).filter(Boolean);
      if (!existing.some(item => item.toLowerCase() === value.toLowerCase())) existing.push(value);
      headers.set('vary', existing.join(', '));
    },
    type() {
      return response;
    },
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(value: unknown) {
      body = Buffer.from(JSON.stringify(value));
      response.headersSent = true;
      return response;
    },
    send(value: Buffer) {
      body = value;
      response.headersSent = true;
      return response;
    },
  };
  return {
    response,
    headers,
    getBody: () => body,
  };
}

test('pagination caps page size and offset inputs', () => {
  assert.equal(positive('24', 24, 100), 24);
  assert.equal(positive('2000000', 24, 100), 100);
  assert.equal(positive('-9', 24, 100), 24);
  assert.equal(positive('1.2', 24, 100), 24);
  assert.equal(positive('NaN', 24, 100), 24);
});

test('catalog filters keep user input in bound parameters and normalize Persian SKU digits', () => {
  const filter = buildCatalogFilter({
    category: 'excel-v2-1-1',
    sub: 'زیرگروه',
    brand: 'SWR',
    q: 'کد ۴۱۰۶۸%_\' OR 1=1 --',
  });
  assert.match(filter.where, /f\.category_slug = \$1/);
  assert.match(filter.where, /f\.submenu = \$2 or f\.subcategory = \$2/);
  assert.ok(!filter.where.includes('1=1'));
  assert.ok(filter.params.some(value => String(value).includes('OR 1=1')));
  assert.ok(filter.params.includes('کد 41068%_\' OR 1=1 --'));
  assert.ok(filter.params.some(value => String(value).includes('\\%\\_')));
});

test('Persian and Arabic digits normalize for family, SKU, accounting and storefront code search', () => {
  for (const digits of ['۴۱۰۶۸', '٤١٠٦٨']) {
    const filter = buildCatalogFilter({ q: digits });
    const codeLikeIndex = filter.params.indexOf('%41068%') + 1;
    const exactCodeIndex = filter.params.indexOf('41068') + 1;
    assert.ok(codeLikeIndex > 0, 'normalized code LIKE parameter must exist');
    assert.ok(exactCodeIndex > 0, 'normalized exact alias parameter must exist');
    const codeParameter = 'test('lightweight family DTO preserves real SKU identifiers and omits unrelated payload fields', () => {
  const family = {
    code: 'BELT-REAL-01',
    name: 'تسمه صنعتی',
    brand: 'TEST',
    category_slug: 'belts',
    category_name: 'تسمه',
    images: ['/storage/products/example.webp'],
    technical_specs: [],
    tags: [],
    has_catalogue_image: true,
    is_active: true,
    runtime_payload: { oversized: true },
    dealer_price: 900,
  };
  const product = catalogListFields(family, [{
    code: 'REAL-SKU-01',
    accountingCode: 'ACC-01',
    vitrinCode: 'VIT-01',
    vitrinCodeAliases: ['VIT-OLD-01'],
    size: 'A',
    active: true,
  }]);
  assert.equal(product.code, family.code);
  assert.equal(product.variants[0].code, 'REAL-SKU-01');
  assert.equal(product.variants[0].accountingCode, 'ACC-01');
  assert.equal(product.variants[0].vitrinCode, 'VIT-01');
  assert.deepEqual(product.variants[0].vitrinCodeAliases, ['VIT-OLD-01']);
  assert.ok(!('runtime_payload' in product));
  assert.ok(!('dealer_price' in product));
});

test('public projection removes commercial fields recursively without changing SKU identity', () => {
  const product = catalogListFields({
    code: 'BELT-REAL-01',
    name: 'تسمه',
    images: [],
    technical_specs: [],
    tags: [],
  }, [{ code: 'SKU', size: 'A', prices: { retail: 10 }, stock: 20 }]);
  const safe = publicCatalog({ product, price: 500, stock: 5 });
  assert.equal(safe.price, undefined);
  assert.equal(safe.stock, undefined);
  assert.equal(safe.product.variants[0].prices, undefined);
  assert.equal(safe.product.variants[0].stock, undefined);
  assert.equal(safe.product.variants[0].code, 'SKU');
});

test('Brotli preserves private cache policy and existing Vary headers', async () => {
  const mock = responseMock({
    'cache-control': 'private, no-store',
    vary: 'Cookie',
  });
  const payload = { result: 'تسمه صنعتی '.repeat(4000) };
  await sendCatalogJson({
    get: () => 'br, gzip',
  } as any, mock.response, payload);

  assert.equal(mock.headers.get('content-encoding'), 'br');
  assert.equal(mock.headers.get('cache-control'), 'private, no-store');
  assert.match(mock.headers.get('vary') || '', /Cookie/);
  assert.match(mock.headers.get('vary') || '', /Accept-Encoding/);
  assert.deepEqual(
    JSON.parse(brotliDecompressSync(mock.getBody()!).toString()),
    payload
  );
});

test('Gzip is selected when Brotli is explicitly disabled by q=0', async () => {
  const mock = responseMock();
  const payload = { result: 'catalog '.repeat(3000) };
  await sendCatalogJson({
    get: () => 'br;q=0, gzip;q=1',
  } as any, mock.response, payload);

  assert.equal(mock.headers.get('content-encoding'), 'gzip');
  assert.deepEqual(
    JSON.parse(gunzipSync(mock.getBody()!).toString()),
    payload
  );
});

test('small JSON and clients refusing compression receive identity JSON', async () => {
  const small = responseMock();
  await sendCatalogJson({ get: () => 'br, gzip' } as any, small.response, { ok: true });
  assert.equal(small.headers.get('content-encoding'), undefined);
  assert.deepEqual(JSON.parse(small.getBody()!.toString()), { ok: true });

  const identity = responseMock();
  const payload = { result: 'plain '.repeat(1000) };
  await sendCatalogJson({ get: () => 'br;q=0, gzip;q=0' } as any, identity.response, payload);
  assert.equal(identity.headers.get('content-encoding'), undefined);
  assert.deepEqual(JSON.parse(identity.getBody()!.toString()), payload);
});

test('catalog endpoints fail closed when PostgreSQL is unavailable', async () => {
  const { catalogSummaryApi } = await import('../server/db/catalogApi');
  const previous = process.env.DATA_BACKEND;
  process.env.DATA_BACKEND = 'none';
  const mock = responseMock();
  try {
    await catalogSummaryApi({} as any, mock.response);
    assert.equal(mock.response.statusCode, 503);
    assert.equal(mock.getBody()!.toString().includes('"success":false'), true);
  } finally {
    if (previous === undefined) delete process.env.DATA_BACKEND;
    else process.env.DATA_BACKEND = previous;
  }
});
 + codeLikeIndex;
    assert.ok(filter.where.includes('f.code ilike ' + codeParameter));
    assert.ok(filter.where.includes('v.code ilike ' + codeParameter));
    assert.ok(filter.where.includes("coalesce(v.accounting_code, '') ilike " + codeParameter));
    assert.ok(filter.where.includes("coalesce(v.vitrin_code, '') ilike " + codeParameter));
    assert.ok(filter.where.includes('v.vitrin_code_aliases @> jsonb_build_array(test('lightweight family DTO preserves real SKU identifiers and omits unrelated payload fields', () => {
  const family = {
    code: 'BELT-REAL-01',
    name: 'تسمه صنعتی',
    brand: 'TEST',
    category_slug: 'belts',
    category_name: 'تسمه',
    images: ['/storage/products/example.webp'],
    technical_specs: [],
    tags: [],
    has_catalogue_image: true,
    is_active: true,
    runtime_payload: { oversized: true },
    dealer_price: 900,
  };
  const product = catalogListFields(family, [{
    code: 'REAL-SKU-01',
    accountingCode: 'ACC-01',
    vitrinCode: 'VIT-01',
    vitrinCodeAliases: ['VIT-OLD-01'],
    size: 'A',
    active: true,
  }]);
  assert.equal(product.code, family.code);
  assert.equal(product.variants[0].code, 'REAL-SKU-01');
  assert.equal(product.variants[0].accountingCode, 'ACC-01');
  assert.equal(product.variants[0].vitrinCode, 'VIT-01');
  assert.deepEqual(product.variants[0].vitrinCodeAliases, ['VIT-OLD-01']);
  assert.ok(!('runtime_payload' in product));
  assert.ok(!('dealer_price' in product));
});

test('public projection removes commercial fields recursively without changing SKU identity', () => {
  const product = catalogListFields({
    code: 'BELT-REAL-01',
    name: 'تسمه',
    images: [],
    technical_specs: [],
    tags: [],
  }, [{ code: 'SKU', size: 'A', prices: { retail: 10 }, stock: 20 }]);
  const safe = publicCatalog({ product, price: 500, stock: 5 });
  assert.equal(safe.price, undefined);
  assert.equal(safe.stock, undefined);
  assert.equal(safe.product.variants[0].prices, undefined);
  assert.equal(safe.product.variants[0].stock, undefined);
  assert.equal(safe.product.variants[0].code, 'SKU');
});

test('Brotli preserves private cache policy and existing Vary headers', async () => {
  const mock = responseMock({
    'cache-control': 'private, no-store',
    vary: 'Cookie',
  });
  const payload = { result: 'تسمه صنعتی '.repeat(4000) };
  await sendCatalogJson({
    get: () => 'br, gzip',
  } as any, mock.response, payload);

  assert.equal(mock.headers.get('content-encoding'), 'br');
  assert.equal(mock.headers.get('cache-control'), 'private, no-store');
  assert.match(mock.headers.get('vary') || '', /Cookie/);
  assert.match(mock.headers.get('vary') || '', /Accept-Encoding/);
  assert.deepEqual(
    JSON.parse(brotliDecompressSync(mock.getBody()!).toString()),
    payload
  );
});

test('Gzip is selected when Brotli is explicitly disabled by q=0', async () => {
  const mock = responseMock();
  const payload = { result: 'catalog '.repeat(3000) };
  await sendCatalogJson({
    get: () => 'br;q=0, gzip;q=1',
  } as any, mock.response, payload);

  assert.equal(mock.headers.get('content-encoding'), 'gzip');
  assert.deepEqual(
    JSON.parse(gunzipSync(mock.getBody()!).toString()),
    payload
  );
});

test('small JSON and clients refusing compression receive identity JSON', async () => {
  const small = responseMock();
  await sendCatalogJson({ get: () => 'br, gzip' } as any, small.response, { ok: true });
  assert.equal(small.headers.get('content-encoding'), undefined);
  assert.deepEqual(JSON.parse(small.getBody()!.toString()), { ok: true });

  const identity = responseMock();
  const payload = { result: 'plain '.repeat(1000) };
  await sendCatalogJson({ get: () => 'br;q=0, gzip;q=0' } as any, identity.response, payload);
  assert.equal(identity.headers.get('content-encoding'), undefined);
  assert.deepEqual(JSON.parse(identity.getBody()!.toString()), payload);
});

test('catalog endpoints fail closed when PostgreSQL is unavailable', async () => {
  const { catalogSummaryApi } = await import('../server/db/catalogApi');
  const previous = process.env.DATA_BACKEND;
  process.env.DATA_BACKEND = 'none';
  const mock = responseMock();
  try {
    await catalogSummaryApi({} as any, mock.response);
    assert.equal(mock.response.statusCode, 503);
    assert.equal(mock.getBody()!.toString().includes('"success":false'), true);
  } finally {
    if (previous === undefined) delete process.env.DATA_BACKEND;
    else process.env.DATA_BACKEND = previous;
  }
});
 + exactCodeIndex + ')'));
  }
});

test('lightweight family DTO preserves real SKU identifiers and omits unrelated payload fields', () => {
  const family = {
    code: 'BELT-REAL-01',
    name: 'تسمه صنعتی',
    brand: 'TEST',
    category_slug: 'belts',
    category_name: 'تسمه',
    images: ['/storage/products/example.webp'],
    technical_specs: [],
    tags: [],
    has_catalogue_image: true,
    is_active: true,
    runtime_payload: { oversized: true },
    dealer_price: 900,
  };
  const product = catalogListFields(family, [{
    code: 'REAL-SKU-01',
    accountingCode: 'ACC-01',
    vitrinCode: 'VIT-01',
    vitrinCodeAliases: ['VIT-OLD-01'],
    size: 'A',
    active: true,
  }]);
  assert.equal(product.code, family.code);
  assert.equal(product.variants[0].code, 'REAL-SKU-01');
  assert.equal(product.variants[0].accountingCode, 'ACC-01');
  assert.equal(product.variants[0].vitrinCode, 'VIT-01');
  assert.deepEqual(product.variants[0].vitrinCodeAliases, ['VIT-OLD-01']);
  assert.ok(!('runtime_payload' in product));
  assert.ok(!('dealer_price' in product));
});

test('public projection removes commercial fields recursively without changing SKU identity', () => {
  const product = catalogListFields({
    code: 'BELT-REAL-01',
    name: 'تسمه',
    images: [],
    technical_specs: [],
    tags: [],
  }, [{ code: 'SKU', size: 'A', prices: { retail: 10 }, stock: 20 }]);
  const safe = publicCatalog({ product, price: 500, stock: 5 });
  assert.equal(safe.price, undefined);
  assert.equal(safe.stock, undefined);
  assert.equal(safe.product.variants[0].prices, undefined);
  assert.equal(safe.product.variants[0].stock, undefined);
  assert.equal(safe.product.variants[0].code, 'SKU');
});

test('Brotli preserves private cache policy and existing Vary headers', async () => {
  const mock = responseMock({
    'cache-control': 'private, no-store',
    vary: 'Cookie',
  });
  const payload = { result: 'تسمه صنعتی '.repeat(4000) };
  await sendCatalogJson({
    get: () => 'br, gzip',
  } as any, mock.response, payload);

  assert.equal(mock.headers.get('content-encoding'), 'br');
  assert.equal(mock.headers.get('cache-control'), 'private, no-store');
  assert.match(mock.headers.get('vary') || '', /Cookie/);
  assert.match(mock.headers.get('vary') || '', /Accept-Encoding/);
  assert.deepEqual(
    JSON.parse(brotliDecompressSync(mock.getBody()!).toString()),
    payload
  );
});

test('Gzip is selected when Brotli is explicitly disabled by q=0', async () => {
  const mock = responseMock();
  const payload = { result: 'catalog '.repeat(3000) };
  await sendCatalogJson({
    get: () => 'br;q=0, gzip;q=1',
  } as any, mock.response, payload);

  assert.equal(mock.headers.get('content-encoding'), 'gzip');
  assert.deepEqual(
    JSON.parse(gunzipSync(mock.getBody()!).toString()),
    payload
  );
});

test('small JSON and clients refusing compression receive identity JSON', async () => {
  const small = responseMock();
  await sendCatalogJson({ get: () => 'br, gzip' } as any, small.response, { ok: true });
  assert.equal(small.headers.get('content-encoding'), undefined);
  assert.deepEqual(JSON.parse(small.getBody()!.toString()), { ok: true });

  const identity = responseMock();
  const payload = { result: 'plain '.repeat(1000) };
  await sendCatalogJson({ get: () => 'br;q=0, gzip;q=0' } as any, identity.response, payload);
  assert.equal(identity.headers.get('content-encoding'), undefined);
  assert.deepEqual(JSON.parse(identity.getBody()!.toString()), payload);
});

test('catalog endpoints fail closed when PostgreSQL is unavailable', async () => {
  const { catalogSummaryApi } = await import('../server/db/catalogApi');
  const previous = process.env.DATA_BACKEND;
  process.env.DATA_BACKEND = 'none';
  const mock = responseMock();
  try {
    await catalogSummaryApi({} as any, mock.response);
    assert.equal(mock.response.statusCode, 503);
    assert.equal(mock.getBody()!.toString().includes('"success":false'), true);
  } finally {
    if (previous === undefined) delete process.env.DATA_BACKEND;
    else process.env.DATA_BACKEND = previous;
  }
});
