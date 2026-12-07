import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BEASTDOKU_BIOMES, BEASTDOKU_BIOME_CATALOGS, beastdokuBiomeFor, hashPuzzleId } from './beastdoku-biomes';
import { BEAST_PEGGLE_BIOMES } from './beast-peggle-biomes';
import { getBeastPeggleBackground } from './beast-peggle-backgrounds';

test('all fifty Peggle scene slots have unique paintings from the complete shared catalog', () => {
  assert.equal(Object.keys(BEAST_PEGGLE_BIOMES).length, 50);
  assert.equal(new Set(Object.values(BEAST_PEGGLE_BIOMES)).size, 50);
  assert.deepEqual(new Set(Object.values(BEAST_PEGGLE_BIOMES)), new Set(BEASTDOKU_BIOMES.map(b => b.id)));
  const selected = new Set<string>();
  for (let i = 0; i < 5000; i++) {
    const key = `shared-biome-${i}`;
    const scene = getBeastPeggleBackground(key);
    assert.equal(scene.biomeId, BEAST_PEGGLE_BIOMES[scene.id]);
    assert.equal(scene.name, BEASTDOKU_BIOMES.find(b => b.id === scene.biomeId)!.name);
    assert.deepEqual(getBeastPeggleBackground(key), scene);
    selected.add(scene.biomeId);
  }
  assert.equal(selected.size, 50);
});

test('all fifty shared illustrations have distinct file contents', () => {
  const contents = new Set(BEASTDOKU_BIOMES.map(({ id }) => {
    const image = readFileSync(new URL(`../assets/beastdoku-biomes/${id}.webp`, import.meta.url));
    return createHash('sha256').update(image).digest('hex');
  }));
  assert.equal(contents.size, 50, 'Scene slots must not point at duplicated copies of the same painting');
});

test('new Sudoku puzzles can select every shared scene without remapping any older catalog', () => {
  const selected = new Set<string>();
  for (let i = 0; i < 6200; i++) {
    const id = `shared-puzzle-${i}`;
    selected.add(beastdokuBiomeFor(id, 4).id);
    for (const version of [1, 2, 3] as const) {
      const old = BEASTDOKU_BIOME_CATALOGS[version];
      assert.equal(beastdokuBiomeFor(id, version).id, old[hashPuzzleId(id) % old.length]);
    }
  }
  assert.deepEqual(selected, new Set(BEASTDOKU_BIOMES.map(b => b.id)));
});

test('web games share one URL registry and use the shared biome artwork', () => {
  const sudoku = readFileSync(new URL('../pages/beastdoku.tsx', import.meta.url), 'utf8');
  const peggle = readFileSync(new URL('../pages/beast-peggle.tsx', import.meta.url), 'utf8');
  assert.match(sudoku, /GAME_BIOME_ART as BIOME_ART.*game-biome-art/);
  assert.match(peggle, /GAME_BIOME_ART.*game-biome-art/);
  assert.match(peggle, /<image href=\{GAME_BIOME_ART\[backgroundScene\.biomeId\]\}/);
  assert.doesNotMatch(peggle, /backgroundMarks|getBeastPeggleBackgroundMarks/);
});

test('Chess and Checkers give each saved game a stable shared-biome board background', () => {
  for (const [filename, testId] of [
    ['chess.tsx', 'chess-board-background'],
    ['checkers.tsx', 'checkers-board-background'],
  ]) {
    const page = readFileSync(new URL(`../pages/${filename}`, import.meta.url), 'utf8');
    const vistaId = filename === 'chess.tsx' ? 'chess-biome-vista' : 'checkers-biome-vista';
    assert.match(page, /beastdokuBiomeFor\(game\?\.id,\s*game\?\.biome_catalog_version \?\? 3\)/);
    assert.match(page, /GAME_BIOME_ART\[biome\.id\]/);
    assert.match(page, /bdk bdk-biome-\$\{biome\.id\}/);
    assert.ok(page.includes(`<GameBiomeBackdrop biome={biome} testId="${vistaId}" />`));
    assert.ok(page.includes(`data-testid="${testId}"`));
  }
  const backdrop = readFileSync(new URL('../components/game-biome-backdrop.tsx', import.meta.url), 'utf8');
  assert.match(backdrop, /className="bdk-habitat"/);
  assert.match(backdrop, /className="bdk-vista"/);
  assert.match(backdrop, /GAME_BIOME_ART\[biome\.id\]/);
  const chessCss = readFileSync(new URL('../pages/chess.css', import.meta.url), 'utf8');
  const checkersCss = readFileSync(new URL('../pages/checkers.css', import.meta.url), 'utf8');
  assert.match(chessCss, /\.chs-sq\.dk\s*\{\s*background:\s*color-mix/);
  assert.match(checkersCss, /\.ckr-sq\.dk\s*\{\s*background:\s*color-mix/);
  assert.match(chessCss, /--c-frame\) 70%, transparent/);
  assert.match(checkersCss, /--k-frame\) 70%, transparent/);
});
