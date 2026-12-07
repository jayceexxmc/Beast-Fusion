import assert from 'node:assert/strict';
import test from 'node:test';
import { tradingMarketVariantArtworkPath } from './trading-market-art';

test('routes variant art through the shared catalog artwork bucket', () => {
  assert.equal(tradingMarketVariantArtworkPath('catalog/variant.webp'), 'shared:catalog/variant.webp');
  assert.equal(tradingMarketVariantArtworkPath('shared:catalog/variant.webp'), 'shared:catalog/variant.webp');
  assert.equal(tradingMarketVariantArtworkPath(null), null);
});
