import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CUSTOM_VOUCHER_ART_MAX_BYTES,
  FAKIMAL_ART_MAX_BYTES,
  validateCustomTrophyArt,
  validateCustomVoucherArt,
  validateFakimalArt,
} from './art-upload-validation';

const file = (type: string, size: number) => ({ type, size });

test('Fakimal uploads accept still art, GIF, and MP4 within the shared-art limit', () => {
  for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4']) {
    assert.equal(validateFakimalArt(file(type, FAKIMAL_ART_MAX_BYTES)), null, `${type} should be accepted`);
  }
  assert.match(validateFakimalArt(file('video/mp4', FAKIMAL_ART_MAX_BYTES + 1)) ?? '', /8 MB/);
  assert.match(validateFakimalArt(file('video/quicktime', 100)) ?? '', /PNG, JPEG, WebP, or GIF/);
});

test('custom-card art accepts GIF and MP4 up to exactly 4 MiB', () => {
  for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4']) {
    assert.equal(validateCustomVoucherArt(file(type, CUSTOM_VOUCHER_ART_MAX_BYTES)), null, `${type} should be accepted`);
  }
  assert.match(validateCustomVoucherArt(file('video/mp4', CUSTOM_VOUCHER_ART_MAX_BYTES + 1)) ?? '', /4 MB/);
  assert.match(validateCustomVoucherArt(file('image/apng', 100)) ?? '', /PNG, JPEG, WebP, or GIF/);
  assert.match(validateCustomVoucherArt(file('image/gif', 0)) ?? '', /empty/);
});

test('custom trophy uploads keep their existing still-image and GIF-only rules', () => {
  assert.equal(validateCustomTrophyArt(file('image/gif', 8 * 1024 * 1024)), null);
  assert.match(validateCustomTrophyArt(file('video/mp4', 100)) ?? '', /PNG, JPEG, WebP, or GIF/);
  assert.match(validateCustomTrophyArt(file('image/gif', 8 * 1024 * 1024 + 1)) ?? '', /8 MB/);
});
