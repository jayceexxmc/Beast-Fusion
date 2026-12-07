import { appendComplexDeferredTurnEntry, projectComplexMatchLog, recordComplexTurnHistory, type ComplexTurnHistory } from "./complex-mode-match-log";

export type ComplexStandardRarity = "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythical";
export type ComplexRarity = ComplexStandardRarity | "one_of_one";
export type ComplexLaneId = "left" | "middle" | "right";
export type ComplexPowerChange = { amount: number; sourceId: string; hoardMultiplier?: number };
export type ComplexResolutionPowerChange = {
  instanceId: string;
  ownerId: string;
  lane: ComplexLaneId;
  slot: number;
  amount: number;
  beforePower?: number;
  afterPower?: number;
  sources: ComplexPowerChange[];
};
export type ComplexLaneFactorId =
  | "common_only" | "double_negative" | "no_abilities" | "per_turn_plus_one" | "lowest_wins"
  | "only_five_turns" | "water_plus_two" | "air_plus_two" | "earth_plus_two" | "hidden_lane"
  | "one_card_only" | "turn_seven" | "random_power" | "dead_zone" | "mirror_hall" | "bountiful"
  | "quicksand" | "high_ground" | "elemental_nexus" | "overcrowded" | "no_entry" | "volcanic_vent"
  | "high_tide" | "unstable_ground" | "vault" | "equalizer" | "sanctuary" | "double_tap"
  | "heavyweight_lane" | "no_play" | "uncommon_zone" | "rare_realm" | "epic_citadel"
  | "legendary_spire" | "mythic_sanctuary" | "volatile_terrain" | "crystal_cavern"
  | "cursed_ground" | "frozen_wasteland" | "treasure_grounds" | "free_eden"
  | "stampede" | "fenced_off";

export type ComplexCard = {
  instanceId: string;
  cardId: string;
  name: string;
  rarity: ComplexRarity;
  category: "Animal" | "Fusion" | "Fakimal";
  isGolden?: boolean;
  isMonochrome?: boolean;
  fusionBonus?: number | null;
  fixedPower?: number;
  elements: string[];
  abilityId: string;
  basePower: number;
  currentPower: number;
  miragePowerCopied?: boolean;
  powerRolls?: number[];
  powerChanges?: ComplexPowerChange[];
  ownerId: string;
  lane: ComplexLaneId | null;
  slot: number | null;
  revealed: boolean;
  staged?: boolean;
  pendingReinforcerBonuses?: { sourceInstanceId: string; amount: number }[];
  abilityTriggered: boolean;
  choices?: Record<string, unknown>;
  abilityActive: boolean;
  destroyed: boolean;
  immune: boolean;
  protected: boolean;
  submergedUntilTurn: number | null;
  revealedTurn: number | null;
  concealedAfterMatch?: boolean;
  movedTurn?: number;
  grouperPower?: number;
  synergyLinkPower?: number;
  moveLockedUntilTurn?: number;
  status?: string;
  disguise?: { cardId: string; name: string; rarity: ComplexRarity; elements: string[] };
  lastTargetedTurn?: number;
  camouflageBlockedTurn?: number;
  thickSkinGainTurn?: number;
  escapeArtistUsed?: boolean;
  catalystUsed?: boolean;
  regenerated?: boolean;
  destroyedTurn?: number;
  destructionFx?: "none";
  executionTargetInstanceId?: string;
  nullificationCount?: number;
  playDeadUsed?: boolean;
  playDeadActivatedTurn?: number;
  pursuitTargetLane?: ComplexLaneId;
  pursuitAvailableTurn?: number;
  soarAvailableTurn?: number;
  echolocationAvailableTurn?: number;
  venomTargetId?: string;
  kamoflaugeRevealed?: boolean;
  puffAwayAvailableTurn?: number;
  bigStepAvailableTurn?: number;
  windSlicerMoveCount?: number;
  autotomySourceInstanceId?: string;
  autotomyOriginLane?: ComplexLaneId;
  autotomyOriginSlot?: number;
  autotomyMoved?: boolean;
  assimilationTargetInstanceId?: string;
  assimilationOriginalOwnerId?: string;
  assimilationOriginalLane?: ComplexLaneId;
  assimilationOriginalSlot?: number;
  possessionTarget?: {
    instanceId: string;
    cardId: string;
    name: string;
    rarity: ComplexRarity;
    category: "Animal" | "Fusion" | "Fakimal";
    elements: string[];
    abilityId: string;
    basePower: number;
    currentPower: number;
    ownerId: string;
    lane: ComplexLaneId;
    slot: number;
    revealed: boolean;
  };
  possessionPhasmos?: {
    cardId: string;
    name: string;
    rarity: ComplexRarity;
    category: "Animal" | "Fusion" | "Fakimal";
    elements: string[];
    basePower: number;
    currentPower: number;
  };
};

export type ComplexPlanPlay = {
  action?: "play" | "move";
  instance_id: string;
  lane: ComplexLaneId;
  slot: number;
  choices?: Record<string, unknown>;
};

export type ComplexPlayerState = {
  userId: string;
  deck: ComplexCard[];
  hand: string[];
  drawPile: string[];
  discarded: string[];
  commanderPlayedThisTurn: boolean;
  mythicalCommanderPlayedThisTurn?: boolean;
  locked: boolean;
  hasDrawBonus: boolean;
};

export type ComplexLaneState = {
  id: ComplexLaneId;
  factor: ComplexLaneFactorId;
  unstableGroundTurn?: number;
  slotsByPlayer: Record<string, number>;
  firstPlayedBy: string[];
  deadZonePlayers?: string[];
  spikeTrapOwners: string[];
  spikeTrapDamage?: number[];
  highGroundOwners: string[];
  mirrorHallPlayers: string[];
  mirrorHallTriggered?: boolean;
};

export type ComplexGameState = {
  phase: "planning" | "complete";
  ruleset?: "standard" | "roguelite";
  turn: number;
  turnLimit: 5 | 6 | 7;
  turnLimitConflict: boolean;
  firstRevealPlayerId: string;
  revealOrderChooserId?: string;
  players: [ComplexPlayerState, ComplexPlayerState];
  lanes: [ComplexLaneState, ComplexLaneState, ComplexLaneState];
  board: ComplexCard[];
  destroyed: ComplexCard[];
  events: string[];
  pendingCatalystChoices?: {
    ownerId: string;
    sourceInstanceId: string;
    sourceName: string;
    turn: number;
  }[];
  pendingCatalystTurn?: {
    turn: number;
    destroyedCardsBefore: number;
    playedCardsByPlayer: Record<string, number>;
    firstRevealPlayerId: string;
    beforeState: ComplexGameState;
    turnEnded?: boolean;
    completed?: boolean;
  };
  matchHistory?: ComplexTurnHistory[];
  resolutionSteps?: ComplexResolutionStep[];
  rngSeed: number;
  winnerUserId: string | null;
  result: { winner: string | null; laneTotals: Record<string, Record<string, number>> } | null;
  bonusActionsByPlayer?: Record<string, number>;
  turnActionBonusesByPlayer?: Record<string, Record<number, number>>;
  freeCardPlaysByPlayer?: Record<string, Record<number, number>>;
  drawBonusesByPlayer?: Record<string, Record<number, number>>;
  actionPenaltiesByPlayer?: Record<string, number>;
  unavailableCardIds?: Record<string, string[]>;
  unavailableInstanceIdsByPlayer?: Record<string, string[]>;
  lastPlayedAbilityByPlayer?: Record<string, string>;
  lastPlayedInstanceByPlayer?: Record<string, string>;
  roguelite?: {
    level: number;
    boss: boolean;
    opponentName: string;
    opponentAvatarPath?: string | null;
    opponentAvatarBorder?: string | null;
    opponentAvatarHat?: string | null;
    playerUserId: string;
    bossArchetype?: string | null;
    playerRelics: { id: string; name: string; description: string }[];
     botRelics?: { id: string; name: string; description: string }[];
    cursedRelics?: { id: string; name: string; description: string }[];
    blockedPlayerRelic?: { id: string; name: string } | null;
    usedRelics?: string[];
    destroyedCardCount?: number;
    earthshakerLane?: ComplexLaneId | null;
    lockedLane?: ComplexLaneId | null;
    laneLockTarget?: ComplexLaneId | null;
    scoutedCard?: { name: string; rarity: ComplexRarity; power: number; elements: string[] } | null;
    temporaryWillInstanceIds?: string[];
     laneSpecialistLaneByPlayer?: Record<string, ComplexLaneId>;
     finalStandActiveByPlayer?: Record<string, boolean>;
     lastPlayedInstanceByPlayer?: Record<string, string>;
     cardsPlayedThisTurnByPlayer?: Record<string, number>;
     abilityActivationInstancesByPlayer?: Record<string, string[]>;
     unusedPlayActionsByPlayer?: Record<string, number>;
     destroyedTurnByInstance?: Record<string, number>;
  };
};

export function randomizeCardAbilities(
  cards: Array<{ abilityId: string; immune: boolean }>,
  abilityPool: string[],
  random: () => number = Math.random,
) {
  if (!abilityPool.length) throw new Error("No abilities are available to randomize.");
  for (const card of cards) {
    const index = Math.min(abilityPool.length - 1, Math.floor(random() * abilityPool.length));
    card.abilityId = abilityPool[index];
    card.immune = card.abilityId === "immune";
  }
}

export function chooseRogueliteRelicToBlock(
  relics: readonly { id: string; name: string; description: string }[],
  random: () => number = Math.random,
): { id: string; name: string } | null {
  if (relics.length === 0) return null;
  const index = Math.max(0, Math.min(relics.length - 1, Math.floor(random() * relics.length)));
  return { id: relics[index].id, name: relics[index].name };
}

export type ComplexResolutionStep = {
  kind: "stage" | "play" | "move" | "turn_end";
  turn: number;
  actorUserId: string | null;
  cardInstanceId: string | null;
  lane: ComplexLaneId | null;
  cards: ComplexCard[];
  board: ComplexCard[];
  lanes: [ComplexLaneState, ComplexLaneState, ComplexLaneState];
  hands: Record<string, string[]>;
  drawCounts: Record<string, number>;
  laneTotals: Record<string, Record<string, number>>;
  powerChanges: ComplexResolutionPowerChange[];
  events: string[];
};

const lanes: ComplexLaneId[] = ["left", "middle", "right"];
const startingHandSize = 2;
const factorIds: ComplexLaneFactorId[] = [
  "common_only", "double_negative", "no_abilities", "per_turn_plus_one", "lowest_wins",
  "only_five_turns", "water_plus_two", "air_plus_two", "earth_plus_two", "hidden_lane",
  "one_card_only", "turn_seven", "random_power", "dead_zone", "mirror_hall", "bountiful",
  "quicksand", "high_ground", "elemental_nexus", "overcrowded", "no_entry", "volcanic_vent",
  "high_tide", "unstable_ground", "vault", "equalizer", "sanctuary", "double_tap",
  "heavyweight_lane", "no_play", "uncommon_zone", "rare_realm", "epic_citadel",
  "legendary_spire", "mythic_sanctuary", "volatile_terrain", "crystal_cavern",
  "cursed_ground", "frozen_wasteland", "treasure_grounds", "free_eden",
  "stampede", "fenced_off",
];
const abilityLimits: Record<string, number> = {
  zombificate: 1, geyser: 2, agile: 2, tithe: 4, consumer: 1, mirage: 1, rally: 2,
};
const laneLimits: Record<string, number> = { heavy: 1, mimicry: 1, zombificate: 1 };

export function resolveComplexTurnLimit(factors: ComplexLaneFactorId[]): { turnLimit: 5 | 6 | 7; conflict: boolean } {
  const hasFiveTurnFactor = factors.includes("only_five_turns");
  const hasTurnSevenFactor = factors.includes("turn_seven");
  return {
    turnLimit: hasFiveTurnFactor ? 5 : hasTurnSevenFactor ? 7 : 6,
    conflict: hasFiveTurnFactor && hasTurnSevenFactor,
  };
}

const abilityIds = new Set([
  "herd","pack_leader","allogenic","hoard","nullified","sprayer","grouper","devour","consumer","protector",
  "brooder","klepto","mimicry","thanatosis","autotomy","batesian_mimicry","decoy","healer","forager","crusher",
  "pack","leech","farmer","zombificate","torpor","poisonous","commander","pronking","traveler","blast",
  "supporter","eco_builder","carrion","immune","overclock","phase","vampiric","sentry","catalyst","mirage",
  "resonant","synergy_link","submerged","geyser","overburden","tithe","reclaim","spike_trap",
  "magnetize","overgrowth","ambusher","berserk","reinforcer","opportunist","blood_pact","predator",
  "shell","thick_skin","intimidate","pack_hunter","lone_hunter","colony","alpha","ambush","pursuit","scavenge",
  "camouflage","escape_artist","regenerate","venomous","toxic","sting","agile","migratory","territorial","trample",
  "massive","heavy","soar","dive","inflate","play_dead","zap","echolocation","lickback","freeze",
  "vore","resurrect","execution","shove","nip_the_bud","tidal_splash","eruption","puff_away",
  "starry_way","assimilation","possession","big_step","kings_decree","stardust","kamoflauge",
  "grav_shift","beam_blast","wind_slicer","comet_strike","rally","none",
]);
const fakimalOnlyAbilityIds = new Set([
  "freeze","nip_the_bud","tidal_splash","eruption","puff_away","starry_way","assimilation",
  "possession","big_step","kings_decree","stardust","kamoflauge","grav_shift","beam_blast","wind_slicer","comet_strike",
]);
const rarityDice: Record<ComplexStandardRarity, number> = { common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5, mythical: 6 };
const executionRarityBonus: Record<ComplexStandardRarity, number> = {
  common: 1, uncommon: 2, rare: 3, epic: 4, legendary: 5, mythical: 6,
};
const MAX_MYTHICAL_CARDS_PER_DECK = 2;
const rarityFactors: Partial<Record<ComplexLaneFactorId, ComplexRarity>> = {
  common_only: "common", uncommon_zone: "uncommon", rare_realm: "rare",
  epic_citadel: "epic", legendary_spire: "legendary", mythic_sanctuary: "mythical",
};

function roll(state: ComplexGameState, max: number): number {
  state.rngSeed = (Math.imul(state.rngSeed, 1664525) + 1013904223) >>> 0;
  return state.rngSeed % max;
}

function seededShuffle<T>(items: T[], state: ComplexGameState): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = roll(state, i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function chooseLaneFactors(
  state: ComplexGameState,
  excludedFactors: ReadonlySet<string> = new Set(),
): [ComplexLaneFactorId, ComplexLaneFactorId, ComplexLaneFactorId] {
  const chosen: ComplexLaneFactorId[] = [];
  let hasRarityRestriction = false;
  for (const factor of seededShuffle(factorIds, state)) {
    if (excludedFactors.has(factor)) continue;
    if (rarityFactors[factor]) {
      if (hasRarityRestriction) continue;
      hasRarityRestriction = true;
    }
    chosen.push(factor);
    if (chosen.length === 3) break;
  }
  if (chosen.length !== 3) throw new Error("Could not generate three unique lane factors.");
  return chosen as [ComplexLaneFactorId, ComplexLaneFactorId, ComplexLaneFactorId];
}

export type ComplexCardInput = {
  cardId: string;
  name: string;
  rarity: ComplexRarity;
  isGolden?: boolean;
  isMonochrome?: boolean;
  fusionBonus?: number | null;
  fixedPower?: number;
  elements: string[];
  abilityId: string;
  category: "Animal" | "Fusion" | "Fakimal";
};

export function createComplexState(
  firstUser: string,
  secondUser: string,
  firstDeck: ComplexCardInput[],
  secondDeck: ComplexCardInput[],
  seed = Date.now() >>> 0,
  options: { ruleset?: "standard" | "roguelite"; avoidLaneFactors?: string[] } = {},
): ComplexGameState {
  if (!firstUser || !secondUser || firstUser === secondUser) throw new Error("Complex Mode needs two different players.");
  if (firstDeck.length !== 16 || secondDeck.length !== 16) throw new Error("Each player must use a valid 16-card Complex Mode deck.");
  const state: ComplexGameState = {
    ruleset: options.ruleset ?? "standard",
    phase: "planning", turn: 1, turnLimit: 6, turnLimitConflict: false,
    firstRevealPlayerId: firstUser, revealOrderChooserId: firstUser, players: [] as unknown as ComplexGameState["players"],
    lanes: [] as unknown as ComplexGameState["lanes"], board: [], destroyed: [], events: [],
    rngSeed: seed || 1, winnerUserId: null, result: null,
  };
  const player = (userId: string, definitions: ComplexCardInput[]): ComplexPlayerState => {
    const abilities = new Map<string, number>();
    const rarityCounts = new Map<string, number>();
    const tripleFusionCounts = new Map<string, number>();
    let goldenCount = 0;
    let monochromeCount = 0;
    if (state.ruleset !== "roguelite" && new Set(definitions.map((definition) => definition.cardId)).size !== definitions.length) {
      throw new Error("A Complex Mode deck cannot contain duplicate cards.");
    }
    for (const definition of definitions) {
      if (definition.fusionBonus != null
        && (definition.category !== "Fusion" || !Number.isInteger(definition.fusionBonus)
          || definition.fusionBonus < 1 || definition.fusionBonus > 6)) {
        throw new Error(`${definition.name} has an invalid Fusion Bonus.`);
      }
      if (definition.fixedPower != null) {
        if (state.ruleset !== "roguelite") {
          throw new Error(`${definition.name} has fixed Power reserved for Rogue Run.`);
        }
        if (!Number.isInteger(definition.fixedPower) || definition.fixedPower < 1 || definition.fixedPower > 30) {
          throw new Error(`${definition.name} has an invalid fixed Power.`);
        }
      }
      if (definition.isGolden && definition.isMonochrome) {
        throw new Error(`${definition.name} cannot be both Golden and Monochrome.`);
      }
      if (definition.isGolden) goldenCount += 1;
      if (definition.isMonochrome) monochromeCount += 1;
      if (!abilityIds.has(definition.abilityId)) throw new Error(`${definition.name} has no valid Complex Mode ability.`);
      if (state.ruleset !== "roguelite" && definition.rarity === "one_of_one" && definition.category !== "Fakimal") {
        throw new Error(`${definition.name} uses the 1/1 rarity, which is reserved for Fakimals.`);
      }
      if (fakimalOnlyAbilityIds.has(definition.abilityId) && definition.category !== "Fakimal") {
        throw new Error(`${definition.abilityId.replaceAll("_", " ")} is reserved for Fakimals.`);
      }
      abilities.set(definition.abilityId, (abilities.get(definition.abilityId) ?? 0) + 1);
      if (definition.rarity !== "one_of_one") {
        if (!(definition.rarity in rarityDice)) throw new Error(`${definition.name} has an unsupported Complex Mode rarity.`);
        rarityCounts.set(definition.rarity, (rarityCounts.get(definition.rarity) ?? 0) + 1);
      }
      if (definition.category === "Fusion" && definition.rarity !== "one_of_one" && new Set(definition.elements).size === 3) {
        tripleFusionCounts.set(definition.rarity, (tripleFusionCounts.get(definition.rarity) ?? 0) + 1);
      }
    }
    if (state.ruleset !== "roguelite") {
      if (goldenCount > 1) throw new Error("A Complex Mode deck may contain at most one Golden card.");
      if (monochromeCount > 1) throw new Error("A Complex Mode deck may contain at most one Monochrome card.");
      const fours = [...rarityCounts.values()].filter((count) => count === 4).length;
      if (fours > 1 || [...rarityCounts.values()].some((count) => count > 4)) throw new Error("The deck exceeds its rarity limits.");
      if ((rarityCounts.get("mythical") ?? 0) > MAX_MYTHICAL_CARDS_PER_DECK) {
        throw new Error(`A Complex Mode deck may contain at most ${MAX_MYTHICAL_CARDS_PER_DECK} Mythical cards.`);
      }
      const overTripleRarity = [...tripleFusionCounts].find(([, count]) => count > 1);
      if (overTripleRarity) throw new Error(`Only one triple-element Fusion is allowed in the ${overTripleRarity[0]} rarity tier.`);
    }
    for (const [id, limit] of Object.entries(abilityLimits)) {
      if ((state.ruleset !== "roguelite" || id === "mirage") && (abilities.get(id) ?? 0) > limit) {
        throw new Error(`${id} is limited to ${limit} per deck.`);
      }
    }
    const deck = definitions.map((definition, index): ComplexCard => {
      const diceCount = definition.fixedPower != null
        ? 0
        : definition.rarity === "one_of_one"
          ? roll(state, 4) + 3
          : rarityDice[definition.rarity];
      const rolls = Array.from({ length: diceCount }, () => roll(state, 4) + 1);
      const fusionBonus = definition.category === "Fusion" ? definition.fusionBonus ?? 0 : 0;
      const cardPower = definition.fixedPower ?? rolls.reduce((sum, value) => sum + value, 0);
      return {
        ...definition, instanceId: `${userId}:${index}`, ownerId: userId,
        powerRolls: rolls,
        basePower: cardPower + fusionBonus,
        currentPower: cardPower + fusionBonus,
        powerChanges: [],
        lane: null, slot: null, revealed: false, abilityActive: true,
        destroyed: false, abilityTriggered: false, immune: definition.abilityId === "immune",
        protected: false, submergedUntilTurn: null, revealedTurn: null,
      };
    });
    const shuffled = seededShuffle(deck, state);
    return {
      userId, deck: shuffled, hand: shuffled.slice(0, startingHandSize).map((card) => card.instanceId),
      drawPile: shuffled.slice(startingHandSize).map((card) => card.instanceId), discarded: [],
      commanderPlayedThisTurn: false, mythicalCommanderPlayedThisTurn: false, locked: false, hasDrawBonus: false,
    };
  };
  state.players = [player(firstUser, firstDeck), player(secondUser, secondDeck)];
  state.revealOrderChooserId = roll(state, 2) === 0 ? firstUser : secondUser;
  state.firstRevealPlayerId = state.revealOrderChooserId;
  const chosenFactors = chooseLaneFactors(state, new Set(options.avoidLaneFactors ?? []));
  const turnLimit = resolveComplexTurnLimit(chosenFactors);
  state.turnLimit = turnLimit.turnLimit;
  state.turnLimitConflict = turnLimit.conflict;
  state.lanes = lanes.map((id, index) => {
    const factor = chosenFactors[index];
    return {
      id,
      factor,
      ...(factor === "unstable_ground" ? { unstableGroundTurn: roll(state, turnLimit.turnLimit) + 1 } : {}),
      slotsByPlayer: Object.fromEntries(state.players.map((p) => [p.userId, 4 + (factor === "overcrowded" ? 1 : 0)])),
      firstPlayedBy: [], deadZonePlayers: [], spikeTrapOwners: [], spikeTrapDamage: [], highGroundOwners: [], mirrorHallPlayers: [],
    };
  }) as unknown as ComplexGameState["lanes"];
  state.events.push(`Match started. Lane factors: ${state.lanes.map((lane) => `${lane.id}: ${lane.factor}`).join("; ")}.`);
  for (const lane of state.lanes) if (lane.factor === "unstable_ground" && lane.unstableGroundTurn) {
    state.events.push(`Unstable Ground triggers at the end of Turn ${lane.unstableGroundTurn}.`);
  }
  if (state.turnLimitConflict) state.events.push("Both Only 5 Turns and Turn 7 are active; the match ends after Turn 5.");
  state.events.push(...drawForTurn(state));
  return state;
}

export function actionsAvailable(turn: number, commander = false, bonus = 0, penalty = 0, fixedAllowance?: number): number {
  if (fixedAllowance != null) return Math.max(1, Math.floor(fixedAllowance));
  const normal = turn === 1 ? 2
    : turn === 2 || turn === 3 ? 1
      : turn === 7 ? 3
        : turn % 2 === 0 ? 2 : 1;
  return Math.max(1, normal + (commander ? 1 : 0) + Math.max(0, Math.floor(bonus)) - Math.max(0, Math.floor(penalty)));
}

export function commanderGrantsCurrentTurnAction(card: { abilityId: string; rarity: string } | undefined): boolean {
  return card?.abilityId === "commander" && card.rarity !== "mythical";
}

export function complexCardPlayActionCost(factor: string, abilityId: string): number {
  if (factor === "free_eden" || abilityId === "agile") return 0;
  return 1 + (factor === "heavyweight_lane" && abilityId !== "phase" ? 1 : 0);
}

function cardFor(state: ComplexGameState, playerId: string, id: string): ComplexCard | undefined {
  return state.board.find((card) => card.instanceId === id && card.ownerId === playerId)
    ?? state.players.find((player) => player.userId === playerId)?.deck.find((card) => card.instanceId === id);
}
function laneFor(state: ComplexGameState, id: ComplexLaneId): ComplexLaneState {
  return state.lanes.find((lane) => lane.id === id)!;
}
function side(state: ComplexGameState, lane: ComplexLaneId, userId: string) {
  return state.board.filter((card) => !card.destroyed && card.lane === lane && card.ownerId === userId);
}
function resolvedSide(state: ComplexGameState, lane: ComplexLaneId, userId: string) {
  return side(state, lane, userId).filter((card) => !card.staged);
}
function enemy(state: ComplexGameState, userId: string) { return state.players.find((player) => player.userId !== userId)!.userId; }
function laneScore(state: ComplexGameState, laneId: ComplexLaneId, userId: string) {
  return laneFor(state, laneId).factor === "stampede"
    ? resolvedSide(state, laneId, userId).length
    : laneTotal(state, laneId, userId);
}
function laneWinner(state: ComplexGameState, laneId: ComplexLaneId) {
  const [firstPlayer, secondPlayer] = state.players;
  const firstSide = resolvedSide(state, laneId, firstPlayer.userId);
  const secondSide = resolvedSide(state, laneId, secondPlayer.userId);
  if (laneFor(state, laneId).factor === "lowest_wins") {
    if (firstSide.length === 0 && secondSide.length === 0) return null;
    if (firstSide.length === 0) return secondPlayer.userId;
    if (secondSide.length === 0) return firstPlayer.userId;
  }
  const firstScore = laneScore(state, laneId, firstPlayer.userId);
  const secondScore = laneScore(state, laneId, secondPlayer.userId);
  if (firstScore === secondScore) return null;
  return laneFor(state, laneId).factor === "lowest_wins"
    ? firstScore < secondScore ? firstPlayer.userId : secondPlayer.userId
    : firstScore > secondScore ? firstPlayer.userId : secondPlayer.userId;
}
function isLaneWinning(state: ComplexGameState, laneId: ComplexLaneId, userId: string) {
  return laneWinner(state, laneId) === userId;
}
function openSlots(state: ComplexGameState, laneId: ComplexLaneId, userId: string) {
  const lane = laneFor(state, laneId), used = new Set(side(state, laneId, userId).map((card) => card.slot));
  if (lane.factor === "one_card_only" && used.size > 0) return [];
  const base=lane.slotsByPlayer[userId]??4;
  const capacity=state.roguelite?.playerUserId===userId&&hasRogueliteRelic(state,"cramped_battlefield")?Math.min(4,base):base;
  return Array.from({ length: capacity }, (_, i) => i).filter((slot) => !used.has(slot));
}
function active(card: ComplexCard | undefined) {
  return !!card && !card.destroyed && card.abilityActive && card.abilityId !== "none";
}
function activeIn(state: ComplexGameState, card: ComplexCard | undefined) {
  if (!active(card) || card!.staged || abilityBlocked(state, card!)) return false;
  if (state.roguelite?.playerUserId === card!.ownerId
    && state.turn < 2
    && state.roguelite.cursedRelics?.some((relic) => relic.id === "locked_potential")) return false;
   if (state.roguelite?.playerUserId === card!.ownerId && state.turn >= 4
    && hasPlayerCurse(state,"cursed_scroll")) return false;
  return !(card!.lane && !card!.revealed && laneFor(state, card!.lane).factor === "hidden_lane" && card!.abilityId !== "batesian_mimicry");
}
function activeForReclaim(state: ComplexGameState, card: ComplexCard | undefined) {
  return activeIn(state, card);
}
export function getCatalystChoiceLanes(state: ComplexGameState, userId: string): ComplexLaneId[] {
  return lanes.filter((laneId) => side(state, laneId, userId).some((card) =>
    card.abilityId !== "catalyst" && activeIn(state, card),
  ));
}
export function getEcoBuilderChoiceFactors(state: ComplexGameState, laneId: ComplexLaneId): ComplexLaneFactorId[] {
  const currentLane = laneFor(state, laneId);
  const anotherRarityRestriction = state.lanes.some((lane) => lane.id !== laneId && rarityFactors[lane.factor]);
  return factorIds.filter((id) => id !== currentLane.factor && !(anotherRarityRestriction && rarityFactors[id]));
}
export function hasActiveComplexEcholocation(state: ComplexGameState, userId: string) {
  return state.board.some((card) =>
    card.ownerId === userId
      && card.abilityId === "echolocation"
      && card.echolocationAvailableTurn !== undefined
      && card.echolocationAvailableTurn <= state.turn
      && activeIn(state, card),
  );
}
export function getComplexEcholocationSecondPlayerId(state: ComplexGameState) {
  const activeOwners = state.players
    .filter((player) => hasActiveComplexEcholocation(state, player.userId))
    .map((player) => player.userId);
  if (activeOwners.length <= 1) return activeOwners[0] ?? null;
  const normalSecondPlayerId = state.players.find((player) => player.userId !== state.firstRevealPlayerId)?.userId;
  return normalSecondPlayerId && activeOwners.includes(normalSecondPlayerId)
    ? normalSecondPlayerId
    : activeOwners[0];
}
function hasRogueliteRelic(state: ComplexGameState, id: string, ownerId = state.roguelite?.playerUserId) {
  if (!state.roguelite || !ownerId) return false;
  if (ownerId === state.roguelite.playerUserId) {
    const ownsRelic = state.roguelite.blockedPlayerRelic?.id !== id
      && state.roguelite.playerRelics.some((relic) => relic.id === id);
    return ownsRelic || hasPlayerCurse(state, id);
  }
  return state.roguelite.botRelics?.some((relic) => relic.id === id) ?? false;
}
function hasPlayerCurse(state: ComplexGameState, id: string) {
  return state.roguelite?.cursedRelics?.some((relic) => relic.id === id) ?? false;
}
function useRogueliteOnce(state: ComplexGameState, key: string) {
  if (!state.roguelite) return false;
  state.roguelite.usedRelics ??= [];
  if (state.roguelite.usedRelics.includes(key)) return false;
  state.roguelite.usedRelics.push(key);
  return true;
}
function markAutotomyTokenMoved(card: ComplexCard) {
  if (card.cardId === "autotomy-token") card.autotomyMoved = true;
}
function consolidateAutotomyTokens(state: ComplexGameState, ownerId: string) {
  const tokens = state.board.filter((card) =>
    card.cardId === "autotomy-token"
    && !card.destroyed
    && !card.autotomyMoved
    && card.ownerId === ownerId
    && card.lane !== null
    && (card.autotomyOriginLane === undefined || card.autotomyOriginLane === card.lane)
    && (card.autotomyOriginSlot === undefined || card.autotomyOriginSlot === card.slot),
  );
  const protectedToken = tokens.find((card) => isMythicalAutotomyToken(state, card));
  if (protectedToken) return protectedToken;
  const token = tokens[0];
  if (!token) return null;
  for (const duplicate of tokens.slice(1)) {
    token.currentPower += duplicate.currentPower;
    token.powerChanges = [...(token.powerChanges ?? []), ...(duplicate.powerChanges ?? [])];
  }
  if (tokens.length > 1) {
    const duplicateIds = new Set(tokens.slice(1).map((duplicate) => duplicate.instanceId));
    state.board = state.board.filter((card) => !duplicateIds.has(card.instanceId));
  }
  return token;
}
function isMythicalAutotomyToken(state: ComplexGameState, card: ComplexCard) {
  return card.cardId === "autotomy-token" && card.rarity === "mythical";
}
function returnToHand(state: ComplexGameState, card: ComplexCard, reason: string, fromDestruction = false) {
  if (isMythicalAutotomyToken(state, card)) return;
  const owner = state.players.find((player) => player.userId === card.ownerId);
  if (!owner || owner.hand.includes(card.instanceId)) return;
  markAutotomyTokenMoved(card);
  card.lane = null;
  card.slot = null;
  card.staged = false;
  card.destroyed = false;
  card.revealed = false;
  card.abilityActive = true;
  card.abilityTriggered = false;
  card.protected = false;
  owner.discarded = owner.discarded.filter((instanceId) => instanceId !== card.instanceId);
  state.board = state.board.filter((item) => item.instanceId !== card.instanceId);
  state.destroyed = state.destroyed.filter((item) => item.instanceId !== card.instanceId);
  owner.hand.push(card.instanceId);
  if (fromDestruction && hasRogueliteRelic(state, "evolutionary_memory", card.ownerId)) {
    const destroyedAt = state.roguelite?.destroyedTurnByInstance?.[card.instanceId] ?? state.turn;
    const passedTurns = Math.max(0, state.turn - destroyedAt);
    if (passedTurns) modify(state, card, passedTurns, undefined, { sourceId: "evolutionary_memory" });
  }
  if (state.roguelite?.destroyedTurnByInstance) delete state.roguelite.destroyedTurnByInstance[card.instanceId];
  state.events.push(`${card.name} returned to hand${reason ? ` with ${reason}` : ""}.`);
}
function nullifyAbility(state: ComplexGameState, target: ComplexCard) {
  if (!target.abilityActive || target.abilityId === "none") return false;
  if (target.abilityId === "decoy" && target.rarity === "mythical") {
    state.events.push(`${target.name}'s Mythical Decoy resisted nullification.`);
    return false;
  }
  if (hasRogueliteRelic(state, "iron_resolve", target.ownerId)
    && !useRogueliteOnce(state, `iron_resolve:${target.ownerId}:${target.instanceId}`)) {
    state.events.push(`${target.name}'s ability resisted another nullification.`);
    return false;
  }
  target.abilityActive = false;
  target.nullificationCount = (target.nullificationCount ?? 0) + 1;
  target.protected = false;
  if (target.abilityId === "immune") target.immune = false;
  if (target.abilityId === "pack" && target.rarity !== "mythical") {
    const marker = target.instanceId.indexOf(":pack:");
    const familyId = marker < 0 ? target.instanceId : target.instanceId.slice(0, marker);
    const clonePrefix = `${familyId}:pack:`;
    const isPackClone = (instanceId: string) => instanceId.startsWith(clonePrefix);
    const cloneIds = new Set([
      ...state.board.filter((card) => isPackClone(card.instanceId)).map((card) => card.instanceId),
      ...state.destroyed.filter((card) => isPackClone(card.instanceId)).map((card) => card.instanceId),
    ]);
    if (cloneIds.size) {
      state.board = state.board.filter((card) => !cloneIds.has(card.instanceId));
      state.destroyed = state.destroyed.filter((card) => !cloneIds.has(card.instanceId));
      for (const player of state.players) {
        player.deck = player.deck.filter((card) => !cloneIds.has(card.instanceId));
        player.hand = player.hand.filter((instanceId) => !isPackClone(instanceId));
        player.drawPile = player.drawPile.filter((instanceId) => !isPackClone(instanceId));
        player.discarded = player.discarded.filter((instanceId) => !isPackClone(instanceId));
      }
      state.events.push(`${target.name}'s Pack copies disappeared after nullification.`);
    }
  }
  return true;
}
function canTarget(state: ComplexGameState, card: ComplexCard, includeStaged = false) {
  if (card.destroyed || card.submergedUntilTurn === state.turn || (card.staged && !includeStaged)) return false;
  const factor = card.lane ? laneFor(state, card.lane).factor : null;
  return factor !== "vault";
}
function hasFinishImmunity(card: ComplexCard) {
  return Boolean(card.isGolden || card.isMonochrome);
}
function canAbilityTarget(state: ComplexGameState, source: ComplexCard, target: ComplexCard, includeStaged = false) {
  return canTarget(state, target, includeStaged)
    && (source.ownerId === target.ownerId || !hasFinishImmunity(target));
}
export function getComplexNullifierTargets(
  state: ComplexGameState,
  source: ComplexCard,
  laneId: ComplexLaneId,
) {
  const visibleEnemies = resolvedSide(state, laneId, enemy(state, source.ownerId))
    .filter((target) => canAbilityTarget(state, source, target) && target.revealed);
  const activeDecoys = visibleEnemies.filter((target) =>
    activeIn(state, target) && target.abilityId === "decoy",
  );
  return (activeDecoys.length ? activeDecoys : visibleEnemies)
    .filter((target) => activeIn(state, target)
      && target.abilityId !== "none"
      && !(target.abilityId === "decoy" && target.rarity === "mythical"));
}
function abilityBlocked(state: ComplexGameState, card: ComplexCard) {
  if (!card.lane) return false;
  const factor = laneFor(state, card.lane).factor;
  if (factor === "no_abilities"
    && state.players.find((player) => player.userId === card.ownerId)?.hand.includes(card.instanceId)) {
    return false;
  }
  return factor === "no_abilities";
}
function interceptEnemyAbility(state: ComplexGameState, target: ComplexCard, source?: ComplexCard, reflect?: () => void) {
  if (!source) return false;
  if (target.abilityId === "inflate" && activeIn(state, target)) {
    modify(state, target, target.rarity === "mythical" ? 4 : 3, target, { sourceId: "inflate", skipInterception: true });
    state.events.push(`${target.name} inflated instead of being targeted.`);
    return true;
  }
  if (source.ownerId === target.ownerId) return false;
  if (hasFinishImmunity(target)) return true;
  const activeKamoflauge = target.abilityId === "kamoflauge"
    && active(target)
    && !target.staged
    && !abilityBlocked(state, target);
  if (!activeIn(state, target) && !activeKamoflauge) return false;
  target.lastTargetedTurn = state.turn;
  if (target.abilityId === "camouflage" && target.camouflageBlockedTurn !== state.turn) {
    target.camouflageBlockedTurn = state.turn;
    modify(state, target, target.rarity === "mythical" ? 3 : 2, target, {
      sourceId: "camouflage",
      skipInterception: true,
    });
    state.events.push(`${target.name} evaded an enemy ability.`);
    return true;
  }
  if (target.abilityId === "kamoflauge") {
    const firstTarget = !target.kamoflaugeRevealed;
    target.kamoflaugeRevealed = true;
    reflect?.();
    state.events.push(firstTarget
      ? `${target.name}'s Kamoflauge was revealed and reflected an enemy ability.`
      : `${target.name}'s Kamoflauge reflected an enemy ability.`);
    return true;
  }
  return false;
}
function triggerLickback(state: ComplexGameState, source: ComplexCard) {
  if (!source.lane || !activeIn(state, source) || source.abilityId !== "lickback") return;
  const laneEnemies = side(state, source.lane, enemy(state, source.ownerId))
    .filter((card) => canAbilityTarget(state, source, card));
  if (source.rarity === "mythical") {
    laneEnemies.forEach((victim) => modify(state, victim, -2, source, { suppressLickBack: true }));
  } else {
    const victim = randomized(state, laneEnemies.filter((card) => card.revealed));
    if (victim) modify(state, victim, -2, source, { suppressLickBack: true });
  }
}
function recordPowerChange(card: ComplexCard, amount: number, sourceId: string, details?: Pick<ComplexPowerChange, "hoardMultiplier">) {
  if (!amount) return;
  card.powerChanges ??= [];
  card.powerChanges.push({ amount, sourceId, ...details });
}
function revealDamagedMirage(card: ComplexCard) {
  if (card.abilityId !== "mirage") return;
  card.status = "damaged";
  if (!card.miragePowerCopied) return;
  const restored = card.basePower - card.currentPower;
  card.currentPower = card.basePower;
  recordPowerChange(card, restored, "mirage");
  card.miragePowerCopied = false;
}
function modify(
  state: ComplexGameState,
  target: ComplexCard,
  delta: number,
  source?: ComplexCard,
  options: { suppressLickBack?: boolean; sourceId?: string; skipInterception?: boolean } = {},
) {
  if (target.status === "frozen") return;
  const isRoguelitePlayer = state.roguelite?.playerUserId === target.ownerId;
  const isEnemyEffect = Boolean(source && source.ownerId !== target.ownerId);
  if (isEnemyEffect && hasFinishImmunity(target)) return;
  if (isRoguelitePlayer && isEnemyEffect && hasRogueliteRelic(state, "protective_shell")
    && useRogueliteOnce(state, "protective_shell")) return;
  if (isRoguelitePlayer && isEnemyEffect && hasRogueliteRelic(state, "fragile_existence")
    && useRogueliteOnce(state, `fragile_existence:${state.turn}`)) {
    target.currentPower -= 1;
    recordPowerChange(target, -1, "fragile_existence");
    revealDamagedMirage(target);
  }
  if (!options.skipInterception && interceptEnemyAbility(
    state,
    target,
    source,
    source ? () => modify(state, source, delta, target, { ...options, sourceId: "kamoflauge", skipInterception: true }) : undefined,
  )) return;
  if (!source || source.ownerId !== target.ownerId) target.lastTargetedTurn = state.turn;
  const immune = target.abilityId === "immune" ? activeIn(state, target) : target.immune;
  if (target.destroyed || immune || target.abilityId === "thanatosis") return;
  if (delta > 0 && isMythicalAutotomyToken(state, target)) return;
  let amount = delta;
  if (isRoguelitePlayer && amount > 0) {
    if (hasRogueliteRelic(state, "weakening_hex")) amount = Math.max(0, amount - 1);
    if (hasRogueliteRelic(state, "cracked_mirror")) amount = Math.floor(amount / 2);
    if (hasRogueliteRelic(state, "gravity_seal") && target.basePower <= 5) amount = 0;
  }
  if (amount > 0 && source && source.ownerId === target.ownerId && source.abilityId !== "none"
    && options.sourceId !== "ability_amplifier"
    && hasRogueliteRelic(state, "ability_amplifier", target.ownerId)
    && useRogueliteOnce(state, `ability_amplifier:${target.ownerId}:${state.turn}`)) {
    amount += 2;
  }
  if (amount < 0 && target.lane) {
    const factor = laneFor(state, target.lane).factor;
    if (factor === "sanctuary") amount = 0;
    else if (activeIn(state, target) && target.abilityId === "torpor") amount = Math.abs(amount);
    else if (factor === "double_negative") amount *= 2;
  }
  if(isRoguelitePlayer&&isEnemyEffect&&amount<0&&hasRogueliteRelic(state,"ruptured_armor")) amount-=1;
  if (amount < 0 && target.lane) {
    const thickSkin = side(state, target.lane, target.ownerId).find((card) =>
      activeIn(state, card) && card.abilityId === "thick_skin");
    if (thickSkin) {
      amount = Math.min(0, amount + 2);
      if (thickSkin.thickSkinGainTurn !== state.turn) {
        thickSkin.thickSkinGainTurn = state.turn;
        modify(state, thickSkin, roll(state, thickSkin.rarity === "mythical" ? 4 : 3) + 1, thickSkin);
      }
    }
    if (amount < 0) {
      const toxicDamage = side(state, target.lane, enemy(state, target.ownerId))
        .filter((card) => activeIn(state, card) && card.abilityId === "toxic")
        .reduce((sum, card) => sum + (card.rarity === "mythical" ? 2 : 1), 0);
      amount -= toxicDamage;
    }
  }
  if(amount<0&&isRoguelitePlayer&&target.status==="death_sentence"&&source&&source.ownerId!==target.ownerId
    &&hasRogueliteRelic(state,"death_sentence")) modify(state,source,2,undefined,{sourceId:"death_sentence"});
  if(amount<0&&isRoguelitePlayer&&hasRogueliteRelic(state,"plague_vessel")&&options.sourceId!=="plague_vessel") {
    const other=randomized(state,state.board.filter((card)=>card.ownerId===target.ownerId&&card!==target&&!card.destroyed));
    if(other)modify(state,other,-1,undefined,{sourceId:"plague_vessel"});
  }
  if(isRoguelitePlayer&&amount<0&&hasRogueliteRelic(state,"iron_hide")&&useRogueliteOnce(state,"iron_hide")) amount=Math.min(0,amount+2);
  let hoardMultiplier = 1;
  if (target.lane) {
    const hoard = side(state, target.lane, target.ownerId).find((card) =>
      activeIn(state, card) && card.abilityId === "hoard");
    if (hoard && (amount > 0 || hoard.rarity !== "mythical")) {
      amount *= 2;
      hoardMultiplier = 2;
    }
  }
  if (isRoguelitePlayer && isEnemyEffect && amount < 0 && hasRogueliteRelic(state, "sturdy_bones")) amount=Math.min(0,amount+1);
  if (isRoguelitePlayer && amount>0 && hasRogueliteRelic(state, "curse_of_frailty")) {
    amount=Math.min(amount,target.basePower-target.currentPower);
  }
  if (amount < 0 && isEnemyEffect && source && source.abilityId !== "none"
    && options.sourceId !== "toxic_catalyst"
    && hasRogueliteRelic(state, "toxic_catalyst", source.ownerId)) {
    amount -= 1;
  }
  if (amount < 0 && isEnemyEffect && source && source.abilityId !== "none"
    && target.elements.includes("Earth")
    && hasRogueliteRelic(state, "earthen_core", target.ownerId)) {
    amount = Math.max(-2, amount);
  }
  if (amount < 0 && activeIn(state, target) && target.abilityId === "autotomy" && target.lane) {
    const tokenOwnerId = enemy(state, target.ownerId);
    const token = consolidateAutotomyTokens(state, tokenOwnerId);
    const tokenSourceId = options.sourceId
      ?? (source && source.instanceId !== target.instanceId ? source.abilityId : "autotomy");
    if (token) {
      token.currentPower += amount;
      recordPowerChange(token, amount, tokenSourceId);
      amount = 0;
    } else {
      const slots = openSlots(state, target.lane, tokenOwnerId);
      if (slots.length) {
        const token: ComplexCard = { ...target,
          instanceId: `${target.instanceId}:autotomy:${state.turn}:${state.board.length}`,
          cardId: "autotomy-token",
          name: "Autotomy Token",
          abilityId: "none",
          basePower: 0,
          currentPower: amount,
          powerChanges: [{ amount, sourceId: tokenSourceId }],
          powerRolls: [],
          ownerId: tokenOwnerId,
          lane: target.lane,
          slot: slots[0],
          revealed: true,
          abilityActive: false,
          destroyed: false,
          immune: false,
          protected: false,
          submergedUntilTurn: null,
          revealedTurn: state.turn,
          autotomySourceInstanceId: target.instanceId,
          autotomyOriginLane: target.lane,
          autotomyOriginSlot: slots[0],
          autotomyMoved: false,
        };
        state.board.push(token);
        amount = 0;
      }
    }
  }
  target.currentPower += amount;
  recordPowerChange(
    target,
    amount,
    options.sourceId ?? (source && source.instanceId !== target.instanceId ? source.abilityId : target.abilityId),
    hoardMultiplier > 1 ? { hoardMultiplier } : undefined,
  );
  if (amount < 0 && target.currentPower < target.basePower
    && hasRogueliteRelic(state, "emergency_evolution", target.ownerId)
    && useRogueliteOnce(state, `emergency_evolution:${target.ownerId}`)) {
    const restored = target.basePower - target.currentPower;
    target.currentPower = target.basePower;
    recordPowerChange(target, restored, "emergency_evolution");
  }
  if (amount > 0 && target.elements.includes("Air")
    && hasRogueliteRelic(state, "storm_conductor", target.ownerId)
    && options.sourceId !== "storm_conductor") {
    const waterAlly = randomized(state, state.board
      .filter((card) => card.ownerId === target.ownerId && !card.destroyed && card.elements.includes("Water")));
    if (waterAlly) modify(state, waterAlly, 1, undefined, { sourceId: "storm_conductor" });
  }
  if (isRoguelitePlayer && amount>0 && hasRogueliteRelic(state,"overcharger")
    && useRogueliteOnce(state,`overcharger:${state.turn}`)) modify(state,target,1,target,{sourceId:"overcharger"});
  if (isRoguelitePlayer && amount>0 && source?.ownerId===target.ownerId && hasRogueliteRelic(state,"cursed_reflection")
    && options.sourceId!=="cursed_reflection") {
    const boss=state.players.find((player)=>player.userId!==target.ownerId);
    const reflected=boss?.deck[Math.floor(Math.random()*(boss?.deck.length??1))];
    if(reflected) modify(state,reflected,amount,undefined,{sourceId:"cursed_reflection"});
  }
  if (isRoguelitePlayer && amount>0 && hasRogueliteRelic(state,"siphoning_idol")
    && options.sourceId!=="siphoning_idol") {
    const boss=state.players.find((player)=>player.userId!==target.ownerId);
    const siphonTarget=[...(boss?.deck??[])].sort((left,right)=>right.currentPower-left.currentPower)[0];
    if(siphonTarget) modify(state,siphonTarget,1,undefined,{sourceId:"siphoning_idol"});
  }
  if (amount < 0 && target.lane) {
    for (const vampiric of state.board.filter((card) =>
      card.ownerId !== target.ownerId && activeIn(state, card) && card.abilityId === "vampiric"
        && (card.rarity === "mythical" || card.lane === target.lane))) {
      modify(state, vampiric, vampiric.rarity === "mythical"
        ? Math.abs(amount)
        : Math.ceil(Math.abs(amount) / 2), target, { sourceId: "vampiric" });
    }
    if (!options.suppressLickBack) triggerLickback(state, target);
  }
  if (amount < 0) revealDamagedMirage(target);
}
function destroy(state: ComplexGameState, target: ComplexCard, source?: ComplexCard, skipInterception = false) {
  if (isMythicalAutotomyToken(state, target)) return false;
  if (target.abilityId === "decoy" && target.rarity === "mythical" && source?.abilityId === "nullified") return false;
  if (target.abilityId === "phase" && target.rarity === "mythical") return false;
  if (target.status === "frozen") return false;
  if (source && source.ownerId !== target.ownerId && hasFinishImmunity(target)) return false;
  if (!canTarget(state, target) || (target.lane && laneFor(state, target.lane).factor === "vault")) return false;
  if (!skipInterception && interceptEnemyAbility(state, target, source, source ? () => { destroy(state, source, target, true); } : undefined)) return false;
  const isRoguelitePlayer = state.roguelite?.playerUserId === target.ownerId;
  if (hasRogueliteRelic(state, "strategic_retreat", target.ownerId)
    && useRogueliteOnce(state, `strategic_retreat:${target.ownerId}`)) {
    returnToHand(state, target, "Strategic Retreat");
    return false;
  }
  if (hasRogueliteRelic(state, "second_chance", target.ownerId)
    && useRogueliteOnce(state, `second_chance:${target.ownerId}`)) {
    state.roguelite!.destroyedTurnByInstance ??= {};
    state.roguelite!.destroyedTurnByInstance[target.instanceId] = state.turn;
    returnToHand(state, target, "Second Chance", true);
    return false;
  }
  if (isRoguelitePlayer && hasRogueliteRelic(state,"guardian_angel")
    && useRogueliteOnce(state,"guardian_angel")) {
    state.events.push(`${target.name} survived destruction.`);
    return false;
  }
  if (target.protected && !(isRoguelitePlayer && hasRogueliteRelic(state,"shattered_protection"))) return false;
  if (activeIn(state, target) && target.abilityId === "berserk" && source?.ownerId === target.ownerId) return false;
  const destroyedAbility = target.abilityId;
  const destroyedOwner = target.ownerId;
  const destroyedLane = target.lane;
  const destroyedSlot = target.slot;
  const destroyedPower = target.currentPower;
  if (target.possessionPhasmos && target.possessionTarget && destroyedLane && destroyedSlot !== null) {
    const phasmos = target.possessionPhasmos;
    const possessed = cardFor(state, target.possessionTarget.ownerId, target.possessionTarget.instanceId);
    if (possessed) {
      const original = target.possessionTarget;
      const originalSlots = openSlots(state, original.lane, original.ownerId);
      const originalSlot = originalSlots.includes(original.slot) ? original.slot : originalSlots[0];
      possessed.ownerId = original.ownerId;
      possessed.lane = originalSlot === undefined ? null : original.lane;
      possessed.slot = originalSlot ?? null;
      markAutotomyTokenMoved(possessed);
      possessed.currentPower = Math.floor(original.currentPower / 2);
      possessed.basePower = Math.floor(original.basePower / 2);
      possessed.revealed = original.revealed;
      possessed.destroyed = false;
      possessed.abilityActive = true;
      possessed.staged = false;
      if (originalSlot === undefined) state.players.find((player) => player.userId === original.ownerId)!.hand.push(possessed.instanceId);
      else if (!state.board.some((card) => card.instanceId === possessed.instanceId)) state.board.push(possessed);
    }
    target.cardId = phasmos.cardId;
    target.name = phasmos.name;
    target.rarity = phasmos.rarity;
    target.category = phasmos.category;
    target.elements = [...phasmos.elements];
    target.abilityId = "none";
    target.basePower = Math.floor(phasmos.currentPower / 2);
    target.currentPower = target.basePower;
    target.abilityActive = false;
    target.abilityTriggered = true;
    target.immune = false;
    target.lane = destroyedLane;
    target.slot = destroyedSlot;
    target.destroyed = false;
    target.revealed = true;
    delete target.possessionPhasmos;
    delete target.possessionTarget;
    state.events.push(`${phasmos.name} returned with no ability at half Power.`);
    return false;
  }
  if (target.abilityId === "assimilation" && target.assimilationTargetInstanceId) {
    const stolen = state.board.find((card) => card.instanceId === target.assimilationTargetInstanceId);
    if (stolen) {
      const ownerId = target.assimilationOriginalOwnerId ?? enemy(state, target.ownerId);
      if (roll(state, 2) === 0) {
        const laneId = target.assimilationOriginalLane ?? destroyedLane ?? "middle";
        const slots = openSlots(state, laneId, ownerId);
        const originalSlot = target.assimilationOriginalSlot;
        const slot = originalSlot !== undefined && slots.includes(originalSlot) ? originalSlot : slots[0];
        stolen.ownerId = ownerId;
        stolen.lane = slot === undefined ? null : laneId;
        stolen.slot = slot ?? null;
        markAutotomyTokenMoved(stolen);
        stolen.revealed = true;
        if (slot === undefined) state.players.find((player) => player.userId === ownerId)!.hand.push(stolen.instanceId);
        state.events.push(`${stolen.name} returned to its owner after Assimilation.`);
      } else {
        stolen.ownerId = ownerId;
        destroy(state, stolen, target);
      }
    }
    delete target.assimilationTargetInstanceId;
  }
  if (activeIn(state, target) && target.abilityId === "escape_artist"
    && (target.rarity === "mythical" || !target.escapeArtistUsed) && destroyedLane) {
    if (target.rarity !== "mythical") target.escapeArtistUsed = true;
    const destinations = lanes.filter((laneId) => laneId !== destroyedLane && openSlots(state, laneId, target.ownerId).length);
    const destination = randomized(state, destinations);
    if (destination && moveCard(state, target, destination)) {
      state.events.push(`${target.name} escaped destruction.`);
      return true;
    }
  }
  if (activeIn(state, target) && target.abilityId === "regenerate" && !target.regenerated) {
    target.regenerated = true;
    target.lane = null;
    target.slot = null;
    const regeneratedPower = target.basePower * (target.rarity === "mythical" ? 2 : 1);
    recordPowerChange(target, regeneratedPower - target.currentPower, "regenerate");
    target.currentPower = regeneratedPower;
    target.abilityActive = true;
    target.abilityTriggered = false;
    if (isRoguelitePlayer && hasRogueliteRelic(state,"revival_charm") && useRogueliteOnce(state,"revival_charm")) modify(state,target,2,target,{sourceId:"revival_charm"});
    state.players.find((player) => player.userId === target.ownerId)!.hand.push(target.instanceId);
    state.events.push(`${target.name} regenerated in its owner’s hand.`);
    return true;
  }
  if (activeIn(state, target) && target.abilityId === "play_dead" && !target.playDeadUsed) {
    target.playDeadUsed = true;
    target.playDeadActivatedTurn = state.turn;
    recordPowerChange(target, -target.currentPower, "play_dead");
    target.currentPower = 0;
    state.events.push(`${target.name} played dead instead of being destroyed.`);
    return true;
  }
  if (activeIn(state, target) && target.abilityId === "lickback" && destroyedLane) {
    triggerLickback(state, target);
  }
  const triggerCatalyst = activeIn(state, target) && target.abilityId === "catalyst" && !target.catalystUsed;
  if (activeForReclaim(state, target) && target.abilityId === "reclaim" && target.lane) {
    const handOwner = state.players.find((p) => p.userId === target.ownerId)!;
    target.lane = null;
    target.slot = null;
    const reclaimBonus = target.rarity === "mythical" ? 4 : 2;
    recordPowerChange(target, reclaimBonus, "reclaim");
    target.currentPower += reclaimBonus;
    target.abilityActive = true;
    target.abilityTriggered = false;
    handOwner.hand.push(target.instanceId);
    if (isRoguelitePlayer && hasRogueliteRelic(state,"revival_charm") && useRogueliteOnce(state,"revival_charm")) modify(state,target,2,target,{sourceId:"revival_charm"});
    state.events.push(`${target.name} reclaimed to its owner’s hand.`);
    return true;
  }
  target.destroyed = true;
  target.abilityActive = false;
  target.destroyedTurn = state.turn;
  state.destroyed.push(target);
  if (state.roguelite) {
    state.roguelite.destroyedCardCount = (state.roguelite.destroyedCardCount ?? 0) + 1;
    state.roguelite.destroyedTurnByInstance ??= {};
    state.roguelite.destroyedTurnByInstance[target.instanceId] = state.turn;
  }
  const owner = state.players.find((p) => p.userId === target.ownerId)!;
  owner.discarded.push(target.instanceId);
  const execution = state.board.find((card) =>
    card.ownerId === target.ownerId
    && card.abilityId === "execution"
    && card.executionTargetInstanceId === target.instanceId
    && !card.destroyed
    && activeIn(state, card),
  );
  if (execution) {
    delete execution.executionTargetInstanceId;
    const bonus = (executionRarityBonus[target.rarity as ComplexStandardRarity] ?? 0)
      * (execution.rarity === "mythical" ? 2 : 1);
    if (bonus) {
      const previousPower = execution.currentPower;
      modify(state, execution, bonus, execution, { sourceId: "execution" });
      const gained = execution.currentPower - previousPower;
      if (gained) state.events.push(`Execution gained +${gained} Power.`);
    }
  }
  if (destroyedAbility === "forager" && source) modify(state, source, Math.max(0, destroyedPower), target, { sourceId: "forager" });
  if (destroyedLane) {
    for (const carrion of state.board.filter((card) => activeIn(state, card) && card.abilityId === "carrion")) {
      modify(state, carrion, carrion.rarity === "mythical" ? 3 : 2, target, { sourceId: "carrion" });
    }
    for (const ally of side(state, destroyedLane, destroyedOwner)) {
      if (ally !== target && activeIn(state, ally) && ally.abilityId === "berserk") {
        modify(state, ally, ally.rarity === "mythical" ? 3 : 2, target, { sourceId: "berserk" });
        if (ally.rarity === "mythical" && roll(state, 2) === 0) {
          const victim = randomized(state, state.board.filter((card) =>
            card.lane === destroyedLane && card !== ally && !card.destroyed && !card.staged,
          ));
          if (victim) destroy(state, victim, ally);
        }
      }
    }
    if (triggerCatalyst && getCatalystChoiceLanes(state, destroyedOwner).length) {
      target.catalystUsed = true;
      state.pendingCatalystChoices ??= [];
      state.pendingCatalystChoices.push({
        ownerId: destroyedOwner,
        sourceInstanceId: target.instanceId,
        sourceName: target.name,
        turn: state.turn,
      });
      state.events.push(`${target.name}'s Catalyst is ready. Its owner must choose a lane for allied abilities.`);
    }
  }
  for (const scavenge of state.board.filter((card) =>
    card.ownerId !== destroyedOwner && activeIn(state, card) && card.abilityId === "scavenge")) {
    modify(state, scavenge, roll(state, scavenge.rarity === "mythical" ? 3 : 2) + 1, scavenge);
  }
  if (source && source.ownerId !== destroyedOwner) {
    if (hasRogueliteRelic(state, "predators_trophy", source.ownerId)) {
      modify(state, source, 1, source, { sourceId: "predators_trophy" });
    }
    if (source.ownerId === state.roguelite?.playerUserId && hasRogueliteRelic(state,"bloodstone")) {
      modify(state,source,2,source,{sourceId:"bloodstone"});
    }
  }
  if (destroyedOwner === state.roguelite?.playerUserId) {
    if (hasRogueliteRelic(state,"blood_tax")) {
      for (const ally of state.board.filter((card)=>card.ownerId===destroyedOwner && card!==target && !card.destroyed)) modify(state,ally,-1,undefined,{sourceId:"blood_tax"});
    }
    if (hasRogueliteRelic(state,"soul_collector")) {
      const boss=state.players.find((player)=>player.userId!==destroyedOwner);
      const targetBoss=boss?.deck[Math.floor(Math.random()*(boss?.deck.length??1))];
      if(targetBoss) modify(state,targetBoss,2,undefined,{sourceId:"soul_collector"});
    }
  }
  if (source && source.ownerId !== state.roguelite?.playerUserId
    && destroyedOwner === state.roguelite?.playerUserId && hasRogueliteRelic(state,"endless_hunger")) {
    modify(state,source,3,source,{sourceId:"endless_hunger"});
  }
  for (const consumer of state.board.filter((card) => activeIn(state, card) && card.abilityId === "consumer" && card.ownerId === target.ownerId)) modify(state, consumer, target.basePower, target, { sourceId: "consumer" });
  state.events.push(`${target.name} was destroyed.`);
  if (isRoguelitePlayer && hasRogueliteRelic(state, "phoenix_feather") && roll(state, 100) < 70) {
    target.destroyed = false;
    target.abilityActive = true;
    target.lane = destroyedLane;
    target.slot = destroyedSlot;
    markAutotomyTokenMoved(target);
    target.currentPower = destroyedPower;
    state.destroyed = state.destroyed.filter((card) => card.instanceId !== target.instanceId);
    owner.discarded = owner.discarded.filter((instanceId) => instanceId !== target.instanceId);
    if (hasRogueliteRelic(state, "evolutionary_memory", target.ownerId)) {
      const destroyedAt = state.roguelite?.destroyedTurnByInstance?.[target.instanceId] ?? state.turn;
      const passedTurns = Math.max(0, state.turn - destroyedAt);
      if (passedTurns) modify(state, target, passedTurns, undefined, { sourceId: "evolutionary_memory" });
      if (state.roguelite?.destroyedTurnByInstance) delete state.roguelite.destroyedTurnByInstance[target.instanceId];
    }
    state.events.push(`${target.name} was revived by Phoenix Feather.`);
  }
  return true;
}
function randomized<T>(state: ComplexGameState, items: T[]): T | undefined {
  return items.length ? items[roll(state, items.length)] : undefined;
}

function applyRogueliteStartOfTurnRelics(state: ComplexGameState) {
  if (!state.roguelite) return;
  const rogue = state.roguelite;
  for (const player of state.players) {
    const owns = (id: string) => hasRogueliteRelic(state, id, player.userId);
    const fieldCards = () => state.board.filter((card) => card.ownerId === player.userId && !card.destroyed && card.lane);
    if (state.turn === 3 && owns("raincaller")) {
      for (const card of fieldCards().filter((item) => item.elements.includes("Water"))) {
        modify(state, card, 1, undefined, { sourceId: "raincaller" });
      }
    }
    if (state.turn === 4 && owns("reserve_forces")) {
      const destinations = lanes.flatMap((laneId) => openSlots(state, laneId, player.userId)
        .map((slot) => ({ laneId, slot })));
      const destination = randomized(state, destinations);
      const template = randomized(state, player.deck);
      if (destination && template) {
        const power = roll(state, 6) + 5;
        state.board.push({
          ...template,
          instanceId: `${template.instanceId}:reserve:${state.turn}:${player.userId}`,
          cardId: `${template.cardId}:reserve-token`,
          name: `${template.name} Token`,
          abilityId: "none",
          basePower: power,
          currentPower: power,
          powerChanges: [],
          ownerId: player.userId,
          lane: destination.laneId,
          slot: destination.slot,
          revealed: true,
          staged: false,
          abilityActive: false,
          abilityTriggered: true,
          destroyed: false,
          immune: false,
          protected: false,
          submergedUntilTurn: null,
          revealedTurn: state.turn,
        });
        state.events.push(`${player.userId === rogue.playerUserId ? `${template.name} Token` : "A reserve token"} joined the ${destination.laneId} lane with ${power} Power.`);
      }
    }
    if (state.turn === 4 && owns("sacrificial_pact")) {
      const target = randomized(state, [...fieldCards()].sort((left, right) => left.currentPower - right.currentPower)
        .filter((card) => card.abilityId !== "berserk"));
      if (target) {
        const power = target.currentPower;
        destroy(state, target, target);
        if (target.destroyed) {
          const remaining = fieldCards();
          const share = remaining.length ? Math.floor(power / remaining.length) : 0;
          if (share) for (const ally of remaining) modify(state, ally, share, undefined, { sourceId: "sacrificial_pact" });
          const name = player.userId === rogue.playerUserId || target.revealed ? target.name : "A hidden card";
          state.events.push(`${name} was sacrificed; remaining allies received ${share} Power each.`);
        }
      }
    }
    if (state.turn % 2 === 1 && owns("resilience_charm")) {
      const cards = player.deck.filter((card) => !card.destroyed);
      const lowest = cards.length ? Math.min(...cards.map((card) => card.currentPower)) : null;
      const target = lowest === null ? undefined : randomized(state, cards.filter((card) => card.currentPower === lowest));
      if (target) modify(state, target, 2, undefined, { sourceId: "resilience_charm" });
    }
    if (state.turn === state.turnLimit) {
      rogue.finalStandActiveByPlayer ??= {};
      rogue.finalStandActiveByPlayer[player.userId] = false;
      if (owns("final_stand")) {
        const wins = state.lanes.filter((lane) => isLaneWinning(state, lane.id, player.userId)).length;
        const enemyWins = state.lanes.filter((lane) => isLaneWinning(state, lane.id, enemy(state, player.userId))).length;
        rogue.finalStandActiveByPlayer[player.userId] = wins < enemyWins;
      }
    }
  }
}

export function applyRogueliteBattleStartRelics(state: ComplexGameState, abilityPool: string[] = []) {
  if (!state.roguelite) return;
  const rogue = state.roguelite;
  rogue.laneSpecialistLaneByPlayer ??= {};
  for (const player of state.players) {
    const owns = (id: string) => hasRogueliteRelic(state, id, player.userId);
    if (owns("lane_specialist")) {
      const lane = randomized(state, lanes);
      if (lane) {
        rogue.laneSpecialistLaneByPlayer[player.userId] = lane;
        if (player.userId === rogue.playerUserId) state.events.push(`Lane Specialist selected the ${lane} lane for this battle.`);
      }
    }
    if (owns("wild_instinct")) {
      const card = randomized(state, player.deck);
      const eligible = abilityPool.filter((id) => !fakimalOnlyAbilityIds.has(id) && id !== card?.abilityId);
      const ability = randomized(state, eligible);
      if (card && ability) {
        card.abilityId = ability;
        card.abilityActive = true;
        card.abilityTriggered = false;
        card.immune = ability === "immune";
        if (player.userId === rogue.playerUserId) state.events.push(`${card.name} gained ${ability.replaceAll("_", " ")} for this battle.`);
      }
    }
    if (owns("prismatic_shard")) {
      const card = randomized(state, player.deck);
      const element = randomized(state, ["Air", "Earth", "Water"]);
      if (card && element) {
        card.elements = [element];
        if (player.userId === rogue.playerUserId) state.events.push(`${card.name}'s element changed to ${element} for this battle.`);
      }
    }
    if (player.userId === rogue.playerUserId && rogue.boss && owns("boss_preparation")) {
      const card = randomized(state, player.deck);
      if (card) {
        modify(state, card, 5, undefined, { sourceId: "boss_preparation" });
        state.events.push(`Boss Preparation gave ${card.name} +5 Power for this battle.`);
      }
    }
  }
  applyRogueliteStartOfTurnRelics(state);
}

function trigger(
  state: ComplexGameState,
  card: ComplexCard,
  force = false,
  depth = 0,
  territorialTotemTurn?: TerritorialTotemTurnResolution,
) {
  if (card.destroyed) {
    card.abilityTriggered = true;
    return;
  }
  if (!activeIn(state, card) || (card.abilityTriggered && !force) || !card.lane) return;
  card.abilityTriggered = true;
  if (state.roguelite && card.abilityId !== "none") {
    state.roguelite.abilityActivationInstancesByPlayer ??= {};
    const activated = state.roguelite.abilityActivationInstancesByPlayer[card.ownerId] ?? [];
    if (!activated.includes(card.instanceId)) {
      activated.push(card.instanceId);
      state.roguelite.abilityActivationInstancesByPlayer[card.ownerId] = activated;
      if (activated.length === 1 && card.elements.length
        && hasRogueliteRelic(state, "overcurrent", card.ownerId)) {
        modify(state, card, 1, card, { sourceId: "overcurrent" });
      }
      if (activated.length === 2 && hasRogueliteRelic(state, "chain_reaction", card.ownerId)
        && useRogueliteOnce(state, `chain_reaction:${card.ownerId}:${state.turn}`)) {
        const ally = randomized(state, state.board.filter((item) =>
          item.ownerId === card.ownerId && !item.destroyed && item.lane,
        ));
        if (ally) modify(state, ally, 1, undefined, { sourceId: "chain_reaction" });
      }
    }
  }
  const allies = resolvedSide(state, card.lane, card.ownerId).filter((other) => other !== card);
  const visibleEnemies = resolvedSide(state, card.lane, enemy(state, card.ownerId))
    .filter((other) => canAbilityTarget(state, card, other) && other.revealed);
    const decoys = visibleEnemies.filter((other) => activeIn(state, other) && other.abilityId === "decoy");
  const foes = decoys.length ? decoys : visibleEnemies;
  const triggeredAbilityId = card.abilityId;
  const doTrigger = (source: ComplexCard) => {
    const here = resolvedSide(state, card.lane!, card.ownerId);
    const visibleHere = resolvedSide(state, card.lane!, enemy(state, card.ownerId))
      .filter((item) => canAbilityTarget(state, source, item) && item.revealed);
      const decoysHere = visibleHere.filter((item) => activeIn(state, item) && item.abilityId === "decoy");
    const enemyHere = decoysHere.length ? decoysHere : visibleHere;
    switch (source.abilityId) {
      case "allogenic": {
        const targetOwner = typeof source.choices?.side_user_id === "string" && state.players.some((p) => p.userId === source.choices?.side_user_id)
          ? source.choices.side_user_id as string : source.ownerId;
        const lane = laneFor(state, source.lane!);
        lane.slotsByPlayer[targetOwner] = (lane.slotsByPlayer[targetOwner] ?? 4)
          + (source.rarity === "mythical" ? 2 : 1);
        break;
      }
      case "nullified": {
        const targetId = typeof source.choices?.nullifier_target_instance_id === "string"
          ? source.choices.nullifier_target_instance_id
          : null;
        const target = targetId
          ? getComplexNullifierTargets(state, source, source.lane!).find((item) => item.instanceId === targetId)
          : undefined;
        if (!target) {
          state.events.push(targetId
            ? `${source.name}'s chosen target was no longer eligible for nullification.`
            : `${source.name} found no eligible enemy card to nullify.`);
          break;
        }
        if (!interceptEnemyAbility(state, target, source, () => nullifyAbility(state, source))) {
          nullifyAbility(state, target);
        }
        break;
      }
      case "freeze": {
        const target = randomized(state, enemyHere);
        if (!target) {
          state.events.push(`${source.name} found no enemy card to freeze.`);
          break;
        }
        if (!interceptEnemyAbility(state, target, source, () => { source.status = "frozen"; })) {
          if (target.status !== "frozen") {
            target.status = "frozen";
            state.events.push(`${target.name} was frozen until the match ends.`);
          } else {
            state.events.push(`${target.name} was already frozen.`);
          }
        }
        break;
      }
      case "sprayer": enemyHere.forEach((target) =>
        modify(state, target, -(roll(state, source.rarity === "mythical" ? 4 : 2) + 1), source)); break;
      case "grouper": break;
      case "devour": {
        const target = [...allies].sort((a, b) => a.currentPower - b.currentPower)[0];
        const destroyedPower = target?.currentPower ?? 0;
        if (target && destroy(state, target, source)) {
          modify(state, source, source.rarity === "mythical" ? Math.max(0, Math.floor(destroyedPower / 2)) : 4, source);
        }
        break;
      }
      case "protector": {
        const protectedAllies = here.filter((target) => target !== source && !target.protected);
        here.forEach((target) => { target.protected = true; });
        if (protectedAllies.length && hasRogueliteRelic(state, "guardians_oath", source.ownerId)
          && useRogueliteOnce(state, `guardians_oath:${source.ownerId}`)) {
          modify(state, source, 3, source, { sourceId: "guardians_oath" });
        }
        break;
      }
      case "brooder": {
        const sideId = typeof source.choices?.side_user_id === "string" && state.players.some((p) => p.userId === source.choices?.side_user_id)
          ? source.choices.side_user_id as string
          : state.players.find((player) => player.userId !== source.ownerId)?.userId ?? source.ownerId;
        const slots = openSlots(state, source.lane!, sideId);
        const eggCount = Math.min(slots.length, source.rarity === "mythical" ? 2 : 1);
        for (let index = 0; index < eggCount; index += 1) state.board.push({
          ...source, instanceId: `${source.instanceId}:egg:${state.turn}:${index + 1}`, cardId: "egg",
          name: "Egg", abilityId: "none", basePower: 1, currentPower: 1,
          ownerId: sideId, lane: source.lane, slot: slots[index], revealed: true,
          abilityActive: false, abilityTriggered: true, destroyed: false, immune: false, protected: false,
        });
        break;
      }
      case "klepto": {
        const target = randomized(state, enemyHere);
        if (target) {
          const amount = roll(state, source.rarity === "mythical" ? 5 : 3) + 2;
          const before = target.currentPower;
          modify(state, target, -amount, source);
          const stolen = Math.max(0, before - target.currentPower);
          if (stolen) modify(state, source, stolen, source);
        }
        break;
      }
      case "mimicry": {
        const copiedAbilityId = state.lastPlayedAbilityByPlayer?.[source.ownerId];
        if (copiedAbilityId && copiedAbilityId !== "mimicry" && copiedAbilityId !== "none") {
          const originalAbilityId = source.abilityId;
          (source as { abilityId: string }).abilityId = copiedAbilityId;
          doTrigger(source);
          doTrigger(source);
          (source as { abilityId: string }).abilityId = originalAbilityId;
        } else {
          state.events.push(`${source.name} had no earlier ability to copy.`);
        }
        break;
      }
      case "thanatosis": if (source.status !== "frozen") { source.immune = true; source.status = "thanatosis"; } break;
      case "consumer": {
        const destroyedPower = source.rarity === "mythical"
          ? state.destroyed.reduce((sum, item) => sum + item.currentPower, 0)
          : state.destroyed
            .filter((item) => item.ownerId === source.ownerId)
            .reduce((sum, item) => sum + item.basePower, 0);
        if (destroyedPower) modify(state, source, destroyedPower, source);
        break;
      }
      case "vore": {
        const laneId = source.lane!;
        let absorbedPower = 0;
        const destroyedTargets: ComplexCard[] = [];
        const targets = state.board.filter((target) =>
          target !== source && !target.destroyed && !target.staged
          && target.ownerId === source.ownerId && target.lane === laneId,
        );
        for (const target of targets) {
          const power = target.currentPower;
          destroy(state, target, source);
          if (target.destroyed) {
            absorbedPower += power;
            destroyedTargets.push(target);
          }
        }
        if (absorbedPower && !source.destroyed) {
          modify(state, source, absorbedPower, source, { sourceId: "vore" });
          state.events.push("Vore absorbed Power from cards in this lane.");
        }
        if (source.rarity === "mythical" && destroyedTargets.length && roll(state, 3) === 0) {
          const revived = randomized(state, destroyedTargets);
          const slot = revived ? openSlots(state, laneId, revived.ownerId)[0] : undefined;
          if (revived && slot !== undefined) {
            state.destroyed = state.destroyed.filter((card) => card.instanceId !== revived.instanceId);
            const owner = state.players.find((player) => player.userId === revived.ownerId)!;
            owner.discarded = owner.discarded.filter((id) => id !== revived.instanceId);
            revived.destroyed = false;
            revived.destroyedTurn = undefined;
            revived.staged = false;
            revived.lane = laneId;
            revived.slot = slot;
            revived.revealed = true;
            revived.revealedTurn = state.turn;
            revived.abilityActive = true;
            revived.abilityTriggered = true;
            if (!state.board.some((card) => card.instanceId === revived.instanceId)) state.board.push(revived);
            state.events.push(`${source.name} spit ${revived.name} back into the lane.`);
          }
        }
        break;
      }
      case "resurrect": {
        const destroyedEntry = [...state.destroyed].reverse().find((target) =>
          target.ownerId === source.ownerId
          && target.destroyed
          && (target.destroyedTurn ?? state.roguelite?.destroyedTurnByInstance?.[target.instanceId]) === state.turn - 1,
        );
        const slot = openSlots(state, source.lane!, source.ownerId)[0];
        const revived = destroyedEntry
          ? state.board.find((card) => card.instanceId === destroyedEntry.instanceId) ?? destroyedEntry
          : undefined;
        if (revived && slot !== undefined) {
          state.destroyed = state.destroyed.filter((target) => target.instanceId !== revived.instanceId);
          const owner = state.players.find((player) => player.userId === revived.ownerId)!;
          owner.discarded = owner.discarded.filter((id) => id !== revived.instanceId);
          revived.destroyed = false;
          revived.destroyedTurn = undefined;
          revived.abilityActive = true;
          revived.abilityTriggered = true;
          revived.staged = false;
          revived.lane = source.lane;
          revived.slot = slot;
          markAutotomyTokenMoved(revived);
          revived.revealed = true;
          revived.revealedTurn = state.turn;
          if (revived.status === "overclock") revived.status = undefined;
          if (!state.board.some((card) => card.instanceId === revived.instanceId)) state.board.push(revived);
          if (state.roguelite?.destroyedTurnByInstance) {
            delete state.roguelite.destroyedTurnByInstance[revived.instanceId];
          }
          state.events.push("A destroyed allied card returned to the field.");
          onEnemyEnteredPredatorLane(state, revived);
        }
        break;
      }
      case "shove": {
        const origin = source.lane!;
        const destination = lanes[lanes.indexOf(origin) + 1];
        if (!destination) break;
        let movedCount = 0;
        const targets = state.board
          .filter((target) => !target.destroyed && !target.staged && target.lane === origin)
          .sort((left, right) => left.ownerId.localeCompare(right.ownerId) || (left.slot ?? 0) - (right.slot ?? 0));
        for (const target of targets) {
          if (moveCard(state, target, destination, undefined, false, territorialTotemTurn)) {
            movedCount += 1;
            if (!source.destroyed) modify(state, source, source.rarity === "mythical" ? 2 : 1, source, { sourceId: "shove" });
          }
        }
        if (movedCount) state.events.push("Shove moved cards one lane to the right.");
        break;
      }
      case "nip_the_bud": {
        const hiddenEnemies = side(state, source.lane!, enemy(state, source.ownerId))
          .filter((target) => !target.revealed && canAbilityTarget(state, source, target));
        const target = randomized(state, hiddenEnemies);
        if (target && destroy(state, target, source)) {
          modify(state, source, 4, source, { sourceId: "nip_the_bud" });
          state.events.push("Nip the Bud destroyed a hidden enemy and gained +4 Power.");
        }
        break;
      }
      case "tidal_splash": {
        if (roll(state, 2) === 0) {
          const targets = seededShuffle(side(state, source.lane!, enemy(state, source.ownerId)), state).slice(0, 2);
          let moved = 0;
          for (const target of targets) {
            const destination = randomized(state, lanes.filter((laneId) => laneId !== source.lane && openSlots(state, laneId, target.ownerId).length));
            if (!destination) continue;
            if (interceptEnemyAbility(state, target, source, () => { moveCard(state, source, destination, undefined, true, territorialTotemTurn); })) continue;
            if (moveCard(state, target, destination, undefined, true, territorialTotemTurn)) moved += 1;
          }
          state.events.push(moved ? `Tidal Splash moved ${moved} enemy card(s).` : "Tidal Splash found no enemy cards it could move.");
        } else {
          const enemyCount = side(state, source.lane!, enemy(state, source.ownerId)).length;
          let gained = 0;
          for (let index = 0; index < enemyCount; index += 1) {
            const previous = source.currentPower;
            modify(state, source, roll(state, 3) + 1, source, { sourceId: "tidal_splash" });
            gained += source.currentPower - previous;
          }
          if (gained) state.events.push(`Tidal Splash gained +${gained} Power.`);
        }
        break;
      }
      case "eruption": {
        const targets = seededShuffle(state.board.filter((target) => !target.destroyed && !target.staged && target.lane), state).slice(0, 5);
        for (const target of targets) {
          const amount = target.ownerId === source.ownerId ? roll(state, 3) + 1 : -(roll(state, 4) + 1);
          modify(state, target, amount, source, { sourceId: "eruption" });
        }
        break;
      }
      case "puff_away":
        source.puffAwayAvailableTurn = state.turn + 1;
        break;
      case "starry_way":
        break;
      case "assimilation": {
        const target = randomized(state, enemyHere.filter((item) => !isMythicalAutotomyToken(state, item)));
        const slot = openSlots(state, source.lane!, source.ownerId)[0];
        if (!target || slot === undefined || interceptEnemyAbility(state, target, source, () => {
          const reflectedSlot = openSlots(state, source.lane!, target.ownerId)[0];
          if (reflectedSlot !== undefined) { source.ownerId = target.ownerId; source.slot = reflectedSlot; }
        })) break;
        source.assimilationTargetInstanceId = target.instanceId;
        source.assimilationOriginalOwnerId = target.ownerId;
        source.assimilationOriginalLane = target.lane ?? undefined;
        source.assimilationOriginalSlot = target.slot ?? undefined;
        target.ownerId = source.ownerId;
        target.slot = slot;
        markAutotomyTokenMoved(target);
        target.revealed = true;
        target.revealedTurn = state.turn;
        state.events.push(`${source.name} assimilated an enemy card.`);
        break;
      }
      case "possession": {
        const target = randomized(state, enemyHere.filter((item) => !isMythicalAutotomyToken(state, item)));
        if (!target || !source.lane) break;
        if (interceptEnemyAbility(state, target, source, () => destroy(state, source, target, true))) break;
        const originalPhasmos = {
          cardId: source.cardId, name: source.name, rarity: source.rarity, category: source.category,
          elements: [...source.elements], basePower: source.basePower, currentPower: source.currentPower,
        };
        source.possessionTarget = {
          instanceId: target.instanceId, cardId: target.cardId, name: target.name, rarity: target.rarity,
          category: target.category, elements: [...target.elements], abilityId: target.abilityId,
          basePower: target.basePower, currentPower: target.currentPower, ownerId: target.ownerId,
          lane: target.lane ?? source.lane, slot: target.slot ?? 0, revealed: target.revealed,
        };
        source.possessionPhasmos = originalPhasmos;
        state.board = state.board.filter((item) => item !== target);
        source.cardId = target.cardId;
        source.name = target.name;
        source.rarity = target.rarity;
        source.category = target.category;
        source.elements = [...target.elements];
        source.abilityId = target.abilityId;
        source.basePower = target.basePower;
        source.currentPower = target.currentPower;
        if (target.cardId === "autotomy-token") {
          source.autotomySourceInstanceId = target.autotomySourceInstanceId;
          source.autotomyOriginLane = target.autotomyOriginLane;
          source.autotomyOriginSlot = target.autotomyOriginSlot;
          source.autotomyMoved = true;
        }
        source.abilityTriggered = true;
        source.abilityActive = true;
        state.events.push(`${originalPhasmos.name} possessed ${target.name}.`);
        break;
      }
      case "big_step":
        source.bigStepAvailableTurn = state.turn + 1;
        break;
      case "stardust": {
        const targets = seededShuffle(state.board.filter((target) => !target.destroyed && !target.staged && target.lane), state).slice(0, 2);
        for (const target of targets) {
          const previousPower = target.currentPower;
          modify(state, target, 1, source, { sourceId: "stardust" });
          const gained = target.currentPower - previousPower;
          if (gained > 0) modify(state, source, gained, source, { sourceId: "stardust" });
        }
        break;
      }
      case "kamoflauge":
        break;
      case "grav_shift": {
        if (depth >= 8) break;
        const targets = seededShuffle(side(state, source.lane!, enemy(state, source.ownerId)), state);
        for (const target of targets) {
          const destination = randomized(state, lanes.filter((laneId) => laneId !== source.lane && openSlots(state, laneId, target.ownerId).length));
          if (!destination) continue;
          if (interceptEnemyAbility(state, target, source, () => { moveCard(state, source, destination, undefined, true, territorialTotemTurn); })) continue;
          if (!moveCard(state, target, destination, undefined, true, territorialTotemTurn)) continue;
          if (roll(state, 4) === 0) trigger(state, target, true, depth + 1, territorialTotemTurn);
        }
        break;
      }
      case "beam_blast": {
        const hidden = state.board.filter((target) => target.lane === source.lane && !target.destroyed && !target.revealed);
        for (const target of hidden) {
          target.revealed = true;
          target.revealedTurn = state.turn;
          modify(state, source, roll(state, 5) + 2, source, { sourceId: "beam_blast" });
        }
        break;
      }
      case "wind_slicer":
        source.windSlicerMoveCount ??= 0;
        break;
      case "comet_strike":
        for (const target of state.board.filter((item) =>
          !item.destroyed && !item.staged && item.lane && item.revealed,
        )) {
          modify(state, target, -roll(state, 3), source, { sourceId: "comet_strike" });
        }
        break;
      case "immune": source.immune = true; break;
      case "submerged": source.submergedUntilTurn = state.turn; break;
      case "mirage": {
        if (!source.disguise) {
          const owner = state.players.find((player) => player.userId === source.ownerId);
          const disguise = randomized(state, owner?.deck.filter((item) => item.instanceId !== source.instanceId) ?? []);
          if (disguise) {
            source.status = "mirage";
            source.disguise = { cardId: disguise.cardId, name: disguise.name, rarity: disguise.rarity, elements: disguise.elements };
          }
        }
        break;
      }
      case "healer": {
        const targets = allies.filter((item) => item.currentPower < 0 && item.status !== "frozen"
          && !item.immune && item.abilityId !== "thanatosis" && !isMythicalAutotomyToken(state, item));
        const chosenTargets = source.rarity === "mythical" ? targets : targets.slice(0, 1);
        for (const target of chosenTargets) {
          recordPowerChange(target, -target.currentPower, "healer");
          target.currentPower = 0;
          modify(state, target, 2, source);
        }
        break;
      }
      case "crusher": {
        const sourcePower = source.currentPower + cardAuraPower(state, source);
        const target = source.rarity === "mythical"
          ? state.board.filter((card) => card.ownerId !== source.ownerId && card.lane && !card.staged
            && canAbilityTarget(state, source, card) && !isMythicalAutotomyToken(state, card)).sort((left, right) =>
            (right.currentPower + cardAuraPower(state, right)) - (left.currentPower + cardAuraPower(state, left)),
          )[0]
          : randomized(state, enemyHere.filter((item) =>
            item.currentPower + cardAuraPower(state, item) <= sourcePower,
          ));
        if (target) destroy(state, target, source);
        break;
      }
      case "zombificate": {
        const target = randomized(state, enemyHere.filter((item) =>
          item.status !== "frozen" && !isMythicalAutotomyToken(state, item),
        ));
        const slots = openSlots(state, source.lane!, source.ownerId);
        if (target && slots.length && !interceptEnemyAbility(state, target, source, () => {
          const reflectedSlot = openSlots(state, source.lane!, target.ownerId)[0];
          if (reflectedSlot !== undefined) {
            const previousOwner = source.ownerId;
            const previousPower = source.currentPower;
            source.ownerId = target.ownerId;
            source.slot = reflectedSlot;
          markAutotomyTokenMoved(source);
            if (!source.immune) modify(state, source, Math.floor(previousPower / 2) - previousPower, target, { sourceId: "kamoflauge", skipInterception: true });
            if (previousOwner !== target.ownerId) source.revealed = true;
          }
        })) {
          const oldPower = target.currentPower;
          target.ownerId = source.ownerId;
          target.slot = slots[0];
          markAutotomyTokenMoved(target);
           if (!target.immune && source.rarity !== "mythical") {
             modify(state, target, Math.floor(oldPower / 2) - oldPower, source);
           }
          state.events.push(`${source.name} took control of an enemy card.`);
        }
        break;
      }
      case "poisonous":
        enemyHere.concat(allies).forEach((target) => {
          if (target === source) return;
          const before = target.currentPower;
          modify(state, target, source.rarity === "mythical" ? -2 : -1, source);
          const drained = Math.max(0, before - target.currentPower);
          if (drained) modify(state, source, drained, target, { sourceId: "poisonous" });
        });
        break;
      case "eco_builder": {
        const currentLane = laneFor(state, source.lane!);
        const choices = getEcoBuilderChoiceFactors(state, currentLane.id);
        const selected = typeof source.choices?.eco_builder_factor_id === "string"
          ? source.choices.eco_builder_factor_id as ComplexLaneFactorId
          : undefined;
        currentLane.factor = source.rarity === "mythical" && selected && choices.includes(selected)
          ? selected
          : randomized(state, choices)!;
        break;
      }
      case "pack": {
        const slots = openSlots(state, source.lane!, source.ownerId);
        const cloneCount = Math.min(slots.length, source.rarity === "mythical" ? 2 : 1);
        for (let index = 0; index < cloneCount; index += 1) {
          state.board.push({
            ...source,
            instanceId: `${source.instanceId}:pack:${state.turn}:${slots[index]}`,
            abilityId: "pack",
            slot: slots[index],
            revealed: true,
            abilityActive: true,
            abilityTriggered: true,
            destroyed: false,
          });
        }
        break;
      }
      case "geyser": {
        const movedTargets = new Set<string>();
        const count = source.rarity === "mythical" ? 2 : 1;
        for (let index = 0; index < count; index += 1) {
          const targets = enemyHere.filter((target) => !movedTargets.has(target.instanceId) && target.lane === source.lane);
          const target = randomized(state, targets);
          const destinations = lanes.filter((id) => id !== source.lane && target && openSlots(state, id, target.ownerId).length);
          const dest = randomized(state, destinations);
          if (!target || !dest) break;
          if (!interceptEnemyAbility(state, target, source, () => { moveCard(state, source, dest, undefined, true, territorialTotemTurn); })
            && moveCard(state, target, dest, undefined, false, territorialTotemTurn)) movedTargets.add(target.instanceId);
        }
        break;
      }
      case "magnetize": {
        const target = randomized(state, state.board.filter((item) =>
          item.ownerId === source.ownerId && item.lane !== source.lane && !item.destroyed && canMove(state, item, source.lane!),
        ));
        if (target && moveCard(state, target, source.lane!, undefined, false, territorialTotemTurn)) {
          modify(state, target, source.rarity === "mythical" ? 3 : 2, source, { sourceId: "magnetize" });
        }
        break;
      }
      case "spike_trap": {
        const lane = laneFor(state, source.lane!);
        lane.spikeTrapDamage ??= Array(lane.spikeTrapOwners.length).fill(2);
        while (lane.spikeTrapDamage.length < lane.spikeTrapOwners.length) lane.spikeTrapDamage.push(2);
        lane.spikeTrapOwners.push(enemy(state, source.ownerId));
        lane.spikeTrapDamage.push(source.rarity === "mythical" ? 4 : 2);
        break;
      }
      case "reinforcer":
        for (const otherLane of lanes.filter((id) => Math.abs(lanes.indexOf(id) - lanes.indexOf(source.lane!)) === 1)) {
          for (const ally of side(state, otherLane, source.ownerId)) {
            const amount = roll(state, source.rarity === "mythical" ? 3 : 2) + 1;
            if (ally.staged) {
              ally.pendingReinforcerBonuses ??= [];
              ally.pendingReinforcerBonuses.push({ sourceInstanceId: source.instanceId, amount });
            } else {
              modify(state, ally, amount, source, { sourceId: "reinforcer" });
            }
          }
        }
        break;
      case "supporter": here.forEach((ally) =>
        modify(state, ally, roll(state, source.rarity === "mythical" ? 3 : 3) + (source.rarity === "mythical" ? 2 : 1), source)); break;
      case "blast": {
        const mythical = source.rarity === "mythical";
        let targets = enemyHere;
        let hitCount = 0;
        while (targets.length && hitCount < 100 && (hitCount === 0 || mythical && roll(state, 100) < 55)) {
          const target = randomized(state, targets);
          if (!target) break;
          modify(state, target, -(roll(state, mythical ? 4 : 4) + (mythical ? 3 : 2)), source);
          hitCount += 1;
          if (!mythical) break;
        }
        break;
      }
      case "overburden": {
        const targetCount = side(state, source.lane!, enemy(state, source.ownerId)).length;
        const damagePerSlot = source.rarity === "mythical" ? 2 : 1;
        enemyHere.forEach((target) => modify(state, target, -targetCount * damagePerSlot, source));
        break;
      }
      case "intimidate": {
        const power = (target: ComplexCard) => target.currentPower + cardAuraPower(state, target);
        const highest = enemyHere.length ? Math.max(...enemyHere.map(power)) : null;
        const target = highest === null ? undefined : randomized(state, enemyHere.filter((item) => power(item) === highest));
        if (target) modify(state, target, -(roll(state, source.rarity === "mythical" ? 5 : 3) + 2), source);
        break;
      }
      case "lone_hunter":
        if (side(state, source.lane!, source.ownerId).length === 1) {
          const mythical = source.rarity === "mythical";
          const gain = roll(state, mythical ? 4 : 3) + (mythical ? 3 : 2);
          const revealedEnemyCount = state.board.filter((item) =>
            item.ownerId !== source.ownerId
            && item.lane === source.lane
            && item.revealed
            && !item.destroyed
            && !item.staged,
          ).length;
          modify(state, source, gain * (revealedEnemyCount === 1 ? 2 : 1), source);
        }
        break;
      case "colony": modify(state, source,
        state.board.filter((item) => !item.destroyed && item.ownerId === source.ownerId).length
          * (source.rarity === "mythical" ? 2 : 1), source); break;
      case "ambush": {
        const sourceIndex = state.board.indexOf(source);
        const adjacentTargets = source.rarity === "mythical"
          ? state.board.filter((item) => item.ownerId !== source.ownerId && item.lane
            && Math.abs(lanes.indexOf(item.lane) - lanes.indexOf(source.lane!)) <= 1
            && item.revealed && !item.destroyed && !item.staged
            && state.board.indexOf(item) < sourceIndex
            && canAbilityTarget(state, source, item))
          : enemyHere.filter((item) => state.board.indexOf(item) < sourceIndex);
        if (source.rarity === "mythical") {
          adjacentTargets.forEach((target) => modify(state, target, -(roll(state, 4) + 2), source));
        } else {
          const target = randomized(state, adjacentTargets);
          if (target) modify(state, target, -(roll(state, 3) + 2), source);
        }
        break;
      }
      case "venomous": {
        const target = randomized(state, enemyHere);
        if (target) source.venomTargetId = target.instanceId;
        break;
      }
      case "sting": {
        const target = randomized(state, enemyHere);
        if (target) modify(state, target, -(roll(state, source.rarity === "mythical" ? 5 : 3) + (source.rarity === "mythical" ? 2 : 1)), source);
        break;
      }
      case "trample": {
        const targets = source.rarity === "mythical"
          ? state.board.filter((target) => target.ownerId !== source.ownerId && target.revealed
            && !target.destroyed && !target.staged && canAbilityTarget(state, source, target))
          : enemyHere;
        targets.forEach((target) => modify(state, target, source.rarity === "mythical" ? -(roll(state, 2) + 1) : -1, source));
        break;
      }
      case "massive": if (state.turn >= 5) modify(state, source, source.rarity === "mythical" ? 8 : 4, source); break;
      case "heavy": modify(state, source, source.rarity === "mythical" ? 6 : 5, source); break;
      case "zap": {
        if (source.rarity === "mythical") {
          const count = roll(state, 3) + 1;
          const targets = state.board.filter((target) =>
            target.ownerId !== source.ownerId && target.revealed && !target.destroyed && !target.staged
            && canAbilityTarget(state, source, target),
          );
          const struck = new Set<string>();
          for (let index = 0; index < count && targets.length; index += 1) {
            const target = randomized(state, targets.filter((item) => !struck.has(item.instanceId)));
            if (!target) break;
            struck.add(target.instanceId);
            modify(state, target, -(roll(state, 3) + 2), source);
          }
        } else {
          const target = randomized(state, enemyHere);
          if (target) modify(state, target, -(roll(state, 4) + 1), source);
        }
        break;
      }
      case "echolocation": {
        source.echolocationAvailableTurn = state.turn + 1;
        break;
      }
      case "soar": source.soarAvailableTurn = state.turn + 1; break;
      case "blood_pact":
        modify(state, source, -(roll(state, 3) + 1), source);
        allies.forEach((ally) => modify(state, ally, roll(state, source.rarity === "mythical" ? 4 : 3) + 1, source));
        break;
      case "predator": {
        if (!force && source.revealedTurn === state.turn) {
          const weakerEnemies = state.board.filter((item) =>
            item.ownerId !== source.ownerId
            && item.lane === source.lane
            && !item.destroyed
            && !item.staged
            && item.currentPower < source.currentPower,
          );
          for (const _enemy of weakerEnemies) modify(state, source, source.rarity === "mythical" ? 3 : 2, source, { sourceId: "predator" });
        }
        break;
      }
      case "ambusher": {
        const sourceIndex = state.board.indexOf(source);
        const revealedEnemies = state.board.filter((item) => item.ownerId !== source.ownerId
          && item.revealedTurn === state.turn && !item.destroyed && !item.staged && state.board.indexOf(item) < sourceIndex);
        if (source.rarity === "mythical") modify(state, source, 5 * revealedEnemies.length, source);
        else if (revealedEnemies.length) modify(state, source, 3, source);
        break;
      }
      case "overclock": modify(state, source, source.currentPower, source); source.status = "overclock"; break;
      default: break;
    }
  };
  doTrigger(card);
  if (laneFor(state, card.lane).factor === "double_tap" && card.abilityId === triggeredAbilityId) doTrigger(card);
}

function maybeEchoAbility(
  state: ComplexGameState,
  revealedCard: ComplexCard,
  territorialTotemTurn?: TerritorialTotemTurnResolution,
) {
  if (!hasRogueliteRelic(state, "echo_chamber", revealedCard.ownerId)
    || !useRogueliteOnce(state, `echo_chamber:${revealedCard.ownerId}`)) return;
  const eligible = state.board.filter((card) =>
    card.ownerId === revealedCard.ownerId && card.lane && card.revealed
      && card.abilityId !== "none" && activeIn(state, card) && card.abilityTriggered,
  );
  const target = randomized(state, eligible);
  if (target) {
    state.events.push(`Echo Chamber repeated ${target.name}'s revealed ability.`);
    trigger(state, target, true, 0, territorialTotemTurn);
  }
}

export function applyRogueliteBattleStartCurses(state: ComplexGameState) {
  const rogue = state.roguelite;
  if (!rogue) return;

  const player = state.players.find((item) => item.userId === rogue.playerUserId);
  if (!player) return;

  if (hasPlayerCurse(state, "withering_crown")) {
    const startingHand = new Set(player.hand);
    for (const card of player.deck) {
      if (!startingHand.has(card.instanceId)
        || card.powerChanges?.some((change) => change.sourceId === "withering_crown")) continue;
      card.currentPower -= 2;
      recordPowerChange(card, -2, "withering_crown");
    }
  }

  if (hasPlayerCurse(state, "lane_lock") && !rogue.laneLockTarget) {
    rogue.laneLockTarget = randomized(state, state.lanes)?.id ?? null;
  }
}

function canMove(
  state: ComplexGameState,
  card: ComplexCard,
  to: ComplexLaneId,
  ignoreRestrictions = false,
  projectedOccupiedSlots?: ReadonlySet<number>,
  projectedCapacity?: number,
) {
  if (isMythicalAutotomyToken(state, card)) return false;
  const baseCapacity = projectedCapacity ?? laneFor(state, to).slotsByPlayer[card.ownerId] ?? 4;
  const capacity = state.roguelite?.playerUserId === card.ownerId && hasRogueliteRelic(state, "cramped_battlefield")
    ? Math.min(4, baseCapacity)
    : baseCapacity;
  const hasDestinationSlot = projectedOccupiedSlots
    ? Array.from({ length: capacity }, (_, slot) => slot).some((slot) => !projectedOccupiedSlots.has(slot))
    : openSlots(state, to, card.ownerId).length > 0;
  if (!card.lane || card.status === "frozen" || card.lane === to || !hasDestinationSlot) return false;
  if (card.abilityId === "dive" && !state.board.some((other) =>
    other !== card && !other.destroyed && other.lane === to && other.elements.includes("Water"),
  )) return false;
  if (!ignoreRestrictions && (state.turn < (card.moveLockedUntilTurn??0)
    || card.abilityId === "heavy"
    || card.abilityId === "puff_away" && state.turn < (card.puffAwayAvailableTurn ?? Number.MAX_SAFE_INTEGER)
    || card.abilityId === "big_step" && state.turn < (card.bigStepAvailableTurn ?? Number.MAX_SAFE_INTEGER)
    || card.abilityId === "wind_slicer" && (card.windSlicerMoveCount ?? 0) >= 2)) return false;
  if (!ignoreRestrictions && [card.lane, to].some((laneId) => state.board.some((item) =>
    item.lane === laneId && item.ownerId !== card.ownerId && activeIn(state, item) && item.abilityId === "sentry"))) return false;
  if (!ignoreRestrictions && state.turn > 3 && (laneFor(state, card.lane).factor === "frozen_wasteland" || laneFor(state, to).factor === "frozen_wasteland")) return false;
  return true;
}
function moveCard(
  state: ComplexGameState,
  card: ComplexCard,
  to: ComplexLaneId,
  requestedSlot?: number,
  ignoreRestrictions = false,
  territorialTotemTurn?: TerritorialTotemTurnResolution,
) {
  if (!canMove(state, card, to, ignoreRestrictions)) return false;
  const pronkingActive = card.abilityId === "pronking" && activeIn(state, card);
  const movedAbility = card.abilityId;
  const from = card.lane!;
  const fromSlot = card.slot;
  const fromFactor = laneFor(state, from).factor;
  const toFactor = laneFor(state, to).factor;
  const slots = openSlots(state, to, card.ownerId);
  const slot = requestedSlot === undefined ? slots[0] : slots.includes(requestedSlot) ? requestedSlot : undefined;
  if (slot === undefined) return false;
  for (const pursuer of side(state, from, enemy(state, card.ownerId)).filter((item) =>
    activeIn(state, item) && item.abilityId === "pursuit")) {
    modify(state, pursuer, pursuer.rarity === "mythical" ? 4 : 3, pursuer);
    pursuer.pursuitTargetLane = to;
    pursuer.pursuitAvailableTurn = state.turn + 1;
  }
  if (fromFactor === "no_entry") modify(state, card, -2, undefined, { sourceId: fromFactor });
  card.lane = to;
  card.slot = slot;
  card.movedTurn = state.turn;
  markAutotomyTokenMoved(card);
  if (movedAbility === "wind_slicer") {
    card.windSlicerMoveCount = (card.windSlicerMoveCount ?? 0) + 1;
    const targets = side(state, to, enemy(state, card.ownerId));
    const target = randomized(state, targets);
    const damage = card.windSlicerMoveCount === 1 ? -3 : -5;
    if (target) modify(state, target, damage, card, { sourceId: "wind_slicer" });
  }
  if (movedAbility === "puff_away" && activeIn(state, card)) {
    modify(state, card, roll(state, 3) + 1, card, { sourceId: "puff_away" });
    if (roll(state, 100) < 20 && fromSlot !== null
      && !side(state, from, card.ownerId).some((item) => item.slot === fromSlot)) {
      state.board.push({
        ...card,
        instanceId: `${card.instanceId}:puff:${state.turn}`,
        cardId: `${card.cardId}:puff_clone`,
        name: `${card.name} Clone`,
        abilityId: "none",
        basePower: card.currentPower,
        currentPower: card.currentPower,
        powerChanges: [],
        lane: from,
        slot: fromSlot,
        revealed: true,
        staged: false,
        abilityActive: false,
        abilityTriggered: true,
        destroyed: false,
        immune: false,
        protected: false,
        status: undefined,
        possessionTarget: undefined,
        possessionPhasmos: undefined,
      });
    }
  }
  if (toFactor === "no_entry") modify(state, card, -2, undefined, { sourceId: toFactor });
  if (card.ownerId===state.roguelite?.playerUserId&&hasRogueliteRelic(state,"rusted_fang")) modify(state,card,-1,undefined,{sourceId:"rusted_fang"});
  if (card.ownerId===state.roguelite?.playerUserId&&hasRogueliteRelic(state,"gravity_well")) modify(state,card,-2,undefined,{sourceId:"gravity_well"});
  if (card.ownerId===state.roguelite?.playerUserId&&hasRogueliteRelic(state,"windrunner")
    &&useRogueliteOnce(state,`windrunner:${state.turn}`)) modify(state,card,1,undefined,{sourceId:"windrunner"});
  if (card.abilityId === "dive" && activeIn(state, card)) {
    modify(state, card, card.rarity === "mythical" ? 3 : 2, card, { sourceId: "dive" });
  }
  if (card.abilityId === "traveler" && activeIn(state, card) && card.rarity === "mythical") {
    modify(state, card, 2, card, { sourceId: "traveler" });
  }
  if (card.abilityId === "migratory" && activeIn(state, card)) modify(state, card, card.rarity === "mythical" ? 3 : 1, card);
  if (pronkingActive) modify(state, card, card.rarity === "mythical" ? 2 : 1, card, { sourceId: "pronking" });
  for (const starry of state.board.filter((item) => item !== card && item.ownerId === card.ownerId
    && activeIn(state, item) && item.abilityId === "starry_way")) {
    modify(state, card, roll(state, 3) + 1, starry, { sourceId: "starry_way" });
  }
  if (movedAbility === "big_step" && activeIn(state, card)) {
    if (to === "left") {
      for (const ally of side(state, to, card.ownerId)) modify(state, ally, 1, card, { sourceId: "big_step" });
    } else if (to === "middle") {
      const candidates = state.players.flatMap((player) => {
        const open = openSlots(state, to, player.userId);
        return open.length ? player.hand.map((instanceId) => ({ player, instanceId, slot: open[0] })) : [];
      });
      const chosen = randomized(state, candidates);
      const player = chosen?.player;
      const summon = chosen ? chosen.player.deck.find((item) => item.instanceId === chosen.instanceId) : undefined;
      if (player && summon) {
        player.hand = player.hand.filter((instanceId) => instanceId !== summon.instanceId);
        summon.lane = to;
        summon.slot = chosen.slot;
        summon.staged = false;
        summon.revealed = laneFor(state, to).factor !== "hidden_lane";
        summon.revealedTurn = summon.revealed ? state.turn : null;
        summon.abilityTriggered = false;
        state.board.push(summon);
        if (summon.revealed) trigger(state, summon, false, 0, territorialTotemTurn);
        if (territorialTotemTurn) onCardPlayed(state, summon, territorialTotemTurn);
      }
    } else {
      for (const foe of side(state, to, enemy(state, card.ownerId))) modify(state, foe, -1, card, { sourceId: "big_step" });
    }
  }
  if (card.elements.includes("Air") && hasRogueliteRelic(state, "skyfeather", card.ownerId)) {
    modify(state, card, 1, undefined, { sourceId: "skyfeather" });
  }
  onEnemyEnteredPredatorLane(state, card);
  return true;
}

export function validateComplexPlan(state: ComplexGameState, userId: string, plan: ComplexPlanPlay[]): string[] {
  const player = state.players.find((p) => p.userId === userId);
  if (!player || state.phase !== "planning") return ["This match is not accepting a turn plan."];
  if (state.pendingCatalystChoices?.length) return ["Choose a lane for Catalyst before continuing the match."];
  if (player.locked) return ["Your turn plan is already locked."];
  const issues: string[] = [];
  const commanderPlanned = plan.some((play) =>
    (play.action ?? "play") === "play"
    && player.hand.includes(play.instance_id)
    && commanderGrantsCurrentTurnAction(cardFor(state, userId, play.instance_id)),
  );
  const allowance = actionsAvailable(state.turn, commanderPlanned,
    (state.bonusActionsByPlayer?.[userId] ?? 0)
      + (state.turnActionBonusesByPlayer?.[userId]?.[state.turn] ?? 0),
    state.actionPenaltiesByPlayer?.[userId] ?? 0,
    state.roguelite?.boss && userId !== state.roguelite.playerUserId ? 2 : undefined);
  let spent = 0, heavyBurdenCharged = false, migrationCharmUsed = false, wildPassageUsed = false;
  let laneBreakerUsed = false, quickDeploymentUsed = false;
  let freeCommanderPlaysUsed = 0;
  const freeCommanderPlays = state.freeCardPlaysByPlayer?.[userId]?.[state.turn] ?? 0;
  const seen = new Set<string>(), projectedSlots = new Map<ComplexLaneId, Set<number>>(), projectedLaneCapacities = new Map<string, number>(), abilityLaneCount = new Map<string, number>(), soarSourcesUsed = new Set<string>();
  const capacityForLane = (laneId: ComplexLaneId) =>
    projectedLaneCapacities.get(laneId) ?? laneFor(state, laneId).slotsByPlayer[userId] ?? 4;
  for (const laneId of lanes) {
    projectedSlots.set(laneId, new Set(side(state, laneId, userId)
      .map((card) => card.slot)
      .filter((slot): slot is number => Number.isInteger(slot))));
  }
  for (const play of plan) {
    const card = cardFor(state, userId, play.instance_id);
    const action = play.action ?? "play";
    if (!card) { issues.push("That card is not in your hand or deck."); continue; }
    if (seen.has(play.instance_id)) { issues.push("Each planned action must use a different card."); continue; }
    if (action !== "play" && action !== "move") { issues.push("Choose a valid card action."); continue; }
    if (!lanes.includes(play.lane) || !Number.isInteger(play.slot) || play.slot < 0) { issues.push("Choose a valid lane and slot."); continue; }
    if (action === "play" && !player.hand.includes(play.instance_id)) { issues.push("Each played card must be in your hand."); continue; }
    if (action === "play" && (state.unavailableCardIds?.[userId] ?? []).includes(card.cardId)) {
      issues.push("This card is temporarily unavailable for the current battle.");
      continue;
    }
    if (action === "play" && (state.unavailableInstanceIdsByPlayer?.[userId] ?? []).includes(card.instanceId)) {
      const corruptedSelectionActive = state.roguelite?.cursedRelics?.some((relic) => relic.id === "corrupted_selection");
      issues.push(corruptedSelectionActive
        ? `Corrupted Selection randomly disables one card in your hand each turn. ${card.name} is blocked this turn.`
        : `${card.name} is unavailable for this turn.`);
      continue;
    }
    if (action === "play" && card.abilityId !== "phase"
      && state.roguelite?.lockedLane === play.lane) {
      issues.push("Lane Lock prevents playing cards into this lane for the rest of the battle.");
      continue;
    }
    let movePlanAllowed = action !== "move";
    if (action === "move") {
      if (state.turn <= 2 && hasRogueliteRelic(state, "sealed_passage", userId)) {
        issues.push("Sealed Passage prevents voluntary moves during the first two turns.");
        continue;
      }
      const soarSourceId = typeof play.choices?.soar_source_instance_id === "string"
        ? play.choices.soar_source_instance_id : null;
      const soarSource = soarSourceId
        ? state.board.find((item) => item.instanceId === soarSourceId && item.ownerId === userId)
        : undefined;
      const pronking = card.abilityId === "pronking" && activeIn(state, card);
      const pursuing = card.abilityId === "pursuit" && activeIn(state, card)
        && card.pursuitAvailableTurn === state.turn && card.pursuitTargetLane === play.lane;
      const puffAway = card.abilityId === "puff_away" && activeIn(state, card)
        && state.turn >= (card.puffAwayAvailableTurn ?? Number.MAX_SAFE_INTEGER);
      const bigStep = card.abilityId === "big_step" && activeIn(state, card)
        && state.turn >= (card.bigStepAvailableTurn ?? Number.MAX_SAFE_INTEGER);
      const windSlicer = card.abilityId === "wind_slicer" && activeIn(state, card)
        && (card.windSlicerMoveCount ?? 0) < 2;
      const soaring = !!soarSource && soarSource.abilityId === "soar" && activeIn(state, soarSource)
        && soarSource.soarAvailableTurn === state.turn && soarSource.lane === card.lane
        && (soarSource.rarity === "mythical" || !soarSourcesUsed.has(soarSource.instanceId));
      const moveRelic=play.choices?.roguelite_move_relic;
      const migrationMove=moveRelic==="migration_charm"&&!migrationCharmUsed
        &&hasRogueliteRelic(state,"migration_charm",userId)&&card.ownerId===userId&&!!card.lane&&card.revealed
        &&canMove(state,card,play.lane,false,projectedSlots.get(play.lane),capacityForLane(play.lane));
      const wildPassageMove=moveRelic==="wild_passage"&&!wildPassageUsed
        &&hasRogueliteRelic(state,"wild_passage",userId)&&card.ownerId===userId&&!!card.lane&&card.revealed
        &&canMove(state,card,play.lane,true,projectedSlots.get(play.lane),capacityForLane(play.lane));
      const laneBreakerMove=moveRelic==="lane_breaker"&&!laneBreakerUsed
        &&hasRogueliteRelic(state,"lane_breaker",userId)&&card.ownerId===userId&&!!card.lane&&card.revealed
        &&side(state,play.lane,enemy(state,userId)).length>0&&canMove(state,card,play.lane,false,projectedSlots.get(play.lane),capacityForLane(play.lane));
      if (
        card.ownerId !== userId || (!pronking && !pursuing && !puffAway && !bigStep && !windSlicer && !soaring && !migrationMove && !wildPassageMove && !laneBreakerMove)
        || !card.lane || !card.revealed || (card.movedTurn === state.turn && !migrationMove)
        || !canMove(state, card, play.lane, wildPassageMove, projectedSlots.get(play.lane), capacityForLane(play.lane))
      ) {
        issues.push("This card is not eligible to move with its ability.");
        continue;
      }
      movePlanAllowed = true;
      if(migrationMove)migrationCharmUsed=true;
      if(wildPassageMove)wildPassageUsed=true;
      if(laneBreakerMove)laneBreakerUsed=true;
      if (soaring && soarSource?.rarity !== "mythical") soarSourcesUsed.add(soarSource!.instanceId);
    }
    seen.add(play.instance_id);
    const lane = laneFor(state, play.lane);
    const capacity = capacityForLane(play.lane);
    const occupiedSlots = projectedSlots.get(play.lane)!;
    if (play.slot >= capacity || occupiedSlots.has(play.slot)) {
      issues.push("That lane slot is already occupied.");
    } else if (action !== "move" || movePlanAllowed) {
      if (action === "move" && card.lane && card.slot !== null) {
        projectedSlots.get(card.lane)?.delete(card.slot);
      }
      occupiedSlots.add(play.slot);
    }
    if (action === "play" && lane.factor === "fenced_off") issues.push("Fenced Off cards can only be moved into this lane.");
    if (action === "play" && lane.factor === "no_play" && card.abilityId !== "phase") issues.push("Cards cannot be played directly into No Play.");
    if (action === "play" && state.turn > 3 && lane.factor === "frozen_wasteland") {
      issues.push("Frozen Wasteland prevents cards from being played there after Turn 3.");
    }
    if (action === "play") {
      const decree = [...side(state, play.lane, userId), ...side(state, play.lane, enemy(state, userId))].find((item) =>
        item.instanceId !== card.instanceId && activeIn(state, item) && item.abilityId === "kings_decree");
      if (decree && card.currentPower <= decree.currentPower) {
        issues.push(`Cards need more Power than ${decree.name} to be played into this lane.`);
      }
    }
    if (action === "play") {
      const sentry = side(state, play.lane, enemy(state, userId)).find((item) =>
        activeIn(state, item) && item.abilityId === "sentry" && item.rarity === "mythical");
      if (sentry && sentry.ownerId !== userId && projectedSlots.get(play.lane)!.size > side(state, play.lane, sentry.ownerId).length) {
        issues.push("Mythical Sentry prevents you from playing more cards here than the opposing side has in this lane.");
      }
    }
    const requiredRarity = rarityFactors[lane.factor];
    const oneOfOneFakimal = card.category === "Fakimal" && card.rarity === "one_of_one";
    if (action === "play" && requiredRarity && card.rarity !== requiredRarity && !oneOfOneFakimal && card.abilityId !== "phase") issues.push(`Only ${requiredRarity} cards may be played in this lane.`);
    if (action === "play" && lane.factor === "common_only" && card.rarity !== "common" && !oneOfOneFakimal && card.abilityId !== "phase") issues.push("Only Common cards may be played in this lane.");
    if (lane.factor === "one_card_only" && projectedSlots.get(play.lane)!.size > 1) issues.push("This lane allows only one card per player.");
    if (action === "play" && card.abilityId === "phase") {
      if (state.turn < 1) issues.push("Phase is not available before the first turn.");
    }
    const laneAbility = `${card.abilityId}|${play.lane}`;
    const laneLimit = laneLimits[card.abilityId];
    if (laneLimit) {
      const existingLaneCount = side(state, play.lane, userId)
        .filter((item) => !item.destroyed && item.abilityId === card.abilityId).length;
      const plannedLaneDelta = abilityLaneCount.get(laneAbility) ?? 0;
      if (existingLaneCount + plannedLaneDelta >= laneLimit) {
        issues.push(card.abilityId === "heavy"
          ? "Only one Heavy card per lane per player is allowed."
          : `${card.abilityId} is limited to one per lane.`);
      }
      if (action === "move" && card.lane) {
        const sourceAbilityLane = `${card.abilityId}|${card.lane}`;
        abilityLaneCount.set(sourceAbilityLane, (abilityLaneCount.get(sourceAbilityLane) ?? 0) - 1);
      }
      abilityLaneCount.set(laneAbility, plannedLaneDelta + 1);
    }
    let cost = action === "move" ? 0 : complexCardPlayActionCost(lane.factor, card.abilityId);
    if (action === "play" && state.turn === 2 && !quickDeploymentUsed
      && hasRogueliteRelic(state, "quick_deployment", userId)) {
      cost = 0;
      quickDeploymentUsed = true;
    }
    if (action === "play" && cost > 0 && freeCommanderPlaysUsed < freeCommanderPlays) {
      cost = 0;
      freeCommanderPlaysUsed += 1;
    }
    const burden = action === "play" && allowance > 1 && !heavyBurdenCharged
      && hasRogueliteRelic(state, "heavy_burden", userId) ? 1 : 0;
    if (action === "play" && !heavyBurdenCharged) heavyBurdenCharged = true;
    if (spent + cost + burden > allowance) issues.push(`You have ${allowance} play action(s) this turn.`);
    spent += cost + burden;
    if (action === "play" && card.abilityId === "allogenic") {
      const chosenSide = typeof play.choices?.side_user_id === "string" ? play.choices.side_user_id : userId;
      if (!state.players.some((item) => item.userId === chosenSide)) {
        issues.push("Choose a valid side for Burrow’s extra lane slots.");
      } else if (chosenSide === userId) {
        if (!["no_abilities", "hidden_lane"].includes(lane.factor)) {
          projectedLaneCapacities.set(play.lane, capacity + (card.rarity === "mythical" ? 2 : 1));
        }
      }
    }
    if (action === "play" && card.abilityId === "eco_builder" && card.rarity === "mythical") {
      const allowedFactors = getEcoBuilderChoiceFactors(state, play.lane);
      const selectedFactor = play.choices?.eco_builder_factor_id;
      if (typeof selectedFactor !== "string" || !allowedFactors.includes(selectedFactor as ComplexLaneFactorId)) {
        issues.push("Choose an available lane factor for Mythical Eco Builder.");
      }
    }
    if (action === "play" && card.abilityId === "nullified") {
      const selectedTargetId = typeof play.choices?.nullifier_target_instance_id === "string"
        ? play.choices.nullifier_target_instance_id
        : null;
      const eligibleTargets = getComplexNullifierTargets(state, card, play.lane);
      if (selectedTargetId && !eligibleTargets.some((target) => target.instanceId === selectedTargetId)) {
        issues.push("Choose a visible, eligible enemy card in the same lane for Nullifier.");
      } else if (eligibleTargets.length && !selectedTargetId) {
        issues.push("Choose a visible enemy card in this lane for Nullifier.");
      }
    }
  }
  return [...new Set(issues)];
}

function drawForTurn(state: ComplexGameState) {
  const events: string[] = [];
  for (const player of state.players) {
    const count = 2 + (player.hasDrawBonus ? 1 : 0)
      + (state.drawBonusesByPlayer?.[player.userId]?.[state.turn] ?? 0);
    player.hasDrawBonus = false;
    let drawn = 0;
    for (let i = 0; i < count; i += 1) {
      const id = player.drawPile.shift();
      if (id) { player.hand.push(id); drawn += 1; }
    }
    events.push(`${player.userId === state.players[0].userId ? "Player 1" : "Player 2"} drew ${drawn} card(s).`);
  }
  return events;
}

type TerritorialTotemTurnResolution = {
  playerPlayedLanes: Set<ComplexLaneId>;
  enemyEntriesByLane: Map<ComplexLaneId, ComplexCard[]>;
  triggeredEnemyInstances: Set<string>;
};

function onCardPlayed(state: ComplexGameState, card: ComplexCard, territorialTotemTurn: TerritorialTotemTurnResolution) {
  const totemOwnerId = state.roguelite?.playerUserId;
  if (totemOwnerId && card.lane && hasRogueliteRelic(state, "territorial_totem", totemOwnerId)) {
    if (card.ownerId === totemOwnerId) {
      territorialTotemTurn.playerPlayedLanes.add(card.lane);
    } else {
      const entries = territorialTotemTurn.enemyEntriesByLane.get(card.lane) ?? [];
      entries.push(card);
      territorialTotemTurn.enemyEntriesByLane.set(card.lane, entries);
    }
    if (territorialTotemTurn.playerPlayedLanes.has(card.lane)) {
      for (const enemyEntry of territorialTotemTurn.enemyEntriesByLane.get(card.lane) ?? []) {
        if (territorialTotemTurn.triggeredEnemyInstances.has(enemyEntry.instanceId)) continue;
        for (const ally of side(state, card.lane, totemOwnerId)) {
          modify(state, ally, 1, undefined, { sourceId: "territorial_totem" });
        }
        territorialTotemTurn.triggeredEnemyInstances.add(enemyEntry.instanceId);
      }
    }
  }
  if(state.roguelite&&card.ownerId!==state.roguelite.playerUserId&&hasRogueliteRelic(state,"elemental_drain",state.roguelite.playerUserId)) {
    for(const ally of side(state,card.lane!,state.roguelite.playerUserId)) if(card.elements.some((element)=>ally.elements.includes(element))) {
      modify(state,ally,-1,undefined,{sourceId:"elemental_drain"});
    }
  }
  for (const rival of state.board.filter((item) => item.ownerId !== card.ownerId && activeIn(state, item))) {
    if (rival.abilityId === "opportunist" && rival.lane === card.lane) {
      modify(state, rival, roll(state, 2) + (rival.rarity === "mythical" ? 2 : 1), card, { sourceId: "opportunist" });
    }
    if (rival.abilityId === "territorial" && rival.lane && card.lane
      && Math.abs(lanes.indexOf(rival.lane) - lanes.indexOf(card.lane)) <= 1) {
      const chanceThreshold = rival.rarity === "mythical" ? 7 : 5;
      if (roll(state, 10) < chanceThreshold) {
        modify(state, rival, 1, rival, { sourceId: "territorial" });
      }
    }
  }
}

function onEnemyEnteredPredatorLane(state: ComplexGameState, card: ComplexCard) {
  if (card.staged || card.destroyed || !card.lane) return;
  for (const predator of state.board.filter((item) =>
    item.ownerId !== card.ownerId
    && item.lane === card.lane
    && item.abilityId === "predator"
    && item.revealed
    && activeIn(state, item),
  )) {
    if (card.currentPower < predator.currentPower) {
      modify(state, predator, predator.rarity === "mythical" ? 3 : 2, predator, { sourceId: "predator" });
    }
  }
}

function revealPlay(
  state: ComplexGameState,
  player: ComplexPlayerState,
  play: ComplexPlanPlay,
  rivalReservedSlots: number[],
  territorialTotemTurn: TerritorialTotemTurnResolution,
) {
  const card = cardFor(state, player.userId, play.instance_id)!;
  const playedAbilityId = card.abilityId;
  if (state.roguelite && player.userId === state.roguelite.playerUserId
    && hasRogueliteRelic(state,"broken_compass") && useRogueliteOnce(state,"broken_compass")) {
    const destinations=lanes.flatMap((laneId)=>openSlots(state,laneId,player.userId).map((slot)=>({laneId,slot})));
    const destination=randomized(state,destinations);
    if(destination){play.lane=destination.laneId;play.slot=destination.slot;state.events.push("Broken Compass sent the card to a random lane.");}
  }
  player.hand = player.hand.filter((id) => id !== card.instanceId);
  state.board = state.board.filter((item) => item !== card);
  const lane = laneFor(state, play.lane);
  card.destroyed = false;
  card.abilityTriggered = false;
  card.choices = play.choices;
  const revealedBeforeItsPlay = card.revealed;
  card.lane = play.lane; card.slot = play.slot; card.staged = false;
  card.revealed = revealedBeforeItsPlay || lane.factor !== "hidden_lane" && card.abilityId !== "batesian_mimicry";
  card.revealedTurn = card.revealed ? state.turn : null;
  if (activeIn(state, card) && card.abilityId === "immune") card.immune = true;
  const revealReset = card.basePower - card.currentPower;
  if (lane.factor === "random_power") {
    const powerBeforeReroll = card.currentPower;
    const diceCount = card.rarity === "one_of_one" ? roll(state, 4) + 3 : roll(state, 5) + 1;
    card.powerRolls = Array.from({ length: diceCount }, () => roll(state, 4) + 1);
    card.basePower = card.powerRolls.reduce((sum, n) => sum + n, 0)
      + (card.category === "Fusion" ? card.fusionBonus ?? 0 : 0);
    card.currentPower = card.basePower;
    recordPowerChange(card, card.currentPower - powerBeforeReroll, lane.factor);
    state.events.push(`${card.name}'s Power rerolled to ${diceCount}D4 (${card.basePower}).`);
  } else {
    card.currentPower = card.basePower;
    recordPowerChange(card, revealReset, "play");
  }
  if (card.abilityId === "mirage") {
    card.status = undefined;
    card.disguise = undefined;
    card.miragePowerCopied = false;
  }
  if (state.roguelite && player.userId===state.roguelite.playerUserId && hasRogueliteRelic(state,"mimics_curse")
    && useRogueliteOnce(state,"mimics_curse")) {
    nullifyAbility(state, card);
    state.events.push(`${card.name}'s ability was nullified by Mimic's Curse.`);
  }
  if (activeIn(state, card) && card.abilityId === "mirage") {
    const previousInstanceId = state.lastPlayedInstanceByPlayer?.[player.userId];
    const previousCard = previousInstanceId
      ? cardFor(state, player.userId, previousInstanceId)
      : undefined;
    if (previousCard && previousCard.instanceId !== card.instanceId) {
      const previousPower = previousCard.currentPower;
      const powerChange = previousPower - card.currentPower;
      card.currentPower = previousPower;
      card.miragePowerCopied = true;
      recordPowerChange(card, powerChange, "mirage");
    }
    const disguise = randomized(state, player.deck.filter((item) => item.instanceId !== card.instanceId));
    if (disguise) {
      card.status = "mirage";
      card.disguise = { cardId: disguise.cardId, name: disguise.name, rarity: disguise.rarity, elements: disguise.elements };
    }
  }
  if (state.roguelite && player.userId===state.roguelite.playerUserId) {
    if(hasRogueliteRelic(state,"sharpened_claws")&&useRogueliteOnce(state,"sharpened_claws")) modify(state,card,2,undefined,{sourceId:"sharpened_claws"});
    if(hasRogueliteRelic(state,"diminishing_curse")&&useRogueliteOnce(state,`diminishing_curse:${state.turn}`)) modify(state,card,-2,undefined,{sourceId:"diminishing_curse"});
    if(hasRogueliteRelic(state,"frozen_chains")&&useRogueliteOnce(state,`frozen_chains:${state.turn}`)) card.moveLockedUntilTurn=state.turn+1;
  }
  if (state.roguelite && player.userId===state.roguelite.playerUserId && hasRogueliteRelic(state,"territorial_curse")
    && side(state,play.lane,player.userId).length>0) modify(state,card,-2,undefined,{sourceId:"territorial_curse"});
  if (lane.factor === "water_plus_two" && card.elements.includes("Water")) { card.basePower += 2; modify(state, card, 2, undefined, { sourceId: lane.factor }); }
  if (lane.factor === "air_plus_two" && card.elements.includes("Air")) { card.basePower += 2; modify(state, card, 2, undefined, { sourceId: lane.factor }); }
  if (lane.factor === "earth_plus_two" && card.elements.includes("Earth")) { card.basePower += 2; modify(state, card, 2, undefined, { sourceId: lane.factor }); }
  if (lane.factor === "high_tide" && !card.elements.includes("Water")) card.elements.push("Water");
  if (lane.factor === "cursed_ground") modify(state, card, -2, undefined, { sourceId: lane.factor });
  if(state.roguelite?.earthshakerLane===play.lane&&card.ownerId!==state.roguelite.playerUserId) modify(state,card,-1,undefined,{sourceId:"earthshaker"});
  if (lane.factor === "treasure_grounds" && !lane.firstPlayedBy.includes(player.userId)) { card.basePower += 4; modify(state, card, 4, undefined, { sourceId: lane.factor }); lane.firstPlayedBy.push(player.userId); }
  if (lane.factor === "bountiful") player.hasDrawBonus = true;
  const trapIndex = lane.spikeTrapOwners.indexOf(player.userId);
  if (trapIndex >= 0) {
    const trapSourceOwnerId = enemy(state, lane.spikeTrapOwners[trapIndex]);
    const trapSource = state.board.find((item) => item.ownerId === trapSourceOwnerId && item.lane === card.lane && item.abilityId === "spike_trap")
      ?? state.players.find((item) => item.userId === trapSourceOwnerId)?.deck.find((item) => item.abilityId === "spike_trap");
    const trapDamage = lane.spikeTrapDamage?.[trapIndex] ?? 2;
    modify(state, card, -trapDamage, trapSource, { sourceId: "spike_trap" });
    lane.spikeTrapOwners.splice(trapIndex, 1);
    lane.spikeTrapDamage?.splice(trapIndex, 1);
  }
  if (activeIn(state, card) && card.abilityId === "submerged") card.submergedUntilTurn = state.turn;
  if (activeIn(state, card) && card.abilityId === "commander") {
    player.commanderPlayedThisTurn = true;
    if (card.rarity === "mythical" && !player.mythicalCommanderPlayedThisTurn) {
      player.mythicalCommanderPlayedThisTurn = true;
      if (state.turn < state.turnLimit) {
        state.freeCardPlaysByPlayer ??= {};
        state.freeCardPlaysByPlayer[player.userId] ??= {};
        const nextTurn = state.turn + 1;
        state.freeCardPlaysByPlayer[player.userId][nextTurn] =
          (state.freeCardPlaysByPlayer[player.userId][nextTurn] ?? 0) + 2;
        state.events.push(`${card.name}'s Mythical Commander grants two free card plays next turn.`);
      }
    }
  }
  state.board.push(card);
  state.lastPlayedInstanceByPlayer ??= {};
  state.lastPlayedInstanceByPlayer[player.userId] = card.instanceId;
  if (state.roguelite) {
    state.roguelite.cardsPlayedThisTurnByPlayer ??= {};
    state.roguelite.cardsPlayedThisTurnByPlayer[player.userId] =
      (state.roguelite.cardsPlayedThisTurnByPlayer[player.userId] ?? 0) + 1;
    state.roguelite.lastPlayedInstanceByPlayer ??= {};
    state.roguelite.lastPlayedInstanceByPlayer[player.userId] = card.instanceId;
    if (state.roguelite.cardsPlayedThisTurnByPlayer[player.userId] === 2
      && hasRogueliteRelic(state, "second_placement", player.userId)) {
      modify(state, card, 1, undefined, { sourceId: "second_placement" });
    }
  }
  if (lane.factor === "dead_zone") {
    lane.deadZonePlayers ??= [];
    if (!lane.deadZonePlayers.includes(player.userId)) {
      lane.deadZonePlayers.push(player.userId);
      state.events.push(`Dead Zone destroyed ${card.name}, the first card its owner played here.`);
      destroy(state, card);
      if (card.destroyed) {
        card.destructionFx = "none";
        card.revealed = false;
        card.revealedTurn = null;
        card.abilityTriggered = true;
      } else {
        state.lastPlayedAbilityByPlayer ??= {};
        state.lastPlayedAbilityByPlayer[player.userId] = playedAbilityId;
      }
      return;
    }
  }
  if (card.elements.includes("Water")
    && side(state, play.lane, player.userId).some((ally) => ally !== card && ally.elements.includes("Water"))
    && hasRogueliteRelic(state, "tidal_crown", player.userId)) {
    modify(state, card, 2, undefined, { sourceId: "tidal_crown" });
  }
  for (const pending of card.pendingReinforcerBonuses ?? []) {
    const source = state.board.find((item) => item.instanceId === pending.sourceInstanceId);
    if (source) modify(state, card, pending.amount, source, { sourceId: "reinforcer" });
  }
  delete card.pendingReinforcerBonuses;
  for (const execution of state.board) {
    if (execution !== card && execution.ownerId === player.userId
      && execution.abilityId === "execution" && !execution.executionTargetInstanceId
      && activeIn(state, execution)) {
      execution.executionTargetInstanceId = card.instanceId;
    }
  }
  if(state.roguelite?.playerUserId===player.userId&&hasRogueliteRelic(state,"death_sentence")) {
    const highest=Math.max(...player.deck.map((item)=>item.currentPower));
    if(card.currentPower>=highest) card.status="death_sentence";
  }
  onCardPlayed(state, card, territorialTotemTurn);
  if (lane.factor === "mirror_hall" && !lane.mirrorHallPlayers.includes(player.userId)) {
    lane.mirrorHallPlayers.push(player.userId);
    const rival = state.players.find((item) => item.userId !== player.userId)!;
    const slot = openSlots(state, card.lane, rival.userId).find((candidate) => !rivalReservedSlots.includes(candidate));
    if (slot !== undefined) state.board.push({
      ...card, instanceId: `${card.instanceId}:mirror`, ownerId: rival.userId, slot, abilityId: "none",
      abilityActive: false, abilityTriggered: true, immune: false, protected: false,
      submergedUntilTurn: null, status: undefined, disguise: undefined, revealed: true,
    });
  }
  const curseSuppressesTrigger=state.roguelite&&player.userId===state.roguelite.playerUserId
    && card.revealed&&card.abilityId!=="none"&&hasRogueliteRelic(state,"nullifying_crown")
    && useRogueliteOnce(state,`nullifying_crown:${state.turn}`);
  const suppressesSummon=state.roguelite&&player.userId===state.roguelite.playerUserId
    && hasRogueliteRelic(state,"ancient_silence")
    && ["herd","brooder","colony","swarm","hatchery","clone"].includes(card.abilityId);
  const silent=state.roguelite&&player.userId===state.roguelite.playerUserId&&hasRogueliteRelic(state,"silent_battlefield");
   if (card.destroyed) {
     card.revealed = false;
     card.revealedTurn = null;
     card.abilityTriggered = true;
   } else if (card.revealed && !curseSuppressesTrigger && !suppressesSummon && !silent) {
     trigger(state, card, false, 0, territorialTotemTurn);
     maybeEchoAbility(state, card, territorialTotemTurn);
   }
  else if(curseSuppressesTrigger||suppressesSummon||silent) card.abilityTriggered=true;
  onEnemyEnteredPredatorLane(state, card);
  state.events.push(card.status === "mirage" ? `A card entered the ${card.lane} lane.` : card.revealed ? `${card.name} was played to ${card.lane}.` : `An unrevealed card was played to ${card.lane}.`);
  state.lastPlayedAbilityByPlayer ??= {};
  state.lastPlayedAbilityByPlayer[player.userId] = playedAbilityId;
}

function stagePlay(state: ComplexGameState, player: ComplexPlayerState, play: ComplexPlanPlay) {
  const card = cardFor(state, player.userId, play.instance_id)!;
  player.hand = player.hand.filter((id) => id !== card.instanceId);
  state.board = state.board.filter((item) => item !== card);
  delete card.pendingReinforcerBonuses;
  card.choices = play.choices;
  card.lane = play.lane;
  card.slot = play.slot;
  card.revealed = false;
  card.staged = true;
  card.revealedTurn = null;
  card.abilityTriggered = false;
  state.board.push(card);
}

function cardAuraPower(state: ComplexGameState, card: ComplexCard) {
  if (!card.lane || card.destroyed) return 0;
  const allies = resolvedSide(state, card.lane, card.ownerId);
  return cardAuraChanges(state, card).reduce((sum, change) => sum + change.amount, 0);
}

function cardAuraChanges(state: ComplexGameState, card: ComplexCard): ComplexPowerChange[] {
  if (!card.lane || card.destroyed) return [];
  const allies = side(state, card.lane, card.ownerId);
  const changes: ComplexPowerChange[] = [];
  const boardAllies = state.board.filter((item) => item.ownerId === card.ownerId && !item.destroyed && item.lane);
  if (card.abilityId === "none" && !card.staged) {
    const activeRallies = boardAllies.filter((source) =>
      source.revealed && activeIn(state, source) && source.abilityId === "rally",
    ).length;
    if (activeRallies) changes.push({ amount: activeRallies * 3, sourceId: "rally" });
  }
  if (card.revealed && !card.destroyed && !card.staged) {
    const visibleElements = (ally: ComplexCard) => new Set(
      ally.status === "mirage" && ally.disguise ? ally.disguise.elements : ally.elements,
    );
    const cardElements = visibleElements(card);
    const sharedElementBonus = allies.reduce((sum, ally) => {
      if (ally.instanceId === card.instanceId || !ally.revealed || ally.destroyed || ally.staged) return sum;
      const allyElements = visibleElements(ally);
      return sum + [...cardElements].filter((element) => allyElements.has(element)).length;
    }, 0);
    if (sharedElementBonus) changes.push({ amount: sharedElementBonus, sourceId: "shared_elements" });
  }
  if (activeIn(state, card) && card.abilityId === "pack_hunter") {
    const otherAllies = allies.filter((ally) => ally !== card);
    const bonus = otherAllies.reduce((sum, ally) => sum
      + (activeIn(state, ally) && ally.abilityId === "pack_hunter" ? ally.rarity === "mythical" ? 3 : 2 : 0), 0);
    if (bonus) changes.push({ amount: bonus, sourceId: "pack_hunter" });
  }
  if (activeIn(state, card) && card.abilityId === "pack_leader" && card.rarity === "mythical") {
    const fullOriginalLanes = lanes.filter((laneId) => side(state, laneId, card.ownerId).length >= 4).length;
    if (fullOriginalLanes) changes.push({ amount: 5 * fullOriginalLanes, sourceId: "pack_leader" });
  }
  if (allies.length) {
    const highestPower = Math.max(...allies.map((ally) => ally.currentPower));
    const bonus = allies.reduce((sum, ally) => sum
      + (ally !== card && activeIn(state, ally) && ally.abilityId === "alpha" && ally.currentPower >= highestPower
        ? ally.rarity === "mythical" ? 4 : 3 : 0), 0);
    if (bonus) changes.push({ amount: bonus, sourceId: "alpha" });
  }
  if(state.roguelite?.playerUserId===card.ownerId&&hasRogueliteRelic(state,"elemental_bond")) {
    const resonant=card.elements.some((element)=>allies.filter((other)=>other!==card&&other.elements.includes(element)).length>=2);
    if(resonant)changes.push({amount:1,sourceId:"elemental_bond"});
  }
  if (hasRogueliteRelic(state, "elemental_fusion", card.ownerId)
    && new Set(card.elements).size === 3) changes.push({ amount: 3, sourceId: "elemental_fusion" });
  if (hasRogueliteRelic(state, "stoneheart", card.ownerId) && card.elements.includes("Earth")) {
    const earthAllies = allies.filter((ally) => ally !== card && ally.elements.includes("Earth")).length;
    if (earthAllies) changes.push({ amount: earthAllies, sourceId: "stoneheart" });
  }
  if (hasRogueliteRelic(state, "elemental_balance", card.ownerId)) {
    const represented = new Set(boardAllies.flatMap((ally) => ally.elements));
    if (["Air", "Earth", "Water"].every((element) => represented.has(element))) {
      changes.push({ amount: 1, sourceId: "elemental_balance" });
    }
  }
  if (hasRogueliteRelic(state, "formation_tactics", card.ownerId)
    && lanes.every((laneId) => side(state, laneId, card.ownerId).length > 0)) {
    changes.push({ amount: 1, sourceId: "formation_tactics" });
  }
  if (state.roguelite?.laneSpecialistLaneByPlayer?.[card.ownerId] === card.lane
    && hasRogueliteRelic(state, "lane_specialist", card.ownerId)) {
    changes.push({ amount: 2, sourceId: "lane_specialist" });
  }
  const ownLanePower = laneFor(state, card.lane).factor === "stampede"
    ? resolvedSide(state, card.lane, card.ownerId).length
    : resolvedSide(state, card.lane, card.ownerId).reduce((sum, ally) => sum + ally.currentPower, 0);
  const enemyLanePower = laneFor(state, card.lane).factor === "stampede"
    ? resolvedSide(state, card.lane, enemy(state, card.ownerId)).length
    : resolvedSide(state, card.lane, enemy(state, card.ownerId)).reduce((sum, foe) => sum + foe.currentPower, 0);
  const ownLaneCards = resolvedSide(state, card.lane, card.ownerId);
  const enemyLaneCards = resolvedSide(state, card.lane, enemy(state, card.ownerId));
  const losingLane = laneFor(state, card.lane).factor === "lowest_wins"
    ? enemyLaneCards.length > 0
      && (ownLaneCards.length === 0 || ownLanePower > enemyLanePower)
    : ownLanePower < enemyLanePower;
  if (hasRogueliteRelic(state, "unyielding_formation", card.ownerId) && losingLane) {
    changes.push({ amount: 2, sourceId: "unyielding_formation" });
  }
  if (state.roguelite?.finalStandActiveByPlayer?.[card.ownerId]
    && state.turn === state.turnLimit && hasRogueliteRelic(state, "final_stand", card.ownerId)) {
    changes.push({ amount: 1, sourceId: "final_stand" });
  }
  if(state.roguelite&&card.ownerId===state.roguelite.playerUserId&&hasRogueliteRelic(state,"lane_guardian")
    &&allies.length>side(state,card.lane,enemy(state,card.ownerId)).length) changes.push({amount:1,sourceId:"lane_guardian"});
  if(state.roguelite&&card.ownerId!==state.roguelite.playerUserId&&hasPlayerCurse(state,"empty_throne")
    &&side(state,card.lane,state.roguelite.playerUserId).length===0) changes.push({amount:3,sourceId:"empty_throne"});
  return changes;
}

function updateLaneAbilityPowerAtTurnEnd(state: ComplexGameState) {
  for (const card of state.board) {
    if (card.destroyed) continue;
    if (card.abilityId === "synergy_link") {
      const currentBonus = card.synergyLinkPower ?? 0;
      const matchingAllies = card.lane && activeIn(state, card)
        ? side(state, card.lane, card.ownerId).filter((ally) =>
          ally !== card && ally.elements.some((element) => card.elements.includes(element)),
        ).length
        : 0;
        const powerPerAlly = card.rarity === "mythical" ? 3 : 2;
       const delta = matchingAllies * powerPerAlly - currentBonus;
      if (delta) {
        const powerBefore = card.currentPower;
        modify(state, card, delta, card, { sourceId: "synergy_link" });
        card.synergyLinkPower = currentBonus + card.currentPower - powerBefore;
      }
    }
    if (card.abilityId === "grouper" || (card.grouperPower ?? 0) !== 0) {
      const currentBonus = card.grouperPower ?? 0;
      const allies = card.lane && card.abilityId === "grouper" && activeIn(state, card)
        ? side(state, card.lane, card.ownerId).filter((ally) => ally !== card).length
        : 0;
      const powerPerAlly = card.rarity === "mythical" ? 3 : 2;
      const delta = allies * powerPerAlly - currentBonus;
      if (delta) {
        const powerBefore = card.currentPower;
        modify(state, card, delta, card, { sourceId: "grouper" });
        card.grouperPower = currentBonus + card.currentPower - powerBefore;
      }
    }
  }
}

function laneTotal(state: ComplexGameState, laneId: ComplexLaneId, userId: string) {
  const cards = resolvedSide(state, laneId, userId);
  let total = cards.reduce((sum, card) => sum + card.currentPower + cardAuraPower(state, card), 0);
  total += cards.filter((card) => activeIn(state, card) && card.abilityId === "pack_leader").reduce((sum) => sum + 5 * Math.max(0, cards.length - 4), 0);
  if (laneFor(state, laneId).factor === "elemental_nexus"
    && !(state.roguelite?.playerUserId===userId&&hasRogueliteRelic(state,"elemental_suppression"))) {
    const counts = new Map<string, number>();
    cards.forEach((card) => card.elements.forEach((element) => counts.set(element, (counts.get(element) ?? 0) + 1)));
    total += [...counts.values()].reduce((sum, count) => sum + Math.max(0, count - 1), 0);
  }
  return total;
}

function finishTurn(state: ComplexGameState) {
  for (const player of state.players) {
    const handCards = player.hand.map((id) => cardFor(state, player.userId, id)).filter((card): card is ComplexCard => !!card);
    for (const card of handCards) {
      if (!activeIn(state, card)) continue;
      if (card.abilityId === "farmer") {
        modify(state, card, card.rarity === "mythical"
          ? roll(state, 2) === 0 ? 3 : 1
          : roll(state, 2) === 0 ? 2 : -1);
      }
      if (card.abilityId === "tithe") {
        const recipient = handCards.filter((item) => item !== card && item.abilityId !== "tithe")
          .sort((a, b) => b.currentPower - a.currentPower)[0];
        if (recipient && !card.immune && card.currentPower > 0) {
          const offeredPower = Math.min(card.currentPower, roll(state, card.rarity === "mythical" ? 4 : 2) + 1);
          const recipientPower = recipient.currentPower;
          modify(state, recipient, offeredPower, card, { sourceId: "tithe" });
          const transferredPower = recipient.currentPower - recipientPower;
          if (transferredPower > 0) modify(state, card, -transferredPower, card, { sourceId: "tithe" });
        }
      }
    }
  }
  for (const card of [...state.board]) {
    if (card.destroyed || !card.lane) continue;
    const factor = laneFor(state, card.lane).factor;
    if (activeIn(state, card) && card.abilityId === "herd" && card.revealedTurn !== null
      && state.turn > card.revealedTurn && openSlots(state, card.lane, card.ownerId).length) {
      const slot = openSlots(state, card.lane, card.ownerId)[0];
      const copyNumber = state.board.filter((item) => item.instanceId.startsWith(`${card.instanceId}:herd:`)).length + 1;
      state.board.push({
        ...card,
        instanceId: `${card.instanceId}:herd:${state.turn}`,
        slot,
      currentPower: card.basePower + copyNumber * (card.rarity === "mythical" ? 2 : 1),
      powerChanges: [{ amount: copyNumber * (card.rarity === "mythical" ? 2 : 1), sourceId: "herd" }],
        abilityId: "none",
        abilityActive: false,
        abilityTriggered: true,
        revealed: true,
        grouperPower: undefined,
        synergyLinkPower: undefined,
      });
    }
    if (activeIn(state, card) && card.abilityId === "farmer") {
      modify(state, card, card.rarity === "mythical"
        ? roll(state, 2) === 0 ? 3 : 1
        : roll(state, 2) === 0 ? 2 : -1);
    }
    if (activeIn(state, card) && card.abilityId === "forager") {
      modify(state, card, roll(state, card.rarity === "mythical" ? 3 : 2) + 1);
    }
    if (activeIn(state, card) && card.abilityId === "submerged"
      && card.submergedUntilTurn === state.turn - 1) {
      const playedInThisLane = (state.resolutionSteps ?? []).some((step) =>
        step.kind === "play"
        && step.turn === state.turn
        && step.actorUserId === card.ownerId
        && step.lane === card.lane,
      );
      if (!playedInThisLane) {
        modify(state, card, card.rarity === "mythical" ? 6 : 4, card, { sourceId: "submerged" });
        state.events.push(`${card.name} gained Power from Submerged.`);
      }
      card.submergedUntilTurn = null;
    }
    if (activeIn(state, card) && card.abilityId === "leech") {
      const target = randomized(state, side(state, card.lane, enemy(state, card.ownerId))
        .filter((item) => canAbilityTarget(state, card, item)));
      if (target) {
        const amount = roll(state, card.rarity === "mythical" ? 4 : 2) + 1;
        const before = target.currentPower;
        modify(state, target, -Math.min(Math.max(0, before), amount), card);
        const stolen = Math.max(0, before - target.currentPower);
        if (stolen) modify(state, card, stolen, target, { sourceId: "leech" });
      }
    }
    if (activeIn(state, card) && card.abilityId === "resonant" && lanes.every((id) => side(state, id, card.ownerId).length)) {
      modify(state, card, card.rarity === "mythical" ? 5 : 3, card);
    }
    if (activeIn(state, card) && card.abilityId === "overgrowth") {
      const allies = side(state, card.lane, card.ownerId);
      const laneIsFull = laneFor(state, card.lane).factor === "one_card_only"
        ? allies.length > 0
        : allies.length >= laneFor(state, card.lane).slotsByPlayer[card.ownerId];
      if (laneIsFull) allies.forEach((ally) => modify(state, ally, card.rarity === "mythical" ? 2 : 1, card));
    }
    if (activeIn(state, card) && card.abilityId === "traveler") {
      const destination = lanes.find((id) => {
        if (laneFor(state, id).factor === "lowest_wins") return false;
        if (!canMove(state, card, id)) return false;
        return !isLaneWinning(state, id, card.ownerId);
      });
      if (destination) moveCard(state, card, destination);
    }
    if (activeIn(state, card) && card.abilityId === "dive") {
      const destinations = lanes.filter((laneId) => laneId !== card.lane
        && state.board.some((other) => other !== card && !other.destroyed && other.lane === laneId
          && other.elements.includes("Water"))
        && canMove(state, card, laneId));
      const destination = randomized(state, destinations);
      if (destination) moveCard(state, card, destination);
    }
    if (activeIn(state, card) && card.abilityId === "migratory") {
      const totals = lanes
        .filter((id) => laneFor(state, id).factor !== "lowest_wins")
        .map((id) => ({ id, power: laneTotal(state, id, card.ownerId) }));
      const lowest = Math.min(...totals.map((item) => item.power));
      const destination = totals.find((item) => item.id !== card.lane && item.power === lowest && canMove(state, card, item.id))?.id;
      if (destination) moveCard(state, card, destination);
    }
    if (activeIn(state, card) && card.abilityId === "venomous" && card.venomTargetId) {
      const target = state.board.find((item) => item.instanceId === card.venomTargetId && !item.destroyed && item.lane);
      if (target) modify(state, target, -(roll(state, card.rarity === "mythical" ? 3 : 2) + 1), card);
    }
    if (activeIn(state, card) && card.abilityId === "play_dead" && card.playDeadUsed
      && (card.playDeadActivatedTurn ?? state.turn) < state.turn) modify(state, card, card.rarity === "mythical" ? 4 : 3, card);
    if (activeIn(state, card) && card.abilityId === "batesian_mimicry" && !card.revealed) {
      modify(state, card, card.rarity === "mythical" ? 2 : 1);
    }
    if (activeIn(state, card) && card.abilityId === "thanatosis" && card.status === "thanatosis") {
      const gain = card.rarity === "mythical" ? 2 : 1;
      card.currentPower += gain;
      recordPowerChange(card, gain, "thanatosis");
    }
    if (factor === "per_turn_plus_one") modify(state, card, 1, undefined, { sourceId: factor });
    if (factor === "quicksand") modify(state, card, -1, undefined, { sourceId: factor });
    if (factor === "crystal_cavern" && card.currentPower <= 7) modify(state, card, 7, undefined, { sourceId: factor });
    if (factor === "volcanic_vent" && state.turn === 3) modify(state, card, -2, undefined, { sourceId: factor });
  }
  for (const lane of state.lanes) {
    if (lane.factor === "high_ground") for (const player of state.players) {
      if (!lane.highGroundOwners.includes(player.userId) && side(state, lane.id, player.userId).length >= 4) {
        side(state, lane.id, player.userId).forEach((card) => modify(state, card, 3, undefined, { sourceId: lane.factor }));
        lane.highGroundOwners.push(player.userId);
      }
    }
    if (lane.factor === "volatile_terrain") for (const player of state.players) {
      const highest = [...side(state, lane.id, player.userId)].sort((a,b) => b.currentPower-a.currentPower)[0];
      if (highest) modify(state, highest, -2, undefined, { sourceId: lane.factor });
    }
    if (lane.factor === "unstable_ground" && lane.unstableGroundTurn === state.turn) {
      let moved = 0;
      for (const card of side(state, lane.id, state.players[0].userId).concat(side(state, lane.id, state.players[1].userId))) {
        const destinations = lanes.filter((id) => id !== lane.id && openSlots(state, id, card.ownerId).length);
        const dest = randomized(state, destinations);
        if (dest) {
          card.lastTargetedTurn = state.turn;
          if (moveCard(state, card, dest)) moved += 1;
        }
      }
      if (moved) state.events.push(`Unstable Ground moved ${moved} card(s) after Turn ${state.turn}.`);
    }
  }
  for (const card of state.board.filter((item) => !item.destroyed && item.lane)) {
    if (activeIn(state, card) && card.abilityId === "shell" && card.lastTargetedTurn !== state.turn) {
      modify(state, card, roll(state, card.rarity === "mythical" ? 4 : 2) + 1, card, { sourceId: "shell" });
    }
    if (card.pursuitAvailableTurn === state.turn) {
      card.pursuitAvailableTurn = undefined;
      card.pursuitTargetLane = undefined;
    }
    if (activeIn(state, card) && card.abilityId === "soar" && card.rarity === "mythical") {
      card.soarAvailableTurn = state.turn + 1;
    } else if (card.soarAvailableTurn === state.turn) {
      card.soarAvailableTurn = undefined;
    }
  }
  for (const card of state.board.filter((item) => item.status === "overclock" && !item.destroyed)) {
    if (card.rarity === "mythical" && roll(state, 2) === 0) {
      card.status = undefined;
      state.events.push(`${card.name} survived Overclock.`);
    } else {
      destroy(state, card);
    }
  }
  if (state.roguelite) {
    const playerId=state.roguelite.playerUserId;
    const playerCards=()=>state.board.filter((card)=>card.ownerId===playerId&&!card.destroyed&&card.lane);
    if(hasRogueliteRelic(state,"frailty_stone")) for(const card of playerCards().filter((item)=>item.currentPower>=10)) modify(state,card,-2,undefined,{sourceId:"frailty_stone"});
    if(hasRogueliteRelic(state,"hollow_heart")) {
      const strongest=[...playerCards()].sort((left,right)=>right.currentPower-left.currentPower)[0];
      if(strongest) modify(state,strongest,-1,undefined,{sourceId:"hollow_heart"});
    }
    if(hasRogueliteRelic(state,"venomous_curse")) {
      const weakened=randomized(state,playerCards());
      if(weakened) modify(state,weakened,-1,undefined,{sourceId:"venomous_curse"});
    }
    if(state.turn%2===0&&hasRogueliteRelic(state,"elemental_catastrophe")) {
      const elements=[...new Set(playerCards().flatMap((card)=>card.elements))];
      const element=randomized(state,elements);
      if(element) for(const card of playerCards().filter((item)=>item.elements.includes(element))) modify(state,card,-2,undefined,{sourceId:"elemental_catastrophe"});
    }
  if(state.turn===3&&hasRogueliteRelic(state,"executioners_bell")&&useRogueliteOnce(state,"executioners_bell")) {
      const target=[...playerCards()].sort((left,right)=>left.currentPower-right.currentPower)[0];
      if(target) destroy(state,target);
    }
    if(state.turn%2===0&&hasRogueliteRelic(state,"shifting_labyrinth")&&useRogueliteOnce(state,`shifting_labyrinth:${state.turn}`)) {
      const card=randomized(state,playerCards().filter((item)=>lanes.some((lane)=>lane!==item.lane&&openSlots(state,lane,playerId).length)));
      const destination=card?randomized(state,lanes.filter((lane)=>lane!==card.lane&&openSlots(state,lane,playerId).length)):undefined;
      if(card&&destination) moveCard(state,card,destination);
    }
    updateLaneAbilityPowerAtTurnEnd(state);
    for(const lane of state.lanes) {
      const player=state.players.find((item)=>item.userId===playerId)!;
      if(player.userId===playerId) {
         const winning=isLaneWinning(state,lane.id,playerId);
         if(hasRogueliteRelic(state,"threefold_crown")&&winning&&state.lanes.every((item)=>
           isLaneWinning(state,item.id,playerId)
         )&&useRogueliteOnce(state,`threefold_crown:${state.turn}`)) {
          const targets=playerCards();
          for(let index=0;index<2;index++){const target=randomized(state,targets);if(target)modify(state,target,1,undefined,{sourceId:"threefold_crown"});}
        }
      }
    }
     const laneWins=state.lanes.filter((lane)=>isLaneWinning(state,lane.id,playerId)).length;
    if(laneWins<=1&&hasRogueliteRelic(state,"overwhelming_force")&&useRogueliteOnce(state,"overwhelming_force")) {
      for(const card of playerCards()) modify(state,card,1,undefined,{sourceId:"overwhelming_force"});
    }
    if(laneWins===0&&hasRogueliteRelic(state,"last_resort")&&useRogueliteOnce(state,`last_resort:${state.turn}`)) {
      const target=[...playerCards()].sort((left,right)=>left.currentPower-right.currentPower)[0];
      if(target)modify(state,target,3,undefined,{sourceId:"last_resort"});
    }
     if(state.lanes.filter((lane)=>!isLaneWinning(state,lane.id,playerId)
       && laneScore(state,lane.id,playerId)!==laneScore(state,lane.id,enemy(state,playerId))).length>=2
       &&hasRogueliteRelic(state,"unbreakable_will")) {
      const temporary:string[]=[];
      for(const card of playerCards()) {
        const before=card.currentPower;
        modify(state,card,1,undefined,{sourceId:"unbreakable_will"});
        if(card.currentPower>before)temporary.push(card.instanceId);
      }
      state.roguelite.temporaryWillInstanceIds=temporary;
    }
  } else updateLaneAbilityPowerAtTurnEnd(state);
   if (state.roguelite) {
     for (const player of state.players) {
       const playerCards = () => state.board.filter((card) =>
         card.ownerId === player.userId && !card.destroyed && card.lane,
       );
       const laneWins = state.lanes.filter((lane) => isLaneWinning(state, lane.id, player.userId)).length;
       const lostLane = state.lanes.some((lane) => {
         const own = laneScore(state, lane.id, player.userId);
         const opposing = laneScore(state, lane.id, enemy(state, player.userId));
         return own !== opposing && !isLaneWinning(state, lane.id, player.userId);
       });
       if (laneWins === 0 && hasRogueliteRelic(state, "desperate_measures", player.userId)) {
         for (const card of playerCards()) modify(state, card, 2, undefined, { sourceId: "desperate_measures" });
       }
       if (state.turn === 3 && hasRogueliteRelic(state, "unstable_mutation", player.userId)
         && useRogueliteOnce(state, `unstable_mutation:${player.userId}`)) {
         const enemyCards = state.board.filter((card) => card.ownerId !== player.userId && !card.destroyed && card.lane);
         const target = randomized(state, enemyCards);
         const abilities = [...abilityIds].filter((id) => !fakimalOnlyAbilityIds.has(id) && id !== target?.abilityId);
         const newAbility = randomized(state, abilities);
         if (target && newAbility) {
           target.abilityId = newAbility;
           target.abilityActive = true;
           target.abilityTriggered = false;
           target.immune = newAbility === "immune";
           state.events.push(`${target.revealed ? target.name : "A hidden card"} changed ability.`);
         }
       }
       if (lostLane && hasRogueliteRelic(state, "steamcore_heart", player.userId)
         && useRogueliteOnce(state, `steamcore_heart:${player.userId}`)) {
         const target = randomized(state, [...playerCards()].sort((left, right) => left.currentPower - right.currentPower)
           .filter((card) => card.currentPower === playerCards().reduce((lowest, ally) => Math.min(lowest, ally.currentPower), Infinity)));
         if (target) modify(state, target, 4, undefined, { sourceId: "steamcore_heart" });
       }
     }
   }
  if (state.turn === 5) {
    for (const lane of state.lanes.filter((item) => item.factor === "equalizer")) {
      const cards = state.board.filter((item) => item.lane === lane.id && !item.destroyed);
      const eligible = cards.filter((item) => item.status !== "frozen" && !item.immune);
      if (!eligible.length) continue;
      const totalPower = eligible.reduce((sum, item) => sum + item.currentPower, 0);
      const direction = totalPower < 0 ? -1 : 1;
      const redistributed = new Map(eligible.map((item) => [item.instanceId, 0]));
      for (let point = 0; point < Math.abs(totalPower); point += 1) {
        const target = eligible[roll(state, eligible.length)]!;
        redistributed.set(target.instanceId, redistributed.get(target.instanceId)! + direction);
      }
      const lostPowerCards: ComplexCard[] = [];
      for (const card of eligible) {
        const nextPower = redistributed.get(card.instanceId)!;
        const change = nextPower - card.currentPower;
        if (!change) continue;
        card.lastTargetedTurn = state.turn;
        recordPowerChange(card, change, "equalizer");
        card.currentPower = nextPower;
        if (change < 0) lostPowerCards.push(card);
      }
      for (const card of lostPowerCards) triggerLickback(state, card);
      state.events.push(`Splitter randomly redistributed ${totalPower} Power among ${eligible.length} cards in the ${lane.id} lane.`);
    }
  }
  state.events.push(`Turn ${state.turn} ended.`);
  const finished = state.turnLimit != null && state.turn >= state.turnLimit || state.players.every((player) => player.drawPile.length === 0 && player.hand.length === 0);
  if (finished) {
     if (state.roguelite) for (const player of state.players) {
       const lastId = state.roguelite.lastPlayedInstanceByPlayer?.[player.userId];
       const lastCard = lastId ? state.board.find((card) => card.instanceId === lastId && !card.destroyed) : undefined;
       if (lastCard && hasRogueliteRelic(state, "last_word", player.userId)) {
         modify(state, lastCard, 4, undefined, { sourceId: "last_word" });
       }
       if (lastCard && hasRogueliteRelic(state, "ability_collector", player.userId)) {
         const represented = new Set(state.board
           .filter((card) => card.ownerId === player.userId && !card.destroyed && card.lane && card.abilityId !== "none")
           .map((card) => card.abilityId));
         const bonus = Math.min(5, represented.size);
         if (bonus) modify(state, lastCard, bonus, undefined, { sourceId: "ability_collector" });
       }
     }
    for (const card of state.board) {
      const revealsAtGameEnd = card.lane && laneFor(state, card.lane).factor === "hidden_lane";
      if (revealsAtGameEnd) {
        card.concealedAfterMatch = false;
        if (!card.revealed) card.revealedTurn = state.turn;
      } else if (!card.revealed) {
        card.concealedAfterMatch = true;
      }
      card.revealed = true;
    }
    for (const card of state.board.filter((item) =>
      item.abilityId === "protector" && item.rarity === "mythical" && activeIn(state, item))) trigger(state, card);
    for (const card of state.board) if (!card.abilityTriggered && activeIn(state, card) && card.lane) trigger(state, card);
    const finalTotals = Object.fromEntries(state.players.map((player) => [player.userId, Object.fromEntries(state.lanes.map((lane) => [lane.id, laneTotal(state, lane.id, player.userId)]))]));
    const laneWinners = state.lanes.map((lane) => laneWinner(state, lane.id));
    const wins = state.players.map((player) => laneWinners.filter((id) => id === player.userId).length);
    const winner = wins[0] === wins[1] ? null : wins[0] > wins[1] ? state.players[0].userId : state.players[1].userId;
    state.phase = "complete"; state.winnerUserId = winner; state.result = { winner, laneTotals: finalTotals };
    state.events.push(winner ? `${winner} won the match.` : "The match ended in a tie.");
    return;
  }
  const echolocationSecondPlayerId = getComplexEcholocationSecondPlayerId(state);
  for (const card of state.board.filter((item) =>
    item.abilityId === "echolocation"
      && item.echolocationAvailableTurn !== undefined
      && item.echolocationAvailableTurn <= state.turn,
  )) {
    if (card.ownerId !== echolocationSecondPlayerId) {
      card.echolocationAvailableTurn = state.turn + 1;
    } else {
      card.echolocationAvailableTurn = undefined;
    }
  }
  if (state.roguelite) {
    state.roguelite.cardsPlayedThisTurnByPlayer = {};
    state.roguelite.abilityActivationInstancesByPlayer = {};
  }
  state.turn += 1;
  if(state.roguelite?.temporaryWillInstanceIds?.length) {
    for(const instanceId of state.roguelite.temporaryWillInstanceIds) {
      const card=state.board.find((item)=>item.instanceId===instanceId&&!item.destroyed);
      if(card)modify(state,card,-1,undefined,{sourceId:"unbreakable_will_expired"});
    }
    state.roguelite.temporaryWillInstanceIds=[];
  }
  state.firstRevealPlayerId = state.roguelite?.cursedRelics?.some((relic)=>relic.id==="dull_instinct")
    ? enemy(state,state.roguelite.playerUserId) : enemy(state, state.firstRevealPlayerId);
  if(state.roguelite) {
    const playerId=state.roguelite.playerUserId;
    const playerCards=()=>state.board.filter((card)=>card.ownerId===playerId&&!card.destroyed&&card.lane);
    if(state.turn===3&&hasRogueliteRelic(state,"collapsing_earth")&&useRogueliteOnce(state,"collapsing_earth")
      &&!hasRogueliteRelic(state,"reinforced_ground")) {
      for(const lane of state.lanes) lane.slotsByPlayer[playerId]=Math.max(1,(lane.slotsByPlayer[playerId]??4)-1);
    }
    if(state.turn===3&&hasRogueliteRelic(state,"lane_lock")&&useRogueliteOnce(state,"lane_lock")) {
      state.roguelite.lockedLane=state.roguelite.laneLockTarget??randomized(state,state.lanes)?.id??null;
      if(state.roguelite.lockedLane) {
        state.roguelite.laneLockTarget=state.roguelite.lockedLane;
        state.events.push(`Lane Lock sealed the ${state.roguelite.lockedLane} lane for the rest of the battle.`);
      }
    }
    if(state.turn===4&&hasRogueliteRelic(state,"second_wind")) {
      for(const card of playerCards()) modify(state,card,1,undefined,{sourceId:"second_wind"});
    }
    if(state.turn===4&&hasRogueliteRelic(state,"forgetting_curse")&&useRogueliteOnce(state,"forgetting_curse")) {
      const player=state.players.find((item)=>item.userId===playerId)!;
      const discarded=randomized(state,player.hand);
      if(discarded){player.hand=player.hand.filter((id)=>id!==discarded);player.discarded.push(discarded);}
    }
    if(state.turn===4&&hasRogueliteRelic(state,"unstable_foundations")&&useRogueliteOnce(state,"unstable_foundations")) {
      const pairs=playerCards().flatMap((left,index)=>playerCards().slice(index+1).filter((right)=>left.lane!==right.lane).map((right)=>[left,right] as const));
      const pair=randomized(state,pairs);
      if(pair){const [left,right]=pair;const lane=left.lane,slot=left.slot;left.lane=right.lane;left.slot=right.slot;right.lane=lane;right.slot=slot;markAutotomyTokenMoved(left);markAutotomyTokenMoved(right);}
    }
    applyRogueliteStartOfTurnRelics(state);
  }
  for (const player of state.players) {
    player.locked = false;
    player.commanderPlayedThisTurn = false;
    player.mythicalCommanderPlayedThisTurn = false;
  }
  state.events.push(...drawForTurn(state));
  if(state.roguelite&&hasRogueliteRelic(state,"corrupted_selection")) {
    const player=state.players.find((item)=>item.userId===state.roguelite!.playerUserId);
    const selected=randomized(state,player?.hand??[]);
    state.unavailableInstanceIdsByPlayer={[state.roguelite.playerUserId]:selected?[selected]:[]};
  } else if(state.roguelite) state.unavailableInstanceIdsByPlayer={[state.roguelite.playerUserId]:[]};
}

type ResolutionPowerBaseline = Map<string, { currentPower: number; changeCount: number }>;
function captureResolutionPowerBaseline(state: ComplexGameState): ResolutionPowerBaseline {
  const cards = new Map<string, ComplexCard>();
  for (const card of [...state.board, ...state.destroyed, ...state.players.flatMap((player) => player.deck)]) {
    if (!cards.has(card.instanceId)) cards.set(card.instanceId, card);
  }
  const effectivePower = (card: ComplexCard) => card.currentPower
    + (card.destroyed ? 0 : cardAuraPower(state, card));
  return new Map([...cards].map(([instanceId, card]) => [
    instanceId,
    { currentPower: effectivePower(card), changeCount: card.powerChanges?.length ?? 0 },
  ]));
}

function captureResolutionStep(
  state: ComplexGameState,
  baseline: ResolutionPowerBaseline,
  details: Pick<ComplexResolutionStep, "kind" | "turn" | "actorUserId" | "cardInstanceId" | "lane">,
  eventsStart: number,
): ComplexResolutionStep {
  const cardsById = new Map<string, ComplexCard>();
  for (const card of [...state.board, ...state.destroyed, ...state.players.flatMap((player) => player.deck)]) {
    if (!cardsById.has(card.instanceId)) cardsById.set(card.instanceId, card);
  }
  const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  const cards = copy([...cardsById.values()]);
  const board = copy(state.board);
  const lanes = copy(state.lanes);
  const powerChanges = board.flatMap((card) => {
    if (!card.lane || card.slot === null) return [];
    const previous = baseline.get(card.instanceId);
    const auraChanges = card.destroyed ? [] : cardAuraChanges(state, card);
    const amount = card.currentPower + auraChanges.reduce((sum, change) => sum + change.amount, 0)
      - (previous?.currentPower ?? 0);
    if (!amount) return [];
    return [{
      instanceId: card.instanceId,
      ownerId: card.ownerId,
      lane: card.lane,
      slot: card.slot,
      amount,
      beforePower: previous?.currentPower ?? 0,
      afterPower: card.currentPower + auraChanges.reduce((sum, change) => sum + change.amount, 0),
      sources: copy([...(card.powerChanges?.slice(previous?.changeCount ?? 0) ?? []), ...auraChanges]),
    }];
  });
  return {
    ...details,
    cards,
    board,
    lanes,
    hands: Object.fromEntries(state.players.map((player) => [player.userId, [...player.hand]])),
    drawCounts: Object.fromEntries(state.players.map((player) => [player.userId, player.drawPile.length])),
    laneTotals: Object.fromEntries(state.players.map((player) => [
      player.userId,
      Object.fromEntries(state.lanes.map((lane) => [lane.id, laneTotal(state, lane.id, player.userId)])),
    ])),
    powerChanges,
    events: state.events.slice(eventsStart),
  };
}

export function resolveCatalystChoice(
  input: ComplexGameState,
  userId: string,
  laneId: ComplexLaneId | null,
): ComplexGameState {
  const state = JSON.parse(JSON.stringify(input)) as ComplexGameState;
  const queue = state.pendingCatalystChoices ?? [];
  const pending = queue[0];
  if (!pending || pending.ownerId !== userId) {
    throw new Error("There is no Catalyst choice waiting for you.");
  }
  const validLanes = getCatalystChoiceLanes(state, userId);
  if (laneId && !validLanes.includes(laneId)) {
    throw new Error("Choose a lane with an active allied ability.");
  }
  if (!laneId && validLanes.length) {
    throw new Error("Choose a lane with an active allied ability.");
  }

  const baseline = captureResolutionPowerBaseline(state);
  const eventsStart = state.events.length;
  queue.shift();
  const turnToResume = state.turn;
  state.turn = pending.turn;
  try {
    if (laneId) {
      state.events.push(`${pending.sourceName} chose the ${laneId} lane for Catalyst.`);
      for (const ally of side(state, laneId, userId)) {
        if (ally.abilityId !== "catalyst" && activeIn(state, ally)) trigger(state, ally, true);
      }
    } else {
      state.events.push(`${pending.sourceName}'s Catalyst had no active allied abilities to trigger.`);
    }
  } finally {
    state.turn = turnToResume;
  }
  state.pendingCatalystChoices = queue;
  const events = state.events.slice(eventsStart);
  state.resolutionSteps ??= [];
  state.resolutionSteps.push(captureResolutionStep(state, baseline, {
    kind: "play",
    turn: pending.turn,
    actorUserId: userId,
    cardInstanceId: pending.sourceInstanceId,
    lane: laneId,
  }, eventsStart));
  const turnContext = state.pendingCatalystTurn;
  if (!queue.length && turnContext) {
    if (!turnContext.turnEnded) {
      const turnEndBaseline = captureResolutionPowerBaseline(state);
      const turnEndEventsStart = state.events.length;
      finishTurn(state);
      state.resolutionSteps.push(captureResolutionStep(state, turnEndBaseline, {
        kind: "turn_end",
        turn: turnContext.turn,
        actorUserId: null,
        cardInstanceId: null,
        lane: null,
      }, turnEndEventsStart));
      if (queue.length) {
        turnContext.turnEnded = true;
        return state;
      }
      turnContext.turnEnded = true;
    }
    const completedTurnEvents = state.events.slice(turnContext.beforeState.events.length);
    appendComplexDeferredTurnEntry(turnContext.beforeState, state, turnContext.turn, userId, completedTurnEvents);
    turnContext.completed = true;
  }

  if (state.phase === "complete") {
    const oldWinner = state.winnerUserId;
    if (oldWinner) state.events = state.events.filter((event) => event !== `${oldWinner} won the match.`);
    else state.events = state.events.filter((event) => event !== "The match ended in a tie.");
    const laneTotals = Object.fromEntries(state.players.map((player) => [
      player.userId,
      Object.fromEntries(state.lanes.map((lane) => [lane.id, laneTotal(state, lane.id, player.userId)])),
    ]));
    const laneWinners = state.lanes.map((lane) => laneWinner(state, lane.id));
    const wins = state.players.map((player) => laneWinners.filter((winner) => winner === player.userId).length);
    const winner = wins[0] === wins[1] ? null : wins[0] > wins[1] ? state.players[0].userId : state.players[1].userId;
    state.winnerUserId = winner;
    state.result = { winner, laneTotals };
    state.events.push(winner ? `${winner} won the match.` : "The match ended in a tie.");
  }
  return state;
}

export function activateMythicalCatalyst(
  input: ComplexGameState,
  userId: string,
  sourceInstanceId: string,
  laneId: ComplexLaneId,
): ComplexGameState {
  const state = JSON.parse(JSON.stringify(input)) as ComplexGameState;
  if (state.phase !== "planning" || state.pendingCatalystChoices?.length) {
    throw new Error("A Catalyst cannot be activated while the match is resolving.");
  }
  const player = state.players.find((item) => item.userId === userId);
  if (!player || player.locked) throw new Error("Your turn is already locked.");
  const source = state.board.find((item) => item.instanceId === sourceInstanceId);
  if (!source || source.ownerId !== userId || source.destroyed || source.abilityId !== "catalyst"
    || source.rarity !== "mythical" || !activeIn(state, source) || source.catalystUsed) {
    throw new Error("This Mythical Catalyst is not ready to activate.");
  }
  const validLanes = getCatalystChoiceLanes(state, userId);
  if (!validLanes.includes(laneId)) throw new Error("Choose a lane with an active allied ability.");

  const baseline = captureResolutionPowerBaseline(state);
  const eventsStart = state.events.length;
  source.catalystUsed = true;
  state.events.push(`${source.name} was activated for the ${laneId} lane.`);
  for (const ally of side(state, laneId, userId)) {
    if (ally.abilityId !== "catalyst" && activeIn(state, ally)) trigger(state, ally, true);
  }
  state.resolutionSteps ??= [];
  state.resolutionSteps.push(captureResolutionStep(state, baseline, {
    kind: "play",
    turn: state.turn,
    actorUserId: userId,
    cardInstanceId: source.instanceId,
    lane: laneId,
  }, eventsStart));
  return state;
}

function normalizeLegacyMirrorHallState(state: ComplexGameState) {
  for (const lane of state.lanes) {
    const saved = lane as ComplexLaneState & { mirrorHallPlayers?: string[]; mirrorHallTriggered?: boolean };
    if (Array.isArray(saved.mirrorHallPlayers)) continue;
    const triggeredBy = new Set<string>();
    if (saved.mirrorHallTriggered) {
      const copies = state.board.filter((card) => card.lane === lane.id && card.instanceId.endsWith(":mirror"));
      for (const copy of copies) {
        const sourceId = copy.instanceId.slice(0, -":mirror".length);
        const source = state.board.find((card) => card.instanceId === sourceId);
        const sourceOwner = source?.ownerId ?? state.players.find((player) => player.userId !== copy.ownerId)?.userId;
        if (sourceOwner) triggeredBy.add(sourceOwner);
      }
      if (!triggeredBy.size) state.players.forEach((player) => triggeredBy.add(player.userId));
    }
    saved.mirrorHallPlayers = [...triggeredBy];
    delete saved.mirrorHallTriggered;
  }
}

export function resolveComplexTurn(
  input: ComplexGameState,
  plans: Record<string, ComplexPlanPlay[]>,
  options: { recordHistory?: boolean } = {},
): ComplexGameState {
  const state: ComplexGameState = JSON.parse(JSON.stringify(input)) as ComplexGameState;
  normalizeLegacyMirrorHallState(state);
  for (const player of state.players) consolidateAutotomyTokens(state, player.userId);
  if (state.phase !== "planning") throw new Error("This match is not accepting a turn.");
  state.resolutionSteps = [];
  for (const player of state.players) {
    const plan = plans[player.userId];
    if (!Array.isArray(plan)) throw new Error("Both players must lock a turn plan.");
    const issues = validateComplexPlan(state, player.userId, plan);
    if (issues.length) throw new Error(issues[0]);
    if (state.roguelite) {
      const commanderPlanned = plan.some((play) => (play.action ?? "play") === "play"
        && commanderGrantsCurrentTurnAction(cardFor(state, player.userId, play.instance_id)));
      const allowance = actionsAvailable(state.turn, commanderPlanned,
        (state.bonusActionsByPlayer?.[player.userId] ?? 0)
          + (state.turnActionBonusesByPlayer?.[player.userId]?.[state.turn] ?? 0),
        state.actionPenaltiesByPlayer?.[player.userId] ?? 0,
        state.roguelite.boss && player.userId !== state.roguelite.playerUserId ? 2 : undefined);
      let spent = 0;
      let freeCommanderPlaysUsed = 0;
      const freeCommanderPlays = state.freeCardPlaysByPlayer?.[player.userId]?.[state.turn] ?? 0;
      let quickDeploymentUsed = false;
      let burdenCharged = false;
      for (const play of plan) {
        const card = cardFor(state, player.userId, play.instance_id);
        if (!card || (play.action ?? "play") === "move") continue;
        let cost = complexCardPlayActionCost(laneFor(state, play.lane).factor, card.abilityId);
        if (state.turn === 2 && !quickDeploymentUsed
          && hasRogueliteRelic(state, "quick_deployment", player.userId)) {
          cost = 0;
          quickDeploymentUsed = true;
        }
        if (cost > 0 && freeCommanderPlaysUsed < freeCommanderPlays) {
          cost = 0;
          freeCommanderPlaysUsed += 1;
        }
        const burden = allowance > 1 && !burdenCharged
          && hasRogueliteRelic(state, "heavy_burden", player.userId) ? 1 : 0;
        burdenCharged = true;
        spent += cost + burden;
      }
      state.roguelite.unusedPlayActionsByPlayer ??= {};
      state.roguelite.unusedPlayActionsByPlayer[player.userId] = Math.max(0, allowance - spent);
    }
  }
  // Protector is a reveal-priority ability, so it shields its planned lane
  // before any other reveal effect can resolve this turn.
  for (const player of state.players) {
    for (const play of plans[player.userId]) {
      const card = cardFor(state, player.userId, play.instance_id)!;
      const lane = laneFor(state, play.lane);
      if (card.abilityId !== "protector" || card.rarity !== "mythical"
        || lane.factor === "hidden_lane" || lane.factor === "no_abilities") continue;
      for (const ally of side(state, play.lane, player.userId)) ally.protected = true;
      for (const planned of plans[player.userId]) {
        if (planned.lane === play.lane) {
          const plannedCard = cardFor(state, player.userId, planned.instance_id);
          if (plannedCard) plannedCard.protected = true;
        }
      }
      card.abilityTriggered = true;
      const allyToProtect = side(state, play.lane, player.userId).some((ally) => ally.instanceId !== card.instanceId)
        || plans[player.userId].some((planned) => planned.lane === play.lane && planned.instance_id !== play.instance_id);
      if (allyToProtect && hasRogueliteRelic(state, "guardians_oath", player.userId)
        && useRogueliteOnce(state, `guardians_oath:${player.userId}`)) {
        modify(state, card, 3, undefined, { sourceId: "guardians_oath" });
      }
    }
  }
  const echolocationSecondPlayerId = getComplexEcholocationSecondPlayerId(state);
  const firstRevealPlayerId = echolocationSecondPlayerId
    ? state.players.find((player) => player.userId !== echolocationSecondPlayerId)!.userId
    : state.firstRevealPlayerId;
  const ordered = state.players[0].userId === firstRevealPlayerId ? state.players : [state.players[1], state.players[0]];
  const turnOrders = ordered.map((player) => plans[player.userId]);
  const plannedCards = turnOrders.flatMap((plan, playerIndex) =>
    plan
      .filter((play) => (play.action ?? "play") === "play")
      .map((play) => ({ player: ordered[playerIndex], play })),
  );
  const territorialTotemTurn: TerritorialTotemTurnResolution = {
    playerPlayedLanes: new Set(),
    enemyEntriesByLane: new Map(),
    triggeredEnemyInstances: new Set(),
  };
  if (plannedCards.length) {
    const baseline = captureResolutionPowerBaseline(state);
    const eventsStart = state.events.length;
    for (const { player, play } of plannedCards) stagePlay(state, player, play);
    state.resolutionSteps.push(captureResolutionStep(state, baseline, {
      kind: "stage",
      turn: state.turn,
      actorUserId: null,
      cardInstanceId: null,
      lane: null,
    }, eventsStart));
  }
  for (let i = 0; i < Math.max(...turnOrders.map((plan) => plan.length), 0); i += 1) {
    for (let playerIndex = 0; playerIndex < ordered.length; playerIndex += 1) {
      const play = turnOrders[playerIndex][i];
      if (!play) continue;
      const baseline = captureResolutionPowerBaseline(state);
      const eventsStart = state.events.length;
      const actorUserId = ordered[playerIndex].userId;
      if ((play.action ?? "play") === "move") {
        const movingCard = cardFor(state, ordered[playerIndex].userId, play.instance_id);
        const relicMove=play.choices?.roguelite_move_relic;
        const migrationCharm=relicMove==="migration_charm"&&hasRogueliteRelic(state,"migration_charm",actorUserId)
          &&useRogueliteOnce(state,"migration_charm");
        const laneBreaker=relicMove==="lane_breaker"&&hasRogueliteRelic(state,"lane_breaker",actorUserId)
          &&useRogueliteOnce(state,`lane_breaker:${actorUserId}`);
        const wildPassage=relicMove==="wild_passage"&&hasRogueliteRelic(state,"wild_passage",actorUserId)
          &&useRogueliteOnce(state,"wild_passage");
        if (movingCard && movingCard.movedTurn !== state.turn
          && moveCard(state, movingCard, play.lane, play.slot, wildPassage, territorialTotemTurn)) {
          if(migrationCharm)state.events.push("Migratory Charm provided an extra move.");
          if(laneBreaker)modify(state,movingCard,2,undefined,{sourceId:"lane_breaker"});
          if(laneBreaker)state.events.push("Lane Breaker moved a card into an enemy-occupied lane.");
          if(wildPassage)state.events.push("Wild Passage bypassed the card's movement restrictions.");
          const soarSourceId = typeof play.choices?.soar_source_instance_id === "string"
            ? play.choices.soar_source_instance_id : null;
          const soarSource = soarSourceId
            ? state.board.find((item) => item.instanceId === soarSourceId && item.ownerId === ordered[playerIndex].userId)
            : undefined;
          if (soarSource) soarSource.soarAvailableTurn = undefined;
          if (movingCard.abilityId === "pursuit") {
            movingCard.pursuitAvailableTurn = undefined;
            movingCard.pursuitTargetLane = undefined;
          }
          state.events.push(`${movingCard.name} jumped to ${play.lane}.`);
        } else {
          state.events.push("A planned card move could not be completed.");
        }
        state.resolutionSteps.push(captureResolutionStep(state, baseline, {
          kind: "move",
          turn: state.turn,
          actorUserId,
          cardInstanceId: play.instance_id,
          lane: play.lane,
        }, eventsStart));
      } else {
        const player = ordered[playerIndex];
        const rival = state.players.find((item) => item.userId !== player.userId)!;
        const rivalReservedSlots = plans[rival.userId]
          .filter((planned) => planned.lane === play.lane)
          .map((planned) => planned.slot);
        revealPlay(state, player, play, rivalReservedSlots, territorialTotemTurn);
        state.resolutionSteps.push(captureResolutionStep(state, baseline, {
          kind: "play",
          turn: state.turn,
          actorUserId,
          cardInstanceId: play.instance_id,
          lane: play.lane,
        }, eventsStart));
      }
    }
  }
  const turn = state.turn;
  if (state.pendingCatalystChoices?.length) {
    state.pendingCatalystTurn = {
      turn,
      destroyedCardsBefore: input.roguelite?.destroyedCardCount ?? 0,
      playedCardsByPlayer: Object.fromEntries(state.players.map((player) => [
        player.userId,
        plans[player.userId].filter((play) => (play.action ?? "play") === "play").length,
      ])),
      firstRevealPlayerId,
      beforeState: JSON.parse(JSON.stringify(input)) as ComplexGameState,
      turnEnded: false,
    };
    return state;
  }
  const baseline = captureResolutionPowerBaseline(state);
  const eventsStart = state.events.length;
  finishTurn(state);
  state.resolutionSteps.push(captureResolutionStep(state, baseline, {
    kind: "turn_end",
    turn,
    actorUserId: null,
    cardInstanceId: null,
    lane: null,
  }, eventsStart));
  if (state.pendingCatalystChoices?.length) {
    state.pendingCatalystTurn = {
      turn,
      destroyedCardsBefore: input.roguelite?.destroyedCardCount ?? 0,
      playedCardsByPlayer: Object.fromEntries(state.players.map((player) => [
        player.userId,
        plans[player.userId].filter((play) => (play.action ?? "play") === "play").length,
      ])),
      firstRevealPlayerId,
      beforeState: JSON.parse(JSON.stringify(input)) as ComplexGameState,
      turnEnded: true,
    };
    return state;
  }
  if (options.recordHistory !== false) recordComplexTurnHistory(input, state, firstRevealPlayerId);
  return state;
}

export function projectComplexState(state: ComplexGameState, userId: string, includeDeckReveal = false) {
  const own = state.players.find((player) => player.userId === userId);
  const opponent = state.players.find((player) => player.userId !== userId);
  if (!own || !opponent) throw new Error("You are not a player in this match.");
  const projectLaneTotals = (
    board: ComplexCard[],
    lanesForFrame: ComplexGameState["lanes"] = state.lanes,
  ) => {
    const revealedHiddenLaneIds = new Set<string>(state.phase === "complete"
      ? lanesForFrame
        .filter((lane) => lane.factor === "hidden_lane"
          && board.filter((card) => !card.destroyed && card.lane === lane.id)
            .every((card) => card.revealed && !card.concealedAfterMatch))
        .map((lane) => lane.id)
      : []);
    const visibleBoard = board.filter((card) =>
      card.ownerId === userId || (card.revealed && !card.concealedAfterMatch),
    );
    const projectedState: ComplexGameState = { ...state, board: visibleBoard, lanes: lanesForFrame };
    return Object.fromEntries(state.players.map((player) => {
      const scores: Record<string, number> = {};
      for (const lane of lanesForFrame) {
        if (lane.factor === "hidden_lane" && !revealedHiddenLaneIds.has(lane.id)) continue;
        scores[lane.id] = laneScore(projectedState, lane.id, player.userId);
      }
      return [player.userId, scores];
    }));
  };
  const maskHiddenNames = (text: string, board: ComplexCard[]) => board
    .filter((card) => card.ownerId !== userId && (!card.revealed || card.concealedAfterMatch))
    .reduce(
    (masked, card) => card.name ? masked.replaceAll(card.name, "Hidden") : masked,
    text,
  );
  const projectCardVisibility = (card: ComplexCard): ComplexCard => {
    const {
      pendingReinforcerBonuses: _pendingReinforcerBonuses,
      echolocationAvailableTurn: _echolocationAvailableTurn,
      destroyedTurn: _destroyedTurn,
      destructionFx: _destructionFx,
      executionTargetInstanceId: _executionTargetInstanceId,
      kamoflaugeRevealed: _kamoflaugeRevealed,
      miragePowerCopied: _miragePowerCopied,
      ...safeCard
    } = card;
    const maskedCard: ComplexCard = {
      ...safeCard,
      name: "Hidden",
      cardId: "hidden",
      rarity: "common",
      category: "Animal",
      elements: [],
      abilityId: "hidden",
      basePower: 0,
      currentPower: 0,
      powerRolls: undefined,
      powerChanges: [],
      status: undefined,
      disguise: undefined,
      revealed: false,
    };
    if (card.ownerId === userId) return card.staged && !card.revealed ? maskedCard : safeCard;
    if (card.concealedAfterMatch) {
      return maskedCard;
    }
    if (card.abilityId === "kamoflauge" && !card.kamoflaugeRevealed) {
      return { ...safeCard, abilityId: "hidden", revealed: card.revealed };
    }
    if (card.revealed && card.status === "mirage" && card.disguise) {
      return { ...safeCard, ...card.disguise, category: "Animal" as const, abilityId: "hidden", status: undefined, disguise: undefined, powerChanges: [] };
    }
    return card.revealed ? { ...safeCard, revealed: true } : maskedCard;
  };
  const resolutionSteps = (state.resolutionSteps ?? []).map((step, stepIndex) => {
    const frameState = { ...state, board: step.board, lanes: step.lanes };
    const destroyedThisTurn = step.cards.filter((card) =>
      card.destroyed && card.destroyedTurn === step.turn,
    );
    const previouslyDestroyedIds = new Set((state.resolutionSteps?.[stepIndex - 1]?.cards ?? [])
      .filter((card) => card.destroyed)
      .map((card) => card.instanceId));
    const destroyedCardsThisStep = destroyedThisTurn.filter((card) => !previouslyDestroyedIds.has(card.instanceId));
    const board = step.board.filter((card) => !card.destroyed).map((card) => {
      const auraChanges = cardAuraChanges(frameState, card);
      return projectCardVisibility({
        ...card,
        currentPower: card.currentPower + auraChanges.reduce((sum, change) => sum + change.amount, 0),
        powerChanges: [...(card.powerChanges ?? []), ...auraChanges],
      });
    });
    const visibleBoardById = new Map(board.map((card) => [card.instanceId, card]));
    const frameCards = new Map(step.cards.map((card) => [card.instanceId, card]));
    const focusCard = step.cardInstanceId ? frameCards.get(step.cardInstanceId) : undefined;
    const hiddenOpponentAbilities = new Set(step.board
      .filter((card) => card.ownerId !== userId && (!card.revealed || card.status === "mirage"))
      .map((card) => card.abilityId));
    return {
      kind: step.kind,
      turn: step.turn,
      actor_is_self: step.actorUserId === null ? null : step.actorUserId === userId,
      lane: step.lane,
      focus_card: focusCard ? projectCardVisibility(focusCard) : null,
      board,
      destroyed_cards: destroyedCardsThisStep.flatMap((card) => {
        if (!card.lane || card.slot === null) return [];
        return [{
          lane: card.lane,
          slot: card.slot,
          side: card.ownerId === userId ? "mine" as const : "opponent" as const,
          animate: card.destructionFx !== "none",
        }];
      }),
      lanes: step.lanes,
      self_hand: (step.hands[userId] ?? [])
        .map((instanceId) => frameCards.get(instanceId))
        .filter((card): card is ComplexCard => !!card)
        .map((card) => projectCardVisibility(card)),
      draw_count: step.drawCounts[userId] ?? 0,
      opponent_hand_count: (step.hands[opponent.userId] ?? []).length,
      opponent_draw_count: step.drawCounts[opponent.userId] ?? 0,
      lane_totals: projectLaneTotals(step.board, step.lanes),
      power_changes: step.powerChanges.flatMap((change) => {
        const projected = visibleBoardById.get(change.instanceId);
        const original = step.board.find((card) => card.instanceId === change.instanceId);
        if (!projected || (original?.ownerId !== userId && (!original?.revealed || original.concealedAfterMatch))) return [];
        return [{
          instanceId: change.instanceId,
          lane: projected.lane,
          slot: projected.slot,
          amount: change.amount,
          sources: change.sources.map((source) => hiddenOpponentAbilities.has(source.sourceId)
            ? { ...source, sourceId: "hidden_effect" }
            : source),
        }];
      }),
      destroyed_self_card: destroyedThisTurn.some((card) => card.ownerId === userId),
      events: step.events.map((event) => maskHiddenNames(event, step.board)),
    };
  });
  return {
    phase: state.phase, turn: state.turn, turn_limit: state.turnLimit,
    turn_limit_conflict: state.turnLimitConflict,
    firstRevealPlayerId: state.firstRevealPlayerId,
    self: {
      user_id: own.userId,
      hand: own.hand.map((id) => cardFor(state, own.userId, id)).filter(Boolean),
      ...(includeDeckReveal ? { match_deck: own.deck.map((card) => ({ ...card })) } : {}),
      draw_count: own.drawPile.length,
      locked: own.locked,
      pending_catalyst_choice: state.pendingCatalystChoices?.[0]?.ownerId === userId
        ? {
          source_name: state.pendingCatalystChoices[0].sourceName,
          turn: state.pendingCatalystChoices[0].turn,
          lanes: getCatalystChoiceLanes(state, userId),
        }
        : null,
      waiting_for_catalyst: Boolean(state.pendingCatalystChoices?.length
        && state.pendingCatalystChoices[0]?.ownerId !== userId),
    },
    opponent: { user_id: opponent.userId, hand_count: opponent.hand.length, draw_count: opponent.drawPile.length, locked: opponent.locked },
    lanes: state.lanes.map((lane)=>({
      ...lane,
      slotsByPlayer:{
        ...lane.slotsByPlayer,
        ...(state.roguelite?.playerUserId===userId&&hasRogueliteRelic(state,"cramped_battlefield")
          ?{[userId]:Math.min(4,lane.slotsByPlayer[userId]??4)}:{})
      }
    })),
    lane_totals: projectLaneTotals(state.board, state.lanes),
    destroyed: state.destroyed.map((card) => projectCardVisibility(card)),
    board: state.board.filter((card) => !card.destroyed).map((card) => {
      const withAuraPower = () => {
        const auraChanges = cardAuraChanges(state, card);
        return {
          ...card,
          currentPower: card.currentPower + auraChanges.reduce((sum, change) => sum + change.amount, 0),
          powerChanges: [...(card.powerChanges ?? []), ...auraChanges],
        };
      };
      if (card.ownerId === userId) return withAuraPower();
      if (card.revealed && !card.concealedAfterMatch && card.status === "mirage" && card.disguise) {
        return { ...projectCardVisibility(withAuraPower()), ...card.disguise, category: "Animal" as const, abilityId: "hidden", status: undefined, disguise: undefined, powerChanges: [] };
      }
      return projectCardVisibility(withAuraPower());
    }),
    destroyed_count: state.destroyed.length,
    events: state.events.slice(-30).map((event) => maskHiddenNames(event, state.board)),
    match_log: projectComplexMatchLog(state, userId),
    resolution_steps: resolutionSteps,
    unavailable_card_ids: state.unavailableCardIds?.[userId] ?? [],
    unavailable_instance_ids: state.unavailableInstanceIdsByPlayer?.[userId] ?? [],
    action_penalty: state.actionPenaltiesByPlayer?.[userId] ?? 0,
    action_bonus: (state.bonusActionsByPlayer?.[userId] ?? 0)
      + (state.turnActionBonusesByPlayer?.[userId]?.[state.turn] ?? 0),
    free_card_plays: state.freeCardPlaysByPlayer?.[userId]?.[state.turn] ?? 0,
    heavy_burden: hasRogueliteRelic(state, "heavy_burden", userId),
    winner_user_id: state.winnerUserId,
    result: state.result ? { ...state.result, laneTotals: projectLaneTotals(state.board, state.lanes) } : null,
  };
}
