/** Shared Battle Arena deck rules: exactly 12 slots, owned-copy limits,
 * at most 4 triple-element slots and at most 2 slots per Power value (0..10). */
export const DECK_SIZE = 12;
export const MAX_PER_POWER = 2;
export const MAX_TRIPLES = 4;
export const MAX_TRIPLES_PER_RARITY = 1;
export const POWERS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export type RuleCard = { id: string; name?: string; power: number; copies: number; rarity?: string | null; tertiary_element?: string | null };
export type DeckCheck = { valid: boolean; issues: string[]; powerCounts: Record<number, number>; triples: number; total: number };

const isTriple = (c: RuleCard) => Boolean(c.tertiary_element);
const tripleRarityKey = (card: RuleCard) => card.rarity?.trim().toLowerCase() || `unknown:${card.id}`;
const owned = (c: RuleCard) => Math.max(0, Math.floor(c.copies ?? 0));

export function powerCounts(cardIds: string[], cards: RuleCard[]) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const counts: Record<number, number> = {};
  for (const id of cardIds) { const c = byId.get(id); if (c) counts[c.power] = (counts[c.power] ?? 0) + 1; }
  return counts;
}

export function validateDeck(cardIds: string[], cards: RuleCard[]): DeckCheck {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const issues: string[] = [];
  const need = new Map<string, number>();
  cardIds.forEach((id) => need.set(id, (need.get(id) ?? 0) + 1));
  if (cardIds.length !== DECK_SIZE) issues.push(`Deck has ${cardIds.length} of ${DECK_SIZE} cards.`);
  let triples = 0;
  const tripleRarityCounts = new Map<string, number>();
  for (const [id, n] of need) {
    const c = byId.get(id);
    if (!c || owned(c) < 1) { issues.push('Deck includes a card you no longer own. Remove it and choose a replacement.'); continue; }
    if (n > 1) issues.push(`${c.name ?? 'A card'} appears more than once. Arena decks use distinct cards; extra copies stay available for Fusion.`);
    if (n > owned(c)) issues.push(`${c.name ?? 'A card'} is used ${n} times but you own ${owned(c)} cop${owned(c) === 1 ? 'y' : 'ies'}.`);
    if (isTriple(c)) {
      triples += n;
      tripleRarityCounts.set(tripleRarityKey(c), (tripleRarityCounts.get(tripleRarityKey(c)) ?? 0) + n);
    }
  }
  if (triples > MAX_TRIPLES) issues.push(`${triples} triple-element slots; the limit is ${MAX_TRIPLES}.`);
  for (const [rarity, count] of tripleRarityCounts) {
    if (count > MAX_TRIPLES_PER_RARITY) issues.push(`Only one triple-element card is allowed in each rarity tier (${rarity}).`);
  }
  const counts = powerCounts(cardIds, cards);
  const over = Object.entries(counts).filter(([, n]) => n > MAX_PER_POWER).map(([p, n]) => `Power ${p} (${n}/${MAX_PER_POWER})`);
  if (over.length) issues.push(`Too many cards at ${over.join(', ')}. Max ${MAX_PER_POWER} per Power.`);
  return { valid: issues.length === 0, issues, powerCounts: counts, triples, total: cardIds.length };
}

/** Whether one more copy of `card` may be added to the current deck. */
export function addBlockReason(card: RuleCard, cardIds: string[], cards: RuleCard[]): string {
  if (cardIds.length >= DECK_SIZE) return 'Deck is full';
  const mine = cardIds.filter((id) => id === card.id).length;
  if (mine >= 1) return 'This card is already in the deck. Extra copies stay available for Fusion.';
  if (owned(card) < 1) return 'You no longer own this card';
  if ((powerCounts(cardIds, cards)[card.power] ?? 0) >= MAX_PER_POWER) return `Power ${card.power} is full`;
  if (isTriple(card)) {
    const byId = new Map(cards.map((c) => [c.id, c]));
    if (cardIds.filter((id) => { const c = byId.get(id); return c && isTriple(c); }).length >= MAX_TRIPLES) return 'Triple limit reached';
    if (cardIds.some((id) => { const c = byId.get(id); return c && isTriple(c) && tripleRarityKey(c) === tripleRarityKey(card); })) {
      return `A triple-element card is already in the ${card.rarity ?? 'same'} rarity tier`;
    }
  }
  return '';
}

type Avail = { nonTriple: Map<number, number>; triplesByRarity: Map<string, Map<number, number>> };
function availability(remaining: Map<string, number>, byId: Map<string, RuleCard>): Avail {
  const nonTriple = new Map<number, number>();
  const triplesByRarity = new Map<string, Map<number, number>>();
  for (const [id, n] of remaining) {
    if (n <= 0) continue;
    const c = byId.get(id)!;
    if (!isTriple(c)) {
      nonTriple.set(c.power, (nonTriple.get(c.power) ?? 0) + n);
      continue;
    }
    const rarity = tripleRarityKey(c);
    const byPower = triplesByRarity.get(rarity) ?? new Map<number, number>();
    byPower.set(c.power, (byPower.get(c.power) ?? 0) + n);
    triplesByRarity.set(rarity, byPower);
  }
  return { nonTriple, triplesByRarity };
}
/** Exact max slots still fillable under Power, total-triple, and per-rarity triple caps. */
function capacityOf(
  a: Avail,
  used: Map<number, number>,
  tripleBudget: number,
  usedTripleRarities: Map<string, number> = new Map(),
) {
  let base = 0;
  const remainingPowerSlots = new Map<number, number>();
  const powers = new Set([...a.nonTriple.keys(), ...[...a.triplesByRarity.values()].flatMap((byPower) => [...byPower.keys()])]);
  for (const p of powers) {
    const room = Math.max(0, MAX_PER_POWER - (used.get(p) ?? 0));
    const nt = Math.min(room, a.nonTriple.get(p) ?? 0);
    base += nt;
    remainingPowerSlots.set(p, room - nt);
  }
  const rarityOptions = [...a.triplesByRarity.keys()].filter((rarity) =>
    !(usedTripleRarities.get(rarity) ?? 0) && [...(a.triplesByRarity.get(rarity)?.keys() ?? [])].some((power) => (remainingPowerSlots.get(power) ?? 0) > 0),
  );
  function maxAdditional(index: number, budget: number): number {
    if (index >= rarityOptions.length || budget <= 0) return 0;
    const rarity = rarityOptions[index];
    let best = maxAdditional(index + 1, budget);
    for (const [power, available] of a.triplesByRarity.get(rarity) ?? []) {
      const room = remainingPowerSlots.get(power) ?? 0;
      if (available <= 0 || room <= 0) continue;
      remainingPowerSlots.set(power, room - 1);
      best = Math.max(best, 1 + maxAdditional(index + 1, budget - 1));
      remainingPowerSlots.set(power, room);
    }
    return best;
  }
  return base + maxAdditional(0, Math.min(Math.max(0, tripleBudget), MAX_TRIPLES));
}

/** Max legal deck size achievable from the collection (12 means a valid deck exists). */
export function maxLegalDeckSize(cards: RuleCard[]) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const remaining = new Map(cards.map((c) => [c.id, owned(c) > 0 ? 1 : 0]));
  return Math.min(DECK_SIZE, capacityOf(availability(remaining, byId), new Map(), MAX_TRIPLES));
}

export function insufficientDiversityMessage(cards: RuleCard[]) {
  const max = maxLegalDeckSize(cards);
  if (max >= DECK_SIZE) return '';
  const total = new Set(cards.filter((c) => owned(c) > 0).map((c) => c.id)).size;
  if (total < DECK_SIZE) return `You own ${total} distinct cards. A deck needs ${DECK_SIZE} different cards. Extra copies do not add deck slots.`;
  return `Your collection can fill only ${max} of ${DECK_SIZE} slots under the two-per-Power, four-triple, and one-triple-per-rarity rules. Collect cards at more Power values (0 to 10) to complete a deck.`;
}

function buildLegalDeck(cards: RuleCard[], initialCardIds: string[], rand: () => number): string[] | null {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const remaining = new Map(cards.map((c) => [c.id, owned(c) > 0 ? 1 : 0]));
  const used = new Map<number, number>();
  const usedTripleRarities = new Map<string, number>();
  let tripleBudget = MAX_TRIPLES;
  const deck: string[] = [];
  if (initialCardIds.length > DECK_SIZE || new Set(initialCardIds).size !== initialCardIds.length) return null;
  for (const id of initialCardIds) {
    const card = byId.get(id);
    if (!card || owned(card) < 1 || remaining.get(id) !== 1) return null;
    const nextPowerCount = (used.get(card.power) ?? 0) + 1;
    const tripleRarity = isTriple(card) ? tripleRarityKey(card) : null;
    if (nextPowerCount > MAX_PER_POWER || (isTriple(card) && (tripleBudget <= 0 || (usedTripleRarities.get(tripleRarity!) ?? 0) >= MAX_TRIPLES_PER_RARITY))) return null;
    remaining.set(id, 0);
    used.set(card.power, nextPowerCount);
    if (tripleRarity) {
      tripleBudget -= 1;
      usedTripleRarities.set(tripleRarity, (usedTripleRarities.get(tripleRarity) ?? 0) + 1);
    }
    deck.push(id);
  }
  if (capacityOf(availability(remaining, byId), used, tripleBudget, usedTripleRarities) < DECK_SIZE - deck.length) return null;
  while (deck.length < DECK_SIZE) {
    const pool: string[] = [];
    for (const [id, n] of remaining) for (let i = 0; i < n; i++) pool.push(id);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    let picked = false;
    for (const id of pool) {
      const c = byId.get(id)!;
      const tripleRarity = isTriple(c) ? tripleRarityKey(c) : null;
      if ((used.get(c.power) ?? 0) >= MAX_PER_POWER
        || (tripleRarity && (tripleBudget <= 0 || (usedTripleRarities.get(tripleRarity) ?? 0) >= MAX_TRIPLES_PER_RARITY))) continue;
      remaining.set(id, remaining.get(id)! - 1);
      used.set(c.power, (used.get(c.power) ?? 0) + 1);
      if (tripleRarity) {
        tripleBudget--;
        usedTripleRarities.set(tripleRarity, (usedTripleRarities.get(tripleRarity) ?? 0) + 1);
      }
      if (deck.length + 1 + capacityOf(availability(remaining, byId), used, tripleBudget, usedTripleRarities) >= DECK_SIZE) { deck.push(id); picked = true; break; }
      remaining.set(id, remaining.get(id)! + 1);
      used.set(c.power, used.get(c.power)! - 1);
      if (tripleRarity) {
        tripleBudget++;
        const count = usedTripleRarities.get(tripleRarity)! - 1;
        if (count === 0) usedTripleRarities.delete(tripleRarity);
        else usedTripleRarities.set(tripleRarity, count);
      }
    }
    if (!picked) return null;
  }
  return deck;
}

/** Random legal 12-card deck; returns null only when no legal deck exists. */
/** Preserve a legal partial deck and randomly fill its remaining slots. */
export function autofillLegalDeck(cards: RuleCard[], currentCardIds: string[], rand: () => number = Math.random): string[] | null {
  return buildLegalDeck(cards, currentCardIds, rand);
}

/** Create a fresh legal 12-card deck. */
export function randomLegalDeck(cards: RuleCard[], rand: () => number = Math.random): string[] | null {
  return buildLegalDeck(cards, [], rand);
}
