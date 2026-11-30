import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APPROVED_FORZA_VISION_IMAGES } from '../src/utils/forzaVisionAllowlist';
import { buildForzaVisionSearchCorpus } from '../src/services/forzaVisionSearchCorpus';
import type { CatalogImageRecord } from '../src/services/catalogImageCorpus';

const makeInputs = () => {
  const manifest = Array.from({ length: 869 }, (_, index) => ({
    fileName: `e(${index + 1}).png`,
    label: `Archive photo ${index + 1}`,
  }));
  const revisions = new Map(manifest.map(row => [row.fileName, 'a'.repeat(64)]));
  const approvedImages: CatalogImageRecord[] = APPROVED_FORZA_VISION_IMAGES.map(id => ({
    id,
    url: '/storage/products/catalog/' + id,
    label: 'Owner-approved reference',
    revision: 'a'.repeat(64),
    bindings: [{ familyCode: 'PFAM-TEST-APPROVED', code: 'SKU-TEST-APPROVED', verified: true }],
  }));
  return { manifest, revisions, approvedImages };
};

test('FORZA indexes all 869 archive photos but attaches product bindings only to the 14 owner-approved SKU photos', () => {
  const { manifest, revisions, approvedImages } = makeInputs();
  const corpus = buildForzaVisionSearchCorpus(manifest, approvedImages, revisions);

  assert.equal(corpus.length, 869);
  assert.equal(new Set(corpus.map(row => row.id)).size, 869);
  assert.equal(corpus.filter(row => row.bindings.length > 0).length, 14);
  assert.equal(corpus.filter(row => row.bindings.length === 0).length, 855);
  assert.deepEqual(corpus.filter(row => row.bindings.length > 0).map(row => row.id).sort(), [...APPROVED_FORZA_VISION_IMAGES].sort());
  assert.deepEqual(corpus.filter(row => row.bindings.length === 0).map(row => row.id).sort(),
    manifest.map(row => row.fileName).filter(id => !APPROVED_FORZA_VISION_IMAGES.includes(id as typeof APPROVED_FORZA_VISION_IMAGES[number])).sort());
});

test('an unapproved archive photo can never generate a FORZA product suggestion', async () => {
  const { manifest, revisions, approvedImages } = makeInputs();
  const corpus = buildForzaVisionSearchCorpus(manifest, approvedImages, revisions);
  const { localModelSuggestions } = await import('../src/services/localModelSuggestions');
  const { localVisionResult } = await import('../src/services/localVision');
  const product = {
    code: 'PFAM-TEST-APPROVED',
    name: 'قطعه آزمون تأییدشده',
    active: true,
    variants: [{ code: 'SKU-TEST-APPROVED', name: 'SKU آزمون', size: '10×10', active: true, images: ['/storage/products/catalog/' + APPROVED_FORZA_VISION_IMAGES[0]] }],
  } as any;
  const unapproved = corpus.find(row => row.id === 'e(1).png')!;
  const approved = corpus.find(row => row.id === APPROVED_FORZA_VISION_IMAGES[0])!;

  assert.deepEqual(localModelSuggestions([{ row: unapproved, score: 0.99, visualScore: 0.99 }], [product], [], 0.65), []);
  const suggestions = localModelSuggestions([{ row: approved, score: 0.99, visualScore: 0.99 }], [product], [], 0.65);
  assert.deepEqual(suggestions.map(item => item.code), ['SKU-TEST-APPROVED']);

  const result = localVisionResult(
    corpus.map(row => ({ row, score: 0.99, visualScore: 0.99 })),
    [product],
    { total: 869, indexed: 869, ready: true },
    '/customer-upload',
  );
  const approvedIds = new Set<string>(APPROVED_FORZA_VISION_IMAGES);
  assert.ok(result.catalogImageMatches?.length);
  assert.ok(result.catalogImageMatches?.every(match => approvedIds.has(match.imageId)));
  assert.deepEqual(result.modelSuggestions?.map(item => item.code), ['SKU-TEST-APPROVED']);
  assert.ok(result.similarCandidates?.every(item => item.code === 'SKU-TEST-APPROVED'));
});

test('FORZA refuses an incomplete, duplicated, or unversioned 869-photo corpus', () => {
  const { manifest, revisions, approvedImages } = makeInputs();
  assert.throws(() => buildForzaVisionSearchCorpus(manifest.slice(1), approvedImages, revisions), /869/);
  const duplicated = [...manifest];
  duplicated[868] = { ...duplicated[868], fileName: duplicated[0].fileName };
  assert.throws(() => buildForzaVisionSearchCorpus(duplicated, approvedImages, revisions), /Duplicate|869/);
  const missingRevision = new Map(revisions);
  missingRevision.delete('e(869).png');
  assert.throws(() => buildForzaVisionSearchCorpus(manifest, approvedImages, missingRevision), /SHA-256/);
});
