import { createHash, randomInt } from 'node:crypto';
import { RARITIES, type MemoryCatalog, type MemoryPack, type CatalogRarity } from './catalog-memory';

export type RewardOwnedCard = {
  id: string; source_catalog_id: string | null; rarity: CatalogRarity; element: string;
  category: string; copies: number; is_golden: boolean; is_monochrome: boolean;
  graded: boolean; retired: boolean; has_art: boolean; starter: boolean;
  discovery_identity?: string | null;
};
export type RewardRecipient = {
  owned: RewardOwnedCard[]; graded_catalog_ids: string[]; exclude_custom: boolean;
};
export type PackCandidate = {
  catalog_id: string | null; card_id: string | null; rarity: CatalogRarity; weight: number; duplicate: boolean;
  discovery_identity?: string;
};
export type PackDrawIntent = {
  signature: string; key: string; prefer_duplicate: boolean; use_rarity: boolean;
  recipient: RewardRecipient; seed: string; counter: number; slot: number; legacy_seed: boolean;
};
export type PackDrawChoice = PackCandidate & { signature: string; total: number };

const digest = (value: string) => createHash('md5').update(value).digest('hex');

/** Matches bf_random_int's established seeded stream, including its modulo rule. */
export function seededCatalogInt(seed: string, counter: number, limit: number): number {
  if (!seed || !Number.isSafeInteger(counter) || counter < 0 || !Number.isSafeInteger(limit) ||
      limit <= 0 || limit > 2_147_483_647) throw new Error('Invalid catalog random stream.');
  return Number.parseInt(digest(`${seed}:${counter}`).slice(0, 8), 16) % limit;
}

export function packCandidates(catalog: MemoryCatalog, pack: MemoryPack, recipient: RewardRecipient): PackCandidate[] {
  if (pack.fusion_only) {
    const registry = new Map((catalog.fusions ?? []).filter(f => !f.retired).map(f => [f.identity, f]));
    const owned = new Set(recipient.owned.filter(c => c.category === 'Fusion').map(c => c.discovery_identity));
    const weight = (rarity: CatalogRarity) => pack.rarity_weights === null ? 1 :
      pack.rarity_weights[RARITIES.indexOf(rarity)] ?? 0;
    const rows: PackCandidate[] = [];
    for (const f of registry.values()) if (!owned.has(f.identity) && weight(f.rarity) > 0)
      rows.push({ catalog_id: null, card_id: null, discovery_identity: f.identity,
        rarity: f.rarity, weight: weight(f.rarity), duplicate: false });
    for (const c of recipient.owned) if (c.category === 'Fusion' && c.discovery_identity &&
      registry.has(c.discovery_identity) && c.copies < 99 && !c.is_golden && !c.is_monochrome &&
      !c.graded && weight(c.rarity) > 0) rows.push({ catalog_id: null, card_id: c.id,
        discovery_identity: c.discovery_identity, rarity: c.rarity, weight: weight(c.rarity), duplicate: true });
    return rows;
  }
  const graded = new Set(recipient.graded_catalog_ids);
  const ownedSources = new Set(recipient.owned.map(card => card.source_catalog_id).filter(Boolean));
  const eligible = new Set<string>();
  const exclusiveIds = new Set(pack.exclusive_card_ids ?? []);
  const result: PackCandidate[] = [];
  const weight = (rarity: CatalogRarity) => pack.rarity_weights === null ? 1 :
    pack.rarity_weights[RARITIES.indexOf(rarity)] ?? 0;
  for (const animal of catalog.animals) {
    if (graded.has(animal.id)) continue;
    const regular = !animal.retired && !animal.exclusive && animal.listed &&
      (!catalog.art_only || animal.has_art) && (!animal.custom || !recipient.exclude_custom);
    const exclusive = pack.key !== 'fusion' && !pack.fusion_only && animal.exclusive &&
      animal.exclusive_eligible && exclusiveIds.has(animal.id) &&
      (!animal.public_custom || !recipient.exclude_custom);
    if (!regular && !exclusive) continue;
    eligible.add(animal.id);
    const points = weight(animal.rarity);
    if (pack.key !== 'fusion' && !ownedSources.has(animal.id) &&
        (pack.element === null || pack.element === animal.element) && points > 0) {
      result.push({ catalog_id: animal.id, card_id: null, rarity: animal.rarity, weight: points, duplicate: false });
    }
  }
  for (const card of recipient.owned) {
    if (card.category !== 'Animal' || card.retired || card.copies >= 99 ||
        card.is_golden || card.is_monochrome || card.graded ||
        (pack.element !== null && card.element !== pack.element)) continue;
    const inPool = card.source_catalog_id !== null ? eligible.has(card.source_catalog_id) :
      pack.key === 'fusion' && (!catalog.art_only || card.has_art);
    const points = weight(card.rarity);
    if (inPool && points > 0) result.push({
      catalog_id: card.source_catalog_id, card_id: card.id, rarity: card.rarity, weight: points, duplicate: true,
    });
  }
  return result;
}

export function packMemoryOffer(catalog: MemoryCatalog, pack: MemoryPack, recipient: RewardRecipient, allowSpecial = false) {
  if (!allowSpecial && ['cosmetic', 'variant_pack', 'mythic_plus', 'unique'].includes(pack.key)) {
    throw new Error('This pack uses a separate reward policy.');
  }
  const candidates = packCandidates(catalog, pack, recipient);
  const fresh = candidates.filter(row => !row.duplicate);
  const duplicates = candidates.filter(row => row.duplicate);
  const copies = new Map(recipient.owned.map(row => [row.id, row.copies]));
  const capacity = duplicates.reduce((sum, row) => sum + 99 - (copies.get(row.card_id!) ?? 99), 0);
  const isStarterOnly = pack.key === 'fusion' && !recipient.owned.some(row =>
    row.category === 'Animal' && !row.starter);
  // Retain the legacy offer's extra availability gates, not just draw capacity.
  const baseReady = pack.key === 'fusion' ? capacity >= 5 : fresh.length > 0;
  const available = pack.enabled && (pack.fusion_only || baseReady) &&
    (pack.fusion_only || fresh.length >= pack.guaranteed_new_cards) &&
    (pack.key === 'mythic_plus' || capacity >= pack.guaranteed_duplicate_cards) &&
    fresh.length + capacity >= pack.card_count && !isStarterOnly;
  const percentages = (rows: PackCandidate[]) => {
    const total = rows.reduce((n, r) => n + r.weight, 0);
    return RARITIES.filter(r => rows.some(c => c.rarity === r)).map(rarity => ({ rarity,
      percentage: 100 * rows.filter(r => r.rarity === rarity).reduce((n, r) => n + r.weight, 0) / total }));
  };
  const baseAnimals = catalog.animals.filter(a => !a.retired && !a.exclusive && a.listed &&
    (!catalog.art_only || a.has_art) && (pack.element === null || a.element === pack.element));
  return {
    ...pack,
    cost: pack.fixed_cost ?? Math.ceil(catalog.rules.crate_cost * pack.cost_multiplier),
    unowned_count: fresh.length, owned_duplicate_count: duplicates.length, duplicate_capacity: capacity,
    available, unavailable_reason: available ? null : 'There are not enough eligible cards or copies to fill this pack.',
    new_card_chance: 100 - pack.duplicate_chance,
    guaranteed_new_cards: pack.fusion_only ? Math.min(pack.guaranteed_new_cards, fresh.length) : pack.guaranteed_new_cards,
    catalog_size: pack.fusion_only ? (catalog.fusions ?? []).filter(f => !f.retired &&
      (pack.rarity_weights === null || (pack.rarity_weights[RARITIES.indexOf(f.rarity)] ?? 0) > 0)).length :
      pack.key === 'fusion' ? duplicates.length : baseAnimals.length,
    odds: pack.key === 'fusion' ? percentages(duplicates) :
      [...RARITIES].sort((a, b) => (a === 'mythical' ? 6 : RARITIES.indexOf(a)) -
        (b === 'mythical' ? 6 : RARITIES.indexOf(b))).map(rarity => ({ rarity,
        percentage: pack.rarity_weights === null ? 100 * baseAnimals.filter(a => a.rarity === rarity).length /
          Math.max(baseAnimals.length, 1) : (pack.rarity_weights[RARITIES.indexOf(rarity)] ?? 0) / 100 })),
    new_rarity_odds: percentages(fresh), duplicate_rarity_odds: percentages(duplicates),
  };
}

/** Selection happens entirely in Node; PostgreSQL only validates the chosen ID.
 * Re-evaluate after each actual mint so finishes, grades and copy caps stay exact. */
export function chooseMemoryPackCard(
  catalog: MemoryCatalog, intent: PackDrawIntent, uniformIndex = (size: number) => randomInt(size),
): PackDrawChoice {
  const pack = catalog.packsByKey.get(intent.key);
  if (!pack) throw new Error('Unknown pack.');
  let candidates = packCandidates(catalog, pack, intent.recipient);
  if (!candidates.length) throw new Error('No eligible cards remain; no coins were spent.');
  if (intent.use_rarity) {
    const tiers = RARITIES.map(rarity => ({
      rarity, weight: Math.max(0, ...candidates.filter(row => row.rarity === rarity).map(row => row.weight)),
    }));
    const total = tiers.reduce((sum, tier) => sum + tier.weight, 0);
    let roll = seededCatalogInt(intent.seed, intent.counter, total);
    let selected = tiers[tiers.length - 1].rarity;
    for (const tier of tiers) {
      if (roll < tier.weight) { selected = tier.rarity; break; }
      roll -= tier.weight;
    }
    candidates = candidates.filter(row => row.rarity === selected);
    const preferred = candidates.filter(row => row.duplicate === intent.prefer_duplicate);
    if (preferred.length) candidates = preferred;
    // Existing prepaid seeds use this exact per-identity ordering.
    const chosen = intent.legacy_seed ? candidates.reduce((best, row) =>
      digest(intent.seed + (row.card_id ?? row.catalog_id)) <
      digest(intent.seed + (best.card_id ?? best.catalog_id)) ? row : best) : candidates[uniformIndex(candidates.length)];
    return { ...chosen, signature: intent.signature, total };
  }
  const preferred = candidates.filter(row => row.duplicate === intent.prefer_duplicate);
  if (preferred.length) candidates = preferred;
  const key = (r: PackCandidate) => pack.fusion_only ? `${r.discovery_identity}\0${r.card_id ?? '\uffff'}` :
    r.card_id ?? r.catalog_id!;
  candidates.sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
  const total = candidates.reduce((sum, row) => sum + row.weight, 0);
  let roll = seededCatalogInt(intent.seed, intent.counter, total);
  for (const row of candidates) {
    if (roll < row.weight) return { ...row, signature: intent.signature, total };
    roll -= row.weight;
  }
  throw new Error('Invalid weighted reward pool.');
}
