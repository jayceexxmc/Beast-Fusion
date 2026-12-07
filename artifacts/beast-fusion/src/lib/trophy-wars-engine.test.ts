import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TROPHY_WARS_CLASS_RULES,
  TROPHY_WARS_EDGES,
  TROPHY_WARS_FOREST_BEAR_ODDS,
  TROPHY_WARS_NODES,
  trophyWarsAttacksUsed,
  trophyWarsAttackTargets,
  trophyWarsAvailablePowerUpsByNode,
  trophyWarsLegalMoves,
  trophyWarsSpinnerChances,
  trophyWarsSurroundedPieceIds,
  type TrophyWarsPiece,
} from './trophy-wars-engine';
import { TROPHY_WARS_PLAYER_OUTLINES, trophyWarsPlayerOutlinesByPieceId } from './trophy-wars-colors';

function piece(overrides: Partial<TrophyWarsPiece> & Pick<TrophyWarsPiece, 'id' | 'side' | 'class' | 'node_id'>): TrophyWarsPiece {
  return {
    id: overrides.id,
    side: overrides.side,
    class: overrides.class,
    node_id: overrides.node_id,
    trophy_id: 'trophy',
    trophy_name: overrides.id,
    image_url: '',
    form: 'standard',
    hp: 1,
    max_hp: 1,
    damage_bonus: 0,
    movement_bonus: 0,
    hit_bonus: 0,
    counter_bonus: 0,
    knockouts: 0,
    ...overrides,
  };
}

test('board is the supplied three-column, seven-row path', () => {
  assert.equal(TROPHY_WARS_NODES.length, 21);
  assert.ok(TROPHY_WARS_EDGES.length >= 40);
});

test('Forest Bear spinner is fixed at 40% hit and 60% miss', () => {
  assert.deepEqual(TROPHY_WARS_FOREST_BEAR_ODDS, {
    hit: 40,
    miss: 60,
    protect: 0,
    counter: 0,
  });
  assert.equal(Object.values(TROPHY_WARS_FOREST_BEAR_ODDS).reduce((sum, chance) => sum + chance, 0), 100);
});

test('only uncollected power-ups mark landing spaces', () => {
  const powerups = [
    { id: 'active-a', node_id: 'r2c1', type: 'extra_hit' as const, collected_by: null },
    { id: 'active-b', node_id: 'r2c1', type: 'trophy_health' as const, collected_by: null },
    { id: 'collected', node_id: 'r4c0', type: 'hit_chance' as const, collected_by: 'piece-1' },
  ];
  const available = trophyWarsAvailablePowerUpsByNode(powerups);
  assert.deepEqual([...available.keys()], ['r2c1']);
  assert.equal(available.get('r2c1')?.length, 2);

  const afterCollection = trophyWarsAvailablePowerUpsByNode([
    { ...powerups[0]!, collected_by: 'piece-2' },
    powerups[2]!,
  ]);
  assert.equal(afterCollection.size, 0);
});

test('trophies deploy from their base one at a time into an open home-row node', () => {
  const reserve = piece({ id: 'reserve', side: 'south', class: 'defender', node_id: null });
  const occupied = piece({ id: 'deployed', side: 'south', class: 'all_rounder', node_id: 'r6c1' });
  const moves = trophyWarsLegalMoves(reserve, [reserve, occupied]);
  assert.deepEqual(moves, ['r6c0', 'r6c2']);

  const northReserve = piece({ id: 'north-reserve', side: 'north', class: 'defender', node_id: null });
  assert.deepEqual(trophyWarsLegalMoves(northReserve, [northReserve]), ['r0c0', 'r0c1', 'r0c2']);
});

test('reserve deployment follows the selected map’s explicit base nodes', () => {
  const north = piece({ id: 'north-reserve', side: 'north', node_id: null });
  const south = piece({ id: 'south-reserve', side: 'south', node_id: null });
  const nodes = [
    { id: 'e0', row: 0, column: 0, x: 40, y: 18 },
    { id: 'e1', row: 0, column: 1, x: 60, y: 18 },
    { id: 'e2', row: 1, column: 0, x: 30, y: 30 },
    { id: 'e3', row: 2, column: 0, x: 40, y: 82 },
    { id: 'e4', row: 2, column: 1, x: 60, y: 82 },
  ];
  const bases = { north: ['e0', 'e1'], south: ['e3', 'e4'] };

  assert.deepEqual(trophyWarsLegalMoves(north, [north], [], nodes, bases), ['e0', 'e1']);
  assert.deepEqual(trophyWarsLegalMoves(south, [south], [], nodes, bases), ['e3', 'e4']);
  assert.deepEqual(
    trophyWarsLegalMoves(north, [north, piece({ id: 'occupant', node_id: 'e0' })], [], nodes, bases),
    ['e1'],
  );
});

test('Jungle Temple South can use either entrance when the center is occupied', () => {
  const jungleEntranceEdges = [
    ['r6c0', 'j18'],
    ['r6c1', 'j18'],
    ['r6c0', 'j16'],
    ['r6c1', 'j17'],
    ['j16', 'j18'],
    ['j17', 'j18'],
    ['j16', 'j13'],
    ['j17', 'j14'],
  ] as const;
  const centerBlocker = piece({ id: 'center-blocker', side: 'south', class: 'all_rounder', node_id: 'j18' });
  const leftPiece = piece({ id: 'left', side: 'south', class: 'all_rounder', node_id: 'r6c0' });
  const rightPiece = piece({ id: 'right', side: 'south', class: 'all_rounder', node_id: 'r6c1' });

  assert.ok(trophyWarsLegalMoves(leftPiece, [leftPiece, centerBlocker], [...jungleEntranceEdges]).includes('j16'));
  assert.ok(trophyWarsLegalMoves(rightPiece, [rightPiece, centerBlocker], [...jungleEntranceEdges]).includes('j17'));
});

test('leapers jump one enemy but cannot land on any occupied spot', () => {
  const leaper = piece({ id: 'leaper', side: 'south', class: 'leaper', node_id: 'r4c1' });
  const enemy = piece({ id: 'enemy', side: 'north', class: 'all_rounder', node_id: 'r3c1' });
  const allyAtLanding = piece({ id: 'ally', side: 'south', class: 'all_rounder', node_id: 'r2c1' });
  const moves = trophyWarsLegalMoves(leaper, [leaper, enemy], TROPHY_WARS_EDGES);
  assert.ok(moves.includes('r2c1'));
  assert.ok(!moves.includes('r3c1'));
  assert.ok(!trophyWarsLegalMoves(leaper, [leaper, enemy, allyAtLanding], TROPHY_WARS_EDGES).includes('r2c1'));
});

test('non-leapers cannot pass enemies and no piece can land on an occupied node', () => {
  const defender = piece({ id: 'defender', side: 'south', class: 'defender', node_id: 'r4c1', movement_bonus: 1 });
  const enemy = piece({ id: 'enemy', side: 'north', class: 'all_rounder', node_id: 'r3c1' });
  const straightPath = [['r4c1', 'r3c1'], ['r3c1', 'r2c1']] as const;
  const moves = trophyWarsLegalMoves(defender, [defender, enemy], [...straightPath]);
  assert.ok(!moves.includes('r3c1'));
  assert.ok(!moves.includes('r2c1'));
});

test('knocked-out trophies do not block valid paths', () => {
  const mover = piece({ id: 'mover', side: 'south', class: 'all_rounder', node_id: 'r6c0', movement_bonus: 1 });
  const knockedOut = piece({ id: 'knocked-out', side: 'south', class: 'all_rounder', node_id: 'r5c0', hp: 0 });
  const path = [['r6c0', 'r5c0'], ['r5c0', 'r4c0']] as const;

  const moves = trophyWarsLegalMoves(mover, [mover, knockedOut], [...path]);
  assert.ok(moves.includes('r5c0'));
  assert.ok(moves.includes('r4c0'));
});

test('only Rangers can attack from two spaces away', () => {
  const target = piece({ id: 'target', side: 'north', class: 'all_rounder', node_id: 'r4c0' });
  const ranger = piece({ id: 'ranger', side: 'south', class: 'ranger', node_id: 'r2c0' });
  const defender = piece({ id: 'defender', side: 'south', class: 'defender', node_id: 'r2c0' });
  assert.equal(trophyWarsAttackTargets(ranger, [target], TROPHY_WARS_EDGES).length, 1);
  assert.equal(trophyWarsAttackTargets(defender, [target], TROPHY_WARS_EDGES).length, 0);
});

test('two attacks are available per turn and legacy states preserve a spent attack', () => {
  assert.equal(trophyWarsAttacksUsed({ attack_used: false }), 0);
  assert.equal(trophyWarsAttacksUsed({ attack_used: true }), 1);
  assert.equal(trophyWarsAttacksUsed({ attack_used: true, attacks_used: 2 }), 2);
  assert.equal(trophyWarsAttacksUsed({ attack_used: false, attacks_used: 8 }), 2);
});

test('surrounding requires adjacent enemies in rows above and below the trophy', () => {
  const surrounded = piece({ id: 'surrounded', side: 'south', class: 'defender', node_id: 'r3c1', hp: 2 });
  const first = piece({ id: 'first', side: 'north', class: 'all_rounder', node_id: 'r2c1' });
  const second = piece({ id: 'second', side: 'north', class: 'all_rounder', node_id: 'r4c1' });
  const isolated = piece({ id: 'isolated', side: 'south', class: 'all_rounder', node_id: 'r6c1' });

  assert.deepEqual(trophyWarsSurroundedPieceIds([surrounded, first, second, isolated]), ['surrounded']);

  const bothInFront = [
    surrounded,
    piece({ id: 'front-left', side: 'north', class: 'all_rounder', node_id: 'r2c0' }),
    piece({ id: 'front-right', side: 'north', class: 'all_rounder', node_id: 'r2c2' }),
  ];
  assert.deepEqual(trophyWarsSurroundedPieceIds(bothInFront), []);

  const leaper = piece({ id: 'leaper', side: 'south', class: 'leaper', node_id: 'r3c1', hp: 1 });
  assert.deepEqual(trophyWarsSurroundedPieceIds([leaper, first, second]), []);
});

test('class limits and finish hit bonuses match the game rules', () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(TROPHY_WARS_CLASS_RULES).map(([name, rule]) => [name, rule.maxPerTeam])),
    { defender: 1, leaper: 2, all_rounder: 3, exploder: 1, ranger: 1, offenser: 2 },
  );
  const gold = piece({ id: 'gold', side: 'south', class: 'offenser', node_id: 'r3c1', form: 'gold', hit_bonus: 10 });
  assert.deepEqual(trophyWarsSpinnerChances(gold), { hit: 60, miss: 25, protect: 0, counter: 15 });
  assert.equal(TROPHY_WARS_CLASS_RULES.defender.label, 'Tank');
});

test('player trophies share one outline color and different owners get unique colors', () => {
  const pieces = [
    piece({ id: 'north-a', side: 'north', class: 'defender', node_id: 'r0c0', owner_user_id: 'alice' }),
    piece({ id: 'north-b', side: 'north', class: 'all_rounder', node_id: 'r0c1', owner_user_id: 'alice' }),
    piece({ id: 'north-c', side: 'north', class: 'all_rounder', node_id: 'r0c2', owner_user_id: 'bob' }),
    piece({ id: 'south-a', side: 'south', class: 'defender', node_id: 'r6c0', owner_user_id: 'carol' }),
    piece({ id: 'south-b', side: 'south', class: 'all_rounder', node_id: 'r6c1', owner_user_id: 'dave' }),
  ];
  const outlines = trophyWarsPlayerOutlinesByPieceId(pieces);

  assert.equal(outlines.get('north-a')?.name, outlines.get('north-b')?.name);
  assert.equal(new Set(pieces.map((entry) => outlines.get(entry.id)?.name)).size, 4);
  assert.equal(TROPHY_WARS_PLAYER_OUTLINES.length, 4);
});

test('attack and defense spinner shifts apply once per action and never stack', () => {
  const base = piece({ id: 'momentum', side: 'south', class: 'all_rounder', node_id: 'r3c1' });

  assert.deepEqual(trophyWarsSpinnerChances(base), {
    hit: 30, miss: 30, protect: 20, counter: 20,
  });
  assert.deepEqual(trophyWarsSpinnerChances(base, 'attack'), {
    hit: 35, miss: 25, protect: 20, counter: 20,
  });
  assert.deepEqual(trophyWarsSpinnerChances(base, 'defense'), {
    hit: 25, miss: 30, protect: 25, counter: 20,
  });
  assert.deepEqual(trophyWarsSpinnerChances({
    ...base,
    attack_bonus_stacks: 20,
    defense_bonus_stacks: 20,
  }), {
    hit: 30, miss: 30, protect: 20, counter: 20,
  });

  const tank = piece({ id: 'tank-momentum', side: 'south', class: 'defender', node_id: 'r3c1' });
  assert.deepEqual(trophyWarsSpinnerChances({
    ...tank,
    attack_bonus_stacks: 20,
    defense_bonus_stacks: 20,
  }), {
    hit: 20, miss: 50, protect: 20, counter: 10,
  });
  assert.deepEqual(trophyWarsSpinnerChances(tank, 'defense'), {
    hit: 15, miss: 50, protect: 25, counter: 10,
  });
});
