import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { FakimalPullLabel } from './fakimal-pull-label';

test('first ordinary Fakimal copy shows NEW', () => {
  const html = renderToStaticMarkup(<FakimalPullLabel copies={1} />);
  assert.match(html, />NEW</);
  assert.match(html, /is-new/);
  assert.match(html, /aria-label="New Fakimal added to your collection"/);
});

test('second and later Fakimal copies show DUPLICATE', () => {
  for (const copies of [2, 3, 100]) {
    const html = renderToStaticMarkup(<FakimalPullLabel copies={copies} />);
    assert.match(html, />DUPLICATE</);
    assert.match(html, /is-duplicate/);
  }
});

test('unique one-of-one pull shows NEW', () => {
  assert.match(renderToStaticMarkup(<FakimalPullLabel copies={1} />), />NEW</);
});

test('saved first-pull receipt stays NEW after subsequent copies are obtained', () => {
  const firstPull = { copies: 1 };
  const currentCollection = { copies: 5 };
  assert.match(renderToStaticMarkup(<FakimalPullLabel copies={firstPull.copies} />), />NEW</);
  assert.match(renderToStaticMarkup(<FakimalPullLabel copies={currentCollection.copies} />), />DUPLICATE</);
});

test('both pack modes show the receipt label in the result and enlarged preview', () => {
  const source = readFileSync(new URL('./fakimal-pack-shop.tsx', import.meta.url), 'utf8');
  assert.equal(source.match(/<FakimalPullLabel copies=\{purchase\.card\.copies\}/g)?.length, 2);
  assert.match(source, /label-fakimal-pull-\$\{mode\}/);
  assert.match(source, /previewLabel=\{<FakimalPullLabel/);
});
