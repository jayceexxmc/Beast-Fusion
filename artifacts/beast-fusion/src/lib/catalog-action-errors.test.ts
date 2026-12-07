import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogActionFallbackMessage } from './catalog-action-errors';

test('Care Den claim fallback describes safe retry and exactly-once rewards', () => {
  const message = catalogActionFallbackMessage('bf_care_claim_levels');
  assert.match(message, /level claim/i);
  assert.match(message, /retrying uses the same request/i);
  assert.match(message, /will not award the same level twice/i);
  assert.doesNotMatch(message, /opening/i);
});

test('pack-opening fallback preserves saved-opening recovery guidance', () => {
  assert.equal(
    catalogActionFallbackMessage('bf_open_crate_inventory_item'),
    'The catalog service is temporarily unavailable. Your saved opening can be resumed safely.',
  );
});

test('other catalog actions use neutral retry guidance', () => {
  assert.doesNotMatch(catalogActionFallbackMessage('bf_catalog_lookup'), /opening/i);
});
