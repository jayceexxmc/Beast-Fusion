import assert from 'node:assert/strict';
import test from 'node:test';
import { BEASTDOKU_BIOMES } from './beastdoku-biomes';
import { gameBiomeColors } from './game-biome-colors';

function rgba(hsl: string): { rgb: number[]; alpha: number } {
  const [, h, s, l, a] = hsl.match(/hsla?\(([\d.]+), ([\d.]+)%, ([\d.]+)%(?:, ([\d.]+))?\)/)!;
  const hue = Number(h) / 30, sat = Number(s) / 100, light = Number(l) / 100;
  const amplitude = sat * Math.min(light, 1 - light);
  const rgb = [0, 8, 4].map(n => {
    const k = (n + hue) % 12;
    return light - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  });
  return { rgb, alpha: a === undefined ? 1 : Number(a) };
}
function luminance(rgb: number[]) {
  return rgb.map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
}

test('all native biome palettes keep puzzle numbers readable over either image extreme', () => {
  const accents = new Set<string>();
  for (const { id } of BEASTDOKU_BIOMES) {
    const palette = gameBiomeColors(id);
    accents.add(palette.region);
    for (const ink of ['ink', 'user'] as const) {
      const foreground = luminance(rgba(palette[ink]).rgb);
      for (const surface of ['paper', 'alternate', 'selected', 'peer'] as const) {
        const background = rgba(palette[surface]);
        for (const image of [0, 1]) {
          const value = luminance(background.rgb.map(c => c * background.alpha + image * (1 - background.alpha)));
          const contrast = (Math.max(foreground, value) + .05) / (Math.min(foreground, value) + .05);
          assert.ok(contrast >= 4.5, `${id}: ${ink}/${surface} contrast ${contrast.toFixed(2)}`);
        }
      }
    }
  }
  assert.ok(accents.size >= 25, 'Native puzzle borders must not all remain the same green');
});
