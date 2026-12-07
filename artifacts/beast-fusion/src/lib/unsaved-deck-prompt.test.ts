import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldWarnForUnsavedDeck } from './unsaved-deck-prompt';

test('warns once for a changed deck draft until that draft changes again', () => {
  const saved = 'saved deck';
  const firstDraft = 'first unsaved edit';
  const nextDraft = 'another unsaved edit';

  assert.equal(shouldWarnForUnsavedDeck(firstDraft, saved, null), true);
  assert.equal(shouldWarnForUnsavedDeck(firstDraft, saved, firstDraft), false);
  assert.equal(shouldWarnForUnsavedDeck(nextDraft, saved, firstDraft), true);
  assert.equal(shouldWarnForUnsavedDeck(saved, saved, firstDraft), false);
});
