import assert from 'node:assert/strict';
import test from 'node:test';
import { raidAssaultPetsFromTop } from './raid-assault-data';
import type { RaidParticipant } from './raid-db';

function participant(userId: string, petName: string, level: number, rank: number): RaidParticipant {
  return {
    user_id: userId,
    username: `${userId}-player`,
    joined_at: '2026-12-01T00:00:00Z',
    pet: {
      id: `${userId}-pet`,
      name: petName,
      category: 'Animal',
      level,
      elements: [],
      image_path: `shared:${petName}`,
      rate: 1,
    },
    damage: rank * 100,
    qualified: true,
    rank,
  };
}

test('top raid art keeps each pet level paired with its owner when the list reorders', () => {
  const top = [
    participant('player-a', 'Aster', 7, 1),
    participant('player-b', 'Bramble', 19, 2),
    participant('player-c', 'Cinder', 32, 3),
  ];
  const expected = new Map([
    ['player-a', { name: 'Aster', level: 7, imagePath: 'shared:Aster' }],
    ['player-b', { name: 'Bramble', level: 19, imagePath: 'shared:Bramble' }],
    ['player-c', { name: 'Cinder', level: 32, imagePath: 'shared:Cinder' }],
  ]);

  for (const order of [top, [...top].reverse()]) {
    const assaultPets = raidAssaultPetsFromTop(order);
    assert.deepEqual(assaultPets.map((pet) => pet.id), order.map((participant) => participant.user_id));
    for (const pet of assaultPets) {
      assert.deepEqual(
        { name: pet.name, level: pet.level, imagePath: pet.imagePath },
        expected.get(pet.id),
      );
    }
  }
});

test('top raid art remains limited to the ten highest-contributor records passed in', () => {
  const participants = Array.from({ length: 12 }, (_, index) =>
    participant(`player-${index}`, `Pet ${index}`, index + 1, index + 1),
  );
  assert.equal(raidAssaultPetsFromTop(participants).length, 10);
});
