import { botAction, capYouKnowTurnTime, finishYouKnowAtMatchDeadline, holdYouKnowMove, playGame, projectGame, startGame, type Game, type MiniState, type Seat } from "./minigames-engine";
import { logger } from "./logger";
import { miniAvatarUrl } from "./minigame-avatars";
import type { YouKnowMode } from "./youknow-rules";
import type { ConnectFourDifficulty } from "@workspace/game-engines";
import {
  BOARD_MOVE_TIMEOUT_MS, boardResignationDue, forfeitBoardRoom, initializeBoardRoom, playBoardRoom, type BoardMove,
} from "./minigame-board-engine";

export type RoomData = {
  room: { id: string; game: Game; host_id: string; code: string; invite_token: string; capacity: number; status: string; state: MiniState | null; version: number; created_at: string; mode: YouKnowMode; reward_version: number; connect_four_difficulty?: ConnectFourDifficulty; connect_four_player_first?: boolean; youknow_match_timer_enabled?: boolean };
  seats: (Seat & { team?: number | null; last_seen_at: string; avatar_path?: string | null; avatar_border?: string | null; avatar_hat?: string | null })[];
  already_applied?: boolean;
  xp_rewards?: { seat: number; xp: number; level_before: number; level_after: number }[];
  team_switch_request?: { id: string; requester_id: string; requester_name: string; displaced_id: string; displaced_name: string; target_team: 0 | 1; expires_at: string } | null;
};
export type MiniTeammateHand = { seat: number; cards: MiniState["players"][number]["hand"] };
export class GameError extends Error {
  constructor(
    message: string,
    public status = 400,
    public diagnostic?: { rpc: string; code?: string; message?: string },
  ) { super(message); }
}
export async function miniRpc<T>(name: string, payload: object = {}, authorization?: string): Promise<T> {
  const url = process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new GameError("Minigames are not configured yet", 503);
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST", headers: { apikey: key, Authorization: authorization || `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { code?: string; message?: string };
    throw new GameError(
      error.code === "P0001" ? error.message || "Action rejected" : "The game service could not process this action",
      response.status >= 500 ? 503 : 400,
      {
        rpc: name,
        code: error.code,
        // Internal diagnostics only: never include this detail in the client response.
        ...(error.code !== "P0001" && error.message ? { message: error.message.slice(0, 240) } : {}),
      },
    );
  }
  // PostgREST returns 204 for a successful void SQL function.
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
export async function miniUser(authorization: string): Promise<string> {
  if (!/^Bearer \S+$/i.test(authorization)) throw new GameError("Sign in first", 401);
  const url = process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new GameError("Minigames are not configured yet", 503);
  const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: authorization }, signal: AbortSignal.timeout(10_000) });
  if (response.status === 401) throw new GameError("Sign in again to play", 401, { rpc: "auth.user", code: "401" });
  if (!response.ok) {
    throw new GameError("The sign-in service is temporarily unavailable. Please try again.", 503, {
      rpc: "auth.user",
      code: String(response.status),
    });
  }
  const user = await response.json() as { id?: string };
  if (!user.id) throw new GameError("Sign in again to play", 401, { rpc: "auth.user", code: "missing_user_id" });
  return user.id;
}
export const loadMini = (room: string, uid?: string, request?: string) => miniRpc<RoomData>("bf_mini_load", { p_room: room, p_uid: uid || null, p_request: request || null });
let offlineLeaseRpcUnavailable = false;
async function miniOfflineLocked(id: string) {
  if (offlineLeaseRpcUnavailable) return false;
  try { return await miniRpc<boolean>("bf_mini_offline_is_locked", { p_room: id }); }
  catch (error) {
    // Keep ordinary online minigames working while the migration that enables
    // offline room leases is awaiting approval/application.
    if (error instanceof GameError && error.status === 404) {
      offlineLeaseRpcUnavailable = true;
      logger.warn("Offline minigame sessions are disabled until migration 172 is applied.");
      return false;
    }
    throw error;
  }
}
const needsYouKnowTimerCap = (room: RoomData) =>
  room.room.game === "youknow" && room.room.status === "active" &&
  (room.room.state?.turn_seconds == null || room.room.state.turn_seconds > 10);
const commitMini = (room: RoomData, state: MiniState, uid?: string, request?: string) =>
  miniRpc<boolean>("bf_mini_commit", { p_room: room.room.id, p_version: room.room.version, p_state: state, p_uid: uid || null, p_request: request || null });
export function isAutomaticActionSeat(
  state: Pick<MiniState, "game" | "current_seat">,
  seat: number,
  player: Pick<MiniState["players"][number], "flipped" | "status">,
) {
  if (state.game === "chess" || state.game === "checkers") return false;
  if (state.game === "war") return !player.flipped;
  if (state.game === "youknow" || state.game === "connect_four") return state.current_seat === seat;
  return player.status === "playing";
}
export function shouldDriveMini(room: RoomData, now = Date.now()) {
  if (room.room.status === "preparing" || needsYouKnowTimerCap(room)) return true;
  const state = room.room.state;
  if (room.room.status !== "active" || !state || state.results) return false;
  if (state.game === "youknow" && state.match_timer_enabled !== false
    && state.match_deadline && Date.parse(state.match_deadline) <= now) return true;
  if (state.game === "chess" || state.game === "checkers") {
    const deadlineAt = Date.parse(state.deadline);
    return boardResignationDue(state, room.seats, now) !== null
      || !Number.isFinite(deadlineAt)
      || deadlineAt - now > BOARD_MOVE_TIMEOUT_MS + 5_000;
  }
  if (state.reveal_until && Date.parse(state.reveal_until) > now) return false;
  const untimedSoloBlackjack = state.game === "blackjack"
    && state.players.filter((player) => !player.is_bot).length <= 1;
  const untimedSoloYouKnow = state.game === "youknow"
    && room.seats.filter((seat) => seat.user_id != null).length <= 1;
  const untimedSolo = untimedSoloBlackjack || untimedSoloYouKnow;
  const expired = !untimedSolo && Date.parse(state.deadline) <= now;
  return room.seats.some((seat) => {
    const player = state.players.find((candidate) => candidate.seat === seat.seat);
    if (!player) return false;
    const automatic = seat.is_bot || (untimedSolo
      ? !!seat.forfeited
      : seat.control_bot || now - Date.parse(seat.last_seen_at) > 45_000 || expired);
    return automatic && isAutomaticActionSeat(state, seat.seat, player);
  });
}
type AvatarStyleRow = { user_id: string; avatar_border: string | null; avatar_hat: string | null };
const avatarStyleCache = new Map<string, { value: AvatarStyleRow; until: number }>();
async function miniAvatarStyles(userIds: (string | null)[]) {
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  const missing = ids.filter((id) => (avatarStyleCache.get(id)?.until ?? 0) <= Date.now());
  if (missing.length) {
    const rows = await miniRpc<AvatarStyleRow[]>("bf_player_avatar_profiles", { p_user_ids: missing });
    const found = new Map(rows.map((row) => [row.user_id, row]));
    const until = Date.now() + 10_000;
    for (const id of missing) avatarStyleCache.set(id, { value: found.get(id) ?? { user_id: id, avatar_border: null, avatar_hat: null }, until });
  }
  return new Map(ids.map((id) => [id, avatarStyleCache.get(id)?.value]));
}
async function visible(room: RoomData, uid: string) {
  const { state, ...meta } = room.room;
  const self = room.seats.find(s => s.user_id === uid)?.seat ?? null;
  const projected = state ? projectGame(state, self) : null;
  const avatarStyles = await miniAvatarStyles(room.seats.map((seat) => seat.user_id));
  const teammateHand = teammateHandSnapshot(room, uid);
  if (projected?.results) projected.results = projected.results.map(result => {
    const seat = room.seats.find(seat => seat.seat === result.seat);
    const reward = room.xp_rewards?.find(x => x.seat === result.seat);
    return { ...result, ...(state?.game !== "blackjack" ? { xp: reward?.xp ?? 0,
      level_before: reward?.level_before, level_after: reward?.level_after } : {}),
      ...(seat?.forfeited ? { coins: Math.min(0, result.coins), xp: 0 } : {}) };
  });
  return { room: meta, version: meta.version, self_seat: self,
    team_switch_request: room.team_switch_request ?? null,
    seats: await Promise.all(room.seats.map(async ({ last_seen_at, avatar_path, ...seat }) => ({
      ...seat, avatar_url: seat.is_bot ? null : await miniAvatarUrl(avatar_path, seat.user_id),
      avatar_border: seat.user_id ? avatarStyles.get(seat.user_id)?.avatar_border ?? null : null,
      avatar_hat: seat.user_id ? avatarStyles.get(seat.user_id)?.avatar_hat ?? null : null,
      connected: Date.now() - Date.parse(last_seen_at) < 45_000,
    }))),
    ...(teammateHand ? { teammate_hand: teammateHand } : {}),
    state: projected };
}
export async function driveMini(id: string) {
  if (await miniOfflineLocked(id)) return;
  for (let i = 0; i < 16; i++) {
    const data = await loadMini(id); const state = data.room.state;
    if (data.room.status === "waiting" && (data.room as { kind?: string }).kind === "quick") {
      if (await miniRpc<boolean>("bf_mini_quick_start", { p_room: id, p_force: false })) continue;
      break;
    }
    if (data.room.status === "preparing") {
      const animals = await miniRpc<Parameters<typeof startGame>[2]>("bf_mini_animals");
      let initial = startGame(data.room.game, data.seats, animals, {
        mode: data.room.mode, reward_version: data.room.reward_version,
        connect_four_difficulty: data.room.connect_four_difficulty ?? "normal",
        connect_four_player_first: data.room.connect_four_player_first ?? true,
        youknow_match_timer_enabled: data.room.game === "youknow" && data.room.youknow_match_timer_enabled !== false,
      });
      if (data.room.game === "chess" || data.room.game === "checkers") initial = initializeBoardRoom(initial);
      await commitMini(data, initial); continue;
    }
    if (data.room.status !== "active" || !state || state.results) break;
    if (state.game === "youknow" && state.match_timer_enabled !== false
      && state.match_deadline && Date.parse(state.match_deadline) <= Date.now()) {
      await commitMini(data, finishYouKnowAtMatchDeadline(state, data.seats));
      continue;
    }
    if (state.game === "chess" || state.game === "checkers") {
      const now = Date.now();
      const resignation = boardResignationDue(state, data.seats, now);
      if (resignation) {
        await commitMini(data, forfeitBoardRoom(state, resignation.seat, resignation.cause));
        continue;
      }
      const deadlineAt = Date.parse(state.deadline);
      if (!Number.isFinite(deadlineAt) || deadlineAt - now > BOARD_MOVE_TIMEOUT_MS + 5_000) {
        await commitMini(data, { ...state, deadline: new Date(now + BOARD_MOVE_TIMEOUT_MS).toISOString() });
        continue;
      }
      break;
    }
    if (capYouKnowTurnTime(state)) {
      await commitMini(data, state);
      continue;
    }
    if (state.reveal_until && Date.parse(state.reveal_until) > Date.now()) break;
    // A failed offline handoff must not turn a solo player's turn into a timed
    // online turn. Count original humans, including disconnected/forfeited seats.
    const untimedSoloBlackjack = state.game === "blackjack"
      && state.players.filter(player => !player.is_bot).length <= 1;
    const untimedSoloYouKnow = state.game === "youknow"
      && data.seats.filter(seat => seat.user_id != null).length <= 1;
    const untimedSolo = untimedSoloBlackjack || untimedSoloYouKnow;
    const expired = !untimedSolo && Date.parse(state.deadline) <= Date.now();
    const seat = data.seats.find(s => {
      const p = state.players.find(p => p.seat === s.seat)!;
      const auto = s.is_bot || (untimedSolo
        ? !!s.forfeited
        : s.control_bot || Date.now() - Date.parse(s.last_seen_at) > 45_000 || expired);
      return auto && isAutomaticActionSeat(state, s.seat, p);
    });
    if (!seat) break;
    const action = expired && !seat.is_bot && state.game === "blackjack" ? { action: "stand", step: state.step } : botAction(state, seat.seat);
    const updated = playGame(state, data.seats, seat.seat, action);
    const timedOutHuman = expired && !seat.is_bot;
    const disconnectedHuman = !untimedSolo && !seat.is_bot && Date.now() - Date.parse(seat.last_seen_at) > 45_000;
    // Publish draws as well as plays separately, including automatic human moves.
    holdYouKnowMove(updated, action.action, seat.is_bot || !!seat.control_bot || timedOutHuman || disconnectedHuman);
    if (state.game === "youknow" && (timedOutHuman || disconnectedHuman)) {
      const outcome = action.action === "play" ? "the server played a legal card for them"
        : action.action === "draw" && updated.players.find(p => p.seat === seat.seat)?.last_action?.step === state.step
          ? "their automatic draw was unplayable, so the turn passed"
          : action.action === "draw" ? "the server drew a card and made the next legal decision"
            : "the server passed their turn";
      updated.message = timedOutHuman
        ? `${seat.username}'s turn timer expired; ${outcome}.`
        : `${seat.username} is disconnected; automatic play took their turn.`;
    } else if (disconnectedHuman) updated.message += ` ${seat.username}'s disconnected seat is under bot control.`;
    await commitMini(data, updated);
  }
}
export async function miniState(id: string, uid: string) {
  // Membership checked before advancing any room requested by a visitor.
  let room = await loadMini(id, uid);
  if (shouldDriveMini(room)) {
    await driveMini(id); room = await loadMini(id, uid);
  }
  return visible(room, uid);
}
export function teammateHandFor(room: RoomData, uid: string): MiniTeammateHand {
  if (room.room.game !== "youknow" || room.room.mode !== "teams" || room.room.status !== "active") {
    throw new GameError("Teammate hands are available only during an active team YouKnow game", 400);
  }
  const playerSeat = room.seats.find(seat => seat.user_id === uid);
  if (!playerSeat || playerSeat.forfeited || playerSeat.team == null) throw new GameError("Only an active team member can view a teammate hand", 403);
  const mateSeat = room.seats.find(seat => seat.seat !== playerSeat.seat && seat.team === playerSeat.team);
  if (!mateSeat) throw new GameError("No teammate is seated in this room", 404);
  const mate = room.room.state?.players.find(player => player.seat === mateSeat.seat);
  if (!mate) throw new GameError("The teammate hand is not available", 409);
  return { seat: mateSeat.seat, cards: [...mate.hand] };
}
export function teammateHandSnapshot(room: RoomData, uid: string): MiniTeammateHand | undefined {
  if (room.room.game !== "youknow" || room.room.mode !== "teams" || room.room.status !== "active") return undefined;
  const playerSeat = room.seats.find(seat => seat.user_id === uid);
  if (!playerSeat || playerSeat.forfeited || playerSeat.team == null) return undefined;
  const mateSeat = room.seats.find(seat => seat.seat !== playerSeat.seat && seat.team === playerSeat.team);
  const mate = mateSeat && room.room.state?.players.find(player => player.seat === mateSeat.seat);
  return mateSeat && mate ? { seat: mateSeat.seat, cards: [...mate.hand] } : undefined;
}
export async function miniStateWithTeammateHand(id: string, uid: string) {
  let room = await loadMini(id, uid);
  if (shouldDriveMini(room)) {
    await driveMini(id); room = await loadMini(id, uid);
  }
  return { ...await visible(room, uid), teammate_hand: teammateHandFor(room, uid) };
}
export function miniPlayInputFromPayload(payload: Record<string, unknown>): Parameters<typeof playGame>[3] {
  return {
    action: payload.action as Parameters<typeof playGame>[3]["action"],
    step: Number(payload.step),
    card_id: typeof payload.card_id === "string" ? payload.card_id : undefined,
    color: typeof payload.color === "string" ? payload.color : undefined,
    call_one: payload.call_one === true,
    ...(Number.isInteger(payload.column) ? { column: Number(payload.column) } : {}),
  };
}
export async function miniPlay(id: string, uid: string, request: string, input: Parameters<typeof playGame>[3]) {
  if (await miniOfflineLocked(id)) {
    throw new GameError("This solo game is saved on your device and will sync when it ends.");
  }
  for (let i = 0; i < 4; i++) {
    const room = await loadMini(id, uid, request);
    if (room.already_applied) return visible(room, uid);
    if (room.room.status !== "active" || !room.room.state) throw new GameError("This game is not active");
    const participant = room.seats.find(s => s.user_id === uid)!;
    if (participant.forfeited) throw new GameError("You left this game and can no longer play or claim its rewards");
    if (room.room.state.game === "youknow" && room.room.state.match_timer_enabled !== false
      && room.room.state.match_deadline && Date.parse(room.room.state.match_deadline) <= Date.now()) {
      const timedOut = finishYouKnowAtMatchDeadline(room.room.state, room.seats);
      if (await commitMini(room, timedOut, uid, request)) return visible(await loadMini(id, uid, request), uid);
      continue;
    }
    const seat = participant.seat;
    let updated: MiniState;
    try { updated = holdYouKnowMove(playGame(room.room.state, room.seats, seat, input), input.action); }
    catch (error) { throw new GameError(error instanceof Error ? error.message : "Illegal action", input.step !== room.room.state.step ? 409 : 400); }
    if (await commitMini(room, updated, uid, request)) {
      await driveMini(id); return visible(await loadMini(id, uid), uid);
    }
  }
  throw new GameError("The room changed. Reload and try again.", 409);
}

export async function miniBoardMove(id: string, uid: string, request: string, step: number, move: BoardMove) {
  if (await miniOfflineLocked(id)) {
    throw new GameError("This solo game is saved on your device and will sync when it ends.");
  }
  for (let i = 0; i < 4; i++) {
    let room = await loadMini(id, uid, request);
    if (room.already_applied) return visible(room, uid);
    if (room.room.status !== "active" || !room.room.state) throw new GameError("This game is not active");
    if (room.room.game !== "chess" && room.room.game !== "checkers") {
      throw new GameError("This room does not use a Chess or Checkers board.");
    }
    if (shouldDriveMini(room)) {
      await driveMini(id);
      room = await loadMini(id, uid, request);
      if (room.already_applied || room.room.status !== "active" || room.room.state?.results) return visible(room, uid);
      if (!room.room.state || shouldDriveMini(room)) throw new GameError("The turn ended before that move arrived. Reload the board.", 409);
    }
    const participant = room.seats.find(seat => seat.user_id === uid && !seat.forfeited);
    if (!participant) throw new GameError("Join this game to make a move");
    let updated: MiniState;
    try {
      updated = playBoardRoom(room.room.state, participant.seat, move);
      if (updated.step !== step + 1) throw new GameError("The board changed. Reload and try again.", 409);
    } catch (error) {
      if (error instanceof GameError) throw error;
      throw new GameError(error instanceof Error ? error.message : "Illegal move", 400);
    }
    if (await commitMini(room, updated, uid, request)) {
      await driveMini(id);
      return visible(await loadMini(id, uid), uid);
    }
  }
  throw new GameError("The room changed. Reload and try again.", 409);
}
export function startMinigameWorker() {
  let stopped = false; let timer: ReturnType<typeof setTimeout> | undefined;
  let lastQueueWarning = 0;
  let failures = 0;
  const lastRoomWarning = new Map<string, number>();
  const errorDetails = (error: unknown) => error instanceof GameError
    ? { error: error.message, status: error.status, ...error.diagnostic }
    : { error: error instanceof Error ? error.message.slice(0, 240) : String(error).slice(0, 240) };
  const warnRoom = (id: string, error: unknown) => {
    const now = Date.now();
    if (now - (lastRoomWarning.get(id) ?? 0) < 60_000) return;
    lastRoomWarning.set(id, now);
    logger.warn({ roomId: id, ...errorDetails(error) }, "Minigame worker could not process a room.");
  };
  const warnQueue = (error: unknown) => {
    if (Date.now() - lastQueueWarning > 60_000) {
      lastQueueWarning = Date.now();
      logger.warn(errorDetails(error), "Minigame worker could not load its pending-room queue.");
    }
  };
  const tick = async () => {
    let delay = 1000;
    try {
      const pending = await miniRpc<string[]>("bf_mini_pending");
      let roomFailed = false;
      for (const id of pending) {
        try { await driveMini(id); }
        catch (error) { roomFailed = true; warnRoom(id, error); }
      }
      if (roomFailed) {
        failures += 1;
        delay = Math.min(60_000, 5000 * 2 ** Math.min(10, failures - 1));
      } else {
        failures = 0;
        delay = pending.length ? 500 : 1000;
      }
    } catch (error) {
      failures += 1;
      delay = Math.min(60_000, 5000 * 2 ** Math.min(10, failures - 1));
      warnQueue(error);
    }
    if (!stopped) timer = setTimeout(() => { void tick(); }, delay);
  };
  void tick();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}
