import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogActionUnavailableMessage } from './catalog-action-errors';

test('Care Den claim failures explain safe claim recovery without pack-opening language', () => {
  const message = catalogActionUnavailableMessage('bf_care_claim_levels');
  assert.match(message, /level claim/i);
  assert.match(message, /retrying uses the same request/i);
  assert.match(message, /will not award the same level twice/i);
  assert.doesNotMatch(message, /opening/i);
});

test('ambiguous-column Care Den errors tell players not to keep retrying', () => {
  const message = catalogActionUnavailableMessage('bf_care_claim_levels', '42702');
  assert.match(message, /database error/i);
  assert.match(message, /did not complete/i);
  assert.match(message, /do not keep retrying/i);
});

test('pack-opening failures retain their saved-opening recovery guidance', () => {
  assert.equal(
    catalogActionUnavailableMessage('bf_open_crate_inventory_item'),
    'The catalog service is temporarily unavailable. Your saved opening can be resumed safely.',
  );
  assert.equal(
    catalogActionUnavailableMessage('bf_open_crate_inventory'),
    'The catalog service is temporarily unavailable. Your saved opening can be resumed safely.',
  );
});

test('other catalog failures do not claim that a pack opening is pending', () => {
  assert.equal(
    catalogActionUnavailableMessage('bf_catalog_lookup'),
    'The catalog service is temporarily unavailable. Please retry this action.',
  );
});
