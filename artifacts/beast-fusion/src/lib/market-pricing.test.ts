import assert from 'node:assert/strict';
import test from 'node:test';
import { MARKET_CARD_PRICES, marketCardBasePrice } from './market-pricing';

test('Featured Shop prices distinguish new cards from owned duplicates by rarity', () => {
  assert.deepEqual(MARKET_CARD_PRICES, {
    common: { newCard: 50, duplicate: 25 },
    uncommon: { newCard: 100, duplicate: 50 },
    rare: { newCard: 500, duplicate: 250 },
    epic: { newCard: 1000, duplicate: 500 },
    legendary: { newCard: 2000, duplicate: 800 },
    mythical: { newCard: 5000, duplicate: 2000 },
  });
  assert.equal(marketCardBasePrice('common', 0), 50);
  assert.equal(marketCardBasePrice('common', 1), 25);
  assert.equal(marketCardBasePrice('mythical', 0), 5000);
  assert.equal(marketCardBasePrice('mythical', 3), 2000);
});
