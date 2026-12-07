import assert from 'node:assert/strict';
import test from 'node:test';
import type { CardRecord, Rarity } from '@/lib/beast-db';
import { asComplexCard, complexDeckAdditionBlockReason, complexDeckIssues, complexTripleFusionBlockReason, filterComplexModeDecks } from './decks';

test('Roguelite floor match decks are hidden from Complex Mode deck lists', () => {
  const decks = [
    { id: 'standard', name: 'My Complex Deck' },
    { id: 'rogue-floor', name: 'Roguelite Floor 22' },
    { id: 'custom-name', name: 'Roguelite Floor favorites' },
  ];
  assert.deepEqual(filterComplexModeDecks(decks).map((deck) => deck.id), ['standard', 'custom-name']);
});

function card(id: string, rarity: Rarity, copies = 1, ability = 'herd'): CardRecord {
  return {
    id,
    owner_id: 'player',
    name: `Card ${id}`,
    image_path: null,
    element: 'Water',
    power: 4,
    category: 'Animal',
    description: null,
    recipe: null,
    copies,
    crop_x: null,
    crop_y: null,
    created_at: '2026-01-01T00:00:00.000Z',
    rarity,
    complex_ability_id: ability,
  };
}

const rarities: Rarity[] = [
  'common', 'common', 'common',
  'uncommon', 'uncommon', 'uncommon',
  'rare', 'rare', 'rare',
  'epic', 'epic', 'epic',
  'legendary', 'legendary',
  'mythical', 'mythical',
];

test('Complex Mode card conversion requires an eligible rarity and saved ability', () => {
  assert.equal(asComplexCard(card('eligible', 'common'))?.abilityId, 'herd');
  assert.equal(asComplexCard(card('no-ability', 'common', 1, 'none'))?.abilityId, 'none');
  assert.equal(asComplexCard(card('exclusive', 'one_of_one')), null);
  assert.equal(asComplexCard(card('missing-ability', 'common', 1, 'unknown_ability')), null);
  assert.equal(asComplexCard({ ...card('fakimal', 'common'), category: 'Fakimal' })?.category, 'Fakimal');
  assert.equal(asComplexCard({ ...card('one-of-one', 'one_of_one', 1, 'freeze'), category: 'Fakimal' })?.rarity, 'one_of_one');
  assert.equal(asComplexCard({ ...card('wrong-freeze', 'common', 1, 'freeze'), category: 'Animal' }), null);
  assert.equal(asComplexCard({ ...card('fakimal-ability', 'common', 1, 'nip_the_bud'), category: 'Fakimal' })?.abilityId, 'nip_the_bud');
  assert.equal(asComplexCard(card('wrong-fakimal-ability', 'common', 1, 'nip_the_bud')), null);
});

test('the no-ability filter finds cards without counting an ability limit', async () => {
  const { filterAndSortComplexCardPool, EMPTY_COMPLEX_CARD_FILTERS } = await import('./deck-builder');
  const cards = [card('none', 'common', 1, 'none'), card('herd', 'common')];
  assert.deepEqual(
    filterAndSortComplexCardPool(cards, { ...EMPTY_COMPLEX_CARD_FILTERS, ability: 'none' }, 'name').map((item) => item.id),
    ['none'],
  );
});

test('a legal 16-card rarity distribution passes local deck validation', () => {
  const cards = rarities.map((rarity, index) => card(String(index), rarity));
  assert.deepEqual(complexDeckIssues(cards.map((item) => item.id), cards), []);
});

test('Hoard is limited to one card in drafts and saved decks', () => {
  const cards = rarities.map((rarity, index) => card(String(index), rarity));
  cards[0] = { ...cards[0], complex_ability_id: 'hoard' };
  cards[1] = { ...cards[1], complex_ability_id: 'hoard' };
  assert.match(complexDeckIssues(cards.map((item) => item.id), cards).join(' '), /Hoard is limited to 1 per deck/);

  const candidate = card('extra-hoard', 'rare', 1, 'hoard');
  assert.match(
    complexDeckAdditionBlockReason([cards[0].id], candidate, [...cards, candidate]) ?? '',
    /Hoard is limited to 1 per deck/,
  );
  assert.equal(complexDeckAdditionBlockReason([], candidate, [candidate]), null);
});

test('triple-element Fusions are limited to one per rarity tier without reducing rarity capacity', () => {
  const cards = rarities.map((rarity, index) => card(String(index), rarity));
  const tripleIndexes = [0, 3, 6, 9, 12, 14];
  for (const index of tripleIndexes) {
    cards[index] = { ...cards[index], category: 'Fusion', element: 'Air', secondary_element: 'Water', tertiary_element: 'Earth' };
  }
  assert.deepEqual(complexDeckIssues(cards.map((item) => item.id), cards), []);
  const duplicateCommon = { ...cards[1], category: 'Fusion' as const, element: 'Air', secondary_element: 'Water', tertiary_element: 'Earth' };
  assert.match(complexTripleFusionBlockReason([cards[0].id], duplicateCommon, cards) ?? '', /common rarity tier/);

  cards[1] = duplicateCommon;
  assert.match(complexDeckIssues(cards.map((item) => item.id), cards).join(' '), /Only one triple-element Fusion is allowed in the common rarity tier/);
});

test('deck validation rejects wrong size, unowned cards, and too many copies', () => {
  const cards = rarities.map((rarity, index) => card(String(index), rarity));
  assert.match(complexDeckIssues(cards.slice(0, 15).map((item) => item.id), cards)[0], /exactly 16/);
  assert.match(complexDeckIssues([...cards.slice(0, 15).map((item) => item.id), 'not-owned'], cards)[0], /owned Animal, Fusion, or Fakimal/);

  const singleCopyDeck = cards.map((item) => item.id);
  singleCopyDeck[15] = cards[0].id;
  assert.match(complexDeckIssues(singleCopyDeck, cards)[0], /cannot contain duplicate cards/);
});

test('duplicate physical cards are rejected even when multiple copies are owned', () => {
  const cards = rarities.map((rarity, index) => card(String(index), rarity, index === 0 ? 2 : 1));
  const ids = cards.map((item) => item.id);
  ids[15] = ids[0];
  assert.match(complexDeckIssues(ids, cards)[0], /cannot contain duplicate cards/);
  assert.match(complexDeckAdditionBlockReason(cards.slice(0, 1).map((item) => item.id), cards[0], cards) ?? '', /already in the deck/);
});

test('adding a card is blocked when it exceeds a rarity or ability cap', () => {
  const cards = rarities.map((rarity, index) => card(String(index), rarity, 1, index < 4 ? 'tithe' : 'herd'));
  const fourthCommon = card('fourth-common', 'common');
  const fifthCommon = card('fifth-common', 'common');
  const rarityDraft = [...cards.slice(0, 3).map((item) => item.id), fourthCommon.id];
  assert.match(complexDeckAdditionBlockReason(rarityDraft, fifthCommon, [...cards, fourthCommon, fifthCommon]) ?? '', /rarity limit/);
  assert.equal(complexDeckAdditionBlockReason(rarityDraft.slice(1), fifthCommon, [...cards, fourthCommon, fifthCommon]), null);
  assert.equal(complexDeckAdditionBlockReason(cards.slice(0, 3).map((item) => item.id), fourthCommon, [...cards, fourthCommon]), null);
  const abilityDraft = cards.filter((item) => item.complex_ability_id === 'tithe').slice(0, 4).map((item) => item.id);
  assert.match(complexDeckAdditionBlockReason(abilityDraft, card('fifth-tithe', 'rare', 1, 'tithe'), [...cards, card('fifth-tithe', 'rare', 1, 'tithe')]) ?? '', /Tithe is limited to 4/);
  assert.equal(complexDeckAdditionBlockReason(abilityDraft.slice(1), card('fifth-tithe', 'rare', 1, 'tithe'), [...cards, card('fifth-tithe', 'rare', 1, 'tithe')]), null);

  const agileCards = cards.map((item, index) => index < 3 ? { ...item, complex_ability_id: 'agile' } : item);
  const agileDraft = agileCards.slice(0, 2).map((item) => item.id);
  assert.match(
    complexDeckAdditionBlockReason(agileDraft, agileCards[2], agileCards) ?? '',
    /Agile is limited to 2/,
  );
  assert.equal(complexDeckAdditionBlockReason(agileDraft.slice(1), agileCards[2], agileCards), null);

  const mirageCards = [
    card('mirage-one', 'common', 1, 'mirage'),
    card('mirage-two', 'rare', 1, 'mirage'),
  ];
  assert.match(
    complexDeckAdditionBlockReason([mirageCards[0].id], mirageCards[1], mirageCards) ?? '',
    /Mirage is limited to 1 per deck/,
  );
});

test('Complex Mode decks allow two Mythical cards but block a third', () => {
  const cards = rarities.map((rarity, index) => card(String(index), rarity));
  const thirdMythic = card('third-mythic', 'mythical');
  const mythicIds = cards.filter((item) => item.rarity === 'mythical').map((item) => item.id);
  assert.equal(complexDeckAdditionBlockReason(mythicIds.slice(0, 1), thirdMythic, [...cards, thirdMythic]), null);
  assert.match(
    complexDeckAdditionBlockReason([...mythicIds, thirdMythic.id], card('fourth-mythic', 'mythical'), [...cards, thirdMythic, card('fourth-mythic', 'mythical')]) ?? '',
    /at most 2 Mythical cards/,
  );
  cards[12] = { ...thirdMythic, id: 'third-mythic-in-deck' };
  const overCapIds = rarities.map((_, index) => cards[index].id);
  assert.match(complexDeckIssues(overCapIds, cards).join(' '), /at most 2 Mythical cards/i);
});

test('Complex Mode decks allow one Golden and one Monochrome card, but not duplicates', () => {
  const cards = rarities.map((rarity, index) => card(String(index), rarity));
  cards[0] = { ...cards[0], is_golden: true };
  cards[1] = { ...cards[1], is_monochrome: true };
  assert.deepEqual(complexDeckIssues(cards.map((item) => item.id), cards), []);

  const extraGolden = card('extra-golden', 'uncommon');
  extraGolden.is_golden = true;
  assert.match(
    complexDeckAdditionBlockReason([cards[0].id], extraGolden, [...cards, extraGolden]) ?? '',
    /only one Golden card/i,
  );
  const extraMonochrome = card('extra-monochrome', 'uncommon');
  extraMonochrome.is_monochrome = true;
  assert.match(
    complexDeckAdditionBlockReason([cards[1].id], extraMonochrome, [...cards, extraMonochrome]) ?? '',
    /only one Monochrome card/i,
  );
  assert.equal(complexDeckAdditionBlockReason([], extraMonochrome, [extraMonochrome]), null);

  cards[2] = { ...cards[2], is_golden: true };
  assert.match(complexDeckIssues(cards.map((item) => item.id), cards).join(' '), /at most one Golden card/i);
});

test('Tithe can appear four times in a Complex Mode deck but not five', () => {
  const cards = rarities.map((rarity, index) => card(String(index), rarity, 1, index < 4 ? 'tithe' : 'herd'));
  assert.deepEqual(complexDeckIssues(cards.map((item) => item.id), cards), []);

  cards[4] = { ...cards[4], complex_ability_id: 'tithe' };
  assert.match(complexDeckIssues(cards.map((item) => item.id), cards)[0], /tithe is limited to 4 per deck/i);
});
