import assert from 'node:assert/strict';
import test from 'node:test';
import { artworkForCardFx } from './fakimal-art-preference';

test('Fakimal art uses the animated asset when Card FX is on', () => {
  const selected = artworkForCardFx({
    image_path: 'shared:catalog/legacy.png',
    image_url: 'https://example.test/legacy.png',
    fakimal_still_art_path: 'shared:catalog/still.png',
    fakimal_still_art_url: 'https://example.test/still.png',
    fakimal_animated_art_path: 'shared:catalog/loop.mp4',
    fakimal_animated_art_url: 'https://example.test/loop.mp4',
  }, true);

  assert.equal(selected?.image_path, 'shared:catalog/loop.mp4');
  assert.equal(selected?.image_url, 'https://example.test/loop.mp4');
});

test('Fakimal art uses the still asset when Card FX is off', () => {
  const selected = artworkForCardFx({
    image_path: 'shared:catalog/loop.gif',
    image_url: 'https://example.test/loop.gif',
    fakimal_still_art_path: 'shared:catalog/still.webp',
    fakimal_still_art_url: 'https://example.test/still.webp',
    fakimal_animated_art_path: 'shared:catalog/loop.gif',
    fakimal_animated_art_url: 'https://example.test/loop.gif',
  }, false);

  assert.equal(selected?.image_path, 'shared:catalog/still.webp');
  assert.equal(selected?.image_url, 'https://example.test/still.webp');
});

test('1/1 Fakimals can force animated artwork when Card FX is off', () => {
  const selected = artworkForCardFx({
    image_path: 'shared:catalog/still.webp',
    image_url: 'https://example.test/still.webp',
    fakimal_still_art_path: 'shared:catalog/still.webp',
    fakimal_still_art_url: 'https://example.test/still.webp',
    fakimal_animated_art_path: 'shared:catalog/loop.mp4',
    fakimal_animated_art_url: 'https://example.test/loop.mp4',
  }, false, true);

  assert.equal(selected?.image_path, 'shared:catalog/loop.mp4');
  assert.equal(selected?.image_url, 'https://example.test/loop.mp4');
});

test('Fakimal artwork falls back to its available art when one version is missing', () => {
  const animatedOnly = {
    image_path: 'shared:catalog/loop.mp4',
    image_url: 'https://example.test/loop.mp4',
    fakimal_animated_art_path: 'shared:catalog/loop.mp4',
    fakimal_animated_art_url: 'https://example.test/loop.mp4',
  };

  assert.equal(artworkForCardFx(animatedOnly, false)?.image_path, animatedOnly.image_path);
  assert.equal(artworkForCardFx(animatedOnly, true)?.image_url, animatedOnly.image_url);
});
