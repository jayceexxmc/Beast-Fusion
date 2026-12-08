import { careFeedXp } from './care-feed-xp';

const HOUR_MS = 60 * 60 * 1000;

export type OfflineCareFeedResult = {
  petData: Record<string, unknown>;
  foodConsumed: number;
  feedXp: number;
  passiveXp: number;
  xpAfter: number;
  hungerAfter: number;
};

export type OfflineCareCleanResult = {
  petData: Record<string, unknown>;
  rewardKind: 'coins' | 'fusion_cell' | 'extra_xp';
  coins: number;
  fusionCells: number;
  accountXp: number;
  petXp: number;
  passiveXp: number;
};

function nonNegativeSafeInteger(value: unknown, field: string): number {
  const normalized = Number(value);
  if (!Number.isSafeInteger(normalized) || normalized < 0) {
    throw new Error(`The saved companion has an invalid ${field}.`);
  }
  return normalized;
}

function timestamp(value: unknown, fallback: string, field: string): number {
  const candidate = typeof value === 'string' ? value : fallback;
  const result = Date.parse(candidate);
  if (!Number.isFinite(result)) throw new Error(`The saved companion has an invalid ${field} time.`);
  return result;
}

function careLevelReward(base: number, level: number): number {
  const reward = (BigInt(base) * (100n + BigInt(level))) / 100n;
  if (reward > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Care Den rewards exceed the local save limit.');
  }
  return Number(reward);
}

function randomBelow(randomInt: (maxExclusive: number) => number, maxExclusive: number): number {
  const value = randomInt(maxExclusive);
  if (!Number.isSafeInteger(value) || value < 0 || value >= maxExclusive) {
    throw new Error('The local reward roll is invalid.');
  }
  return value;
}

export function resolveOfflinePetCareTick(
  currentPet: Record<string, unknown>,
  petUpdatedAt: string,
  now: string,
): { petData: Record<string, unknown>; passiveXp: number; hungerAfter: number } {
  const level = nonNegativeSafeInteger(currentPet.level, 'level');
  if (level < 1) throw new Error('The saved companion has an invalid level.');
  const currentXp = nonNegativeSafeInteger(currentPet.xp, 'Pet XP');
  const currentHunger = currentPet.hunger == null
    ? 100
    : nonNegativeSafeInteger(currentPet.hunger, 'hunger');
  if (currentHunger > 100) throw new Error('The saved companion has invalid hunger.');

  const nowMs = timestamp(now, now, 'current');
  const lastTickMs = timestamp(currentPet.last_tick, petUpdatedAt, 'passive XP');
  const elapsedXpHours = Math.max(0, Math.floor((nowMs - lastTickMs) / HOUR_MS));
  const passiveXp = elapsedXpHours * 10;
  if (!Number.isSafeInteger(passiveXp)) throw new Error('Passive Pet XP exceeds the local save limit.');

  const hungerUpdatedAtMs = timestamp(currentPet.hunger_updated_at, petUpdatedAt, 'hunger');
  const elapsedHungerHours = Math.max(0, Math.floor((nowMs - hungerUpdatedAtMs) / HOUR_MS));
  const hungerLoss = elapsedHungerHours * 10;
  if (!Number.isSafeInteger(hungerLoss)) throw new Error('Hunger decay exceeds the local save limit.');
  const hungerAfter = Math.max(0, currentHunger - hungerLoss);
  const nextTickMs = lastTickMs + elapsedXpHours * HOUR_MS;
  const nextHungerUpdatedAtMs = hungerAfter === 0
    ? nowMs
    : hungerUpdatedAtMs + elapsedHungerHours * HOUR_MS;
  const petData = {
    ...currentPet,
    level,
    xp: currentXp + passiveXp,
    hunger: hungerAfter,
    last_tick: new Date(nextTickMs).toISOString(),
    hunger_updated_at: new Date(nextHungerUpdatedAtMs).toISOString(),
  };
  if (!Number.isSafeInteger(petData.xp)) {
    throw new Error('Passive Pet XP exceeds the local save limit.');
  }
  return { petData, passiveXp, hungerAfter };
}

export function resolveOfflineCareFeed(
  currentPet: Record<string, unknown>,
  petUpdatedAt: string,
  quantity: number,
  availableFood: number,
  now: string,
  hasActiveExploration: boolean,
): OfflineCareFeedResult {
  if (hasActiveExploration) {
    throw new Error('Finish the active exploration before feeding this companion.');
  }
  const foodAvailable = nonNegativeSafeInteger(availableFood, 'food balance');
  const foodConsumed = nonNegativeSafeInteger(quantity, 'food quantity');
  if (foodConsumed < 1) throw new Error('Choose at least one food item.');
  if (foodConsumed > foodAvailable) {
    throw new Error('There is not enough local food for that feeding.');
  }

  const tick = resolveOfflinePetCareTick(currentPet, petUpdatedAt, now);
  const hungerAfter = Math.min(100, tick.hungerAfter + foodConsumed * 10);
  const feedXp = careFeedXp(foodConsumed);
  const xpAfter = Number(tick.petData.xp) + feedXp;
  if (!Number.isSafeInteger(feedXp) || !Number.isSafeInteger(xpAfter)) {
    throw new Error('Pet XP exceeds the local save limit.');
  }
  const petData = {
    ...tick.petData,
    xp: xpAfter,
    hunger: hungerAfter,
  };

  return { petData, foodConsumed, feedXp, passiveXp: tick.passiveXp, xpAfter, hungerAfter };
}

export function resolveOfflineCareClean(
  currentPet: Record<string, unknown>,
  petUpdatedAt: string,
  now: string,
  hasActiveExploration: boolean,
  randomInt: (maxExclusive: number) => number,
): OfflineCareCleanResult {
  if (hasActiveExploration) {
    throw new Error('Finish the active exploration before cleaning this companion.');
  }
  const nowMs = timestamp(now, now, 'current');
  if (currentPet.last_clean_at != null) {
    const lastCleanAt = timestamp(currentPet.last_clean_at, petUpdatedAt, 'cleaning cooldown');
    if (nowMs - lastCleanAt < HOUR_MS) {
      throw new Error('This companion can be cleaned once per hour.');
    }
  }

  const tick = resolveOfflinePetCareTick(currentPet, petUpdatedAt, now);
  const level = nonNegativeSafeInteger(tick.petData.level, 'level');
  const roll = randomBelow(randomInt, 100);
  let rewardKind: OfflineCareCleanResult['rewardKind'];
  let coins = 0;
  let fusionCells = 0;
  let baseAccountXp = 25;
  let basePetXp = 10;
  if (roll < 90) {
    rewardKind = 'coins';
    coins = careLevelReward(25 + randomBelow(randomInt, 76), level);
  } else if (roll < 95) {
    rewardKind = 'fusion_cell';
    fusionCells = careLevelReward(1, level);
  } else {
    rewardKind = 'extra_xp';
    baseAccountXp = 75;
    basePetXp = 60;
  }

  const accountXp = careLevelReward(baseAccountXp, level);
  const petXp = careLevelReward(basePetXp, level);
  const xpAfter = Number(tick.petData.xp) + petXp;
  if (!Number.isSafeInteger(xpAfter)) throw new Error('Pet XP exceeds the local save limit.');
  return {
    petData: { ...tick.petData, xp: xpAfter, last_clean_at: new Date(nowMs).toISOString() },
    rewardKind,
    coins,
    fusionCells,
    accountXp,
    petXp,
    passiveXp: tick.passiveXp,
  };
}
