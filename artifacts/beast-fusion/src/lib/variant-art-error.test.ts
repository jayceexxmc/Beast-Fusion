import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VariantArtworkGenerationError, variantArtworkErrorMessage } from './variant-art-error';

test('keeps Cloudflare quota and retry details visible to catalog admins', () => {
  const message = `Cloudflare reports that its AI usage limit has been reached. Cloudflare says: Monthly usage limit exceeded (Cloudflare code 12345). Cloudflare's retry information indicates it may be available again at ${new Date(Date.now() + 60_000).toISOString()} (UTC).`;
  assert.equal(variantArtworkErrorMessage(new VariantArtworkGenerationError(message)), message);
});

test('continues to sanitize unrelated player-facing errors', () => {
  assert.equal(variantArtworkErrorMessage(new Error('Failed to fetch')), 'Connection problem. Check your connection and try again.');
});
