import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createRogueliteDeckDraft,
  rogueliteDeckAdditionBlockReason,
  rogueliteDeckIssues,
  rogueliteRarityLimit,
  rogueliteSavedDeckBlockReason,
  uniqueRogueliteCardIds,
  uniqueRogueliteSourceCards,
} from './roguelite-deck-rules';
import { COMPLEX_ABILITIES } from './complex-mode/rules';

const deckRarities = [
  'common', 'common', 'common',
  'uncommon', 'uncommon', 'uncommon',
  'rare', 'rare', 'rare',
  'epic', 'epic', 'epic',
  'legendary', 'legendary', 'mythical', 'mythical',
];
const cards = Array.from({ length: 24 }, (_, index) => ({
  id: `card-${index}`,
  name: `Card ${index}`,
  rarity: deckRarities[index % deckRarities.length],
  elements: ['Air'],
  complex_ability_id: index === 22 ? 'mimicry' : index === 23 ? 'mimicry' : index === 15 ? 'protector' : 'herd',
  category: 'Animal',
  run_copies: 2,
}));

test('Roguelite rarity caps change after 10 and 20 victories', () => {
  assert.equal(rogueliteRarityLimit(0), 5);
  assert.equal(rogueliteRarityLimit(9), 5);
  assert.equal(rogueliteRarityLimit(10), 4);
  assert.equal(rogueliteRarityLimit(19), 4);
  assert.equal(rogueliteRarityLimit(20), 3);
});

test('deck rules allow the Mythical baseline and apply its fourth-card bonus correctly', () => {
  const base = cards.slice(0, 16);
  const legal = base.map((card, index) => index >= 3 && index < 6 ? { ...card, rarity: 'common' } : card);
  assert.deepEqual(rogueliteDeckIssues(legal.map((card) => card.id), legal, 0), []);

  const overBonus = legal.map((card, index) => index === 6 ? { ...card, rarity: 'common' } : card);
  assert(rogueliteDeckIssues(overBonus.map((card) => card.id), overBonus, 0).some((issue) => issue.includes('rarity')));

  const makeMythicalDeck = (mythicalCount: number, commonCount: number) => {
    let index = 0;
    let mythicalAbilityIndex = 0;
    const mythicalAbilities = ['herd', 'protector', 'sprayer', 'nullified', 'grouper'];
    const assignments = [
      ...Array.from({ length: mythicalCount }, () => 'mythical'),
      ...Array.from({ length: commonCount }, () => 'common'),
      ...Array.from({ length: 16 - mythicalCount - commonCount }, (_, next) =>
        next % 2 === 0 ? 'rare' : 'epic'),
    ];
    return base.map((card) => {
      const rarity = assignments[index++]!;
      return {
        ...card,
        rarity,
        complex_ability_id: rarity === 'mythical'
          ? mythicalAbilities[mythicalAbilityIndex++]!
          : card.complex_ability_id,
      };
    });
  };

  const threeMythics = makeMythicalDeck(3, 5);
  assert.deepEqual(rogueliteDeckIssues(threeMythics.map((card) => card.id), threeMythics, 0), []);

  const fourMythics = makeMythicalDeck(4, 4);
  assert.deepEqual(rogueliteDeckIssues(fourMythics.map((card) => card.id), fourMythics, 10), []);

  const twoBonusRarities = makeMythicalDeck(4, 6);
  assert(rogueliteDeckIssues(twoBonusRarities.map((card) => card.id), twoBonusRarities, 0)
    .some((issue) => issue.includes('one chosen rarity')));

  const fiveMythics = makeMythicalDeck(5, 4);
  assert(rogueliteDeckIssues(fiveMythics.map((card) => card.id), fiveMythics, 0)
    .some((issue) => issue.includes('at most 4 Mythical')));
});

test('run decks and collections keep one representative per source card', () => {
  const firstCopy = { ...cards[0]!, id: 'copy-one', source_card_id: 'source-one', copy_number: 1 };
  const upgradedCopy = {
    ...cards[0]!,
    id: 'copy-two',
    source_card_id: 'source-one',
    copy_number: 2,
    run_modifier: { power: 3 },
  };
  assert.deepEqual(
    uniqueRogueliteSourceCards([firstCopy, upgradedCopy]).map((card) => card.id),
    ['copy-two'],
    'when no copy is already selected, prefer the copy with retained upgrades',
  );
  assert.deepEqual(
    uniqueRogueliteSourceCards([firstCopy, upgradedCopy], ['copy-one']).map((card) => card.id),
    ['copy-one'],
    'keep a copy already present in the edited deck',
  );
  assert.deepEqual(uniqueRogueliteCardIds(['copy-one', 'copy-two'], [firstCopy, upgradedCopy]), ['copy-one']);

  const duplicateSourceCard = { ...cards[0]!, id: 'duplicate-source-copy', source_card_id: cards[0]!.id };
  const duplicateDeck = cards.slice(0, 16).map((card) => card.id);
  duplicateDeck[1] = duplicateSourceCard.id;
  assert.match(
    rogueliteDeckIssues(duplicateDeck, [...cards, duplicateSourceCard], 0)[0] ?? '',
    /duplicate cards/i,
  );
});

test('adding a fourth Mythical is allowed only while its rarity bonus is available', () => {
  const mythicalAbilities = ['herd', 'protector', 'nullified', 'sprayer', 'grouper'];
  const roster = cards.map((card, index) => ({
    ...card,
    rarity: index < 4 ? 'mythical' : index < 8 ? 'common' : index < 12 ? 'rare' : 'epic',
    complex_ability_id: index < 4 ? mythicalAbilities[index]! : card.complex_ability_id,
  }));
  const beforeFourthMythical = ['card-0', 'card-1', 'card-2', ...Array.from({ length: 12 }, (_, i) => `card-${i + 4}`)];
  assert.equal(beforeFourthMythical.length, 15);
  assert.equal(rogueliteDeckAdditionBlockReason(beforeFourthMythical, roster[3], roster, 0), null);

  const alreadyFourMythicals = ['card-0', 'card-1', 'card-2', 'card-3', ...Array.from({ length: 11 }, (_, i) => `card-${i + 4}`)];
  const fifthMythical = { ...roster[15], rarity: 'mythical', complex_ability_id: mythicalAbilities[4]! };
  const updatedRoster = [...roster, { ...cards[24 % cards.length], ...fifthMythical, id: 'extra-mythical' }];
  assert.match(
    rogueliteDeckAdditionBlockReason(alreadyFourMythicals, updatedRoster[updatedRoster.length - 1], updatedRoster, 0) ?? '',
    /at most 4 Mythical/i,
  );
});

test('at a four-card cap, only one rarity may take the fifth-card bonus', () => {
  const rarityForIndex = (index: number) => {
    if (index < 5 || index === 16) return 'common';
    if (index < 9 || index === 15) return 'uncommon';
    if (index < 11) return 'rare';
    if (index < 13) return 'epic';
    if (index === 13) return 'legendary';
    if (index === 14) return 'mythical';
    return 'rare';
  };
  const roster = cards.map((card, index) => ({ ...card, rarity: rarityForIndex(index) }));

  const selectedBeforeBonus = [
    ...Array.from({ length: 4 }, (_, index) => `card-${index}`),
    ...Array.from({ length: 4 }, (_, index) => `card-${index + 5}`),
    'card-9', 'card-10', 'card-11', 'card-12', 'card-13', 'card-14',
  ];
  assert.equal(selectedBeforeBonus.length, 14);
  assert.equal(
    rogueliteDeckAdditionBlockReason(selectedBeforeBonus, roster[16], roster, 10),
    null,
    'the first selected rarity may take its fifth card',
  );

  const selectedWithBonus = [...selectedBeforeBonus, 'card-4'];
  assert.match(
    rogueliteDeckAdditionBlockReason(selectedWithBonus, roster[15], roster, 10) ?? '',
    /rarity/i,
    'a fifth card in a second rarity must be blocked',
  );
});

test('the same identity, remaining ability limits, and finish limits are rejected', () => {
  assert.match(
    rogueliteDeckAdditionBlockReason(['card-0'], cards[0], cards, 0) ?? '',
    /each card only once/i,
  );
  const abilityDeck = [...cards.slice(0, 14), { ...cards[22] }, { ...cards[23] }];
  assert.deepEqual(rogueliteDeckIssues(abilityDeck.map((card) => card.id), abilityDeck, 0), []);
  const threeGeysers = cards.slice(0, 16).map((card, index) => ({
    ...card,
    complex_ability_id: index < 3 ? 'geyser' : 'herd',
  }));
  assert(rogueliteDeckIssues(threeGeysers.map((card) => card.id), threeGeysers, 0)
    .some((issue) => issue.includes('Geyser is limited')));
  const finishCards = cards.slice(0, 16).map((card, index) => ({
    ...card,
    is_golden: index < 2,
  }));
  assert(rogueliteDeckIssues(finishCards.map((card) => card.id), finishCards, 0)
    .some((issue) => issue.includes('at most one Golden')));
});

test('a Rogue Run deck allows only one Mythical card per ability', () => {
  const legalDeck = cards.slice(0, 16).map((card, index) => ({
    ...card,
    rarity: index === 14 || index === 15 ? 'mythical' : card.rarity,
    complex_ability_id: index === 14 ? 'herd' : index === 15 ? 'protector' : card.complex_ability_id,
  }));
  assert.deepEqual(rogueliteDeckIssues(legalDeck.map((card) => card.id), legalDeck, 0), []);

  const duplicateMythicAbility = legalDeck.map((card, index) => index === 15
    ? { ...card, complex_ability_id: 'herd' }
    : card);
  assert.match(
    rogueliteDeckIssues(duplicateMythicAbility.map((card) => card.id), duplicateMythicAbility, 0)[0] ?? '',
    /Only one Mythical card with Herd/i,
  );

  const duplicateAbilityOnNonMythics = legalDeck.map((card, index) => index === 14 || index === 15
    ? { ...card, rarity: 'common', complex_ability_id: 'mimicry' }
    : card);
  assert.deepEqual(
    rogueliteDeckIssues(duplicateAbilityOnNonMythics.map((card) => card.id), duplicateAbilityOnNonMythics, 0),
    [],
  );
});

test('auto-fill and randomize build unique legal 16-card decks', () => {
  const draft = createRogueliteDeckDraft(cards, [], 'randomize', () => 0.42, 16, 0);
  assert.equal(draft.length, 16);
  assert.equal(new Set(draft).size, 16);
  assert.deepEqual(rogueliteDeckIssues(draft, cards, 0), []);

  const filled = createRogueliteDeckDraft(cards, ['card-0', 'card-0'], 'fill', () => 0.2, 16, 0);
  assert.equal(filled.length, 16);
  assert.equal(new Set(filled).size, 16);
  assert.deepEqual(rogueliteDeckIssues(filled, cards, 0), []);
});

test('auto-fill replaces the fewest picks when a 15-card deck has no legal last card', () => {
  const limitedAbility = COMPLEX_ABILITIES.find((ability) => ability.deckLimit === 1);
  assert(limitedAbility, 'a single-copy ability is needed for this regression fixture');
  const rarityMix = [
    ...Array.from({ length: 6 }, () => 'common'),
    ...Array.from({ length: 3 }, () => 'uncommon'),
    ...Array.from({ length: 2 }, () => 'rare'),
    ...Array.from({ length: 2 }, () => 'epic'),
    ...Array.from({ length: 2 }, () => 'legendary'),
    'common',
    'legendary',
  ];
  const deadEndCards = rarityMix.map((rarity, index) => ({
    id: `dead-end-${index}`,
    name: `Dead End ${index}`,
    rarity,
    elements: ['Air'],
    complex_ability_id: index === 0 || index === 16 ? limitedAbility.id : 'herd',
    category: 'Animal',
  }));
  const originalIds = deadEndCards.slice(0, 15).map((card) => card.id);

  assert.match(
    rogueliteDeckAdditionBlockReason(originalIds, deadEndCards[15]!, deadEndCards, 0) ?? '',
    /chosen rarity allowed 6/i,
  );
  assert.match(
    rogueliteDeckAdditionBlockReason(originalIds, deadEndCards[16]!, deadEndCards, 0) ?? '',
    /limited to 1 per deck/i,
  );

  const completed = createRogueliteDeckDraft(deadEndCards, originalIds, 'fill', () => 0, 16, 0);
  assert.equal(completed.length, 16);
  assert.equal(new Set(completed.map((id) => deadEndCards.find((card) => card.id === id)?.id)).size, 16);
  assert(!completed.includes(originalIds[0]!), 'the conflicting card is replaced');
  assert(completed.includes(deadEndCards[15]!.id));
  assert(completed.includes(deadEndCards[16]!.id));
  assert.deepEqual(rogueliteDeckIssues(completed, deadEndCards, 0), []);
});

test('one-of-one Fakimals remain outside rarity counts', () => {
  const fakimalAbilities = COMPLEX_ABILITIES.slice(0, 16);
  const fakimals = Array.from({ length: 16 }, (_, index) => ({
    id: `fakimal-${index}`,
    name: `Fakimal ${index}`,
    rarity: 'one_of_one',
    elements: ['Earth'],
    complex_ability_id: fakimalAbilities[index].id,
    category: 'Fakimal',
  }));
  assert.deepEqual(rogueliteDeckIssues(fakimals.map((card) => card.id), fakimals, 20), []);
});

test('a pre-existing deck rule issue does not block adding an otherwise legal sixteenth Fakimal', () => {
  const rarities = [
    'common', 'common', 'common', 'uncommon', 'uncommon',
    'rare', 'rare', 'rare', 'epic', 'legendary', 'legendary',
    'mythical', 'mythical', 'mythical', 'mythical',
  ];
  const deck = rarities.map((rarity, index) => ({
    id: `existing-${index}`,
    name: `Existing ${index}`,
    rarity,
    elements: ['Earth'],
    complex_ability_id: rarity === 'mythical'
      ? ['herd', 'protector', 'sprayer', 'herd'][index - 11]!
      : 'mimicry',
    category: 'Animal',
    run_copies: 1,
  }));
  const fakimal = {
    id: 'caos',
    name: 'Caos',
    rarity: 'one_of_one',
    elements: ['Air'],
    complex_ability_id: 'comet_strike',
    category: 'Fakimal',
    run_copies: 1,
  };
  const selectedIds = deck.map((card) => card.id);

  assert(
    rogueliteDeckIssues(selectedIds, deck, 0).some((issue) => /Only one Mythical card/i.test(issue)),
    'the 15-card draft should include the existing Mythical ability conflict',
  );
  assert.equal(
    rogueliteDeckAdditionBlockReason(selectedIds, fakimal, [...deck, fakimal], 0),
    null,
    'the existing Mythical-ability issue should remain visible, but must not disable an unrelated 1/1 card',
  );
});

test('saved Rogue Run decks are eligible as Main only when complete and valid', () => {
  const validIds = createRogueliteDeckDraft(cards, [], 'randomize', () => 0.42, 16, 0);
  assert.equal(rogueliteSavedDeckBlockReason({ copy_ids: validIds }, cards, 0), null);
  assert.match(
    rogueliteSavedDeckBlockReason({ copy_ids: validIds.slice(0, 15) }, cards, 0) ?? '',
    /15 of 16 cards/,
  );

  const invalidIds = [...validIds];
  invalidIds[15] = invalidIds[0]!;
  assert.match(
    rogueliteSavedDeckBlockReason({ copy_ids: invalidIds }, cards, 0) ?? '',
    /duplicate cards/i,
  );
});
