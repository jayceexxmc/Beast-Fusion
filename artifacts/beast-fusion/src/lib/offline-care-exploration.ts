import { resolveOfflinePetCareTick } from './offline-care-feeding';

export type OfflineExplorationTier =
  | 'short'
  | 'long'
  | 'deep'
  | 'level_40'
  | 'level_50'
  | 'level_60'
  | 'level_70'
  | 'level_80'
  | 'level_90'
  | 'level_100';

export type OfflineExplorationChoice = {
  tier: OfflineExplorationTier;
  unlockLevel: number;
  minMinutes: number;
  maxMinutes: number;
  label: string;
};

export type OfflinePetExploration = {
  id: string;
  tier: OfflineExplorationTier;
  minutes: number;
  requiredTaps: number;
  taps: number;
  startedAt: string;
  endsAt: string;
};

export type OfflineExplorationStartResult = {
  petData: Record<string, unknown>;
  exploration: OfflinePetExploration;
  hungerAfter: number;
  passiveXp: number;
};

export type OfflineExplorationTapResult = {
  petData: Record<string, unknown>;
  exploration: OfflinePetExploration;
};

export type OfflineExplorationReturnResult = {
  petData: Record<string, unknown>;
  rewardKind: 'coins' | 'food' | 'pet_xp' | 'animal_card' | 'injury' | 'card_pool_unavailable';
  coins: number;
  food: number;
  petXp: number;
  accountXp: number;
  cardId: string | null;
  cardName: string | null;
  card: OfflineExplorationRewardCard | null;
  injuryUntil: string | null;
  passiveXp: number;
  hungerAfter: number;
};

export type OfflineExplorationRewardCard = {
  cardId: string;
  name: string;
  element: 'Air' | 'Earth' | 'Water';
  power: number;
  rarity: string;
  species: string;
  art_seed: number;
};

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export const OFFLINE_EXPLORATION_CHOICES: OfflineExplorationChoice[] = [
  { tier: 'short', unlockLevel: 1, minMinutes: 1, maxMinutes: 10, label: 'Short' },
  { tier: 'long', unlockLevel: 10, minMinutes: 10, maxMinutes: 30, label: 'Long' },
  { tier: 'deep', unlockLevel: 30, minMinutes: 30, maxMinutes: 60, label: 'Deep' },
  { tier: 'level_40', unlockLevel: 40, minMinutes: 60, maxMinutes: 120, label: 'Level 40' },
  { tier: 'level_50', unlockLevel: 50, minMinutes: 120, maxMinutes: 180, label: 'Level 50' },
  { tier: 'level_60', unlockLevel: 60, minMinutes: 180, maxMinutes: 240, label: 'Level 60' },
  { tier: 'level_70', unlockLevel: 70, minMinutes: 240, maxMinutes: 300, label: 'Level 70' },
  { tier: 'level_80', unlockLevel: 80, minMinutes: 300, maxMinutes: 360, label: 'Level 80' },
  { tier: 'level_90', unlockLevel: 90, minMinutes: 360, maxMinutes: 420, label: 'Level 90' },
  { tier: 'level_100', unlockLevel: 100, minMinutes: 420, maxMinutes: 480, label: 'Level 100' },
];

function nonNegativeSafeInteger(value: unknown, field: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) {
    throw new Error(`The saved companion has an invalid ${field}.`);
  }
  return number;
}

function validDate(value: unknown, field: string): number {
  if (typeof value !== 'string') throw new Error(`The saved exploration has an invalid ${field}.`);
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new Error(`The saved exploration has an invalid ${field}.`);
  return time;
}

function randomBelow(randomInt: (maxExclusive: number) => number, maxExclusive: number): number {
  const value = randomInt(maxExclusive);
  if (!Number.isSafeInteger(value) || value < 0 || value >= maxExclusive) {
    throw new Error('The local reward roll is invalid.');
  }
  return value;
}

function rangeRoll(randomInt: (maxExclusive: number) => number, min: number, max: number): number {
  return min + randomBelow(randomInt, max - min + 1);
}

export function offlineExplorationChoice(
  tier: OfflineExplorationTier,
  level: number,
): OfflineExplorationChoice {
  const choice = OFFLINE_EXPLORATION_CHOICES.find((entry) => entry.tier === tier);
  if (!choice) throw new Error('Choose a valid exploration length.');
  if (!Number.isSafeInteger(level) || level < choice.unlockLevel) {
    throw new Error(`This exploration unlocks at pet level ${choice.unlockLevel}.`);
  }
  return choice;
}

export function resolveOfflineExplorationStart(
  pet: Record<string, unknown>,
  petUpdatedAt: string,
  tier: OfflineExplorationTier,
  now: string,
  explorationId: string,
  hasActiveExploration: boolean,
  randomInt: (maxExclusive: number) => number,
): OfflineExplorationStartResult {
  if (hasActiveExploration || pet.exploration != null) {
    throw new Error('This companion is already out exploring.');
  }
  const level = nonNegativeSafeInteger(pet.level, 'level');
  if (level < 1) throw new Error('The saved companion has an invalid level.');
  const choice = offlineExplorationChoice(tier, level);
  const nowMs = validDate(now, 'start time');
  const tick = resolveOfflinePetCareTick(pet, petUpdatedAt, now);
  if (tick.hungerAfter <= 20) throw new Error('Feed this companion until hunger is above 20 before exploring.');

  if (pet.injured_until != null) {
    const injuredUntil = validDate(pet.injured_until, 'recovery time');
    if (injuredUntil > nowMs) throw new Error('This companion is injured and must recover before exploring.');
  }

  const minutes = rangeRoll(randomInt, choice.minMinutes, choice.maxMinutes);
  const endsAtMs = nowMs + minutes * MINUTE_MS;
  const exploration: OfflinePetExploration = {
    id: explorationId,
    tier,
    minutes,
    requiredTaps: minutes * 20,
    taps: 0,
    startedAt: new Date(nowMs).toISOString(),
    endsAt: new Date(endsAtMs).toISOString(),
  };
  return {
    petData: {
      ...tick.petData,
      hunger: tick.hungerAfter - 10,
      exploration,
    },
    exploration,
    hungerAfter: tick.hungerAfter - 10,
    passiveXp: tick.passiveXp,
  };
}

export function resolveOfflineExplorationTap(
  pet: Record<string, unknown>,
  explorationId: string,
  tapCount: number,
): OfflineExplorationTapResult {
  if (!Number.isSafeInteger(tapCount) || tapCount < 1 || tapCount > 60) {
    throw new Error('Choose between 1 and 60 exploration taps.');
  }
  const explorationData = pet.exploration;
  if (!explorationData || typeof explorationData !== 'object' || Array.isArray(explorationData)) {
    throw new Error('This companion is not out exploring.');
  }
  const current = explorationData as Record<string, unknown>;
  if (current.id !== explorationId) throw new Error('That exploration is no longer active for this companion.');
  const minutes = nonNegativeSafeInteger(current.minutes, 'trip length');
  if (minutes < 1 || minutes > 480) throw new Error('The saved exploration has an invalid trip length.');
  if (
    typeof current.tier !== 'string'
    || !OFFLINE_EXPLORATION_CHOICES.some((choice) => choice.tier === current.tier)
  ) {
    throw new Error('The saved exploration has an invalid tier.');
  }
  validDate(current.startedAt, 'start time');
  validDate(current.endsAt, 'return time');
  const requiredTaps = current.requiredTaps == null
    ? minutes * 20
    : nonNegativeSafeInteger(current.requiredTaps, 'required taps');
  const currentTaps = current.taps == null ? 0 : nonNegativeSafeInteger(current.taps, 'saved taps');
  if (requiredTaps !== minutes * 20 || currentTaps > requiredTaps) {
    throw new Error('The saved exploration has invalid tap progress.');
  }
  const exploration: OfflinePetExploration = {
    id: explorationId,
    tier: current.tier as OfflineExplorationTier,
    minutes,
    requiredTaps,
    taps: Math.min(requiredTaps, currentTaps + tapCount),
    startedAt: String(current.startedAt ?? ''),
    endsAt: String(current.endsAt ?? ''),
  };
  return {
    petData: { ...pet, exploration },
    exploration,
  };
}

export function resolveOfflineExplorationReturn(
  pet: Record<string, unknown>,
  petUpdatedAt: string,
  now: string,
  randomInt: (maxExclusive: number) => number,
  eligibleAnimalCards: OfflineExplorationRewardCard[],
): OfflineExplorationReturnResult {
  const nowMs = validDate(now, 'return time');
  const tick = resolveOfflinePetCareTick(pet, petUpdatedAt, now);
  const explorationData = tick.petData.exploration;
  if (!explorationData || typeof explorationData !== 'object' || Array.isArray(explorationData)) {
    throw new Error('This companion is not out exploring.');
  }
  const exploration = explorationData as Record<string, unknown>;
  const endsAt = validDate(exploration.endsAt, 'return time');
  const minutes = nonNegativeSafeInteger(exploration.minutes, 'trip length');
  if (minutes < 1 || minutes > 480) throw new Error('The saved exploration has an invalid trip length.');
  const requiredTaps = exploration.requiredTaps == null
    ? minutes * 20
    : nonNegativeSafeInteger(exploration.requiredTaps, 'required taps');
  const taps = exploration.taps == null ? 0 : nonNegativeSafeInteger(exploration.taps, 'saved taps');
  if (requiredTaps !== minutes * 20 || taps > requiredTaps) {
    throw new Error('The saved exploration has invalid tap progress.');
  }
  if (nowMs < endsAt && taps < requiredTaps) {
    throw new Error('This companion is still exploring. Keep tapping or wait for the trip to finish.');
  }

  // The online rules assign a 5% injury outcome before choosing the usual trip find.
  const rewardRoll = randomBelow(randomInt, 10_000);
  const injury = rewardRoll < 500;
  let rewardKind: OfflineExplorationReturnResult['rewardKind'] = 'injury';
  let coins = 0;
  let food = 0;
  let petXp = 0;
  let accountXp = 0;
  let cardId: string | null = null;
  let cardName: string | null = null;
  let card: OfflineExplorationRewardCard | null = null;
  let injuryUntil: string | null = null;
  if (injury) {
    injuryUntil = new Date(nowMs + 2 * HOUR_MS).toISOString();
  } else {
    accountXp = minutes * 5;
    petXp = accountXp;
    if (rewardRoll < 3_160) {
      rewardKind = 'coins';
      const extra = minutes - 1;
      coins = rangeRoll(randomInt, 10 + 2 * extra, 40 + 4 * extra);
    } else if (rewardRoll < 5_440) {
      rewardKind = 'food';
      const foodBonus = Math.floor((minutes - 1) / 3);
      food = rangeRoll(randomInt, 1 + foodBonus, 4 + 2 * foodBonus);
    } else if (rewardRoll < 9_500) {
      rewardKind = 'pet_xp';
      const extra = minutes - 1;
      petXp += rangeRoll(randomInt, 20 + 2 * extra, 50 + 4 * extra);
    } else {
      if (eligibleAnimalCards.length > 0) {
        rewardKind = 'animal_card';
        card = eligibleAnimalCards[randomBelow(randomInt, eligibleAnimalCards.length)]!;
        cardId = card.cardId;
        cardName = card.name;
      } else {
        rewardKind = 'card_pool_unavailable';
      }
    }
  }

  const currentXp = nonNegativeSafeInteger(tick.petData.xp, 'Pet XP');
  const nextXp = currentXp + petXp;
  if (!Number.isSafeInteger(nextXp)) throw new Error('Pet XP exceeds the local save limit.');
  return {
    petData: {
      ...tick.petData,
      xp: nextXp,
      exploration: null,
      ...(injuryUntil ? { injured_until: injuryUntil } : {}),
    },
    rewardKind,
    coins,
    food,
    petXp,
    accountXp,
    cardId,
    cardName,
    card,
    injuryUntil,
    passiveXp: tick.passiveXp,
    hungerAfter: tick.hungerAfter,
  };
}
