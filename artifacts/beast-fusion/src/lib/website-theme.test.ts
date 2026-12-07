import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { forceDarkTheme } from './website-theme';

test('dark mode replaces any previous root appearance without discarding other classes', () => {
  for (const previous of ['light', 'dark', undefined]) {
    const classes = new Set(['existing-page-class']);
    const root = {
      dataset: { theme: previous },
      classList: { add: (...tokens: string[]) => tokens.forEach(token => classes.add(token)) },
      style: { colorScheme: 'light' },
    };
    forceDarkTheme(root);
    forceDarkTheme(root);
    assert.equal(root.dataset.theme, 'dark');
    assert.equal(root.style.colorScheme, 'dark');
    assert.deepEqual([...classes], ['existing-page-class', 'dark']);
  }
});

test('the initial HTML is already dark before scripts, storage or device preferences can run', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.match(html, /<html[^>]*class="dark"[^>]*data-theme="dark"[^>]*style="color-scheme: dark"/);
  assert.doesNotMatch(html, /beast-fusion-theme|prefers-color-scheme/);
});

test('theme switching is gone while independent animation preferences remain available', () => {
  const provider = readFileSync(new URL('../components/theme-provider.tsx', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(provider, /matchMedia|beast-fusion-theme|setMode|ThemeToggle|Choose your theme/);
  assert.doesNotMatch(app, /ThemeToggle/);
  assert.match(provider, /forceDarkTheme\(\)/);
  assert.match(provider, /initializeMotionPreference\(\)/);
  assert.match(provider, /button-motion-full/);
  assert.match(provider, /button-motion-reduced/);
  assert.match(provider, /event\.key === motionKey/);
  const toasts = readFileSync(new URL('../components/ui/sonner.tsx', import.meta.url), 'utf8');
  assert.match(toasts, /\{\.\.\.props\}\s+theme="dark"/);
  const crates = readFileSync(new URL('../components/crate-opening-dialog.css', import.meta.url), 'utf8');
  assert.doesNotMatch(crates, /prefers-color-scheme/);
  assert.match(crates, /html\[data-theme="dark"\] \.cod-photo/);
});
