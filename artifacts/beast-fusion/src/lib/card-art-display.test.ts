import assert from 'node:assert/strict';
import test from 'node:test';
import { cardDisplayArtPath, fusionArtSource, normalizeCardCropZoom } from './card-art-display';

const owner = '22222222-2222-4222-8222-222222222222';
const cardId = '33333333-3333-4333-8333-333333333333';
const shared = 'approved/fusion.png';

test('card crop zoom is clamped to the supported range', () => {
  assert.equal(normalizeCardCropZoom(undefined), 1);
  assert.equal(normalizeCardCropZoom(1.6), 1.6);
  assert.equal(normalizeCardCropZoom(0.5), 1);
  assert.equal(normalizeCardCropZoom(3), 2.5);
});

test('approved shared artwork replaces a generated Fusion Lab image', () => {
  assert.equal(cardDisplayArtPath({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/fusions/${cardId}.jpg`,
    shared_image_path: shared,
    discovery_private_image_path: 'founder/submission.png',
    discovery_art_status: 'approved',
  }), `shared:${shared}`);
});

test('approved shared artwork replaces generated reward-fusion artwork', () => {
  assert.equal(cardDisplayArtPath({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/reward-fusions/${cardId}.jpg`,
    shared_image_path: shared,
  }), `shared:${shared}`);
});

test('approved shared artwork replaces explicitly tagged generated fusion art', () => {
  assert.equal(cardDisplayArtPath({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/fusions/generated/44444444-4444-4444-8444-444444444444.jpg`,
    shared_image_path: shared,
  }), `shared:${shared}`);
});

test('daily fusion discoveries load shared founder art from the catalog bucket', () => {
  assert.equal(cardDisplayArtPath({
    id: cardId,
    category: 'Fusion',
    image_path: null,
    shared_image_path: `fusion-founders/${'a'.repeat(64)}.jpg`,
  }), `shared:fusion-founders/${'a'.repeat(64)}.jpg`);
});

test('founder art remains private and visible while review is pending', () => {
  assert.equal(cardDisplayArtPath({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/fusions/${cardId}.jpg`,
    shared_image_path: shared,
    discovery_private_image_path: 'founder/submission.png',
    discovery_art_status: 'pending',
  }), 'discovery:founder/submission.png');
});

test('a player-uploaded image remains preferred over shared artwork', () => {
  assert.equal(cardDisplayArtPath({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/fusions/${cardId}.webp`,
    shared_image_path: shared,
  }), `${owner}/fusions/${cardId}.webp`);
});

test('fusion art source separates generated art from personal uploads', () => {
  assert.equal(fusionArtSource({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/fusions/${cardId}.jpg`,
  }), 'generated');
  assert.equal(fusionArtSource({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/fusions/44444444-4444-4444-8444-444444444444.webp`,
  }), 'uploaded');
  assert.equal(fusionArtSource({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/fusions/generated/44444444-4444-4444-8444-444444444444.jpg`,
  }), 'generated');
  assert.equal(fusionArtSource({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/${cardId}/cloudflare-retries/44444444-4444-4444-8444-444444444444.jpg`,
  }), 'generated');
  assert.equal(fusionArtSource({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/reward-fusions/${cardId}.jpg`,
  }), 'generated');
});

test('ambiguous legacy fusion JPEGs are not mislabeled as uploads', () => {
  assert.equal(fusionArtSource({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: `${owner}/fusions/44444444-4444-4444-8444-444444444444.jpg`,
  }), 'other');
});

test('fusion art source ignores animals and fusions without personal art', () => {
  assert.equal(fusionArtSource({
    id: cardId,
    owner_id: owner,
    category: 'Animal',
    image_path: `${owner}/fusions/${cardId}.jpg`,
  }), null);
  assert.equal(fusionArtSource({
    id: cardId,
    owner_id: owner,
    category: 'Fusion',
    image_path: null,
  }), null);
});
