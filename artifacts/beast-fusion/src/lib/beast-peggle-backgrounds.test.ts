import assert from 'node:assert/strict';
import {
  BEAST_PEGGLE_BACKGROUND_COUNT,
  getBeastPeggleBackground,
  getBeastPeggleBackgroundMarks,
} from './beast-peggle-backgrounds';

assert.equal(BEAST_PEGGLE_BACKGROUND_COUNT, 50, 'Beast Peggle has 30 existing and 20 added scenes');

const sceneIds = new Set<string>();
for (let seed = 0; seed < 10_000; seed += 1) {
  const scene = getBeastPeggleBackground(`background-test-${seed}`);
  sceneIds.add(scene.id);
  assert.deepEqual(getBeastPeggleBackground(`background-test-${seed}`), scene, 'A level keeps a stable scene');
  assert.ok(getBeastPeggleBackgroundMarks(scene).length >= 12, `${scene.name} has generated visual scenery`);
}
assert.equal(sceneIds.size, BEAST_PEGGLE_BACKGROUND_COUNT, 'Random levels can select every scene');
console.log('PASS Beast Peggle selects all 50 stable, illustrated backgrounds.');
