import assert from 'node:assert/strict';
import test from 'node:test';
import {
  offlineCareHasActiveExploration,
  selectOfflineActivePet,
} from './offline-care-state';

test('local pet selection preserves the existing Care Den snapshot', () => {
  const current = {
    card_id: 'pet-a',
    exploration: null,
    last_battle_at: '2026-12-01T00:00:00.000Z',
  };

  assert.deepEqual(selectOfflineActivePet(current, 'pet-b', ['pet-a', 'pet-b']), {
    card_id: 'pet-b',
    exploration: null,
    last_battle_at: '2026-12-01T00:00:00.000Z',
  });
  assert.equal(selectOfflineActivePet(current, 'pet-a', ['pet-a']), current);
});

test('local pet selection rejects unknown pets and pets away exploring', () => {
  assert.throws(
    () => selectOfflineActivePet(null, 'missing', ['pet-a']),
    /saved in this local collection/i,
  );
  assert.throws(
    () => selectOfflineActivePet({ card_id: 'pet-a', exploration: { id: 'trip-1' } }, 'pet-b', ['pet-b']),
    /finish the active exploration/i,
  );
  assert.equal(
    offlineCareHasActiveExploration({ card_id: 'pet-a', exploration: { id: 'trip-1' } }),
    true,
  );
  assert.equal(offlineCareHasActiveExploration({ card_id: 'pet-a', exploration: null }), false);
});
