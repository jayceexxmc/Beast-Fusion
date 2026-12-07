import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveCratePackPreviewImage } from './crate-pack-preview';

test('a selected pack waits for its own image instead of showing placeholder art', () => {
  assert.equal(resolveCratePackPreviewImage({
    imagePath: 'packs/winter-pack.webp',
    loadedUrl: null,
    loading: true,
    fallbackUrl: '/standard-pack.webp',
  }), null);
});

test('a loaded selected pack uses its exact resolved artwork', () => {
  assert.equal(resolveCratePackPreviewImage({
    imagePath: 'packs/winter-pack.webp',
    loadedUrl: 'https://art.example/winter-pack',
    loading: false,
    fallbackUrl: '/standard-pack.webp',
  }), 'https://art.example/winter-pack');
});

test('missing or failed custom artwork uses the standard branded pack art', () => {
  const fallbackUrl = '/standard-pack.webp';
  assert.equal(resolveCratePackPreviewImage({
    imagePath: null,
    loadedUrl: null,
    loading: false,
    fallbackUrl,
  }), fallbackUrl);
  assert.equal(resolveCratePackPreviewImage({
    imagePath: 'packs/winter-pack.webp',
    loadedUrl: null,
    loading: false,
    fallbackUrl,
  }), fallbackUrl);
});
