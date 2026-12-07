import assert from 'node:assert/strict';
import test from 'node:test';
import {
  activePreviewMoveCardId,
  shouldHideMovementDestinationPreview,
  shouldHideRandomOutcomePreview,
} from './preview-plan';

test('a selected planned move previews while no hand card is being chosen', () => {
  assert.equal(activePreviewMoveCardId('', 'phase-card', '', ''), 'phase-card');
});

test('a hand card selection or drag does not preview-move a different planned card', () => {
  assert.equal(activePreviewMoveCardId('', 'phase-card', 'mammoth', ''), '');
  assert.equal(activePreviewMoveCardId('', 'phase-card', '', 'mammoth'), '');
});

test('a planned card being dragged remains the active move preview', () => {
  assert.equal(activePreviewMoveCardId('phase-card', 'other-card', '', ''), 'phase-card');
});

test('movement destinations stay out of previews for Traveler and Pronking', () => {
  const cards = [
    { instanceId: 'traveler-card', abilityId: 'traveler' },
    { instanceId: 'pronking-card', abilityId: 'pronking' },
    { instanceId: 'ordinary-card', abilityId: 'sprayer' },
  ];

  assert.equal(shouldHideMovementDestinationPreview([{ instance_id: 'traveler-card' }], cards, false), true);
  assert.equal(shouldHideMovementDestinationPreview([{ instance_id: 'pronking-card' }], cards, false), true);
  assert.equal(shouldHideMovementDestinationPreview([{ instance_id: 'ordinary-card' }], cards, false), false);
  assert.equal(shouldHideMovementDestinationPreview([], cards, true), true);
});

test('Random Power lane outcomes stay hidden until the turn resolves', () => {
  const lanes = [
    { id: 'left', factor: 'random_power' },
    { id: 'middle', factor: 'high_tide' },
    { id: 'right', factor: 'no_abilities' },
  ];

  assert.equal(shouldHideRandomOutcomePreview([{ instance_id: 'card', lane: 'left' }], lanes), true);
  assert.equal(shouldHideRandomOutcomePreview([{ instance_id: 'card', lane: 'middle' }], lanes), false);
  assert.equal(shouldHideRandomOutcomePreview([], lanes), false);
});

test('variable Power abilities do not expose exact lane score changes before resolution', () => {
  const lanes = [{ id: 'middle', factor: 'high_tide' }];
  const cards = [
    { instanceId: 'sprayer-card', abilityId: 'sprayer' },
    { instanceId: 'sting-card', abilityId: 'sting' },
    { instanceId: 'crusher-card', abilityId: 'crusher' },
    { instanceId: 'trample-card', abilityId: 'trample' },
  ];

  assert.equal(shouldHideRandomOutcomePreview([
    { instance_id: 'sprayer-card', lane: 'middle' },
  ], lanes, undefined, cards), true);
  assert.equal(shouldHideRandomOutcomePreview([
    { instance_id: 'sting-card', lane: 'middle' },
  ], lanes, undefined, cards), true);
  assert.equal(shouldHideRandomOutcomePreview([
    { instance_id: 'crusher-card', lane: 'middle' },
  ], lanes, undefined, cards), true);
  assert.equal(shouldHideRandomOutcomePreview([
    { instance_id: 'trample-card', lane: 'middle' },
  ], lanes, undefined, cards), false);
  assert.equal(shouldHideRandomOutcomePreview([], lanes, undefined, cards), false);
  assert.equal(shouldHideRandomOutcomePreview(
    [{ instance_id: 'nullifier-card', lane: 'left' }],
    lanes,
    undefined,
    [{ instanceId: 'nullifier-card', abilityId: 'nullified' }],
  ), false);
});

test('Turn 5 Splitter outcomes stay hidden until the turn resolves', () => {
  const lanes = [
    { id: 'left', factor: 'equalizer' },
    { id: 'middle', factor: 'high_tide' },
    { id: 'right', factor: 'no_abilities' },
  ];

  assert.equal(shouldHideRandomOutcomePreview([{ instance_id: 'card', lane: 'middle' }], lanes, 5), true);
  assert.equal(shouldHideRandomOutcomePreview([], lanes, 5), true);
  assert.equal(shouldHideRandomOutcomePreview([{ instance_id: 'card', lane: 'middle' }], lanes, 4), false);
});
