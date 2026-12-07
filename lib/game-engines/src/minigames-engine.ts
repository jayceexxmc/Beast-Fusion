import { canPlayYouKnowDrawFour, isLegalYouKnowPlay, youKnowCardValue, youKnowResults, type YouKnowMode } from './youknow-rules';
import { chooseConnectFourBotColumn, CONNECT_FOUR_REWARDS, createConnectFour, dropConnectFourPiece, type ConnectFourDifficulty, type ConnectFourPosition } from './connect-four';
export { CONNECT_FOUR_REWARDS } from './connect-four';
export type { ConnectFourDifficulty } from './connect-four';

export type Game = 'war' | 'youknow' | 'blackjack' | 'connect_four' | 'chess' | 'checkers';
export type MiniCard = {
  id: string; name: string; element: string; shared_image_path: string | null; art_seed: number;
  rank: number; label: string; suit?: string; color?: string; value?: string;
};
export type Animal = Pick<MiniCard, 'name' | 'element' | 'shared_image_path' | 'art_seed'>;
export type Seat = { seat: number; user_id: string | null; username: string; is_bot: boolean; control_bot?: boolean; forfeited?: boolean; bet: number; ready: boolean; level?: number | null };
export type MiniPlayer = { seat: number; name: string; is_bot: boolean; hand: MiniCard[]; flipped: boolean; status: 'playing' | 'stand' | 'bust'; last_played?: { card: MiniCard; color: string; step: number }; last_action?: { action: 'hit' | 'stand' | 'pass'; step: number } };
export type MiniResult = {
  seat: number; outcome: 'win' | 'loss' | 'draw'; coins: number; bet: number;
  refund_reason?: 'lower_bust'; xp?: number; level_before?: number; level_after?: number;
  place?: number; hand_value?: number; team?: number; base_win_coins?: number;
  hand_value_coins?: number; coin_multiplier?: number; base_scored_coins?: number;
  card_play_coins?: number; scored_coins?: number; coin_shield_used?: boolean;
  coin_shields_used?: number; coins_protected?: number;
};
export type MiniChessMove = { from: string; to: string; promotion?: string };
export type MiniChessPosition = {
  fen: string; turn: 'w' | 'b'; legal_moves: MiniChessMove[]; moves: string[];
  outcome: 'playing' | 'win' | 'loss' | 'draw' | 'resigned'; reason: string; check?: boolean;
};
export type MiniCheckersMove = { path: number[]; captures: number[] };
export type MiniCheckersPosition = {
  board: number[]; turn: 'r' | 'b'; legal_moves: MiniCheckersMove[];
  moves: { color: 'r' | 'b'; path: number[]; captures: number[] }[];
  outcome: 'playing' | 'win' | 'loss' | 'draw' | 'resigned'; reason: string;
  quiet: number; repetitions: Record<string, number>;
};
export type YouKnowTurnEvent = { step: number; actor: number; skipped_seat: number | null; reason: 'skip' | 'draw2' | 'draw4' | 'reverse' | null; next_seat: number | null };
export type MiniState = {
  game: Game; step: number; current_seat: number | null; deadline: string; turn_seconds?: number; players: MiniPlayer[];
  match_timer_enabled?: boolean; match_deadline?: string | null;
  deck: MiniCard[]; discard: MiniCard[]; active_color: string; direction: number; drawn_id: string | null;
  youknow_card_play_events?: { seat: number; step: number }[];
  war_reveal: { seat: number; card: MiniCard }[]; war_pot: number; dealer: MiniCard[];
  results?: MiniResult[]; message: string; end_reason?: 'turn_limit' | null; reveal_until?: string; dealer_reveal_at?: string;
  mode?: YouKnowMode; reward_version?: number; turn_event?: YouKnowTurnEvent;
  dealer_stands_when_all_bust?: boolean;
  dealer_gutsy?: boolean;
  connect_four?: ConnectFourPosition;
  connect_four_difficulty?: ConnectFourDifficulty;
  chess_position?: MiniChessPosition;
  checkers_position?: MiniCheckersPosition;
};

const cryptoApi = () => {
  if (!globalThis.crypto?.getRandomValues || !globalThis.crypto?.randomUUID) throw new Error('Secure random numbers are unavailable');
  return globalThis.crypto;
};
function randomInt(max: number): number {
  if (!Number.isInteger(max) || max < 1) throw new Error('Invalid random range');
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const value = new Uint32Array(1);
  do { cryptoApi().getRandomValues(value); } while (value[0]! >= limit);
  return value[0]! % max;
}
const uuid = () => cryptoApi().randomUUID();
export const WAR_REVEAL_MS = 5000;
export const BLACKJACK_CARD_REVEAL_MS = 500;
export const FINAL_REVEAL_MS = 5000;
export const BLACKJACK_DEALER_CARD_REVEAL_MS = 1000;
// Keep the completed dealer hand on screen briefly before showing the result.
export const BLACKJACK_FINAL_REVEAL_MS = 3000;
export const YOUKNOW_TURN_SECONDS = 10;
export const YOUKNOW_MATCH_DURATION_MS = 4 * 60 * 1000;
export function capYouKnowTurnTime(state: MiniState): boolean {
  if (state.game !== 'youknow') return false;
  const oldSeconds = state.turn_seconds ?? 30, safeSeconds = Math.min(oldSeconds, YOUKNOW_TURN_SECONDS);
  const previousDeadline = state.deadline;
  if (oldSeconds > safeSeconds) {
    const deadlineMs = Date.parse(state.deadline);
    if (Number.isFinite(deadlineMs)) {
      const turnStartedAt = deadlineMs - oldSeconds * 1000;
      state.deadline = new Date(Math.min(deadlineMs, turnStartedAt + safeSeconds * 1000)).toISOString();
    }
  }
  const changed = state.turn_seconds !== safeSeconds || state.deadline !== previousDeadline;
  state.turn_seconds = safeSeconds;
  return changed;
}
export const YOUKNOW_MOVE_REVEAL_MS = 450;
export const YOUKNOW_BOT_REVEAL_MS = 1350;
export function holdYouKnowMove(state: MiniState, action: string, bot = false) {
  if (state.game !== 'youknow' || (action !== 'play' && action !== 'draw')) return state;
  const revealMs = bot ? YOUKNOW_BOT_REVEAL_MS : YOUKNOW_MOVE_REVEAL_MS;
  state.reveal_until = new Date(Date.now() + revealMs).toISOString();
  if (!state.results) state.deadline = new Date(Math.max(Date.now(), Date.parse(state.deadline)) + revealMs).toISOString();
  return state;
}
const COLORS = ['red', 'yellow', 'green', 'blue'];
export const BOT_NAMES = ['Finn Tastic', 'Clawdia Banks', 'Otto Pilot', 'Shelly Shore', 'Bea Wilder',
  'Ray Forest', 'Chip Munkley', 'Rex Marks', 'Hazel Nutt', 'Don Keyes', 'Manny Fins',
  'Perry Winkle', 'Will D. Beast', 'Sal Amander', 'Lou Pine', 'Jay Walker', 'Moose Lee',
  'Cat R. Pillar', 'Fern Tastic', 'Tess T. Duck', 'Skip Jack', 'Robin Meadows', 'Paw L. Bear',
  'Buck Sawyer', 'Wren Rivers', 'Ben G. Whale', 'Ivy League', 'Coral Reefman', 'Al Paca',
  'Russ T. Raccoon', 'Fawn D. Cards', 'Elk E. Grant'];
export function shuffle<T>(items: T[]): T[] {
  const array = [...items];
  for (let i = array.length - 1; i > 0; i--) { const j = randomInt(i + 1); [array[i], array[j]] = [array[j]!, array[i]!]; }
  return array;
}
export function blackjackTotal(cards: MiniCard[]) {
  let sum = cards.reduce((total, card) => total + Math.min(card.rank, 10), 0);
  let aces = cards.filter((card) => card.rank === 14).length;
  sum += aces;
  while (sum > 21 && aces-- > 0) sum -= 10;
  return sum;
}
const deadline = (seconds = 30) => new Date(Date.now() + seconds * 1000).toISOString();
function art(animals: Animal[]): Animal {
  if (!animals.length) throw new Error('The Bestiary has no playable animals');
  return animals[randomInt(animals.length)]!;
}
function standardDeck(animals: Animal[]) {
  const deck: MiniCard[] = [];
  for (const suit of ['spades', 'hearts', 'diamonds', 'clubs']) for (let rank = 2; rank <= 14; rank++) {
    deck.push({ ...art(animals), id: uuid(), rank, label: rank === 14 ? 'A' : rank === 13 ? 'K' : rank === 12 ? 'Q' : rank === 11 ? 'J' : String(rank), suit });
  }
  return shuffle(deck);
}
function youknowDeck(animals: Animal[]) {
  const cards: MiniCard[] = [];
  const add = (color: string, value: string) => cards.push({
    ...art(animals), id: uuid(), rank: /^\d$/.test(value) ? Number(value) : 10, color, value,
    label: value === 'draw2' ? '+2' : value === 'draw4' ? '+4' : value === 'reverse' ? 'Reverse' : value === 'skip' ? 'Skip' : value === 'wild' ? 'Wild' : value,
  });
  for (const color of COLORS) {
    add(color, '0');
    for (const value of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', 'draw2']) { add(color, value); add(color, value); }
  }
  for (let i = 0; i < 4; i++) { add('wild', 'wild'); add('wild', 'draw4'); }
  return shuffle(cards);
}
export function startGame(game: Game, seats: Seat[], animals: Animal[], options: { mode?: YouKnowMode; reward_version?: number; connect_four_difficulty?: ConnectFourDifficulty; connect_four_player_first?: boolean; youknow_match_timer_enabled?: boolean } = {}): MiniState {
  const minimumSeats = game === 'blackjack' ? 1 : 2;
  if (seats.length < minimumSeats || seats.length > 4 || (['war', 'connect_four', 'chess', 'checkers'].includes(game) && seats.length !== 2)) throw new Error('Invalid game roster');
  if (options.mode === 'teams' && (game !== 'youknow' || seats.length !== 4)) throw new Error('YouKnow teams require four seats');
  if (game === 'connect_four' && options.connect_four_difficulty != null
    && !['easy', 'normal', 'hard'].includes(options.connect_four_difficulty)) throw new Error('Invalid Connect Four difficulty');
  const turnSeconds = game === 'youknow' ? YOUKNOW_TURN_SECONDS : 30;
  const youKnowTimerEnabled = options.youknow_match_timer_enabled !== false;
  const matchStartedAt = Date.now();
  const connectFourSeats = game === 'connect_four' ? [...seats].sort((a, b) => a.seat - b.seat) : [];
  const connectFourFirstSeat = game === 'connect_four' && options.connect_four_player_first === false
    ? connectFourSeats[1]!.seat
    : game === 'connect_four' ? connectFourSeats[0]!.seat : null;
  const connectFourSecondSeat = game === 'connect_four' && options.connect_four_player_first === false
    ? connectFourSeats[0]!.seat
    : game === 'connect_four' ? connectFourSeats[1]!.seat : null;
  const boardGameFirstSeat = ['chess', 'checkers'].includes(game) ? [...seats].sort((a, b) => a.seat - b.seat)[0]!.seat : null;
  const state: MiniState = { game, step: 1, current_seat: game === 'youknow' ? seats[0]!.seat : game === 'connect_four' ? connectFourFirstSeat : boardGameFirstSeat,
    deadline: deadline(turnSeconds), turn_seconds: turnSeconds,
    players: seats.map((seat) => ({ seat: seat.seat, name: seat.username, is_bot: seat.is_bot, hand: [], flipped: false, status: 'playing' })),
    deck: game === 'connect_four' ? [] : game === 'youknow' ? youknowDeck(animals) : standardDeck(animals), discard: [], active_color: '', direction: 1,
    drawn_id: null, war_reveal: [], war_pot: 0, dealer: [], message: '',
    mode: options.mode ?? 'solo', reward_version: options.reward_version ?? 3,
    ...(game === 'youknow' ? {
      match_timer_enabled: youKnowTimerEnabled,
      match_deadline: youKnowTimerEnabled ? new Date(matchStartedAt + YOUKNOW_MATCH_DURATION_MS).toISOString() : null,
    } : {}),
    ...(game === 'youknow' ? { youknow_card_play_events: [] } : {}),
    ...(game === 'blackjack' ? { dealer_stands_when_all_bust: true } : {}),
    ...(game === 'connect_four' ? {
      connect_four: createConnectFour(connectFourFirstSeat!, connectFourSecondSeat!, randomInt(0x1_0000_0000)),
      connect_four_difficulty: options.connect_four_difficulty ?? 'normal',
    } : {}) };
  if (game === 'war') {
    state.players[0]!.hand = state.deck.splice(0, 26); state.players[1]!.hand = state.deck.splice(0, 26);
  } else if (game === 'youknow') {
    for (const player of state.players) player.hand = state.deck.splice(0, 7);
    const index = state.deck.findIndex((card) => card.value && /^\d$/.test(card.value));
    state.discard = state.deck.splice(index, 1); state.active_color = state.discard[0]!.color!;
  } else if (game === 'blackjack') {
    for (const player of state.players) player.hand = state.deck.splice(0, 2);
    state.dealer = state.deck.splice(0, 2);
    // Human players confirm their own opening hand, even on a natural 21.
    // A hidden dealer blackjack must not force every human to stand.
    for (const player of state.players) {
      if (player.is_bot && blackjackTotal(player.hand) === 21) player.status = 'stand';
    }
  }
  if (game === 'blackjack' && state.players.every((player) => player.status !== 'playing')) finishBlackjack(state, seats);
  return state;
}
function finish(state: MiniState, seats: Seat[], winner: number | null) {
  state.results = state.players.map((player) => ({
    seat: player.seat, outcome: winner === null ? 'draw' : player.seat === winner ? 'win' : 'loss',
    coins: winner === null ? 10 : player.seat === winner ? 20 : 5, bet: seats.find((seat) => seat.seat === player.seat)?.bet || 0,
  }));
  state.message = winner === null ? 'The game is a draw.' : `${state.players.find((player) => player.seat === winner)!.name} wins!`;
}
export function finishYouKnowAtMatchDeadline(original: MiniState, seats: Seat[]) {
  const state = structuredClone(original);
  if (state.game !== 'youknow' || state.results) return state;
  state.end_reason = 'turn_limit';
  const points = state.players.map((player) => ({
    seat: player.seat,
    team: player.seat % 2,
    value: player.hand.reduce((sum, item) => sum + youKnowCardValue(item), 0),
  }));
  let winnerTeam: number | null = null;
  if (state.mode === 'teams') {
    const totals = [0, 1].map((team) => ({
      team,
      value: points.filter((player) => player.team === team).reduce((sum, player) => sum + player.value, 0),
    })).sort((a, b) => a.value - b.value || a.team - b.team);
    winnerTeam = totals[0]!.team;
  }
  const contenders = winnerTeam == null ? points : points.filter((player) => player.team === winnerTeam);
  const winner = contenders.sort((a, b) => a.value - b.value || a.seat - b.seat)[0]!;
  state.results = youKnowStateResults(state, winner.seat);
  state.current_seat = null;
  const winnerName = state.players.find((player) => player.seat === winner.seat)!.name;
  const soloTie = state.mode !== 'teams' && points.filter((point) => point.value === winner.value).length > 1;
  state.message = state.mode === 'teams'
    ? `Time is up. Team ${winner.team + 1} wins with the lowest combined card value.`
    : `Time is up. ${winnerName} wins with the lowest remaining card value${soloTie ? '; seat order breaks the tie' : ''}.`;
  return state;
}
function youKnowStateResults(state: MiniState, winner: number): MiniResult[] {
  const results = youKnowResults(state.players, winner, state.mode ?? 'solo', state.reward_version);
  if ((state.reward_version ?? 1) < 5) return results;

  const playsBySeat = new Map<number, Set<number>>();
  for (const event of state.youknow_card_play_events ?? []) {
    if (!Number.isInteger(event.seat) || !Number.isInteger(event.step)) continue;
    const steps = playsBySeat.get(event.seat) ?? new Set<number>();
    steps.add(event.step);
    playsBySeat.set(event.seat, steps);
  }

  return results.map((result) => {
    const player = state.players.find((candidate) => candidate.seat === result.seat);
    const cardPlayCoins = player && !player.is_bot
      ? (playsBySeat.get(result.seat)?.size ?? 0) * 2
      : 0;
    const scoredCoins = result.coins + cardPlayCoins;
    return {
      ...result,
      base_scored_coins: result.coins,
      card_play_coins: cardPlayCoins,
      coins: scoredCoins,
      scored_coins: scoredCoins,
    };
  });
}
function warRound(state: MiniState, seats: Seat[]) {
  const a = state.players[0]!, b = state.players[1]!, pot: MiniCard[] = [];
  state.war_reveal = [];
  let winner: number | null = null;
  while (a.hand.length && b.hand.length) {
    const ac = a.hand.shift()!, bc = b.hand.shift()!;
    pot.push(ac, bc); state.war_reveal.push({ seat: a.seat, card: ac }, { seat: b.seat, card: bc });
    if (ac.rank !== bc.rank) { winner = ac.rank > bc.rank ? a.seat : b.seat; break; }
    for (const player of [a, b]) pot.push(...player.hand.splice(0, Math.min(3, Math.max(0, player.hand.length - 1))));
  }
  state.war_pot = pot.length;
  if (winner === null) winner = a.hand.length ? a.seat : b.hand.length ? b.seat : null;
  if (winner !== null) state.players.find((player) => player.seat === winner)!.hand.push(...pot);
  else { a.hand.push(...pot.filter((_, index) => index % 2 === 0)); b.hand.push(...pot.filter((_, index) => index % 2 === 1)); }
  for (const player of state.players) player.flipped = false;
  state.reveal_until = new Date(Date.now() + WAR_REVEAL_MS).toISOString();
  if (!a.hand.length || !b.hand.length) finish(state, seats, !a.hand.length ? b.seat : a.seat);
  else if (state.step >= 200 || winner === null) finish(state, seats, a.hand.length === b.hand.length ? null : a.hand.length > b.hand.length ? a.seat : b.seat);
  else { state.message = `${state.players.find((player) => player.seat === winner)!.name} takes ${pot.length} cards.`; state.step++; state.deadline = new Date(Date.parse(deadline()) + WAR_REVEAL_MS).toISOString(); }
}
function draw(state: MiniState, player: MiniPlayer, count: number) {
  for (let i = 0; i < count; i++) {
    if (!state.deck.length && state.discard.length > 1) state.deck = shuffle(state.discard.splice(0, state.discard.length - 1));
    const card = state.deck.shift(); if (card) player.hand.push(card);
  }
}
function next(state: MiniState, from: number, steps = 1) {
  const index = state.players.findIndex((player) => player.seat === from);
  return state.players[(index + state.direction * steps + state.players.length * 3) % state.players.length]!.seat;
}
export function legalYouKnow(state: MiniState, player: MiniPlayer, card: MiniCard) {
  return isLegalYouKnowPlay(card, player.hand, state.active_color, state.discard.at(-1), state.drawn_id);
}
function advance(state: MiniState, from: number, skip = 1) {
  state.current_seat = next(state, from, skip); state.step++; state.drawn_id = null;
  capYouKnowTurnTime(state); state.deadline = deadline(state.turn_seconds ?? 30);
}
function finishBlackjack(state: MiniState, seats: Seat[], gutsyRoll: () => number = () => randomInt(100)) {
  // Keep prepared legacy offline sessions deterministic when they reconnect.
  const allBusted = state.dealer_stands_when_all_bust === true
    && state.players.length > 0 && state.players.every(player => blackjackTotal(player.hand) > 21);
  const standingTotals = state.players.filter(player => player.status === 'stand').map(player => blackjackTotal(player.hand));
  const highestStanding = standingTotals.length ? Math.max(...standingTotals) : null;
  const dealerStartsAhead = highestStanding !== null && blackjackTotal(state.dealer) > highestStanding;
  const dealerGutsy = !allBusted && dealerStartsAhead && blackjackTotal(state.dealer) < 21 && gutsyRoll() < 10;
  state.dealer_gutsy = dealerGutsy;
  if (dealerGutsy) {
    const card = state.deck.shift(); if (!card) throw new Error('Dealer deck exhausted'); state.dealer.push(card);
  }
  while (!allBusted && blackjackTotal(state.dealer) < 17
    && (highestStanding === null || blackjackTotal(state.dealer) <= highestStanding)) {
    const card = state.deck.shift(); if (!card) throw new Error('Dealer deck exhausted'); state.dealer.push(card);
  }
  const house = blackjackTotal(state.dealer), houseNatural = house === 21 && state.dealer.length === 2;
  state.results = state.players.map((player) => {
    const total = blackjackTotal(player.hand), natural = total === 21 && player.hand.length === 2;
    const lowerBust = total > 21 && house > 21 && total < house;
    const outcome: MiniResult['outcome'] = total === 21 && house === 21 ? 'draw'
      : total > 21 ? (lowerBust ? 'draw' : 'loss') : natural && !houseNatural ? 'win' : houseNatural && !natural ? 'loss'
      : house > 21 || total > house ? 'win' : total === house ? 'draw' : 'loss';
    const bet = seats.find((seat) => seat.seat === player.seat)?.bet || 0;
    const winReturn = bet * ((state.reward_version ?? 3) >= 4 ? 2 : 3);
    return { seat: player.seat, outcome, bet, coins: outcome === 'win' ? winReturn : outcome === 'draw' ? bet : 0, hand_value: total,
      ...(lowerBust ? { refund_reason: 'lower_bust' as const } : {}) };
  });
  const dealerFinishedAhead = highestStanding !== null && house > highestStanding;
  state.message = allBusted ? 'All players busted. The dealer stands without drawing.'
    : dealerGutsy && house > 21 ? 'The dealer felt gutsy and wanted to get closer to 21, but busted!'
    : dealerGutsy ? `The dealer felt gutsy and wanted to get closer to 21. The dealer stands on ${house}.`
    : house > 21 ? 'The dealer busts!'
    : dealerFinishedAhead && house < 17 ? `The dealer stands on ${house}, ahead of every standing player.`
    : `The dealer stands on ${house}.`;
  state.dealer_reveal_at = new Date(Date.now() + BLACKJACK_DEALER_CARD_REVEAL_MS).toISOString();
  state.reveal_until = new Date(Date.now() + BLACKJACK_DEALER_CARD_REVEAL_MS * Math.max(1, state.dealer.length - 1) + BLACKJACK_FINAL_REVEAL_MS).toISOString();
}
export function playGame(original: MiniState, seats: Seat[], seat: number, input: {
  action: string; card_id?: string; color?: string; call_one?: boolean; step: number; column?: number;
}, dealerGutsyRoll: () => number = () => randomInt(100)): MiniState {
  const state = structuredClone(original);
  if (state.results) throw new Error('This game has finished');
  if (input.step !== state.step) throw new Error('This action belongs to an earlier turn');
  const player = state.players.find((item) => item.seat === seat);
  if (!player) throw new Error('You are not a participant');
  if (state.game === 'connect_four') {
    if (!state.connect_four) throw new Error('Connect Four board is missing');
    if (state.current_seat !== seat) throw new Error('Wait for your turn');
    if (input.action !== 'drop' || !Number.isInteger(input.column)) throw new Error('Choose a column for your checker');
    const dropped = dropConnectFourPiece(state.connect_four, input.column!, seat);
    state.connect_four = dropped.position;
    if (dropped.won || dropped.draw) {
      const winner = dropped.won ? seat : null;
      state.results = state.players.map((item) => ({
        seat: item.seat, outcome: winner === null ? 'draw' : item.seat === winner ? 'win' : 'loss',
        ...CONNECT_FOUR_REWARDS[state.connect_four_difficulty ?? 'normal'][winner === null ? 'draw' : item.seat === winner ? 'win' : 'loss'],
        bet: seats.find((entry) => entry.seat === item.seat)?.bet || 0,
      }));
      state.current_seat = null;
      state.message = winner === null ? 'The board is full. Connect Four is a draw.' : `${player.name} connects four and wins!`;
    } else {
      state.current_seat = state.players.find((item) => item.seat !== seat)!.seat;
      state.step++;
      state.deadline = deadline(30);
    }
  } else if (state.game === 'war') {
    if (state.reveal_until && Date.parse(state.reveal_until) > Date.now()) throw new Error('Wait for the reveal');
    if (input.action !== 'flip' || player.flipped) throw new Error('Card already locked or invalid action');
    player.flipped = true;
    if (state.players.every((item) => item.flipped)) warRound(state, seats);
  } else if (state.game === 'youknow') {
    if (state.reveal_until && Date.parse(state.reveal_until) > Date.now()) throw new Error('Wait for the card movement to finish');
    if (state.current_seat !== seat) throw new Error('Wait for your turn');
    state.message = '';
    let skippedSeat: number | null = null;
    let skipReason: YouKnowTurnEvent['reason'] = null;
    if (input.action === 'draw') {
      if (state.drawn_id) throw new Error('You already drew a card');
      const size = player.hand.length; draw(state, player, 1); const card = player.hand.at(-1);
      if (player.hand.length > size && card && legalYouKnow(state, player, card)) state.drawn_id = card.id;
      else {
        player.last_action = { action: 'pass', step: state.step };
        state.message = card ? `${player.name} drew an unplayable card, so their turn passed.` : `${player.name} had no card available to draw, so their turn passed.`;
        advance(state, seat);
      }
    } else if (input.action === 'pass') {
      if (!state.drawn_id) throw new Error('Draw a card before passing');
      player.last_action = { action: 'pass', step: state.step }; advance(state, seat);
      state.message = `${player.name} chose to pass after drawing a playable card.`;
    } else if (input.action === 'play') {
      const index = player.hand.findIndex((card) => card.id === input.card_id), card = player.hand[index];
      if (!card) throw new Error('Choose a legal card from your hand');
      if (state.drawn_id && card.id !== state.drawn_id) throw new Error('You can only play the card you just drew.');
      if (card.value === 'draw4' && !canPlayYouKnowDrawFour(card, player.hand, state.active_color, state.discard.at(-1))) {
        throw new Error('You can only play a +4 when you have no card matching the current color.');
      }
      if (!legalYouKnow(state, player, card)) throw new Error('Choose a legal card from your hand');
      if (card.color === 'wild' && !COLORS.includes(input.color || '')) throw new Error('Choose the next color');
      player.hand.splice(index, 1); state.discard.push(card); state.active_color = card.color === 'wild' ? input.color! : card.color!;
      player.last_played = { card: { ...card }, color: state.active_color, step: state.step };
      state.youknow_card_play_events ??= [];
      state.youknow_card_play_events.push({ seat, step: state.step });
      if (player.hand.length === 1 && input.call_one !== true) { draw(state, player, 2); state.message = 'Say YouKnow before leaving one card! Two-card penalty.'; }
      let skip = 1;
      if (card.value === 'reverse') { state.direction *= -1; if (state.players.length === 2) skip = 2; }
      if (card.value === 'skip') skip = 2;
      if (card.value === 'draw2' || card.value === 'draw4') {
        draw(state, state.players.find((item) => item.seat === next(state, seat))!, card.value === 'draw2' ? 2 : 4); skip = 2;
      }
      if (skip === 2) { skippedSeat = next(state, seat); skipReason = card.value as YouKnowTurnEvent['reason']; }
      if (!player.hand.length) {
        if ((state.reward_version ?? 1) >= 2) {
          state.results = youKnowStateResults(state, seat);
          state.message = state.mode === 'teams' ? `Team ${seat % 2 + 1} wins! ${player.name} emptied their hand.` : `${player.name} finishes first! Remaining players rank by hand value.`;
        } else finish(state, seats, seat);
      } else advance(state, seat, skip);
    } else throw new Error('Unknown YouKnow action');
    state.turn_event = { step: input.step, actor: seat, skipped_seat: skippedSeat, reason: skipReason, next_seat: state.results ? null : state.current_seat };
  } else {
    if (player.status !== 'playing') throw new Error('You already stood or busted');
    if (state.reveal_until && Date.parse(state.reveal_until) > Date.now()) throw new Error('Wait for the card reveal to finish');
    if (input.action === 'hit') {
      if (blackjackTotal(player.hand) >= 21) throw new Error('Your hand is already 21. Choose Stand to finish your hand.');
      const card = state.deck.shift(); if (!card) throw new Error('Deck exhausted'); player.hand.push(card);
      const total = blackjackTotal(player.hand); if (total >= 21) player.status = total > 21 ? 'bust' : 'stand';
    } else if (input.action === 'stand') player.status = 'stand';
    else throw new Error('Choose Hit or Stand');
    player.last_action = { action: input.action as 'hit' | 'stand', step: state.step };
    state.step++; state.deadline = new Date(Date.parse(deadline()) + BLACKJACK_CARD_REVEAL_MS).toISOString();
    state.reveal_until = new Date(Date.now() + BLACKJACK_CARD_REVEAL_MS).toISOString();
    if (state.players.every((item) => item.status !== 'playing')) finishBlackjack(state, seats, dealerGutsyRoll);
  }
  return state;
}
export function botAction(state: MiniState, seat: number, callChanceRoll: () => number = () => randomInt(100)) {
  const player = state.players.find((item) => item.seat === seat)!;
  if (state.game === 'connect_four') {
    if (!state.connect_four) throw new Error('Connect Four board is missing');
    return { action: 'drop', column: chooseConnectFourBotColumn(state.connect_four, seat, state.connect_four_difficulty ?? 'normal'), step: state.step };
  }
  if (state.game === 'war') return { action: 'flip', step: state.step };
  if (state.game === 'blackjack') return { action: blackjackTotal(player.hand) < 17 ? 'hit' : 'stand', step: state.step };
  const legal = player.hand.filter((card) => legalYouKnow(state, player, card));
  if (!legal.length) return { action: state.drawn_id ? 'pass' : 'draw', step: state.step };
  const card = legal.sort((a, b) => (b.value?.length || 0) - (a.value?.length || 0))[0]!;
  const color = COLORS.sort((a, b) => player.hand.filter((item) => item.color === b).length - player.hand.filter((item) => item.color === a).length)[0]!;
  const callOne = !player.is_bot || player.hand.length !== 2 || callChanceRoll() >= 5;
  return { action: 'play', card_id: card.id, color, call_one: callOne, step: state.step };
}
export function projectGame(state: MiniState, self: number | null) {
  const now = Date.now(), revealActive = !!state.reveal_until && Date.parse(state.reveal_until) > now;
  const resultsPending = !!state.results && revealActive && state.game !== 'youknow';
  let dealer = state.results ? state.dealer : state.dealer.slice(0, 1);
  let dealerNextReveal: string | undefined;
  if (state.game === 'blackjack' && state.results && state.dealer_reveal_at) {
    const elapsed = now - Date.parse(state.dealer_reveal_at);
    const shown = elapsed < 0 ? 1 : 2 + Math.floor(elapsed / BLACKJACK_DEALER_CARD_REVEAL_MS);
    dealer = state.dealer.slice(0, shown);
    if (dealer.length < state.dealer.length) dealerNextReveal = new Date(Date.parse(state.dealer_reveal_at) + Math.max(0, dealer.length - 1) * BLACKJACK_DEALER_CARD_REVEAL_MS).toISOString();
  }
  return {
    game: state.game, step: state.step, current_seat: state.current_seat, deadline: state.deadline, turn_seconds: state.turn_seconds, mode: state.mode,
    match_timer_enabled: state.game === 'youknow' ? state.match_timer_enabled : undefined,
    match_deadline: state.game === 'youknow' ? state.match_deadline ?? null : undefined,
    connect_four_difficulty: state.connect_four_difficulty,
    players: state.players.map((player) => ({ seat: player.seat, name: player.name, is_bot: player.is_bot, count: player.hand.length,
      ...(state.game === 'youknow' ? { last_played: player.last_played ?? null, last_action: player.last_action ?? null } : {}),
      flipped: player.flipped, status: player.status, ...(state.game === 'blackjack' ? { cards: player.hand, total: blackjackTotal(player.hand), last_action: player.last_action ?? null } : {}) })),
    self_hand: state.game === 'war' ? [] : state.players.find((player) => player.seat === self)?.hand || [],
    deck_count: state.deck.length, discard: state.discard.slice(-1), active_color: state.active_color,
    drawn_id: self === state.current_seat ? state.drawn_id : null, war_reveal: state.war_reveal.slice(-2),
    war_pot: state.war_pot, dealer, dealer_total: state.results && dealer.length > 1 ? blackjackTotal(dealer) : undefined,
    revealing: state.game === 'blackjack' ? !!state.results : !!state.results || revealActive,
    reveal_active: revealActive, reveal_until: state.reveal_until, server_time: new Date(now).toISOString(), results_pending: resultsPending,
    ...(state.game === 'blackjack' ? { dealer_gutsy: state.dealer_gutsy } : {}),
    ...(state.game === 'youknow' ? { direction: state.direction, turn_event: state.turn_event } : {}),
    ...(state.game === 'connect_four' ? { connect_four: state.connect_four } : {}),
    ...(state.game === 'chess' && state.chess_position ? { chess_position: state.chess_position } : {}),
    ...(state.game === 'checkers' && state.checkers_position ? { checkers_position: state.checkers_position } : {}),
    dealer_next_reveal_at: dealerNextReveal, results: resultsPending ? undefined : state.results,
    message: resultsPending && state.game === 'blackjack' ? "Revealing the dealer's cards…" : state.message,
  };
}
