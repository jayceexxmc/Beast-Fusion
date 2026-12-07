import { Router } from "express";
import { GameError, loadMini, miniBoardMove, miniPlay, miniPlayInputFromPayload, miniRpc, miniState, miniStateWithTeammateHand, miniUser } from "../lib/minigames-service";
import { type MiniState } from "@workspace/game-engines";
import { findOnlyOfflineHumanSeat, replayMiniOfflineTranscript } from "../lib/minigames-offline";

const router = Router();
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
router.all("/beast/minigames/:action", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const authorization = req.get("authorization") || "";
    const uid = await miniUser(authorization);
    const action = String(req.params.action);
    if (action === "current" && req.method === "GET") {
      res.json(await miniRpc("bf_mini_current", {}, authorization)); return;
    }
    if (action === "state" && req.method === "GET") {
      const id = String(req.query.room_id || "");
      if (!UUID.test(id)) throw new GameError("Invalid room");
      const includeTeammateHand = req.query.include_teammate_hand === "true";
      res.json(includeTeammateHand
        ? await miniStateWithTeammateHand(id, uid)
        : await miniState(id, uid)); return;
    }
    if (action === "offline_prepare" && req.method === "POST") {
      const id = String((req.body as Record<string, unknown> | null)?.room_id || "");
      if (!UUID.test(id)) throw new GameError("Invalid room");
      const prepared = await miniRpc<{ session_id: string; expires_at: string; state: MiniState }>(
        "bf_mini_offline_prepare", { p_room: id }, authorization,
      );
      const publicState = await miniState(id, uid);
      res.json({
        ...publicState,
        offline_state: prepared.state,
        offline_session_id: prepared.session_id,
        offline_expires_at: prepared.expires_at,
      });
      return;
    }
    if (req.method !== "POST") { res.status(405).json({ error: "Use POST for game actions" }); return; }
    const payload = req.body as Record<string, unknown>;
    if (!payload || typeof payload !== "object") throw new GameError("Invalid action");
    if (action === "quick_match" && ["youknow", "blackjack"].includes(String(payload.game))) {
      throw new GameError("Quick Match is unavailable for YouKnow and Blackjack. Create or join a room instead.");
    }
    if (action === "create" && payload.game === "war") throw new GameError("War has been retired. Choose YouKnow or Blackjack.");
    if (action === "create_public") {
      const id = await miniRpc<string>("bf_mini_public_match", { p_payload: payload }, authorization);
      res.json(await miniState(id, uid)); return;
    }
    if (action === "play") {
      const id = String(payload.room_id || ""), request = String(payload.request_id || "");
      if (!UUID.test(id) || !UUID.test(request) || !Number.isInteger(payload.step) || typeof payload.action !== "string") throw new GameError("Invalid play request");
      if (payload.action === "board_move") {
        if (!payload.move || typeof payload.move !== "object" || Array.isArray(payload.move)) throw new GameError("Choose a legal board move.");
        res.json(await miniBoardMove(id, uid, request, Number(payload.step), payload.move as Parameters<typeof miniBoardMove>[4])); return;
      }
      res.json(await miniPlay(id, uid, request, miniPlayInputFromPayload(payload))); return;
    }
    if (action === "offline_complete") {
      const roomId = String(payload.room_id || "");
      const sessionId = String(payload.session_id || "");
      const requestId = String(payload.request_id || "");
      const actions = payload.actions;
      if (!UUID.test(roomId) || !UUID.test(sessionId) || !UUID.test(requestId)
        || !Array.isArray(actions) || actions.length > 500) {
        throw new GameError("Invalid offline game completion");
      }
      const claim = await miniRpc<{ state: MiniState; already_completed: boolean }>(
        "bf_mini_offline_claim",
        { p_room: roomId, p_session: sessionId, p_request: requestId },
        authorization,
      );
      const room = await loadMini(roomId, uid, requestId);
      if (claim.already_completed || room.already_applied) {
        await miniRpc<boolean>("bf_mini_offline_finish", {
          p_room: roomId, p_session: sessionId, p_request: requestId,
        }, authorization);
        res.json(await miniState(roomId, uid));
        return;
      }
      if (room.room.status !== "active" || !room.room.state
        || !["blackjack", "youknow", "connect_four"].includes(room.room.game)
        || (room.room.game === "connect_four" && (room.room.mode !== "solo" || room.room.capacity !== 2))) {
        throw new GameError("This offline game is no longer active");
      }
      if (room.room.game === "connect_four" && actions.length > 42) {
        throw new GameError("A Connect Four game cannot contain more than 42 moves");
      }
      const ownSeat = findOnlyOfflineHumanSeat(room.seats, uid);
      if (!ownSeat) {
        throw new GameError("This offline game includes another human player");
      }
      const state = replayMiniOfflineTranscript(claim.state, room.seats, ownSeat.seat, actions);
      if (state.game !== room.room.game || state.mode !== room.room.mode) throw new GameError("The prepared game does not match this room");
      if (!state.results) throw new GameError("Finish the game before syncing its rewards");
      const committed = await miniRpc<boolean>("bf_mini_commit", {
        p_room: roomId,
        p_version: room.room.version,
        p_state: state,
        p_uid: uid,
        p_request: requestId,
      });
      if (!committed) throw new GameError("The game changed before its offline result synced. Reload and try again.", 409);
      await miniRpc<boolean>("bf_mini_offline_finish", {
        p_room: roomId, p_session: sessionId, p_request: requestId,
      }, authorization);
      res.json(await miniState(roomId, uid));
      return;
    }
    if (action === "choose_team") {
      const roomId = String(payload.room_id || ""), team = Number(payload.team);
      if (!UUID.test(roomId) || !Number.isInteger(team) || (team !== 0 && team !== 1)) throw new GameError("Choose Team 1 or Team 2");
      const id = await miniRpc<string>("bf_mini_choose_team", { p_room: roomId, p_team: team }, authorization);
      res.json(await miniState(id, uid)); return;
    }
    if (action === "team_switch_action") {
      const roomId = String(payload.room_id || ""), requestId = String(payload.request_id || "");
      const response = String(payload.response || "");
      if (!UUID.test(roomId) || !UUID.test(requestId) || !["approve", "decline", "cancel"].includes(response)) {
        throw new GameError("Invalid team-switch response");
      }
      const id = await miniRpc<string>("bf_mini_team_switch_action", {
        p_room: roomId, p_request: requestId, p_action: response,
      }, authorization);
      res.json(await miniState(id, uid)); return;
    }
    if (!["create", "join", "leave", "ready", "unready", "fill_bots", "start", "quick_match", "create_public", "join_public", "start_with_bots", "set_stakes"].includes(action)) throw new GameError("Unknown minigame action");
    const id = await miniRpc<string>("bf_mini_lobby", { p_action: action, p_payload: payload }, authorization);
    if (action === "leave") {
      // The leave RPC already checked membership; future reads are denied.
      const data = await loadMini(id);
      res.json({ room: { ...data.room, state: undefined }, seats: [], version: data.room.version, self_seat: null, state: null }); return;
    }
    res.json(await miniState(id, uid));
  } catch (error) {
    res.status(error instanceof GameError ? error.status : 503).json({ error: error instanceof GameError ? error.message : "Minigame service unavailable. Try again shortly." });
  }
});
export default router;
