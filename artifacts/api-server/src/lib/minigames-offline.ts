import { botAction, playGame, type MiniState, type Seat } from "@workspace/game-engines";
import { GameError } from "./minigames-service";

export type OfflineSeatCandidate = Pick<Seat, "seat" | "user_id" | "is_bot"> & {
  forfeited?: boolean;
};

export function findOnlyOfflineHumanSeat(
  seats: OfflineSeatCandidate[],
  userId: string,
): OfflineSeatCandidate | null {
  const humans = seats.filter(
    (seat) => !seat.is_bot && !seat.forfeited && seat.user_id != null,
  );
  if (humans.length !== 1 || humans[0].user_id !== userId) return null;
  return humans[0];
}

export function replayMiniOfflineTranscript(
  initialState: MiniState,
  seats: Seat[],
  ownSeat: number,
  actions: unknown[],
): MiniState {
  let state = structuredClone(initialState);
  for (const entry of actions) {
    if (!entry || typeof entry !== "object") throw new GameError("Invalid saved move");
    const item = entry as Record<string, unknown>;
    const actor = Number(item.seat);
    const step = Number(item.step);
    if (!Number.isInteger(actor) || !Number.isInteger(step) || typeof item.action !== "string"
      || !seats.some((seat) => seat.seat === actor)) throw new GameError("Invalid saved move");
    const actorSeat = seats.find((seat) => seat.seat === actor)!;
    if (actorSeat.is_bot === false && actor !== ownSeat) throw new GameError("Offline moves include another player's turn");
    if (state.game === "youknow" && state.current_seat !== actor) throw new GameError("Saved YouKnow moves are out of order");
    if (state.game === "connect_four" && state.current_seat !== actor) throw new GameError("Saved Connect Four moves are out of order");
    if (state.game === "blackjack" && actor !== ownSeat) throw new GameError("Only the player can act in solo Blackjack");
    if (actorSeat.is_bot) {
      const expected = botAction(state, actor, () => 100);
      if (item.action !== expected.action || item.step !== expected.step
        || (expected.card_id ?? null) !== (item.card_id ?? null)
        || (expected.color ?? null) !== (item.color ?? null)
        || (expected.call_one ?? null) !== (item.call_one ?? null)
        || (state.game === "connect_four" && expected.column !== item.column)) {
        throw new GameError("Saved bot moves do not match the prepared solo game");
      }
    }
    // Reveal timing is presentation only; the saved transcript records game actions.
    state.reveal_until = undefined;
    try {
      state = playGame(state, seats, actor, {
        action: item.action,
        step,
        card_id: typeof item.card_id === "string" ? item.card_id : undefined,
        color: typeof item.color === "string" ? item.color : undefined,
        call_one: item.call_one === true,
        column: typeof item.column === "number" ? item.column : undefined,
      });
    } catch (error) {
      throw new GameError(error instanceof Error ? error.message : "Illegal saved move", 400);
    }
  }
  return state;
}
