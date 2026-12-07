import assert from 'node:assert/strict';
import { selectGameBackground } from './game-background-selection';
import type { GameBackground } from './game-backgrounds-db';
const row = (id: string, target: GameBackground['target']): GameBackground => ({ id, target, name: id, image_path: `${id}.png`, created_at: '', updated_at: '' });
const pool = [row('table-a', 'youknow'), row('table-b', 'youknow'), row('table-c', 'youknow'), row('dealer', 'blackjack'),
  row('sky', 'arena_air'), row('ocean', 'arena_water'), row('forest', 'arena_earth')];
assert.equal(selectGameBackground([], 'youknow', 'room1'), null);
assert.equal(selectGameBackground(pool, 'arena_water', 'turn1')?.id, 'ocean');
assert.equal(selectGameBackground(pool, 'arena_air', 'turn2')?.id, 'sky');
assert.equal(selectGameBackground(pool, 'arena_earth', 'turn3')?.id, 'forest');
assert.equal(selectGameBackground(pool, 'blackjack', 'room1')?.id, 'dealer');
for (let i = 0; i < 100; i++) {
  const a = selectGameBackground(pool, 'youknow', `room${i}`);
  assert.equal(a?.target, 'youknow');
  assert.equal(a?.id, selectGameBackground([...pool].reverse(), 'youknow', `room${i}`)?.id);
  assert.equal(a?.id, selectGameBackground(pool, 'youknow', `room${i}`)?.id);
}
assert.ok(new Set(Array.from({ length: 500 }, (_, i) => selectGameBackground(pool, 'youknow', `room${i}`)?.id)).size > 1);
assert.equal(pool[0].id, 'table-a');
for (const target of ['arena_air','arena_water','arena_earth'] as const) {
  const choices = [...pool, row(`${target}-two`,target), row(`${target}-three`,target)];
  const seen = new Set<string>();
  for (let i=0;i<100;i++) {
    const key=`match-${i}:turn-${i%6+1}:${target}`;
    const entry=selectGameBackground(choices,target,key);
    assert.equal(entry?.target,target);
    assert.equal(entry?.id,selectGameBackground([...choices].reverse(),target,key)?.id);
    assert.equal(entry?.id,selectGameBackground(choices,target,key)?.id);
    seen.add(entry!.id);
  }
  assert.ok(seen.size>1,`${target} must use multiple images`);
  assert.equal(selectGameBackground([],target,'empty'),null);
}
console.log('PASS: stable per-match minigame selection, shared selection independent of pool order, biome-specific mapping, variety and empty fallback.');
