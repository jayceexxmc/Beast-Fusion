import { randomUUID } from "node:crypto";
import { Router } from "express";
import { GameError, miniRpc, miniUser } from "../lib/minigames-service";
import { logger } from "../lib/logger";
import {
  activateMythicalCatalyst, applyRogueliteBattleStartCurses, applyRogueliteBattleStartRelics, chooseRogueliteRelicToBlock, createComplexState, getCatalystChoiceLanes, getComplexEcholocationSecondPlayerId, previewComplexTurn, projectComplexState, randomizeCardAbilities, resolveCatalystChoice, resolveComplexTurn, validateComplexPlan,
  type ComplexCardInput, type ComplexGameState, type ComplexPlanPlay,
} from "../lib/complex-mode-engine";
import { addComplexCardAppearances } from "../lib/complex-mode-appearance";
import { countLaneWinsForPlayer } from "../lib/complex-lane-wins";
import { isRevealDeadlineExpired } from "../lib/complex-reveal-deadline";
import { buildComplexBotPlan, COMPLEX_BOT_USER_ID } from "../lib/complex-mode-bot";
import { loadRogueliteBattleSummary } from "../lib/roguelite-summary-recovery";

type ComplexMatchRow = {
  id: string;
  room_code: string;
  status: "waiting" | "setup_pending" | "planning" | "resolving" | "complete" | "forfeited";
  host_user_id: string;
  guest_user_id: string | null;
  guest_is_bot: boolean;
  is_public: boolean;
  host_deck_id: string;
  guest_deck_id: string | null;
  state: ComplexGameState | null;
  host_plan: ComplexPlanPlay[] | null;
  guest_plan: ComplexPlanPlay[] | null;
  host_draft: ComplexPlanPlay[];
  guest_draft: ComplexPlanPlay[];
  host_timeout_streak: number;
  guest_timeout_streak: number;
  roguelite_run_id?: string | null;
  roguelite_battle_id?: string | null;
  roguelite_opponent_name?: string | null;
  reveal_deadline_at: string | null;
  host_reveal_ready: boolean;
  guest_reveal_ready: boolean;
  turn_deadline_at: string | null;
  winner_user_id: string | null;
  last_events: string[];
  version: number;
  reward?: {
    outcome: "win" | "loss" | "draw";
    current_streak: number;
    base_streak_bonus: number;
    streak_bonus: number;
    weekend_multiplier: number;
    lane_sweep_bonus: number;
  } | null;
};

function hasActiveRogueliteRelic(
  roguelite: ComplexGameState["roguelite"] | null | undefined,
  id: string,
) {
  return Boolean(roguelite
    && roguelite.blockedPlayerRelic?.id !== id
    && roguelite.playerRelics.some((relic) => relic.id === id));
}

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const router = Router();

function fail(message: string, status = 400): never {
  throw new GameError(message, status);
}

function isComplexPlan(value: unknown): value is ComplexPlanPlay[] {
  return Array.isArray(value) && value.length <= 16 && value.every((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const play = entry as Record<string, unknown>;
    return typeof play.instance_id === "string"
      && (play.action === undefined || play.action === "play" || play.action === "move")
      && (play.lane === "left" || play.lane === "middle" || play.lane === "right")
      && Number.isInteger(play.slot)
      && (play.choices === undefined || (!!play.choices && typeof play.choices === "object" && !Array.isArray(play.choices)));
  });
}

async function loadMatch(uid: string, matchId: string): Promise<ComplexMatchRow> {
  if (!UUID.test(matchId)) fail("Invalid Complex Mode match.");
  return miniRpc<ComplexMatchRow>("bf_complex_match_load", { p_user: uid, p_match: matchId });
}

async function validateSavedDeckForMatch(uid: string, deckId: string): Promise<void> {
  const cards = await miniRpc<ComplexCardInput[]>("bf_complex_match_deck_cards", {
    p_user: uid,
    p_deck: deckId,
  });
  if (!Array.isArray(cards) || cards.length !== 16) fail("Rebuild this Complex Mode deck before starting a match.");
}

async function tryStart(uid: string, match: ComplexMatchRow) {
  if (match.status !== "setup_pending") return match;
  if (!match.guest_is_bot && (!match.guest_user_id || !match.guest_deck_id)) return match;
  const hostDeck = await miniRpc<ComplexCardInput[]>("bf_complex_match_deck_cards", {
    p_user: match.host_user_id, p_deck: match.host_deck_id,
  });
  const rogueSetup = match.roguelite_run_id
    ? await miniRpc<{
      opponent_deck: ComplexCardInput[];
      boss: boolean;
      level: number;
      opponent_name: string;
      opponent_avatar_path: string | null;
      opponent_avatar_border: string | null;
      opponent_avatar_hat: string | null;
      boss_power_bonus: number;
      opponent_power_ceiling: number;
      boss_archetype: string | null;
      cursed_relics: { id: string; name: string; description: string }[];
      bot_relics: { id: string; name: string; description: string }[];
      restricted_card_ids: string[];
      relics: { id: string; name: string; description: string }[];
      card_modifiers: Record<string, { power?: number; ability_id?: string; rarity?: string; elements?: string[]; fixed_power?: number }>;
      player_deck_copy_ids: string[];
      ability_pool: string[];
      upgrades: Record<string, boolean>;
      avoid_lane_factors: string[];
    }>("bf_roguelite_battle_setup", { p_user: match.host_user_id, p_match: match.id })
    : null;
  if (rogueSetup && (!Array.isArray(rogueSetup.player_deck_copy_ids)
    || rogueSetup.player_deck_copy_ids.length !== hostDeck.length)) {
    fail("This run deck’s individual card copies could not be loaded. Return to the run and try again.", 500);
  }
  const modifiedHostDeck = rogueSetup ? hostDeck.map((card, index) => {
    const copyId = rogueSetup.player_deck_copy_ids[index];
    const modifier = rogueSetup.card_modifiers[copyId];
    if (!modifier) return card;
    return {
      ...card,
      ...(modifier.ability_id ? { abilityId: modifier.ability_id } : {}),
      ...(modifier.rarity ? { rarity: modifier.rarity as ComplexCardInput["rarity"] } : {}),
      ...(modifier.elements?.length ? { elements: [...new Set([...card.elements, ...modifier.elements])] } : {}),
      ...(modifier.fixed_power != null ? { fixedPower: modifier.fixed_power } : {}),
    };
  }) : hostDeck;
  const guestDeck = rogueSetup
    ? rogueSetup.opponent_deck
    : match.guest_is_bot
      ? await miniRpc<ComplexCardInput[]>("bf_complex_match_bot_cards", { p_user: match.host_user_id, p_seed: match.id })
    : await miniRpc<ComplexCardInput[]>("bf_complex_match_deck_cards", {
      p_user: match.guest_user_id, p_deck: match.guest_deck_id,
    });
  const state = createComplexState(match.host_user_id, match.guest_is_bot ? COMPLEX_BOT_USER_ID : match.guest_user_id!, modifiedHostDeck, guestDeck,
    undefined, {
      ruleset: rogueSetup ? "roguelite" : "standard",
      avoidLaneFactors: rogueSetup?.avoid_lane_factors ?? [],
    });
  if (rogueSetup) {
    const curseIds = new Set(rogueSetup.cursed_relics.map((relic) => relic.id));
    const blockedPlayerRelic = curseIds.has("relic_blocker")
      ? chooseRogueliteRelicToBlock(rogueSetup.relics)
      : null;
    const playerRelicIds = new Set(rogueSetup.relics
      .filter((relic) => relic.id !== blockedPlayerRelic?.id)
      .map((relic) => relic.id));
    state.roguelite = {
      level: rogueSetup.level,
      boss: rogueSetup.boss,
      opponentName: rogueSetup.opponent_name,
      opponentAvatarPath: rogueSetup.opponent_avatar_path,
      opponentAvatarBorder: rogueSetup.opponent_avatar_border,
      opponentAvatarHat: rogueSetup.opponent_avatar_hat,
      playerUserId: match.host_user_id,
      bossArchetype: rogueSetup.boss_archetype,
      playerRelics: rogueSetup.relics,
      cursedRelics: rogueSetup.cursed_relics,
      botRelics: rogueSetup.bot_relics ?? [],
      blockedPlayerRelic,
    };
    if (curseIds.has("relic_blocker")) {
      state.events.push(blockedPlayerRelic
        ? `Relic Blocker disabled ${blockedPlayerRelic.name} for this battle.`
        : "Relic Blocker had no player relic to nullify.");
    }
    const roguePlayer = state.players.find((player) => player.userId === match.host_user_id)!;
    if (playerRelicIds.has("ability_crystal")) {
      try {
        randomizeCardAbilities(roguePlayer.deck, rogueSetup.ability_pool);
      } catch {
        fail("No abilities are available for Ability Crystal.", 500);
      }
    }
    const adjustPower = (card: ComplexGameState["players"][number]["deck"][number], amount: number, sourceId: string, updateBase = false) => {
      card.currentPower += amount;
      if (updateBase) card.basePower += amount;
      card.powerChanges ??= [];
      card.powerChanges.push({ amount, sourceId });
    };
    if (playerRelicIds.has("scouts_eye")) {
      const opponent=state.players.find((player)=>player.userId!==match.host_user_id);
      const scoutedId=opponent?.hand[Math.floor(Math.random()*(opponent?.hand.length??1))];
      const scoutedCard=opponent?.deck.find((card)=>card.instanceId===scoutedId);
      if(scoutedCard) state.roguelite.scoutedCard={name:scoutedCard.name,rarity:scoutedCard.rarity,power:scoutedCard.basePower,elements:[...scoutedCard.elements]};
    }
    for (const [index, card] of roguePlayer.deck.entries()) {
      const copyId = rogueSetup.player_deck_copy_ids[index];
      const bonus = Math.max(0, Math.min(6, rogueSetup.card_modifiers[copyId]?.power ?? 0));
      if (bonus) adjustPower(card, bonus, "run_power_upgrade", true);
    }
    if (playerRelicIds.has("elemental_heart")) {
      for (const card of roguePlayer.deck.filter((item) => item.elements.length >= 2)) adjustPower(card, 1, "elemental_heart");
    }
    if (playerRelicIds.has("giants_strength")) {
      const card = [...roguePlayer.deck].sort((left, right) => right.basePower - left.basePower)[0];
      if (card) adjustPower(card, 2, "giants_strength");
    }
    if (playerRelicIds.has("small_but_mighty")) {
      const card = [...roguePlayer.deck].sort((left, right) => left.basePower - right.basePower)[0];
      if (card) adjustPower(card, 3, "small_but_mighty");
    }
    if (playerRelicIds.has("emergency_rations")) {
      const card = [...roguePlayer.deck].sort((left, right) => left.currentPower - right.currentPower)[0];
      if (card) adjustPower(card, 3, "emergency_rations");
    }
    if (playerRelicIds.has("evolution_stone")) {
      const card = roguePlayer.deck[Math.floor(Math.random() * roguePlayer.deck.length)];
      if (card) adjustPower(card, 5, "evolution_stone");
    }
    if (rogueSetup.boss && playerRelicIds.has("ancient_core")) {
      for (const card of roguePlayer.deck.filter((item) => item.rarity === "mythical")) adjustPower(card, 2, "ancient_core");
    }
    if (curseIds.has("ability_rot")) {
      const abilityCounts = new Map<string, number>();
      for (const card of roguePlayer.deck) abilityCounts.set(card.abilityId, (abilityCounts.get(card.abilityId) ?? 0) + 1);
      for (const card of roguePlayer.deck.filter((item) => (abilityCounts.get(item.abilityId) ?? 0) > 1)) {
        adjustPower(card, -2, "ability_rot");
      }
    }
    if (playerRelicIds.has("cleansing_stone")) {
      const negatives=roguePlayer.deck.flatMap((card)=>card.powerChanges?.flatMap((change,index)=>
        change.amount<0?[{card,index,change}]:[])??[]);
      const selected=negatives[Math.floor(Math.random()*negatives.length)];
      if(selected) {
        selected.card.currentPower-=selected.change.amount;
        selected.card.powerChanges=selected.card.powerChanges?.filter((_,index)=>index!==selected.index);
        selected.card.powerChanges??=[];
        selected.card.powerChanges.push({amount:-selected.change.amount,sourceId:"cleansing_stone"});
      }
    }
    if (curseIds.has("corrupted_elements")) {
      for (const card of roguePlayer.deck.filter((item) => item.elements.length > 1)) {
        card.elements.splice(Math.floor(Math.random() * card.elements.length), 1);
      }
    }
    if (playerRelicIds.has("fusion_catalyst")) {
      const card = roguePlayer.deck[Math.floor(Math.random() * roguePlayer.deck.length)];
      const element = ["Air", "Earth", "Water"].find((candidate) => !card?.elements.includes(candidate));
      if (card && element) card.elements.push(element);
    }
    if (playerRelicIds.has("earthshaker")) {
      state.roguelite.earthshakerLane = state.lanes[Math.floor(Math.random() * state.lanes.length)]?.id ?? null;
    }
    if (curseIds.has("empty_quiver")) state.actionPenaltiesByPlayer = { [match.host_user_id]: 1 };
    if (playerRelicIds.has("architect_blueprint")) {
      const lane = state.lanes[Math.floor(Math.random() * state.lanes.length)];
      if (lane) lane.slotsByPlayer[match.host_user_id] = (lane.slotsByPlayer[match.host_user_id] ?? 4) + 1;
    }
    const turnOneDraw = rogueSetup.upgrades.turn1_draw ? 1 : 0;
    const turnTwoDraw = rogueSetup.upgrades.turn2_draw ? 1 : 0;
    const turnOnePlay = playerRelicIds.has("extra_pocket") ? 1 : 0;
    const turnTwoPlay = playerRelicIds.has("prepared_mind") ? 1 : 0;
    if (turnOnePlay || turnTwoPlay) {
      state.turnActionBonusesByPlayer = { [match.host_user_id]: {
        1: turnOnePlay,
        2: turnTwoPlay,
      } };
    }
    if (turnOneDraw || turnTwoDraw || curseIds.has("sealed_grimoire")) {
      state.drawBonusesByPlayer = { [match.host_user_id]: {
        1: turnOneDraw,
        2: curseIds.has("sealed_grimoire") ? -(2 + turnTwoDraw) : turnTwoDraw,
      } };
    }
    for (let draw = 0; draw < turnOneDraw; draw += 1) {
      const cardId = roguePlayer.drawPile.shift();
      if (cardId) roguePlayer.hand.push(cardId);
    }
    if (curseIds.has("hand_of_misfortune")) {
      const cardId = roguePlayer.hand.pop();
      if (cardId) roguePlayer.drawPile.unshift(cardId);
    }
    if (curseIds.has("corrupted_selection")) {
      const unavailable = roguePlayer.hand[Math.floor(Math.random() * roguePlayer.hand.length)];
      state.unavailableInstanceIdsByPlayer = { [match.host_user_id]: unavailable ? [unavailable] : [] };
    }
    if (curseIds.has("dull_instinct")) {
      state.firstRevealPlayerId = COMPLEX_BOT_USER_ID;
      state.revealOrderChooserId = COMPLEX_BOT_USER_ID;
    }
    if (rogueSetup.boss) {
      const boss = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
      const gainedExtraElement=playerRelicIds.has("fusion_catalyst")
        ||Object.values(rogueSetup.card_modifiers).some((modifier)=>Boolean(modifier.elements?.length));
      if(curseIds.has("unnatural_evolution")&&gainedExtraElement) {
        for(const card of boss.deck)adjustPower(card,2,"unnatural_evolution");
      }
      const totalBonus = playerRelicIds.has("boss_hunter") ? 0 : Math.max(5, Math.min(10, rogueSetup.boss_power_bonus));
      for (let index = 0; index < totalBonus; index += 1) {
        const card = boss.deck[Math.floor(Math.random() * boss.deck.length)];
        if (card) {
          adjustPower(card, 1, "boss_power_bonus");
        }
      }
      for (const lane of state.lanes) lane.slotsByPlayer[COMPLEX_BOT_USER_ID] =
        (lane.slotsByPlayer[COMPLEX_BOT_USER_ID] ?? 4) + 1;
    } else {
      const bot = state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)!;
      const ceiling = Math.max(1, Math.min(5, rogueSetup.opponent_power_ceiling));
      for (const card of bot.deck) {
        const bonus = 1 + Math.floor(Math.random() * ceiling);
        card.basePower += bonus;
        card.currentPower += bonus;
      }
    }
    if (rogueSetup.restricted_card_ids.length) {
      state.unavailableCardIds = { [match.host_user_id]: rogueSetup.restricted_card_ids };
    }
    applyRogueliteBattleStartCurses(state);
    applyRogueliteBattleStartRelics(state, rogueSetup.ability_pool);
  }
  const started = await miniRpc<boolean>("bf_complex_match_start", {
    p_user: uid, p_match: match.id, p_state: state,
  });
  if (!started) return loadMatch(uid, match.id);
  return loadMatch(uid, match.id);
}

async function trySubmitBotTurn(uid: string, loaded: ComplexMatchRow): Promise<ComplexMatchRow> {
  const matchState = loaded.state;
  const echolocationBotOpens = Boolean(matchState
    && getComplexEcholocationSecondPlayerId(matchState) === loaded.host_user_id);
  const scoutFinalTurn = Boolean(matchState
    && matchState.turn === matchState.turnLimit
      && hasActiveRogueliteRelic(matchState.roguelite, "battlefield_compass"));
  if (!loaded.guest_is_bot || loaded.status !== "planning" || !loaded.state
    || (!loaded.host_plan && !scoutFinalTurn && !echolocationBotOpens) || loaded.guest_plan) return loaded;
  const plan = buildComplexBotPlan(loaded.state);
  await miniRpc<boolean>("bf_complex_match_bot_submit", {
    p_match: loaded.id,
    p_version: loaded.version,
    p_plan: plan,
  });
  return loadMatch(uid, loaded.id);
}

async function processTurnDeadline(uid: string, loaded: ComplexMatchRow): Promise<ComplexMatchRow> {
  if (loaded.guest_is_bot || loaded.status !== "planning" || !loaded.turn_deadline_at) return loaded;
  await miniRpc<boolean>("bf_complex_match_process_deadline", { p_user: uid, p_match: loaded.id });
  return loadMatch(uid, loaded.id);
}

async function processRevealDeadline(uid: string, loaded: ComplexMatchRow): Promise<ComplexMatchRow> {
  if (loaded.status !== "planning" || !isRevealDeadlineExpired(loaded.reveal_deadline_at)) return loaded;
  await miniRpc("bf_complex_match_finish_reveal", {
    p_user: uid,
    p_match: loaded.id,
    p_first_reveal_user: null,
  });
  return loadMatch(uid, loaded.id);
}

async function tryResolve(uid: string, loaded: ComplexMatchRow): Promise<ComplexMatchRow> {
  if (loaded.status !== "resolving" || !loaded.state || !loaded.host_plan || !loaded.guest_plan) return loaded;
  let state = resolveComplexTurn(loaded.state, {
    [loaded.host_user_id]: loaded.host_plan,
    [loaded.guest_is_bot ? COMPLEX_BOT_USER_ID : loaded.guest_user_id!]: loaded.guest_plan,
  });
  while (state.pendingCatalystChoices?.[0]?.ownerId === COMPLEX_BOT_USER_ID) {
    const lane = getCatalystChoiceLanes(state, COMPLEX_BOT_USER_ID)[0] ?? null;
    state = resolveCatalystChoice(state, COMPLEX_BOT_USER_ID, lane);
  }
  const hasPendingCatalyst = Boolean(state.pendingCatalystChoices?.length);
  if (!hasPendingCatalyst) delete state.pendingCatalystTurn;
  const status = state.phase === "complete" && !hasPendingCatalyst ? "complete" : "planning";
  const committed = await miniRpc<boolean>("bf_complex_match_commit_resolution", {
    p_user: uid,
    p_match: loaded.id,
    p_version: loaded.version,
    p_state: state,
    p_events: state.events.slice(-30),
    p_status: status,
    p_winner: state.winnerUserId === COMPLEX_BOT_USER_ID ? null : state.winnerUserId,
  });
  if (!committed) return loadMatch(uid, loaded.id);
  let updated = await loadMatch(uid, loaded.id);
  if (loaded.roguelite_run_id && loaded.roguelite_battle_id && !hasPendingCatalyst) {
    const lastStep = [...(state.resolutionSteps ?? [])].reverse()
      .find((step) => step.turn === loaded.state!.turn);
    const ownId = loaded.host_user_id;
    const laneWins = lastStep
      ? countLaneWinsForPlayer(state.lanes, lastStep.laneTotals, ownId, COMPLEX_BOT_USER_ID, lastStep.board)
      : 0;
    await miniRpc("bf_roguelite_record_turn", {
      p_match: loaded.id,
      p_turn: loaded.state.turn,
      p_played_cards: loaded.host_plan.filter((entry) => (entry.action ?? "play") === "play").length,
      p_lane_wins: laneWins,
      p_destroyed_cards: Math.max(0,
        (state.roguelite?.destroyedCardCount ?? 0) - (loaded.state.roguelite?.destroyedCardCount ?? 0)),
    });
    if (updated.status === "complete") {
      await miniRpc("bf_roguelite_settle_match",{p_match:loaded.id});
      updated = await loadMatch(uid, loaded.id);
    }
  }
  return updated;
}

async function view(uid: string, match: ComplexMatchRow, includeDeckReveal = false) {
  if (match.state) {
    const rerollsUsed = (match.state as ComplexGameState & {
      powerRerollsUsedByPlayer?: Record<string, number>;
    }).powerRerollsUsedByPlayer?.[uid] ?? 0;
    const extraPowerReroll = hasActiveRogueliteRelic(match.state.roguelite, "fortune_teller") ? 1 : 0;
    const selfAlreadyRevealed = uid === match.host_user_id ? match.host_reveal_ready : match.guest_reveal_ready;
    const showDeckReveal = includeDeckReveal && Boolean(match.reveal_deadline_at) && !selfAlreadyRevealed;
    let state = projectComplexState(match.state, uid, showDeckReveal || match.guest_is_bot) as ReturnType<typeof projectComplexState> & {
      self: {
        locked: boolean;
        draft: ComplexPlanPlay[];
        consecutive_timeouts: number;
        can_plan: boolean;
        waiting_for_opponent: boolean;
        echolocation_opponent_plays: { lane: ComplexPlanPlay["lane"]; slot: number }[];
        pending_catalyst_choice: { source_name: string; turn: number; lanes: ComplexPlanPlay["lane"][] } | null;
        waiting_for_catalyst: boolean;
      };
      opponent: { locked: boolean; consecutive_timeouts: number };
    };
    const opponentPlan = uid === match.host_user_id ? match.guest_plan : match.host_plan;
    const echolocationSecondPlayerId = getComplexEcholocationSecondPlayerId(match.state);
    const waitingForEcholocationOpponent = echolocationSecondPlayerId === uid && !opponentPlan;
    if (echolocationSecondPlayerId) {
      const forcedFirstRevealId = match.state.players.find((player) =>
        player.userId !== echolocationSecondPlayerId,
      )?.userId;
      if (forcedFirstRevealId) state.firstRevealPlayerId = forcedFirstRevealId;
    }
    state.self.locked = uid === match.host_user_id ? match.host_plan !== null : match.guest_plan !== null;
    state.self.can_plan = !state.self.locked && !waitingForEcholocationOpponent
      && !match.state.pendingCatalystChoices?.length;
    state.self.waiting_for_opponent = waitingForEcholocationOpponent;
    state.self.echolocation_opponent_plays = echolocationSecondPlayerId === uid && opponentPlan
      ? opponentPlan
        .filter((play) => (play.action ?? "play") === "play")
        .map(({ lane, slot }) => ({ lane, slot }))
      : [];
    state.opponent.locked = uid === match.host_user_id ? match.guest_plan !== null : match.host_plan !== null;
    if (echolocationSecondPlayerId === uid && opponentPlan) state.opponent.locked = true;
    let appearanceWarning: string | undefined;
    let offlineAppearances: { instanceId: string; cardId: string; appearance: Record<string, unknown> }[] = [];
    try {
      const decorated = await addComplexCardAppearances(uid, match.id, state, miniRpc);
      state = decorated as typeof state;
    } catch (error) {
      console.warn("[complex-mode] card appearance lookup failed", error instanceof Error ? error.message : "unknown error");
      appearanceWarning = "Some card artwork and cosmetics could not load. Refresh the match to try again.";
    }
    // Standard bot games need the complete deck-art map for offline replay.
    // Roguelite bots are server-authoritative; sending their full deck here
    // would reveal identities before the cards are played.
    if (match.guest_is_bot && !match.roguelite_run_id) {
      const appearanceRows = new Map<string, { instanceId: string; cardId: string; appearance: Record<string, unknown> }>();
      const botDeck = match.state.players.find((player) => player.userId === COMPLEX_BOT_USER_ID)?.deck ?? [];
      const decks = [botDeck];
      for (const deck of decks) {
        if (!deck.length) continue;
        try {
          const decoratedDeck = await addComplexCardAppearances(uid, match.id, {
            self: { hand: deck },
            board: [],
          }, miniRpc);
          const cards = decoratedDeck.self.hand as unknown as Array<Record<string, unknown>>;
          for (const card of cards) {
            const appearance = card.appearance;
            if (typeof card.instanceId === "string" && typeof card.cardId === "string" && appearance && typeof appearance === "object") {
              appearanceRows.set(card.instanceId, {
                instanceId: card.instanceId,
                cardId: card.cardId,
                appearance: appearance as Record<string, unknown>,
              });
            }
          }
        } catch (error) {
          console.warn("[complex-mode] offline deck appearance lookup failed", error instanceof Error ? error.message : "unknown error");
          appearanceWarning ??= "Some card artwork and cosmetics could not load. Refresh the match to try again.";
        }
      }
      offlineAppearances = [...appearanceRows.values()];
    }
    state.self.draft = uid === match.host_user_id ? match.host_draft ?? [] : match.guest_draft ?? [];
    state.self.consecutive_timeouts = uid === match.host_user_id ? match.host_timeout_streak ?? 0 : match.guest_timeout_streak ?? 0;
    state.opponent.consecutive_timeouts = uid === match.host_user_id ? match.guest_timeout_streak ?? 0 : match.host_timeout_streak ?? 0;
    const roguelite = match.state.roguelite ?? null;
    let rpSummary: Record<string, unknown> | null = null;
    let rpSummaryError = false;
    let rpSummaryCanContinue = false;
    if (roguelite && match.roguelite_run_id && match.status === "complete") {
      let settlementConfirmed = false;
      try {
        rpSummary = await loadRogueliteBattleSummary(
          () => miniRpc<Record<string, unknown>>("bf_roguelite_battle_rp_summary", {
            p_user: uid,
            p_match: match.id,
          }),
          async () => {
            await miniRpc("bf_roguelite_settle_match", { p_match: match.id });
            settlementConfirmed = true;
          },
        );
      } catch (error) {
        rpSummaryError = true;
        rpSummaryCanContinue = settlementConfirmed;
        const gameError = error instanceof GameError ? error : null;
        logger.warn({
          matchId: match.id,
          errorName: error instanceof Error ? error.name : typeof error,
          message: error instanceof Error ? error.message : "unknown error",
          settlementConfirmed,
          rpc: gameError?.diagnostic?.rpc,
          code: gameError?.diagnostic?.code,
          detail: gameError?.diagnostic?.message,
        }, "Could not load the settled Roguelite RP summary");
      }
    }
    const spyglassEnemyPlays = Boolean(
      roguelite
      && match.guest_is_bot
      && match.state.turn === match.state.turnLimit
      && hasActiveRogueliteRelic(roguelite, "battlefield_compass")
      && match.guest_plan,
    )
      ? (match.guest_plan ?? []).map(({ lane, slot }) => ({ lane, slot }))
      : undefined;
    const rogueliteView = roguelite
      ? { ...roguelite, battleId: match.roguelite_battle_id ?? null, rpSummary, rpSummaryError, rpSummaryCanContinue,
        ...(spyglassEnemyPlays ? { spyglassEnemyPlays } : {}) }
      : null;
    return {
      match: {
        id: match.id, code: match.room_code, status: match.status,
        host_user_id: match.host_user_id, guest_user_id: match.guest_user_id,
        guest_is_bot: match.guest_is_bot, is_public: match.is_public,
        opponent_name: match.roguelite_opponent_name ?? null,
        winner_user_id: match.winner_user_id, version: match.version,
        turn_deadline_at: match.turn_deadline_at, reward: match.reward ?? null,
      },
      reveal: {
        active: Boolean(match.reveal_deadline_at),
        deadline_at: match.reveal_deadline_at,
        self_ready: uid === match.host_user_id ? match.host_reveal_ready : match.guest_reveal_ready,
        opponent_ready: uid === match.host_user_id ? match.guest_reveal_ready : match.host_reveal_ready,
        chooser_user_id: match.state.revealOrderChooserId ?? match.state.firstRevealPlayerId,
        first_reveal_user_id: match.state.firstRevealPlayerId,
        power_rerolls_remaining: Math.max(0, 7 + extraPowerReroll - rerollsUsed),
      },
      roguelite: rogueliteView,
      state,
      ...(offlineAppearances.length ? { offline_appearances: offlineAppearances } : {}),
      ...(appearanceWarning ? { appearance_warning: appearanceWarning } : {}),
    };
  }
  return {
    match: {
        id: match.id, code: match.room_code, status: match.status,
      host_user_id: match.host_user_id, guest_user_id: match.guest_user_id,
      guest_is_bot: match.guest_is_bot, is_public: match.is_public,
        opponent_name: match.roguelite_opponent_name ?? null,
      winner_user_id: match.winner_user_id, version: match.version,
      turn_deadline_at: match.turn_deadline_at, reward: match.reward ?? null,
    },
    state: null,
      roguelite: null,
  };
}

router.post("/beast/complex-roguelite/start-battle", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    const uid = await miniUser(req.get("authorization") || "");
    const body = (req.body ?? {}) as Record<string, unknown>;
    const matchId = String(body.match_id || "");
    const runId = String(body.run_id || "");
    const battleId = String(body.battle_id || "");
    if (![matchId, runId, battleId].every((value) => UUID.test(value))) fail("Choose a valid Roguelite battle.");
    let match = await loadMatch(uid, matchId);
    if (match.host_user_id !== uid || match.roguelite_run_id !== runId || match.roguelite_battle_id !== battleId) {
      fail("This prepared Roguelite battle does not belong to your active run.", 403);
    }
    match = await tryStart(uid, match);
    match = await trySubmitBotTurn(uid, match);
    match = await tryResolve(uid, match);
    const result = await view(uid, match, true);
    res.json(match.state && !match.roguelite_run_id ? { ...result, offline_seed: match.state } : result);
  } catch (error) {
    const status = error instanceof GameError ? error.status : 500;
    const message = error instanceof Error ? error.message : "Roguelite battle could not be started.";
    logger.warn({ status, message }, "Roguelite battle launch failed");
    res.status(status).json({ error: message, message });
  }
});

router.post("/beast/complex-mode/:action", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    const uid = await miniUser(req.get("authorization") || "");
    const action = String(req.params.action);
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (action === "create" || action === "create_bot" || action === "create_public") {
      const deckId = String(body.deck_id || "");
      if (!UUID.test(deckId)) fail("Choose a valid saved Complex Mode deck.");
      await validateSavedDeckForMatch(uid, deckId);
      const rpcName = action === "create_bot"
        ? "bf_complex_match_create_bot"
        : action === "create_public"
          ? "bf_complex_match_create_public"
          : "bf_complex_match_create";
      const summary = await miniRpc<{ id: string }>(rpcName, { p_user: uid, p_deck: deckId });
      let match = await loadMatch(uid, summary.id);
      match = await tryStart(uid, match);
      match = await trySubmitBotTurn(uid, match);
      match = await tryResolve(uid, match);
      const result = await view(uid, match, true);
      res.json(action === "create_bot" && match.state
        ? { ...result, offline_seed: match.state }
        : result);
      return;
    }
    if (action === "join_public") {
      const deckId = String(body.deck_id || "");
      const matchId = String(body.match_id || "");
      if (!UUID.test(deckId) || !UUID.test(matchId)) fail("Choose a public room and a valid saved deck.");
      await validateSavedDeckForMatch(uid, deckId);
      const summary = await miniRpc<{ id: string }>("bf_complex_match_join_public", { p_user: uid, p_match: matchId, p_deck: deckId });
      let match = await loadMatch(uid, summary.id);
      match = await tryStart(uid, match);
      res.json(await view(uid, match, true));
      return;
    }
    if (action === "join") {
      const deckId = String(body.deck_id || "");
      const code = String(body.code || "").trim().toUpperCase();
      if (!UUID.test(deckId) || !/^[A-Z0-9]{6}$/.test(code)) fail("Enter a six-character match code and choose a valid deck.");
      await validateSavedDeckForMatch(uid, deckId);
      const summary = await miniRpc<{ id: string }>("bf_complex_match_join", { p_user: uid, p_code: code, p_deck: deckId });
      let match = await loadMatch(uid, summary.id);
      match = await tryStart(uid, match);
      res.json(await view(uid, match, true));
      return;
    }
    if (action === "current") {
      const current = await miniRpc<{ id: string } | null>("bf_complex_match_current", { p_user: uid });
      if (!current) { res.json({ match: null, state: null }); return; }
      let match = await loadMatch(uid, current.id);
      match = await tryStart(uid, match);
      match = await processRevealDeadline(uid, match);
      match = await processTurnDeadline(uid, match);
      match = await trySubmitBotTurn(uid, match);
      match = await tryResolve(uid, match);
      const result = await view(uid, match, true);
      res.json(match.guest_is_bot && !match.roguelite_run_id && match.state
        ? { ...result, offline_seed: match.state }
        : result);
      return;
    }
    const matchId = String(body.match_id || "");
    if (!UUID.test(matchId)) fail("Choose a valid Complex Mode match.");
    if (action === "appearances") {
      const match = await loadMatch(uid, matchId);
      res.json(await view(uid, match));
      return;
    }
    if (action === "finish_reveal") {
      const requestedFirstPlayer = body.first_reveal_user_id;
      if (requestedFirstPlayer !== undefined && requestedFirstPlayer !== null
        && (typeof requestedFirstPlayer !== "string" || !UUID.test(requestedFirstPlayer))) {
        fail("Choose a valid player for the reveal order.");
      }
      await miniRpc("bf_complex_match_finish_reveal", {
        p_user: uid,
        p_match: matchId,
        p_first_reveal_user: requestedFirstPlayer ?? null,
      });
      const match = await loadMatch(uid, matchId);
      res.json(await view(uid, match));
      return;
    }
    if (action === "reroll_power") {
      const instanceId = body.instance_id;
      if (typeof instanceId !== "string" || instanceId.trim().length < 1 || instanceId.length > 100) {
        fail("Choose one of your cards to reroll.");
      }
      const matchForReroll = await loadMatch(uid, matchId);
      const ownPlayer = matchForReroll.state?.players.find((player) => player.userId === uid);
      const selectedCard = ownPlayer?.deck.find((card) => card.instanceId === instanceId);
      if (selectedCard?.fixedPower != null) {
        fail("This Rogue Run card has fixed Power and cannot be rerolled.");
      }
      await miniRpc("bf_complex_match_reroll_power", {
        p_user: uid,
        p_match: matchId,
        p_instance_id: instanceId,
      });
      const match = await loadMatch(uid, matchId);
      const result = await view(uid, match, true);
      res.json(match.guest_is_bot && !match.roguelite_run_id && match.state
        ? { ...result, offline_seed: match.state }
        : result);
      return;
    }
    if (action === "state") {
      let match = await loadMatch(uid, matchId);
      match = await tryStart(uid, match);
      match = await processRevealDeadline(uid, match);
      match = await processTurnDeadline(uid, match);
      match = await trySubmitBotTurn(uid, match);
      match = await tryResolve(uid, match);
      const result = await view(uid, match, true);
      res.json(match.guest_is_bot && !match.roguelite_run_id && match.state
        ? { ...result, offline_seed: match.state }
        : result);
      return;
    }
    if (action === "catalyst_choice") {
      let match = await loadMatch(uid, matchId);
      if (!match.state || match.status !== "planning") fail("This match is not waiting for a Catalyst choice.", 409);
      const version = Number(body.version);
      if (!Number.isInteger(version)) fail("Refresh the match before choosing a Catalyst lane.");
      if (version !== match.version) {
        res.json(await view(uid, match));
        return;
      }
      const requestedLane = body.lane;
      if (requestedLane !== null && requestedLane !== "left" && requestedLane !== "middle" && requestedLane !== "right") {
        fail("Choose a valid lane for Catalyst.");
      }
      let state = resolveCatalystChoice(match.state, uid, requestedLane as ComplexPlanPlay["lane"] | null);
      while (state.pendingCatalystChoices?.[0]?.ownerId === COMPLEX_BOT_USER_ID) {
        const lane = getCatalystChoiceLanes(state, COMPLEX_BOT_USER_ID)[0] ?? null;
        state = resolveCatalystChoice(state, COMPLEX_BOT_USER_ID, lane);
      }
      const hasPendingCatalyst = Boolean(state.pendingCatalystChoices?.length);
      const completedCatalystTurn = !hasPendingCatalyst ? state.pendingCatalystTurn : undefined;
      if (completedCatalystTurn) delete state.pendingCatalystTurn;
      const status = state.phase === "complete" && !hasPendingCatalyst ? "complete" : "planning";
      const saved = await miniRpc<boolean>("bf_complex_match_choose_catalyst", {
        p_user: uid,
        p_match: match.id,
        p_version: match.version,
        p_state: state,
        p_events: state.events.slice(-30),
        p_status: status,
        p_winner: state.winnerUserId === COMPLEX_BOT_USER_ID ? null : state.winnerUserId,
      });
      match = await loadMatch(uid, matchId);
      if (!saved) {
        res.json(await view(uid, match));
        return;
      }
      if (match.roguelite_run_id && completedCatalystTurn) {
        const turnRecord = completedCatalystTurn;
        const lastStep = [...(state.resolutionSteps ?? [])].reverse()
          .find((step) => step.turn === turnRecord.turn);
        const laneTotals = state.result?.laneTotals ?? lastStep?.laneTotals ?? {};
        const laneWins = lastStep
          ? countLaneWinsForPlayer(state.lanes, laneTotals, match.host_user_id, COMPLEX_BOT_USER_ID, state.board)
          : 0;
        await miniRpc("bf_roguelite_record_turn", {
          p_match: match.id,
          p_turn: turnRecord.turn,
          p_played_cards: turnRecord.playedCardsByPlayer[match.host_user_id] ?? 0,
          p_lane_wins: laneWins,
          p_destroyed_cards: Math.max(0,
            (state.roguelite?.destroyedCardCount ?? 0) - turnRecord.destroyedCardsBefore),
        });
        if (match.status === "complete") {
          await miniRpc("bf_roguelite_settle_match", { p_match: match.id });
          match = await loadMatch(uid, matchId);
        }
      }
      res.json(await view(uid, match));
      return;
    }
    if (action === "catalyst_activate") {
      let match = await loadMatch(uid, matchId);
      if (!match.state || match.status !== "planning") fail("This match is not accepting a Catalyst activation.", 409);
      const version = Number(body.version);
      if (!Number.isInteger(version)) fail("Refresh the match before activating Catalyst.");
      if (version !== match.version) {
        res.json(await view(uid, match));
        return;
      }
      const sourceInstanceId = typeof body.source_instance_id === "string" ? body.source_instance_id : "";
      const lane = body.lane;
      if (!sourceInstanceId || (lane !== "left" && lane !== "middle" && lane !== "right")) {
        fail("Choose a Mythical Catalyst and a valid lane.", 400);
      }
      const state = activateMythicalCatalyst(match.state, uid, sourceInstanceId, lane);
      const saved = await miniRpc<boolean>("bf_complex_match_use_catalyst", {
        p_user: uid,
        p_match: match.id,
        p_version: match.version,
        p_source_instance_id: sourceInstanceId,
        p_lane: lane,
        p_state: state,
        p_events: state.events.slice(-30),
      });
      match = await loadMatch(uid, matchId);
      if (!saved) {
        res.json(await view(uid, match));
        return;
      }
      res.json(await view(uid, match));
      return;
    }
    if (action === "preview") {
      const match = await loadMatch(uid, matchId);
      if (!match.state || match.status !== "planning") fail("This match is not accepting a preview.", 409);
      if (!isComplexPlan(body.plan)) fail("Preview a valid set of card placements.");
      const projected = previewComplexTurn(match.state, uid, body.plan as ComplexPlanPlay[]);
      const previewInstanceId = typeof body.preview_instance_id === "string" ? body.preview_instance_id : null;
      const baselinePlan = previewInstanceId
        ? (body.plan as ComplexPlanPlay[]).filter((play) => play.instance_id !== previewInstanceId)
        : body.plan as ComplexPlanPlay[];
      const baseline = previewComplexTurn(match.state, uid, baselinePlan, { skipValidation: true });
      const state = await addComplexCardAppearances(uid, match.id, projected.state, miniRpc);
      res.json({
        preview: {
          board: state.board,
          lane_totals: state.lane_totals,
          baseline_lane_totals: baseline.state.lane_totals,
        },
        preview_effects: projected.effects,
      });
      return;
    }
    if (action === "sync_offline") {
      let match = await loadMatch(uid, matchId);
      if (!match.guest_is_bot || match.host_user_id !== uid) fail("This is not your prepared bot match.", 403);
      if (match.status === "complete" || match.status === "forfeited") {
        res.json(await view(uid, match));
        return;
      }
      const offlineFirstRevealUser = typeof body.first_reveal_user_id === "string"
        && UUID.test(body.first_reveal_user_id) ? body.first_reveal_user_id : null;
      if (match.reveal_deadline_at && match.state?.turn === 1) {
        await miniRpc("bf_complex_match_finish_reveal", {
          p_user: uid,
          p_match: match.id,
          p_first_reveal_user: offlineFirstRevealUser,
        });
        match = await loadMatch(uid, matchId);
      }
      const startTurn = Number(body.start_turn);
      if (!match.state || !Number.isInteger(startTurn) || startTurn < 1 || startTurn > 7
        || startTurn > match.state.turn || !Array.isArray(body.turns) || body.turns.length > 7
        || body.turns.some((turn) => !isComplexPlan(turn))) {
        fail("The saved bot-match turns are invalid.");
      }
      const turns = body.turns as ComplexPlanPlay[][];
      if (match.state.turn - startTurn > turns.length) fail("The saved match is out of sync. Refresh it and retry the upload.", 409);
      for (let index = startTurn - 1; index < startTurn - 1 + turns.length; index += 1) {
        if (index < (match.state?.turn ?? 0) - 1) continue;
        if (match.status !== "planning" || !match.state || match.state.turn !== index + 1) {
          fail("The saved match is out of sync. Refresh it and retry the upload.", 409);
        }
        const plan = turns[index - startTurn + 1];
        const issues = validateComplexPlan(match.state, uid, plan);
        if (issues.length) fail(issues[0]);
        await miniRpc("bf_complex_match_submit", {
          p_user: uid, p_match: match.id, p_version: match.version, p_plan: plan,
        });
        match = await loadMatch(uid, matchId);
        match = await trySubmitBotTurn(uid, match);
        match = await tryResolve(uid, match);
      }
      if (match.status !== "complete") fail("The saved match has not reached its final turn yet.", 409);
      res.json(await view(uid, match));
      return;
    }
    if (action === "draft") {
      let match = await loadMatch(uid, matchId);
      match = await processTurnDeadline(uid, match);
      match = await trySubmitBotTurn(uid, match);
      match = await tryResolve(uid, match);
      if (!match.state || match.status !== "planning") {
        res.json({ saved: false });
        return;
      }
      const plan = body.plan as ComplexPlanPlay[];
      if (!isComplexPlan(plan)) fail("Save a valid set of card placements.");
      const issues = validateComplexPlan(match.state, uid, plan);
      if (issues.length) fail(issues[0]);
      const saved = await miniRpc<boolean>("bf_complex_match_save_draft", {
        p_user: uid, p_match: match.id, p_draft: plan,
      });
      res.json({ saved });
      return;
    }
    if (action === "submit") {
      if (!isComplexPlan(body.plan)) fail("Submit a valid turn plan.");
      let match = await loadMatch(uid, matchId);
      const expectedVersion = Number(body.version);
      if (!Number.isInteger(expectedVersion)) fail("Refresh the match before locking your turn.");
      if (Number.isInteger(expectedVersion) && expectedVersion !== match.version) {
        res.json(await view(uid, match));
        return;
      }
      match = await processTurnDeadline(uid, match);
      match = await trySubmitBotTurn(uid, match);
      match = await tryResolve(uid, match);
      if (Number.isInteger(expectedVersion) && expectedVersion !== match.version) {
        res.json(await view(uid, match));
        return;
      }
      if (match.status === "planning" && (uid === match.host_user_id ? match.host_plan : match.guest_plan)) {
        res.json(await view(uid, match));
        return;
      }
      if (match.status === "complete" || match.status === "forfeited") {
        res.json(await view(uid, match));
        return;
      }
      if (!match.state || match.status !== "planning") fail("This match is not accepting a turn plan.", 409);
      const plan = body.plan as ComplexPlanPlay[];
      const issues = validateComplexPlan(match.state, uid, plan);
      if (issues.length) fail(issues[0]);
      await miniRpc("bf_complex_match_submit", {
        p_user: uid, p_match: match.id, p_version: match.version, p_plan: plan,
      });
      match = await loadMatch(uid, matchId);
      match = await trySubmitBotTurn(uid, match);
      match = await tryResolve(uid, match);
      res.json(await view(uid, match));
      return;
    }
    if (action === "forfeit") {
      const result = await miniRpc("bf_complex_match_forfeit", { p_user: uid, p_match: matchId });
      const forfeited = await loadMatch(uid, matchId);
      if (forfeited.roguelite_run_id) {
        await miniRpc("bf_roguelite_settle_match", { p_match: forfeited.id });
      }
      const match = await loadMatch(uid, matchId);
      res.json({ ...await view(uid, match), result });
      return;
    }
    fail("Unknown Complex Mode action.", 404);
  } catch (error) {
    const status = error instanceof GameError ? error.status : 503;
    res.status(status).json({ error: error instanceof Error ? error.message : "Complex Mode is temporarily unavailable." });
  }
});

export default router;
