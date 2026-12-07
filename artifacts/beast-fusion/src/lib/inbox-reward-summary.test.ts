import assert from 'node:assert/strict';
import test from 'node:test';
import type { InboxClaim } from './inbox-db';
import { summarizeAcceptedRewards } from './inbox-reward-summary';

const claim = (value: Partial<InboxClaim>) => value as InboxClaim;

test('combines matching rewards and preserves trophy forms and card finishes', () => {
  const rewards = summarizeAcceptedRewards([
    claim({ gifts: [
      { kind: 'coins', quantity: 1000, name: 'Coins' },
      { kind: 'trophy', quantity: 1, name: 'Forest Stag', key: 'stag', form: 'invaluable' },
      { kind: 'card', quantity: 2, name: 'Silver Wolf', key: 'wolf', finish: 'golden' },
    ], openings: [] }),
    claim({ gifts: [{ kind: 'coins', quantity: 500, name: 'Coins' }], openings: [] }),
  ]);

  assert.deepEqual(rewards, [
    '1,500 × Coins',
    'Invaluable trophy · Forest Stag',
    '2 × Golden Silver Wolf',
  ]);
});

test('uses the actual randomly awarded cards and league prize', () => {
  const rewards = summarizeAcceptedRewards([
    claim({
      gifts: [
        { kind: 'youknow_mythic', quantity: 2, name: 'Random Mythic animals' },
        { kind: 'minigame_league_card', quantity: 1, name: 'Random rarity card' },
      ],
      openings: [],
      mythic_cards: [
        { id: 'card-1', name: 'Snow Leopard' },
        { id: 'card-2', name: 'Red Panda' },
      ],
      league_reward: { kind: 'card', rarity: 'Rare', quantity: 1, card: { id: 'card-3', name: 'Blue Heron' } },
    }),
  ]);

  assert.deepEqual(rewards, [
    'Mythic card · Snow Leopard',
    'Mythic card · Red Panda',
    'Monthly league card · Blue Heron',
  ]);
});

test('summarizes unopened packs, opened pack contents, bonus drops, and shop grants', () => {
  const rewards = summarizeAcceptedRewards([
    claim({
      gifts: [
        { kind: 'crate', quantity: 2, name: 'Wild Pack', key: 'wild' },
        { kind: 'shop_item', quantity: 1, name: 'Coin bundle', key: 'coin_bundle' },
      ],
      stored_crates: [{ crate_key: 'wild', name: 'Wild Pack', quantity: 2 }],
      openings: [{
        id: 'opening-1',
        request_id: 'request-1',
        cost: 0,
        created_at: '2026-01-01T00:00:00Z',
        crate_name: 'Forest Pack',
        cards: [{ name: 'River Otter' } as never],
        variant: { parent_name: 'Pine Fox', label: 'Aurora' } as never,
        food: 3,
        account_xp: 25,
        fusion_cells: 1,
        bonus_coins: 100,
        coin_shield_awarded: true,
        bonus_rewards: [{ kind: 'food', key: 'food', name: 'Berry Treat', quantity: 2, requested_quantity: 2, status: 'awarded' }],
      } as never],
      shop_items: [{ sku: 'coin_bundle', name: 'Coin bundle', quantity: 1, result: { coins: 250 } }],
    }),
  ]);

  assert.deepEqual(rewards, [
    '2 × Wild Pack · unopened pack',
    'Forest Pack · opened',
    'Pack card · River Otter',
    'Pack variant · Pine Fox · Aurora',
    '3 × Food',
    '25 × Account XP',
    'Fusion Cells',
    '100 × Coins',
    'Coin Shield',
    '2 × Berry Treat',
    'Coin bundle · +250 coins',
  ]);
});
