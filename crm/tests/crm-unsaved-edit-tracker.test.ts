import test from 'node:test';
import assert from 'node:assert/strict';
import { UnsavedEditTracker } from '../src/services/unsavedEditTracker.ts';

test('dirty forms remain protected until their save succeeds', () => {
  const tracker = new UnsavedEditTracker();
  tracker.markEdited();
  tracker.beginMutation('save-1');
  assert.equal(tracker.isDirty(), true);
  assert.equal(tracker.completeMutation('save-1'), true);
  assert.equal(tracker.isDirty(), false);
});

test('a later edit during an in-flight save remains dirty and blocks automatic refresh', () => {
  const tracker = new UnsavedEditTracker();
  tracker.markEdited();
  tracker.beginMutation('save-1');
  tracker.markEdited();
  assert.equal(tracker.completeMutation('save-1'), false);
  assert.equal(tracker.isDirty(), true);
});

test('failed mutations and obsolete-session resets never clear unsaved edits incorrectly', () => {
  const tracker = new UnsavedEditTracker();
  tracker.markEdited();
  tracker.beginMutation('save-fails');
  tracker.failMutation('save-fails');
  assert.equal(tracker.isDirty(), true);
  tracker.reset();
  assert.equal(tracker.isDirty(), false);
  assert.equal(tracker.completeMutation('save-fails'), false);
});
