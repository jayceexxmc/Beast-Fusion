import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../pages/arena-improvements.css', import.meta.url), 'utf8');
const shared = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

function luminance(hex: string) {
  return hex.slice(1).match(/../g)!
    .map(value => parseInt(value, 16) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
}

test('purple mode cards retain readable gold titles and lavender descriptions in both themes', () => {
  const palette = Object.fromEntries([...css.matchAll(/(--mode-[\w-]+):(#[\da-f]{6})/gi)]
    .map(([, key, value]) => [key, value]));
  for (const foreground of ['--mode-accent', '--mode-title', '--mode-text']) {
    for (const background of [palette['--mode-bg'], palette['--mode-raised'], '#382345']) {
      const a = luminance(palette[foreground]), b = luminance(background);
      assert.ok((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5,
        `${foreground} must remain readable on ${background}`);
    }
  }
  assert.match(css, /--site-ink:var\(--mode-title\)/);
  assert.match(css, /--site-muted:var\(--mode-text\)/);
  assert.match(css, /\.page-wrap\.battle-mode-hub \.battle-mode-option \.battle-mode-copy \.eyebrow\{color:var\(--mode-accent\)/);
  assert.match(css, /\.page-wrap\.battle-mode-hub \.battle-mode-option \.battle-mode-copy h2\{color:var\(--mode-title\)/);
  for (const button of ['#623b7f', '#56316e']) {
    assert.ok((luminance(palette['--mode-title']) + .05) / (luminance(button) + .05) >= 4.5);
  }
});

test('battle-mode previews crop phone browser bars and navigation controls', () => {
  assert.match(css, /\.battle-mode-preview-crop\{[^}]*aspect-ratio:9\/16;overflow:hidden/);
  assert.match(css, /\.battle-mode-preview-crop img,\.battle-mode-preview-crop video\{[^}]*object-fit:cover;object-position:50% 67%/);
  assert.equal((app.match(/className="battle-mode-preview-crop"/g) ?? []).length, 2,
    'both Complex and Simple Mode previews must use the same crop window');
  assert.match(css, /\.battle-art-index\{position:relative/);
  assert.doesNotMatch(css, /max-height:(?:240|255|350|370)px/);
});

test('header logos are larger while mobile header controls can still wrap', () => {
  assert.match(shared, /\.mobile-top \.brand-nav-logo \{width:clamp\(124px,32vw,160px\)/);
  assert.match(shared, /\.sidebar \.brand-nav-logo \{ width:184px;max-width:100%/);
  assert.match(shared, /\.mobile-top > div \{[^}]*min-width:0;flex-wrap:wrap/);
});
