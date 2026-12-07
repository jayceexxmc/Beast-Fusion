import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveRogueliteEventCard, resolveRogueliteEventPowerUpgradeCard } from './roguelite-event-card';

const cards = [
  { id: 'lagoon-cockle', name: 'Lagoon cockle' },
  { id: 'other-card', name: 'Other card' },
];

test('resolves a Wild Encounter reward by its stable card ID', () => {
  assert.deepEqual(
    resolveRogueliteEventCard(
      { type: 'nonexclusive_card', card_reward_id: 'other-card' },
      cards,
    ),
    cards[1],
  );
});

test('resolves an event source card to its most recently collected copy', () => {
  const copies = [
    { id: 'copy-1', source_card_id: 'source-card', copy_number: 1, name: 'Shared card' },
    { id: 'copy-2', source_card_id: 'source-card', copy_number: 2, name: 'Shared card' },
  ];
  assert.equal(
    resolveRogueliteEventCard({ type: 'nonexclusive_card', card_reward_id: 'source-card' }, copies),
    copies[1],
  );
});

test('recovers older saved Wild Encounter rewards from their event text', () => {
  assert.deepEqual(
    resolveRogueliteEventCard({
      id: 'nonexclusive_card',
      description: 'Added Lagoon cockle to this run and your collection. Event Magnet found 5 extra RP.',
    }, cards),
    cards[0],
  );
});

test('does not show a card for other event types or missing rewards', () => {
  assert.equal(resolveRogueliteEventCard({ type: 'cosmetic', description: 'Unlocked a border.' }, cards), null);
  assert.equal(resolveRogueliteEventCard({ type: 'nonexclusive_card', card_reward_id: 'missing' }, cards), null);
  assert.equal(resolveRogueliteEventCard({ type: 'nonexclusive_card', description: 'No eligible card was available.' }, cards), null);
});

test('resolves a Power-up event to the matching card in the active run deck', () => {
  const copies = [
    { id: 'copy-1', name: 'Lesser Wagtail-tyrant', copy_number: 1 },
    { id: 'copy-2', name: 'Lesser Wagtail-tyrant', copy_number: 2 },
  ];
  assert.equal(
    resolveRogueliteEventPowerUpgradeCard(
      { type: 'power_upgrade', description: 'Lesser Wagtail-tyrant gained +1 Power for this run.' },
      [copies[1]],
      copies,
    ),
    copies[1],
  );
  assert.equal(resolveRogueliteEventPowerUpgradeCard({ type: 'cosmetic', description: 'Unlocked a border.' }, [], cards), null);
});
