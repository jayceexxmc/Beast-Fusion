import assert from 'node:assert/strict';
import test from 'node:test';
import { automaticFusionName } from './fusion-name';

test('auto-filled fusion names blend ingredient names without a repetitive adjective prefix', () => {
  const name = automaticFusionName([{ name: 'Silver Fox' }, { name: 'Copper Owl' }]);
  assert.equal(name, 'Fowl');
  assert.equal(name.split(/\s+/).length, 1);
});

test('auto-filled fusion names capitalize the first letter when ingredient names are lowercase', () => {
  assert.equal(automaticFusionName([{ name: 'silver fox' }, { name: 'copper owl' }]), 'Fowl');
});
