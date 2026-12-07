import assert from 'node:assert/strict';
import { autofillLegalDeck, randomLegalDeck, validateDeck, maxLegalDeckSize, addBlockReason, insufficientDiversityMessage, MAX_TRIPLES, type RuleCard } from './deck-rules';

let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// Exactly 6 powers x 2 slots, with triple traps: triples must not crowd out the only fills.
const tight: RuleCard[] = [];
for (let p = 0; p < 6; p++) {
  tight.push({ id: `n${p}`, power: p, copies: 2 });
  tight.push({ id: `t${p}`, power: p, copies: 3, rarity: ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'][p], tertiary_element: 'Air' });
}
tight.push({ id: 'n0-extra', power: 0, copies: 2 });
tight.push({ id: 'n1-extra', power: 1, copies: 2 });
tight.push({ id: 'x7', power: 7, copies: 1 });
for (let i = 0; i < 300; i++) {
  const d = randomLegalDeck(tight, rand);
  assert.ok(d, 'should always fill when feasible');
  assert.equal(d!.length, 12);
  assert.equal(new Set(d).size, 12, 'extra copies never create extra deck slots');
  assert.ok(validateDeck(d!, tight).valid, validateDeck(d!, tight).issues.join(';'));
}
const partialPick = randomLegalDeck(tight, rand)!.slice(0, 5);
const autoFilled = autofillLegalDeck(tight, partialPick, rand);
assert.ok(autoFilled, 'Auto-fill should complete a legal partial deck when possible');
assert.deepEqual(autoFilled!.slice(0, partialPick.length), partialPick, 'Auto-fill keeps the player’s selected cards');
assert.ok(validateDeck(autoFilled!, tight).valid);
assert.equal(autofillLegalDeck(tight, [partialPick[0], partialPick[0]], rand), null, 'Auto-fill does not silently repair duplicate selections');
assert.equal(autofillLegalDeck(tight, ['missing-card'], rand), null, 'Auto-fill does not silently discard stale selections');
// The four-triple budget still respects the two-per-Power cap.
const budget: RuleCard[] = [
  ...Array.from({ length: 5 }, (_, p) => ({ id: `a${p}`, power: p, copies: 2 })),
  ...Array.from({ length: 5 }, (_, p) => ({ id: `b${p}`, power: p, copies: 3 })),
  { id: 'tt', power: 9, copies: 4, tertiary_element: 'Earth' },
  { id: 'tt2', power: 9, copies: 2 },
];
assert.equal(maxLegalDeckSize(budget), 12);
for (let i = 0; i < 100; i++) assert.equal(randomLegalDeck(budget, rand)?.length, 12);
const tripleCards: RuleCard[] = [
  ...Array.from({ length: 6 }, (_, index) => ({
    id: `triple-${index}`,
    power: index % 5,
    copies: 1,
    rarity: ['common', 'uncommon', 'rare', 'epic', 'legendary', 'common'][index],
    tertiary_element: 'Air',
  })),
  ...[4, 5, 6, 7, 8, 9, 10, 4, 5, 6].map((power, i) => ({ id: `filler-${i}`, power, copies: 1 })),
];
const fourTripleDeck = ['triple-0', 'triple-1', 'triple-2', 'triple-3', ...tripleCards.filter(card => card.id.startsWith('filler-')).slice(0, 8).map(card => card.id)];
assert.ok(validateDeck(fourTripleDeck, tripleCards).valid);
assert.equal(addBlockReason(tripleCards[4], ['triple-0', 'triple-1', 'triple-2', 'triple-3'], tripleCards), 'Triple limit reached');
const fiveTripleDeck = ['triple-0', 'triple-1', 'triple-2', 'triple-3', 'triple-4', ...tripleCards.filter(card => card.id.startsWith('filler-')).slice(0, 7).map(card => card.id)];
assert.ok(validateDeck(fiveTripleDeck, tripleCards).issues.some(issue => issue.includes(`limit is ${MAX_TRIPLES}`)));
assert.match(addBlockReason(tripleCards[5], ['triple-0'], tripleCards), /already in the common rarity tier/i);
const twoTriplesInSameTier = ['triple-0', 'triple-5', ...tripleCards.filter(card => card.id.startsWith('filler-')).slice(0, 10).map(card => card.id)];
assert.ok(validateDeck(twoTriplesInSameTier, tripleCards).issues.some(issue => issue.includes('Only one triple-element card')));
for (const generated of [
  randomLegalDeck(tripleCards, () => 0.5),
  autofillLegalDeck(tripleCards, ['triple-0'], () => 0.5),
]) {
  assert.ok(generated);
  assert.deepEqual(validateDeck(generated, tripleCards).issues, []);
  const rarityCounts = new Map<string, number>();
  for (const id of generated) {
    const selected = tripleCards.find((card) => card.id === id)!;
    if (selected.tertiary_element) rarityCounts.set(selected.rarity!, (rarityCounts.get(selected.rarity!) ?? 0) + 1);
  }
  assert([...rarityCounts.values()].every((count) => count <= 1));
}
// Infeasible: only 5 distinct cards; extra copies cannot fill the other slots.
const thin: RuleCard[] = Array.from({ length: 5 }, (_, p) => ({ id: `b${p}`, power: p, copies: 5 }));
assert.equal(maxLegalDeckSize(thin), 5);
assert.equal(randomLegalDeck(thin, rand), null);
// Validation flags legacy over-cap decks.
assert.ok(!validateDeck(['b0', 'b0', 'b0', 'b1', 'b1', 'b2', 'b2', 'b3', 'b3', 'b4', 'b4', 'b4'], thin).valid);
assert.match(addBlockReason(thin[0], ['b0'], thin), /already in the deck/);

// Multiple owned copies do not increase Simple Mode deck capacity or eligibility.
const manyCopies: RuleCard[] = Array.from({ length: 6 }, (_, power) => ({ id: `many-${power}`, power, copies: 99 }));
assert.equal(maxLegalDeckSize(manyCopies), 6);
assert.equal(randomLegalDeck(manyCopies, rand), null);
assert.match(insufficientDiversityMessage(manyCopies), /6 distinct cards/);

// A stale saved slot is invalid but can be removed and replaced to repair the roster.
const repairCards: RuleCard[] = Array.from({ length: 13 }, (_, index) => ({
  id: `repair-${index}`,
  power: Math.floor(index / 2),
  copies: 3,
}));
repairCards[12].power = 6;
const savedBeforeRetirement = repairCards.slice(0, 12).map((card) => card.id);
const staleDeck = [...savedBeforeRetirement];
staleDeck[5] = 'retired-card-id';
assert.match(validateDeck(staleDeck, repairCards).issues.join(' '), /no longer own/);
const repairedDeck = staleDeck.filter((id) => id !== 'retired-card-id');
repairedDeck.push(repairCards[12].id);
assert.equal(repairedDeck.length, 12);
assert.ok(validateDeck(repairedDeck, repairCards).valid);

// Legacy decks can contain duplicate IDs even when the player owns many copies.
const duplicateDeck = [...savedBeforeRetirement];
duplicateDeck[11] = duplicateDeck[0];
assert.match(validateDeck(duplicateDeck, repairCards).issues.join(' '), /distinct cards/);
assert.match(addBlockReason(repairCards[0], [repairCards[0].id], repairCards), /already in the deck/);
console.log('deck-rules ok');
