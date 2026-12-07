type Ingredient = { id: string; element?: string | null };
type RecipeCheck = { exists: boolean };
type RecipeChecker = (parentIds: string[]) => Promise<RecipeCheck>;

const MAX_RANDOM_CHECKS = 32;
const CHECKS_PER_BATCH = 4;

function combinationCount(n: number, k: number): number {
  if (k > n) return 0;
  if (k === 2) return n * (n - 1) / 2;
  return n * (n - 1) * (n - 2) / 6;
}

function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function sampleIds(ids: string[], count: 2 | 3): string[] {
  const pool = [...ids];
  for (let i = 0; i < count; i += 1) {
    const j = i + Math.floor(Math.random() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

function randomRecipeCandidates(cards: Ingredient[], count: 2 | 3): string[][] {
  const ids = [...new Set(cards.map(card => card.id))];
  const total = combinationCount(ids.length, count);
  if (!total) return [];

  // When there are few combinations, enumerate them so a usable undiscovered
  // recipe is not missed just because random sampling repeated a known recipe.
  if (total <= MAX_RANDOM_CHECKS) {
    const all: string[][] = [];
    if (count === 2) {
      for (let a = 0; a < ids.length; a += 1) {
        for (let b = a + 1; b < ids.length; b += 1) all.push([ids[a], ids[b]]);
      }
    } else {
      for (let a = 0; a < ids.length; a += 1) {
        for (let b = a + 1; b < ids.length; b += 1) {
          for (let c = b + 1; c < ids.length; c += 1) all.push([ids[a], ids[b], ids[c]]);
        }
      }
    }
    return shuffled(all);
  }

  const result: string[][] = [];
  const seen = new Set<string>();
  const maxAttempts = MAX_RANDOM_CHECKS * 12;
  for (let attempt = 0; attempt < maxAttempts && result.length < MAX_RANDOM_CHECKS; attempt += 1) {
    const candidate = sampleIds(ids, count);
    const key = [...candidate].sort().join(':');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(candidate);
  }
  return result;
}

function distinctElementRecipeCandidates(cards: Ingredient[], count: 2 | 3): string[][] {
  const seenIds = new Set<string>();
  const groupsByElement = new Map<string, string[]>();
  for (const card of cards) {
    const element = card.element?.trim().toLowerCase();
    if (!element || seenIds.has(card.id)) continue;
    seenIds.add(card.id);
    const group = groupsByElement.get(element) ?? [];
    group.push(card.id);
    groupsByElement.set(element, group);
  }

  const groups = [...groupsByElement.values()];
  if (groups.length < count) return [];
  const groupCombinations: string[][][] = [];
  if (count === 2) {
    for (let a = 0; a < groups.length; a += 1) {
      for (let b = a + 1; b < groups.length; b += 1) groupCombinations.push([groups[a], groups[b]]);
    }
  } else {
    for (let a = 0; a < groups.length; a += 1) {
      for (let b = a + 1; b < groups.length; b += 1) {
        for (let c = b + 1; c < groups.length; c += 1) groupCombinations.push([groups[a], groups[b], groups[c]]);
      }
    }
  }

  const candidateCount = groupCombinations.reduce(
    (total, combination) => total + combination.reduce((product, group) => product * group.length, 1),
    0,
  );
  if (candidateCount <= MAX_RANDOM_CHECKS) {
    const candidates: string[][] = [];
    const appendProducts = (combination: string[][], index = 0, selected: string[] = []) => {
      if (index === combination.length) {
        candidates.push(selected);
        return;
      }
      for (const id of combination[index]) appendProducts(combination, index + 1, [...selected, id]);
    };
    for (const combination of groupCombinations) appendProducts(combination);
    return shuffled(candidates);
  }

  const candidates: string[][] = [];
  const seenRecipes = new Set<string>();
  const maxAttempts = MAX_RANDOM_CHECKS * 12;
  for (let attempt = 0; attempt < maxAttempts && candidates.length < MAX_RANDOM_CHECKS; attempt += 1) {
    const combination = groupCombinations[Math.floor(Math.random() * groupCombinations.length)];
    const candidate = combination.map(group => group[Math.floor(Math.random() * group.length)]);
    const key = [...candidate].sort().join(':');
    if (seenRecipes.has(key)) continue;
    seenRecipes.add(key);
    candidates.push(candidate);
  }
  return candidates;
}

/** Samples owned spare ingredients and returns a recipe not yet globally discovered. */
export async function findRandomUndiscoveredRecipe(
  cards: Ingredient[],
  count: 2 | 3,
  checkRecipe: RecipeChecker,
  distinctElements = false,
): Promise<string[] | null> {
  if (distinctElements) {
    const availableElements = new Set(cards.map(card => card.element?.trim().toLowerCase()).filter(Boolean));
    if (availableElements.size < count) return null;
  }
  const candidates = distinctElements
    ? distinctElementRecipeCandidates(cards, count)
    : randomRecipeCandidates(cards, count);
  for (let start = 0; start < candidates.length; start += CHECKS_PER_BATCH) {
    const batch = candidates.slice(start, start + CHECKS_PER_BATCH);
    const checks = await Promise.all(batch.map(async parentIds => ({
      parentIds,
      result: await checkRecipe(parentIds),
    })));
    const match = checks.find(check => !check.result.exists);
    if (match) return match.parentIds;
  }
  return null;
}
