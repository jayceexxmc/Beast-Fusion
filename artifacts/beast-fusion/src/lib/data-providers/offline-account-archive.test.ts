import assert from 'node:assert/strict';
import test from 'node:test';
import type { OfflineAccountSourceSnapshot } from './supabase-transfer-source';
import { buildOfflineAccountArchive, createOfflineAccountTransferFromSnapshot } from './offline-account-archive';
import { verifyOfflineAccountTransfer } from './offline-account-transfer';

function createSnapshot(): OfflineAccountSourceSnapshot {
  return {
    sourceAccountId: 'private-online-account',
    capturedAt: '2026-12-07T12:00:00.000Z',
    profile: {
      username: 'Offline Player',
      total_xp: 1200,
      level: 6,
      wins: 4,
      losses: 2,
      matches_played: 6,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
      avatar_url: 'avatar/player.webp',
      avatar_border: 'border-rare',
    },
    cards: [{
      id: 'owned-card-1',
      name: 'Clouded Leopard',
      copies: 2,
      owner_id: 'must-not-be-present',
      image_path: 'cards/leopard.webp',
      created_at: '2026-02-01T00:00:00.000Z',
    }],
    gradedCopies: [{
      id: 'graded-copy-1',
      card_id: 'owned-card-1',
      grade: null,
      grade_status: 'pending',
      result_due_at: '2026-12-07T11:00:00.000Z',
      pending_regrade: false,
      regrade_count: 0,
      created_at: '2026-12-06T11:00:00.000Z',
    }],
    gradedCopiesExcludedInTrade: 0,
    cosmeticItems: [{
      id: 'cosmetic-item-1',
      key: 'border-blue',
      kind: 'border',
      name: 'Blue Border',
      symbol: '▧',
      card_id: 'owned-card-1',
      acquired_at: '2026-04-01T00:00:00.000Z',
    }],
    freeOutlineAssignments: [{ card_id: 'owned-card-1', key: 'outline-black' }],
    borderlessCardIds: [],
    ownedVariants: [{
      id: 'owned-variant-1',
      parent_identity: 'animal:clouded-leopard',
      parent_name: 'Clouded Leopard',
      label: 'Moonlit',
      image_path: 'variants/moonlit.webp',
      active: true,
      founder_id: 'must-not-be-exported',
      founder_username: 'Other Player',
      discovered_at: '2026-03-01T00:00:00.000Z',
    }],
    equippedVariants: [{ card_id: 'owned-card-1', variant_id: 'owned-variant-1' }],
    questAssignments: [{
      id: 'daily_visit_bible',
      period: 'daily',
      period_start: '2026-12-07',
      title: 'Visit the Bible Hub',
      description: 'Open the Bible Hub.',
      progress: 1,
      target: 1,
      completed: true,
      claimed: true,
      rewards: {
        coins: 1000,
        accountXp: 500,
        mythicPlusCrates: 0,
        randomCrates: 0,
        fusionCells: 0,
      },
    }],
    lifetimeQuestProgress: [{
      id: 'cards_collected',
      period: 'lifetime',
      title: 'Collect cards',
      description: 'Add card copies to your collection to reach the next milestone.',
      progress: 120,
      target: 150,
      completed: false,
      claimed: false,
      rewards: { coins: 1000, accountXp: 1000, randomCrates: 1, fusionCells: 1 },
    }],
    questClaims: [{
      period: 'daily',
      period_start: '2026-12-07',
      quest_id: 'daily_visit_bible',
      milestone_target: 1,
      claimed_at: '2026-12-07T11:00:00.000Z',
    }],
    questStateCapturedAt: '2026-12-07T12:00:00.000Z',
    trophyWars: {
      ownedTrophies: [{
        id: 'trophy-leopard',
        name: 'Clouded Leopard',
        image_path: 'shared:trophies/leopard.webp',
        active: true,
        created_at: '2026-04-01T00:00:00.000Z',
        quantity: 2,
        invaluable_quantity: 1,
        monochrome_quantity: 0,
      }],
      progress: [{
        trophy_id: 'trophy-leopard',
        wins: 12,
        gold_unlocked_at: '2026-06-01T00:00:00.000Z',
        xp_total: 125,
        upgrades_used: 1,
      }],
      teams: [{
        slot: 1,
        name: 'Pines Team',
        roster: [{ trophy_id: 'trophy-leopard', form: 'standard', class: 'defender' }],
        updated_at: '2026-06-01T00:00:00.000Z',
      }],
    },
    decks: [{
      id: 'deck-1',
      name: 'Wild Deck',
      card_ids: ['owned-card-1'],
      updated_at: '2026-04-01T00:00:00.000Z',
    }],
    coinWallet: { balance: 8000, updated_at: '2026-05-01T00:00:00.000Z' },
    careWallet: { food: 12, fusion_cells: 3, pet_pills: 2 },
    companions: [{
      card_id: 'owned-card-1',
      level: 8,
      xp: 44,
      training_stats: { strength: 3, luck: 1, beauty: 0, speed: 2, endurance: 1 },
      user_id: 'must-not-be-present',
      last_tick: '2026-06-01T00:00:00.000Z',
    }],
    petSlots: [{
      slot_number: 1,
      card_id: 'owned-card-1',
      created_at: '2026-05-01T00:00:00.000Z',
    }],
    activeCare: { card_id: 'owned-card-1', exploration: null },
    careBreeding: {
      id: 'breeding-1',
      card_id: 'owned-card-1',
      card_name: 'Clouded Leopard',
      food_required: 3,
      created_at: '2026-05-01T00:00:00.000Z',
    },
    inventory: {
      crate_items: [{ crate_key: 'starter', quantity: 2, updated_at: '2026-04-01T00:00:00.000Z' }],
      ranked_items: { mythic_plus: 1, unique_crates: 0, variant_tokens: 3, milestones: 4 },
      graded_packs: [{ grade_target: 8, remaining_quantity: 2, created_at: '2026-04-01T00:00:00.000Z' }],
      treasures: [{
        treasure_id: 'treasure-1',
        quantity: 1,
        acquired_at: '2026-04-01T00:00:00.000Z',
        name: 'Straw Captain Hat',
        rarity: 'mythical',
        image_path: 'shared:treasures/hat.webp',
        sell_value: 8000,
      }],
      treasure_favorites: [{ slot: 1, treasure_id: 'treasure-1' }],
    },
    artworkPaths: ['avatar/player.webp', 'cards/leopard.webp', 'shared:trophies/leopard.webp', 'variants/moonlit.webp'],
    omissions: [
      'full Care Den activities/history and local pack/treasure gameplay are not available yet',
      'avatar cosmetics, level rewards, and browser preferences are not transferred yet',
      'Trophy Wars active matches, multiplayer, weekly standings, and online reward history are not transferred',
      'other mode-specific saves and history are not transferred until their local games are ported',
    ],
  };
}

const stagedArtwork = {
  'avatar/player.webp': 'offline-assets/avatar-player.webp',
  'cards/leopard.webp': 'offline-assets/cards/leopard.webp',
  'variants/moonlit.webp': 'offline-assets/variants/moonlit.webp',
  'shared:treasures/hat.webp': 'offline-assets/treasures/hat.webp',
  'shared:trophies/leopard.webp': 'offline-assets/trophies/leopard.webp',
};

test('account snapshot maps supported progress into a validated offline archive', () => {
  const result = buildOfflineAccountArchive(createSnapshot(), stagedArtwork);
  const slot = result.archive.slots[0]!;

  assert.equal(result.archive.profile.username, 'Offline Player');
  assert.equal(result.archive.slots[0]?.level, 6);
  assert.deepEqual(slot.tables.wallets, [{
    currency: 'coins',
    balance: 8000,
    updated_at: '2026-05-01T00:00:00.000Z',
  }]);
  assert.deepEqual(
    slot.tables.inventory.map((row) => [row.item_id, row.quantity]),
    [
      ['food', 12],
      ['fusion_cells', 3],
      ['pet_pills', 2],
      ['crate:starter', 2],
      ['ranked:mythic_plus', 1],
      ['ranked:variant_tokens', 3],
      ['graded_card_pack:8', 2],
      ['treasure:treasure-1', 1],
      ['treasure_favorite:1', 1],
      ['trophy-wars:trophy-leopard', 2],
    ],
  );
  assert.equal(slot.tables.cards[0]?.quantity, 2);
  assert.deepEqual(slot.tables.gradedCopies, [{
    id: 'graded-copy-1',
    card_id: 'owned-card-1',
    grade: null,
    status: 'pending',
    data_json: JSON.stringify({
      result_due_at: '2026-12-07T11:00:00.000Z',
      pending_regrade: false,
      regrade_count: 0,
      created_at: '2026-12-06T11:00:00.000Z',
    }),
    updated_at: '2026-12-06T11:00:00.000Z',
  }]);
  const card = JSON.parse(String(slot.tables.cards[0]?.data_json)) as Record<string, unknown>;
  assert.equal(card.image_path, 'offline-assets/cards/leopard.webp');
  assert.equal('owner_id' in card, false);
  assert.deepEqual(JSON.parse(String(slot.tables.decks[0]?.card_ids_json)), ['owned-card-1']);
  const pet = JSON.parse(String(slot.tables.pets[0]?.data_json)) as Record<string, unknown>;
  assert.equal(pet.level, 8);
  assert.deepEqual(pet.training_stats, { strength: 3, luck: 1, beauty: 0, speed: 2, endurance: 1 });
  assert.equal('user_id' in pet, false);
  const transferredTreasure = slot.tables.inventory.find((row) => row.item_id === 'treasure:treasure-1');
  assert.ok(transferredTreasure);
  assert.equal(JSON.parse(String(transferredTreasure.data_json)).image_path, 'offline-assets/treasures/hat.webp');
  const transferredTrophy = slot.tables.inventory.find((row) => row.item_id === 'trophy-wars:trophy-leopard');
  assert.ok(transferredTrophy);
  const transferredTrophyData = JSON.parse(String(transferredTrophy.data_json)) as Record<string, unknown>;
  assert.equal(transferredTrophyData.image_path, 'offline-assets/trophies/leopard.webp');
  assert.equal(transferredTrophyData.invaluable_quantity, 1);
  const trophyProgress = slot.tables.gameState.find((row) => row.feature_key === 'trophy-wars-account-progress');
  assert.ok(trophyProgress);
  const trophyProgressState = JSON.parse(String(trophyProgress.state_json)) as {
    progress: Array<{ wins: number; xp_total: number; upgrades_used: number }>;
    teams: Array<{ name: string; roster: Array<{ trophy_id: string }> }>;
  };
  assert.deepEqual(trophyProgressState.progress[0], {
    trophy_id: 'trophy-leopard',
    wins: 12,
    gold_unlocked_at: '2026-06-01T00:00:00.000Z',
    xp_total: 125,
    upgrades_used: 1,
  });
  assert.equal(trophyProgressState.teams[0]?.roster[0]?.trophy_id, 'trophy-leopard');
  assert.ok(slot.tables.gameState.find((row) => row.feature_key === 'care-pet-slots'));
  assert.ok(slot.tables.gameState.find((row) => row.feature_key === 'care-breeding-progress'));
  const appearance = JSON.parse(String(slot.tables.cosmetics[0]?.data_json)) as Record<string, unknown>;
  assert.equal(appearance.avatar_url, 'offline-assets/avatar-player.webp');
  const ownedCosmetic = slot.tables.cosmetics.find((row) => row.cosmetic_id === 'item:cosmetic-item-1');
  assert.ok(ownedCosmetic);
  assert.equal(JSON.parse(String(ownedCosmetic.data_json)).card_id, 'owned-card-1');
  const outlineAssignment = slot.tables.cosmetics.find((row) => row.cosmetic_id === 'free-outline:owned-card-1');
  assert.ok(outlineAssignment);
  const variant = slot.tables.cosmetics.find((row) => row.cosmetic_id === 'variant:owned-variant-1');
  assert.ok(variant);
  const variantData = JSON.parse(String(variant.data_json)) as Record<string, unknown>;
  assert.equal(variantData.image_path, 'offline-assets/variants/moonlit.webp');
  assert.equal('founder_id' in variantData, false);
  assert.equal('founder_username' in variantData, false);
  assert.ok(slot.tables.cosmetics.some((row) => row.cosmetic_id === 'variant-equip:owned-card-1'));
  assert.equal(slot.tables.achievements.length, 1);
  assert.equal(slot.tables.achievements[0]?.achievement_id, 'online-quest:daily:2026-12-07:daily_visit_bible:1');
  const achievement = JSON.parse(String(slot.tables.achievements[0]?.data_json)) as Record<string, unknown>;
  assert.equal('reward_receipt' in achievement, false);
  const questProgress = slot.tables.gameState.find((row) => row.feature_key === 'imported-quest-progress');
  assert.ok(questProgress);
  const questState = JSON.parse(String(questProgress.state_json)) as {
    assignments: Array<{ claimed: boolean }>;
    lifetime_progress: Array<{ progress: number }>;
  };
  assert.equal(questState.assignments[0]?.claimed, true);
  assert.equal(questState.lifetime_progress[0]?.progress, 120);
  assert.deepEqual(result.omissions, [
    'full Care Den activities/history and local pack/treasure gameplay are not available yet',
    'avatar cosmetics, level rewards, and browser preferences are not transferred yet',
    'Trophy Wars active matches, multiplayer, weekly standings, and online reward history are not transferred',
    'other mode-specific saves and history are not transferred until their local games are ported',
  ]);
  assert.equal(slot.tables.currencyLedger.length, 0);
});

test('account archive creation refuses artwork that has not been staged locally', () => {
  assert.throws(
    () => buildOfflineAccountArchive(createSnapshot(), {}),
    /no staged local copy/i,
  );
});

test('account archive rejects Trophy Wars special forms beyond the owned copy count', () => {
  const snapshot = createSnapshot();
  snapshot.trophyWars.ownedTrophies[0]!.monochrome_quantity = 2;
  assert.throws(
    () => buildOfflineAccountArchive(snapshot, stagedArtwork),
    /more special-form trophies than owned copies/i,
  );
});

test('account archive creation rejects decks that point outside the transferred collection', () => {
  const snapshot = createSnapshot();
  snapshot.decks[0]!.card_ids = ['missing-card'];
  assert.throws(
    () => buildOfflineAccountArchive(snapshot, stagedArtwork),
    /refers to a card that is not in the transferred collection/i,
  );
});

test('account transfer envelope contains the mapped archive without persisting the online account ID', async () => {
  const snapshot = createSnapshot();
  const { transfer, omissions } = await createOfflineAccountTransferFromSnapshot(
    snapshot,
    stagedArtwork,
    { createId: () => '123e4567-e89b-42d3-a456-426614174000' },
  );
  const verified = await verifyOfflineAccountTransfer(transfer);
  const serialized = JSON.stringify(verified);

  assert.equal(verified.archive.profile.username, 'Offline Player');
  assert.equal(serialized.includes(snapshot.sourceAccountId), false);
  assert.equal(verified.accountDigest.length, 64);
  assert.equal(omissions.length, 4);
});
