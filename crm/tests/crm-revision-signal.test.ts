import test from 'node:test';
import assert from 'node:assert/strict';
import { crmRevisionGeneration, signalCrmRevision, waitForCrmRevision } from '../server/revisionSignal.ts';

test('committed changes wake every waiting CRM client without a polling delay', async () => {
  const generation = crmRevisionGeneration();
  const a = waitForCrmRevision(generation, new AbortController().signal, 200);
  const b = waitForCrmRevision(generation, new AbortController().signal, 200);
  signalCrmRevision();
  assert.deepEqual(await Promise.all([a, b]), [true, true]);
  assert.equal(await waitForCrmRevision(generation, new AbortController().signal), true);
});

test('idle timeout and disconnected client release pending waits', async () => {
  const controller = new AbortController();
  const pending = waitForCrmRevision(crmRevisionGeneration(), controller.signal);
  controller.abort();
  assert.equal(await pending, false);
  assert.equal(await waitForCrmRevision(crmRevisionGeneration(), new AbortController().signal, 5), false);
});
