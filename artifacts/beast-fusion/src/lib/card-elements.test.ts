import assert from 'node:assert/strict';
import test from 'node:test';
import { cardElements } from './card-elements';

test('cardElements returns distinct populated elements in card order', () => {
  assert.deepEqual(cardElements({
    element: 'Water',
    secondary_element: 'Earth',
    tertiary_element: 'Water',
  }), ['Water', 'Earth']);
});

test('cardElements supports cards with only their primary element', () => {
  assert.deepEqual(cardElements({ element: 'Air' }), ['Air']);
});
