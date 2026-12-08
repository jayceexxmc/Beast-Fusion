import type {
  OfflineRoomRaidClaimReceipt,
  OfflineRoomRaidCosmetic,
} from './data-providers/contracts';
import {
  OFFLINE_RAID_DIFFICULTIES,
  offlineRaidRewardForPlayer,
  offlineRaidStartingHp,
  type OfflineRaidDifficulty,
  type OfflineRaidDifficultyId,
  type OfflineRaidParticipant,
  type OfflineRaidRewardReceipt,
} from './offline-raid-balance';
import type { OfflineRaidTemplate } from './offline-raid-catalog';

export const OFFLINE_RAID_TAPS_PER_SQUAD_STRIKE = 40;
const BOT_NAMES = ['Mossy', 'River', 'Pebble', 'Clover', 'Comet', 'Maple', 'Bramble', 'Skye'];
const BOT_ELEMENTS = ['Air', 'Earth', 'Fire', 'Water'];

export type OfflineRaidPetSnapshot = {
  id: string;
  name: string;
  level: number;
  category: string;
  rarity: string;
  elements: string[];
};

export type OfflineRaidBot = {
  id: string;
  name: string;
  petName: string;
  petLevel: number;
  elements: string[];
  damage: number;
};

export type OfflineRoomRaidRun = {
  version: 1;
  id: string;
  templateId: string;
  difficultyId: OfflineRaidDifficultyId;
  playerPet: OfflineRaidPetSnapshot;
  bots: OfflineRaidBot[];
  maxHp: number;
  totalDamage: number;
  playerDamage: number;
  rounds: number;
  status: 'active' | 'defeated' | 'claimed';
  startedAt: string;
  claimReceipt: OfflineRoomRaidClaimReceipt | null;
};

export type OfflineRoomRaidSave = {
  version: 1;
  currentRun: OfflineRoomRaidRun | null;
  history: OfflineRoomRaidRun[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function isOfflineRoomRaidRun(value: unknown): value is OfflineRoomRaidRun {
  if (!isRecord(value) || !isRecord(value.playerPet) || !Array.isArray(value.bots)) return false;
  const pet = value.playerPet;
  const validPet = typeof pet.id === 'string'
    && typeof pet.name === 'string'
    && Number.isSafeInteger(pet.level) && Number(pet.level) >= 1
    && typeof pet.category === 'string'
    && typeof pet.rarity === 'string'
    && Array.isArray(pet.elements) && pet.elements.every((element) => typeof element === 'string');
  const validBots = value.bots.length >= 1 && value.bots.length <= 2 && value.bots.every((bot) =>
    isRecord(bot)
    && typeof bot.id === 'string'
    && typeof bot.name === 'string'
    && typeof bot.petName === 'string'
    && Number.isSafeInteger(bot.petLevel) && Number(bot.petLevel) >= 1
    && Array.isArray(bot.elements) && bot.elements.length <= 3
    && bot.elements.every((element) => typeof element === 'string')
    && Number.isSafeInteger(bot.damage) && Number(bot.damage) >= 0);
  const receipt = value.claimReceipt;
  const validReceipt = receipt == null || (isRecord(receipt)
    && isRecord(receipt.pet)
    && typeof receipt.pet.pet_id === 'string'
    && Number.isSafeInteger(receipt.balance) && Number(receipt.balance) >= 0
    && Number.isSafeInteger(receipt.totalXp) && Number(receipt.totalXp) >= 0
    && Number.isSafeInteger(receipt.accountLevel) && Number(receipt.accountLevel) >= 1
    && Number.isSafeInteger(receipt.coins) && Number(receipt.coins) >= 0
    && Number.isSafeInteger(receipt.accountXp) && Number(receipt.accountXp) >= 0
    && Number.isSafeInteger(receipt.petXp) && Number(receipt.petXp) >= 0
    && Number.isSafeInteger(receipt.fusionCells) && Number(receipt.fusionCells) >= 0
    && Number.isSafeInteger(receipt.petPills) && Number(receipt.petPills) >= 0
    && Number.isSafeInteger(receipt.levelUpCoins) && Number(receipt.levelUpCoins) >= 0
    && Number.isSafeInteger(receipt.bonusPercent) && Number(receipt.bonusPercent) >= 0
    && Array.isArray(receipt.cosmetics)
    && receipt.cosmetics.every((cosmetic) => isRecord(cosmetic)
      && typeof cosmetic.key === 'string'
      && typeof cosmetic.kind === 'string'
      && typeof cosmetic.name === 'string')
    && typeof receipt.duplicate === 'boolean');

  return value.version === 1
    && typeof value.id === 'string' && value.id.length > 0
    && typeof value.templateId === 'string'
    && ['easy', 'normal', 'hard', 'legendary', 'nightmare'].includes(String(value.difficultyId))
    && validPet && validBots
    && ['maxHp', 'totalDamage', 'playerDamage', 'rounds'].every((key) =>
      Number.isSafeInteger(value[key]) && Number(value[key]) >= 0)
    && Number(value.maxHp) > 0
    && Number(value.totalDamage) <= Number(value.maxHp)
    && Number.isSafeInteger(value.rounds) && Number(value.rounds) >= 0
    && ['active', 'defeated', 'claimed'].includes(String(value.status))
    && typeof value.startedAt === 'string' && Number.isFinite(Date.parse(value.startedAt))
    && validReceipt
    && (value.status === 'active'
      ? Number(value.totalDamage) < Number(value.maxHp) && receipt == null
      : Number(value.totalDamage) === Number(value.maxHp))
    && (value.status === 'claimed' ? receipt != null : receipt == null);
}

export function isOfflineRoomRaidSave(value: unknown): value is OfflineRoomRaidSave {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.history)) return false;
  return (value.currentRun == null || isOfflineRoomRaidRun(value.currentRun))
    && value.history.every(isOfflineRoomRaidRun);
}

function randomIndex(length: number, random: () => number): number {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new Error('The offline raid random source returned an invalid value.');
  }
  return Math.floor(value * length);
}

function difficultyFor(template: OfflineRaidTemplate): OfflineRaidDifficulty {
  const difficulty = OFFLINE_RAID_DIFFICULTIES.find((item) => item.id === template.defaultDifficultyId);
  if (!difficulty) throw new Error('This raid template has no valid admin-set difficulty.');
  return difficulty;
}

function normalizedElements(elements: string[]): string[] {
  return [...new Set(elements.map((element) => element.trim()).filter(Boolean))].slice(0, 3);
}

export function createOfflineRoomRaidRun(
  template: OfflineRaidTemplate,
  playerPet: OfflineRaidPetSnapshot,
  runId: string,
  random: () => number = Math.random,
  startedAt = new Date(),
): OfflineRoomRaidRun {
  const id = runId.trim();
  if (!id || id.length > 100) throw new Error('A local raid needs a valid run ID.');
  if (!playerPet.id.trim() || !playerPet.name.trim() || !Number.isSafeInteger(playerPet.level) || playerPet.level < 1) {
    throw new Error('Choose a valid local companion for this raid.');
  }
  if (!Number.isFinite(startedAt.getTime())) throw new Error('The local raid start time is invalid.');

  const botCount = 1 + randomIndex(2, random);
  const bots = Array.from({ length: botCount }, (_, index) => {
    const adjustment = randomIndex(7, random) - 2;
    const element = BOT_ELEMENTS[randomIndex(BOT_ELEMENTS.length, random)]!;
    return {
      id: `sim-bot-${id}-${index + 1}`,
      name: BOT_NAMES[randomIndex(BOT_NAMES.length, random)]!,
      petName: `${element} Scout`,
      petLevel: Math.max(1, playerPet.level + adjustment),
      elements: [element],
      damage: 0,
    };
  });
  const participants: OfflineRaidParticipant[] = [
    {
      playerId: 'local-player',
      petLevel: playerPet.level,
      isBot: false,
      eligibleForRewards: true,
    },
    ...bots.map((bot) => ({
      playerId: bot.id,
      petLevel: bot.petLevel,
      isBot: true,
      eligibleForRewards: false,
    })),
  ];

  return {
    version: 1,
    id,
    templateId: template.id,
    difficultyId: template.defaultDifficultyId,
    playerPet: {
      ...playerPet,
      id: playerPet.id.trim(),
      name: playerPet.name.trim(),
      category: playerPet.category.trim(),
      rarity: playerPet.rarity.trim(),
      elements: normalizedElements(playerPet.elements),
    },
    bots,
    maxHp: offlineRaidStartingHp(difficultyFor(template), participants),
    totalDamage: 0,
    playerDamage: 0,
    rounds: 0,
    status: 'active',
    startedAt: startedAt.toISOString(),
    claimReceipt: null,
  };
}

function petDamage(
  pet: Pick<OfflineRaidPetSnapshot, 'level' | 'category' | 'rarity' | 'elements'>,
  template: OfflineRaidTemplate,
): number {
  const boostCount = normalizedElements(pet.elements)
    .filter((element) => template.boostedElements.includes(element)).length;
  const base = pet.level * OFFLINE_RAID_TAPS_PER_SQUAD_STRIKE * (2 ** boostCount);
  const mythicalAnimal = pet.category === 'Animal' && ['mythic', 'mythical'].includes(pet.rarity.toLowerCase());
  return Math.max(1, Math.floor(base * (mythicalAnimal ? 1.5 : 1)));
}

export function strikeOfflineRoomRaid(
  run: OfflineRoomRaidRun,
  template: OfflineRaidTemplate,
): OfflineRoomRaidRun {
  if (run.status !== 'active' || run.templateId !== template.id) {
    throw new Error('This local raid is not accepting more squad strikes.');
  }
  const playerDamage = petDamage(run.playerPet, template);
  const nextBots = run.bots.map((bot) => ({
    ...bot,
    damage: bot.damage + petDamage({
      level: bot.petLevel,
      category: 'Animal',
      rarity: 'Uncommon',
      elements: bot.elements,
    }, template),
  }));
  const botDamage = nextBots.reduce((total, bot) => total + bot.damage, 0)
    - run.bots.reduce((total, bot) => total + bot.damage, 0);
  const totalDamage = Math.min(run.maxHp, run.totalDamage + playerDamage + botDamage);
  return {
    ...run,
    bots: nextBots,
    totalDamage,
    playerDamage: run.playerDamage + playerDamage,
    rounds: run.rounds + 1,
    status: totalDamage >= run.maxHp ? 'defeated' : 'active',
  };
}

export function offlineRoomRaidRewardPreview(
  run: OfflineRoomRaidRun,
  template: OfflineRaidTemplate,
): (OfflineRaidRewardReceipt & {
  petPills: number;
  cosmetics: OfflineRoomRaidCosmetic[];
}) | null {
  if (run.templateId !== template.id) throw new Error('The saved raid template does not match this run.');
  const difficulty = difficultyFor(template);
  const roster: OfflineRaidParticipant[] = [
    {
      playerId: 'local-player',
      petLevel: run.playerPet.level,
      isBot: false,
      eligibleForRewards: true,
    },
    ...run.bots.map((bot) => ({
      playerId: bot.id,
      petLevel: bot.petLevel,
      isBot: true,
      eligibleForRewards: false,
    })),
  ];
  const reward = offlineRaidRewardForPlayer(difficulty, roster, 'local-player');
  if (!reward) return null;
  return {
    ...reward,
    petPills: template.petPills,
    cosmetics: template.cosmetics.map(({ key, kind, name }) => ({ key, kind, name })),
  };
}

export function offlineRoomRaidReward(
  run: OfflineRoomRaidRun,
  template: OfflineRaidTemplate,
): ReturnType<typeof offlineRoomRaidRewardPreview> {
  if (run.status !== 'defeated') return null;
  return offlineRoomRaidRewardPreview(run, template);
}

export function attachOfflineRoomRaidClaim(
  run: OfflineRoomRaidRun,
  receipt: OfflineRoomRaidClaimReceipt,
): OfflineRoomRaidRun {
  if (run.status !== 'defeated' || run.claimReceipt) {
    throw new Error('Only an unclaimed local raid victory can receive a reward receipt.');
  }
  return { ...run, status: 'claimed', claimReceipt: receipt };
}
