import assert from 'node:assert/strict';
import test from 'node:test';
import { OFFLINE_PACK_SHOP_OFFERS, quoteOfflinePackPurchase } from './offline-pack-shop';

test('the offline shop lists only supported packs at the approved 100-coin price', () => {
  assert.deepEqual(OFFLINE_PACK_SHOP_OFFERS.map(({ key, price }) => [key, price]), [
    ['wild', 100],
    ['air', 100],
    ['earth', 100],
    ['water', 100],
    ['fusion', 100],
  ]);
});

test('a single-pack purchase has no bulk bonus', () => {
  assert.deepEqual(quoteOfflinePackPurchase('wild', 1), {
    packKey: 'wild',
    packName: 'Wild Pack',
    pricePerPack: 100,
    purchasedQuantity: 1,
    bonusQuantity: 0,
    receivedQuantity: 1,
    coinsSpent: 100,
  });
});

test('buying ten matching packs grants one additional sealed pack', () => {
  const quote = quoteOfflinePackPurchase('fusion', 10);
  assert.equal(quote.coinsSpent, 1_000);
  assert.equal(quote.purchasedQuantity, 10);
  assert.equal(quote.bonusQuantity, 1);
  assert.equal(quote.receivedQuantity, 11);
});

test('the offline shop rejects unknown packs and invalid quantities', () => {
  assert.throws(() => quoteOfflinePackPurchase('mythic', 1), /not available/i);
  for (const quantity of [0, -1, 1.5, 11, Number.NaN]) {
    assert.throws(() => quoteOfflinePackPurchase('wild', quantity), /between 1 and 10/i);
  }
});
