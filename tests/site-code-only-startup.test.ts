import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import test from 'node:test';

const server = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');

test('startup maintenance suppression still loads persisted embeddings and features before the backfill guard', () => {
  for (const [name, loadGuard] of [['Embedding', 'if(!backfill || !JINA_API_KEY)return;'], ['Feature', 'if(!backfill)return;']]) {
    const start = server.indexOf('async function buildImage' + name + 'Index(backfill = true)');
    assert.ok(start >= 0);
    const rest = server.slice(start);
    const loaded = rest.indexOf('Loaded ');
    const guard = rest.indexOf(loadGuard);
    assert.ok(loaded >= 0 && guard > loaded);
    assert.ok(guard < rest.indexOf('const missing='));
    assert.ok(guard < rest.indexOf('insert into public.catalog_image_features'));
  }
});

test('one opt-in startup flag suppresses index backfill, network probes and storage migration, not normal application writes', () => {
  const startup = server.slice(server.indexOf('async function start()'));
  assert.match(startup, /SANATPISH_SUPPRESS_BOOT_MAINTENANCE === '1'/);
  assert.match(startup, /buildImageFeatureIndex\(!suppressBootMaintenance\)/);
  assert.match(startup, /buildImageEmbeddingIndex\(!suppressBootMaintenance\)/);
  assert.match(startup, /!suppressBootMaintenance\)retryVisionWarmup/);
  assert.match(startup, /!suppressBootMaintenance\)void \(internalForzaVoiceUrl/);
  assert.match(startup, /!suppressBootMaintenance && process\.env\.FORZA_PROVIDER_PROBE_ON_BOOT/);
  assert.match(startup, /!suppressBootMaintenance && process\.env\.CATALOG_IMAGE_VOLUME_MIGRATE_ON_BOOT/);
  const adminUpload = server.slice(server.indexOf('registerProductImageStorage(app,async()=>'), server.indexOf("app.use('/api/ai'"));
  assert.match(adminUpload, /buildImageFeatureIndex\(\)/);
  assert.match(adminUpload, /buildImageEmbeddingIndex\(\)/);
});
