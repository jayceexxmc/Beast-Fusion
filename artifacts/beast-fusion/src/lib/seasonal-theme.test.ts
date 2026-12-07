import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../pages/site-seasonal-visual.css', import.meta.url), 'utf8');
const polish = readFileSync(new URL('../pages/site-seasonal-polish.css', import.meta.url), 'utf8');
const seasonal = ':root[data-hub-appearance="seasonal"]';
const dark = ':is(html.dark, html[data-theme="dark"])[data-hub-appearance="seasonal"]';
const seasons = ['fall', 'winter', 'spring', 'summer'] as const;

function declarations(selector: string, source = css) {
  const start = source.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `Missing seasonal rule: ${selector}`);
  const body = source.slice(source.indexOf('{', start) + 1, source.indexOf('}', start))
    .replace(/\/\*[\s\S]*?\*\//g, '');
  return Object.fromEntries([...body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)]
    .map(([, name, value]) => [name, value.trim()]));
}

function luminance(hex: string) {
  assert.match(hex, /^#[\da-f]{6}$/i);
  return hex.slice(1).match(/../g)!
    .map(value => parseInt(value, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
}

function hslHex(value: string) {
  const [hue, saturation, lightness] = value.split(' ').map(part => parseFloat(part));
  const s = saturation / 100, l = lightness / 100;
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
      .toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

test('page backgrounds and raised boxes use visibly different seasonal shades', () => {
  for (const season of seasons) {
    for (const night of [false, true]) {
      const palette = {
        ...declarations(seasonal),
        ...declarations(`${seasonal}[data-calendar-season="${season}"]`),
        ...(night ? {
          ...declarations(dark),
          ...declarations(`${dark}[data-calendar-season="${season}"]`),
        } : {
          ...declarations(`${seasonal}:not([data-theme="dark"]):not(.dark)`),
          ...declarations(`${seasonal}[data-calendar-season="${season}"]:not([data-theme="dark"]):not(.dark)`),
        }),
      };
      const page = luminance(hslHex(night ? palette['--site-dark-background'] : palette['--background']));
      const box = luminance(palette['--site-paper-raised']);
      assert.ok(box > page, `${season}/${night ? 'dark' : 'light'} boxes must be lighter than the page`);
      assert.ok((box + .05) / (page + .05) >= (night ? 1.6 : 1.13),
        `${season}/${night ? 'dark' : 'light'} boxes must not blend into the page`);
    }
  }
  const hero = declarations(`${seasonal} .main[data-site-seasonal-scope='true'] .page-wrap.home-dashboard .hero-panel`);
  assert.match(hero.background, /var\(--site-paper-raised\)/);
});

test('all seasonal panels retain readable normal and secondary text in both themes', () => {
  for (const season of seasons) {
    for (const night of [false, true]) {
      const palette = {
        ...declarations(seasonal),
        ...declarations(`${seasonal}[data-calendar-season="${season}"]`),
        ...(night ? {
          ...declarations(dark),
          ...declarations(`${dark}[data-calendar-season="${season}"]`),
        } : {}),
      };
      for (const foreground of ['--site-ink', '--site-muted']) {
        for (const background of ['--site-paper', '--site-paper-raised', '--site-paper-muted']) {
          const a = luminance(palette[foreground]), b = luminance(palette[background]);
          const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          assert.ok(contrast >= 4.5, `${season}/${night ? 'dark' : 'light'} ${foreground} on ${background}: ${contrast.toFixed(2)}`);
        }
      }
    }
  }
});

test('dark page and shared control tokens follow the season instead of classic green', () => {
  const tokens = declarations(dark);
  const aliases = {
    '--background': 'var(--site-dark-background)',
    '--card': 'var(--site-dark-surface)',
    '--secondary': 'var(--site-dark-secondary)',
    '--dk-surface': 'var(--site-paper)',
    '--dk-surface-2': 'var(--site-paper-raised)',
    '--dk-surface-3': 'var(--site-paper-muted)',
    '--dk-text': 'var(--site-ink)',
    '--dk-text-2': 'var(--site-muted)',
  };
  for (const [token, value] of Object.entries(aliases)) assert.equal(tokens[token], value);
  assert.match(declarations(`${dark} body`).background, /hsl\(var\(--background\)\)/);
});

test('dark seasonal palettes replace the old flat fills with distinct color pairs', () => {
  const palettes = seasons.map((season) => darkPalette(season));
  for (const palette of palettes) {
    assert.notEqual(palette['--site-paper'], palette['--site-paper-raised']);
    assert.notEqual(palette['--site-paper-raised'], palette['--site-paper-muted']);
  }
  assert.equal(palettes[0]['--site-dark-background'], '178 27% 9%');
  assert.equal(palettes[1]['--site-dark-background'], '211 37% 9%');
  assert.equal(palettes[2]['--site-dark-background'], '151 27% 9%');
  assert.equal(palettes[3]['--site-dark-background'], '205 25% 9%');
  assert.notEqual(palettes[0]['--site-forest'], palettes[0]['--site-forest-deep']);
  assert.notEqual(palettes[1]['--site-dark-secondary'], palettes[1]['--site-dark-primary']);
  assert.notEqual(palettes[2]['--site-dark-secondary'], palettes[2]['--site-dark-primary']);
  assert.notEqual(palettes[3]['--site-dark-secondary'], palettes[3]['--site-dark-primary']);
  assert.equal(new Set(palettes.map((palette) => palette['--site-paper-raised'])).size, seasons.length);
});

function darkPalette(season: typeof seasons[number]) {
  return {
    ...declarations(seasonal),
    ...declarations(`${seasonal}[data-calendar-season="${season}"]`),
    ...declarations(dark),
    ...declarations(`${dark}[data-calendar-season="${season}"]`),
    ...declarations(dark, polish),
    ...declarations(`${dark}[data-calendar-season="${season}"]`, polish),
  };
}

function contrast(first: string, second: string) {
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}

function mix(first: string, second: string, weight: number) {
  const a = first.slice(1).match(/../g)!.map(value => parseInt(value, 16));
  const b = second.slice(1).match(/../g)!.map(value => parseInt(value, 16));
  return `#${a.map((value, index) => Math.round(value * weight + b[index] * (1 - weight))
    .toString(16).padStart(2, '0')).join('')}`;
}

test('seasonal accent, complementary stats and heading colors meet AA on every shared dark surface', () => {
  for (const season of seasons) {
    const palette = darkPalette(season);
    const surfaces = [
      palette['--site-paper'], palette['--site-paper-raised'], palette['--site-paper-muted'],
      hslHex(palette['--site-dark-background']), hslHex(palette['--site-dark-surface']),
      hslHex(palette['--site-dark-secondary']),
    ];
    for (const token of ['--site-accent-text', '--site-complement', '--site-heading']) {
      for (const surface of surfaces) {
        const ratio = contrast(palette[token], surface);
        assert.ok(ratio >= 4.5, `${season}: ${token} on ${surface}: ${ratio.toFixed(2)}:1`);
      }
    }
  }
});

test('new complementary page and panel tints remain readable in every season', () => {
  const panelSelector = `${dark} .main[data-site-seasonal-scope='true'] .page-wrap :is(.panel, .empty-state, .choice, .dialog)`;
  const softSelector = `${dark} .main[data-site-seasonal-scope='true'] .page-wrap .soft-panel`;
  const toolbarSelector = `${dark} .main[data-site-seasonal-scope='true'] .page-wrap .toolbar`;
  assert.match(declarations(`${dark} body`, polish).background, /var\(--site-complement\)/);
  assert.match(declarations(panelSelector, polish).background, /var\(--site-complement\)/);
  assert.match(declarations(softSelector, polish).background, /var\(--site-season\)/);
  assert.match(declarations(toolbarSelector, polish).background, /var\(--site-complement\)/);
  for (const season of seasons) {
    const palette = darkPalette(season);
    const paper = palette['--site-paper-raised'];
    const mutedPaper = palette['--site-paper-muted'];
    const seasonColor = palette['--site-season'];
    const complement = palette['--site-complement'];
    const sampledSurfaces = [
      mix(complement, mix(seasonColor, paper, .11), .08),
      mix(complement, mix(complement, paper, .06), .08),
      mix(seasonColor, mix(complement, mutedPaper, .08), .12),
      mix(seasonColor, mix(seasonColor, mutedPaper, .08), .12),
      mix(seasonColor, mutedPaper, .1),
      mix(complement, mutedPaper, .07),
    ];
    for (const surface of sampledSurfaces) {
      assert.ok(contrast(palette['--site-muted'], surface) >= 4.5, `${season}: seasonal surface ${surface}`);
    }
  }
});

test('shared buttons and navigation retain readable text at the gradient endpoints and hover state', () => {
  for (const season of seasons) {
    const palette = darkPalette(season);
    const forest = palette['--site-forest'], deep = palette['--site-forest-deep'];
    for (const surface of [
      forest, deep, mix(forest, palette['--site-season'], .9),
      mix(forest, palette['--site-season'], .76),
    ]) {
      assert.ok(contrast('#fffaf0', surface) >= 4.5, `${season}: primary button on ${surface}`);
    }
    const hover = mix(palette['--site-season'], palette['--site-paper-raised'], .22);
    assert.ok(contrast(palette['--site-heading'], hover) >= 4.5, `${season}: secondary button hover`);
    assert.ok(contrast('#e6e2d6', deep) >= 4.5, `${season}: sidebar link`);
  }
});

test('form placeholders keep their tested contrast and native controls retain matching text fill', () => {
  const scope = `${dark} .main[data-site-seasonal-scope='true'] .page-wrap`;
  const placeholder = declarations(`${scope} :is(.input, .textarea)::placeholder`, polish);
  assert.equal(placeholder.color, 'var(--site-muted)');
  assert.equal(placeholder['-webkit-text-fill-color'], placeholder.color);
  assert.equal(placeholder.opacity, '1');
  const controls = declarations(`${seasonal} .main[data-site-seasonal-scope='true'] .page-wrap :is(.input, .select, .textarea)`);
  assert.equal(controls.color, controls['-webkit-text-fill-color']);
  const options = declarations(`${seasonal} .main[data-site-seasonal-scope='true'] .page-wrap select option`);
  assert.equal(options.color, options['-webkit-text-fill-color']);
  assert.equal(declarations(`${scope} .btn:disabled`, polish).opacity, '1');
});

test('notice tints and accented panels keep labels and links readable', () => {
  const scope = `${dark} .main[data-site-seasonal-scope='true'] .page-wrap`;
  for (const kind of ['', '.success', '.error']) {
    assert.match(declarations(`${scope} .notice${kind}`, polish).background, /var\(--site-paper\)/);
  }
  for (const season of seasons) {
    const palette = darkPalette(season);
    const raised = palette['--site-paper-raised'];
    const surfaces = [
      mix('#e5c578', palette['--site-paper'], .21),
      mix('#78ad7a', palette['--site-paper'], .18),
      mix('#d27866', palette['--site-paper'], .18),
      mix(palette['--site-season'], raised, .22),
      mix(palette['--site-season'], palette['--site-paper'], .22),
    ];
    for (const foreground of ['--site-ink', '--site-muted', '--site-accent-text']) {
      for (const surface of surfaces) {
        const ratio = contrast(palette[foreground], surface);
        assert.ok(ratio >= 4.5, `${season}: ${foreground} on tinted ${surface}: ${ratio.toFixed(2)}:1`);
      }
    }
  }
});

test('admin catalog tabs remain legible in every seasonal palette and state', () => {
  const tab = `${dark} .main[data-site-seasonal-scope='true'] :is(.ol-tabs[aria-label="Admin area"], .page-wrap .ol-tabs[aria-label="Animal catalog content"]) > .ol-tab`;
  const idle = declarations(tab, polish);
  const active = declarations(`${tab}:is(.on, [aria-selected="true"])`, polish);
  const hover = declarations(`${tab}:not(.on):not([aria-selected="true"]):hover`, polish);
  assert.equal(idle.color, 'var(--site-muted) !important');
  assert.equal(active.color, 'var(--site-heading) !important');
  assert.equal(hover.color, 'var(--site-heading) !important');
  assert.match(declarations(`${dark} .main[data-site-seasonal-scope='true'] .page-wrap .ol-tabs[aria-label="Animal catalog content"]`, polish).background, /var\(--site-paper-raised\)/);
  assert.match(declarations(`${tab}:focus-visible`, polish).outline, /var\(--site-accent-text\)/);
  for (const season of seasons) {
    const palette = darkPalette(season);
    const activeBackground = mix(palette['--site-season'], palette['--site-forest-deep'], .3);
    const hoverBackground = palette['--site-forest-deep'];
    assert.ok(contrast(palette['--site-muted'], palette['--site-paper-raised']) >= 4.5, `${season}: idle admin tab`);
    assert.ok(contrast(palette['--site-heading'], activeBackground) >= 4.5, `${season}: active admin tab`);
    assert.ok(contrast(palette['--site-heading'], hoverBackground) >= 4.5, `${season}: hovered admin tab`);
  }
});

test('polish stays dark-seasonal and avoids broad card badge or nested heading recoloring', () => {
  const rules = polish.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector] of rules.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    assert.ok(selector.trim().startsWith(dark), `Unexpected scope: ${selector.trim()}`);
  }
  assert.doesNotMatch(rules, /\.page-wrap\s+\.pill/);
  assert.doesNotMatch(rules, /\.page-wrap\s+(?:h3|:is\(h1, h2\))\s*\{/);
  assert.doesNotMatch(rules, /\.dialog\s+:is\(h2, h3\)\s*\{/);
  assert.doesNotMatch(rules, /\.(?:cos-name|creature-card|rarity-badge|card-finish|minigame-tile)\b/);
  assert.doesNotMatch(rules, /@keyframes|\banimation\s*:/);
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.ok(app.indexOf("import './pages/site-seasonal-polish.css'") >
    app.indexOf("import './pages/site-seasonal-visual.css'"));
});
