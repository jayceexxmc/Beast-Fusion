import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('the login logo images are centered without changing global navigation logos', () => {
  const css = readFileSync(new URL('../components/auth-catalog-background.css', import.meta.url), 'utf8');
  assert.match(css, /\.auth-screen\.auth-screen-catalog \.auth-form > \.brand-full-logo \{[^}]*margin:0 auto 20px;[^}]*object-position:center/);
  assert.match(css, /\.auth-screen\.auth-screen-catalog \.auth-art > \.brand-full-logo \{[^}]*margin-inline:auto;object-position:center/);
});
