import assert from 'node:assert/strict';
import test from 'node:test';
import { createComplexState, previewComplexTurn, projectComplexState, resolveComplexTurn, type ComplexCardInput, type ComplexGameState, type ComplexResolutionStep } from '@workspace/game-engines';
import { recordComplexTurnHistory } from '../../../../../lib/game-engines/src/complex-mode-match-log';

function fixture() {
  const rarities = ['common','common','common','common','uncommon','uncommon','uncommon',
    'rare','rare','rare','epic','epic','epic','legendary','legendary','legendary'] as const;
  const deck = (prefix: string): ComplexCardInput[] => Array.from({ length: 16 }, (_, i) => ({
    cardId: `${prefix}-${i}`, name: `${prefix} Animal ${i}`, rarity: rarities[i],
    category: 'Animal', elements: [`${prefix}-${i}`], abilityId: 'sprayer',
  }));
  const state = createComplexState('me', 'rival', deck('Own'), deck('Enemy'), 9001);
  state.players.forEach(player => player.deck.forEach(card => { card.abilityId = 'agile'; }));
  state.lanes.forEach(lane => { lane.factor = 'free_eden'; });
  state.firstRevealPlayerId = 'rival';
  return state;
}
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const text = (state: ComplexGameState, user = 'me') => JSON.stringify(projectComplexState(state, user).match_log);
function play(state: ComplexGameState, user: string, lane: 'left' | 'middle' | 'right', slot = 0) {
  return { instance_id: state.players.find(player => player.userId === user)!.hand[0], lane, slot };
}

test('records complete multi-turn history with exact Power values and survives saved-state reloads', () => {
  let state = fixture();
  const own = state.players[0].deck.find(card => card.instanceId === state.players[0].hand[0])!;
  own.abilityId = 'leech';
  const enemy = state.players[1].deck.find(card => card.instanceId === state.players[1].hand[0])!;
  enemy.basePower = enemy.currentPower = 10;
  state = resolveComplexTurn(state, { me: [play(state, 'me', 'left')], rival: [play(state, 'rival', 'left')] });
  const first = projectComplexState(state, 'me').match_log;
  assert.deepEqual(first.map(group => group.turn), [0, 1]);
  const turn = state.matchHistory!.find(group => group.turn === 1)!;
  const power = turn.entries.flatMap(entry => entry.powers).find(change => change.card.instanceId === enemy.instanceId)!;
  assert.ok(power, 'Leech damage must have a numeric record');
  assert.ok(power.after < power.before);
  assert.ok(text(state).includes(`${power.before} → ${power.after} Power`));
  assert.match(text(state), /You played Own Animal \d+ · Left lane · \d+ Power/);
  assert.ok(text(state).includes('Power ·'));
  assert.ok(text(state).includes('Leech'));
  assert.ok(text(state).includes('Opponent revealed first'));
  assert.ok(text(state).includes('Left lane'));
  assert.ok(text(state).includes('Lanes ·'));
  state = clone(state);
  state = resolveComplexTurn(state, { me: [play(state, 'me', 'middle')], rival: [play(state, 'rival', 'right')] });
  assert.deepEqual(projectComplexState(state, 'me').match_log.map(group => group.turn), [0, 1, 2]);
  assert.deepEqual(projectComplexState(state, 'me').match_log.find(group => group.turn === 1), first.find(group => group.turn === 1));
  assert.equal(new Set(state.matchHistory!.map(group => group.turn)).size, state.matchHistory!.length);
});

test('hidden cards, powers, abilities, and lane scores stay out of the log until revealed', () => {
  let state = fixture();
  state.lanes[0].factor = 'hidden_lane';
  const secret = state.players[1].deck.find(card => card.instanceId === state.players[1].hand[0])!;
  secret.name = 'Private Burrowing Phoenix';
  secret.abilityId = 'predator';
  secret.basePower = secret.currentPower = 888;
  state = resolveComplexTurn(state, { me: [play(state, 'me', 'middle')], rival: [play(state, 'rival', 'left')] });
  const safe = text(state);
  assert.ok(!safe.includes('Private Burrowing Phoenix'));
  assert.ok(!safe.includes('888'));
  assert.ok(!safe.includes('Predator'));
  assert.ok(safe.includes('Hidden card'));
  assert.ok(safe.includes('Left Hidden'));
  const before = JSON.stringify(state);
  projectComplexState(state, 'me');
  assert.equal(JSON.stringify(state), before, 'Projection must not modify saved history');
  state.phase = 'complete';
  state.board.forEach(card => { card.revealed = true; });
  const complete = text(state);
  assert.ok(complete.includes('Private Burrowing Phoenix'));
  assert.ok(complete.includes('888'));
  assert.ok(complete.includes('Predator'));
});

test('secret hand membership cannot be probed using known card names or effect names in the log', () => {
  let state = fixture();
  state = resolveComplexTurn(state, { me: [play(state, 'me', 'left')], rival: [play(state, 'rival', 'middle')] });
  const variant = clone(state);
  const privateCard = variant.players[1].deck.find(card => variant.players[1].drawPile.includes(card.instanceId))!;
  privateCard.name = state.board.find(card => card.ownerId === 'me')!.name;
  privateCard.abilityId = 'leech';
  assert.deepEqual(projectComplexState(variant, 'me').match_log, projectComplexState(state, 'me').match_log);
});

test('logs opposing effects even when their net Power change is zero', () => {
  const before = fixture();
  const after = clone(before);
  const card = after.players[0].deck[0];
  card.revealed = true; card.lane = 'left'; card.slot = 0;
  card.powerChanges = [{ amount: 3, sourceId: 'shell' }, { amount: -3, sourceId: 'blast' }];
  after.board = [card];
  after.resolutionSteps = [{
    kind: 'play', turn: 1, actorUserId: 'me', cardInstanceId: card.instanceId, lane: 'left',
    cards: after.players.flatMap(player => player.deck), board: after.board, lanes: after.lanes,
    hands: { me: [], rival: [] }, drawCounts: { me: 0, rival: 0 }, laneTotals: {},
    powerChanges: [], events: [],
  } satisfies ComplexResolutionStep];
  recordComplexTurnHistory(before, after, 'me');
  assert.ok(text(after).includes('+3 Shell'));
  assert.ok(text(after).includes('-3 Blast'));
  assert.match(text(after), /Power · \d+ · Base \d+.*\+3 Shell, -3 Blast/);
  assert.equal(card.currentPower, before.players[0].deck[0].currentPower);
});

test('moved cards keep their actual source and destination slots in history', () => {
  const before = fixture();
  const card = before.players[0].deck[0];
  card.revealed = true; card.lane = 'left'; card.slot = 1;
  before.board = [card];
  const after = clone(before);
  const moved = after.board[0]; moved.lane = 'right'; moved.slot = 2;
  after.resolutionSteps = [{
    kind: 'move', turn: 1, actorUserId: 'me', cardInstanceId: moved.instanceId, lane: 'right',
    cards: [moved], board: [moved], lanes: after.lanes, hands: {}, drawCounts: {},
    laneTotals: {}, powerChanges: [], events: [],
  }];
  recordComplexTurnHistory(before, after, 'me');
  assert.ok(text(after).includes('Left lane → Right lane'));
});

test('previews never add hypothetical turns or change actual saved history', () => {
  let state = fixture();
  state = resolveComplexTurn(state, { me: [play(state, 'me', 'left')], rival: [play(state, 'rival', 'middle')] });
  const saved = JSON.stringify(state);
  const preview = previewComplexTurn(state, 'me', [play(state, 'me', 'right')]);
  assert.deepEqual(preview.state.match_log, projectComplexState(state, 'me').match_log);
  assert.equal(JSON.stringify(state), saved);
});

test('Stampede logs card-count scores instead of incorrectly using summed Power', () => {
  let state = fixture();
  state.lanes[0].factor = 'stampede';
  state = resolveComplexTurn(state, { me: [play(state, 'me', 'left')], rival: [] });
  assert.ok(text(state).includes('Lanes · Left 1–0'));
});

test('disguised cards do not expose their actual names, abilities, dice or Fusion Bonus', () => {
  let state = fixture();
  const secret = state.players[1].deck.find(card => card.instanceId === state.players[1].hand[0])!;
  secret.name = 'Private Mirage';
  secret.status = 'mirage';
  secret.disguise = { name: 'Ordinary Disguise', rarity: 'common', cardId: 'disguise', elements: ['Earth'] };
  secret.fusionBonus = 333;
  state = resolveComplexTurn(state, { me: [], rival: [play(state, 'rival', 'left')] });
  const output = text(state);
  assert.ok(output.includes('Ordinary Disguise'));
  assert.ok(!output.includes('Private Mirage'));
  assert.ok(!output.includes('333'));
});

test('concealed cards and unrevealed Kamoflauge remain private at the final board', () => {
  let state = fixture();
  state.lanes[0].factor = 'hidden_lane';
  state = resolveComplexTurn(state, { me: [], rival: [play(state, 'rival', 'left')] });
  const hidden = state.board[0];
  hidden.concealedAfterMatch = true;
  state.phase = 'complete';
  assert.ok(!text(state).includes(hidden.name));
  hidden.concealedAfterMatch = false; hidden.revealed = true; hidden.abilityId = 'kamoflauge';
  state.matchHistory!.at(-1)!.entries.forEach(entry => { if (entry.focus) entry.focus.abilityId = 'kamoflauge'; });
  assert.ok(!text(state).includes('Ability: Kamoflauge'));
});
