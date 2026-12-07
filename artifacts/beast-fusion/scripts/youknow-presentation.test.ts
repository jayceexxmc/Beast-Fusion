import assert from 'node:assert/strict';
import { newYouKnowPlays, youKnowDisplayCoins, youKnowTablePoint, YOUKNOW_SLIDE_MS, YOUKNOW_BOT_SLIDE_MS, YOUKNOW_DRAW_STAGGER_MS } from '../src/lib/youknow-presentation';
import type { MiniCard, MiniPlayer } from '../src/lib/minigames-db';
import { YOUKNOW_BOT_REVEAL_MS } from '../../api-server/src/lib/minigames-engine';

// Database settlement zeroes a bot's real wallet change, not its calculated score.
assert.equal(youKnowDisplayCoins({ coins: 0, scored_coins: 95 }, true), 95);
assert.equal(youKnowDisplayCoins({ coins: 0, scored_coins: -75 }, true), -75);
assert.equal(youKnowDisplayCoins({ coins: 0, scored_coins: -84 }, true), -84);
assert.equal(youKnowDisplayCoins({ coins: 0, scored_coins: 760 }, true), 760, 'already-multiplied server payouts are not multiplied again');
assert.equal(youKnowDisplayCoins({ coins: -3, scored_coins: -75 }, false), -3, 'human losses retain the actual wallet cap');
assert.equal(youKnowDisplayCoins({ coins: 20 }, true), 20, 'older results without a scored amount remain readable');

const card: MiniCard = { id: 'a', name: 'Animal', element: 'Air', shared_image_path: null, art_seed: 1, rank: 4, label: '4', value: '4', color: 'red' };
const players: MiniPlayer[] = [
  { seat: 0, name: 'Human', is_bot: false, count: 5, last_played: { card, color: 'red', step: 2 } },
  { seat: 1, name: 'Bot', is_bot: true, count: 5, last_played: { card: { ...card, id: 'b' }, color: 'red', step: 3 } },
];
const seen = new Map([[0, 1], [1, 1]]);
assert.deepEqual(newYouKnowPlays(players, seen).map((x) => x.seat), [0, 1], 'a human play is not dropped when the next bot also played');
assert.equal(newYouKnowPlays(players, seen).length, 0, 'polling the same state does not replay a move');

const bounds = { left: 20, top: 100, right: 420, width: 400, height: 700 };
assert.deepEqual(youKnowTablePoint({ x: 220, y: 450 }, bounds, { width: 400, height: 700 }, false), { x: 200, y: 350 });
assert.deepEqual(youKnowTablePoint({ x: 220, y: 450 }, bounds, { width: 800, height: 1400 }, false), { x: 400, y: 700 });
const rotated = { left: 0, top: 0, right: 400, width: 400, height: 700 };
assert.deepEqual(youKnowTablePoint({ x: 250, y: 200 }, rotated, { width: 700, height: 400 }, true), { x: 200, y: 150 }, 'virtual landscape uses table-local coordinates');
assert(YOUKNOW_BOT_SLIDE_MS >= 1000, 'bot card flights must remain visually followable');
assert(YOUKNOW_BOT_SLIDE_MS + 3 * YOUKNOW_DRAW_STAGGER_MS < YOUKNOW_BOT_REVEAL_MS, 'a four-card bot draw fits inside its review');
assert(YOUKNOW_SLIDE_MS < YOUKNOW_BOT_SLIDE_MS, 'human card flights keep their existing duration');
console.log('YouKnow result-display and motion regression tests passed.');
