import { createHash, randomInt } from 'node:crypto';
import type { MemoryCatalog, MemoryPack } from './catalog-memory';
import { packMemoryOffer, chooseMemoryPackCard, type RewardRecipient } from './catalog-pack-picker';

export type OracleIntent = {
  slot: number; signature: string; policy: string; user: string | null; params: Record<string, unknown>;
  recipient: RewardRecipient; seed: string; counter: number; legacy_seed: boolean;
  claimed_variants: string[];
};
export type OracleAnswer = { signature: string; value: Record<string, unknown> | null };
export type CatalogOraclePlan = {
  offers: { normal: Record<string, unknown>; ranked: Record<string, unknown> };
  selections: Record<string, Record<string, unknown>[]>;
  available_tiers: { tiers: string[] };
};
const hash = (s: string) => createHash('md5').update(s).digest('hex');

export function illustratedCandidates(catalog: MemoryCatalog, user: RewardRecipient, rarity?: string) {
  const graded = new Set(user.graded_catalog_ids);
  const ownedBySource = new Map<string, typeof user.owned>();
  for (const card of user.owned) if (card.source_catalog_id) {
    const bucket = ownedBySource.get(card.source_catalog_id) ?? [];
    bucket.push(card);
    ownedBySource.set(card.source_catalog_id, bucket);
  }
  return catalog.animals.filter(a => !a.retired && !a.exclusive && a.listed &&
    (!catalog.art_only || a.has_art) && (!a.custom || !user.exclude_custom) && !graded.has(a.id) &&
    (rarity ? a.rarity === rarity : a.has_art) && (() => {
      const owned = (ownedBySource.get(a.id) ?? []).filter(c => !rarity || c.rarity === rarity);
      return !owned.length || owned.some(c => c.copies < 99);
    })());
}

/** Exact special-pack offer fields; no availability/odds queries are delegated
 * back to SQL. Distinct reward types deliberately have distinct selectors. */
export function specialPackOffer(catalog: MemoryCatalog, pack: MemoryPack, user: RewardRecipient, ranked = false) {
  const normal = packMemoryOffer(catalog, pack, user, true);
  if (pack.fusion_only) {
    // The canonical Fusion wrapper replaces draw availability/counts but leaves
    // these legacy display-only animal-pool fields untouched.
    const display = packMemoryOffer(catalog, { ...pack, fusion_only: false, exclusive_card_ids: [] }, user, true);
    return { ...normal, duplicate_capacity: display.duplicate_capacity,
      owned_duplicate_count: display.owned_duplicate_count, odds: display.odds,
      new_rarity_odds: display.new_rarity_odds, duplicate_rarity_odds: display.duplicate_rarity_odds };
  }
  if (pack.key === 'cosmetic' || pack.key === 'variant_pack') {
    const count = pack.key === 'cosmetic' ? cosmeticCandidates(catalog).length :
      variantCandidates(catalog, 'crate_variant').length;
    return { ...normal, card_count: 0, catalog_size: count, odds: [], reward_only: false,
      guaranteed_new_cards: 0, guaranteed_duplicate_cards: 0, duplicate_chance: 0, new_card_chance: normal.new_card_chance,
      bonus_copy_chance: 0, fusion_cell_chance: pack.key === 'cosmetic' ? 0 : pack.fusion_cell_chance,
      available: pack.enabled && count > 0,
      unavailable_reason: !pack.enabled ? 'This crate is not available right now.' : count ? null :
        pack.key === 'cosmetic' ? 'No eligible non-exclusive cosmetics are available right now.' :
          'No eligible non-exclusive variants are available right now.' };
  }
  if (pack.key === 'mythic_plus' && !ranked) return { ...normal, reward_only: true, available: false,
    unavailable_reason: 'Earn Mythic+ crates in Ranked. Open stored rewards on the Ranked page.' };
  return { ...normal, reward_only: pack.key === 'mythic_plus' };
}

export function cosmeticCandidates(catalog: MemoryCatalog) {
  return (catalog.cosmetics ?? []).filter(c => !c.exclusive && !['outline-black', 'outline-white'].includes(c.key));
}
export function variantCandidates(catalog: MemoryCatalog, policy: string, claimed: string[] = [], animated = false) {
  const unavailable = new Set(claimed);
  return (catalog.variants ?? []).filter(v => v.active && !v.retired && !v.ranked_prize &&
    !v.raid_event_id && !v.room_raid_template_id && (!catalog.art_only || v.has_art) &&
    (policy !== 'crate_variant' || !v.exclusive) &&
    (policy !== 'milestone_variant' || (v.parent_valid && (v.animal_parent || v.parent_has_card))) &&
    (policy !== 'ranked_variant' || (!v.discovered && !unavailable.has(v.id) &&
      (v.animal_parent || v.parent_has_card) && v.animated === animated)));
}

/** Build the entire request-scoped decision set from the trusted server cache.
 * SQL performs only point validation/settlement; it never scans or repeatedly
 * restarts the same action to ask for one more selection. */
export function buildCatalogOraclePlan(
  catalog: MemoryCatalog, recipient: RewardRecipient, seed: string,
  context: { fakimalClaimedIds?: readonly string[]; includeFakimals?: boolean; includeTrophies?: boolean } = {},
): CatalogOraclePlan {
  const ordered = <T extends { identity: string }>(rows: T[], tag: string) =>
    [...rows].sort((a, b) => hash(`${seed}:${tag}:${a.identity}`).localeCompare(hash(`${seed}:${tag}:${b.identity}`)));
  const offers = { normal: {} as Record<string, unknown>, ranked: {} as Record<string, unknown> };
  for (const pack of catalog.packs) {
    const available = specialPackOffer(catalog, pack, recipient);
    offers.normal[pack.key] = available;
    offers.ranked[pack.key] = specialPackOffer(catalog, pack, recipient, true);
  }
  const selections: Record<string, Record<string, unknown>[]> = {};
  selections.crate_variant = ordered(variantCandidates(catalog, 'crate_variant')
    .map(v => ({ identity: v.id, id: v.id })), 'crate_variant').map(({ id }) => ({ id }));
  for (const animated of [false, true]) {
    const key = `ranked_variant:${animated}`;
    selections[key] = ordered(variantCandidates(catalog, 'ranked_variant', [], animated)
      .map(v => ({ identity: v.id, id: v.id })), key).map(({ id }) => ({ id }));
  }
  selections.milestone_variant = ordered(variantCandidates(catalog, 'milestone_variant')
    .map(v => ({ identity: v.id, id: v.id })), 'milestone_variant').map(({ id }) => ({ id }));
  for (const policy of ['crate_cosmetic', 'global_cosmetic']) {
    selections[policy] = ordered(cosmeticCandidates(catalog).map(c => ({
      identity: `${c.kind}:${c.key}`, kind: c.kind, key: c.key,
    })), policy).map(({ kind, key }) => ({ kind, key }));
  }
  selections.care_pack = ordered([...catalog.packs].filter(p => specialPackOffer(catalog, p, recipient).available)
    .map(p => ({ identity: p.key, key: p.key })), 'care_pack').map(({ key }) => ({ key }));
  const illustrated = ordered(illustratedCandidates(catalog, recipient).map(a => ({ identity: a.id, id: a.id })), 'illustrated');
  selections.illustrated = illustrated.map(({ id }) => ({ id }));
  const tiers = ['rare', 'epic', 'legendary', 'mythical'];
  const availableTiers = tiers.filter(r => illustratedCandidates(catalog, recipient, r).length > 0);
  selections.available_tiers = [{ tiers: availableTiers }];
  for (const rarity of tiers) {
    const pool = illustratedCandidates(catalog, recipient, rarity);
    const owned = new Set(recipient.owned.map(c => c.source_catalog_id));
    const fresh = pool.filter(a => !owned.has(a.id));
    const duplicates = pool.filter(a => owned.has(a.id));
    const key = `level_card:${rarity}`;
    selections[key] = ordered([...fresh, ...duplicates].map(a => ({ identity: a.id, id: a.id })), key)
      .map(({ id }) => ({ id }));
  }
  if (context.includeFakimals) {
    const claimedFakimals = new Set(context.fakimalClaimedIds ?? []);
    const eligibleFakimals = (oneOfOne: boolean) => [...catalog.fakimalsById.values()].filter(f =>
      (f.rarity === 'one_of_one') === oneOfOne && !!f.complex_ability_id &&
      !!(f.animated_image_path || f.still_image_path || f.image_path) &&
      !claimedFakimals.has(f.id));
    for (const [key, oneOfOne] of [['fakimal:ordinary', false], ['fakimal:one_of_one', true]] as const) {
      selections[key] = ordered(eligibleFakimals(oneOfOne).map(f => ({ identity: f.id, id: f.id })), key)
        .map(({ id }) => ({ id }));
    }
  }
  if (context.includeTrophies) {
    for (const machine of catalog.trophy_machines ?? []) {
      const key = `trophy:${machine.id}`;
      selections[key] = ordered([...catalog.trophiesById.values()]
        .filter(t => t.machine_id === machine.id && t.active && t.is_public === true)
        .map(t => ({ identity: t.id, id: t.id })), key).map(({ id }) => ({ id }));
    }
  }
  return { offers, selections, available_tiers: { tiers: availableTiers } };
}

export function chooseOracleAnswer(
  catalog: MemoryCatalog, intent: OracleIntent, rejected: ReadonlySet<string> = new Set(),
  uniform = (size: number) => randomInt(size),
): OracleAnswer {
  const { policy, params, recipient } = intent;
  if (policy === 'offer') {
    const pack = catalog.packsByKey.get(String(params.key));
    if (!pack) throw new Error('Unknown pack.');
    return { signature: intent.signature, value: specialPackOffer(catalog, pack, recipient, params.ranked === true) };
  }
  if (policy === 'pack') {
    const choice = chooseMemoryPackCard(catalog, {
      ...intent, key: String(params.key), prefer_duplicate: params.duplicate === true,
      use_rarity: params.use_rarity === true,
    });
    return { signature: intent.signature, value: choice };
  }
  let candidates: { identity: string; value: Record<string, unknown> }[];
  if (policy === 'crate_cosmetic' || policy === 'global_cosmetic') {
    candidates = cosmeticCandidates(catalog).map(c => ({
      identity: `${c.kind}:${c.key}`, value: { kind: c.kind, key: c.key },
    }));
  } else if (policy.endsWith('_variant')) {
    candidates = variantCandidates(catalog, policy, intent.claimed_variants, params.animated === true)
      .map(v => ({ identity: v.id, value: { id: v.id } }));
  } else if (policy === 'illustrated' || policy === 'level_card') {
    let animals = illustratedCandidates(catalog, recipient, policy === 'level_card' && params.illustrated !== true ? String(params.rarity) : undefined);
    if (params.illustrated === true) animals = animals.filter(a => a.rarity === params.rarity);
    if (policy === 'level_card' && params.prefer_new !== false) {
      const owned = new Set(recipient.owned.map(c => c.source_catalog_id));
      const fresh = animals.filter(a => !owned.has(a.id));
      if (fresh.length) animals = fresh;
    }
    candidates = animals.map(a => ({ identity: a.id, value: { id: a.id } }));
  } else if (policy === 'available_tiers') {
    return { signature: intent.signature, value: { tiers: ['rare', 'epic', 'legendary', 'mythical']
      .filter(r => illustratedCandidates(catalog, recipient, r).length > 0) } };
  } else if (policy === 'care_pack') {
    candidates = [...catalog.packsByKey.values()].filter(p =>
      specialPackOffer(catalog, p, recipient, params.ranked === true).available)
      .map(p => ({ identity: p.key, value: { key: p.key } }));
  } else throw new Error(`Unsupported cached selection policy: ${policy}`);
  candidates = candidates.filter(c => !rejected.has(c.identity));
  if (!candidates.length) return { signature: intent.signature, value: null };
  const seeded = params.seed_order === true && !!intent.seed;
  const chosen = seeded ? candidates.reduce((best, row) =>
    hash(intent.seed + row.identity) < hash(intent.seed + best.identity) ? row : best) :
    candidates[uniform(candidates.length)];
  return { signature: intent.signature, value: chosen.value };
}
