import assert from "node:assert/strict";
import { blackjackTotal, botAction, capYouKnowTurnTime, CONNECT_FOUR_REWARDS, finishYouKnowAtMatchDeadline, isLegalYouKnowPlay, legalYouKnow, playGame, projectGame, startGame, BLACKJACK_CARD_REVEAL_MS, BLACKJACK_DEALER_CARD_REVEAL_MS, BLACKJACK_FINAL_REVEAL_MS, YOUKNOW_BOT_REVEAL_MS, YOUKNOW_MOVE_REVEAL_MS, YOUKNOW_MATCH_DURATION_MS, type MiniCard, type Seat } from "./minigames-engine";
import { youKnowCardValue, youKnowResults } from "./youknow-rules";
const animal = { name: "Original Animal", element: "Earth", shared_image_path: null, art_seed: 7, power: 0 };
const card = (rank: number): MiniCard => ({ ...animal, id: String(rank), rank, label: String(rank) });
const seats: Seat[] = [0, 1, 2, 3].map(seat => ({ seat, user_id: null, username: `Test ${seat}`, is_bot: true, bet: 100, ready: true }));
const humanSeats = seats.map(seat => ({ ...seat, is_bot: false, user_id: `human-${seat.seat}` }));
const callTest = startGame("youknow", seats.slice(0, 2), [animal]);
callTest.current_seat = 0;
callTest.active_color = "red";
callTest.discard = [{ ...card(3), color: "red", value: "3" }];
callTest.players[0]!.hand = [
  { ...card(5), color: "red", value: "5" },
  { ...card(6), color: "green", value: "6" },
];
let forgottenCalls = 0;
for (let roll = 0; roll < 100; roll++) {
  const input = botAction(structuredClone(callTest), 0, () => roll);
  assert.equal(input.call_one, roll >= 5, "exactly the first five percent of bot call rolls forget");
  if (!input.call_one) forgottenCalls++;
}
assert.equal(forgottenCalls, 5);
const forgotten = playGame(structuredClone(callTest), seats.slice(0, 2), 0, botAction(callTest, 0, () => 0));
assert.equal(forgotten.players[0]!.hand.length, 3, "a forgotten bot call receives the normal two-card penalty");
const remembered = playGame(structuredClone(callTest), seats.slice(0, 2), 0, botAction(callTest, 0, () => 5));
assert.equal(remembered.players[0]!.hand.length, 1, "a successful bot call keeps one card");
const timedOutHuman = structuredClone(callTest);
timedOutHuman.players[0]!.is_bot = false;
assert.equal(botAction(timedOutHuman, 0, () => 0).call_one, true, "human timeout auto-play does not randomly forget");
assert(YOUKNOW_BOT_REVEAL_MS > YOUKNOW_MOVE_REVEAL_MS && YOUKNOW_BOT_REVEAL_MS <= 2000);
assert.equal(startGame("youknow", humanSeats.slice(0, 2), [animal]).turn_seconds, 10, "human-only YouKnow games use the quicker timer");
const botYouKnowGame = startGame("youknow", [humanSeats[0]!, seats[1]!], [animal]);
assert.equal(botYouKnowGame.turn_seconds, 10, "YouKnow games with bots also cap player turns at ten seconds");
assert.ok(Date.parse(botYouKnowGame.deadline) - Date.now() <= 10_000, "bot-filled YouKnow turn deadline never exceeds ten seconds");
assert.equal(Date.parse(botYouKnowGame.match_deadline!) - Date.now() <= YOUKNOW_MATCH_DURATION_MS, true, "YouKnow match timer starts at four minutes");
const untimedBotMatch = startGame("youknow", [humanSeats[0]!, seats[1]!], [animal], { youknow_match_timer_enabled: false });
assert.equal(untimedBotMatch.match_deadline, null, "bot-only lobbies can disable the match timer");
const timeoutMatch = structuredClone(botYouKnowGame);
timeoutMatch.players[0]!.hand = [{ ...card(1), value: "7" }];
timeoutMatch.players[1]!.hand = [{ ...card(2), value: "2" }];
const timeoutResult = finishYouKnowAtMatchDeadline(timeoutMatch, [humanSeats[0]!, seats[1]!]);
assert.equal(timeoutResult.results?.find((result) => result.outcome === "win")?.seat, 1, "lowest remaining card value wins when match time expires");
assert.equal(timeoutResult.current_seat, null, "timed-out match no longer has an active turn");
assert.equal(timeoutResult.end_reason, "turn_limit", "timed-out state carries the marker required for authoritative settlement");
const rankedTimeout = structuredClone(startGame("youknow", seats, [animal]));
rankedTimeout.players.forEach((player, index) => {
  player.hand = [{ ...card(index), value: ["7", "2", "5", "3"][index]! }];
});
const rankedTimeoutResult = finishYouKnowAtMatchDeadline(rankedTimeout, seats);
assert.deepEqual(
  rankedTimeoutResult.results?.map(({ seat, place, hand_value }) => [seat, place, hand_value]),
  [[1, 1, 2], [3, 2, 3], [2, 3, 5], [0, 4, 7]],
  "timed-out standings rank players by remaining card value from lowest to highest",
);
assert.equal(projectGame(botYouKnowGame, 0).match_deadline, botYouKnowGame.match_deadline, "public game state includes the match deadline");
assert.equal(startGame("blackjack", humanSeats.slice(0, 2), [animal]).turn_seconds, 30, "other minigame timers are unchanged");
const soloBlackjackSeat = humanSeats[0]!;
let soloBlackjack = startGame("blackjack", [soloBlackjackSeat], [animal], { reward_version: 4 });
assert.equal(soloBlackjack.players.length, 1, "solo Blackjack has one player and no bot opponents");
delete soloBlackjack.results; soloBlackjack.reveal_until = undefined;
soloBlackjack.players[0]!.hand = [card(10), card(8)];
soloBlackjack.players[0]!.status = "playing";
soloBlackjack.dealer = [card(10), card(7)];
soloBlackjack.deck = [];
soloBlackjack = playGame(soloBlackjack, [soloBlackjackSeat], soloBlackjackSeat.seat, { action: "stand", step: soloBlackjack.step });
assert.equal(soloBlackjack.results?.length, 1, "solo Blackjack settles only the human hand against the dealer");
assert.equal(soloBlackjack.results?.[0]?.outcome, "win", "the player's 18 beats the dealer's 17");
assert.equal(soloBlackjack.results?.[0]?.coins, 200, "new solo rooms display the 2x total return that the server settles");
// Numeric ranks use their face values; Ace is represented by rank 14.
const blackjackCard = (value: number): MiniCard => ({ ...card(value === 1 ? 14 : value), label: String(value) });
for (const reward_version of [3, 4]) {
  const st = startGame("blackjack", humanSeats, [animal], { reward_version });
  delete st.results; st.reveal_until = undefined;
  st.dealer = [blackjackCard(10), blackjackCard(10), blackjackCard(5)]; st.deck = [];
  st.players.forEach((p, i) => {
    p.hand = [[10, 10, 2], [10, 10, 5], [10, 10, 7], [10, 10]][i]!.map((value, n) => ({ ...blackjackCard(value), id: `${i}:${n}` }));
    p.status = i === 3 ? "playing" : "bust";
  });
  const finished = playGame(st, humanSeats, 3, { action: "stand", step: st.step });
  assert.deepEqual(finished.results?.map(r => [r.outcome, r.coins, r.refund_reason]), [
    ["draw", 100, "lower_bust"], ["loss", 0, undefined], ["loss", 0, undefined],
    ["win", reward_version >= 4 ? 200 : 300, undefined],
  ], "each hand is settled independently: lower bust refunded, equal/higher bust lost, non-bust win unchanged");
  assert.deepEqual(finished.results?.map(r => r.hand_value), [22, 25, 27, 20],
    "Blackjack results retain the final totals each player busted or stood on");
}
for (const [hand, dealer, outcome] of [
  [[7, 7, 7], [10, 1], "draw"],
  [[10, 1], [7, 7, 7], "draw"],
  [[10, 10, 2], [10, 10, 2], "loss"],
  [[10, 10, 3], [10, 10, 2], "loss"],
  [[10, 10, 2], [10, 1], "loss"],
  [[1, 1, 10, 10], [10, 10, 4], "draw"],
  [[10, 10], [10, 10], "draw"],
] as const) {
  const st = startGame("blackjack", humanSeats.slice(0, 2), [animal], { reward_version: 4 });
  delete st.results; st.reveal_until = undefined; st.deck = [];
  st.dealer = dealer.map((value, i) => ({ ...blackjackCard(value), id: `dealer:${i}` }));
  st.players[0]!.hand = hand.map((value, i) => ({ ...blackjackCard(value), id: `player:${i}` }));
  st.players[0]!.status = blackjackTotal(st.players[0]!.hand) > 21 ? "bust" : "stand";
  st.players[1]!.hand = [blackjackCard(10), blackjackCard(8)]; st.players[1]!.status = "playing";
  const result = playGame(st, humanSeats.slice(0, 2), 1, { action: "stand", step: st.step }).results![0]!;
  assert.equal(result.outcome, outcome);
  assert.equal(result.coins, outcome === "draw" ? 100 : 0);
  assert.equal(result.refund_reason, outcome === "draw" && blackjackTotal(st.players[0]!.hand) > 21 ? "lower_bust" : undefined);
}
for (const [roll, expectedGutsy, expectedDealerTotal, expectedDealerCards] of [
  [99, false, 16, 2],
  [9, true, 18, 3],
] as const) {
  const st = startGame("blackjack", [soloBlackjackSeat], [animal], { reward_version: 4 });
  delete st.results; st.reveal_until = undefined;
  st.players[0]!.hand = [blackjackCard(10), blackjackCard(5)];
  st.players[0]!.status = "playing";
  st.dealer = [blackjackCard(10), blackjackCard(6)];
  st.deck = [blackjackCard(2), blackjackCard(4)];
  const finished = playGame(st, [soloBlackjackSeat], 0, { action: "stand", step: st.step }, () => roll);
  assert.equal(blackjackTotal(finished.dealer), expectedDealerTotal);
  assert.equal(finished.dealer.length, expectedDealerCards);
  assert.equal(finished.dealer_gutsy, expectedGutsy);
  assert.match(finished.message, expectedGutsy
    ? /felt gutsy and wanted to get closer to 21/
    : /ahead of every standing player/);
  assert.equal(projectGame(finished, 0).dealer_gutsy, expectedGutsy);
}
{
  const st = startGame("blackjack", [soloBlackjackSeat], [animal], { reward_version: 4 });
  delete st.results; st.reveal_until = undefined;
  st.players[0]!.hand = [blackjackCard(10), blackjackCard(8)];
  st.players[0]!.status = "playing";
  st.dealer = [blackjackCard(10), blackjackCard(6)];
  st.deck = [blackjackCard(2), blackjackCard(4)];
  let randomChecks = 0;
  const finished = playGame(st, [soloBlackjackSeat], 0, { action: "stand", step: st.step }, () => { randomChecks++; return 0; });
  assert.equal(blackjackTotal(finished.dealer), 18, "a dealer behind a standing player still draws to the normal 17 threshold");
  assert.equal(finished.dealer_gutsy, false);
  assert.equal(randomChecks, 0, "the 10% gutsy roll is only used when the dealer is already ahead");
}
{
  const st = startGame("blackjack", [soloBlackjackSeat], [animal], { reward_version: 4 });
  delete st.dealer_stands_when_all_bust; // Already-prepared sessions retain their original refund rules.
  delete st.results; st.reveal_until = undefined;
  st.players[0]!.hand = [blackjackCard(10), blackjackCard(9)]; st.players[0]!.status = "playing";
  st.dealer = [blackjackCard(10), blackjackCard(6)]; st.deck = [blackjackCard(3), blackjackCard(9)];
  const finished = playGame(st, [soloBlackjackSeat], 0, { action: "hit", step: st.step });
  assert.equal(blackjackTotal(finished.players[0]!.hand), 22);
  assert.equal(blackjackTotal(finished.dealer), 25, "dealer must finish drawing even if the solo player already busted");
  assert.equal(finished.results![0]!.coins, 100);
  assert.equal(finished.results![0]!.refund_reason, "lower_bust");
}
for (const playerCount of [1, 2, 4]) {
  const players = Array.from({ length: playerCount }, (_, seat) => ({ ...soloBlackjackSeat, seat, is_bot: seat > 0 }));
  const st = startGame("blackjack", players, [animal], { reward_version: 4 });
  delete st.results; st.reveal_until = undefined;
  for (const player of st.players) {
    player.hand = [blackjackCard(10), blackjackCard(10), blackjackCard(2)];
    player.status = "bust";
  }
  const last = st.players[0]!;
  last.hand = [blackjackCard(10), blackjackCard(9)]; last.status = "playing";
  st.dealer = [blackjackCard(10), blackjackCard(6)];
  st.deck = [blackjackCard(3), blackjackCard(9)];
  const finished = playGame(st, players, 0, { action: "hit", step: st.step });
  assert.equal(finished.dealer.length, 2, "dealer does not draw after every player busts");
  assert.equal(blackjackTotal(finished.dealer), 16);
  assert.equal(finished.deck.length, 1, "only the human Hit consumes a card");
  assert.ok(finished.results!.every(result => result.outcome === "loss" && result.coins === 0));
  assert.match(finished.message, /All players busted/);
}
const humanOnlyGame = startGame("youknow", humanSeats.slice(0, 2), [animal]);
assert.ok(Date.parse(humanOnlyGame.deadline) - Date.now() <= 10_000
  && Date.parse(humanOnlyGame.deadline) - Date.now() >= 9_900, "the server deadline matches the human-only timer");
const legacyYouKnowGame = structuredClone(botYouKnowGame);
legacyYouKnowGame.turn_seconds = 60;
const oldTurnStartedAt = Date.now() - 2_000;
legacyYouKnowGame.deadline = new Date(oldTurnStartedAt + 60_000).toISOString();
assert.equal(capYouKnowTurnTime(legacyYouKnowGame), true, "legacy active YouKnow turns are capped");
assert.equal(legacyYouKnowGame.turn_seconds, 10);
assert.equal(Date.parse(legacyYouKnowGame.deadline), oldTurnStartedAt + 10_000, "legacy deadline is shortened from its original turn start");
for (const capacity of [2,4]) for (const direction of [1,-1]) for (const actor of [0,capacity-1]) {
  for (const value of ["5","skip","reverse","draw2","draw4"]) {
    const st = startGame("youknow",seats.slice(0,capacity),[animal],{mode:"solo",reward_version:3});
    st.direction=direction;st.current_seat=actor;st.active_color="red";
    st.discard=[{...card(3),color:"red",value:"3"}];
    st.players[actor]!.hand=[
      {...card(1),id:"action",color:value==="draw4"?"wild":"red",value},
      {...card(6),id:"left-green",color:"green",value:"6"},
      {...card(7),id:"left-blue",color:"blue",value:"7"},
    ];
    const out=playGame(st,seats.slice(0,capacity),actor,{action:"play",card_id:"action",color:"blue",step:st.step});
    const dir=value==="reverse"?-direction:direction;
    const skipped=["skip","draw2","draw4"].includes(value)||(value==="reverse"&&capacity===2);
    const next=(actor+dir*(skipped?2:1)+capacity*3)%capacity;
    assert.equal(out.direction,dir);
    assert.equal(out.current_seat,next);
    assert.equal(out.turn_event!.skipped_seat,skipped?(actor+dir+capacity)%capacity:null);
    assert.equal(out.turn_event!.reason,skipped?value:null);
    const pub=projectGame(out,actor);
    assert.equal(pub.direction,dir);
    assert.deepEqual(pub.turn_event,out.turn_event);
    const afterDraw=playGame(out,seats.slice(0,capacity),next,{action:"draw",step:out.step});
    assert.equal(afterDraw.turn_event!.skipped_seat,null,"Next action clears old skipped marker");
  }
}
{
  const state = startGame("youknow", seats.slice(0, 2), [animal]);
  const drawFour = { ...card(14), id: "legal-draw-four", color: "wild", value: "draw4", label: "+4" };
  const blueTwo = { ...card(2), id: "blue-two", color: "blue", value: "2" };
  const greenThree = { ...card(3), id: "green-three", color: "green", value: "3" };
  const redFive = { ...card(5), id: "red-five", color: "red", value: "5" };
  state.current_seat = 0;
  state.active_color = "red";
  state.discard = [{ ...card(7), id: "red-seven", color: "red", value: "7" }];
  state.players[0]!.hand = [drawFour, blueTwo, greenThree];
  state.players[1]!.hand = [redFive];

  assert.equal(legalYouKnow(state, state.players[0]!, drawFour), true, "a +4 is playable when no other card matches the active color");
  assert.equal(isLegalYouKnowPlay(drawFour, state.players[0]!.hand, state.active_color, state.discard.at(-1)), true);
  const botChoice = botAction(state, 0, () => 100);
  assert.equal(botChoice.action, "play");
  assert.equal(botChoice.card_id, drawFour.id, "bots use the same legal +4 rule");
  const played = playGame(state, seats.slice(0, 2), 0, {
    action: "play", card_id: drawFour.id, color: "blue", step: state.step,
  });
  assert.equal(played.discard.at(-1)?.id, drawFour.id);
  assert.equal(played.active_color, "blue");
  assert.equal(played.players[1]!.hand.length, 5, "the target draws four cards");
  assert.equal(played.turn_event?.reason, "draw4");
  assert.equal(played.turn_event?.skipped_seat, 1, "the existing skip rule remains unchanged");
  assert.equal(played.current_seat, 0, "a two-player +4 still skips the opponent");

  const illegal = structuredClone(state);
  illegal.players[0]!.hand = [drawFour, redFive, blueTwo];
  assert.equal(legalYouKnow(illegal, illegal.players[0]!, drawFour), false, "a matching-color card keeps +4 illegal");
  assert.throws(
    () => playGame(illegal, seats.slice(0, 2), 0, { action: "play", card_id: drawFour.id, color: "blue", step: illegal.step }),
    /no card matching the current color/i,
  );
  const botAvoidsIllegal = botAction(illegal, 0, () => 100);
  assert.notEqual(botAvoidsIllegal.card_id, drawFour.id, "bots do not choose an illegal +4");

  const justDrew = structuredClone(state);
  justDrew.drawn_id = blueTwo.id;
  assert.equal(legalYouKnow(justDrew, justDrew.players[0]!, drawFour), false, "after drawing, a different +4 cannot be played");
  justDrew.drawn_id = drawFour.id;
  assert.equal(legalYouKnow(justDrew, justDrew.players[0]!, drawFour), true, "a legal just-drawn +4 can be played");

  const legacyColor = { ...drawFour, id: "legacy-colored-four", color: "red" };
  assert.equal(isLegalYouKnowPlay(legacyColor, [legacyColor, blueTwo], "red", state.discard.at(-1)), true,
    "a wild +4 is not mistaken for a separate matching-color card");
  assert.equal(isLegalYouKnowPlay(drawFour, [drawFour, redFive], "wild", { ...state.discard[0]!, color: "red" }), false,
    "invalid stored active colors fall back to the top card's color");
}
console.log("PASS YouKnow diagram state: 2/4 seats, both directions/wraparound, skip/+2/+4/two-player reverse, stale-marker clearing, public projection and bot review pacing.");
{
  const ongoing = startGame("youknow", seats, [animal]);
  ongoing.step = 60; ongoing.current_seat = 0; ongoing.active_color = "red";
  ongoing.discard = [{ ...card(3), color: "red", value: "3" }];
  ongoing.players.forEach((p, index) => { p.hand = [{ ...card(index + 2), id: `left-${index}`, color: "green", value: String(index + 2) }]; });
  ongoing.players[0]!.hand.unshift({ ...card(8), id: "play-after-60", color: "red", value: "8" });
  let out = playGame(ongoing, seats, 0, { action: "play", card_id: "play-after-60", call_one: true, step: 60 });
  assert.equal(out.step, 61); assert.equal(out.results, undefined, "turn 60 continues normally");
  assert.equal(out.current_seat, 1);
  out.deck = [{ ...card(4), id: "draw-after-60", color: "red", value: "4" }];
  out = playGame(out, seats, 1, { action: "draw", step: 61 });
  assert.equal(out.step, 61); assert.equal(out.results, undefined, "drawing does not end the game");
  out = playGame(out, seats, 1, { action: "pass", step: 61 });
  assert.equal(out.step, 62); assert.equal(out.results, undefined, "passing after a draw does not end the game");

  const longGame = structuredClone(out);
  longGame.step = 200; longGame.current_seat = 0;
  longGame.players[0]!.hand = [{ ...card(8), id: "last-card", color: "red", value: "8" }];
  const winner = playGame(longGame, seats, 0, { action: "play", card_id: "last-card", step: 200 });
  assert.equal(winner.results?.[0]?.seat, 0, "a player who empties their hand wins, even after 60 turns");
  assert.ok(winner.results, "emptying a hand ends the game");
  assert.equal("turn_limit" in projectGame(out, 0), false, "the public state has no turn-limit marker");
}
console.log("PASS YouKnow games continue beyond 60 turns and only end when a player empties their hand.");
assert.equal(blackjackTotal([card(14), card(14), card(9)]), 21);
{
  const st=startGame("blackjack",seats,[animal]);
  // Random initial naturals can finish the deal before this test installs its hands.
  delete st.results;delete st.reveal_until;
  st.players[0]!.hand=[card(2),card(4)];st.players[0]!.status="playing";
  st.deck=[{...card(3),id:"hit-three"},{...card(13),id:"bust-king"}];
  const hit=playGame(st,seats,0,{action:"hit",step:st.step});
  assert.equal(hit.players[0]!.last_action!.action,"hit");
  assert.equal(hit.players[0]!.status,"playing");
  assert.equal(projectGame(hit,1).players[0]!.last_action!.action,"hit");
  assert.equal(st.players[0]!.last_action,undefined,"Input state remains immutable");
  hit.reveal_until=undefined;
  const stood=playGame(hit,seats,0,{action:"stand",step:hit.step});
  assert.equal(stood.players[0]!.status,"stand");
  assert.equal(stood.players[0]!.last_action!.action,"stand");
  const bustBase=structuredClone(st);bustBase.players[0]!.hand=[card(10),card(9)];
  bustBase.deck=[{...card(5),id:"bust-five"}];
  const busted=playGame(bustBase,seats,0,{action:"hit",step:bustBase.step});
  assert.equal(busted.players[0]!.status,"bust");
  assert.equal(projectGame(busted,1).players[0]!.last_action!.action,"hit");
  // Other randomly dealt hands may already be standing on a natural 21,
  // making this bust finish the game. Either terminal guard must reject hit.
  assert.throws(()=>playGame(busted,seats,0,{action:"hit",step:busted.step}),/stood or busted|This game has finished/);
}
console.log("PASS Blackjack status cues: authoritative Hit/Stand metadata, bust after hit, opponent projection, immutable state, terminal action rejection.");
assert.equal(blackjackTotal([card(14), card(6)]), 17);
assert.equal(blackjackTotal([card(13), card(12), card(2)]), 22);
const yk = (value: string): MiniCard => ({ ...card(1), id: `coin-${value}`, color: value === "wild" || value === "draw4" ? "wild" : "red", value });
for (const [value, coins] of [["wild",40],["draw4",40],["draw2",20],["reverse",10],["skip",10],["0",0],["9",9]] as const) assert.equal(youKnowCardValue(yk(value)),coins);
assert.throws(() => youKnowCardValue(yk("unknown")), /Unknown/);
const remaining = [{ seat: 0, hand: [] },{ seat: 1, hand: [yk("2")] },{ seat: 2, hand: [yk("wild")] },{ seat: 3, hand: [yk("draw2"),yk("reverse")] }];
assert.deepEqual(youKnowResults(remaining,0,"solo",2).map(p => [p.seat,p.place,p.coins]),[[0,1,40],[1,2,30],[3,3,-30],[2,4,-40]]);
assert.deepEqual(youKnowResults(remaining,0,"teams",2).map(p => [p.seat,p.team,p.coins]),[[0,0,16],[2,0,16],[1,1,-2],[3,1,-30]]);
assert.deepEqual(youKnowResults([{seat:0,hand:[]},{seat:1,hand:[yk("0")]}],0,"solo").map(p=>p.coins),[22,21]);
const reportedHands = [{seat:0,hand:[]},{seat:1,hand:[yk("wild"),yk("draw4"),yk("8")]},{seat:2,hand:[yk("7")]},{seat:3,hand:[yk("reverse"),yk("5")]}];
assert.deepEqual(youKnowResults(reportedHands,0,"teams").map(p=>[p.seat,p.coins,p.base_win_coins,p.hand_value_coins]),[[0,143,40,103],[2,143,40,103],[3,-15,0,-15],[1,-88,0,-88]]);
assert.equal(youKnowResults(reportedHands,0,"solo")[0]!.coins,108);
assert.equal(youKnowResults(reportedHands,0,"teams",2)[0]!.coins,52);
assert.deepEqual(youKnowResults(reportedHands,0,"solo",5).map(p=>[p.seat,p.coins,p.base_win_coins,p.hand_value_coins]),[[0,216,40,176],[2,70,40,30],[3,-30,0,-30],[1,-176,0,-176]]);
assert.deepEqual(youKnowResults(reportedHands,0,"teams",5).map(p=>[p.seat,p.coins,p.base_win_coins,p.hand_value_coins]),[[0,286,80,206],[2,286,80,206],[3,-30,0,-30],[1,-176,0,-176]]);
assert.throws(() => startGame("youknow",seats.slice(0,2),[animal],{mode:"teams"}),/four seats/);
let teamFinal = startGame("youknow",seats,[animal],{mode:"teams"});
teamFinal.players.forEach((p,i)=>{p.hand=i===0?[yk("7")]:remaining[i]!.hand;});
teamFinal.active_color="red";teamFinal.discard=[yk("4")];
teamFinal=playGame(teamFinal,seats,0,{action:"play",card_id:"coin-7",step:1});
assert.equal(teamFinal.results?.filter(p=>p.outcome==="win").length,2);
assert.equal(teamFinal.results?.find(p=>p.seat===2)?.outcome,"win");
assert.equal(teamFinal.mode,"teams");
assert.ok(!("hand" in projectGame(teamFinal,0).players[2]!));
let doubledFinal = startGame("youknow", humanSeats, [animal], { reward_version: 5 });
doubledFinal.current_seat = 0;
doubledFinal.active_color = "red";
doubledFinal.discard = [yk("4")];
doubledFinal.players[0]!.hand = [yk("7")];
doubledFinal.players[1]!.hand = [yk("2")];
doubledFinal.players[2]!.hand = [yk("3")];
doubledFinal.players[3]!.hand = [yk("5")];
doubledFinal = playGame(doubledFinal, humanSeats, 0, { action: "play", card_id: "coin-7", call_one: true, step: doubledFinal.step });
assert.equal(doubledFinal.results?.find(result => result.seat === 0)?.card_play_coins, 2, "the doubled fixed card bonus is visible in the local result");
assert.equal(doubledFinal.results?.find(result => result.seat === 0)?.coins, 52, "the local result includes the doubled match payout and fixed card bonus");
{
  const botTeam = startGame("youknow", seats, [animal], { mode: "teams" });
  botTeam.current_seat = 0;
  botTeam.active_color = "red";
  botTeam.discard = [yk("4")];
  botTeam.players[0]!.hand = [
    { ...yk("5"), id: "bot-red-5" },
    { ...yk("2"), id: "bot-green-2", color: "green" },
    { ...yk("3"), id: "bot-blue-3", color: "blue" },
  ];
  for (const player of botTeam.players.slice(1)) player.hand = [{ ...yk("6"), id: `seat-${player.seat}-6` }];
  const nonterminal = playGame(botTeam, seats, 0, { action: "play", card_id: "bot-red-5", call_one: true, step: botTeam.step });
  assert.equal(nonterminal.players[0]!.hand.length, 2);
  assert.equal(nonterminal.results, undefined, "a teammate bot with cards remaining cannot end a 2v2 match");
  const finalTurn = structuredClone(nonterminal);
  finalTurn.current_seat = 0;
  finalTurn.players[0]!.hand = [{ ...yk("8"), id: "bot-last-card" }];
  const actualFinish = playGame(finalTurn, seats, 0, { action: "play", card_id: "bot-last-card", call_one: true, step: finalTurn.step });
  assert.equal(actualFinish.players[0]!.hand.length, 0);
  assert.equal(actualFinish.results?.find((result) => result.seat === 0)?.outcome, "win");
  assert.equal(actualFinish.results?.find((result) => result.seat === 2)?.outcome, "win");
}
let legacy = startGame("youknow",seats.slice(0,2),[animal],{reward_version:1});
legacy.players[0]!.hand=[yk("7")];legacy.active_color="red";legacy.discard=[yk("4")];
legacy=playGame(legacy,seats,0,{action:"play",card_id:"coin-7",step:1});
assert.deepEqual(legacy.results?.map(p=>p.coins),[20,5]);
// Last-play snapshots belong to each player and expose only already-public cards.
let tracked = startGame("youknow", seats.slice(0, 2), [animal]);
const red7: MiniCard = { ...card(7), id: "red7", color: "red", value: "7" };
const wild: MiniCard = { ...card(10), id: "wild", color: "wild", value: "wild", label: "Wild" };
tracked.players[0]!.hand = [red7, { ...card(3), color: "blue", value: "3" }];
tracked.players[1]!.hand = [wild, { ...card(2), color: "green", value: "2" }];
tracked.discard = [{ ...card(4), color: "red", value: "4" }];
tracked.active_color = "red";
assert.equal(projectGame(tracked, 0).players[1]!.last_played, null);
assert.throws(() => playGame(tracked, seats, 0, { action: "play", step: 1, card_id: "missing" }), /legal card/);
assert.equal(tracked.players[0]!.last_played, undefined);
tracked = playGame(tracked, seats, 0, { action: "play", step: 1, card_id: red7.id, call_one: true });
assert.deepEqual(tracked.players[0]!.last_played, { card: red7, color: "red", step: 1 });
tracked = playGame(tracked, seats, 1, { action: "play", step: tracked.step, card_id: wild.id, color: "blue", call_one: true });
tracked = JSON.parse(JSON.stringify(tracked)); // Persist/reload like stored room state.
let projected = projectGame(tracked, 0);
assert.equal(projected.players[0]!.last_played!.card.id, red7.id);
assert.equal(projected.players[1]!.last_played!.card.id, wild.id);
assert.equal(projected.players[1]!.last_played!.color, "blue");
assert.ok(!("hand" in projected.players[1]!));
tracked.deck = [{ ...card(6), color: "green", value: "6" }];
tracked = playGame(tracked, seats, 0, { action: "draw", step: tracked.step });
projected = projectGame(tracked, 0);
assert.equal(projected.players[0]!.last_played!.card.id, red7.id);
assert.equal(projected.players[1]!.last_played!.card.id, wild.id);
{
  let forcedPass = startGame("youknow", seats.slice(0, 2), [animal]);
  forcedPass.active_color = "red";
  forcedPass.discard = [{ ...card(4), id: "discard-red-4", color: "red", value: "4" }];
  forcedPass.players[0]!.hand = [{ ...card(8), id: "hand-blue-8", color: "blue", value: "8" }];
  forcedPass.deck = [{ ...card(9), id: "draw-green-9", color: "green", value: "9" }];
  forcedPass = playGame(forcedPass, seats, 0, { action: "draw", step: forcedPass.step });
  assert.equal(forcedPass.current_seat, 1, "an unplayable draw automatically passes the turn");
  assert.deepEqual(forcedPass.players[0]!.last_action, { action: "pass", step: 1 });
   assert.match(forcedPass.message, /drew an unplayable card.*turn passed/i, "the automatic pass explains why the turn advanced");
  assert.equal(projectGame(forcedPass, 1).players[0]!.last_action!.action, "pass", "the pass is public to the other player");

  let chosenPass = startGame("youknow", seats.slice(0, 2), [animal]);
  chosenPass.active_color = "red";
  chosenPass.discard = [{ ...card(4), id: "discard-red-4", color: "red", value: "4" }];
  chosenPass.players[0]!.hand = [{ ...card(8), id: "hand-blue-8", color: "blue", value: "8" }];
  chosenPass.deck = [{ ...card(9), id: "draw-red-9", color: "red", value: "9" }];
  chosenPass = playGame(chosenPass, seats, 0, { action: "draw", step: chosenPass.step });
  chosenPass = playGame(chosenPass, seats, 0, { action: "pass", step: chosenPass.step });
  assert.deepEqual(chosenPass.players[0]!.last_action, { action: "pass", step: 1 }, "manual pass after a playable draw is recorded too");
   assert.match(chosenPass.message, /chose to pass after drawing a playable card/i);
}
for (let n = 0; n < 20; n++) {
  let war = startGame("war", seats.slice(0, 2), [animal]);
  assert.equal(war.players[0]!.hand.length, 26);
  assert.equal(war.players[1]!.hand.length, 26);
  assert.equal(projectGame(war, 0).self_hand.length, 0);
  while (!war.results) {
    war.reveal_until = undefined;
    const step = war.step;
    war = playGame(war, seats.slice(0, 2), 0, { action: "flip", step });
    assert.equal(war.war_reveal.length, step === 1 ? 0 : war.war_reveal.length);
    assert.throws(() => playGame(war, seats.slice(0, 2), 0, { action: "flip", step }), /locked/);
    war = playGame(war, seats.slice(0, 2), 1, { action: "flip", step });
    assert.equal(war.players.reduce((sum, p) => sum + p.hand.length, 0), 52);
    assert.ok(war.step <= 200);
  }
  assert.equal(war.results.length, 2);
  for (const count of [2, 4]) {
    let game = startGame("youknow", seats.slice(0, count), [animal]);
    assert.equal(game.players.reduce((sum, p) => sum + p.hand.length, 0) + game.deck.length + game.discard.length, 108);
    let actions = 0;
    while (!game.results && actions++ < 3000) {
      const player = game.players.find(p => p.seat === game.current_seat)!;
      const input = botAction(game, player.seat);
      if (input.action === "play") assert.ok(legalYouKnow(game, player, player.hand.find(c => c.id === input.card_id)!));
      game = playGame(game, seats.slice(0, count), player.seat, input);
      assert.equal(game.players.reduce((sum, p) => sum + p.hand.length, 0) + game.deck.length + game.discard.length, 108);
      assert.ok(!("hand" in projectGame(game, 0).players.find(p => p.seat === 1)!));
    }
    assert.ok(game.results, "YouKnow must reach an outcome");
    let bj = startGame("blackjack", seats.slice(0, count), [animal]);
    while (!bj.results) {
      bj.reveal_until = undefined; // Advance the server reveal clock between test actions.
      const player = bj.players.find(p => p.status === "playing")!;
      const before = bj.step;
      bj = playGame(bj, seats.slice(0, count), player.seat, botAction(bj, player.seat), () => 99);
      if (!bj.results) assert.throws(() => playGame(bj, seats.slice(0, count), player.seat, { action: "hit", step: before }), /earlier/);
    }
    for (const result of bj.results) assert.equal(result.coins, result.outcome === "win" ? 300 : result.outcome === "draw" ? 100 : 0);
    assert.equal(projectGame(bj, 0).revealing, true);
    assert.throws(() => playGame(bj, seats.slice(0, count), 0, { action: "hit", step: bj.step }), /finished/);
  }
}
assert.equal(animal.power, 0);
// Persisted pacing applies to humans and bots. Player hits resolve quickly;
// dealer cards reveal individually, followed by a three-second final review.
const realNow = Date.now;
try {
  let now = 1_800_000_000_000;
  Date.now = () => now;
  assert.equal(BLACKJACK_CARD_REVEAL_MS, 500, "players can act again after a short card reveal");
  assert.equal(BLACKJACK_FINAL_REVEAL_MS, 3000, "the final dealer hand stays visible for three seconds");
  let fastHit = startGame("blackjack", seats.slice(0, 2), [animal]);
  fastHit.results = undefined;
  fastHit.reveal_until = undefined;
  fastHit.players.forEach(player => { player.status = "playing"; player.hand = [card(2), card(2)]; });
  fastHit.dealer = [card(10), card(7)];
  fastHit.deck = [card(2), card(2)];
  fastHit = playGame(fastHit, seats, 0, { action: "hit", step: fastHit.step });
  assert.equal(Date.parse(fastHit.reveal_until!) - now, 500);
  assert.throws(() => playGame(fastHit, seats, 0, { action: "hit", step: fastHit.step }), /card reveal/);
  now += BLACKJACK_CARD_REVEAL_MS - 1;
  assert.throws(() => playGame(fastHit, seats, 0, { action: "hit", step: fastHit.step }), /card reveal/);
  now += 1;
  fastHit = playGame(fastHit, seats, 0, { action: "hit", step: fastHit.step });
  assert.equal(fastHit.players[0]!.hand.length, 4, "the next hit is accepted as soon as the 500 ms reveal ends");
  let war = startGame("war", seats.slice(0, 2), [animal]);
  war = playGame(war, seats, 0, { action: "flip", step: war.step });
  war = playGame(war, seats, 1, { action: "flip", step: war.step });
  assert.equal(Date.parse(war.reveal_until!) - now, 5000);
  assert.equal(projectGame(war, 0).reveal_active, true);
  if (!war.results) assert.throws(() => playGame(war, seats, 0, { action: "flip", step: war.step }), /reveal/);
  now += 5000;
  assert.equal(projectGame(war, 0).reveal_active, false);
  let bj = startGame("blackjack", seats.slice(0, 2), [animal]);
  bj.results = undefined; bj.reveal_until = undefined;
  bj.players.forEach(p => { p.status = "playing"; p.hand = [card(10), card(7)]; });
  bj.dealer = [card(2), card(2)]; bj.deck = [card(2), card(2), card(2), card(2), card(2), card(10)];
  bj = playGame(bj, seats, 0, { action: "stand", step: bj.step });
  assert.equal(Date.parse(bj.reveal_until!) - now, BLACKJACK_CARD_REVEAL_MS);
  assert.throws(() => playGame(bj, seats, 1, { action: "stand", step: bj.step }), /reveal/);
  assert.equal(projectGame(bj, 0).dealer.length, 1);
  now += BLACKJACK_CARD_REVEAL_MS;
  bj = playGame(bj, seats, 1, { action: "stand", step: bj.step });
  const settled = JSON.parse(JSON.stringify(bj)) as typeof bj;
  const firstDealerRevealAt = Date.parse(settled.dealer_reveal_at!);
  assert.equal(settled.dealer.length, 8, "the dealer draws through six hits before busting");
  assert.equal(Date.parse(settled.reveal_until!), firstDealerRevealAt + (settled.dealer.length - 2) * BLACKJACK_DEALER_CARD_REVEAL_MS + BLACKJACK_FINAL_REVEAL_MS,
    "the final review lasts three seconds after the last dealer card");
  assert.equal(projectGame(settled, 0).dealer.length, 1);
  assert.equal(Date.parse(projectGame(settled, 0).dealer_next_reveal_at!) - now, BLACKJACK_DEALER_CARD_REVEAL_MS);
  assert.equal(projectGame(settled, 0).results, undefined);
  for (let visibleCards = 2; visibleCards <= settled.dealer.length; visibleCards++) {
    now = firstDealerRevealAt + (visibleCards - 2) * BLACKJACK_DEALER_CARD_REVEAL_MS;
    const projected = projectGame(settled, 0);
    assert.equal(projected.dealer.length, visibleCards, `dealer card ${visibleCards} is revealed on its own one-second beat`);
    if (visibleCards < settled.dealer.length) {
      assert.equal(projected.results_pending, true);
      assert.equal(projected.results, undefined);
    } else {
      assert.equal(projected.dealer_total, 24);
      assert.equal(projected.dealer_next_reveal_at, undefined);
      assert.equal(projected.results_pending, true, "the busted dealer hand remains in final review");
      assert.equal(projected.results, undefined);
      now = Date.parse(settled.reveal_until!);
      const reviewed = projectGame(settled, 0);
      assert.equal(reviewed.results_pending, false);
      assert.deepEqual(reviewed.results, settled.results);
   }
  }
  let standingDealer = startGame("blackjack", seats.slice(0, 2), [animal]);
  standingDealer.results = undefined;
  standingDealer.reveal_until = undefined;
  standingDealer.players.forEach(player => { player.status = "playing"; player.hand = [card(10), card(7)]; });
  standingDealer.dealer = [card(10), card(7)];
  standingDealer.deck = [];
  standingDealer = playGame(standingDealer, seats, 0, { action: "stand", step: standingDealer.step });
  now += BLACKJACK_CARD_REVEAL_MS;
  standingDealer = playGame(standingDealer, seats, 1, { action: "stand", step: standingDealer.step });
  const standingRevealAt = Date.parse(standingDealer.dealer_reveal_at!);
  assert.equal(Date.parse(standingDealer.reveal_until!), standingRevealAt + BLACKJACK_FINAL_REVEAL_MS);
  now = standingRevealAt;
  const standingReview = projectGame(standingDealer, 0);
  assert.equal(standingReview.dealer_total, 17);
  assert.equal(standingReview.results_pending, true, "a standing dealer hand also receives the final review");
  now = Date.parse(standingDealer.reveal_until!);
  const standingResults = projectGame(standingDealer, 0);
  assert.equal(standingResults.results_pending, false);
  assert.deepEqual(standingResults.results, standingDealer.results);
  let finalWar = startGame("war", seats.slice(0, 2), [animal]);
  finalWar.players[0]!.hand = [card(10)];
  finalWar.players[1]!.hand = [card(2)];
  finalWar = playGame(finalWar, seats, 0, { action: "flip", step: finalWar.step });
  finalWar = playGame(finalWar, seats, 1, { action: "flip", step: finalWar.step });
  assert.equal(projectGame(finalWar, 0).results_pending, true);
  assert.equal(projectGame(finalWar, 0).war_reveal.length, 2);
  now += 5000;
  assert.deepEqual(projectGame(finalWar, 0).results, finalWar.results);
} finally { Date.now = realNow; }
const connectFourSeats = seats.slice(0, 2);
const easyConnectFour = startGame("connect_four", connectFourSeats, [animal], { connect_four_difficulty: "easy" });
assert.equal(easyConnectFour.connect_four_difficulty, "easy");
const easyBotMove = botAction(easyConnectFour, connectFourSeats[1]!.seat).column;
assert.equal(botAction(easyConnectFour, connectFourSeats[1]!.seat).column, easyBotMove, "easy bot choices are deterministic for offline replay");
assert.ok(easyConnectFour.connect_four!.cells.every((cell) => cell === 0), "Connect Four starts with a clear board");
const normalConnectFour = startGame("connect_four", connectFourSeats, [animal]);
assert.equal(normalConnectFour.connect_four_difficulty, "normal", "existing rooms default to Normal");
assert.deepEqual(normalConnectFour.connect_four?.move_history, [], "Connect Four starts with an empty move review");
const firstConnectFourMove = playGame(structuredClone(normalConnectFour), connectFourSeats, connectFourSeats[0]!.seat, {
  action: "drop", column: 2, step: normalConnectFour.step,
});
assert.deepEqual(firstConnectFourMove.connect_four?.move_history, [
  { seat: connectFourSeats[0]!.seat, piece: 1, column: 2, row: 0 },
], "Connect Four records move order and board coordinates for review");
const normalOpeningColumns = Array.from({ length: 32 }, (_, seed) => {
  const state = structuredClone(normalConnectFour);
  state.connect_four!.bot_seed = seed;
  return botAction(state, connectFourSeats[1]!.seat).column;
});
assert.ok(new Set(normalOpeningColumns).size >= 4, "normal bot openings vary across match seeds");
assert.ok(normalOpeningColumns.some((column) => column !== 3), "normal bot sometimes skips the center opening");
assert.equal(botAction(normalConnectFour, connectFourSeats[1]!.seat).column,
  botAction(normalConnectFour, connectFourSeats[1]!.seat).column, "normal bot choices stay deterministic for offline replay");
const secondPlayerConnectFour = startGame("connect_four", connectFourSeats, [animal], { connect_four_player_first: false });
assert.equal(secondPlayerConnectFour.current_seat, connectFourSeats[1]!.seat, "choosing second gives the first move to the opponent");
assert.equal(secondPlayerConnectFour.connect_four!.red_seat, connectFourSeats[1]!.seat, "the first player is assigned Red");
assert.equal(secondPlayerConnectFour.connect_four!.yellow_seat, connectFourSeats[0]!.seat, "the selected player is assigned Yellow");
for (const state of [normalConnectFour, startGame("connect_four", connectFourSeats, [animal], { connect_four_difficulty: "hard" })]) {
  state.connect_four!.cells[0] = 2;
  state.connect_four!.cells[1] = 2;
  state.connect_four!.cells[2] = 2;
  assert.equal(botAction(state, connectFourSeats[1]!.seat).column, 3, `${state.connect_four_difficulty} bot takes an immediate win`);
}
const hardConnectFour = startGame("connect_four", connectFourSeats, [animal], { connect_four_difficulty: "hard" });
hardConnectFour.connect_four!.cells[0] = 1;
hardConnectFour.connect_four!.cells[1] = 1;
hardConnectFour.connect_four!.cells[2] = 1;
assert.equal(botAction(hardConnectFour, connectFourSeats[1]!.seat).column, 3, "hard bot blocks an immediate opponent win");
assert.equal(botAction(hardConnectFour, connectFourSeats[1]!.seat).column,
  botAction(hardConnectFour, connectFourSeats[1]!.seat).column, "hard bot choices stay deterministic for offline replay");
assert.deepEqual(CONNECT_FOUR_REWARDS.easy, { win: { xp: 50, coins: 25 }, draw: { xp: 25, coins: 12 }, loss: { xp: 25, coins: 5 } });
assert.deepEqual(CONNECT_FOUR_REWARDS.normal, { win: { xp: 100, coins: 50 }, draw: { xp: 50, coins: 25 }, loss: { xp: 25, coins: 5 } });
assert.deepEqual(CONNECT_FOUR_REWARDS.hard, { win: { xp: 800, coins: 400 }, draw: { xp: 400, coins: 200 }, loss: { xp: 50, coins: 10 } });
  console.log("PASS reveal pacing: War5s; Blackjack 500 ms player actions, one-second dealer reveals, three-second final review, and serialized restoration.");
console.log("PASS minigame engines: War conservation/ties/discards/200-round finish; YouKnow 108-card decks/legal bots/private hands; Blackjack aces/stale actions/legacy 3x and current 2x returns/pushes; original Power unchanged.");
console.log("PASS Connect Four difficulty: replay-safe variety, Normal/Hard tactics and Checkers-matched rewards.");
