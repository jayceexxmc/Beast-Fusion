import test from 'node:test';
import assert from 'node:assert/strict';
import { storeBonus, storePriceCents } from './store-pricing';

test('fixed randomized fusion offer is one item at the displayed price', () => {
  assert.equal(storePriceCents('mythic-fusion', 1), 200);
  assert.equal(storePriceCents('mythic-fusion', 2), null);
});

test('Supporter Pack is a single $5 one-time offer', () => {
  assert.equal(storePriceCents('supporter-30', 1), 500);
  assert.equal(storePriceCents('supporter-30', 2), null);
});

test('30 Day Devotional Generator Pack is a single $10 one-time offer', () => {
  assert.equal(storePriceCents('devotional-pack-30', 1), 1_000);
  assert.equal(storePriceCents('devotional-pack-30', 2), null);
});

test('Custom-trophy vouchers are a single $2 one-time offer', () => {
  assert.equal(storePriceCents('custom-trophy-voucher', 1), 200);
  assert.equal(storePriceCents('custom-trophy-voucher', 2), null);
  assert.equal(storeBonus('custom-trophy-voucher', 1).bonus_quantity, 0);
});

test('paid spinner bundle quantities use full per-spin prices', () => {
  assert.deepEqual(
    Array.from({ length: 10 }, (_, index) => storePriceCents('daily-spin-paid', index + 1)),
    [100, 200, 300, 400, 500, 600, 700, 800, 900, 1_000],
  );
});

test('bundle pricing is linear and bonus tiers apply to coins, Fusion Cells, and Coin Shields', () => {
  assert.equal(storePriceCents('coins-20000', 2), 1_000);
  assert.equal(storePriceCents('fusion-cells-5', 6), 600);
  assert.equal(storePriceCents('fusion-cells-5', 10), 1_000);
  assert.equal(storePriceCents('coin-shield-10', 4), 2_000);
  assert.equal(storePriceCents('cloudflare-art-retries', 10), 1_000);
  assert.deepEqual(
    Array.from({ length: 10 }, (_, index) => storeBonus('coins-20000', index + 1).bonus_percent),
    [0, 5, 10, 15, 20, 25, 25, 25, 25, 25],
  );
  assert.deepEqual(
    Array.from({ length: 10 }, (_, index) => storeBonus('fusion-cells-5', index + 1).bonus_quantity),
    [0, 1, 1, 3, 3, 3, 5, 5, 5, 5],
  );
  assert.deepEqual(
    Array.from({ length: 10 }, (_, index) => storeBonus('coin-shield-3', index + 1).bonus_quantity),
    [0, 1, 1, 3, 3, 3, 5, 5, 5, 5],
  );
  assert.equal(storeBonus('custom-voucher', 10).bonus_quantity, 0);
});
