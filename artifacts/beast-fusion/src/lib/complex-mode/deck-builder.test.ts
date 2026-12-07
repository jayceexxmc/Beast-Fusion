import assert from 'node:assert/strict';
import test from 'node:test';
import type { CardRecord, Rarity } from '@/lib/beast-db';
import { asComplexCard } from './decks';
import {
  COMPLEX_CARD_PAGE_SIZE,
  complexAutoFillMode,
  buildSynergyComplexDeck,
  EMPTY_COMPLEX_CARD_FILTERS,
  filterAndSortComplexCardPool,
  paginateComplexCardPool,
  scoreComplexDeckSynergy,
  uniqueComplexCardPool,
} from './deck-builder';
import { COMPLEX_ABILITIES, COMPLEX_ABILITIES_ALPHABETICAL, COMPLEX_RARITIES } from './rules';
import { complexDeckIssues } from './decks';

function card(
  id: string,
  rarity: Rarity,
  category: 'Animal' | 'Fusion' | 'Fakimal' = 'Animal',
  element: 'Air' | 'Water' | 'Earth' = 'Water',
  ability = 'herd',
  copies = 1,
): CardRecord {
  return {
    id,
    owner_id: 'player',
    name: `Card ${id}`,
    image_path: null,
    element,
    power: 4,
    category,
    description: null,
    recipe: category === 'Fusion' ? { parents: [] } : null,
    copies,
    crop_x: null,
    crop_y: null,
    created_at: '2026-01-01T00:00:00.000Z',
    rarity,
    complex_ability_id: ability,
  };
}

function legalPool() {
  const rarityCounts: [Rarity, number][] = [
    ['common', 3], ['uncommon', 3], ['rare', 3],
    ['epic', 3], ['legendary', 2], ['mythical', 2],
  ];
  const pool: CardRecord[] = [];
  let index = 0;
  for (const [rarity, count] of rarityCounts) {
    for (let i = 0; i < count; i++) {
      const elements = ['Water', 'Air', 'Earth'] as const;
      const abilities = ['supporter', 'synergy_link', 'healer', 'herd', 'carrion', 'forager'];
      pool.push(card(
        String(index),
        rarity,
        index % 3 === 0 ? 'Fusion' : 'Animal',
        elements[index % elements.length],
        abilities[index % abilities.length],
      ));
      index++;
    }
  }
  return pool;
}

test('card pool filters by rarity, type, element, and ability, then sorts with name tie-breaks', () => {
  const cards = [
    card('Z-water', 'rare', 'Animal', 'Water', 'herd'),
    card('A-water', 'rare', 'Fusion', 'Water', 'herd'),
    card('Air-healer', 'epic', 'Animal', 'Air', 'healer'),
  ];
  const filtered = filterAndSortComplexCardPool(cards, {
    ...EMPTY_COMPLEX_CARD_FILTERS,
    rarity: 'rare',
    type: 'Animal',
    element: 'Water',
    ability: 'herd',
  }, 'name');
  assert.deepEqual(filtered.map((item) => item.id), ['Z-water']);
  assert.deepEqual(filterAndSortComplexCardPool(cards, EMPTY_COMPLEX_CARD_FILTERS, 'rarity').map((item) => item.id), [
    'A-water', 'Z-water', 'Air-healer',
  ]);
  assert.deepEqual(filterAndSortComplexCardPool(cards, EMPTY_COMPLEX_CARD_FILTERS, 'rarity-desc').map((item) => item.id), [
    'Air-healer', 'A-water', 'Z-water',
  ]);
  assert.deepEqual(uniqueComplexCardPool([cards[0], { ...cards[0] }, cards[1]]).map((item) => item.id), ['Z-water', 'A-water']);
});

test('ability filters and ability sorting are alphabetical by display name', () => {
  assert.deepEqual(
    COMPLEX_ABILITIES_ALPHABETICAL.map((ability) => ability.name),
    [...COMPLEX_ABILITIES].map((ability) => ability.name).sort((left, right) => left.localeCompare(right)),
  );
  const cards = [
    card('herd', 'common', 'Animal', 'Water', 'herd'),
    card('agile', 'common', 'Animal', 'Water', 'agile'),
    card('sprayer', 'common', 'Animal', 'Water', 'sprayer'),
  ];
  assert.deepEqual(filterAndSortComplexCardPool(cards, EMPTY_COMPLEX_CARD_FILTERS, 'ability').map((item) => item.id), [
    'agile', 'herd', 'sprayer',
  ]);
});

test('Fakimal-only ability filters stay separate from regular ability filters', () => {
  const cards = [
    card('regular', 'rare', 'Animal', 'Water', 'herd'),
    card('fakimal-one', 'rare', 'Fakimal', 'Earth', 'nip_the_bud'),
    card('fakimal-two', 'epic', 'Fakimal', 'Air', 'tidal_splash'),
  ];
  const fakimalCards = filterAndSortComplexCardPool(cards, {
    ...EMPTY_COMPLEX_CARD_FILTERS,
    ability: 'fakimal',
  }, 'name');
  assert.deepEqual(fakimalCards.map((item) => item.id), ['fakimal-one', 'fakimal-two']);
  const specificAbility = filterAndSortComplexCardPool(cards, {
    ...EMPTY_COMPLEX_CARD_FILTERS,
    ability: 'tidal_splash',
  }, 'name');
  assert.deepEqual(specificAbility.map((item) => item.id), ['fakimal-two']);
});

test('Complex Mode card pool pages contain at most twenty cards and clamp safely', () => {
  const cards = Array.from({ length: 43 }, (_, index) => `card-${index}`);
  const first = paginateComplexCardPool(cards, 0);
  const second = paginateComplexCardPool(cards, 1);
  const last = paginateComplexCardPool(cards, 2);
  const pastEnd = paginateComplexCardPool(cards, 99);
  assert.equal(COMPLEX_CARD_PAGE_SIZE, 20);
  assert.equal(first.items.length, 20);
  assert.equal(second.items.length, 20);
  assert.equal(last.items.length, 3);
  assert.equal(first.start, 0);
  assert.equal(second.start, 20);
  assert.equal(last.end, 43);
  assert.equal(pastEnd.page, 2);
  assert.deepEqual([...first.items, ...second.items, ...last.items], cards);
});

test('auto-fill keeps current picks and creates a legal 16-card deck', () => {
  const cards = legalPool();
  const selected = cards.slice(0, 2).map((item) => item.id);
  const result = buildSynergyComplexDeck(cards, selected, 'fill', () => 0.5);
  assert.ok(result.cardIds);
  assert.deepEqual(result.cardIds.slice(0, selected.length), selected);
  assert.equal(result.cardIds.length, 16);
  assert.deepEqual(complexDeckIssues(result.cardIds, cards), []);
});

test('auto-fill and partial drafts enforce the two-Mythical-card cap', () => {
  const cards = legalPool();
  const thirdMythic = card('extra-mythical-1', 'mythical');
  const fourthMythic = card('extra-mythical-2', 'mythical');
  cards.push(thirdMythic, fourthMythic);

  const result = buildSynergyComplexDeck(cards, [], 'randomize', () => 0.5);
  assert.ok(result.cardIds);
  assert.deepEqual(complexDeckIssues(result.cardIds, cards), []);
  assert.equal(result.cardIds.filter((id) => cards.find((item) => item.id === id)?.rarity === 'mythical').length, 2);

  const mythicIds = cards.filter((item) => item.rarity === 'mythical').slice(0, 3).map((item) => item.id);
  const overCapDraft = buildSynergyComplexDeck(cards, mythicIds, 'fill', () => 0.5);
  assert.equal(overCapDraft.cardIds, null);
  assert.match(overCapDraft.reason, /2-Mythical-card deck limit/);
});

test('auto-fill uses each distinct card once even when copies and repeated rows exist', () => {
  const cards = legalPool().map((item) => ({ ...item, copies: 4 }));
  cards.push({ ...cards[0] });
  const result = buildSynergyComplexDeck(cards, [], 'randomize', () => 0.5);
  assert.ok(result.cardIds);
  assert.equal(new Set(result.cardIds).size, 16);
  assert.deepEqual(complexDeckIssues(result.cardIds, cards), []);
});

test('randomize keeps triple-element Fusions to one per rarity tier', () => {
  const cards = legalPool().map((item, index) => [0, 1, 3, 6, 9, 12, 14].includes(index)
    ? { ...item, category: 'Fusion' as const, element: 'Air' as const, secondary_element: 'Water' as const, tertiary_element: 'Earth' as const }
    : item);
  cards.push(card('common-filler', 'common'));

  const result = buildSynergyComplexDeck(cards, [], 'randomize', () => 0.5);
  assert.ok(result.cardIds);
  assert.deepEqual(complexDeckIssues(result.cardIds, cards), []);
  const tripleCounts = new Map<string, number>();
  for (const id of result.cardIds) {
    const selected = cards.find((item) => item.id === id)!;
    if (selected.category === 'Fusion' && selected.tertiary_element) {
      tripleCounts.set(selected.rarity!, (tripleCounts.get(selected.rarity!) ?? 0) + 1);
    }
  }
  assert([...tripleCounts.values()].every((count) => count <= 1));
});

test('auto-fill switches to a fresh synergistic deck when the current draft is full', () => {
  const cards = legalPool();
  const existing = buildSynergyComplexDeck(cards, [], 'randomize', () => 0.25);
  assert.ok(existing.cardIds);
  assert.equal(complexAutoFillMode(15), 'fill');
  assert.equal(complexAutoFillMode(16), 'randomize');
  const next = buildSynergyComplexDeck(cards, existing.cardIds!, complexAutoFillMode(existing.cardIds!.length), () => 0.75);
  assert.ok(next.cardIds);
  assert.equal(next.cardIds.length, 16);
  assert.deepEqual(complexDeckIssues(next.cardIds, cards), []);
});

test('randomize starts a new draft without mutating the supplied picks', () => {
  const cards = legalPool();
  const selected = ['unowned'];
  const result = buildSynergyComplexDeck(cards, selected, 'randomize', () => 0.25);
  assert.ok(result.cardIds);
  assert.equal(result.cardIds.length, 16);
  assert.deepEqual(complexDeckIssues(result.cardIds, cards), []);
  assert.deepEqual(selected, ['unowned']);
});

test('deck builder returns a useful reason when no legal rarity profile exists', () => {
  const cards = Array.from({ length: 16 }, (_, index) => card(String(index), 'common'));
  const result = buildSynergyComplexDeck(cards, [], 'randomize', () => 0.5);
  assert.equal(result.cardIds, null);
  assert.match(result.reason, /legal 16-card rarity mix/);
});

test('synergy score prefers shared elements and compatible ability groups', () => {
  const supportive = [
    asComplexCard(card('link', 'common', 'Animal', 'Water', 'synergy_link'))!,
    asComplexCard(card('support', 'uncommon', 'Fusion', 'Water', 'supporter'))!,
  ];
  const unrelated = [
    asComplexCard(card('link', 'common', 'Animal', 'Air', 'synergy_link'))!,
    asComplexCard(card('blast', 'uncommon', 'Fusion', 'Earth', 'blast'))!,
  ];
  assert.ok(scoreComplexDeckSynergy(supportive) > scoreComplexDeckSynergy(unrelated));
});

test('auto-fill recognizes ability combinations used by boss archetypes', () => {
  const plagueTheme = [
    asComplexCard(card('venom', 'common', 'Animal', 'Water', 'venomous'))!,
    asComplexCard(card('sting', 'uncommon', 'Animal', 'Water', 'sting'))!,
  ];
  const mixedTheme = [
    asComplexCard(card('venom', 'common', 'Animal', 'Water', 'venomous'))!,
    asComplexCard(card('soar', 'uncommon', 'Animal', 'Water', 'soar'))!,
  ];
  assert.ok(scoreComplexDeckSynergy(plagueTheme) > scoreComplexDeckSynergy(mixedTheme));
});

test('randomizer respects a one-per-deck ability limit', () => {
  const cards = legalPool();
  const limited = COMPLEX_ABILITIES.find((ability) => ability.deckLimit === 1)!;
  for (let index = 0; index < 3; index++) {
    cards[index].complex_ability_id = limited.id;
  }
  cards.push(card('extra-common-1', 'common', 'Animal', 'Water', 'healer'));
  cards.push(card('extra-common-2', 'common', 'Animal', 'Air', 'supporter'));
  const result = buildSynergyComplexDeck(cards, [], 'randomize', () => 0.5);
  assert.ok(result.cardIds);
  assert.deepEqual(complexDeckIssues(result.cardIds, cards), []);
  const abilityCount = result.cardIds.filter((id) => cards.find((item) => item.id === id)?.complex_ability_id === limited.id).length;
  assert.equal(abilityCount, 1);
  assert.equal(COMPLEX_RARITIES.length, 6);
});

test('randomizer limits Hoard to one card per deck', () => {
  const cards = legalPool();
  for (let index = 0; index < 3; index += 1) {
    cards[index].complex_ability_id = 'hoard';
  }
  cards.push(card('extra-common-1', 'common', 'Animal', 'Water', 'healer'));
  cards.push(card('extra-common-2', 'common', 'Animal', 'Air', 'supporter'));
  const result = buildSynergyComplexDeck(cards, [], 'randomize', () => 0.5);
  assert.ok(result.cardIds);
  assert.deepEqual(complexDeckIssues(result.cardIds, cards), []);
  assert.equal(
    result.cardIds.filter((id) => cards.find((item) => item.id === id)?.complex_ability_id === 'hoard').length,
    1,
  );
});
