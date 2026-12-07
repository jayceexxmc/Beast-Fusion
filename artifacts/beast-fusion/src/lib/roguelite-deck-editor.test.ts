import assert from 'node:assert/strict';
import test from 'node:test';
import { FAKIMAL_ABILITIES } from './complex-mode/rules';
import { createRogueliteDeckDraft, rogueliteRunUpgradeLabels, sortRogueliteEditorCards } from './roguelite-deck-editor';
import { rogueliteDeckIssues } from './roguelite-deck-rules';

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
  complex_ability_id: index === 22 || index === 23 ? 'mimicry' : 'herd',
  category: 'Animal',
  run_copies: 2,
}));

test('fill keeps only unique eligible picks and respects run deck rules', () => {
  const draft = createRogueliteDeckDraft(cards, ['card-0', 'card-0', 'card-1'], 'fill', () => 0);
  assert.equal(draft.length, 16);
  assert.equal(new Set(draft).size, 16);
  assert.equal(draft[0], 'card-0');
  assert.equal(draft[1], 'card-1');
  assert.deepEqual(rogueliteDeckIssues(draft, cards, 0), []);
});

test('randomize replaces picks with a legal, unique run deck', () => {
  const draft = createRogueliteDeckDraft(cards, ['card-0'], 'randomize', () => 0);
  assert.equal(draft.length, 16);
  assert.equal(new Set(draft).size, 16);
  assert.deepEqual(rogueliteDeckIssues(draft, cards, 0), []);
});

test('deck pool sorts by availability and deck membership', () => {
  const sortable = [
    { ...cards[0], id: 'weak', name: 'Weak', run_copies: 4 },
    { ...cards[1], id: 'strong', name: 'Strong', run_copies: 3 },
    { ...cards[2], id: 'picked', name: 'Picked', run_copies: 2 },
  ];
  const selectedCounts = { picked: 1, strong: 1 };

  assert.deepEqual(
    sortRogueliteEditorCards(sortable, 'available', selectedCounts).map((card) => card.id),
    ['weak', 'picked', 'strong'],
  );
  assert.deepEqual(
    sortRogueliteEditorCards(sortable, 'in-deck', selectedCounts).map((card) => card.id),
    ['picked', 'strong', 'weak'],
  );
});

test('run deck upgrade summary shows the exact power count and all changed traits', () => {
  assert.deepEqual(rogueliteRunUpgradeLabels({
    rarity: 'common',
    elements: ['Air'],
    complex_ability_id: 'herd',
    run_modifier: { power: 4, ability_id: 'grouper', rarity: 'epic', elements: ['Air', 'Water'] },
  }), [
    '+4 Power upgrades',
    'Ability changed to Grouper',
    'Rarity upgraded to Epic',
    'Added element: Water',
  ]);
  assert.deepEqual(rogueliteRunUpgradeLabels({
    rarity: 'common',
    elements: ['Air'],
    complex_ability_id: 'herd',
    run_modifier: { power: 1 },
  }), ['+1 Power upgrade']);
  assert.deepEqual(rogueliteRunUpgradeLabels({
    rarity: 'common',
    elements: ['Air'],
    complex_ability_id: 'herd',
  }), []);
});

test('fill returns a legal partial deck rather than inventing card identities', () => {
  const limited = cards.slice(0, 8);
  const draft = createRogueliteDeckDraft(limited, [], 'fill', () => 0);
  assert.equal(draft.length, 8);
  assert.equal(new Set(draft).size, 8);
  assert.deepEqual(rogueliteDeckIssues(draft, limited, 0).filter((issue) => !issue.includes('exactly 16')), []);
});

test('Fakimal-only abilities are allowed on Fakimals and invalid on Animals', () => {
  const freeze = FAKIMAL_ABILITIES.find((ability) => ability.fakimalOnly)!;
  const fakimal = Array.from({ length: 16 }, (_, index) => ({
    id: `fakimal-${index}`,
    name: `Fakimal ${index}`,
    rarity: 'one_of_one',
    elements: ['Earth'],
    complex_ability_id: freeze.id,
    category: 'Fakimal',
  }));
  assert.deepEqual(rogueliteDeckIssues(fakimal.map((card) => card.id), fakimal, 20), []);
  const animal = fakimal.map((card, index) => index === 0
    ? { ...card, category: 'Animal', rarity: 'common' }
    : card);
  assert(rogueliteDeckIssues(animal.map((card) => card.id), animal, 20).some((issue) => issue.includes('reserved for Fakimals')));
});
