import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import test from 'node:test';
import { OFFLINE_RAID_DIFFICULTIES } from './offline-raid-balance';
import {
  OFFLINE_ROOM_RAID_CATALOG_EXPORTED_AT,
  OFFLINE_ROOM_RAID_TEMPLATES,
} from './offline-raid-catalog';

test('offline raid catalog bundles every active template with local art paths', () => {
  assert.equal(OFFLINE_ROOM_RAID_CATALOG_EXPORTED_AT, '2026-12-07');
  assert.equal(OFFLINE_ROOM_RAID_TEMPLATES.length, 6);
  assert.deepEqual(
    OFFLINE_ROOM_RAID_TEMPLATES.map(({ name }) => name),
    ['Beholder', 'Crimson Wyvern', 'Displacer Beast', 'Minotaur', 'Mothman', 'Royal Vampire Cédric'],
  );

  for (const template of OFFLINE_ROOM_RAID_TEMPLATES) {
    assert.ok(template.bossArt.startsWith('offline/raids/'));
    assert.ok(template.bossArt.endsWith('.webp'));
    assert.ok(!/^https?:/i.test(template.bossArt));
    if (template.backgroundArt) {
      assert.ok(template.backgroundArt.startsWith('offline/raids/'));
      assert.ok(template.backgroundArt.endsWith('.webp'));
    }
    assert.ok(OFFLINE_RAID_DIFFICULTIES.some(({ id }) => id === template.defaultDifficultyId));
    assert.ok(template.cosmetics.every(({ key, kind, name }) => key && kind && name));
  }
});

test('every raid image exists in the offline-only public directory and stays optimized', async () => {
  const paths = new Set<string>();
  for (const template of OFFLINE_ROOM_RAID_TEMPLATES) {
    paths.add(template.bossArt);
    if (template.backgroundArt) paths.add(template.backgroundArt);
  }

  assert.equal(paths.size, 11);
  for (const path of paths) {
    const asset = await stat(`src/offline-public/${path}`);
    assert.ok(asset.isFile(), `${path} should be a bundled file`);
    assert.ok(asset.size <= 512_000, `${path} should remain optimized`);
  }
});

test('offline raid templates preserve extras without replacing fixed tier rewards', () => {
  const crimson = OFFLINE_ROOM_RAID_TEMPLATES.find(({ name }) => name === 'Crimson Wyvern');
  const hard = OFFLINE_RAID_DIFFICULTIES.find(({ id }) => id === 'hard');
  assert.equal(crimson?.petPills, 10);
  assert.equal(crimson?.cosmetics[0]?.name, 'Dragon Scales');
  assert.equal(hard?.baseReward.coins, 3_000);
  assert.equal(hard?.baseReward.fusionCells, 3);
});
