import assert from "node:assert/strict";
import test from "node:test";
import {
  actionsAvailable,
  activateMythicalCatalyst,
  chooseRogueliteRelicToBlock,
  createComplexState,
  getCatalystChoiceLanes,
  getEcoBuilderChoiceFactors,
  getComplexEcholocationSecondPlayerId,
  projectComplexState,
  randomizeCardAbilities,
  resolveComplexTurnLimit,
  resolveComplexTurn,
  resolveCatalystChoice,
  validateComplexPlan,
  type ComplexCardInput,
  type ComplexPlanPlay,
} from "./complex-mode-engine";

const rarities = [
  "common", "common", "common", "common",
  "uncommon", "uncommon", "uncommon",
  "rare", "rare", "rare",
  "epic", "epic", "epic",
  "legendary", "legendary", "legendary",
] as const;
const abilities = [
  "sprayer", "protector", "herd", "pack_leader", "allogenic", "hoard", "nullified", "grouper",
  "devour", "consumer", "brooder", "klepto", "thanatosis", "autotomy", "batesian_mimicry", "decoy",
] as const;

function deck(prefix: string, leadAbility: string): ComplexCardInput[] {
  return rarities.map((rarity, index) => ({
    cardId: `${prefix}-${index}`,
    name: `${prefix} card ${index + 1}`,
    rarity,
    elements: [index % 2 ? "Air" : "Earth"],
    abilityId: index === 0 ? leadAbility : abilities[index],
    category: "Animal",
  }));
}
function setup(firstAbility = "sprayer", secondAbility = "protector", seed = 12345) {
  const state = createComplexState("player-a", "player-b", deck("a", firstAbility), deck("b", secondAbility), seed);
  state.firstRevealPlayerId = "player-b";
  state.lanes.forEach((lane) => { lane.factor = "per_turn_plus_one"; });
  return state;
}
function setupFakimal(abilityId: string, seed = 12345) {
  const firstDeck = deck("fakimal-a", "herd");
  firstDeck[0] = { ...firstDeck[0]!, abilityId, category: "Fakimal" };
  const state = createComplexState("player-a", "player-b", firstDeck, deck("b", "protector"), seed);
  state.firstRevealPlayerId = "player-a";
  state.lanes.forEach((lane) => { lane.factor = "air_plus_two"; });
  return state;
}

test("Fusion Bonuses are stored per Fusion and added once to each initial Complex Mode roll", () => {
  const firstDeck = deck("fusion-a", "sprayer");
  const secondDeck = deck("fusion-b", "protector");
  firstDeck[0] = { ...firstDeck[0], category: "Fusion", fusionBonus: 5 };
  secondDeck[0] = { ...secondDeck[0], category: "Fusion", fusionBonus: 2 };
  const state = createComplexState("player-a", "player-b", firstDeck, secondDeck, 31415);

  for (const [userId, cardId, expectedBonus] of [
    ["player-a", "fusion-a-0", 5],
    ["player-b", "fusion-b-0", 2],
  ] as const) {
    const card = state.players.find((player) => player.userId === userId)!.deck.find((item) => item.cardId === cardId)!;
    const rolledPower = card.powerRolls!.reduce((sum, roll) => sum + roll, 0);
    assert.equal(card.fusionBonus, expectedBonus);
    assert.equal(card.basePower, rolledPower + expectedBonus);
    assert.equal(card.currentPower, card.basePower);
  }
});

test("player projection includes the current reveal-order player for the match header", () => {
  const state = setup();
  assert.equal(projectComplexState(state, "player-a").firstRevealPlayerId, "player-b");
  state.firstRevealPlayerId = "player-a";
  assert.equal(projectComplexState(state, "player-b").firstRevealPlayerId, "player-a");
});

test("Roguelite retry lane factors exclude every factor from the prior Boss match", () => {
  const prior = createComplexState(
    "player-a",
    "player-b",
    deck("a", "sprayer"),
    deck("b", "protector"),
    45678,
    { ruleset: "roguelite" },
  );
  const previousFactors = prior.lanes.map((lane) => lane.factor);
  const retry = createComplexState(
    "player-a",
    "player-b",
    deck("a", "sprayer"),
    deck("b", "protector"),
    45678,
    { ruleset: "roguelite", avoidLaneFactors: previousFactors },
  );

  assert.equal(retry.lanes.length, 3);
  assert.ok(retry.lanes.every((lane) => !previousFactors.includes(lane.factor)));
});

test("destroyed-card projection separates visibility without exposing unrevealed opponent identities", () => {
  const state = setup();
  const ownCard = state.players[0].deck[0];
  const revealedOpponentCard = state.players[1].deck[0];
  const hiddenOpponentCard = state.players[1].deck[1];
  ownCard.destroyed = true;
  revealedOpponentCard.destroyed = true;
  revealedOpponentCard.revealed = true;
  hiddenOpponentCard.destroyed = true;
  state.destroyed = [ownCard, revealedOpponentCard, hiddenOpponentCard];

  const projected = projectComplexState(state, "player-a");
  assert.equal(projected.destroyed.length, 3);
  assert.equal(projected.destroyed[0].cardId, ownCard.cardId);
  assert.equal(projected.destroyed[1].cardId, revealedOpponentCard.cardId);
  assert.equal(projected.destroyed[1].name, revealedOpponentCard.name);
  assert.equal(projected.destroyed[2].name, "Hidden");
  assert.equal(projected.destroyed[2].cardId, "hidden");
  assert.equal(projected.destroyed[2].abilityId, "hidden");
  assert.equal(projected.destroyed_count, 3);
});

function boardCard(state: ReturnType<typeof setup>, userId: string, abilityId: string, lane: "left" | "middle" | "right", slot: number, power = 6) {
  const player = state.players.find((item) => item.userId === userId)!;
  const card = player.deck.find((item) => item.abilityId === abilityId && !state.board.includes(item))
    ?? player.deck.find((item) => !state.board.includes(item));
  if (!card) throw new Error(`No test card available for ${abilityId}.`);
  player.hand = player.hand.filter((id) => id !== card.instanceId);
  card.abilityId = abilityId;
  card.basePower = power;
  card.currentPower = power;
  card.lane = lane;
  card.slot = slot;
  card.revealed = true;
  card.revealedTurn = state.turn;
  card.abilityTriggered = true;
  card.abilityActive = true;
  card.destroyed = false;
  state.board.push(card);
  return card;
}
function handCard(state: ReturnType<typeof setup>, userId: string, abilityId: string) {
  const player = state.players.find((item) => item.userId === userId)!;
  const card = player.deck.find((item) => item.abilityId === abilityId && !state.board.includes(item))
    ?? player.deck.find((item) => !state.board.includes(item));
  if (!card) throw new Error(`No test card available for ${abilityId}.`);
  card.abilityId = abilityId;
  player.hand = [card.instanceId];
  return card;
}
function useQuietLanes(state: ReturnType<typeof setup>, factor: "air_plus_two" | "per_turn_plus_one" = "air_plus_two") {
  state.lanes.forEach((lane) => { lane.factor = factor; });
}

test("Relic Blocker selects one owned relic at random and safely handles an empty inventory", () => {
  const relics = [
    { id: "territorial_totem", name: "Territorial Totem", description: "The first relic." },
    { id: "protective_shell", name: "Protective Shell", description: "The second relic." },
  ];
  assert.deepEqual(chooseRogueliteRelicToBlock(relics, () => 0.75), {
    id: "protective_shell",
    name: "Protective Shell",
  });
  assert.equal(chooseRogueliteRelicToBlock([], () => 0), null);
});

test("a relic disabled by Relic Blocker has no effect during that battle", () => {
  const playEnemyCard = (blocked: boolean) => {
    const state = setup();
    state.ruleset = "roguelite";
    state.lanes.forEach((lane) => { lane.factor = "free_eden"; });
    state.roguelite = {
      level: 10,
      boss: true,
      opponentName: "Test Boss",
      playerUserId: "player-a",
      playerRelics: [{
        id: "territorial_totem",
        name: "Territorial Totem",
        description: "When an enemy card enters a lane where you also played a card this turn, your cards there gain +1 Power.",
      }],
      cursedRelics: [{
        id: "relic_blocker",
        name: "Relic Blocker",
        description: "Disable a random player relic at battle start.",
      }],
      blockedPlayerRelic: blocked ? { id: "territorial_totem", name: "Territorial Totem" } : null,
    };
    const ally = boardCard(state, "player-a", "protector", "left", 0, 5);
    const playerEntry = handCard(state, "player-a", "protector");
    const enemy = handCard(state, "player-b", "protector");
    const resolved = resolveComplexTurn(state, {
      "player-a": [{ instance_id: playerEntry.instanceId, lane: "left", slot: 1 }],
      "player-b": [{ instance_id: enemy.instanceId, lane: "left", slot: 0 }],
    });
    return resolved.board.find((card) => card.instanceId === ally.instanceId)!.currentPower;
  };

  assert.equal(playEnemyCard(false), 6, "the Totem should work when it is not blocked");
  assert.equal(playEnemyCard(true), 5, "the Totem should stay inactive when Relic Blocker selects it");
});

test("Territorial Totem requires a same-turn allied play in the enemy's lane, in either reveal order", () => {
  const createTotemMatch = (firstRevealPlayerId: "player-a" | "player-b") => {
    const state = setup("protector", "protector");
    state.ruleset = "roguelite";
    state.roguelite = {
      level: 1,
      boss: false,
      opponentName: "Test Bot",
      playerUserId: "player-a",
      playerRelics: [{
        id: "territorial_totem",
        name: "Territorial Totem",
        description: "When an enemy card enters a lane where you also played a card this turn, your cards there gain +1 Power.",
      }],
    };
    state.firstRevealPlayerId = firstRevealPlayerId;
    state.lanes.forEach((lane) => { lane.factor = "free_eden"; });
    return state;
  };

  for (const firstRevealPlayerId of ["player-a", "player-b"] as const) {
    const state = createTotemMatch(firstRevealPlayerId);
    const existingAlly = boardCard(state, "player-a", "none", "left", 0, 5);
    const alliedEntry = handCard(state, "player-a", "none");
    alliedEntry.basePower = alliedEntry.currentPower = 7;
    const enemyEntry = handCard(state, "player-b", "none");
    state.players[1].hand = [enemyEntry.instanceId];

    const resolved = resolveComplexTurn(state, {
      "player-a": [{ instance_id: alliedEntry.instanceId, lane: "left", slot: 1 }],
      "player-b": [{ instance_id: enemyEntry.instanceId, lane: "left", slot: 0 }],
    });
    assert.equal(resolved.board.find((card) => card.instanceId === existingAlly.instanceId)?.currentPower, 6);
    assert.equal(resolved.board.find((card) => card.instanceId === alliedEntry.instanceId)?.currentPower, 8);
  }

  const noAllyPlay = createTotemMatch("player-b");
  const existingAlly = boardCard(noAllyPlay, "player-a", "none", "left", 0, 5);
  const enemyEntry = handCard(noAllyPlay, "player-b", "none");
  noAllyPlay.players[0].hand = [];
  const noAllyPlayResult = resolveComplexTurn(noAllyPlay, {
    "player-a": [],
    "player-b": [{ instance_id: enemyEntry.instanceId, lane: "left", slot: 0 }],
  });
  assert.equal(noAllyPlayResult.board.find((card) => card.instanceId === existingAlly.instanceId)?.currentPower, 5);

  const otherLanePlay = createTotemMatch("player-a");
  const existingAllyInLeft = boardCard(otherLanePlay, "player-a", "none", "left", 0, 5);
  const alliedEntryInMiddle = handCard(otherLanePlay, "player-a", "none");
  const enemyEntryInLeft = handCard(otherLanePlay, "player-b", "none");
  otherLanePlay.players[1].hand = [enemyEntryInLeft.instanceId];
  const otherLaneResult = resolveComplexTurn(otherLanePlay, {
    "player-a": [{ instance_id: alliedEntryInMiddle.instanceId, lane: "middle", slot: 0 }],
    "player-b": [{ instance_id: enemyEntryInLeft.instanceId, lane: "left", slot: 0 }],
  });
  assert.equal(otherLaneResult.board.find((card) => card.instanceId === existingAllyInLeft.instanceId)?.currentPower, 5);
});

test("Mimicry repeats the player's last played ability, including from an earlier turn", () => {
  const state = setup("mimicry", "protector");
  const player = state.players.find((item) => item.userId === "player-a")!;
  const priorCard = player.deck.find((card) => card.abilityId === "protector")!;
  priorCard.abilityId = "heavy";
  const mimicry = player.deck.find((card) => card.abilityId === "mimicry")!;
  player.hand = [priorCard.instanceId, mimicry.instanceId];

  const afterFirstPlay = resolveComplexTurn(state, {
    "player-a": [{ instance_id: priorCard.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterFirstPlay.lastPlayedAbilityByPlayer?.["player-a"], "heavy");

  const nextPlayer = afterFirstPlay.players.find((item) => item.userId === "player-a")!;
  const nextMimicry = nextPlayer.deck.find((card) => card.instanceId === mimicry.instanceId)!;
  const beforePower = nextMimicry.currentPower;
  const afterMimicry = resolveComplexTurn(afterFirstPlay, {
    "player-a": [{ instance_id: nextMimicry.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });
  const resolvedMimicry = afterMimicry.board.find((card) => card.instanceId === nextMimicry.instanceId)!;
  const heavyGain = resolvedMimicry.powerChanges
    ?.filter((change) => change.sourceId === "heavy")
    .reduce((sum, change) => sum + change.amount, 0);
  assert.equal(heavyGain, 10, "Mimicry should trigger the copied Heavy ability twice");
  assert.equal(afterMimicry.lastPlayedAbilityByPlayer?.["player-a"], "mimicry");
  assert.equal("lastPlayedAbilityByPlayer" in projectComplexState(afterMimicry, "player-b"), false);
  assert.equal(resolvedMimicry.abilityId, "mimicry");
  assert.ok(resolvedMimicry.currentPower >= beforePower + 10);
});

test("server match setup accepts one triple-element Fusion per rarity and rejects a second in the same tier", () => {
  const legalTripleDeck = deck("triple-a", "herd").map((card, index) =>
    [0, 4, 7, 10, 13].includes(index)
      ? { ...card, category: "Fusion" as const, elements: ["Air", "Water", "Earth"] }
      : card);
  assert.doesNotThrow(() => createComplexState("player-a", "player-b", legalTripleDeck, deck("b", "protector")));

  const duplicateCommonTriple = legalTripleDeck.map((card, index) => index === 1
    ? { ...card, category: "Fusion" as const, elements: ["Air", "Water", "Earth"] }
    : card);
  assert.throws(
    () => createComplexState("player-a", "player-b", duplicateCommonTriple, deck("b", "protector")),
    /Only one triple-element Fusion is allowed in the common rarity tier/,
  );
});

test("1/1 Fakimals roll 3–6D4 and can enter rarity-restricted lanes", () => {
  const fakimalDeck = deck("fakimal-a", "freeze").map((card) => ({
    ...card, rarity: "one_of_one" as const, category: "Fakimal" as const,
  }));
  const state = createComplexState("player-a", "player-b", fakimalDeck, deck("b", "protector"), 12345);
  const oneOfOne = state.players[0].deck.find((card) => card.rarity === "one_of_one")!;
  assert.ok(oneOfOne.powerRolls!.length >= 3 && oneOfOne.powerRolls!.length <= 6);
  assert.equal(state.players[0].deck.filter((card) => card.rarity === "one_of_one").length, 16);
  state.lanes[0].factor = "mythic_sanctuary";
  state.players[0].hand = [oneOfOne.instanceId];
  assert.deepEqual(validateComplexPlan(state, "player-a", [{
    instance_id: oneOfOne.instanceId, lane: "left", slot: 0,
  }]), []);
});

test("Fakimal-only abilities are rejected on regular cards in every ruleset", () => {
  for (const abilityId of ["nip_the_bud", "tidal_splash", "eruption", "puff_away", "starry_way", "assimilation",
    "possession", "big_step", "kings_decree", "stardust", "kamoflauge", "grav_shift", "beam_blast", "wind_slicer",
    "comet_strike"]) {
    const firstDeck = deck(`regular-${abilityId}`, abilityId);
    assert.throws(
      () => createComplexState("player-a", "player-b", firstDeck, deck("b", "protector")),
      /reserved for Fakimals/,
      `${abilityId} should be restricted to Fakimal cards`,
    );
    assert.throws(
      () => createComplexState("player-a", "player-b", firstDeck, deck("b", "protector"), 123, { ruleset: "roguelite" }),
      /reserved for Fakimals/,
      `${abilityId} should stay restricted to Fakimal cards in Roguelite`,
    );
  }
});

test("Nip the Bud destroys a hidden enemy and gains four Power; Beam Blast reveals hidden cards", () => {
  const nipState = setupFakimal("nip_the_bud");
  const hiddenEnemy = boardCard(nipState, "player-b", "herd", "left", 0, 6);
  hiddenEnemy.revealed = false;
  const nip = handCard(nipState, "player-a", "nip_the_bud");
  const nipBase = nip.basePower;
  const afterNip = resolveComplexTurn(nipState, {
    "player-a": [{ instance_id: nip.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterNip.board.find((card) => card.instanceId === hiddenEnemy.instanceId)?.destroyed, true);
  assert.equal(afterNip.board.find((card) => card.instanceId === nip.instanceId)?.currentPower, nipBase + 4);

  const beamState = setupFakimal("beam_blast");
  const concealedEnemy = boardCard(beamState, "player-b", "herd", "left", 0, 6);
  concealedEnemy.revealed = false;
  const beam = handCard(beamState, "player-a", "beam_blast");
  const beamBase = beam.basePower;
  const afterBeam = resolveComplexTurn(beamState, {
    "player-a": [{ instance_id: beam.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterBeam.board.find((card) => card.instanceId === concealedEnemy.instanceId)?.revealed, true);
  const revealedBeam = afterBeam.board.find((card) => card.instanceId === beam.instanceId)!;
  assert.ok(revealedBeam.currentPower >= beamBase + 2 && revealedBeam.currentPower <= beamBase + 6);
});

test("Comet Strike randomly deals zero to two damage to every revealed field card, never hidden cards", () => {
  const run = (seed: number) => {
    const state = setupFakimal("comet_strike", seed);
    state.rngSeed = seed;
    const ally = boardCard(state, "player-a", "herd", "middle", 0, 5);
    const enemy = boardCard(state, "player-b", "herd", "right", 0, 5);
    const concealed = boardCard(state, "player-b", "herd", "left", 1, 5);
    concealed.revealed = false;
    const comet = handCard(state, "player-a", "comet_strike");
    const targets = [ally, enemy, comet];
    const after = resolveComplexTurn(state, {
      "player-a": [{ instance_id: comet.instanceId, lane: "left", slot: 0 }],
      "player-b": [],
    });
    const changesFor = (instanceId: string) => after.board
      .find((card) => card.instanceId === instanceId)?.powerChanges
      ?.filter((change) => change.sourceId === "comet_strike") ?? [];
    return { after, targets, changesFor, concealed };
  };

  const rolledAmounts = new Set<number>();
  for (let seed = 0; seed < 24; seed += 1) {
    const result = run(seed);
    assert.equal(result.after.board.find((card) => card.instanceId === result.targets[2]!.instanceId)?.abilityTriggered, true);
    for (const target of result.targets) {
      const changes = result.changesFor(target.instanceId).map((change) => change.amount);
      assert.ok(changes.every((amount) => amount === -1 || amount === -2));
      rolledAmounts.add(changes.length === 0 ? 0 : -changes[0]!);
    }
    assert.deepEqual(result.changesFor(result.concealed.instanceId), []);
  }
  assert.deepEqual([...rolledAmounts].sort(), [0, 1, 2]);
});

test("Tidal Splash moves hidden enemies or gains Power, and Eruption affects five random field cards", () => {
  const moveState = setupFakimal("tidal_splash");
  moveState.rngSeed = 1;
  const hiddenEnemy = boardCard(moveState, "player-b", "herd", "left", 0, 6);
  hiddenEnemy.revealed = false;
  const tidalMover = handCard(moveState, "player-a", "tidal_splash");
  const afterMove = resolveComplexTurn(moveState, {
    "player-a": [{ instance_id: tidalMover.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.notEqual(afterMove.board.find((card) => card.instanceId === hiddenEnemy.instanceId)?.lane, "left");

  const gainState = setupFakimal("tidal_splash");
  gainState.rngSeed = 0;
  const enemyForGain = boardCard(gainState, "player-b", "herd", "left", 0, 6);
  const tidalGain = handCard(gainState, "player-a", "tidal_splash");
  const gainBase = tidalGain.basePower;
  const afterGain = resolveComplexTurn(gainState, {
    "player-a": [{ instance_id: tidalGain.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterGain.board.find((card) => card.instanceId === enemyForGain.instanceId)?.lane, "left");
  assert.ok(afterGain.board.find((card) => card.instanceId === tidalGain.instanceId)!.currentPower > gainBase);

  const eruptionState = setupFakimal("eruption");
  eruptionState.rngSeed = 0;
  const enemy = boardCard(eruptionState, "player-b", "herd", "right", 0, 10);
  const eruption = handCard(eruptionState, "player-a", "eruption");
  const eruptionBase = eruption.basePower;
  const afterEruption = resolveComplexTurn(eruptionState, {
    "player-a": [{ instance_id: eruption.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.ok(afterEruption.board.find((card) => card.instanceId === enemy.instanceId)!.currentPower < 10);
  assert.ok(afterEruption.board.find((card) => card.instanceId === eruption.instanceId)!.currentPower > eruptionBase);
});

test("Stardust grants field Power, and Assimilation and Possession steal enemy cards", () => {
  const stardustState = setupFakimal("stardust");
  const ally = boardCard(stardustState, "player-a", "herd", "right", 0, 5);
  const stardust = handCard(stardustState, "player-a", "stardust");
  const stardustBase = stardust.basePower;
  const afterStardust = resolveComplexTurn(stardustState, {
    "player-a": [{ instance_id: stardust.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.ok(afterStardust.board.find((card) => card.instanceId === ally.instanceId)!.currentPower > 5);
  assert.ok(afterStardust.board.find((card) => card.instanceId === stardust.instanceId)!.currentPower > stardustBase);

  const assimilationState = setupFakimal("assimilation");
  const assimilated = boardCard(assimilationState, "player-b", "herd", "left", 0, 7);
  const assimilation = handCard(assimilationState, "player-a", "assimilation");
  const afterAssimilation = resolveComplexTurn(assimilationState, {
    "player-a": [{ instance_id: assimilation.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterAssimilation.board.find((card) => card.instanceId === assimilated.instanceId)?.ownerId, "player-a");

  const possessionState = setupFakimal("possession");
  const possessed = boardCard(possessionState, "player-b", "herd", "left", 0, 7);
  const phasmos = handCard(possessionState, "player-a", "possession");
  const afterPossession = resolveComplexTurn(possessionState, {
    "player-a": [{ instance_id: phasmos.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const transformedPhasmos = afterPossession.board.find((card) => card.instanceId === phasmos.instanceId)!;
  assert.equal(afterPossession.board.some((card) => card.instanceId === possessed.instanceId), false);
  assert.equal(transformedPhasmos.name, possessed.name);
  assert.equal(transformedPhasmos.currentPower, possessed.currentPower);
});

test("Kamoflauge hides its ability until targeted, then reflects Power damage", () => {
  const state = setup("sprayer", "protector");
  state.lanes.forEach((lane) => { lane.factor = "air_plus_two"; });
  const camouflaged = boardCard(state, "player-b", "kamoflauge", "left", 0, 8);
  camouflaged.category = "Fakimal";
  const before = projectComplexState(state, "player-a").board.find((card) => card.instanceId === camouflaged.instanceId)!;
  assert.equal(before.abilityId, "hidden");
  const sprayer = handCard(state, "player-a", "sprayer");
  const sprayerBase = sprayer.basePower;
  const after = resolveComplexTurn(state, {
    "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(after.board.find((card) => card.instanceId === camouflaged.instanceId)!.currentPower, 8);
  assert.ok(after.board.find((card) => card.instanceId === sprayer.instanceId)!.currentPower < sprayerBase);
  assert.equal(projectComplexState(after, "player-a").board.find((card) => card.instanceId === camouflaged.instanceId)!.abilityId, "kamoflauge");
});

test("King's Decree blocks equal-or-lower Power plays; Grav Shift relocates enemies", () => {
  const decreeState = setupFakimal("kings_decree");
  const decree = boardCard(decreeState, "player-a", "kings_decree", "left", 0, 8);
  const weaker = handCard(decreeState, "player-a", "herd");
  weaker.currentPower = decree.currentPower;
  assert.match(validateComplexPlan(decreeState, "player-a", [{
    instance_id: weaker.instanceId, lane: "left", slot: 1,
  }]).join(" "), /need more Power/);
  weaker.currentPower = decree.currentPower + 1;
  assert.deepEqual(validateComplexPlan(decreeState, "player-a", [{
    instance_id: weaker.instanceId, lane: "left", slot: 1,
  }]), []);

  const gravState = setupFakimal("grav_shift");
  const enemy = boardCard(gravState, "player-b", "herd", "left", 0, 6);
  const gravShift = handCard(gravState, "player-a", "grav_shift");
  const afterShift = resolveComplexTurn(gravState, {
    "player-a": [{ instance_id: gravShift.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.notEqual(afterShift.board.find((card) => card.instanceId === enemy.instanceId)?.lane, "left");
});

test("Puff Away, Starry Way, Big Step, and Wind Slicer apply their move effects", () => {
  const puffState = setupFakimal("puff_away");
  const puff = handCard(puffState, "player-a", "puff_away");
  const puffPlayed = resolveComplexTurn(puffState, {
    "player-a": [{ instance_id: puff.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const puffOnBoard = puffPlayed.board.find((card) => card.instanceId === puff.instanceId)!;
  assert.equal(puffOnBoard.puffAwayAvailableTurn, 2);
  const puffMoved = resolveComplexTurn(puffPlayed, {
    "player-a": [{ action: "move", instance_id: puff.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });
  assert.equal(puffMoved.board.find((card) => card.instanceId === puff.instanceId)?.lane, "middle");

  const starryState = setupFakimal("starry_way");
  const starry = handCard(starryState, "player-a", "starry_way");
  const starryPlayed = resolveComplexTurn(starryState, {
    "player-a": [{ instance_id: starry.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const mover = starryPlayed.players[0]!.deck.find((card) =>
    card.ownerId === "player-a" && !starryPlayed.board.some((item) => item.instanceId === card.instanceId),
  )!;
  mover.abilityId = "pronking";
  mover.lane = "left";
  mover.slot = 1;
  mover.revealed = true;
  mover.abilityActive = true;
  mover.abilityTriggered = true;
  starryPlayed.board.push(mover);
  const starryNext = resolveComplexTurn(starryPlayed, {
    "player-a": [{ action: "move", instance_id: mover.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });
  assert.ok(starryNext.board.find((card) => card.instanceId === mover.instanceId)!.currentPower > mover.currentPower);

  const stepState = setupFakimal("big_step");
  const bigStep = handCard(stepState, "player-a", "big_step");
  const stepPlayed = resolveComplexTurn(stepState, {
    "player-a": [{ instance_id: bigStep.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });
  const stepOnBoard = stepPlayed.board.find((card) => card.instanceId === bigStep.instanceId)!;
  assert.equal(stepOnBoard.bigStepAvailableTurn, 2);
  const stepMoved = resolveComplexTurn(stepPlayed, {
    "player-a": [{ action: "move", instance_id: bigStep.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.ok(stepMoved.board.find((card) => card.instanceId === bigStep.instanceId)!.currentPower > stepOnBoard.currentPower);

  const slicerState = setupFakimal("wind_slicer");
  const middleTarget = boardCard(slicerState, "player-b", "herd", "middle", 0, 10);
  const rightTarget = boardCard(slicerState, "player-b", "herd", "right", 0, 10);
  const slicer = handCard(slicerState, "player-a", "wind_slicer");
  const slicerPlayed = resolveComplexTurn(slicerState, {
    "player-a": [{ instance_id: slicer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const slicerFirstMove = resolveComplexTurn(slicerPlayed, {
    "player-a": [{ action: "move", instance_id: slicer.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });
  assert.equal(slicerFirstMove.board.find((card) => card.instanceId === middleTarget.instanceId)!.currentPower, 7);
  const slicerSecondMove = resolveComplexTurn(slicerFirstMove, {
    "player-a": [{ action: "move", instance_id: slicer.instanceId, lane: "right", slot: 0 }],
    "player-b": [],
  });
  assert.equal(slicerSecondMove.board.find((card) => card.instanceId === rightTarget.instanceId)!.currentPower, 5);
  assert.equal(slicerSecondMove.board.find((card) => card.instanceId === slicer.instanceId)!.windSlicerMoveCount, 2);
});

test("Fenced Off rejects plays from hand, including Phase, but accepts a card moved into it", () => {
  const state = setup("sprayer", "protector");
  state.lanes.find((lane) => lane.id === "middle")!.factor = "fenced_off";
  const phase = handCard(state, "player-a", "phase");
  const playIssue = validateComplexPlan(state, "player-a", [{
    instance_id: phase.instanceId, lane: "middle", slot: 0,
  }]);
  assert.ok(playIssue.some((issue) => issue.includes("Fenced Off")));

  const mover = boardCard(state, "player-a", "pronking", "left", 0, 5);
  const moveIssues = validateComplexPlan(state, "player-a", [{
    action: "move", instance_id: mover.instanceId, lane: "middle", slot: 0,
  }]);
  assert.deepEqual(moveIssues, []);
});

test("Corrupted Selection explains that its randomly blocked Brooder is unavailable only this turn", () => {
  const state = setup("brooder", "protector");
  const brooder = handCard(state, "player-a", "brooder");
  state.ruleset = "roguelite";
  state.roguelite = {
    level: 1,
    boss: true,
    opponentName: "Test Boss",
    playerUserId: "player-a",
    playerRelics: [],
    cursedRelics: [{
      id: "corrupted_selection",
      name: "Corrupted Selection",
      description: "Before each turn, one random card in your hand is temporarily unavailable for that turn.",
    }],
  };
  state.unavailableInstanceIdsByPlayer = { "player-a": [brooder.instanceId] };

  const blocked = validateComplexPlan(state, "player-a", [{
    instance_id: brooder.instanceId, lane: "left", slot: 0,
  }]);
  assert.match(blocked.join(" "), /Corrupted Selection randomly disables one card in your hand each turn/i);
  assert.ok(blocked.join(" ").includes(`${brooder.name} is blocked this turn`));

  state.unavailableInstanceIdsByPlayer = { "player-a": [] };
  assert.deepEqual(validateComplexPlan(state, "player-a", [{
    instance_id: brooder.instanceId, lane: "left", slot: 0,
  }]), []);
});

test("Stampede awards the lane to the side with more cards, even with less Power", () => {
  const state = setup("sprayer", "protector");
  state.lanes.forEach((lane) => { lane.factor = "per_turn_plus_one"; });
  state.lanes.find((lane) => lane.id === "left")!.factor = "stampede";
  boardCard(state, "player-a", "none", "left", 0, 1);
  boardCard(state, "player-a", "none", "left", 1, 1);
  boardCard(state, "player-b", "none", "left", 0, 100);
  state.turn = state.turnLimit;
  for (const player of state.players) {
    player.hand = [];
    player.drawPile = [];
  }

  const completed = resolveComplexTurn(state, { "player-a": [], "player-b": [] });

  assert.equal(completed.result?.laneTotals["player-a"]?.left, 2);
  assert.equal(completed.result?.laneTotals["player-b"]?.left, 100);
  assert.equal(completed.winnerUserId, "player-a");
});

test("Freeze affects one enemy card and does nothing when the lane is empty", () => {
  const fakimalDeck = deck("freeze-a", "freeze").map((card, index) => index === 0
    ? { ...card, rarity: "one_of_one" as const, category: "Fakimal" as const }
    : card);
  const state = createComplexState("player-a", "player-b", fakimalDeck, deck("b", "protector"), 12345);
  state.lanes.forEach((lane) => { lane.factor = "per_turn_plus_one"; });
  state.firstRevealPlayerId = "player-a";
  const freezeCard = state.players[0].deck.find((card) => card.abilityId === "freeze")!;
  state.players[0].hand = [freezeCard.instanceId];
  const target = boardCard(state, "player-b", "herd", "left", 0, 7);
  const initialSlots = state.lanes[0].slotsByPlayer["player-a"];
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: freezeCard.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const frozen = next.board.find((card) => card.instanceId === target.instanceId)!;
  assert.equal(frozen.status, "frozen");
  assert.equal(frozen.currentPower, 7);
  assert.equal(next.lanes[0].slotsByPlayer["player-a"], initialSlots);
  assert.ok(next.events.some((event) => event.includes("frozen until the match ends")));

  const emptyState = createComplexState("player-a", "player-b", fakimalDeck, deck("empty-b", "protector"), 12345);
  emptyState.lanes.forEach((lane) => { lane.factor = "per_turn_plus_one"; });
  emptyState.firstRevealPlayerId = "player-a";
  const emptyFreeze = emptyState.players[0].deck.find((card) => card.abilityId === "freeze")!;
  emptyState.players[0].hand = [emptyFreeze.instanceId];
  const emptySlots = emptyState.lanes[0].slotsByPlayer["player-a"];
  const emptyNext = resolveComplexTurn(emptyState, {
    "player-a": [{ instance_id: emptyFreeze.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(emptyNext.lanes[0].slotsByPlayer["player-a"], emptySlots);
  assert.ok(emptyNext.events.some((event) => event.includes("found no enemy card to freeze")));
});

test("frozen cards cannot gain or lose Power, be destroyed, or move", () => {
  const powerState = setup("sprayer", "protector");
  const target = boardCard(powerState, "player-b", "herd", "left", 0, 7);
  target.status = "frozen";
  const sprayer = handCard(powerState, "player-a", "sprayer");
  const afterSpray = resolveComplexTurn(powerState, {
    "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterSpray.board.find((card) => card.instanceId === target.instanceId)?.currentPower, 7);

  const destroyState = setup("devour", "protector");
  const protectedTarget = boardCard(destroyState, "player-a", "herd", "left", 0, 1);
  protectedTarget.status = "frozen";
  const devour = handCard(destroyState, "player-a", "devour");
  const afterDevour = resolveComplexTurn(destroyState, {
    "player-a": [{ instance_id: devour.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });
  assert.equal(afterDevour.board.find((card) => card.instanceId === protectedTarget.instanceId)?.destroyed, false);

  const moveState = setup("pronking", "protector");
  const frozenMover = boardCard(moveState, "player-a", "pronking", "left", 0, 4);
  frozenMover.status = "frozen";
  assert(validateComplexPlan(moveState, "player-a", [{
    action: "move", instance_id: frozenMover.instanceId, lane: "middle", slot: 0,
  }]).some((issue) => issue.includes("not eligible to move")));
});

test("Brooder defaults its Egg to the opponent's side but honors an explicit side choice", () => {
  const spawnEgg = (sideUserId?: string) => {
    const state = setup("brooder");
    useQuietLanes(state, "per_turn_plus_one");
    const brooder = handCard(state, "player-a", "brooder");
    const resolved = resolveComplexTurn(state, {
      "player-a": [{
        instance_id: brooder.instanceId,
        lane: "left",
        slot: 0,
        ...(sideUserId ? { choices: { side_user_id: sideUserId } } : {}),
      }],
      "player-b": [],
    });
    return resolved.board.find((card) => card.cardId === "egg" && !card.destroyed)?.ownerId;
  };

  assert.equal(spawnEgg(), "player-b");
  assert.equal(spawnEgg("player-a"), "player-a");
});

test("Scavenge replaces Scavenger and gains Power when an enemy card is destroyed", () => {
  assert.throws(() => setup("scavenger"), /no valid Complex Mode ability/i);

  const state = setup("scavenge");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const scavenge = boardCard(state, "player-a", "scavenge", "left", 0, 4);
  const target = boardCard(state, "player-b", "herd", "left", 0, 1);
  const crusher = handCard(state, "player-a", "crusher");
  state.players[1]!.hand = [];
  const resolved = resolveComplexTurn(state, {
    "player-a": [{ instance_id: crusher.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });

  const rewarded = resolved.board.find((card) => card.instanceId === scavenge.instanceId)!;
  assert.equal(resolved.board.find((card) => card.instanceId === target.instanceId)?.destroyed, true);
  assert.ok(rewarded.currentPower >= scavenge.currentPower + 1);
  assert.ok(rewarded.currentPower <= scavenge.currentPower + 2);
});

test("Brooder does not spawn an Egg into a full 1 Card Only side", () => {
  const state = setup("brooder");
  state.firstRevealPlayerId = "player-a";
  state.lanes[0]!.factor = "one_card_only";
  const brooder = handCard(state, "player-a", "brooder");
  const enemyCard = handCard(state, "player-b", "none");
  const resolved = resolveComplexTurn(state, {
    "player-a": [{ instance_id: brooder.instanceId, lane: "left", slot: 0 }],
    "player-b": [{ instance_id: enemyCard.instanceId, lane: "left", slot: 0 }],
  });

  assert.equal(resolved.board.some((card) => card.cardId === "egg" && !card.destroyed), false);
  assert.equal(resolved.board.filter((card) => card.ownerId === "player-b" && !card.destroyed).length, 1);
});

test("Complex Mode draws two cards at match start and two more every turn", () => {
  const state = setup();
  assert.equal(state.players[0].hand.length, 4); // Two-card opening hand plus two Turn 1 draws.
  assert.equal(state.players[0].drawPile.length, 12);
  assert.equal(state.players[1].hand.length, 4);
  assert.equal(state.turn, 1);
  const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  assert.equal(next.players[0].hand.length, 6);
  assert.equal(next.players[0].drawPile.length, 10);
  assert.equal(next.players[1].hand.length, 6);
  assert.equal(next.players[1].drawPile.length, 10);
});

test("Bountiful adds one card on top of the normal two-card turn draw", () => {
  const state = setup();
  state.lanes[0].factor = "bountiful";
  state.firstRevealPlayerId = "player-a";
  const card = handCard(state, "player-a", "sprayer");
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: card.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(next.players[0].hand.length, 3);
});

test("match start reveals a random Unstable Ground trigger turn", () => {
  let state: ReturnType<typeof createComplexState> | null = null;
  for (let seed = 1; seed <= 256 && !state; seed += 1) {
    const candidate = createComplexState("player-a", "player-b", deck("a", "sprayer"), deck("b", "protector"), seed);
    if (candidate.lanes.some((lane) => lane.factor === "unstable_ground")) state = candidate;
  }
  assert.ok(state);
  const lane = state.lanes.find((item) => item.factor === "unstable_ground")!;
  assert.ok(Number.isInteger(lane.unstableGroundTurn));
  assert.ok(lane.unstableGroundTurn! >= 1 && lane.unstableGroundTurn! <= state.turnLimit);
  assert.equal(projectComplexState(state, "player-a").lanes.find((item) => item.id === lane.id)?.unstableGroundTurn, lane.unstableGroundTurn);
});

test("a match has at most one rarity-restricted lane, including after Eco Builder", () => {
  const rarityFactors = new Set([
    "common_only", "uncommon_zone", "rare_realm", "epic_citadel", "legendary_spire", "mythic_sanctuary",
  ]);
  let sawZero = false;
  let sawOne = false;
  for (let seed = 1; seed <= 256; seed += 1) {
    const state = createComplexState("player-a", "player-b", deck("a", "sprayer"), deck("b", "protector"), seed);
    const count = state.lanes.filter((lane) => rarityFactors.has(lane.factor)).length;
    assert.ok(count <= 1, `seed ${seed} produced ${count} rarity-restricted lanes`);
    assert.equal(new Set(state.lanes.map((lane) => lane.factor)).size, 3);
    if (count === 0) sawZero = true;
    if (count === 1) sawOne = true;
  }
  assert.equal(sawZero, true);
  assert.equal(sawOne, true);

  const state = setup("eco_builder", "protector");
  useQuietLanes(state);
  state.lanes[1].factor = "common_only";
  state.firstRevealPlayerId = "player-a";
  const builder = handCard(state, "player-a", "eco_builder");
  state.players[1].hand = [];
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: builder.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(next.lanes.filter((lane) => rarityFactors.has(lane.factor)).length, 1);
});

test("Unstable Ground moves cards only after its selected turn", () => {
  const state = setup();
  const lane = state.lanes[0];
  lane.factor = "unstable_ground";
  lane.unstableGroundTurn = 2;
  const card = boardCard(state, "player-a", "protector", "left", 0);
  state.players.forEach((player) => { player.hand = []; });

  const afterTurnOne = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  assert.equal(afterTurnOne.board.find((item) => item.instanceId === card.instanceId)?.lane, "left");

  const afterTurnTwo = resolveComplexTurn(afterTurnOne, { "player-a": [], "player-b": [] });
  const movedCard = afterTurnTwo.board.find((item) => item.instanceId === card.instanceId)!;
  assert.notEqual(movedCard.lane, "left");
  assert.ok(afterTurnTwo.events.some((event) => /Unstable Ground moved 1 card/.test(event)));

  const lateDefinition = afterTurnTwo.players[0].deck.find((candidate) =>
    !afterTurnTwo.board.some((played) => played.instanceId === candidate.instanceId))!;
  const lateCard = {
    ...lateDefinition,
    instanceId: `${lateDefinition.instanceId}:late-test`,
    abilityId: "protector",
    lane: "left" as const,
    slot: 0,
    revealed: true,
    revealedTurn: afterTurnTwo.turn,
    abilityTriggered: true,
    abilityActive: true,
  };
  afterTurnTwo.board.push(lateCard);
  const afterTurnThree = resolveComplexTurn(afterTurnTwo, { "player-a": [], "player-b": [] });
  assert.equal(afterTurnThree.board.find((item) => item.instanceId === lateCard.instanceId)?.lane, "left");
});

test("Random Power rerolls a played card using a random one-to-five D4s", () => {
  const state = setup();
  state.lanes[0].factor = "random_power";
  state.firstRevealPlayerId = "player-a";
  state.rngSeed = 1;
  const card = handCard(state, "player-a", "protector");
  card.category = "Fusion";
  card.fusionBonus = 4;
  card.basePower = card.powerRolls!.reduce((sum, roll) => sum + roll, 0) + card.fusionBonus;
  card.currentPower = card.basePower;
  const originalPower = card.basePower;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: card.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const played = next.board.find((item) => item.instanceId === card.instanceId)!;
  assert.equal(played.powerRolls?.length, 4);
  assert.equal(played.basePower, played.powerRolls?.reduce((sum, roll) => sum + roll, 0)! + 4);
  assert.equal(played.currentPower, played.basePower);
  assert.notEqual(played.currentPower, originalPower);
  assert.ok(next.events.some((event) => event.includes("Power rerolled to 4D4")));
});

test("opening reveal keeps every D4 face, power total, and coin-toss chooser private to each player", () => {
  const state = createComplexState("player-a", "player-b", deck("a", "sprayer"), deck("b", "protector"), 54321);
  assert.ok(["player-a", "player-b"].includes(state.revealOrderChooserId ?? ""));
  assert.equal(state.firstRevealPlayerId, state.revealOrderChooserId);
  for (const player of state.players) {
    assert.equal(player.deck.length, 16);
    for (const card of player.deck) {
      assert.ok(card.powerRolls?.length);
      assert.ok(card.powerRolls.every((roll) => roll >= 1 && roll <= 4));
      assert.equal(card.powerRolls.reduce((sum, roll) => sum + roll, 0), card.basePower);
    }
  }
  const ownReveal = projectComplexState(state, "player-a", true);
  assert.equal(ownReveal.self.match_deck?.length, 16);
  assert.equal("match_deck" in ownReveal.opponent, false);
  assert.equal("match_deck" in projectComplexState(state, "player-a").self, false);
});

test("turn action count gives two actions on Turn 1, one on Turns 2–3, then keeps its cadence", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((turn) => actionsAvailable(turn)), [2, 1, 1, 2, 1, 2, 3]);
  assert.equal(actionsAvailable(3, true), 2);
});

test("Heavy Burden only adds an action cost on turns with at least two actions", () => {
  const state = setup("sprayer", "protector");
  state.ruleset = "roguelite";
  state.roguelite = {
    level: 1,
    boss: false,
    opponentName: "Test Bot",
    playerUserId: "player-a",
    playerRelics: [],
    cursedRelics: [{
      id: "heavy_burden",
      name: "Heavy Burden",
      description: "Your first card played on turns with at least 2 play actions costs one additional play action.",
    }],
  };
  useQuietLanes(state);
  const player = state.players[0]!;
  const cards = player.deck.slice(0, 2);
  cards.forEach((card) => { card.abilityId = "none"; });
  player.hand = cards.map((card) => card.instanceId);
  state.players[1]!.hand = [];

  const oneCardPlan: ComplexPlanPlay[] = [
    { instance_id: cards[0]!.instanceId, lane: "left", slot: 0 },
  ];
  state.turn = 2;
  assert.deepEqual(validateComplexPlan(state, player.userId, oneCardPlan), []);
  const oneActionTurn = resolveComplexTurn(state, { "player-a": oneCardPlan, "player-b": [] });
  assert.ok(oneActionTurn.board.some((card) => card.instanceId === cards[0]!.instanceId));

  state.turn = 4;
  const twoCardPlan: ComplexPlanPlay[] = [
    ...oneCardPlan,
    { instance_id: cards[1]!.instanceId, lane: "middle", slot: 0 },
  ];
  assert.deepEqual(validateComplexPlan(state, player.userId, oneCardPlan), []);
  assert.match(validateComplexPlan(state, player.userId, twoCardPlan).join(" "), /2 play action\(s\)/i);
});

test("the opening action counts are enforced when validating card placements", () => {
  for (const turn of [1, 2, 3]) {
    const state = setup();
    useQuietLanes(state);
    state.turn = turn;
    const player = state.players[0];
    const cards = player.deck.slice(0, 2);
    cards.forEach((card) => { card.abilityId = "none"; });
    player.hand = cards.map((card) => card.instanceId);
    state.players[1].hand = [];
    const plan: ComplexPlanPlay[] = [
      { instance_id: cards[0]!.instanceId, lane: "left", slot: 0 },
      { instance_id: cards[1]!.instanceId, lane: "middle", slot: 0 },
    ];

    if (turn === 1) assert.deepEqual(validateComplexPlan(state, player.userId, plan), []);
    else assert.match(validateComplexPlan(state, player.userId, plan).join(" "), /1 play action/i);
  }
});

test("Commander grants its extra action regardless of play order", () => {
  const state = setup("commander");
  state.turn = 5;
  const player = state.players[0];
  const commander = player.deck.find((card) => card.abilityId === "commander")!;
  const regular = player.deck.find((card) => card.abilityId === "protector")!;
  player.hand = [regular.instanceId, commander.instanceId];

  const regularFirstPlan: ComplexPlanPlay[] = [
    { instance_id: regular.instanceId, lane: "left", slot: 0 },
    { instance_id: commander.instanceId, lane: "middle", slot: 0 },
  ];
  assert.deepEqual(validateComplexPlan(state, player.userId, regularFirstPlan), []);
  assert.deepEqual(validateComplexPlan(state, player.userId, [
    { instance_id: commander.instanceId, lane: "middle", slot: 0 },
    { instance_id: regular.instanceId, lane: "left", slot: 0 },
  ]), []);
  const next = resolveComplexTurn(state, {
    [player.userId]: regularFirstPlan,
    [state.players[1].userId]: [],
  });
  assert.equal(next.turn, 6);
});

test("Mythical Commander grants two free card plays next turn", () => {
  const state = setup("commander");
  useQuietLanes(state);
  state.turn = 5;
  const player = state.players[0];
  const commander = player.deck.find((card) => card.abilityId === "commander")!;
  commander.rarity = "mythical";
  const otherCards = player.deck.filter((card) => card !== commander).slice(0, 5);
  otherCards.forEach((card) => { card.abilityId = "none"; });
  player.hand = [commander.instanceId, ...otherCards.map((card) => card.instanceId)];

  const twoCardPlan: ComplexPlanPlay[] = [
    { instance_id: commander.instanceId, lane: "left", slot: 0 },
    { instance_id: otherCards[0]!.instanceId, lane: "middle", slot: 0 },
  ];
  assert.match(validateComplexPlan(state, player.userId, twoCardPlan).join(" "), /1 play action/i);

  const next = resolveComplexTurn(state, {
    [player.userId]: [{ instance_id: commander.instanceId, lane: "left", slot: 0 }],
    [state.players[1].userId]: [],
  });
  assert.equal(next.turn, 6);
  assert.equal(next.freeCardPlaysByPlayer?.[player.userId]?.[6], 2);
  assert.equal(projectComplexState(next, player.userId).free_card_plays, 2);

  const nextPlayer = next.players[0];
  nextPlayer.hand = otherCards.map((card) => card.instanceId);
  next.lanes[0].factor = "heavyweight_lane";
  const fourCardPlan: ComplexPlanPlay[] = [
    { instance_id: otherCards[0]!.instanceId, lane: "left", slot: 1 },
    { instance_id: otherCards[1]!.instanceId, lane: "left", slot: 2 },
    { instance_id: otherCards[2]!.instanceId, lane: "middle", slot: 0 },
    { instance_id: otherCards[3]!.instanceId, lane: "right", slot: 0 },
  ];
  assert.deepEqual(validateComplexPlan(next, player.userId, fourCardPlan), []);
  assert.match(validateComplexPlan(next, player.userId, [
    ...fourCardPlan,
    { instance_id: otherCards[4]!.instanceId, lane: "middle", slot: 1 },
  ]).join(" "), /2 play action/i);
});

test("Only 5 Turns takes precedence over Turn 7", () => {
  assert.deepEqual(resolveComplexTurnLimit(["only_five_turns", "turn_seven"]), {
    turnLimit: 5,
    conflict: true,
  });
  assert.equal(resolveComplexTurnLimit(["turn_seven"]).turnLimit, 7);
});

test("Splitter randomly redistributes lane Power at the end of Turn 5 only", () => {
  const state = setup("sprayer", "protector", 1);
  state.lanes[0].factor = "equalizer";
  state.turn = 5;
  const cards = [
    boardCard(state, "player-a", "none", "left", 0, 20),
    boardCard(state, "player-b", "none", "left", 0, 1),
    boardCard(state, "player-a", "none", "left", 1, 2),
  ];
  const before = cards.map((card) => card.currentPower);
  const totalPower = before.reduce((sum, power) => sum + power, 0);
  const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const resolved = cards.map((card) => next.board.find((item) => item.instanceId === card.instanceId)!);

  assert.equal(resolved.reduce((sum, card) => sum + card.currentPower, 0), totalPower);
  assert.notDeepEqual(resolved.map((card) => card.currentPower), before);
  assert.ok(resolved.some((card) => card.powerChanges?.some((change) => change.sourceId === "equalizer")));
  assert.ok(next.events.some((event) => event.includes("Splitter randomly redistributed")));

  const beforeTurnFive = setup();
  beforeTurnFive.lanes[0].factor = "equalizer";
  beforeTurnFive.turn = 4;
  const untouched = boardCard(beforeTurnFive, "player-a", "none", "left", 0, 20);
  const beforeTurnFiveResult = resolveComplexTurn(beforeTurnFive, { "player-a": [], "player-b": [] });
  assert.equal(beforeTurnFiveResult.board.find((card) => card.instanceId === untouched.instanceId)!.currentPower, 20);

  const protectedState = setup("sprayer", "protector", 2);
  protectedState.lanes[0].factor = "equalizer";
  protectedState.turn = 5;
  const mutableCards = [
    boardCard(protectedState, "player-a", "none", "left", 0, 7),
    boardCard(protectedState, "player-b", "none", "left", 0, 1),
  ];
  const frozen = boardCard(protectedState, "player-a", "none", "left", 1, 10);
  frozen.status = "frozen";
  const immune = boardCard(protectedState, "player-b", "none", "left", 1, 5);
  immune.immune = true;
  const protectedResult = resolveComplexTurn(protectedState, { "player-a": [], "player-b": [] });
  const protectedCards = protectedResult.board;
  assert.equal(protectedCards.find((card) => card.instanceId === frozen.instanceId)!.currentPower, 10);
  assert.equal(protectedCards.find((card) => card.instanceId === immune.instanceId)!.currentPower, 5);
  assert.equal(mutableCards.reduce((sum, card) =>
    sum + protectedCards.find((item) => item.instanceId === card.instanceId)!.currentPower, 0), 8);
});

test("turn plans must use cards in hand and distinct available slots", () => {
  const state = setup();
  const own = state.players[0];
  const card = own.deck.find((item) => item.instanceId === own.hand[0])!;
  assert.deepEqual(validateComplexPlan(state, own.userId, [{ instance_id: card.instanceId, lane: "left", slot: 0 }]), []);
  assert.match(validateComplexPlan(state, own.userId, [{ instance_id: "not-in-hand", lane: "left", slot: 0 }])[0], /hand/);
  assert.match(validateComplexPlan(state, own.userId, [
    { instance_id: card.instanceId, lane: "left", slot: 0 },
    { instance_id: card.instanceId, lane: "middle", slot: 0 },
  ])[0], /different card/);
});

test("simultaneous plans resolve in reveal order and apply lane abilities", () => {
  const state = setup();
  const playerA = state.players[0], playerB = state.players[1];
  const sprayer = playerA.deck.find((card) => card.abilityId === "sprayer")!;
  const protector = playerB.deck.find((card) => card.abilityId === "protector")!;
  playerA.hand = [sprayer.instanceId];
  playerB.hand = [protector.instanceId];
  const before = protector.currentPower;
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [{ instance_id: protector.instanceId, lane: "left", slot: 0 }],
  });
  const played = next.board.find((card) => card.instanceId === protector.instanceId)!;
  const sprayerChange = played.powerChanges?.find((change) => change.sourceId === "sprayer")?.amount;
  assert(sprayerChange === -1 || sprayerChange === -2);
  assert.equal(played.currentPower, before + sprayerChange + 1); // The lane adds +1 at turn end.
  assert.equal(next.turn, 2);
});

test("Sprayer randomly reduces each revealed enemy card by 1 to 2 Power", () => {
  const observedChanges = new Set<number>();
  for (let seed = 1; seed <= 60; seed += 1) {
    const state = setup("sprayer", "protector", seed);
    const target = handCard(state, "player-b", "protector");
    const sprayer = handCard(state, "player-a", "sprayer");
    const next = resolveComplexTurn(state, {
      "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
      "player-b": [{ instance_id: target.instanceId, lane: "left", slot: 0 }],
    });
    const resolvedTarget = next.board.find((card) => card.instanceId === target.instanceId)!;
    const sprayerChange = resolvedTarget.powerChanges
      ?.filter((change) => change.sourceId === "sprayer")
      .reduce((sum, change) => sum + change.amount, 0);
    assert(sprayerChange === -1 || sprayerChange === -2);
    observedChanges.add(sprayerChange);
  }
  assert.deepEqual([...observedChanges].sort((a, b) => a - b), [-2, -1]);
});

test("Opportunist randomly gains 1 or 2 Power for each enemy card played in its lane", () => {
  const observedChanges = new Set<number>();
  for (let seed = 1; seed <= 60; seed += 1) {
    const state = setup("opportunist", "protector", seed);
    const opportunist = boardCard(state, "player-a", "opportunist", "left", 0);
    const playedEnemy = handCard(state, "player-b", "protector");
    const next = resolveComplexTurn(state, {
      "player-a": [],
      "player-b": [{ instance_id: playedEnemy.instanceId, lane: "left", slot: 0 }],
    });
    const resolvedOpportunist = next.board.find((card) => card.instanceId === opportunist.instanceId)!;
    const opportunistGain = resolvedOpportunist.powerChanges
      ?.filter((change) => change.sourceId === "opportunist")
      .reduce((sum, change) => sum + change.amount, 0);
    assert(opportunistGain === 1 || opportunistGain === 2);
    observedChanges.add(opportunistGain);
  }
  assert.deepEqual([...observedChanges].sort(), [1, 2]);
});

test("unrevealed opponent cards are masked from the player's view", () => {
  const state = setup("batesian_mimicry", "protector");
  const own = state.players[0], rival = state.players[1];
  const hidden = own.deck.find((card) => card.abilityId === "batesian_mimicry")!;
  const revealed = rival.deck.find((card) => card.abilityId === "protector")!;
  own.hand = [hidden.instanceId];
  rival.hand = [revealed.instanceId];
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: hidden.instanceId, lane: "left", slot: 0 }],
    "player-b": [{ instance_id: revealed.instanceId, lane: "left", slot: 0 }],
  });
  const view = projectComplexState(next, "player-b");
  const opponentCard = view.board.find((card) => card.ownerId === "player-a")!;
  assert.equal(opponentCard.name, "Hidden");
  assert.equal(opponentCard.abilityId, "hidden");
  assert.equal(opponentCard.cardId, "hidden");
});

test("an unrevealed Mirage card does not expose its disguise name", () => {
  const state = setup("mirage", "protector");
  const hidden = boardCard(state, "player-b", "mirage", "left", 0, 5);
  hidden.revealed = false;
  hidden.status = "mirage";
  hidden.disguise = {
    cardId: "goulds-long-eared-bat",
    name: "Gould's Long-eared Bat",
    rarity: "common",
    elements: ["Earth"],
  };

  const projected = projectComplexState(state, "player-a");
  const opponentCard = projected.board.find((card) => card.instanceId === hidden.instanceId)!;

  assert.equal(opponentCard.name, "Hidden");
  assert.equal(opponentCard.abilityId, "hidden");
  assert.equal(JSON.stringify(projected).includes("Gould's Long-eared Bat"), false);
});

test("opponent cards hidden at match end stay concealed on the final board and in inspection", () => {
  const state = setup();
  const hidden = state.players[1].deck[0];
  hidden.name = "Siberian Cat";
  hidden.cardId = "siberian-cat";
  hidden.abilityId = "none";
  hidden.lane = "left";
  hidden.slot = 0;
  hidden.revealed = false;
  hidden.abilityTriggered = false;
  hidden.abilityActive = true;
  state.board = [hidden];
  state.turn = state.turnLimit;
  state.players.forEach((player) => {
    player.hand = [];
    player.drawPile = [];
  });
  state.events.push("Siberian Cat remains unseen.");

  const completed = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const projected = projectComplexState(completed, "player-a");
  const opponentCard = projected.board.find((card) => card.ownerId === "player-b")!;
  assert.equal(opponentCard.name, "Hidden");
  assert.equal(opponentCard.cardId, "hidden");
  assert.equal(opponentCard.abilityId, "hidden");
  assert.deepEqual(opponentCard.elements, []);
  assert.equal(opponentCard.currentPower, 0);
  assert.equal(completed.board[0]?.revealed, true, "final effects still resolve with the card revealed internally");
  assert.equal(completed.board[0]?.concealedAfterMatch, true);
  assert.ok(!JSON.stringify(projected).includes("Siberian Cat"));
  assert.equal(projectComplexState(completed, "player-b").board[0]?.name, "Siberian Cat");
});

test("Protector shields same-turn planned cards before destructive reveals", () => {
  const state = setup("crusher", "protector");
  state.firstRevealPlayerId = "player-a";
  const playerA = state.players[0], playerB = state.players[1];
  const crusher = playerA.deck.find((card) => card.abilityId === "crusher")!;
  const protector = playerB.deck.find((card) => card.abilityId === "protector")!;
  playerA.hand = [crusher.instanceId];
  playerB.hand = [protector.instanceId];
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: crusher.instanceId, lane: "left", slot: 0 }],
    "player-b": [{ instance_id: protector.instanceId, lane: "left", slot: 0 }],
  });
  assert.equal(next.destroyed.length, 0);
  assert.equal(next.board.find((card) => card.instanceId === protector.instanceId)?.protected, true);
});

test("Torpor converts negative Power into a same-magnitude gain", () => {
  const state = setup("torpor", "blast");
  useQuietLanes(state);
  const torpor = boardCard(state, "player-a", "torpor", "left", 0, 8);
  const blast = handCard(state, "player-b", "blast");
  state.firstRevealPlayerId = "player-b";
  const before = torpor.currentPower;

  const next = resolveComplexTurn(state, {
    "player-a": [],
    "player-b": [{ instance_id: blast.instanceId, lane: "left", slot: 0 }],
  });

  const gained = next.board.find((item) => item.instanceId === torpor.instanceId)!.currentPower - before;
  assert.ok(gained >= 2 && gained <= 5, `expected a 2–5 Power gain, got ${gained}`);
});

test("Autotomy stacks further negative Power on its existing enemy-side token", () => {
  const state = setup("sprayer", "autotomy");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const autotomy = boardCard(state, "player-b", "autotomy", "left", 0, 9);
  const firstSprayer = handCard(state, "player-a", "sprayer");
  state.players[1]!.hand = [];
  const firstHit = resolveComplexTurn(state, {
    "player-a": [{ instance_id: firstSprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const token = firstHit.board.find((card) => card.autotomySourceInstanceId === autotomy.instanceId)!;
  const tokenPowerAfterFirstHit = token.currentPower;
  const cardPowerAfterFirstHit = firstHit.board.find((card) => card.instanceId === autotomy.instanceId)!.currentPower;

  const secondSprayer = handCard(firstHit, "player-a", "sprayer");
  firstHit.firstRevealPlayerId = "player-a";
  firstHit.players[1]!.hand = [];
  const secondHit = resolveComplexTurn(firstHit, {
    "player-a": [{ instance_id: secondSprayer.instanceId, lane: "left", slot: 2 }],
    "player-b": [],
  });

  const tokens = secondHit.board.filter((card) =>
    card.autotomySourceInstanceId === autotomy.instanceId && !card.destroyed && !card.autotomyMoved,
  );
  assert.equal(tokens.length, 1);
  assert.ok(tokens[0]!.currentPower < tokenPowerAfterFirstHit);
  assert.equal(secondHit.board.find((card) => card.instanceId === autotomy.instanceId)!.currentPower, cardPowerAfterFirstHit);
});

test("multiple Autotomy cards on one side share one token that keeps the first card's art", () => {
  const state = setup("sprayer", "autotomy");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const firstAutotomy = boardCard(state, "player-b", "autotomy", "left", 0, 9);
  const firstAppearance = { image_path: "shared:animals/first-autotomy.webp" };
  (firstAutotomy as typeof firstAutotomy & { appearance?: Record<string, unknown> }).appearance = firstAppearance;
  const secondAutotomy = boardCard(state, "player-b", "autotomy", "middle", 0, 8);
  (secondAutotomy as typeof secondAutotomy & { appearance?: Record<string, unknown> }).appearance = { image_path: "shared:animals/second-autotomy.webp" };

  const firstSprayer = handCard(state, "player-a", "sprayer");
  state.players[1]!.hand = [];
  const firstHit = resolveComplexTurn(state, {
    "player-a": [{ instance_id: firstSprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const firstToken = firstHit.board.find((card) => card.cardId === "autotomy-token")!;
  const firstTokenAppearance = (firstToken as typeof firstToken & { appearance?: Record<string, unknown> }).appearance;
  const firstTokenPower = firstToken.currentPower;
  assert.deepEqual(firstTokenAppearance, firstAppearance);

  const secondSprayer = handCard(firstHit, "player-a", "sprayer");
  firstHit.firstRevealPlayerId = "player-a";
  firstHit.players[1]!.hand = [];
  const secondHit = resolveComplexTurn(firstHit, {
    "player-a": [{ instance_id: secondSprayer.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });

  const tokens = secondHit.board.filter((card) =>
    card.cardId === "autotomy-token" && card.ownerId === "player-a" && !card.destroyed && !card.autotomyMoved,
  );
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0]!.instanceId, firstToken.instanceId);
  assert.equal(tokens[0]!.autotomySourceInstanceId, firstAutotomy.instanceId);
  assert.ok(tokens[0]!.currentPower < firstTokenPower);
  assert.deepEqual((tokens[0] as typeof tokens[number] & { appearance?: Record<string, unknown> }).appearance, firstAppearance);
  assert.equal(secondHit.board.find((card) => card.instanceId === secondAutotomy.instanceId)!.currentPower, secondAutotomy.currentPower);
});

test("Autotomy collapses legacy duplicate tokens before a turn resolves", () => {
  const state = setup("sprayer", "autotomy");
  useQuietLanes(state);
  const source = boardCard(state, "player-b", "autotomy", "left", 0, 9);
  const firstToken = {
    ...source,
    instanceId: "legacy-autotomy-token-1",
    cardId: "autotomy-token",
    name: "Autotomy Token",
    abilityId: "none",
    basePower: 0,
    currentPower: -4,
    ownerId: "player-a",
    slot: 0,
    autotomySourceInstanceId: source.instanceId,
    autotomyOriginLane: "left" as const,
    autotomyOriginSlot: 0,
    autotomyMoved: false,
  };
  const duplicateToken = {
    ...firstToken,
    instanceId: "legacy-autotomy-token-2",
    currentPower: -3,
    slot: 1,
    autotomyOriginSlot: 1,
  };
  state.board.push(firstToken, duplicateToken);

  const resolved = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const tokens = resolved.board.filter((card) => card.cardId === "autotomy-token" && !card.destroyed && !card.autotomyMoved);
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0]!.instanceId, firstToken.instanceId);
  assert.equal(tokens[0]!.currentPower, -7);
});

test("Autotomy creates a replacement enemy-side token after its token moves or is destroyed", () => {
  const makeFirstToken = () => {
    const state = setup("sprayer", "autotomy");
    useQuietLanes(state);
    state.firstRevealPlayerId = "player-a";
    const autotomy = boardCard(state, "player-b", "autotomy", "left", 0, 9);
    const sprayer = handCard(state, "player-a", "sprayer");
    state.players[1]!.hand = [];
    const afterHit = resolveComplexTurn(state, {
      "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
      "player-b": [],
    });
    const token = afterHit.board.find((card) => card.autotomySourceInstanceId === autotomy.instanceId)!;
    return { state: afterHit, autotomy, token };
  };

  const moved = makeFirstToken();
  const venomous = boardCard(moved.state, "player-a", "venomous", "middle", 0, 5);
  venomous.venomTargetId = moved.autotomy.instanceId;
  moved.state.players.forEach((player) => { player.hand = []; player.drawPile = []; });
  const shover = handCard(moved.state, "player-b", "shove");
  moved.state.firstRevealPlayerId = "player-b";
  const afterMove = resolveComplexTurn(moved.state, {
    "player-a": [],
    "player-b": [{ instance_id: shover.instanceId, lane: "left", slot: 1 }],
  });
  const movedReplacement = afterMove.board.find((card) =>
    card.autotomySourceInstanceId === moved.autotomy.instanceId
    && card.lane === "middle" && !card.destroyed && !card.autotomyMoved,
  );
  assert.ok(movedReplacement);
  assert.equal(afterMove.board.find((card) => card.instanceId === moved.token.instanceId)?.autotomyMoved, true);

  const destroyed = makeFirstToken();
  destroyed.token.destroyed = true;
  destroyed.token.destroyedTurn = destroyed.state.turn;
  const secondSprayer = handCard(destroyed.state, "player-a", "sprayer");
  destroyed.state.players[1]!.hand = [];
  destroyed.state.firstRevealPlayerId = "player-a";
  const afterDestruction = resolveComplexTurn(destroyed.state, {
    "player-a": [{ instance_id: secondSprayer.instanceId, lane: "left", slot: 2 }],
    "player-b": [],
  });
  const destroyedReplacement = afterDestruction.board.find((card) =>
    card.autotomySourceInstanceId === destroyed.autotomy.instanceId
    && !card.destroyed && !card.autotomyMoved,
  );
  assert.ok(destroyedReplacement);
  assert.notEqual(destroyedReplacement.instanceId, destroyed.token.instanceId);

  const full = makeFirstToken();
  full.token.destroyed = true;
  full.token.destroyedTurn = full.state.turn;
  boardCard(full.state, "player-a", "none", "left", 1, 3);
  boardCard(full.state, "player-a", "none", "left", 3, 3);
  const noSlotSprayer = handCard(full.state, "player-a", "sprayer");
  const startingPower = full.state.board.find((card) => card.instanceId === full.autotomy.instanceId)!.currentPower;
  full.state.players[1]!.hand = [];
  full.state.firstRevealPlayerId = "player-a";
  const afterNoSlot = resolveComplexTurn(full.state, {
    "player-a": [{ instance_id: noSlotSprayer.instanceId, lane: "left", slot: 2 }],
    "player-b": [],
  });
  assert.ok(afterNoSlot.board.find((card) => card.instanceId === full.autotomy.instanceId)!.currentPower < startingPower);
  assert.equal(afterNoSlot.board.some((card) =>
    card.autotomySourceInstanceId === full.autotomy.instanceId && !card.destroyed,
  ), false);
});

test("Crusher destroys only an eligible enemy card with no more Power than itself", () => {
  const state = setup("crusher", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const weak = boardCard(state, "player-b", "none", "left", 0, 5);
  const strong = boardCard(state, "player-b", "none", "left", 1, 7);
  const crusher = handCard(state, "player-a", "crusher");
  crusher.basePower = 6;
  crusher.currentPower = 6;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: crusher.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });

  assert.equal(next.destroyed.some((item) => item.instanceId === weak.instanceId), true);
  assert.equal(next.destroyed.some((item) => item.instanceId === strong.instanceId), false);
  const opponentView = projectComplexState(next, "player-b");
  const crusherStep = opponentView.resolution_steps?.find((step) =>
    step.kind === "play" && step.actor_is_self === false,
  );
  assert.equal(crusherStep?.destroyed_self_card, true);
  assert.deepEqual(crusherStep?.destroyed_cards, [
    { lane: "left", slot: 0, side: "mine", animate: true },
  ]);
});

test("Forager gains only one or two Power at each turn end", () => {
  const gains = [];
  for (let seed = 0; seed < 12; seed += 1) {
    const state = setup("forager", "protector");
    useQuietLanes(state);
    const forager = boardCard(state, "player-a", "forager", "left", 0, 5);
    state.players.forEach((player) => { player.hand = []; player.drawPile = []; });
    state.rngSeed = seed;

    const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
    gains.push(next.board.find((item) => item.instanceId === forager.instanceId)!.currentPower - 5);
  }

  assert.deepEqual([...new Set(gains)].sort(), [1, 2]);
});

test("Farmer randomly gains two or loses one Power each turn in hand or on the field", () => {
  for (const zone of ["hand", "field"] as const) {
    const changes = new Set<number>();
    for (let seed = 0; seed < 32; seed += 1) {
      const state = setup("farmer", "protector");
      useQuietLanes(state);
      const farmer = zone === "hand"
        ? handCard(state, "player-a", "farmer")
        : boardCard(state, "player-a", "farmer", "left", 0, 5);
      const initialPower = farmer.currentPower;
      state.players.forEach((player) => {
        player.drawPile = [];
        if (zone === "field" || player.userId !== "player-a") player.hand = [];
      });
      state.rngSeed = seed;

      const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
      const updated = zone === "field"
        ? next.board.find((card) => card.instanceId === farmer.instanceId)!
        : next.players[0].deck.find((card) => card.instanceId === farmer.instanceId)!;
      changes.add(updated.currentPower - initialPower);
    }
    assert.deepEqual([...changes].sort((a, b) => a - b), [-1, 2], `Farmer should have both outcomes in ${zone}`);
  }
});

test("Allogenic grants its extra slot for a later same-turn play on its chosen side", () => {
  const state = setup("allogenic", "protector");
  useQuietLanes(state);
  state.turn = 4;
  state.firstRevealPlayerId = "player-a";
  const player = state.players[0];
  const allogenic = player.deck.find((card) => card.abilityId === "allogenic")!;
  const extraCard = player.deck.find((card) => card.instanceId !== allogenic.instanceId)!;
  extraCard.abilityId = "none";
  player.hand = [allogenic.instanceId, extraCard.instanceId];
  state.players[1].hand = [];

  const plan: ComplexPlanPlay[] = [
    { instance_id: allogenic.instanceId, lane: "left", slot: 0, choices: { side_user_id: "player-a" } },
    { instance_id: extraCard.instanceId, lane: "left", slot: 4 },
  ];
  assert.deepEqual(validateComplexPlan(state, "player-a", plan), []);
  assert.match(validateComplexPlan(state, "player-a", [plan[1], plan[0]]).join(" "), /slot is already occupied/i);

  const next = resolveComplexTurn(state, { "player-a": plan, "player-b": [] });
  assert.equal(next.lanes.find((lane) => lane.id === "left")?.slotsByPlayer["player-a"], 5);
  assert.equal(next.board.find((card) => card.instanceId === extraCard.instanceId)?.slot, 4);
});

test("Spike Trap reduces the next enemy card played in its lane", () => {
  const state = setup("spike_trap", "pack_leader");
  state.firstRevealPlayerId = "player-a";
  const playerA = state.players[0], playerB = state.players[1];
  const trap = playerA.deck.find((card) => card.abilityId === "spike_trap")!;
  const target = playerB.deck.find((card) => card.abilityId === "pack_leader")!;
  playerA.hand = [trap.instanceId];
  playerB.hand = [target.instanceId];
  const before = target.currentPower;
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: trap.instanceId, lane: "left", slot: 0 }],
    "player-b": [{ instance_id: target.instanceId, lane: "left", slot: 0 }],
  });
  assert.equal(next.board.find((card) => card.instanceId === target.instanceId)?.currentPower, before - 1);
});

test("Hoard doubles Power gained by allied cards in its lane", () => {
  const state = setup("hoard", "protector");
  const playerA = state.players[0];
  const hoard = playerA.deck.find((card) => card.abilityId === "hoard")!;
  playerA.hand = [hoard.instanceId];
  state.players[1].hand = [];
  const before = hoard.currentPower;
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: hoard.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const gained = next.board.find((card) => card.instanceId === hoard.instanceId)!;
  assert.equal(gained.currentPower, before + 2);
  assert.ok(gained.powerChanges?.some((change) =>
    change.sourceId === "per_turn_plus_one" && change.amount === 2 && change.hoardMultiplier === 2,
  ));
});

test("non-Mythic Hoard doubles Power losses to allied cards in its lane", () => {
  const state = setup("hoard", "sprayer");
  useQuietLanes(state);
  const hoard = boardCard(state, "player-a", "hoard", "left", 0, 10);
  const ally = boardCard(state, "player-a", "protector", "left", 1, 20);
  const sprayer = handCard(state, "player-b", "sprayer");
  state.players[0]!.hand = [];
  state.players[1]!.hand = [sprayer.instanceId];

  const after = resolveComplexTurn(state, {
    "player-a": [],
    "player-b": [{ instance_id: sprayer.instanceId, lane: "left", slot: 1 }],
  });
  const loss = after.board.find((card) => card.instanceId === ally.instanceId)?.powerChanges
    ?.find((change) => change.sourceId === "sprayer");

  assert.ok(hoard.rarity !== "mythical");
  assert.ok(loss !== undefined && loss.amount >= -6 && loss.amount <= -2 && loss.amount % 2 === 0);
  assert.equal(loss?.hoardMultiplier, 2);
});

test("Mythic Hoard doubles gains but leaves Power losses unchanged", () => {
  const state = setup("hoard", "sprayer");
  const hoard = boardCard(state, "player-a", "hoard", "left", 0, 10);
  hoard.rarity = "mythical";
  const ally = boardCard(state, "player-a", "protector", "left", 1, 20);
  const sprayer = handCard(state, "player-b", "sprayer");
  state.players[0]!.hand = [];
  state.players[1]!.hand = [sprayer.instanceId];

  const after = resolveComplexTurn(state, {
    "player-a": [],
    "player-b": [{ instance_id: sprayer.instanceId, lane: "left", slot: 1 }],
  });
  const loss = after.board.find((card) => card.instanceId === ally.instanceId)?.powerChanges
    ?.find((change) => change.sourceId === "sprayer");
  const turnGain = after.board.find((card) => card.instanceId === hoard.instanceId)?.powerChanges
    ?.find((change) => change.sourceId === "per_turn_plus_one");

  assert.ok(loss !== undefined && loss.amount >= -3 && loss.amount <= -1);
  assert.equal(loss?.hoardMultiplier, undefined);
  assert.equal(turnGain?.amount, 2);
  assert.equal(turnGain?.hoardMultiplier, 2);
});

test("Hoard multiplier history remains visible after a card leaves its lane", () => {
  const state = setup("hoard", "protector");
  useQuietLanes(state, "per_turn_plus_one");
  boardCard(state, "player-a", "hoard", "left", 0, 10);
  const ally = boardCard(state, "player-a", "protector", "left", 1, 8);
  state.players[0]!.hand = [];
  state.players[1]!.hand = [];

  const firstTurn = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const afterGain = firstTurn.board.find((card) => card.instanceId === ally.instanceId)!;
  const gain = afterGain.powerChanges?.find((change) => change.sourceId === "per_turn_plus_one");
  assert.equal(gain?.amount, 2);
  assert.equal(gain?.hoardMultiplier, 2);

  afterGain.abilityId = "pronking";
  const afterMove = resolveComplexTurn(firstTurn, {
    "player-a": [{ action: "move", instance_id: ally.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });
  const moved = afterMove.board.find((card) => card.instanceId === ally.instanceId)!;
  assert.equal(moved.lane, "middle");
  assert.ok(moved.powerChanges?.some((change) =>
    change.sourceId === "per_turn_plus_one" && change.amount === 2 && change.hoardMultiplier === 2,
  ));
  const projected = projectComplexState(afterMove, "player-a").board
    .find((card) => card.instanceId === ally.instanceId)!;
  assert.ok(projected.powerChanges?.some((change) =>
    change.sourceId === "per_turn_plus_one" && change.amount === 2 && change.hoardMultiplier === 2,
  ));
});

test("non-Mythic Consumer keeps gaining destroyed friendly Base Power", () => {
  const state = setup("protector", "protector");
  useQuietLanes(state);
  const consumer = handCard(state, "player-a", "consumer");
  const friendly = state.players[0]!.deck.find((card) => card.instanceId !== consumer.instanceId)!;
  const enemyCard = state.players[1]!.deck[0]!;
  state.destroyed.push(
    { ...friendly, basePower: 4, currentPower: 9, destroyed: true },
    { ...enemyCard, basePower: 7, currentPower: 12, destroyed: true },
  );
  state.players[1]!.hand = [];

  const after = resolveComplexTurn(state, {
    "player-a": [{ instance_id: consumer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const gain = after.board.find((card) => card.instanceId === consumer.instanceId)?.powerChanges
    ?.find((change) => change.sourceId === "consumer")?.amount;

  assert.equal(gain, 4);
});

test("Mythic Consumer gains the Current Power of every destroyed card", () => {
  const state = setup("protector", "protector");
  useQuietLanes(state);
  const consumer = handCard(state, "player-a", "consumer");
  consumer.rarity = "mythical";
  const friendly = state.players[0]!.deck.find((card) => card.instanceId !== consumer.instanceId)!;
  const enemyCard = state.players[1]!.deck[0]!;
  state.destroyed.push(
    { ...friendly, basePower: 4, currentPower: 9, destroyed: true },
    { ...enemyCard, basePower: 7, currentPower: 12, destroyed: true },
  );
  state.players[1]!.hand = [];

  const after = resolveComplexTurn(state, {
    "player-a": [{ instance_id: consumer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const gain = after.board.find((card) => card.instanceId === consumer.instanceId)?.powerChanges
    ?.find((change) => change.sourceId === "consumer")?.amount;

  assert.equal(gain, 21);
});

test("Mirage hides its identity and ability from the opponent until damaged", () => {
  const state = setup("mirage", "protector");
  state.lanes.forEach((lane) => { lane.factor = "free_eden"; });
  const playerA = state.players[0], playerB = state.players[1];
  const mirage = playerA.deck.find((card) => card.abilityId === "mirage")!;
  const protector = playerB.deck.find((card) => card.abilityId === "protector")!;
  playerA.hand = [mirage.instanceId];
  playerB.hand = [protector.instanceId];
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: mirage.instanceId, lane: "left", slot: 0 }],
    "player-b": [{ instance_id: protector.instanceId, lane: "middle", slot: 0 }],
  });
  const opponentView = projectComplexState(next, "player-b");
  const disguised = opponentView.board.find((card) => card.ownerId === playerA.userId)!;
  assert.equal(disguised.abilityId, "hidden");
  assert.notEqual(disguised.name, mirage.name);
  assert.equal(next.board.find((card) => card.instanceId === mirage.instanceId)?.currentPower, mirage.basePower);
});

test("Mirage copies the Power of the last card played by its owner", () => {
  const state = setup("mirage", "protector");
  state.lanes.forEach((lane) => { lane.factor = "free_eden"; });
  const playerA = state.players[0];
  const priorCard = playerA.deck.find((card) => card.abilityId !== "mirage")!;
  priorCard.abilityId = "none";
  priorCard.basePower = 18;
  priorCard.currentPower = 18;
  playerA.hand = [priorCard.instanceId];
  state.players[1].hand = [];

  const afterFirstPlay = resolveComplexTurn(state, {
    "player-a": [{ instance_id: priorCard.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterFirstPlay.lastPlayedInstanceByPlayer?.["player-a"], priorCard.instanceId);

  const mirage = afterFirstPlay.players[0].deck.find((card) => card.abilityId === "mirage")!;
  const originalPower = mirage.basePower;
  afterFirstPlay.players[0].hand = [mirage.instanceId];
  const afterMirage = resolveComplexTurn(afterFirstPlay, {
    "player-a": [{ instance_id: mirage.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });

  const playedMirage = afterMirage.board.find((card) => card.instanceId === mirage.instanceId)!;
  assert.equal(playedMirage.currentPower, 18);
  assert.equal(playedMirage.basePower, originalPower);
  assert.equal(playedMirage.miragePowerCopied, true);
});

test("damage reveals a disguised Mirage identity", () => {
  const state = setup("mirage", "sprayer");
  state.firstRevealPlayerId = "player-a";
  state.lanes.forEach((lane) => { lane.factor = "free_eden"; });
  const playerA = state.players[0], playerB = state.players[1];
  const mirage = playerA.deck.find((card) => card.abilityId === "mirage")!;
  const sprayer = playerB.deck.find((card) => card.abilityId === "sprayer")!;
  const priorCard = playerA.deck.find((card) => card.instanceId !== mirage.instanceId)!;
  priorCard.abilityId = "none";
  priorCard.basePower = 20;
  priorCard.currentPower = 20;
  priorCard.lane = "right";
  priorCard.slot = 0;
  priorCard.revealed = true;
  state.board.push(priorCard);
  state.lastPlayedInstanceByPlayer = { "player-a": priorCard.instanceId };
  playerA.hand = [mirage.instanceId];
  playerB.hand = [sprayer.instanceId];
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: mirage.instanceId, lane: "left", slot: 0 }],
    "player-b": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
  });
  const opponentView = projectComplexState(next, "player-b");
  const revealed = opponentView.board.find((card) => card.instanceId === mirage.instanceId)!;
  assert.equal(revealed.name, mirage.name);
  assert.equal(revealed.abilityId, "mirage");
  assert.equal(next.board.find((card) => card.instanceId === mirage.instanceId)?.currentPower, mirage.basePower);
  assert.equal(next.board.find((card) => card.instanceId === mirage.instanceId)?.miragePowerCopied, false);
});

test("Mirage is limited to one card in standard and Rogue Run decks", () => {
  const twoMirages = deck("mirage-limit", "mirage");
  twoMirages[1] = { ...twoMirages[1]!, abilityId: "mirage" };

  assert.throws(
    () => createComplexState("player-a", "player-b", twoMirages, deck("b", "protector"), 12345),
    /mirage is limited to 1 per deck/i,
  );
  assert.throws(
    () => createComplexState("player-a", "player-b", twoMirages, deck("b", "protector"), 12345, { ruleset: "roguelite" }),
    /mirage is limited to 1 per deck/i,
  );
});

test("Phase ignores the No Play placement restriction", () => {
  const state = setup();
  state.lanes[0].factor = "no_play";
  const phase = state.players[0].deck[0]!;
  phase.abilityId = "phase";
  state.players[0].hand = [phase.instanceId];
  assert.deepEqual(validateComplexPlan(state, "player-a", [{ instance_id: phase.instanceId, lane: "left", slot: 0 }]), []);
});

test("Mythical Phase cards cannot be destroyed by abilities or Dead Zone", () => {
  const devourState = setup("devour", "protector");
  useQuietLanes(devourState);
  const mythicalPhase = boardCard(devourState, "player-a", "phase", "left", 0, 1);
  mythicalPhase.rarity = "mythical";
  const devour = handCard(devourState, "player-a", "devour");
  devourState.players[1]!.hand = [];
  const afterDevour = resolveComplexTurn(devourState, {
    "player-a": [{ instance_id: devour.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });
  assert.equal(afterDevour.board.find((card) => card.instanceId === mythicalPhase.instanceId)?.destroyed, false);
  assert.equal(afterDevour.destroyed.some((card) => card.instanceId === mythicalPhase.instanceId), false);

  const deadZoneState = setup();
  deadZoneState.lanes[0]!.factor = "dead_zone";
  const phaseInHand = handCard(deadZoneState, "player-a", "phase");
  phaseInHand.rarity = "mythical";
  deadZoneState.players[1]!.hand = [];
  const afterDeadZone = resolveComplexTurn(deadZoneState, {
    "player-a": [{ instance_id: phaseInHand.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterDeadZone.board.find((card) => card.instanceId === phaseInHand.instanceId)?.destroyed, false);
  assert.equal(afterDeadZone.destroyed.some((card) => card.instanceId === phaseInHand.instanceId), false);
  assert.equal(afterDeadZone.lanes[0]?.deadZonePlayers?.includes("player-a"), true);
});

test("the configured turn limit settles a complete lane-score result", () => {
  const state = setup();
  state.turn = 6;
  state.turnLimit = 6;
  state.players.forEach((player) => { player.hand = []; player.drawPile = []; });
  const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  assert.equal(next.phase, "complete");
  assert.ok(next.result);
  assert.equal(Object.keys(next.result!.laneTotals).length, 2);
});

test("Lowest Wins ties two empty sides and awards the lane to the only occupied side", () => {
  const finish = (placements: { ownerId: "player-a" | "player-b"; power: number }[]) => {
    const state = setup();
    state.turn = 6;
    state.turnLimit = 6;
    state.lanes.forEach((lane) => { lane.factor = "lowest_wins"; });
    state.players.forEach((player) => { player.hand = []; player.drawPile = []; });
    placements.forEach(({ ownerId, power }) => {
      const card = state.players.find((player) => player.userId === ownerId)!.deck[0]!;
      Object.assign(card, {
        abilityId: "none",
        abilityActive: false,
        basePower: power,
        currentPower: power,
        destroyed: false,
        lane: "left",
        slot: 0,
        staged: false,
        revealed: true,
      });
      state.board.push(card);
    });
    return resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  };

  assert.equal(finish([]).result?.winner, null);
  assert.equal(finish([{ ownerId: "player-a", power: 16 }]).result?.winner, "player-a");
  assert.equal(finish([
    { ownerId: "player-a", power: 16 },
    { ownerId: "player-b", power: 8 },
  ]).result?.winner, "player-b");
});

test("Pack Leader adds +5 to its lane total for each occupied slot beyond four", () => {
  const resolveLaneTotal = (hasPackLeader: boolean) => {
    const state = setup(hasPackLeader ? "pack_leader" : "protector", "protector");
    state.turn = 6;
    state.turnLimit = 6;
    state.players.forEach((player) => { player.hand = []; player.drawPile = []; });
    const lane = state.lanes.find((item) => item.id === "left")!;
    lane.slotsByPlayer["player-a"] = 6;
    const cards = state.players[0].deck.slice(0, 6);
    cards.forEach((card, index) => {
      card.abilityId = hasPackLeader && index === 0 ? "pack_leader" : "protector";
      card.lane = "left";
      card.slot = index;
      card.revealed = true;
      card.abilityActive = true;
      card.destroyed = false;
      card.staged = false;
    });
    state.board = cards;
    const result = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
    return result.result!.laneTotals["player-a"].left;
  };

  assert.equal(resolveLaneTotal(true) - resolveLaneTotal(false), 10);
});

test("Pronking cards can plan one free move into an open lane per turn", () => {
  const state = setup("pronking", "protector");
  state.lanes.forEach((lane) => { lane.factor = "air_plus_two"; });
  const playerA = state.players[0], playerB = state.players[1];
  const pronking = playerA.deck.find((card) => card.abilityId === "pronking")!;
  playerA.hand = [pronking.instanceId];
  playerB.hand = [];
  const played = resolveComplexTurn(state, {
    "player-a": [{ instance_id: pronking.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const card = played.board.find((item) => item.instanceId === pronking.instanceId)!;
  assert.equal(card.lane, "left");
  const moved = resolveComplexTurn(played, {
    "player-a": [{ action: "move", instance_id: card.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });
  const movedCard = moved.board.find((item) => item.instanceId === card.instanceId)!;
  assert.equal(movedCard.lane, "middle");
  assert.equal(movedCard.movedTurn, 2);
  assert.equal(movedCard.currentPower, card.currentPower + 1);
  assert.ok(movedCard.powerChanges?.some((change) => change.sourceId === "pronking" && change.amount === 1));
});

test("regular Synergy Link adjusts its +2 Power per matching ally at each turn end", () => {
  const state = setup("synergy_link", "protector");
  state.lanes.forEach((lane) => { lane.factor = "air_plus_two"; });
  const link = boardCard(state, "player-a", "synergy_link", "left", 0, 5);
  link.elements = ["Earth"];
  const firstAlly = boardCard(state, "player-a", "none", "left", 1, 4);
  firstAlly.elements = ["Earth"];
  const secondAlly = boardCard(state, "player-a", "none", "left", 2, 4);
  secondAlly.elements = ["Earth", "Water"];
  const startingPower = link.currentPower;

  const firstTurn = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const firstTurnLink = firstTurn.board.find((card) => card.instanceId === link.instanceId)!;
  assert.equal(firstTurnLink.currentPower, startingPower + 4);
  assert.equal(firstTurnLink.synergyLinkPower, 4);

  const allyLeaving = firstTurn.board.find((card) => card.instanceId === secondAlly.instanceId)!;
  allyLeaving.lane = "middle";
  allyLeaving.slot = 0;
  const secondTurn = resolveComplexTurn(firstTurn, { "player-a": [], "player-b": [] });
  const secondTurnLink = secondTurn.board.find((card) => card.instanceId === link.instanceId)!;
  assert.equal(secondTurnLink.currentPower, startingPower + 2);
  assert.equal(secondTurnLink.synergyLinkPower, 2);

  const allyReturning = secondTurn.board.find((card) => card.instanceId === secondAlly.instanceId)!;
  allyReturning.lane = "left";
  allyReturning.slot = 2;
  const thirdTurn = resolveComplexTurn(secondTurn, { "player-a": [], "player-b": [] });
  const thirdTurnLink = thirdTurn.board.find((card) => card.instanceId === link.instanceId)!;
  assert.equal(thirdTurnLink.currentPower, startingPower + 4);
  assert.equal(thirdTurnLink.synergyLinkPower, 4);
});

test("Mythical Synergy Link removes three Power when its element match ends", () => {
  const state = setup("synergy_link", "protector");
  state.lanes.forEach((lane) => { lane.factor = "air_plus_two"; });
  const link = boardCard(state, "player-a", "synergy_link", "left", 0, 5);
  link.rarity = "mythical";
  link.elements = ["Earth"];
  const ally = boardCard(state, "player-a", "none", "left", 1, 4);
  ally.elements = ["Earth"];
  const startingPower = link.currentPower;

  const matched = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const matchedLink = matched.board.find((card) => card.instanceId === link.instanceId)!;
  assert.equal(matchedLink.currentPower, startingPower + 3);
  assert.equal(matchedLink.synergyLinkPower, 3);

  const movedAlly = matched.board.find((card) => card.instanceId === ally.instanceId)!;
  movedAlly.lane = "middle";
  movedAlly.slot = 0;
  const unmatched = resolveComplexTurn(matched, { "player-a": [], "player-b": [] });
  const unmatchedLink = unmatched.board.find((card) => card.instanceId === link.instanceId)!;
  assert.equal(unmatchedLink.currentPower, startingPower);
  assert.equal(unmatchedLink.synergyLinkPower, 0);
});

test("allied cards gain one Power per shared element in the same lane", () => {
  const state = setup();
  const first = boardCard(state, "player-a", "none", "left", 0, 5);
  first.elements = ["Air", "Earth", "Water"];
  const second = boardCard(state, "player-a", "none", "left", 1, 4);
  second.elements = ["Air", "Earth", "Water"];
  const hidden = boardCard(state, "player-a", "none", "left", 2, 3);
  hidden.elements = ["Air", "Earth", "Water"];
  hidden.revealed = false;
  const firstBasePower = first.currentPower;
  const secondBasePower = second.currentPower;

  const matched = projectComplexState(state, "player-a");
  assert.equal(matched.board.find((card) => card.instanceId === first.instanceId)?.currentPower, firstBasePower + 3);
  assert.equal(matched.board.find((card) => card.instanceId === second.instanceId)?.currentPower, secondBasePower + 3);
  assert.ok(matched.board.find((card) => card.instanceId === first.instanceId)?.powerChanges?.some((change) =>
      change.sourceId === "shared_elements" && change.amount === 3));
  assert.equal(first.currentPower, firstBasePower, "the shared-element bonus is a live aura, not a permanent upgrade");

  second.lane = "middle";
  second.slot = 0;
  const separated = projectComplexState(state, "player-a");
  assert.equal(separated.board.find((card) => card.instanceId === first.instanceId)?.currentPower, firstBasePower);

  const resolvingState = setup();
  resolvingState.firstRevealPlayerId = "player-a";
  const establishedAlly = boardCard(resolvingState, "player-a", "none", "left", 0, 5);
  establishedAlly.elements = ["Air", "Earth", "Water"];
  const enteringAlly = handCard(resolvingState, "player-a", "none");
  enteringAlly.elements = ["Air", "Earth", "Water"];
  const resolved = resolveComplexTurn(resolvingState, {
    "player-a": [{ instance_id: enteringAlly.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });
  const revealChanges = resolved.resolutionSteps?.find((step) => step.kind === "play")?.powerChanges ?? [];
  for (const ally of [establishedAlly, enteringAlly]) {
    assert.equal(revealChanges.find((change) => change.instanceId === ally.instanceId)?.amount, 3);
  }
});

test("Mirror Hall mirrors each player's first card once without copying abilities", () => {
  const state = setup("immune", "protector");
  state.lanes[0].factor = "mirror_hall";
  const playerA = state.players[0];
  const playerB = state.players[1];
  const immune = playerA.deck.find((card) => card.abilityId === "immune")!;
  const protector = playerB.deck.find((card) => card.abilityId === "protector")!;
  playerA.hand = [immune.instanceId];
  playerB.hand = [protector.instanceId];
  const mirrored = resolveComplexTurn(state, {
    "player-a": [{ instance_id: immune.instanceId, lane: "left", slot: 0 }],
    "player-b": [{ instance_id: protector.instanceId, lane: "left", slot: 0 }],
  });
  const copies = mirrored.board.filter((card) => card.instanceId.endsWith(":mirror"));
  assert.equal(copies.length, 2);
  for (const copy of copies) {
    assert.equal(copy.abilityId, "none");
    assert.equal(copy.immune, false);
    assert.equal(copy.protected, false);
    const source = mirrored.board.find((card) => card.instanceId === copy.instanceId.slice(0, -":mirror".length));
    assert.ok(source);
    assert.equal(copy.ownerId, source.ownerId === "player-a" ? "player-b" : "player-a");
    assert.notEqual(copy.slot, source.slot);
  }
  const nextCardA = playerA.deck.find((card) => card.instanceId !== immune.instanceId)!;
  const nextCardB = playerB.deck.find((card) => card.instanceId !== protector.instanceId)!;
  mirrored.players[0].hand = [nextCardA.instanceId];
  mirrored.players[1].hand = [nextCardB.instanceId];
  const next = resolveComplexTurn(mirrored, {
    "player-a": [{ instance_id: nextCardA.instanceId, lane: "left", slot: 2 }],
    "player-b": [{ instance_id: nextCardB.instanceId, lane: "left", slot: 2 }],
  });
  assert.equal(next.board.filter((card) => card.instanceId.endsWith(":mirror")).length, 2);
});

test("legacy Mirror Hall snapshots preserve the first owner's trigger and allow the rival's first mirror", () => {
  const state = setup("immune", "protector");
  state.lanes[0].factor = "mirror_hall";
  const playerA = state.players[0];
  const playerB = state.players[1];
  const first = playerA.deck.find((card) => card.abilityId === "immune")!;
  const rivalFirst = playerB.deck.find((card) => card.abilityId === "protector")!;
  first.lane = "left";
  first.slot = 0;
  first.revealed = true;
  const oldMirror = {
    ...first, instanceId: `${first.instanceId}:mirror`, ownerId: playerB.userId, slot: 0,
    abilityId: "none", abilityActive: false, abilityTriggered: true, immune: false,
    protected: false, submergedUntilTurn: null, status: undefined, disguise: undefined,
  };
  state.board = [first, oldMirror];
  playerA.hand = [playerA.deck.find((card) => card.instanceId !== first.instanceId)!.instanceId];
  const nextB = playerB.deck.find((card) => card.instanceId !== rivalFirst.instanceId)!;
  playerB.hand = [nextB.instanceId];
  const legacyLane = state.lanes[0] as unknown as { mirrorHallPlayers?: string[]; mirrorHallTriggered?: boolean };
  delete legacyLane.mirrorHallPlayers;
  legacyLane.mirrorHallTriggered = true;

  const plannedA = playerA.hand[0]!;
  const resolved = resolveComplexTurn(state, {
    "player-a": [{ instance_id: plannedA, lane: "left", slot: 1 }],
    "player-b": [{ instance_id: nextB.instanceId, lane: "left", slot: 1 }],
  });
  assert.equal(resolved.board.filter((card) => card.instanceId.endsWith(":mirror")).length, 2);
  assert.ok(resolved.board.some((card) => card.instanceId === plannedA && card.lane === "left"));
});

test("hidden-lane Thanatosis waits until its reveal", () => {
  const state = setup("thanatosis", "protector");
  state.lanes[0].factor = "hidden_lane";
  state.turnLimit = 5;
  state.turn = 5;
  const playerA = state.players[0];
  const thanatosis = playerA.deck.find((card) => card.abilityId === "thanatosis")!;
  const originalPower = thanatosis.currentPower;
  playerA.hand = [thanatosis.instanceId];
  state.players[1].hand = [];
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: thanatosis.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const revealed = next.board.find((card) => card.instanceId === thanatosis.instanceId)!;
  assert.equal(revealed.revealed, true);
  assert.equal(revealed.concealedAfterMatch, false);
  assert.equal(revealed.currentPower, originalPower);
  assert.equal(revealed.immune, true);

  const opponentView = projectComplexState(next, "player-b");
  const revealedOpponentCard = opponentView.board.find((card) => card.instanceId === thanatosis.instanceId)!;
  assert.equal(revealedOpponentCard.name, thanatosis.name);
  assert.equal(revealedOpponentCard.abilityId, "thanatosis");
  assert.ok(opponentView.lane_totals["player-a"]?.left !== undefined);
  assert.ok((opponentView.resolution_steps ?? []).slice(0, -1)
    .every((step) => step.lane_totals["player-a"]?.left === undefined));
  assert.ok(opponentView.resolution_steps?.at(-1)?.lane_totals["player-a"]?.left !== undefined);
});

test("Hidden Lane scores stay hidden until the match-ending reveal", () => {
  const state = setup();
  state.lanes[0].factor = "hidden_lane";
  const card = boardCard(state, "player-a", "none", "left", 0, 12);
  card.revealed = false;

  for (const userId of ["player-a", "player-b"]) {
    const view = projectComplexState(state, userId);
    assert.equal(view.lane_totals["player-a"]?.left, undefined);
    assert.equal(view.lane_totals["player-b"]?.left, undefined);
    assert.ok(view.lane_totals["player-a"]?.middle !== undefined);
  }
});

test("unrevealed enemy cards do not affect visible lane totals or playback until revealed", () => {
  const state = setup("sprayer", "protector");
  useQuietLanes(state);
  const hidden = handCard(state, "player-b", "none");
  state.players[0].hand = [];
  const before = projectComplexState(state, "player-a");
  assert.equal(before.lane_totals["player-b"]?.left, 0);

  const next = resolveComplexTurn(state, {
    "player-a": [],
    "player-b": [{ instance_id: hidden.instanceId, lane: "left", slot: 0 }],
  });
  const projected = projectComplexState(next, "player-a");
  const staged = projected.resolution_steps.find((step) => step.kind === "stage")!;
  const revealed = projected.resolution_steps.find((step) =>
    step.kind === "play" && step.actor_is_self === false,
  )!;

  assert.equal(staged.lane_totals["player-b"]?.left, 0);
  assert.equal(revealed.lane_totals["player-b"]?.left, next.board.find((card) => card.instanceId === hidden.instanceId)!.currentPower);
  assert.equal(projected.lane_totals["player-b"]?.left, next.board.find((card) => card.instanceId === hidden.instanceId)!.currentPower);
});

test("Predator does not gain Power on reveal", () => {
  const state = setup("predator", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const predator = handCard(state, "player-a", "predator");
  predator.elements = ["Earth"];
  const startingPower = predator.currentPower;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: predator.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });

  const revealed = next.board.find((card) => card.instanceId === predator.instanceId)!;
  assert.equal(revealed.currentPower, startingPower);
  assert.ok(!revealed.powerChanges?.some((change) => change.sourceId === "predator"));
});

test("Predator gains +2 on reveal for each weaker enemy already in its lane", () => {
  const state = setup("predator", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  boardCard(state, "player-b", "none", "left", 0, 2);
  boardCard(state, "player-b", "none", "left", 1, 3);
  boardCard(state, "player-b", "none", "left", 2, 4);
  boardCard(state, "player-b", "none", "left", 3, 5);
  const predator = handCard(state, "player-a", "predator");
  predator.elements = ["Earth"];
  predator.basePower = 4;
  predator.currentPower = 4;
  const startingPower = predator.currentPower;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: predator.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });

  assert.equal(next.board.find((card) => card.instanceId === predator.instanceId)?.currentPower, startingPower + 4);
});

test("Predator gains +2 when a weaker enemy card is played into its lane", () => {
  const state = setup("protector", "protector");
  useQuietLanes(state);
  const predator = boardCard(state, "player-a", "predator", "left", 0, 4);
  predator.elements = ["Earth"];
  const entrant = handCard(state, "player-b", "none");
  entrant.basePower = 3;
  entrant.currentPower = 3;
  entrant.elements = ["Earth"];
  state.players[0].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [],
    "player-b": [{ instance_id: entrant.instanceId, lane: "left", slot: 1 }],
  });

  assert.equal(next.board.find((card) => card.instanceId === entrant.instanceId)?.currentPower, 3);
  assert.equal(next.board.find((card) => card.instanceId === predator.instanceId)?.currentPower, 6);
  assert.ok(next.board.find((card) => card.instanceId === predator.instanceId)?.powerChanges
    ?.some((change) => change.amount === 2 && change.sourceId === "predator"));
});

test("Predator gains +2 when a weaker enemy card moves into its lane", () => {
  const state = setup("protector", "pronking");
  useQuietLanes(state);
  const predator = boardCard(state, "player-a", "predator", "left", 0, 4);
  predator.elements = ["Earth"];
  const mover = boardCard(state, "player-b", "pronking", "right", 0, 2);
  mover.elements = ["Earth"];
  state.players.forEach((player) => { player.hand = []; player.drawPile = []; });

  const next = resolveComplexTurn(state, {
    "player-a": [],
    "player-b": [{ action: "move", instance_id: mover.instanceId, lane: "left", slot: 1 }],
  });

  assert.equal(next.board.find((card) => card.instanceId === mover.instanceId)?.currentPower, 3);
  assert.equal(next.board.find((card) => card.instanceId === predator.instanceId)?.currentPower, 6);
});

test("Mythical Predator gains +3 for each weaker enemy on reveal", () => {
  const state = setup("predator", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  boardCard(state, "player-b", "none", "left", 0, 2);
  const predator = handCard(state, "player-a", "predator");
  predator.rarity = "mythical";
  predator.basePower = 8;
  predator.currentPower = 8;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: predator.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });
  assert.equal(next.board.find((card) => card.instanceId === predator.instanceId)?.currentPower, 11);
});

test("Blood Pact loses a random 1–3 Power and grants a random +1–3 to other allies", () => {
  for (const [seed, expectedLoss] of [[1, 1], [2, 3], [3, 2]] as const) {
    const state = setup("blood_pact", "protector");
    useQuietLanes(state);
    state.firstRevealPlayerId = "player-a";
    const ally = boardCard(state, "player-a", "none", "left", 0, 5);
    const bloodPact = handCard(state, "player-a", "blood_pact");
    bloodPact.basePower = 10;
    bloodPact.currentPower = 10;
    bloodPact.elements = ["Earth"];
    ally.elements = ["Earth"];
    state.players[1].hand = [];
    state.rngSeed = seed;

    const next = resolveComplexTurn(state, {
      "player-a": [{ instance_id: bloodPact.instanceId, lane: "left", slot: 1 }],
      "player-b": [],
    });
    const playedPact = next.board.find((card) => card.instanceId === bloodPact.instanceId)!;
    const playedAlly = next.board.find((card) => card.instanceId === ally.instanceId)!;
    const actualLoss = 10 - playedPact.currentPower;
    assert.equal(actualLoss, expectedLoss);
    const allyGain = playedAlly.currentPower - ally.currentPower;
    assert.ok(allyGain >= 1 && allyGain <= 3);
  }
});

test("Reinforcer gives each adjacent ally an independent +1–2 Power roll", () => {
  const state = setup("reinforcer", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const reinforcer = handCard(state, "player-a", "reinforcer");
  const leftAlly = boardCard(state, "player-a", "none", "left", 0, 5);
  const rightAlly = boardCard(state, "player-a", "none", "right", 0, 6);
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: reinforcer.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });

  for (const ally of [leftAlly, rightAlly]) {
    const result = next.board.find((card) => card.instanceId === ally.instanceId)!;
    const gain = result.currentPower - ally.currentPower;
    assert.ok(gain >= 1 && gain <= 2);
    assert.ok(result.powerChanges?.some((change) => change.sourceId === "reinforcer" && change.amount === gain));
  }
});

test("Reinforcer's bonus survives when adjacent allies are also played this turn", () => {
  const state = setup("reinforcer", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const player = state.players[0];
  const reinforcer = player.deck.find((card) => card.abilityId === "reinforcer")!;
  const leftAlly = player.deck.find((card) => card.instanceId !== reinforcer.instanceId)!;
  const rightAlly = player.deck.find((card) => card.instanceId !== reinforcer.instanceId && card.instanceId !== leftAlly.instanceId)!;
  leftAlly.abilityId = "agile";
  rightAlly.abilityId = "agile";
  leftAlly.elements = ["Earth"];
  rightAlly.elements = ["Earth"];
  leftAlly.basePower = leftAlly.currentPower = 5;
  rightAlly.basePower = rightAlly.currentPower = 6;
  player.hand = [reinforcer.instanceId, leftAlly.instanceId, rightAlly.instanceId];
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [
      { instance_id: reinforcer.instanceId, lane: "middle", slot: 0 },
      { instance_id: leftAlly.instanceId, lane: "left", slot: 0 },
      { instance_id: rightAlly.instanceId, lane: "right", slot: 0 },
    ],
    "player-b": [],
  });

  for (const ally of [leftAlly, rightAlly]) {
    const result = next.board.find((card) => card.instanceId === ally.instanceId)!;
    const gain = result.currentPower - ally.basePower;
    assert.ok(gain >= 1 && gain <= 2);
    assert.ok(result.powerChanges?.some((change) => change.sourceId === "reinforcer" && change.amount === gain));
  }
});

test("Zombificate halves the stolen card's Power without reducing its own card", () => {
  const state = setup("zombificate", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const zombificate = handCard(state, "player-a", "zombificate");
  const sourcePower = zombificate.currentPower;
  const target = boardCard(state, "player-b", "herd", "left", 0, 10);
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: zombificate.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const sourceAfter = next.board.find((card) => card.instanceId === zombificate.instanceId)!;
  const targetAfter = next.board.find((card) => card.instanceId === target.instanceId)!;

  assert.equal(sourceAfter.currentPower, sourcePower);
  assert.equal(sourceAfter.ownerId, "player-a");
  assert.equal(targetAfter.ownerId, "player-a");
  assert.equal(targetAfter.currentPower, 5);
});

test("Agile is free to play and limited to two cards per deck", () => {
  const firstDeck = deck("agile", "agile");
  firstDeck[1]!.abilityId = "agile";
  const state = createComplexState("player-a", "player-b", firstDeck, deck("b", "protector"), 81);
  state.players[0].hand = state.players[0].deck.slice(0, 2).map((card) => card.instanceId);
  state.players[1].hand = [];
  const plays = state.players[0].hand.map((instance_id, slot) => ({ instance_id, lane: "left" as const, slot }));
  assert.deepEqual(validateComplexPlan(state, "player-a", plays), []);
  const threeAgile = deck("too-many", "agile");
  threeAgile[1]!.abilityId = "agile";
  threeAgile[2]!.abilityId = "agile";
  assert.throws(() => createComplexState("player-a", "player-b", threeAgile, deck("b", "protector"), 82), /agile is limited to 2/);
});

test("Tithe is limited to four cards per Complex Mode deck", () => {
  const fourTithe = deck("tithe-four", "tithe");
  for (let index = 1; index < 4; index += 1) fourTithe[index]!.abilityId = "tithe";
  assert.doesNotThrow(() => createComplexState("player-a", "player-b", fourTithe, deck("b", "protector"), 83));

  fourTithe[4]!.abilityId = "tithe";
  assert.throws(() => createComplexState("player-a", "player-b", fourTithe, deck("b", "protector"), 84), /tithe is limited to 4 per deck/);
});

test("Complex Mode decks allow at most two Mythical cards", () => {
  const twoMythics = deck("mythic-two", "protector");
  twoMythics[0]!.rarity = "mythical";
  twoMythics[1]!.rarity = "mythical";
  assert.doesNotThrow(() => createComplexState("player-a", "player-b", twoMythics, deck("b", "protector"), 85));

  const threeMythics = deck("mythic-three", "protector");
  for (let index = 0; index < 3; index += 1) threeMythics[index]!.rarity = "mythical";
  assert.throws(
    () => createComplexState("player-a", "player-b", threeMythics, deck("b", "protector"), 86),
    /at most 2 Mythical cards/,
  );
});

test("Complex Mode decks allow one Golden and one Monochrome card and shield them from enemy abilities", () => {
  const finishedDeck = deck("finished", "herd");
  finishedDeck[0] = { ...finishedDeck[0]!, isGolden: true };
  finishedDeck[1] = { ...finishedDeck[1]!, isMonochrome: true };
  assert.doesNotThrow(() => createComplexState("player-a", "player-b", finishedDeck, deck("b", "protector"), 91));

  const duplicateGolden = deck("duplicate-golden", "herd");
  duplicateGolden[0] = { ...duplicateGolden[0]!, isGolden: true };
  duplicateGolden[1] = { ...duplicateGolden[1]!, isGolden: true };
  assert.throws(
    () => createComplexState("player-a", "player-b", duplicateGolden, deck("b", "protector"), 92),
    /at most one Golden card/i,
  );

  const state = setup("sprayer", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const golden = boardCard(state, "player-b", "herd", "left", 0, 7);
  golden.isGolden = true;
  const ordinary = boardCard(state, "player-b", "protector", "left", 1, 8);
  const sprayer = handCard(state, "player-a", "sprayer");
  state.players[1]!.hand = [];
  const afterSpray = resolveComplexTurn(state, {
    "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterSpray.board.find((card) => card.instanceId === golden.instanceId)?.currentPower, 7);
  assert.equal(afterSpray.board.find((card) => card.instanceId === ordinary.instanceId)?.currentPower, 6);

  const destroyState = setup("crusher", "protector");
  useQuietLanes(destroyState);
  destroyState.firstRevealPlayerId = "player-a";
  const monochrome = boardCard(destroyState, "player-b", "herd", "left", 0, 2);
  monochrome.isMonochrome = true;
  const crusher = handCard(destroyState, "player-a", "crusher");
  destroyState.players[1]!.hand = [];
  const afterCrusher = resolveComplexTurn(destroyState, {
    "player-a": [{ instance_id: crusher.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterCrusher.board.find((card) => card.instanceId === monochrome.instanceId)?.destroyed, false);

  const nullifyState = setup("nullified", "protector");
  useQuietLanes(nullifyState);
  nullifyState.firstRevealPlayerId = "player-a";
  const protectedAbility = boardCard(nullifyState, "player-b", "protector", "left", 0, 7);
  protectedAbility.isGolden = true;
  const nullified = handCard(nullifyState, "player-a", "nullified");
  nullifyState.players[1]!.hand = [];
  const afterNullify = resolveComplexTurn(nullifyState, {
    "player-a": [{ instance_id: nullified.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterNullify.board.find((card) => card.instanceId === protectedAbility.instanceId)?.abilityActive, true);
});

test("nullifying a Pack card removes its spawned copies", () => {
  const state = setup("nullified", "pack");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-b";
  const pack = boardCard(state, "player-b", "pack", "left", 0, 10);
  state.board.push({
    ...pack,
    instanceId: `${pack.instanceId}:pack:1`,
    cardId: `${pack.cardId}:pack-copy`,
    name: `${pack.name} copy`,
    abilityId: "none",
    abilityActive: false,
    abilityTriggered: true,
    slot: 1,
  });
  const nullifier = handCard(state, "player-a", "nullified");
  const after = resolveComplexTurn(state, {
    "player-a": [{
      instance_id: nullifier.instanceId,
      lane: "left",
      slot: 0,
      choices: { nullifier_target_instance_id: pack.instanceId },
    }],
    "player-b": [],
  });

  assert.ok(after.board.some((card) => card.instanceId === pack.instanceId));
  assert.equal(after.board.some((card) => card.instanceId.startsWith(`${pack.instanceId}:pack:`)), false);
  assert.equal(after.destroyed.some((card) => card.instanceId.startsWith(`${pack.instanceId}:pack:`)), false);
  assert.ok(after.events.some((event) => event.includes("Pack copies disappeared after nullification.")));
});

test("Nullifier cancels only the chosen visible enemy card", () => {
  const state = setup("nullified", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const chosen = boardCard(state, "player-b", "protector", "left", 0, 7);
  const untouched = boardCard(state, "player-b", "herd", "left", 1, 8);
  const nullifier = handCard(state, "player-a", "nullified");
  state.players[1]!.hand = [];

  const plan = [{
    instance_id: nullifier.instanceId,
    lane: "left" as const,
    slot: 0,
    choices: { nullifier_target_instance_id: chosen.instanceId },
  }];
  assert.deepEqual(validateComplexPlan(state, "player-a", plan), []);
  const after = resolveComplexTurn(state, { "player-a": plan, "player-b": [] });
  assert.equal(after.board.find((card) => card.instanceId === chosen.instanceId)?.abilityActive, false);
  assert.equal(after.board.find((card) => card.instanceId === untouched.instanceId)?.abilityActive, true);
});

test("Nullifier requires a visible eligible target in the played lane", () => {
  const state = setup("nullified", "protector");
  useQuietLanes(state);
  const target = boardCard(state, "player-b", "protector", "left", 0, 7);
  const nullifier = handCard(state, "player-a", "nullified");

  const missingTarget = validateComplexPlan(state, "player-a", [{
    instance_id: nullifier.instanceId, lane: "left", slot: 0,
  }]);
  assert.match(missingTarget.join(" "), /Choose a visible enemy card in this lane/);
  const wrongLaneTarget = validateComplexPlan(state, "player-a", [{
    instance_id: nullifier.instanceId,
    lane: "middle",
    slot: 0,
    choices: { nullifier_target_instance_id: target.instanceId },
  }]);
  assert.match(wrongLaneTarget.join(" "), /same lane for Nullifier/);
});

test("Tithe transfers only one or two Power to the strongest non-Tithe card in hand", () => {
  const state = setup("tithe", "protector");
  useQuietLanes(state);
  const tithe = handCard(state, "player-a", "tithe");
  tithe.currentPower = 5;
  const player = state.players[0];
  const secondTithe = player.deck.find((card) => card.instanceId !== tithe.instanceId && !state.board.includes(card))!;
  const strongest = player.deck.find((card) => card.instanceId !== tithe.instanceId && card.instanceId !== secondTithe.instanceId)!;
  const weaker = player.deck.find((card) => ![tithe.instanceId, secondTithe.instanceId, strongest.instanceId].includes(card.instanceId))!;
  secondTithe.abilityId = "tithe";
  secondTithe.currentPower = 20;
  strongest.abilityId = "herd";
  strongest.currentPower = 10;
  weaker.abilityId = "herd";
  weaker.currentPower = 4;
  player.hand = [tithe.instanceId, secondTithe.instanceId, strongest.instanceId, weaker.instanceId];
  const handIds = new Set(player.hand);
  player.drawPile = player.drawPile.filter((id) => !handIds.has(id));
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const titheAfter = next.players[0].deck.find((card) => card.instanceId === tithe.instanceId)!;
  const secondTitheAfter = next.players[0].deck.find((card) => card.instanceId === secondTithe.instanceId)!;
  const strongestAfter = next.players[0].deck.find((card) => card.instanceId === strongest.instanceId)!;
  const weakerAfter = next.players[0].deck.find((card) => card.instanceId === weaker.instanceId)!;
  const firstTransfer = tithe.currentPower - titheAfter.currentPower;
  const secondTransfer = secondTithe.currentPower - secondTitheAfter.currentPower;

  assert.ok(firstTransfer >= 1 && firstTransfer <= 2);
  assert.ok(secondTransfer >= 1 && secondTransfer <= 2);
  assert.equal(strongestAfter.currentPower - strongest.currentPower, firstTransfer + secondTransfer);
  assert.equal(weakerAfter.currentPower, weaker.currentPower);
});

test("Tithe still resolves from hand under No Abilities, even if its old lane is retained", () => {
  const state = setup("tithe", "protector");
  state.lanes.forEach((lane) => { lane.factor = "no_abilities"; });
  const tithe = handCard(state, "player-a", "tithe");
  tithe.currentPower = 5;
  // Hand location is authoritative even if an older snapshot retains its previous lane.
  tithe.lane = "left";
  const player = state.players[0];
  const recipient = player.deck.find((card) => card.instanceId !== tithe.instanceId && !state.board.includes(card))!;
  recipient.currentPower = 4;
  player.hand.push(recipient.instanceId);
  player.drawPile = player.drawPile.filter((id) => !player.hand.includes(id));
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const titheAfter = next.players[0].deck.find((card) => card.instanceId === tithe.instanceId)!;
  const recipientAfter = next.players[0].deck.find((card) => card.instanceId === recipient.instanceId)!;
  const transferred = tithe.currentPower - titheAfter.currentPower;
  assert.ok(transferred >= 1 && transferred <= 2);
  assert.equal(recipientAfter.currentPower - recipient.currentPower, transferred);
});

test("No Abilities suppresses abilities of cards played in that lane", () => {
  const state = setup("sprayer", "protector");
  state.lanes.forEach((lane) => { lane.factor = "no_abilities"; });
  const target = boardCard(state, "player-b", "protector", "left", 0, 8);
  const sprayer = handCard(state, "player-a", "sprayer");

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(next.board.find((card) => card.instanceId === target.instanceId)?.currentPower, 8);
});

test("Complex Mode decks reject duplicate card IDs even when card copies exist", () => {
  const duplicate = deck("duplicate", "sprayer");
  duplicate[15]!.cardId = duplicate[0]!.cardId;
  assert.throws(
    () => createComplexState("player-a", "player-b", duplicate, deck("b", "protector"), 85),
    /cannot contain duplicate cards/,
  );
});

test("Herd starts cloning next turn and gives each new copy a growing Power bonus", () => {
  const state = setup("herd", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const herd = handCard(state, "player-a", "herd");
  state.players[1].hand = [];

  const afterPlayTurn = resolveComplexTurn(state, {
    "player-a": [{ instance_id: herd.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const herdCardsAfterPlay = afterPlayTurn.board.filter((card) =>
    card.instanceId === herd.instanceId || card.instanceId.startsWith(`${herd.instanceId}:herd:`));
  assert.equal(herdCardsAfterPlay.length, 1);

  const afterFollowingTurn = resolveComplexTurn(afterPlayTurn, { "player-a": [], "player-b": [] });
  const herdCardsAfterFollowingTurn = afterFollowingTurn.board.filter((card) =>
    card.instanceId === herd.instanceId || card.instanceId.startsWith(`${herd.instanceId}:herd:`));
  assert.equal(herdCardsAfterFollowingTurn.length, 2);
  const firstCopy = herdCardsAfterFollowingTurn.find((card) => card.instanceId !== herd.instanceId)!;
  assert.equal(firstCopy.currentPower, herd.basePower + 1);
  assert.deepEqual(firstCopy.powerChanges, [{ amount: 1, sourceId: "herd" }]);

  const afterThirdTurn = resolveComplexTurn(afterFollowingTurn, { "player-a": [], "player-b": [] });
  const copies = afterThirdTurn.board.filter((card) => card.instanceId.startsWith(`${herd.instanceId}:herd:`));
  assert.equal(copies.length, 2);
  assert.equal(copies.find((card) => card.instanceId.endsWith(":3"))?.currentPower, herd.basePower + 2);
});

test("Traveler avoids lanes its side is already winning", () => {
  const state = setup("traveler", "protector");
  useQuietLanes(state);
  const traveler = boardCard(state, "player-a", "traveler", "left", 0, 6);
  boardCard(state, "player-b", "protector", "middle", 0, 8);
  boardCard(state, "player-a", "grouper", "right", 0, 12);
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  assert.equal(next.board.find((card) => card.instanceId === traveler.instanceId)?.lane, "middle");

  const noEligibleLane = setup("traveler", "protector");
  useQuietLanes(noEligibleLane);
  const stationaryTraveler = boardCard(noEligibleLane, "player-a", "traveler", "left", 0, 6);
  boardCard(noEligibleLane, "player-a", "grouper", "middle", 0, 12);
  boardCard(noEligibleLane, "player-a", "grouper", "right", 0, 12);
  noEligibleLane.players[1].hand = [];
  const unchanged = resolveComplexTurn(noEligibleLane, { "player-a": [], "player-b": [] });
  assert.equal(unchanged.board.find((card) => card.instanceId === stationaryTraveler.instanceId)?.lane, "left");
});

test("Traveler uses the lane factor when checking whether a side is already winning", () => {
  const state = setup("traveler", "protector");
  useQuietLanes(state);
  state.lanes.find((lane) => lane.id === "right")!.factor = "lowest_wins";
  const traveler = boardCard(state, "player-a", "traveler", "left", 0, 6);
  boardCard(state, "player-a", "grouper", "right", 0, 4);
  boardCard(state, "player-b", "protector", "right", 0, 9);
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  assert.equal(next.board.find((card) => card.instanceId === traveler.instanceId)?.lane, "middle");
});

test("Traveler never enters a Lowest Wins lane", () => {
  const state = setup("traveler", "protector");
  useQuietLanes(state);
  state.lanes.find((lane) => lane.id === "right")!.factor = "lowest_wins";
  const traveler = boardCard(state, "player-a", "traveler", "left", 0, 6);
  boardCard(state, "player-b", "protector", "left", 0, 8);
  boardCard(state, "player-a", "grouper", "middle", 0, 12);
  boardCard(state, "player-a", "grouper", "right", 0, 6);
  boardCard(state, "player-b", "protector", "right", 0, 5);
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  assert.equal(next.board.find((card) => card.instanceId === traveler.instanceId)?.lane, "left");
});

test("Pack Hunter gains +2 per other allied Pack Hunter only", () => {
  const state = setup();
  useQuietLanes(state);
  const hunterA = boardCard(state, "player-a", "pack_hunter", "left", 0, 4);
  const hunterB = boardCard(state, "player-a", "pack_hunter", "left", 1, 5);
  const regularAlly = boardCard(state, "player-a", "protector", "left", 2, 4);
  hunterA.elements = ["Air"];
  hunterB.elements = ["Water"];
  regularAlly.elements = ["Earth"];
  const hunterView = projectComplexState(state, "player-a");
  assert.equal(hunterView.lane_totals["player-a"]?.left, 17);
  assert.deepEqual(hunterView.board.filter((card) => card.abilityId === "pack_hunter").map((card) => card.currentPower), [6, 7]);
  assert.ok(hunterA && hunterB && regularAlly);

  const alphaState = setup();
  useQuietLanes(alphaState);
  boardCard(alphaState, "player-a", "alpha", "middle", 0, 8);
  const ally = boardCard(alphaState, "player-a", "protector", "middle", 1, 4);
  const alphaView = projectComplexState(alphaState, "player-a");
  assert.equal(alphaView.board.find((card) => card.instanceId === ally.instanceId)?.currentPower, 7);
  assert.equal(alphaView.lane_totals["player-a"]?.middle, 15);
});

test("Grouper adjusts its turn-end bonus when allies join or leave its lane", () => {
  const state = setup("grouper", "protector");
  useQuietLanes(state);
  const grouper = boardCard(state, "player-a", "grouper", "left", 0, 5);
  const firstAlly = boardCard(state, "player-a", "none", "left", 1, 4);
  const secondAlly = boardCard(state, "player-a", "none", "left", 2, 4);

  const firstTurn = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const afterFirstTurn = firstTurn.board.find((card) => card.instanceId === grouper.instanceId)!;
  assert.equal(afterFirstTurn.currentPower, 9);
  assert.equal(afterFirstTurn.grouperPower, 4);

  const leavingAlly = firstTurn.board.find((card) => card.instanceId === secondAlly.instanceId)!;
  leavingAlly.lane = "middle";
  leavingAlly.slot = 0;
  const secondTurn = resolveComplexTurn(firstTurn, { "player-a": [], "player-b": [] });
  const afterSecondTurn = secondTurn.board.find((card) => card.instanceId === grouper.instanceId)!;
  assert.equal(afterSecondTurn.currentPower, 7);
  assert.equal(afterSecondTurn.grouperPower, 2);

  const returningAlly = secondTurn.board.find((card) => card.instanceId === secondAlly.instanceId)!;
  returningAlly.lane = "left";
  returningAlly.slot = 2;
  const thirdTurn = resolveComplexTurn(secondTurn, { "player-a": [], "player-b": [] });
  const afterThirdTurn = thirdTurn.board.find((card) => card.instanceId === grouper.instanceId)!;
  assert.equal(afterThirdTurn.currentPower, 9);
  assert.equal(afterThirdTurn.grouperPower, 4);
  assert.ok(firstAlly);
});

test("Catalyst destruction waits for its owner to choose an eligible lane", () => {
  const state = setup("crusher", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const catalyst = boardCard(state, "player-b", "catalyst", "left", 0, 4);
  const predator = boardCard(state, "player-b", "predator", "left", 1, 20);
  const crusher = handCard(state, "player-a", "crusher");
  crusher.basePower = 10;
  crusher.currentPower = 10;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: crusher.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });

  assert.equal(next.board.find((card) => card.instanceId === catalyst.instanceId)?.destroyed, true);
  assert.equal(next.board.find((card) => card.instanceId === predator.instanceId)?.currentPower, 22);
  assert.equal(next.pendingCatalystChoices?.[0]?.ownerId, "player-b");
  assert.deepEqual(getCatalystChoiceLanes(next, "player-b"), ["left"]);
  assert.equal(projectComplexState(next, "player-a").self.waiting_for_catalyst, true);
  assert.equal(projectComplexState(next, "player-b").self.pending_catalyst_choice?.source_name, catalyst.name);
  const chosen = resolveCatalystChoice(next, "player-b", "left");
  assert.equal(chosen.pendingCatalystChoices?.length, 0);
  assert.equal(chosen.phase, "planning");
});

test("Catalyst re-triggers an ability in the lane its owner chooses", () => {
  const state = setup("crusher", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const catalyst = boardCard(state, "player-b", "catalyst", "left", 0, 4);
  const stinger = boardCard(state, "player-b", "sting", "left", 1, 30);
  stinger.abilityTriggered = true;
  const crusher = handCard(state, "player-a", "crusher");
  crusher.basePower = 20;
  crusher.currentPower = 20;
  state.players[1].hand = [];

  const waiting = resolveComplexTurn(state, {
    "player-a": [{ instance_id: crusher.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(waiting.board.find((card) => card.instanceId === catalyst.instanceId)?.destroyed, true);
  const beforeChoice = waiting.board.find((card) => card.instanceId === crusher.instanceId)!.currentPower;
  const chosen = resolveCatalystChoice(waiting, "player-b", "left");
  const afterChoice = chosen.board.find((card) => card.instanceId === crusher.instanceId)!.currentPower;
  assert.ok(afterChoice < beforeChoice);
});

test("Catalyst choices created during final-board reveal do not end the turn twice", () => {
  const state = setup("crusher", "protector");
  state.turn = 7;
  state.turnLimit = 7;
  state.firstRevealPlayerId = "player-b";
  const catalyst = boardCard(state, "player-b", "catalyst", "left", 0, 4);
  const stinger = boardCard(state, "player-b", "sting", "right", 0, 5);
  stinger.abilityTriggered = true;
  const enemy = boardCard(state, "player-a", "protector", "right", 0, 20);
  const crusher = boardCard(state, "player-a", "crusher", "left", 1, 30);
  crusher.revealed = false;
  crusher.abilityTriggered = false;

  const waiting = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  assert.equal(waiting.phase, "complete");
  assert.equal(waiting.board.find((card) => card.instanceId === catalyst.instanceId)?.destroyed, true);
  assert.equal(waiting.pendingCatalystTurn?.turnEnded, true);
  assert.deepEqual(getCatalystChoiceLanes(waiting, "player-b"), ["right"]);

  const chosen = resolveCatalystChoice(waiting, "player-b", "right");
  assert.equal(chosen.phase, "complete");
  assert.equal(chosen.turn, 7);
  assert.equal(chosen.pendingCatalystChoices?.length, 0);
  assert.equal(chosen.pendingCatalystTurn?.completed, true);
  assert.equal((chosen.resolutionSteps ?? []).filter((step) => step.kind === "turn_end" && step.turn === 7).length, 1);
  assert.ok(chosen.board.find((card) => card.instanceId === enemy.instanceId)!.currentPower < 20);
});

test("Overgrowth buffs itself and treats One Card Only as a full lane", () => {
  const state = setup("overgrowth", "protector");
  state.firstRevealPlayerId = "player-a";
  state.lanes[0].factor = "one_card_only";
  const overgrowth = handCard(state, "player-a", "overgrowth");
  const before = overgrowth.currentPower;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: overgrowth.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });

  assert.equal(next.board.find((card) => card.instanceId === overgrowth.instanceId)?.currentPower, before + 1);
});

test("Supporter includes itself and its allied cards in its Power gain", () => {
  const state = setup("supporter", "protector");
  state.firstRevealPlayerId = "player-a";
  useQuietLanes(state);
  const ally = boardCard(state, "player-a", "protector", "left", 0, 6);
  const supporter = handCard(state, "player-a", "supporter");
  const supporterBasePower = supporter.currentPower;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: supporter.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });

  const playedSupporter = next.board.find((card) => card.instanceId === supporter.instanceId)!;
  const playedAlly = next.board.find((card) => card.instanceId === ally.instanceId)!;
  assert.ok(playedSupporter.currentPower >= supporterBasePower + 1);
  assert.ok(playedAlly.currentPower > 6);
  assert.ok(playedSupporter.powerChanges?.some((change) => change.sourceId === "supporter" && change.amount > 0));
  assert.ok(playedAlly.powerChanges?.some((change) => change.sourceId === "supporter" && change.amount > 0));

  const visible = projectComplexState(next, "player-a");
  const revealStep = visible.resolution_steps.find((step) => step.kind === "play" && step.actor_is_self);
  assert.ok(revealStep, "the player's play should have its own reveal frame");
  assert.ok(revealStep.power_changes.some((change) => change.instanceId === supporter.instanceId && change.amount > 0));
  assert.ok(revealStep.power_changes.some((change) => change.instanceId === ally.instanceId && change.amount > 0));
  assert.equal(visible.resolution_steps.at(-1)?.kind, "turn_end");
  assert.equal(JSON.stringify(visible.resolution_steps).includes(state.players[1].deck[1].name), false);
});

test("Thick Skin reduces damage and gains random +1–3 Power once per turn; Toxic adds damage", () => {
  const state = setup("sprayer", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const skin = boardCard(state, "player-b", "thick_skin", "left", 0, 6);
  const target = boardCard(state, "player-b", "protector", "left", 1, 6);
  const sprayer = handCard(state, "player-a", "sprayer");
  state.players[1].hand = [];
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const resolvedTarget = next.board.find((card) => card.instanceId === target.instanceId)!;
  const sprayerDamage = resolvedTarget.powerChanges?.find((change) => change.sourceId === "sprayer")?.amount ?? 0;
  assert(sprayerDamage >= -2 && sprayerDamage <= 0); // Thick Skin absorbs one point, possibly all of a -1 roll.
  const resolvedSkin = next.board.find((card) => card.instanceId === skin.instanceId)!;
  const skinGain = resolvedSkin.powerChanges?.find((change) => change.sourceId === "thick_skin");
  assert.ok(skinGain && skinGain.amount >= 1 && skinGain.amount <= 3);
  assert.equal(resolvedSkin.thickSkinGainTurn, 1);

  const toxicState = setup("sprayer", "protector");
  useQuietLanes(toxicState);
  toxicState.firstRevealPlayerId = "player-a";
  boardCard(toxicState, "player-a", "toxic", "left", 0, 6);
  const toxicTarget = boardCard(toxicState, "player-b", "protector", "left", 0, 8);
  const toxicSprayer = handCard(toxicState, "player-a", "sprayer");
  toxicState.players[1].hand = [];
  const toxicNext = resolveComplexTurn(toxicState, {
    "player-a": [{ instance_id: toxicSprayer.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });
   const resolvedToxicTarget = toxicNext.board.find((card) => card.instanceId === toxicTarget.instanceId)!;
   const toxicSprayerDamage = resolvedToxicTarget.powerChanges?.find((change) => change.sourceId === "sprayer")?.amount;
   assert(toxicSprayerDamage !== undefined && toxicSprayerDamage >= -4 && toxicSprayerDamage <= -2);
});

test("Camouflage blocks one enemy ability per turn and Inflate gains Power instead", () => {
  const camouflagedState = setup("sprayer", "camouflage");
  useQuietLanes(camouflagedState);
  camouflagedState.firstRevealPlayerId = "player-a";
  camouflagedState.lanes[0].factor = "double_tap";
  const camouflaged = boardCard(camouflagedState, "player-b", "camouflage", "left", 0, 10);
  const sprayer = handCard(camouflagedState, "player-a", "sprayer");
  camouflagedState.players[1].hand = [];
  const camouflagedNext = resolveComplexTurn(camouflagedState, {
    "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const camouflagedSprayerDamage = camouflagedNext.board
    .find((card) => card.instanceId === camouflaged.instanceId)!
    .powerChanges?.find((change) => change.sourceId === "sprayer")?.amount;
  assert.ok(camouflagedSprayerDamage !== undefined && camouflagedSprayerDamage <= -1 && camouflagedSprayerDamage >= -3);
  assert.equal(
    camouflagedNext.board.find((card) => card.instanceId === camouflaged.instanceId)?.camouflageBlockedTurn,
    1,
  );

  const inflatedState = setup("sprayer", "inflate");
  useQuietLanes(inflatedState);
  inflatedState.firstRevealPlayerId = "player-a";
  const inflated = boardCard(inflatedState, "player-b", "inflate", "left", 0, 10);
  const attackingSprayer = handCard(inflatedState, "player-a", "sprayer");
  inflatedState.players[1].hand = [];
  const inflatedNext = resolveComplexTurn(inflatedState, {
    "player-a": [{ instance_id: attackingSprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.ok(inflatedNext.board.find((card) => card.instanceId === inflated.instanceId)?.powerChanges
    ?.some((change) => change.sourceId === "inflate" && change.amount === 3));

  const trapState = setup("spike_trap", "camouflage");
  useQuietLanes(trapState);
  trapState.firstRevealPlayerId = "player-a";
  const trap = handCard(trapState, "player-a", "spike_trap");
  const trapTarget = handCard(trapState, "player-b", "camouflage");
  const trapTargetBase = trapTarget.currentPower;
  const trapNext = resolveComplexTurn(trapState, {
    "player-a": [{ instance_id: trap.instanceId, lane: "left", slot: 0 }],
    "player-b": [{ instance_id: trapTarget.instanceId, lane: "left", slot: 0 }],
  });
  const protectedFromTrap = trapNext.board.find((card) => card.instanceId === trapTarget.instanceId)!;
  assert.equal(protectedFromTrap.currentPower, trapTargetBase + 2);
  assert.equal(protectedFromTrap.camouflageBlockedTurn, 1);

  const geyserState = setup("geyser", "camouflage");
  useQuietLanes(geyserState);
  geyserState.firstRevealPlayerId = "player-a";
  const geyserTarget = boardCard(geyserState, "player-b", "camouflage", "left", 0, 10);
  const geyser = handCard(geyserState, "player-a", "geyser");
  geyserState.players[1].hand = [];
  const geyserNext = resolveComplexTurn(geyserState, {
    "player-a": [{ instance_id: geyser.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(geyserNext.board.find((card) => card.instanceId === geyserTarget.instanceId)?.lane, "left");
  assert.equal(geyserNext.board.find((card) => card.instanceId === geyserTarget.instanceId)?.camouflageBlockedTurn, 1);
});

test("LickBack damages a random enemy when it loses Power", () => {
  const state = setup("sprayer", "lickback");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const lickback = boardCard(state, "player-b", "lickback", "left", 0, 10);
  const sprayer = handCard(state, "player-a", "sprayer");
  state.players[1].hand = [];
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(next.board.find((card) => card.instanceId === lickback.instanceId)?.currentPower, 8);
  assert.equal(next.board.find((card) => card.instanceId === sprayer.instanceId)?.currentPower, sprayer.basePower - 2);
});

test("Lone Hunter, Colony, Intimidate, Ambush, Sting, Zap and Trample trigger", () => {
  const loneState = setup("lone_hunter", "protector");
  useQuietLanes(loneState);
  loneState.firstRevealPlayerId = "player-a";
  const lone = handCard(loneState, "player-a", "lone_hunter");
  loneState.players[1].hand = [];
  const lonePower = lone.currentPower;
  const loneNext = resolveComplexTurn(loneState, {
    "player-a": [{ instance_id: lone.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.ok(loneNext.board.find((card) => card.instanceId === lone.instanceId)!.currentPower - lonePower >= 2);
  assert.ok(loneNext.board.find((card) => card.instanceId === lone.instanceId)!.currentPower - lonePower <= 4);

  const colonyState = setup("colony", "protector");
  useQuietLanes(colonyState);
  colonyState.firstRevealPlayerId = "player-a";
  boardCard(colonyState, "player-a", "herd", "right", 0, 5);
  const colony = handCard(colonyState, "player-a", "colony");
  colonyState.players[1].hand = [];
  const colonyPower = colony.currentPower;
  const colonyNext = resolveComplexTurn(colonyState, {
    "player-a": [{ instance_id: colony.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(colonyNext.board.find((card) => card.instanceId === colony.instanceId)?.currentPower, colonyPower + 2);

  const intimidateState = setup("intimidate", "protector");
  useQuietLanes(intimidateState);
  intimidateState.firstRevealPlayerId = "player-a";
  const intimidated = boardCard(intimidateState, "player-b", "protector", "left", 0, 10);
  const intimidate = handCard(intimidateState, "player-a", "intimidate");
  intimidateState.players[1].hand = [];
  const intimidatePower = intimidated.currentPower;
  const intimidateNext = resolveComplexTurn(intimidateState, {
    "player-a": [{ instance_id: intimidate.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const intimidateLoss = intimidatePower - intimidateNext.board.find((card) => card.instanceId === intimidated.instanceId)!.currentPower;
  assert.ok(intimidateLoss >= 2 && intimidateLoss <= 4);

  const ambushState = setup("ambush", "protector");
  useQuietLanes(ambushState);
  ambushState.firstRevealPlayerId = "player-a";
  const ambushTarget = boardCard(ambushState, "player-b", "protector", "left", 0, 10);
  const ambush = handCard(ambushState, "player-a", "ambush");
  ambushState.players[1].hand = [];
  const ambushPower = ambushTarget.currentPower;
  const ambushNext = resolveComplexTurn(ambushState, {
    "player-a": [{ instance_id: ambush.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const ambushLoss = ambushPower - ambushNext.board.find((card) => card.instanceId === ambushTarget.instanceId)!.currentPower;
  assert.ok(ambushLoss >= 2 && ambushLoss <= 4);

  for (const [abilityId, minimum, maximum] of [["sting", 1, 3], ["zap", 1, 4], ["trample", 1, 1]] as const) {
    const effectState = setup(abilityId, "protector");
    useQuietLanes(effectState);
    effectState.firstRevealPlayerId = "player-a";
    const victim = boardCard(effectState, "player-b", "protector", "left", 0, 10);
    const attacker = handCard(effectState, "player-a", abilityId);
    effectState.players[1].hand = [];
    const startingPower = victim.currentPower;
    const result = resolveComplexTurn(effectState, {
      "player-a": [{ instance_id: attacker.instanceId, lane: "left", slot: 0 }],
      "player-b": [],
    });
    const loss = startingPower - result.board.find((card) => card.instanceId === victim.instanceId)!.currentPower;
    assert.ok(loss >= minimum && loss <= maximum, `${abilityId} loss was ${loss}`);
  }
});

test("Lone Hunter uses the new gains and doubles them only against exactly one revealed enemy", () => {
  const playLoneHunter = (seed: number, rarity: "common" | "mythical", revealedEnemies: number, extraAlly = false) => {
    const state = setup("lone_hunter", "protector", seed);
    useQuietLanes(state);
    state.firstRevealPlayerId = "player-a";
    if (extraAlly) boardCard(state, "player-a", "protector", "left", 0, 5);
    for (let index = 0; index < revealedEnemies; index += 1) {
      boardCard(state, "player-b", "protector", "left", index, 5);
    }
    const lone = handCard(state, "player-a", "lone_hunter");
    lone.rarity = rarity;
    state.players[1].hand = [];
    const next = resolveComplexTurn(state, {
      "player-a": [{ instance_id: lone.instanceId, lane: "left", slot: extraAlly ? 1 : 0 }],
      "player-b": [],
    });
    const resolved = next.board.find((card) => card.instanceId === lone.instanceId)!;
    return resolved.powerChanges?.filter((change) => change.sourceId === "lone_hunter")
      .reduce((sum, change) => sum + change.amount, 0) ?? 0;
  };

  for (let seed = 1; seed <= 16; seed += 1) {
    const normal = playLoneHunter(seed, "common", 0);
    const doubled = playLoneHunter(seed, "common", 1);
    const crowdedEnemy = playLoneHunter(seed, "common", 2);
    const mythical = playLoneHunter(seed, "mythical", 0);
    const doubledMythical = playLoneHunter(seed, "mythical", 1);
    assert.ok(normal >= 2 && normal <= 4, `expected 2–4 base Power for seed ${seed}, got ${normal}`);
    assert.equal(doubled, normal * 2);
    assert.equal(crowdedEnemy, normal);
    assert.ok(mythical >= 3 && mythical <= 6);
    assert.equal(doubledMythical, mythical * 2);
    assert.equal(playLoneHunter(seed, "common", 0, true), 0, "an allied card prevents the solo bonus");
  }
});

test("Massive, Heavy, Shell and Migratory resolve their turn effects", () => {
  const massiveState = setup("massive", "protector");
  useQuietLanes(massiveState);
  massiveState.turn = 5;
  massiveState.firstRevealPlayerId = "player-a";
  const massive = handCard(massiveState, "player-a", "massive");
  massiveState.players[1].hand = [];
  const massiveBase = massive.currentPower;
  const massiveNext = resolveComplexTurn(massiveState, {
    "player-a": [{ instance_id: massive.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(massiveNext.board.find((card) => card.instanceId === massive.instanceId)?.currentPower, massiveBase + 4);

  const heavyState = setup("heavy", "protector");
  useQuietLanes(heavyState);
  heavyState.firstRevealPlayerId = "player-a";
  const heavy = handCard(heavyState, "player-a", "heavy");
  heavyState.players[1].hand = [];
  const heavyBase = heavy.currentPower;
  const heavyNext = resolveComplexTurn(heavyState, {
    "player-a": [{ instance_id: heavy.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const playedHeavy = heavyNext.board.find((card) => card.instanceId === heavy.instanceId)!;
  assert.equal(playedHeavy.currentPower, heavyBase + 5);
  assert.match(validateComplexPlan(heavyNext, "player-a", [{ action: "move", instance_id: heavy.instanceId, lane: "middle", slot: 0 }])[0], /eligible to move/);

  const shellState = setup("shell", "protector");
  useQuietLanes(shellState);
  const shell = boardCard(shellState, "player-a", "shell", "left", 0, 5);
  shellState.players.forEach((player) => { player.hand = []; player.drawPile = []; });
  const shellNext = resolveComplexTurn(shellState, { "player-a": [], "player-b": [] });
  const shellGain = shellNext.board.find((card) => card.instanceId === shell.instanceId)!.currentPower - 5;
  assert.ok(shellGain >= 1 && shellGain <= 2);

  const migratoryState = setup("migratory", "protector");
  useQuietLanes(migratoryState);
  const migratory = boardCard(migratoryState, "player-a", "migratory", "left", 0, 5);
  migratoryState.players.forEach((player) => { player.hand = []; player.drawPile = []; });
  const migratoryNext = resolveComplexTurn(migratoryState, { "player-a": [], "player-b": [] });
  const migrated = migratoryNext.board.find((card) => card.instanceId === migratory.instanceId)!;
  assert.equal(migrated.lane, "middle");
  assert.equal(migrated.currentPower, 6);
});

test("Migratory skips Lowest Wins lanes and selects the lowest eligible lane", () => {
  const state = setup("migratory", "protector");
  useQuietLanes(state);
  state.lanes.find((lane) => lane.id === "right")!.factor = "lowest_wins";
  const migratory = boardCard(state, "player-a", "migratory", "left", 0, 5);
  boardCard(state, "player-a", "grouper", "middle", 0, 2);
  state.players.forEach((player) => { player.hand = []; player.drawPile = []; });

  const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const migrated = next.board.find((card) => card.instanceId === migratory.instanceId)!;
  assert.equal(migrated.lane, "middle");
});

test("Reclaim repeatedly returns the card to hand with +2 Power", () => {
  const state = setup("crusher", "reclaim");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const reclaim = boardCard(state, "player-b", "reclaim", "left", 0, 4);
  state.players[1].hand = [];

  let current = state;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const crusher = handCard(current, "player-a", "crusher");
    crusher.basePower = 20;
    crusher.currentPower = 20;
    if (attempt > 1) {
      current.firstRevealPlayerId = "player-b";
      current.players[1].hand = [reclaim.instanceId];
    }
    current = resolveComplexTurn(current, {
      "player-a": [{ instance_id: crusher.instanceId, lane: "left", slot: attempt - 1 }],
      "player-b": attempt === 1 ? [] : [{ instance_id: reclaim.instanceId, lane: "left", slot: 0 }],
    });
    assert.equal(current.players[1].hand.includes(reclaim.instanceId), true, `Reclaim should return after destruction ${attempt}`);
    assert.equal(current.destroyed.some((card) => card.instanceId === reclaim.instanceId), false);
    assert.equal(current.players[1].discarded.includes(reclaim.instanceId), false);
    assert.equal(current.board.find((card) => card.instanceId === reclaim.instanceId)?.currentPower, reclaim.basePower + 2);
  }
});

test("Guardian Angel prevents destruction without reducing the saved card's Power", () => {
  const state = setup("crusher", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  state.ruleset = "roguelite";
  state.roguelite = {
    level: 1,
    boss: false,
    opponentName: "Test opponent",
    playerUserId: "player-b",
    playerRelics: [{ id: "guardian_angel", name: "Guardian Angel", description: "Prevent destruction once." }],
  };
  const guardian = boardCard(state, "player-b", "protector", "left", 0, 11);
  const crusher = handCard(state, "player-a", "crusher");
  crusher.basePower = 20;
  crusher.currentPower = 20;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: crusher.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const savedCard = next.board.find((card) => card.instanceId === guardian.instanceId);
  assert.ok(savedCard, "Guardian Angel should keep the card on the board");
  assert.equal(savedCard.currentPower, 11);
  assert.equal(savedCard.powerChanges?.some((change) => change.sourceId === "guardian_angel"), false);
  assert.ok(next.roguelite?.usedRelics?.includes("guardian_angel"));
});

test("Protective Shell blocks only the first enemy effect in a battle", () => {
  const state = setup("sprayer", "protector", 21);
  state.ruleset = "roguelite";
  state.roguelite = {
    level: 50,
    boss: false,
    opponentName: "Test opponent",
    playerUserId: "player-b",
    playerRelics: [{
      id: "protective_shell",
      name: "Protective Shell",
      description: "The first enemy ability targeting an allied card each battle fails.",
    }],
  };
  const firstTarget = boardCard(state, "player-b", "protector", "left", 0);
  const secondTarget = boardCard(state, "player-b", "protector", "left", 1);
  const firstSprayer = handCard(state, "player-a", "sprayer");
  const firstTurn = resolveComplexTurn(state, {
    "player-a": [{ instance_id: firstSprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });

  const targetsAfterFirstTurn = [firstTarget, secondTarget].map((card) =>
    firstTurn.board.find((item) => item.instanceId === card.instanceId)!);
  const firstTurnDamageCount = targetsAfterFirstTurn.reduce((count, card) =>
    count + (card.powerChanges?.filter((change) => change.sourceId === "sprayer").length ?? 0), 0);
  assert.equal(firstTurnDamageCount, 1, "the shell should prevent one of the two effects");
  assert.ok(firstTurn.roguelite?.usedRelics?.includes("protective_shell"));

  const secondSprayer = handCard(firstTurn, "player-a", "sprayer");
  const secondTurn = resolveComplexTurn(firstTurn, {
    "player-a": [{ instance_id: secondSprayer.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });
  const targetsAfterSecondTurn = [firstTarget, secondTarget].map((card) =>
    secondTurn.board.find((item) => item.instanceId === card.instanceId)!);
  const secondTurnDamageCount = targetsAfterSecondTurn.reduce((count, card, index) => {
    const priorCount = targetsAfterFirstTurn[index].powerChanges?.filter((change) => change.sourceId === "sprayer").length ?? 0;
    const currentCount = card.powerChanges?.filter((change) => change.sourceId === "sprayer").length ?? 0;
    return count + currentCount - priorCount;
  }, 0);
  assert.equal(secondTurnDamageCount, 2, "later enemy effects in the same battle should not be blocked");
  assert.equal(secondTurn.roguelite?.usedRelics?.filter((id) => id === "protective_shell").length, 1);
});

test("Regenerate, Escape Artist and Play Dead each prevent a first destruction", () => {
  const regenState = setup("crusher", "protector");
  useQuietLanes(regenState);
  regenState.firstRevealPlayerId = "player-a";
  const regenerating = boardCard(regenState, "player-b", "regenerate", "left", 0, 11);
  const crusher = handCard(regenState, "player-a", "crusher");
  crusher.basePower = 20;
  crusher.currentPower = 20;
  regenState.players[1].hand = [];
  const regenBase = regenerating.basePower;
  const regenNext = resolveComplexTurn(regenState, {
    "player-a": [{ instance_id: crusher.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.ok(regenNext.players[1].hand.includes(regenerating.instanceId));
  assert.equal(regenNext.board.find((card) => card.instanceId === regenerating.instanceId)?.currentPower, regenBase);
  assert.equal(regenNext.destroyed.some((card) => card.instanceId === regenerating.instanceId), false);

  const escapeState = setup("crusher", "protector");
  useQuietLanes(escapeState);
  escapeState.firstRevealPlayerId = "player-a";
  const escaping = boardCard(escapeState, "player-b", "escape_artist", "left", 0, 9);
  const escapeCrusher = handCard(escapeState, "player-a", "crusher");
  escapeCrusher.basePower = 20;
  escapeCrusher.currentPower = 20;
  escapeState.players[1].hand = [];
  const escapeNext = resolveComplexTurn(escapeState, {
    "player-a": [{ instance_id: escapeCrusher.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.notEqual(escapeNext.board.find((card) => card.instanceId === escaping.instanceId)?.lane, "left");
  assert.equal(escapeNext.destroyed.some((card) => card.instanceId === escaping.instanceId), false);

  const deadState = setup("crusher", "protector");
  useQuietLanes(deadState);
  deadState.firstRevealPlayerId = "player-a";
  const playingDead = boardCard(deadState, "player-b", "play_dead", "left", 0, 9);
  const deadCrusher = handCard(deadState, "player-a", "crusher");
  deadCrusher.basePower = 20;
  deadCrusher.currentPower = 20;
  deadState.players[1].hand = [];
  const deadNext = resolveComplexTurn(deadState, {
    "player-a": [{ instance_id: deadCrusher.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  assert.equal(deadNext.board.find((card) => card.instanceId === playingDead.instanceId)?.currentPower, 0);
  const afterRecovery = resolveComplexTurn(deadNext, { "player-a": [], "player-b": [] });
  assert.equal(afterRecovery.board.find((card) => card.instanceId === playingDead.instanceId)?.currentPower, 3);
});

test("Pursuit and Soar allow their next-turn moves, while Dive rewards a move into enemies", () => {
  const pursuitState = setup("pronking", "protector");
  useQuietLanes(pursuitState);
  pursuitState.turn = 2;
  pursuitState.firstRevealPlayerId = "player-a";
  const pursuer = boardCard(pursuitState, "player-b", "pursuit", "left", 0, 5);
  const runner = boardCard(pursuitState, "player-a", "pronking", "left", 0, 5);
  pursuitState.players.forEach((player) => { player.hand = []; });
  const afterRun = resolveComplexTurn(pursuitState, {
    "player-a": [{ action: "move", instance_id: runner.instanceId, lane: "middle", slot: 0 }],
    "player-b": [],
  });
  assert.equal(afterRun.board.find((card) => card.instanceId === pursuer.instanceId)?.pursuitTargetLane, "middle");
  assert.equal(afterRun.turn, 3);
  const movePlan = [{ action: "move" as const, instance_id: pursuer.instanceId, lane: "middle" as const, slot: 1 }];
  assert.deepEqual(validateComplexPlan(afterRun, "player-b", movePlan), []);
  const afterPursuit = resolveComplexTurn(afterRun, { "player-a": [], "player-b": movePlan });
  assert.equal(afterPursuit.board.find((card) => card.instanceId === pursuer.instanceId)?.lane, "middle");

  const soarState = setup("soar", "protector");
  useQuietLanes(soarState);
  soarState.firstRevealPlayerId = "player-a";
  const diver = boardCard(soarState, "player-a", "protector", "left", 0, 4);
  const enemy = boardCard(soarState, "player-b", "protector", "middle", 0, 6);
  enemy.elements = ["Water"];
  const soar = handCard(soarState, "player-a", "soar");
  soarState.players[1].hand = [];
  const afterSoar = resolveComplexTurn(soarState, {
    "player-a": [{ instance_id: soar.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });
  const soarMove = [{ action: "move" as const, instance_id: diver.instanceId, lane: "middle" as const, slot: 0, choices: { soar_source_instance_id: soar.instanceId } }];
  assert.deepEqual(validateComplexPlan(afterSoar, "player-a", soarMove), []);
  const finalState = resolveComplexTurn(afterSoar, { "player-a": soarMove, "player-b": [] });
  assert.equal(finalState.board.find((card) => card.instanceId === diver.instanceId)?.lane, "middle");
  assert.equal(finalState.board.find((card) => card.instanceId === diver.instanceId)?.currentPower, 4);
  assert.ok(enemy);
});

test("Dive moves at turn end to a lane containing Water and gains +2 Power", () => {
  const state = setup();
  useQuietLanes(state);
  const diver = boardCard(state, "player-a", "dive", "left", 0, 5);
  const waterCard = boardCard(state, "player-b", "protector", "middle", 0, 6);
  waterCard.elements = ["Water"];
  state.players.forEach((player) => { player.hand = []; player.drawPile = []; });

  const next = resolveComplexTurn(state, { "player-a": [], "player-b": [] });
  const moved = next.board.find((card) => card.instanceId === diver.instanceId)!;
  assert.equal(moved.lane, "middle");
  assert.equal(moved.currentPower, diver.currentPower + 2);
});

test("Mythical Submerged gains +6 if no allied card is played in its lane next turn", () => {
  const state = setup("protector", "submerged");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const submerged = handCard(state, "player-b", "submerged");
  submerged.rarity = "mythical";
  const basePower = submerged.currentPower;
  state.players[0].hand = [];

  const firstTurn = resolveComplexTurn(state, {
    "player-a": [],
    "player-b": [{ instance_id: submerged.instanceId, lane: "right", slot: 0 }],
  });
  const nextTurn = resolveComplexTurn(firstTurn, { "player-a": [], "player-b": [] });
  assert.equal(nextTurn.board.find((card) => card.instanceId === submerged.instanceId)?.currentPower, basePower + 6);
});

test("Territorial triggers on enemy plays in the same or adjacent lane at rarity-specific odds", () => {
  const territorialState = setup("protector", "protector");
  useQuietLanes(territorialState);
  territorialState.firstRevealPlayerId = "player-b";
  const territorial = boardCard(territorialState, "player-a", "territorial", "left", 0, 5);
  const entrant = handCard(territorialState, "player-b", "protector");
  territorialState.players[0].hand = [];
  territorialState.rngSeed = seedForTerritorialRoll(true, 5);
  const territorialNext = resolveComplexTurn(territorialState, {
    "player-a": [],
    "player-b": [{ instance_id: entrant.instanceId, lane: "middle", slot: 0 }],
  });
  assert.equal(territorialNext.board.find((card) => card.instanceId === territorial.instanceId)?.currentPower, 6);

  const mythicalState = setup("protector", "protector");
  useQuietLanes(mythicalState);
  mythicalState.firstRevealPlayerId = "player-b";
  const mythicalTerritorial = boardCard(mythicalState, "player-a", "territorial", "middle", 0, 5);
  mythicalTerritorial.rarity = "mythical";
  const mythicalEntrant = handCard(mythicalState, "player-b", "protector");
  mythicalState.players[0].hand = [];
  mythicalState.rngSeed = seedForTerritorialRoll(true, 7);
  const mythicalNext = resolveComplexTurn(mythicalState, {
    "player-a": [],
    "player-b": [{ instance_id: mythicalEntrant.instanceId, lane: "right", slot: 0 }],
  });
  assert.equal(mythicalNext.board.find((card) => card.instanceId === mythicalTerritorial.instanceId)?.currentPower, 6);

  const missedState = setup("protector", "protector");
  useQuietLanes(missedState);
  missedState.firstRevealPlayerId = "player-b";
  const missedTerritorial = boardCard(missedState, "player-a", "territorial", "left", 0, 5);
  const missedEntrant = handCard(missedState, "player-b", "protector");
  missedState.players[0].hand = [];
  missedState.rngSeed = seedForTerritorialRoll(false, 5);
  const missedNext = resolveComplexTurn(missedState, {
    "player-a": [],
    "player-b": [{ instance_id: missedEntrant.instanceId, lane: "middle", slot: 0 }],
  });
  assert.equal(missedNext.board.find((card) => card.instanceId === missedTerritorial.instanceId)?.currentPower, 5);

  const distantState = setup("protector", "protector");
  useQuietLanes(distantState);
  distantState.firstRevealPlayerId = "player-b";
  const distantTerritorial = boardCard(distantState, "player-a", "territorial", "left", 0, 5);
  const distantEntrant = handCard(distantState, "player-b", "protector");
  distantState.players[0].hand = [];
  distantState.rngSeed = seedForTerritorialRoll(true, 5);
  const distantNext = resolveComplexTurn(distantState, {
    "player-a": [],
    "player-b": [{ instance_id: distantEntrant.instanceId, lane: "right", slot: 0 }],
  });
  assert.equal(distantNext.board.find((card) => card.instanceId === distantTerritorial.instanceId)?.currentPower, 5);
});

function seedForTerritorialRoll(success: boolean, threshold: number) {
  for (let seed = 1; seed < 1000; seed += 1) {
    const next = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    if ((next % 10 < threshold) === success) return seed;
  }
  throw new Error("Could not find a deterministic Territorial test seed.");
}

test("Venomous damages its chosen target at turn end", () => {
  const venomState = setup("venomous", "protector");
  useQuietLanes(venomState);
  venomState.firstRevealPlayerId = "player-a";
  const venomTarget = boardCard(venomState, "player-b", "protector", "left", 0, 10);
  const venom = handCard(venomState, "player-a", "venomous");
  venomState.players[1].hand = [];
  const venomBefore = venomTarget.currentPower;
  const venomNext = resolveComplexTurn(venomState, {
    "player-a": [{ instance_id: venom.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const venomLoss = venomBefore - venomNext.board.find((card) => card.instanceId === venomTarget.instanceId)!.currentPower;
  assert.ok(venomLoss >= 1 && venomLoss <= 2);
});

test("Scavenge gains Power when an enemy card is destroyed", () => {
  const state = setup("devour", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const weakAlly = boardCard(state, "player-a", "protector", "left", 0, 1);
  const scavenge = boardCard(state, "player-b", "scavenge", "left", 0, 5);
  const devour = handCard(state, "player-a", "devour");
  state.players[1].hand = [];
  const result = resolveComplexTurn(state, {
    "player-a": [{ instance_id: devour.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });
  const gain = result.board.find((card) => card.instanceId === scavenge.instanceId)!.currentPower - 5;
  assert.ok(gain >= 1 && gain <= 2);
  assert.ok(result.destroyed.some((card) => card.instanceId === weakAlly.instanceId));
});

test("Phoenix Feather revives a destroyed Roguelite card while recording its destruction", () => {
  const state = setup("devour", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  state.roguelite = {
    level: 1,
    boss: false,
    opponentName: "Test opponent",
    playerUserId: "player-a",
    playerRelics: [{ id: "phoenix_feather", name: "Phoenix Feather", description: "" }],
    destroyedCardCount: 0,
  };
  const target = boardCard(state, "player-a", "protector", "left", 0, 1);
  const devour = handCard(state, "player-a", "devour");
  state.players[1].hand = [];
  state.rngSeed = 0;

  const result = resolveComplexTurn(state, {
    "player-a": [{ instance_id: devour.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });

  assert.equal(result.roguelite?.destroyedCardCount, 1);
  assert.equal(result.board.find((card) => card.instanceId === target.instanceId)?.destroyed, false);
  assert.equal(result.destroyed.some((card) => card.instanceId === target.instanceId), false);
  assert.equal(result.players[0].discarded.includes(target.instanceId), false);
  assert.ok(result.events.some((event) => event.includes("revived by Phoenix Feather")));
});

test("Roguelite turn play bonuses add actions and appear in the player projection", () => {
  const state = setup();
  state.turnActionBonusesByPlayer = { "player-a": { 1: 1, 2: 1 } };
  const player = state.players[0];
  const cards = player.deck.slice(0, 3);
  player.hand = cards.map((card) => card.instanceId);

  assert.deepEqual(validateComplexPlan(state, "player-a", cards.map((card, index) => ({
    instance_id: card.instanceId,
    lane: (["left", "middle", "right"] as const)[index],
    slot: 0,
  }))), []);
  assert.equal(projectComplexState(state, "player-a").action_bonus, 1);
  state.turn = 2;
  assert.equal(projectComplexState(state, "player-a").action_bonus, 1);
});

test("Ability Crystal randomizes every deck ability using the battle ability pool", () => {
  const cards = [
    { abilityId: "sprayer", immune: false },
    { abilityId: "protector", immune: false },
    { abilityId: "herd", immune: false },
  ];
  const rolls = [0, 0.5, 0.99];
  randomizeCardAbilities(cards, ["devour", "immune", "traveler"], () => rolls.shift() ?? 0);
  assert.deepEqual(cards.map((card) => card.abilityId), ["devour", "immune", "traveler"]);
  assert.deepEqual(cards.map((card) => card.immune), [false, true, false]);
  assert.throws(() => randomizeCardAbilities(cards, []), /No abilities are available/);
});

test("Migratory Charm permits a second move on the turn a card was placed", () => {
  const state = setup();
  useQuietLanes(state);
  state.turn = 3;
  state.roguelite = {
    level: 1,
    boss: false,
    opponentName: "Test opponent",
    playerUserId: "player-a",
    playerRelics: [{ id: "migration_charm", name: "Migratory Charm", description: "" }],
    usedRelics: [],
  };
  const card = boardCard(state, "player-a", "protector", "left", 0, 5);
  card.movedTurn = state.turn;
  const move = {
    action: "move" as const,
    instance_id: card.instanceId,
    lane: "middle" as const,
    slot: 0,
    choices: { roguelite_move_relic: "migration_charm" },
  };
  assert.deepEqual(validateComplexPlan(state, "player-a", [move]), []);
});

test("Echolocation starts scouting next turn without revealing or nullifying enemy cards", () => {
  const state = setup("echolocation", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const hidden = boardCard(state, "player-b", "protector", "right", 0, 8);
  hidden.revealed = false;
  hidden.abilityTriggered = false;
  const echolocation = handCard(state, "player-a", "echolocation");
  state.players[1].hand = [];
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: echolocation.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const placed = next.board.find((card) => card.instanceId === echolocation.instanceId)!;
  const revealed = next.board.find((card) => card.instanceId === hidden.instanceId)!;
  assert.equal(placed.echolocationAvailableTurn, next.turn);
  assert.equal(revealed.revealed, false);
  assert.equal(revealed.abilityActive, true);
  assert.equal(getComplexEcholocationSecondPlayerId(next), "player-a");
  const projected = projectComplexState(next, "player-a");
  const masked = projected.board.find((card) => card.instanceId === hidden.instanceId)!;
  assert.equal(masked.name, "Hidden");
  assert.equal(masked.abilityId, "hidden");
  assert.equal(masked.lane, "right");
  assert.equal(masked.slot, 0);
});

test("Echolocation scouts the next turn and makes its owner act second regardless of the coinflip", () => {
  const state = setup("echolocation", "protector");
  useQuietLanes(state);
  state.turn = 2;
  state.firstRevealPlayerId = "player-a";
  const echolocation = boardCard(state, "player-a", "echolocation", "left", 0, 5);
  echolocation.echolocationAvailableTurn = state.turn;
  const ownPlay = handCard(state, "player-a", "protector");
  const opponentPlay = handCard(state, "player-b", "protector");
  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: ownPlay.instanceId, lane: "middle", slot: 0 }],
    "player-b": [{ instance_id: opponentPlay.instanceId, lane: "right", slot: 0 }],
  });
  const nextEcholocation = next.board.find((card) => card.instanceId === echolocation.instanceId)!;
  assert.deepEqual((next.resolutionSteps ?? []).filter((step) => step.kind === "play").map((step) => step.actorUserId), [
    "player-b",
    "player-a",
  ]);
  assert.equal(next.firstRevealPlayerId, "player-b", "the ordinary coinflip sequence keeps alternating");
  assert.equal(nextEcholocation.echolocationAvailableTurn, undefined);
});

test("a player's cards stay hidden during staging and reveal in placement order", () => {
  const state = setup("sprayer", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const first = state.players[0].deck[0];
  const second = state.players[0].deck[1];
  state.players[0].hand = [first.instanceId, second.instanceId];
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [
      { instance_id: first.instanceId, lane: "left", slot: 0 },
      { instance_id: second.instanceId, lane: "right", slot: 0 },
    ],
    "player-b": [],
  });
  const projected = projectComplexState(next, "player-a");
  const stage = projected.resolution_steps.find((step) => step.kind === "stage")!;
  const stagedOwnCards = stage.board.filter((card) => card.ownerId === "player-a");
  assert.deepEqual(stagedOwnCards.map((card) => card.instanceId), [first.instanceId, second.instanceId]);
  for (const card of stagedOwnCards) {
    assert.equal(card.name, "Hidden");
    assert.equal(card.cardId, "hidden");
    assert.equal(card.abilityId, "hidden");
    assert.equal(card.revealed, false);
  }

  const ownPlays = projected.resolution_steps.filter((step) => step.kind === "play" && step.actor_is_self);
  assert.equal(ownPlays.length, 2);
  const firstReveal = ownPlays[0].board.find((card) => card.instanceId === first.instanceId)!;
  const secondStillHidden = ownPlays[0].board.find((card) => card.instanceId === second.instanceId)!;
  assert.equal(firstReveal.name, first.name);
  assert.equal(firstReveal.revealed, true);
  assert.equal(secondStillHidden.name, "Hidden");
  assert.equal(secondStillHidden.revealed, false);

  const secondReveal = ownPlays[1].board.find((card) => card.instanceId === second.instanceId)!;
  assert.equal(secondReveal.name, second.name);
  assert.equal(secondReveal.revealed, true);
});

test("the server rejects a Complex Mode deck with two Consumer cards", () => {
  const consumerDeck = deck("consumer-limit", "sprayer").map((card, index) => ({
    ...card,
    abilityId: index < 2 ? "consumer" : card.abilityId,
  }));
  assert.throws(
    () => createComplexState("player-a", "player-b", consumerDeck, deck("consumer-opponent", "protector"), 321),
    /consumer is limited to 1 per deck/i,
  );
});

test("Vore destroys only allied cards in its lane and gains their successfully destroyed Power", () => {
  const state = setup("vore", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const vore = handCard(state, "player-a", "vore");
  vore.basePower = 5;
  vore.currentPower = 5;
  vore.elements = ["Earth"];
  const allied = boardCard(state, "player-a", "none", "left", 0, 4);
  allied.elements = ["Earth"];
  const hiddenEnemy = boardCard(state, "player-b", "none", "left", 0, 7);
  hiddenEnemy.elements = ["Earth"];
  hiddenEnemy.revealed = false;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: vore.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });

  assert.equal(next.board.find((card) => card.instanceId === vore.instanceId)?.currentPower, 9);
  assert.ok(next.destroyed.some((card) => card.instanceId === allied.instanceId));
  assert.ok(!next.destroyed.some((card) => card.instanceId === hiddenEnemy.instanceId));
  assert.equal(next.board.find((card) => card.instanceId === hiddenEnemy.instanceId)?.destroyed, false);
  const projected = projectComplexState(next, "player-a");
  assert.equal(projected.destroyed.some((card) => card.instanceId === hiddenEnemy.instanceId), false);
  assert.ok(!projected.events.some((event) => event.includes(hiddenEnemy.name)));
});

test("Resurrect returns the latest allied card destroyed on the previous turn", () => {
  const state = setup("resurrect", "protector");
  useQuietLanes(state);
  state.turn = 3;
  const destroyed = boardCard(state, "player-a", "none", "left", 0, 6);
  destroyed.destroyed = true;
  destroyed.abilityActive = false;
  destroyed.destroyedTurn = 2;
  state.destroyed.push(destroyed);
  state.players[0].discarded.push(destroyed.instanceId);
  const resurrect = handCard(state, "player-a", "resurrect");
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: resurrect.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });
  const revived = next.board.find((card) => card.instanceId === destroyed.instanceId)!;

  assert.equal(revived.destroyed, false);
  assert.equal(revived.lane, "left");
  assert.equal(revived.slot, 0);
  assert.equal(revived.revealed, true);
  assert.equal(revived.abilityTriggered, true);
  assert.ok(!next.destroyed.some((card) => card.instanceId === destroyed.instanceId));
  assert.ok(!next.players[0].discarded.includes(destroyed.instanceId));
});

test("Execution gains Power from the rarity of its next card when that card is destroyed", () => {
  const state = setup("execution", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const execution = boardCard(state, "player-a", "execution", "middle", 0, 5);
  const target = handCard(state, "player-a", "overclock");
  target.rarity = "rare";
  target.basePower = 4;
  target.currentPower = 4;
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: target.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });

  assert.ok(next.destroyed.some((card) => card.instanceId === target.instanceId));
  assert.equal(next.board.find((card) => card.instanceId === execution.instanceId)?.currentPower, 8);
});

test("Shove moves movable cards to the lane on the right and gains for each move", () => {
  const state = setup("shove", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const ally = boardCard(state, "player-a", "none", "left", 1, 3);
  const enemyCard = boardCard(state, "player-b", "none", "left", 0, 4);
  const shove = handCard(state, "player-a", "shove");
  shove.basePower = 5;
  shove.currentPower = 5;
  shove.elements = ["Earth"];
  state.players[1].hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: shove.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const movedShove = next.board.find((card) => card.instanceId === shove.instanceId)!;

  assert.equal(movedShove.lane, "middle");
  assert.equal(movedShove.currentPower, 8);
  assert.equal(next.board.find((card) => card.instanceId === ally.instanceId)?.lane, "middle");
  assert.equal(next.board.find((card) => card.instanceId === enemyCard.instanceId)?.lane, "middle");
});

test("a planned move frees its old slot for a later play in the same turn", () => {
  const state = setup("pronking", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const mover = boardCard(state, "player-a", "pronking", "left", 0, 5);
  const replacement = handCard(state, "player-a", "none");
  state.players[1].hand = [];
  const plan = [
    { action: "move" as const, instance_id: mover.instanceId, lane: "middle" as const, slot: 0 },
    { instance_id: replacement.instanceId, lane: "left" as const, slot: 0 },
  ];

  assert.deepEqual(validateComplexPlan(state, "player-a", plan), []);
  const next = resolveComplexTurn(state, { "player-a": plan, "player-b": [] });

  assert.equal(next.board.find((card) => card.instanceId === mover.instanceId)?.lane, "middle");
  assert.equal(next.board.find((card) => card.instanceId === replacement.instanceId)?.lane, "left");
  assert.equal(next.board.find((card) => card.instanceId === replacement.instanceId)?.slot, 0);
});

test("Mythical Burrow adds two slots to the chosen side", () => {
  const state = setup("allogenic", "protector");
  useQuietLanes(state);
  const burrow = handCard(state, "player-a", "allogenic");
  burrow.rarity = "mythical";
  const next = resolveComplexTurn(state, {
    "player-a": [{
      instance_id: burrow.instanceId,
      lane: "left",
      slot: 0,
      choices: { side_user_id: "player-a" },
    }],
    "player-b": [],
  });

  assert.equal(next.lanes.find((lane) => lane.id === "left")!.slotsByPlayer["player-a"], 6);
});

test("Mythical Bamboozle damages earlier enemies in its lane and adjacent lanes", () => {
  const state = setup("ambush", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-b";
  const sameLane = boardCard(state, "player-b", "none", "left", 0, 8);
  const adjacentLane = boardCard(state, "player-b", "none", "middle", 0, 8);
  const distant = boardCard(state, "player-b", "none", "right", 0, 8);
  const bamboozle = handCard(state, "player-a", "ambush");
  bamboozle.rarity = "mythical";
  state.players[0]!.hand = [bamboozle.instanceId];
  state.players[1]!.hand = [];
  const beforeSame = sameLane.currentPower;
  const beforeAdjacent = adjacentLane.currentPower;
  const beforeDistant = distant.currentPower;

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: bamboozle.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });

  const damage = (instanceId: string, before: number) =>
    before - next.board.find((card) => card.instanceId === instanceId)!.currentPower;
  for (const amount of [damage(sameLane.instanceId, beforeSame), damage(adjacentLane.instanceId, beforeAdjacent)]) {
    assert.ok(amount >= 2 && amount <= 5, `expected 2–5 damage, got ${amount}`);
  }
  assert.equal(damage(distant.instanceId, beforeDistant), 0);
});

test("Mythical Crusher destroys the strongest eligible card anywhere on the field", () => {
  const state = setup("crusher", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const crusher = handCard(state, "player-a", "crusher");
  crusher.rarity = "mythical";
  const weaker = boardCard(state, "player-b", "none", "left", 0, 8);
  const strongest = boardCard(state, "player-b", "none", "middle", 0, 20);
  state.players[1]!.hand = [];

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: crusher.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });

  assert.ok(next.destroyed.some((card) => card.instanceId === strongest.instanceId));
  assert.ok(!next.destroyed.some((card) => card.instanceId === weaker.instanceId));
});

test("Mythical Escape Artist escapes destruction by allied Vore", () => {
  const state = setup("vore", "protector");
  useQuietLanes(state);
  const escape = boardCard(state, "player-a", "escape_artist", "left", 0, 7);
  escape.rarity = "mythical";
  const firstVore = handCard(state, "player-a", "vore");
  const firstTurn = resolveComplexTurn(state, {
    "player-a": [{ instance_id: firstVore.instanceId, lane: "left", slot: 1 }],
    "player-b": [],
  });
  const escapedOnce = firstTurn.board.find((card) => card.instanceId === escape.instanceId)!;
  assert.ok(escapedOnce.lane && escapedOnce.lane !== "left");
  assert.equal(escapedOnce.destroyed, false);
});

test("Mythical Lickback damages every enemy in its lane, including hidden cards", () => {
  const state = setup("sprayer", "lickback");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const lickback = boardCard(state, "player-b", "lickback", "left", 0, 8);
  lickback.rarity = "mythical";
  const hiddenEnemy = boardCard(state, "player-a", "none", "left", 1, 7);
  hiddenEnemy.revealed = false;
  const sprayer = handCard(state, "player-a", "sprayer");
  state.players[1]!.hand = [];
  const before = hiddenEnemy.currentPower;

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: sprayer.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });

  const damaged = next.board.find((card) => card.instanceId === hiddenEnemy.instanceId)!;
  assert.equal(damaged.currentPower, before - 2);
  assert.ok(damaged.powerChanges?.some((change) => change.sourceId === "lickback" && change.amount === -2));
});

test("Vore leaves enemy Autotomy tokens untouched", () => {
  const state = setup("healer", "vore");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const source = boardCard(state, "player-b", "autotomy", "middle", 0, 8);
  source.rarity = "mythical";
  const token = {
    ...source,
    instanceId: "mythical-autotomy-token",
    cardId: "autotomy-token",
    name: "Autotomy Token",
    abilityId: "none",
    ownerId: "player-a",
    lane: "left" as const,
    slot: 0,
    basePower: 0,
    currentPower: -4,
    autotomySourceInstanceId: source.instanceId,
    autotomyOriginLane: "left" as const,
    autotomyOriginSlot: 0,
    autotomyMoved: false,
  };
  state.board.push(token);
  const healer = handCard(state, "player-a", "healer");
  const vore = handCard(state, "player-b", "vore");

  const next = resolveComplexTurn(state, {
    "player-a": [{ instance_id: healer.instanceId, lane: "left", slot: 1 }],
    "player-b": [{ instance_id: vore.instanceId, lane: "left", slot: 0 }],
  });

  const protectedToken = next.board.find((card) => card.instanceId === token.instanceId);
  assert.ok(protectedToken);
  assert.equal(protectedToken!.currentPower, -4);
  assert.equal(protectedToken!.destroyed, false);
});

test("Mythical Alpha grants +4 and Mythical Pack Leader responds to full lanes", () => {
  const state = setup("alpha", "protector");
  state.lanes.forEach((lane) => { lane.factor = "per_turn_plus_one"; });
  const alpha = boardCard(state, "player-a", "alpha", "left", 0, 10);
  alpha.rarity = "mythical";
  alpha.elements = ["Earth"];
  const ally = boardCard(state, "player-a", "none", "left", 1, 4);
  ally.elements = ["Air"];
  let projected = projectComplexState(state, "player-a");
  assert.equal(projected.lane_totals["player-a"]!.left, 18);

  const packLeaderState = setup("pack_leader", "protector");
  packLeaderState.lanes.forEach((lane) => { lane.factor = "per_turn_plus_one"; });
  const leader = boardCard(packLeaderState, "player-a", "pack_leader", "left", 0, 5);
  leader.rarity = "mythical";
  for (const [lane, firstSlot] of [["left", 1], ["left", 2], ["left", 3], ["middle", 0], ["middle", 1], ["middle", 2], ["middle", 3]] as const) {
    boardCard(packLeaderState, "player-a", "none", lane, firstSlot, 2);
  }
  projected = projectComplexState(packLeaderState, "player-a");
  const fullLaneTotal = projected.lane_totals["player-a"]!.left;
  packLeaderState.board.find((card) => card.lane === "middle")!.lane = "right";
  const oneLaneTotal = projectComplexState(packLeaderState, "player-a").lane_totals["player-a"]!.left;
  assert.equal(fullLaneTotal - oneLaneTotal, 5);
});

test("Mythical Eco Builder requires and applies a selected lane factor", () => {
  const state = setup("eco_builder", "protector");
  useQuietLanes(state);
  const builder = handCard(state, "player-a", "eco_builder");
  builder.rarity = "mythical";
  const selectedFactor = getEcoBuilderChoiceFactors(state, "left").find((factor) => factor === "vault")!;
  const unselectedPlan = [{ instance_id: builder.instanceId, lane: "left" as const, slot: 0 }];

  assert.ok(validateComplexPlan(state, "player-a", unselectedPlan)
    .some((issue) => issue.includes("Choose an available lane factor")));
  const plan: ComplexPlanPlay[] = [{
    ...unselectedPlan[0]!,
    choices: { eco_builder_factor_id: selectedFactor },
  }];
  assert.deepEqual(validateComplexPlan(state, "player-a", plan), []);
  const next = resolveComplexTurn(state, { "player-a": plan, "player-b": [] });

  assert.equal(next.lanes.find((lane) => lane.id === "left")!.factor, selectedFactor);
});

test("Mythical Sentry prevents the enemy from playing beyond your lane count", () => {
  const state = setup("protector", "sentry");
  useQuietLanes(state);
  const sentry = boardCard(state, "player-b", "sentry", "left", 0, 6);
  sentry.rarity = "mythical";
  const [first, second] = state.players[0]!.deck.filter((card) => !state.board.includes(card)).slice(0, 2);
  first!.abilityId = "none";
  second!.abilityId = "none";
  state.players[0]!.hand = [first!.instanceId, second!.instanceId];

  const oneCardPlan: ComplexPlanPlay[] = [{ instance_id: first!.instanceId, lane: "left", slot: 0 }];
  const twoCardPlan: ComplexPlanPlay[] = [
    ...oneCardPlan,
    { instance_id: second!.instanceId, lane: "left", slot: 1 },
  ];
  assert.deepEqual(validateComplexPlan(state, "player-a", oneCardPlan), []);
  assert.ok(validateComplexPlan(state, "player-a", twoCardPlan)
    .some((issue) => issue.includes("Mythical Sentry prevents")));
});

test("Mythical Catalyst can be tapped once to retrigger an allied lane", () => {
  const state = setup("catalyst", "protector");
  useQuietLanes(state);
  const catalyst = boardCard(state, "player-a", "catalyst", "left", 1, 6);
  catalyst.rarity = "mythical";
  const sprayer = boardCard(state, "player-a", "sprayer", "left", 2, 5);
  const target = boardCard(state, "player-b", "protector", "left", 0, 20);
  const targetPower = target.currentPower;

  const activated = activateMythicalCatalyst(state, "player-a", catalyst.instanceId, "left");
  assert.equal(activated.board.find((card) => card.instanceId === catalyst.instanceId)?.catalystUsed, true);
  assert.ok(activated.board.find((card) => card.instanceId === target.instanceId)!.currentPower < targetPower);
  assert.throws(
    () => activateMythicalCatalyst(activated, "player-a", catalyst.instanceId, "left"),
    /not ready to activate/,
  );
  assert.equal(activated.board.find((card) => card.instanceId === sprayer.instanceId)?.abilityTriggered, true);
});

test("Mythical Pack makes two clones and keeps them after its nullification", () => {
  const state = setup("pack", "protector");
  useQuietLanes(state);
  state.firstRevealPlayerId = "player-a";
  const pack = handCard(state, "player-a", "pack");
  pack.rarity = "mythical";
  const firstTurn = resolveComplexTurn(state, {
    "player-a": [{ instance_id: pack.instanceId, lane: "left", slot: 0 }],
    "player-b": [],
  });
  const clones = firstTurn.board.filter((card) => card.instanceId.startsWith(`${pack.instanceId}:pack:`));
  assert.equal(clones.length, 2);

  firstTurn.firstRevealPlayerId = "player-b";
  const nullifier = handCard(firstTurn, "player-b", "nullified");
  const secondTurn = resolveComplexTurn(firstTurn, {
    "player-a": [],
    "player-b": [{
      instance_id: nullifier.instanceId,
      lane: "left",
      slot: 0,
      choices: { nullifier_target_instance_id: pack.instanceId },
    }],
  });
  assert.ok(clones.every((clone) => secondTurn.board.some((card) => card.instanceId === clone.instanceId && !card.destroyed)));
});
