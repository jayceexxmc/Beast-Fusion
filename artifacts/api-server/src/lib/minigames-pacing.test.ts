import assert from 'node:assert/strict';
import { botAction, holdYouKnowMove, playGame, projectGame, startGame, YOUKNOW_BOT_REVEAL_MS, YOUKNOW_MOVE_REVEAL_MS, type MiniCard, type Seat } from './minigames-engine';

const realNow = Date.now;
let now = 1_000_000;
Date.now = () => now;
try {
  const seats: Seat[] = [0, 1].map((seat) => ({ seat, user_id: null, username: `Test ${seat}`, is_bot: true, bet: 0, ready: true }));
  const animal = { name: 'Test Animal', element: 'Air', shared_image_path: null, art_seed: 1 };
  const card = (id: string, color: string, value: string): MiniCard => ({ ...animal, id, color, value, label: value, rank: Number(value) });
  const game = startGame('youknow', seats, [animal]);
  game.current_seat = 0;
  game.players[0]!.hand = [card('red1', 'red', '1'), card('red2', 'red', '2')];
  game.discard = [card('blue9', 'blue', '9')];
  game.active_color = 'blue';
  game.deck = [card('drawn', 'blue', '3')];
  const deadline = Date.parse(game.deadline);
  const draw = botAction(game, 0);
  assert.equal(draw.action, 'draw');
  const drawn = holdYouKnowMove(playGame(game, seats, 0, draw), draw.action, true);
  assert.equal(drawn.players[0]!.hand.length, 3);
  assert.equal(drawn.drawn_id, 'drawn');
  assert.equal(projectGame(drawn, 0).self_hand.length, 3, 'the intermediate draw is published before a bot plays it');
  assert.equal(Date.parse(drawn.deadline), deadline + YOUKNOW_BOT_REVEAL_MS, 'review does not spend the current player’s thinking time');
  const play = botAction(drawn, 0);
  assert.equal(play.action, 'play');
  assert.throws(() => playGame(drawn, seats, 0, play), /movement/, 'bots and humans cannot overtake the draw review');
  now += YOUKNOW_BOT_REVEAL_MS;
  const played = holdYouKnowMove(playGame(drawn, seats, 0, play), play.action, true);
  assert.equal(played.players[0]!.hand.length, 2);
  assert.equal(played.players[0]!.last_played!.card.id, 'drawn');
  assert.equal(played.current_seat, 1);
  assert.equal(projectGame(played, 1).reveal_active, true);
  assert.equal(Date.parse(played.deadline) - now, 10_000 + YOUKNOW_BOT_REVEAL_MS);
  assert.throws(() => playGame(played, seats, 1, botAction(played, 1)), /movement/);
  now += YOUKNOW_BOT_REVEAL_MS;
  assert.doesNotThrow(() => playGame(played, seats, 1, botAction(played, 1)));
  const humanMove = holdYouKnowMove(playGame(game, seats.map((seat) => ({ ...seat, is_bot: false })), 0, draw), draw.action);
  assert.equal(Date.parse(humanMove.reveal_until!) - now, YOUKNOW_MOVE_REVEAL_MS,
    'human moves retain their shorter reveal period');
  const bj = startGame('blackjack', seats, [animal]);
  assert.equal(holdYouKnowMove(bj, 'draw'), bj);
  assert.equal(bj.reveal_until, undefined, 'Blackjack pacing is unchanged');
} finally {
  Date.now = realNow;
}
console.log('YouKnow authoritative draw/play pacing tests passed.');
