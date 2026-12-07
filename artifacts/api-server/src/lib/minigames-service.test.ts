import assert from "node:assert/strict";
import { test } from "node:test";
import { GameError, isAutomaticActionSeat, miniPlay, miniPlayInputFromPayload, shouldDriveMini, teammateHandFor, teammateHandSnapshot, type RoomData } from "./minigames-service";
import { findOnlyOfflineHumanSeat, replayMiniOfflineTranscript } from "./minigames-offline";
import { botAction, playGame, startGame, type Seat } from "@workspace/game-engines";

const card = (id: string) => ({
  id,
  name: `Card ${id}`,
  element: "Air",
  shared_image_path: null,
  art_seed: 1,
  rank: 1,
  label: "Common",
});

function teamRoom(overrides: Partial<RoomData["room"]> = {}): RoomData {
  return {
    room: {
      id: "room-id",
      game: "youknow",
      host_id: "player-a",
      code: "ABCD",
      invite_token: "invite",
      capacity: 4,
      status: "active",
      state: {
        game: "youknow",
        step: 1,
        current_seat: 0,
        deadline: new Date(60_000).toISOString(),
        players: [
          { seat: 0, name: "A", is_bot: false, hand: [card("own")], flipped: false, status: "playing" },
          { seat: 1, name: "B", is_bot: false, hand: [card("opponent")], flipped: false, status: "playing" },
          { seat: 2, name: "C", is_bot: false, hand: [card("mate")], flipped: false, status: "playing" },
          { seat: 3, name: "D", is_bot: false, hand: [card("other-opponent")], flipped: false, status: "playing" },
        ],
        deck: [],
        discard: [],
        active_color: "red",
        direction: 1,
        drawn_id: null,
        war_reveal: [],
        war_pot: 0,
        dealer: [],
        message: "",
        mode: "teams",
      },
      version: 1,
      created_at: new Date(0).toISOString(),
      mode: "teams",
      reward_version: 1,
      ...overrides,
    },
    seats: [
      { seat: 0, user_id: "player-a", username: "A", is_bot: false, team: 0, bet: 0, ready: true, last_seen_at: new Date(0).toISOString() },
      { seat: 1, user_id: "player-b", username: "B", is_bot: false, team: 1, bet: 0, ready: true, last_seen_at: new Date(0).toISOString() },
      { seat: 2, user_id: "player-c", username: "C", is_bot: false, team: 0, bet: 0, ready: true, last_seen_at: new Date(0).toISOString() },
      { seat: 3, user_id: "player-d", username: "D", is_bot: false, team: 1, bet: 0, ready: true, last_seen_at: new Date(0).toISOString() },
    ],
  };
}

function blackjackRoom(now: number, revealDelayMs: number): RoomData {
  const room = teamRoom();
  room.room.game = "blackjack";
  room.room.mode = "solo";
  room.room.state!.game = "blackjack";
  room.room.state!.mode = "solo";
  room.room.state!.deadline = new Date(now + 30_000).toISOString();
  room.room.state!.reveal_until = new Date(now + revealDelayMs).toISOString();
  room.room.state!.players = room.room.state!.players.map((player) => ({
    ...player,
    is_bot: player.seat > 0,
    status: "playing",
  }));
  room.seats = room.seats.map((seat) => ({
    ...seat,
    user_id: seat.seat === 0 ? "player-a" : null,
    is_bot: seat.seat > 0,
    last_seen_at: new Date(now).toISOString(),
  }));
  return room;
}

function soloYouKnowBotRoom(now: number): RoomData {
  const room = teamRoom({ mode: "solo" });
  room.room.state!.mode = "solo";
  room.room.state!.current_seat = 0;
  room.room.state!.deadline = new Date(now - 1).toISOString();
  room.room.state!.turn_seconds = 10;
  room.room.state!.players = room.room.state!.players.slice(0, 2).map((player, index) => ({
    ...player,
    is_bot: index === 1,
  }));
  room.seats = room.seats.slice(0, 2).map((seat, index) => ({
    ...seat,
    user_id: index === 0 ? "player-a" : null,
    is_bot: index === 1,
    control_bot: index === 0,
    last_seen_at: new Date(index === 0 ? now - 60_000 : now).toISOString(),
  }));
  return room;
}

test("automatic Connect Four moves only select the active seat", () => {
  const state = { game: "connect_four" as const, current_seat: 1 };
  const activePlayer = { flipped: false, status: "playing" as const };
  assert.equal(isAutomaticActionSeat(state, 0, activePlayer), false);
  assert.equal(isAutomaticActionSeat(state, 1, activePlayer), true);
});

test("live Connect Four play requests preserve the selected column", () => {
  const seats: Seat[] = [
    { seat: 0, user_id: "player-a", username: "A", is_bot: false, ready: true, bet: 0 },
    { seat: 1, user_id: "player-b", username: "B", is_bot: false, ready: true, bet: 0 },
  ];
  const initial = startGame("connect_four", seats, [
    { name: "Test animal", element: "Earth", shared_image_path: null, art_seed: 1 },
  ]);
  const input = miniPlayInputFromPayload({ action: "drop", step: initial.step, column: 4 });
  const moved = playGame(initial, seats, 0, input);

  assert.equal(moved.connect_four?.move_history?.[0]?.column, 4);
  assert.equal(moved.connect_four?.cells.filter((cell) => cell !== 0).length, 1);
});

test("offline Connect Four replay checks bot columns and settles the prepared move sequence", () => {
  const seats: Seat[] = [
    { seat: 0, user_id: "player-a", username: "A", is_bot: false, ready: true, bet: 0 },
    { seat: 1, user_id: null, username: "Bot", is_bot: true, ready: true, bet: 0 },
  ];
  const animals = [{ name: "Test animal", element: "Earth", shared_image_path: null, art_seed: 1 }];
  const initial = startGame("connect_four", seats, animals);
  const playerMove = { seat: 0, step: initial.step, action: "drop", column: 3 };
  const afterPlayer = playGame(initial, seats, 0, playerMove);
  const botMove = { ...botAction(afterPlayer, 1, () => 100), seat: 1 };
  const expected = playGame(afterPlayer, seats, 1, botMove);
  const wrongBotMove = { ...botMove, column: ((botMove.column ?? 0) + 1) % 7 };

  const replayed = replayMiniOfflineTranscript(initial, seats, 0, [playerMove, botMove]);
  assert.deepEqual(replayed.connect_four, expected.connect_four);
  assert.equal(replayed.step, expected.step);
  assert.equal(replayed.connect_four?.cells.filter((cell) => cell !== 0).length, 2);

  assert.throws(
    () => replayMiniOfflineTranscript(initial, seats, 0, [playerMove, wrongBotMove]),
    (error: unknown) => error instanceof GameError && error.message.includes("bot moves"),
  );
});

test("offline YouKnow accepts legal +4 plays and rejects a same-color +4", () => {
  const offlineSeats: Seat[] = [
    { seat: 0, user_id: "offline-player", username: "Player", is_bot: false, bet: 0, ready: true },
    { seat: 1, user_id: null, username: "Bot", is_bot: true, bet: 0, ready: true },
  ];
  const state = startGame("youknow", offlineSeats, [
    { name: "Test animal", element: "Earth", shared_image_path: null, art_seed: 1 },
  ]);
  const four = { ...card("offline-four"), color: "wild", value: "draw4", label: "+4" };
  const blue = { ...card("offline-blue"), color: "blue", value: "2", label: "2" };
  const red = { ...card("offline-red"), color: "red", value: "5", label: "5" };
  state.current_seat = 0;
  state.active_color = "red";
  state.discard = [{ ...card("offline-top"), color: "red", value: "7", label: "7" }];
  state.players[0]!.hand = [four, blue];
  state.players[1]!.hand = [red];
  const action = { seat: 0, step: state.step, action: "play", card_id: four.id, color: "blue" };

  const played = replayMiniOfflineTranscript(state, offlineSeats, 0, [action]);
  assert.equal(played.discard.at(-1)?.id, four.id);
  assert.equal(played.active_color, "blue", "the chosen wild color survives offline replay");
  assert.equal(played.players[1]!.hand.length, 5);

  const illegal = structuredClone(state);
  illegal.players[0]!.hand = [four, red, blue];
  assert.throws(
    () => replayMiniOfflineTranscript(illegal, offlineSeats, 0, [action]),
    (error: unknown) => error instanceof GameError && /no card matching the current color/i.test(error.message),
  );
});

test("online YouKnow accepts legal +4 and an idempotent multiplayer retry commits it once", async () => {
  const previousFetch = globalThis.fetch;
  const previousUrl = process.env.VITE_SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.VITE_SUPABASE_URL = "http://minigame.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "local-test-key";
  const now = new Date().toISOString();
  const liveSeats: RoomData["seats"] = [
    { seat: 0, user_id: "player-a", username: "A", is_bot: false, team: null, bet: 0, ready: true, last_seen_at: now },
    { seat: 1, user_id: "player-b", username: "B", is_bot: false, team: null, bet: 0, ready: true, last_seen_at: now },
  ];
  const initial = startGame("youknow", liveSeats, [
    { name: "Test animal", element: "Earth", shared_image_path: null, art_seed: 1 },
  ]);
  const four = { ...card("online-four"), color: "wild", value: "draw4", label: "+4" };
  const blue = { ...card("online-blue"), color: "blue", value: "2", label: "2" };
  const green = { ...card("online-green"), color: "green", value: "3", label: "3" };
  const red = { ...card("online-red"), color: "red", value: "5", label: "5" };
  initial.current_seat = 0;
  initial.active_color = "red";
  initial.discard = [{ ...card("online-top"), color: "red", value: "7", label: "7" }];
  initial.players[0]!.hand = [four, blue, green];
  initial.players[1]!.hand = [red];
  let room: RoomData = {
    room: {
      id: "room-id", game: "youknow", host_id: "player-a", code: "ABCD", invite_token: "invite",
      capacity: 2, status: "active", state: initial, version: 1, created_at: now,
      mode: "solo", reward_version: 5,
    },
    seats: liveSeats,
  };
  const applied = new Set<string>();
  let commits = 0;
  globalThis.fetch = async (input, init) => {
    const action = new URL(String(input)).pathname.split("/").at(-1);
    const payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    const json = (value: unknown) => new Response(JSON.stringify(value), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
    if (action === "bf_mini_offline_is_locked") return json(false);
    if (action === "bf_mini_load") {
      const result = structuredClone(room);
      if (typeof payload.p_request === "string" && applied.has(payload.p_request)) result.already_applied = true;
      return json(result);
    }
    if (action === "bf_mini_commit") {
      commits++;
      const request = String(payload.p_request ?? "");
      if (!request || applied.has(request)) return json(false);
      room.room.state = payload.p_state as typeof initial;
      room.room.version++;
      applied.add(request);
      return json(true);
    }
    if (action === "bf_player_avatar_profiles") return json([]);
    throw new Error(`Unexpected mock RPC: ${String(action)}`);
  };
  try {
    const requestId = "retryable-plus-four-request";
    const input = miniPlayInputFromPayload({
      action: "play", step: initial.step, card_id: four.id, color: "blue", call_one: false,
    });
    const first = await miniPlay("room-id", "player-a", requestId, input);
    assert.equal(first.state?.discard?.at(-1)?.id, four.id);
    assert.equal(first.state?.active_color, "blue", "the chosen wild color survives online play");
    assert.equal(room.room.state?.players[1]!.hand.length, 5);

    const retry = await miniPlay("room-id", "player-a", requestId, input);
    assert.equal(retry.state?.discard?.at(-1)?.id, four.id);
    assert.equal(commits, 1, "a retried multiplayer request must not replay +4 or draw four cards twice");

    room.room.state = structuredClone(initial);
    room.room.state.players[0]!.hand = [four, red, blue];
    const illegalInput = miniPlayInputFromPayload({
      action: "play", step: initial.step, card_id: four.id, color: "blue",
    });
    await assert.rejects(
      miniPlay("room-id", "player-a", "illegal-plus-four-request", illegalInput),
      (error: unknown) => error instanceof GameError && /no card matching the current color/i.test(error.message),
    );
    assert.equal(commits, 1, "an illegal +4 is rejected before the online room is committed");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }
});

test("offline Connect Four ignores unassigned seats but still rejects another human", () => {
  const ownSeat = { seat: 0, user_id: "player-a", is_bot: false };
  const unassignedSeat = { seat: 1, user_id: null, is_bot: false };
  assert.equal(
    findOnlyOfflineHumanSeat([ownSeat, unassignedSeat], "player-a")?.seat,
    ownSeat.seat,
    "an unassigned seat is not evidence of a second human",
  );
  assert.equal(
    findOnlyOfflineHumanSeat([
      ownSeat,
      { seat: 1, user_id: "player-b", is_bot: false },
    ], "player-a"),
    null,
    "a real second human must remain blocked from offline settlement",
  );
});

test("Blackjack state polling resumes bot turns after the card-review hold expires", () => {
  const now = 1_800_000_000_000;
  const room = blackjackRoom(now, 3_000);
  assert.equal(shouldDriveMini(room, now), false, "do not advance during the card-review hold");
  assert.equal(shouldDriveMini(room, now + 3_000), true, "polling after the hold must resume waiting bot seats");

  for (const player of room.room.state!.players) {
    if (player.is_bot) player.status = "stand";
  }
  assert.equal(shouldDriveMini(room, now + 3_000), false, "do not drive the room when no bot has an action");
});

test("solo YouKnow versus bots has no timeout or disconnect takeover, while bot turns still advance", () => {
  const now = 1_800_000_000_000;
  const room = soloYouKnowBotRoom(now);
  assert.equal(shouldDriveMini(room, now), false, "an expired or inactive solo human turn stays available");

  const matchExpired = soloYouKnowBotRoom(now);
  matchExpired.room.state!.match_timer_enabled = true;
  matchExpired.room.state!.match_deadline = new Date(now - 1).toISOString();
  matchExpired.room.state!.reveal_until = new Date(now + 30_000).toISOString();
  assert.equal(shouldDriveMini(matchExpired, now), true, "the four-minute match deadline is enforced even during card review");

  room.room.state!.current_seat = 1;
  assert.equal(shouldDriveMini(room, now), true, "bot turns still advance automatically");

  const humanMatch = teamRoom();
  humanMatch.room.state!.deadline = new Date(now - 1).toISOString();
  assert.equal(shouldDriveMini(humanMatch, now), true, "rooms with multiple original humans keep their turn timer");
});

test("YouKnow team hand lookup returns only the requesting player's same-team partner", () => {
  const room = teamRoom();
  assert.deepEqual(teammateHandFor(room, "player-a"), {
    seat: 2,
    cards: [card("mate")],
  });
  assert.deepEqual(teammateHandFor(room, "player-b"), {
    seat: 3,
    cards: [card("other-opponent")],
  });
});

test("YouKnow live state snapshots include the teammate hand from the same room version", () => {
  const room = teamRoom();
  const handSnapshot = teammateHandSnapshot(room, "player-a");
  const teammate = room.room.state!.players.find(player => player.seat === handSnapshot?.seat)!;
  assert.equal(room.room.version, 1);
  assert.equal(handSnapshot?.cards.length, teammate.hand.length);
  assert.deepEqual(handSnapshot?.cards, teammate.hand);

  room.room.version = 2;
  teammate.hand = [];
  assert.deepEqual(teammateHandSnapshot(room, "player-a")?.cards, []);
  room.room.status = "completed";
  assert.equal(teammateHandSnapshot(room, "player-a"), undefined);
});

test("YouKnow team hand lookup rejects spectators and non-team games", () => {
  assert.throws(
    () => teammateHandFor(teamRoom(), "spectator"),
    (error: unknown) => error instanceof GameError && error.status === 403,
  );
  assert.throws(
    () => teammateHandFor(teamRoom({ mode: "solo" }), "player-a"),
    (error: unknown) => error instanceof GameError && error.status === 400,
  );
});

test("YouKnow team hand lookup rejects a forfeited player", () => {
  const room = teamRoom();
  room.seats[0]!.forfeited = true;
  assert.throws(
    () => teammateHandFor(room, "player-a"),
    (error: unknown) => error instanceof GameError && error.status === 403,
  );
});

test("YouKnow team hand lookup is limited to active matches with a seated teammate", () => {
  assert.throws(
    () => teammateHandFor(teamRoom({ status: "waiting" }), "player-a"),
    (error: unknown) => error instanceof GameError && error.status === 400,
  );

  const noMate = teamRoom();
  noMate.seats = noMate.seats.filter((seat) => seat.seat !== 2);
  assert.throws(
    () => teammateHandFor(noMate, "player-a"),
    (error: unknown) => error instanceof GameError && error.status === 404,
  );
});
