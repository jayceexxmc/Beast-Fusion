import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BEASTDOKU_BIOMES, BEASTDOKU_BIOME_CATALOGS, DEFAULT_BEASTDOKU_BIOME, beastdokuBiomeFor, hashPuzzleId } from './beastdoku-biomes';

test('the shared catalog contains fifty scenes while retaining every released catalog', () => {
  assert.deepEqual(BEASTDOKU_BIOMES.map(({ id }) => id), BEASTDOKU_BIOME_CATALOGS[4]);
  assert.deepEqual(BEASTDOKU_BIOMES.slice(0, 19).map(({ id }) => id), BEASTDOKU_BIOME_CATALOGS[2]);
  assert.deepEqual(BEASTDOKU_BIOMES.slice(0, 31).map(({ id }) => id), BEASTDOKU_BIOME_CATALOGS[3]);
  assert.equal(BEASTDOKU_BIOME_CATALOGS[3].length, 31);
  assert.equal(new Set(BEASTDOKU_BIOMES.map(({ id }) => id)).size, 50);
  for (const biome of BEASTDOKU_BIOMES) {
    assert.ok(biome.name.length > 0);
    assert.ok(biome.tagline.length > 0);
  }
});

test('an existing puzzle always selects the same biome, independently of other puzzles', () => {
  const puzzleId = 'bb68bcbc-787d-4d09-835a-98f7dc677932';
  const original = beastdokuBiomeFor(puzzleId);
  for (let i = 0; i < 25; i++) {
    beastdokuBiomeFor(`offline-puzzle-${i}`);
    assert.equal(beastdokuBiomeFor(puzzleId), original);
  }
});

test('an empty lobby uses the default biome without needing a puzzle', () => {
  for (const id of [undefined, null, '']) {
    assert.equal(beastdokuBiomeFor(id), DEFAULT_BEASTDOKU_BIOME);
  }
});

test('the released nineteen-habitat catalog retains its distribution', () => {
  const counts = new Map<string, number>(BEASTDOKU_BIOME_CATALOGS[2].map(id => [id, 0]));
  for (let i = 0; i < 3800; i++) {
    const id = `00000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`;
    const biome = beastdokuBiomeFor(id, 2);
    assert.ok(counts.has(biome.id));
    counts.set(biome.id, counts.get(biome.id)! + 1);
    const hash = hashPuzzleId(id);
    assert.ok(Number.isInteger(hash) && hash >= 0 && hash <= 0xffffffff);
  }
  for (const count of counts.values()) {
    assert.ok(count > 140 && count < 260, `Uneven biome distribution: ${count}/3800`);
  }
});

test('legacy puzzles keep the exact original selection when new habitats are added', () => {
  assert.deepEqual(BEASTDOKU_BIOME_CATALOGS[1], ['beach', 'jungle', 'desert']);
  assert.equal(hashPuzzleId('bb68bcbc-787d-4d09-835a-98f7dc677932'), 2344420443);
  assert.equal(beastdokuBiomeFor('bb68bcbc-787d-4d09-835a-98f7dc677932', 1).id, 'beach');
  assert.equal(beastdokuBiomeFor('00000000-0000-4000-8000-000000000001', 1).id, 'jungle');
  for (let i = 0; i < 300; i++) {
    const id = `saved-before-expansion-${i}`;
    const expected = BEASTDOKU_BIOME_CATALOGS[1][hashPuzzleId(id) % 3];
    assert.equal(beastdokuBiomeFor(id).id, expected);
    assert.equal(beastdokuBiomeFor(id, 1).id, expected);
    assert.equal(beastdokuBiomeFor(id, 2), beastdokuBiomeFor(id, 2));
  }
});

test('given and editable numbers retain readable contrast in every biome and cell state', () => {
  const css = readFileSync(new URL('../pages/beastdoku-biomes.css', import.meta.url), 'utf8');
  const rgb = (hex: string) => hex.match(/../g)!.map(value => parseInt(value, 16));
  const mix = (a: number[], b: number[], ratio: number) => a.map((value, i) => value * ratio + b[i] * (1 - ratio));
  const mixtures = [...css.matchAll(/--bdk-(given|peer|muted):\s*color-mix\(in srgb, var\(--bdk-(\w+)\) (\d+)%, var\(--bdk-(\w+)\)\)/g)];
  const luminance = (color: number[]) => color.map(value => value / 255)
    .map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  let palettes = 0;
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    if (!selector.includes('.bdk.bdk-biome-')) continue;
    const colors: Record<string, number[]> = Object.fromEntries(
      [...body.matchAll(/--bdk-(\w+):\s*#([a-f\d]{6})\b/gi)].map((match) => [match[1], rgb(match[2])]),
    );
    if (!colors.paper) continue;
    palettes++;
    const dark = selector.includes('html.dark');
    for (const role of ['given', 'peer', 'muted']) {
      const [, , a, percent, b] = mixtures.filter(match => match[1] === role)[role === 'given' && dark ? 1 : 0];
      colors[role] = mix(colors[a], colors[b], Number(percent) / 100);
    }
    for (const ink of ['given', 'user']) {
      for (const surface of ['paper', 'alt', 'peer', 'sel']) {
        const a = luminance(colors[ink]);
        const b = luminance(colors[surface]);
        const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        assert.ok(contrast >= 4.5, `${selector.trim()}: ${ink}/${surface} contrast ${contrast.toFixed(2)}`);
      }
    }
    for (const surface of ['paper', 'alt']) {
      const a = luminance(colors.muted), b = luminance(colors[surface]);
      const contrast = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      assert.ok(contrast >= 4.5, `${selector.trim()}: secondary text/${surface} contrast ${contrast.toFixed(2)}`);
    }
  }
  assert.equal(palettes, BEASTDOKU_BIOMES.length * 2, 'Each biome needs both light and dark palettes');
});

test('every habitat has its own grid colors and a lightweight WebP image', () => {
  const css = readFileSync(new URL('../pages/beastdoku-biomes.css', import.meta.url), 'utf8');
  for (const { id } of BEASTDOKU_BIOMES) {
    const selector = `.bdk.bdk-biome-${id} {`;
    const offset = css.indexOf(selector);
    assert.ok(offset >= 0, `Missing palette for ${id}`);
    const body = css.slice(offset, css.indexOf('}', offset));
    assert.match(body, /--bdk-line:\s*#[a-f\d]{6}/i);
    assert.match(body, /--bdk-thick:\s*#[a-f\d]{6}/i);
    const image = readFileSync(new URL(`../assets/beastdoku-biomes/${id}.webp`, import.meta.url));
    assert.equal(image.toString('ascii', 0, 4), 'RIFF');
    assert.equal(image.toString('ascii', 8, 12), 'WEBP');
    assert.ok(image.length < 250_000, `${id} should remain a lightweight background`);
  }
  const thinColors = [...css.matchAll(/--bdk-line:\s*(#[a-f\d]{6})/gi)].map(match => match[1]);
  assert.equal(thinColors.length, BEASTDOKU_BIOMES.length * 2);
  assert.ok(new Set(thinColors).size >= 30, 'Grid lines must not revert to one shared green');
  const pageCss = readFileSync(new URL('../pages/beastdoku.css', import.meta.url), 'utf8');
  assert.match(pageCss, /border-right: 1px solid var\(--bdk-line\)/);
  assert.match(pageCss, /border-right: 2\.5px solid var\(--bdk-thick\)/);
  assert.match(css, /html\.dark \.bdk\[class\*="bdk-biome-"\],[\s\S]*?--bdk-peer:/);
});

test('the board portal carries its biome instead of resetting to the default green palette', () => {
  const page = readFileSync(new URL('../pages/beastdoku.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../pages/beastdoku.css', import.meta.url), 'utf8');
  assert.match(page, /scope=\{`bdk bdk-biome-\$\{biome\.id\}`\}/);
  assert.match(css, /html\[data-theme="dark"\] \.bdk\.gsf-expanded \{ background: var\(--bdk-wash\)/);
});

test('the backdrop no longer uses the opaque page-wide veil', () => {
  const css = readFileSync(new URL('../pages/beastdoku.css', import.meta.url), 'utf8');
  const backdropRules = [...css.matchAll(/([^{}]*\.bdk-habitat::after[^{}]*)\{([^{}]*)\}/g)];
  assert.equal(backdropRules.length, 2);
  for (const [, , rule] of backdropRules) assert.doesNotMatch(rule, /var\(--bdk-veil\)/);
  assert.match(css, /\.bdk-habitat \{[^}]*position: absolute/);
  assert.match(css, /html\[data-motion-effects="reduced"\] \.bdk-habitat img \{ animation: none/);
});

test('scenery has a visible window and remains available inside the full-screen portal', () => {
  const page = readFileSync(new URL('../pages/beastdoku.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../pages/beastdoku.css', import.meta.url), 'utf8');
  assert.match(page, /<figure className="bdk-vista"[\s\S]*?src=\{BIOME_ART\[biome\.id\]\}/);
  assert.match(page, /<GameFullscreen[^>]*>[\s\S]*?className="bdk-fs-scene"[\s\S]*?src=\{BIOME_ART\[biome\.id\]\}/);
  assert.match(css, /\.gsf-expanded \.bdk-fs-scene \{[^}]*display: block;[^}]*pointer-events: none/);
  assert.match(css, /\.bdk-vista \{[^}]*aspect-ratio: 16 \/ 6/);
  assert.match(css, /html\[data-motion-effects="reduced"\] \.bdk-vista img \{ animation: none/);
  assert.doesNotMatch(css, /prefers-reduced-motion/);
});
