import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readOfflineAccountSourceSnapshot } from './supabase-transfer-source';

function createReadOnlyClient() {
  const calls: Array<{ table: string; column?: string; ownerId?: string; offset?: number }> = [];
  const rpcCalls: string[] = [];
  let petTrainingRows: unknown = [{
    card_id: 'card-1',
    training_stats: {
      strength: '3',
      luck: '1',
      beauty: '0',
      speed: '2',
      endurance: '1',
    },
  }];
  const tables: Record<string, unknown[]> = {
    profiles: [{
      id: 'online-user-secret',
      username: 'Player',
      email: 'private@example.test',
      total_xp: 240,
      level: 4,
      wins: 2,
      losses: 1,
      matches_played: 3,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
      avatar_url: 'avatar/player.png',
    }],
    cards: [{
      id: 'card-1',
      owner_id: 'online-user-secret',
      name: 'Clouded Leopard',
      copies: 1,
      image_path: 'players/pet.png',
      created_at: '2026-01-01T00:00:00.000Z',
    }],
    decks: [{
      id: 'deck-1',
      owner_id: 'online-user-secret',
      name: 'Starter',
      card_ids: ['card-1'],
      updated_at: '2026-02-01T00:00:00.000Z',
    }],
    bf_wallets: [{ user_id: 'online-user-secret', balance: 800, updated_at: '2026-03-01T00:00:00.000Z' }],
    bf_care_wallets: [{ user_id: 'online-user-secret', food: 5, fusion_cells: 2, pet_pills: 1 }],
    bf_companions: [{
      user_id: 'online-user-secret',
      card_id: 'card-1',
      level: 12,
      xp: 75,
      last_tick: '2026-03-01T00:00:00.000Z',
    }],
    bf_care_pet_slots: [{
      user_id: 'online-user-secret',
      slot_number: 2,
      card_id: 'card-1',
    }],
    bf_care_active: [{ user_id: 'online-user-secret', card_id: 'card-1', exploration: null }],
    bf_care_breeding: [{
      user_id: 'online-user-secret',
      id: 'breeding-1',
      card_id: 'card-1',
      card_name: 'Clouded Leopard',
      food_required: 3,
      created_at: '2026-05-01T00:00:00.000Z',
    }],
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'online-user-secret' } }, error: null }) },
    from(table: string) {
      let ownerId: string | undefined;
      let ownerColumn: string | undefined;
      let offset = 0;
      const builder = {
        select: () => builder,
        eq: (column: string, value: string) => {
          ownerColumn = column;
          ownerId = value;
          return builder;
        },
        order: () => builder,
        range: async (from: number) => {
          offset = from;
          calls.push({ table, column: ownerColumn, ownerId, offset });
          return { data: tables[table] ?? [], error: null };
        },
        maybeSingle: async () => {
          calls.push({ table, column: ownerColumn, ownerId });
          return { data: (tables[table] ?? [])[0] ?? null, error: null };
        },
      };
      return builder;
    },
    rpc: async (name: string) => {
      rpcCalls.push(name);
      if (name === 'bf_offline_transfer_inventory_state') {
        return {
          data: {
            crate_items: [{ crate_key: 'starter', quantity: 2, updated_at: '2026-04-01T00:00:00.000Z' }],
            ranked_items: { mythic_plus: 1, unique_crates: 0, variant_tokens: 2, milestones: 1 },
            graded_packs: [{ grade_target: 8, remaining_quantity: 1, created_at: '2026-04-01T00:00:00.000Z' }],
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
          error: null,
        };
      }
      if (name === 'bf_offline_transfer_pet_training_state') {
        return { data: petTrainingRows, error: null };
      }
      if (name === 'bf_trophy_wars_state') {
        return {
          data: {
            owned_trophies: [{
              id: 'trophy-1',
              name: 'Clouded Leopard',
              image_path: 'shared:trophies/leopard.webp',
              active: true,
              created_at: '2026-04-01T00:00:00.000Z',
              quantity: 2,
              invaluable_quantity: 1,
              monochrome_quantity: 0,
              user_id: 'online-user-secret',
            }],
            trophy_progress: [{
              trophy_id: 'trophy-1',
              wins: 4,
              gold_unlocked_at: null,
              xp_total: 125,
              upgrades_used: 1,
            }],
            teams: [{
              slot: 1,
              name: 'Pines Team',
              roster: [{ trophy_id: 'trophy-1', form: 'standard', class: 'defender' }],
              updated_at: '2026-06-01T00:00:00.000Z',
            }],
          },
          error: null,
        };
      }
      if (name !== 'bf_offline_transfer_grading_state') {
        if (name === 'bf_cosmetics_state') {
          return {
            data: {
              catalog: [{ key: 'global-unowned-item' }],
              items: [{
                id: 'owned-cosmetic-1',
                key: 'border-blue',
                kind: 'border',
                card_id: 'card-1',
                acquired_at: '2026-04-01T00:00:00.000Z',
                user_id: 'online-user-secret',
              }],
              free_outline_assignments: [{ card_id: 'card-1', key: 'outline-black' }],
              borderless_card_ids: [],
            },
            error: null,
          };
        }
        if (name === 'bf_discovery_art_state') {
          return {
            data: {
              variants: [{
                id: 'owned-variant-1',
                parent_identity: 'animal:clouded-leopard',
                parent_name: 'Clouded Leopard',
                label: 'Moonlit',
                image_path: 'variants/moonlit.webp',
                active: true,
                founder_id: 'another-account-secret',
                founder_username: 'Other Player',
                owned: true,
              }],
              equips: [{ card_id: 'card-1', variant_id: 'owned-variant-1' }],
              submissions: [{ image_path: 'private-submission-not-to-copy.png' }],
              eligible_fusions: [{ identity: 'global-discovery-not-to-copy' }],
            },
            error: null,
          };
        }
        if (name === 'bf_offline_transfer_quest_state') {
          return {
            data: {
              captured_at: '2026-12-07T12:00:00.000Z',
              assignments: [{ id: 'daily_visit_bible', period: 'daily', claimed: true }],
              lifetime_progress: [{ id: 'cards_collected', period: 'lifetime' }],
              claims: [{
                period: 'daily',
                period_start: '2026-12-07',
                quest_id: 'daily_visit_bible',
                milestone_target: 1,
                claimed_at: '2026-12-07T11:00:00.000Z',
              }],
            },
            error: null,
          };
        }
        throw new Error(`Unexpected transfer source RPC: ${name}`);
      }
      return {
        data: {
          copies: [{
            id: 'graded-copy-1',
            owner_id: 'online-user-secret',
            card_id: 'card-1',
            grade: null,
            grade_status: 'pending',
            result_due_at: '2026-12-07T11:00:00.000Z',
            pending_regrade: false,
            regrade_count: 0,
            created_at: '2026-12-06T11:00:00.000Z',
          }],
          excluded_in_trade: 0,
        },
        error: null,
      };
    },
  };
  return {
    calls,
    rpcCalls,
    client: client as unknown as SupabaseClient,
    setPetTrainingRows(value: unknown) { petTrainingRows = value; },
  };
}

test('transfer source reads only the signed-in account and uses the safe grading snapshot', async () => {
  const { calls, rpcCalls, client } = createReadOnlyClient();
  const snapshot = await readOfflineAccountSourceSnapshot(client, {
    now: () => '2026-12-07T12:00:00.000Z',
  });

  assert.equal(snapshot.sourceAccountId, 'online-user-secret');
  assert.equal(snapshot.profile.username, 'Player');
  assert.equal('id' in snapshot.profile, false);
  assert.equal('email' in snapshot.profile, false);
  assert.equal('owner_id' in snapshot.cards[0]!, false);
  assert.equal('user_id' in snapshot.companions[0]!, false);
  assert.equal('user_id' in snapshot.petSlots[0]!, false);
  assert.equal('user_id' in snapshot.careBreeding!, false);
  assert.equal(snapshot.petSlots[0]?.card_id, 'card-1');
  assert.deepEqual(snapshot.companions[0]?.training_stats, {
    strength: 3,
    luck: 1,
    beauty: 0,
    speed: 2,
    endurance: 1,
  });
  assert.equal('owner_id' in snapshot.gradedCopies[0]!, false);
  assert.equal('user_id' in snapshot.cosmeticItems[0]!, false);
  assert.equal('founder_id' in snapshot.ownedVariants[0]!, false);
  assert.equal('founder_username' in snapshot.ownedVariants[0]!, true);
  assert.equal(snapshot.trophyWars.ownedTrophies[0]?.id, 'trophy-1');
  assert.equal('user_id' in snapshot.trophyWars.ownedTrophies[0]!, false);
  assert.equal(snapshot.trophyWars.progress[0]?.xp_total, 125);
  assert.equal(snapshot.trophyWars.teams[0]?.name, 'Pines Team');
  assert.equal(snapshot.questAssignments[0]?.id, 'daily_visit_bible');
  assert.equal(snapshot.questClaims[0]?.quest_id, 'daily_visit_bible');
  assert.equal(snapshot.questStateCapturedAt, '2026-12-07T12:00:00.000Z');
  assert.equal(snapshot.gradedCopies[0]?.grade_status, 'pending');
  assert.equal(snapshot.gradedCopiesExcludedInTrade, 0);
  assert.deepEqual(snapshot.artworkPaths, [
    'avatar/player.png',
    'players/pet.png',
    'shared:treasures/hat.webp',
    'shared:trophies/leopard.webp',
    'variants/moonlit.webp',
  ]);
  assert.deepEqual(snapshot.omissions, [
    'specialized pack/treasure gameplay and full Care Den activity history are not available yet',
    'avatar cosmetics, level rewards, and browser preferences are not transferred yet',
    'Trophy Wars active matches, multiplayer, weekly standings, and online reward history are not transferred',
    'other mode-specific saves and history are not transferred until their local games are ported',
  ]);
  assert.equal(calls.length, 9);
  assert.deepEqual(rpcCalls, [
    'bf_offline_transfer_grading_state',
    'bf_offline_transfer_inventory_state',
    'bf_offline_transfer_pet_training_state',
    'bf_cosmetics_state',
    'bf_discovery_art_state',
    'bf_offline_transfer_quest_state',
    'bf_trophy_wars_state',
  ]);
  assert.deepEqual(snapshot.cosmeticItems.map((item) => item.key), ['border-blue']);
  assert.deepEqual(snapshot.ownedVariants.map((variant) => variant.id), ['owned-variant-1']);
  assert.equal(JSON.stringify(snapshot).includes('private-submission-not-to-copy'), false);
  assert.equal(JSON.stringify(snapshot).includes('global-unowned-item'), false);
  assert.equal(JSON.stringify(snapshot).includes('global-discovery-not-to-copy'), false);
  assert.ok(calls.every((call) => call.ownerId === 'online-user-secret'));
  assert.equal(calls.some((call) => call.table === 'bf_card_grades'), false);
});

test('transfer source rejects unsigned sessions before reading any account tables', async () => {
  const { calls, rpcCalls, client } = createReadOnlyClient();
  client.auth.getUser = async () => ({ data: { user: null }, error: null }) as never;
  await assert.rejects(
    readOfflineAccountSourceSnapshot(client),
    /sign in to the online account/i,
  );
  assert.deepEqual(calls, []);
  assert.deepEqual(rpcCalls, []);
});

test('transfer source rejects foreign or unsafe pet training rows', async () => {
  const { client, setPetTrainingRows } = createReadOnlyClient();
  setPetTrainingRows([{
    card_id: 'another-player-card',
    training_stats: { strength: '1', luck: '0', beauty: '0', speed: '0', endurance: '0' },
  }]);
  await assert.rejects(
    readOfflineAccountSourceSnapshot(client),
    /outside this transfer/i,
  );

  setPetTrainingRows([{
    card_id: 'card-1',
    training_stats: {
      strength: '9007199254740992',
      luck: '0',
      beauty: '0',
      speed: '0',
      endurance: '0',
    },
  }]);
  await assert.rejects(
    readOfflineAccountSourceSnapshot(client),
    /invalid strength training total/i,
  );
});
