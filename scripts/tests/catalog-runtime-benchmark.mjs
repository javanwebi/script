// Read-only HTTP benchmark. Run only against an approved staging host.
const base = process.argv[2];
if (!base) {
  console.error('Usage: node scripts/tests/catalog-runtime-benchmark.mjs https://STAGING-HOST');
  process.exit(2);
}

let origin;
try {
  const parsed = new URL(base);
  if (parsed.protocol !== 'https:') throw new Error('HTTPS is required');
  origin = parsed.origin;
} catch {
  console.error('The benchmark target must be a valid HTTPS staging URL.');
  process.exit(2);
}

const routes = [
  '/api/runtime',
  '/api/runtime?includeProducts=0',
  '/api/catalog/summary',
  '/api/catalog/products?page=1&limit=24',
  '/api/catalog/search?q=%D8%AA%D8%B3%D9%85%D9%87&page=1&limit=24',
];

const headers = { Accept: 'application/json', 'Accept-Encoding': 'br, gzip' };
if (process.env.SANATPISH_BENCHMARK_COOKIE) {
  headers.Cookie = process.env.SANATPISH_BENCHMARK_COOKIE;
}

for (const route of routes) {
  const samples = [];
  for (let index = 0; index < 3; index += 1) {
    const started = performance.now();
    const response = await fetch(new URL(route, origin), {
      headers,
      redirect: 'error',
      cache: 'no-store',
    });
    const body = await response.arrayBuffer(); // Node fetch returns the decoded JSON body.
    const elapsedMs = Math.round((performance.now() - started) * 10) / 10;
    const text = Buffer.from(body).toString('utf8');
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(route + ' returned non-JSON content (HTTP ' + response.status + ').');
    }

    samples.push({
      status: response.status,
      elapsedMs,
      decodedBytes: body.byteLength,
      wireContentLength: response.headers.get('content-length')
        ? Number(response.headers.get('content-length')) : null,
      contentEncoding: response.headers.get('content-encoding') || 'identity',
      productCount: Array.isArray(parsed.products) ? parsed.products.length : null,
      total: parsed.total ?? null,
      familyCount: parsed.familyCount ?? null,
      skuCount: parsed.skuCount ?? null,
      directSkuCount: parsed.directSkuCount ?? null,
    });

    if (!response.ok || parsed.success !== true) process.exitCode = 1;
  }
  console.log(JSON.stringify({ route, samples }, null, 2));
}
