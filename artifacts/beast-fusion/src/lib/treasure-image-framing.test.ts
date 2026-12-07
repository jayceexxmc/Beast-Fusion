import assert from 'node:assert/strict';
import test from 'node:test';
import { TREASURE_FRAME_ASPECT, treasureCropRect } from './treasure-image-framing';

test('treasure crop keeps a centered 4:3 frame at default zoom', () => {
  assert.deepEqual(treasureCropRect(1200, 1200, { x: 50, y: 50, zoom: 1 }), {
    left: 0,
    top: 150,
    width: 1200,
    height: 900,
  });
  assert.equal(TREASURE_FRAME_ASPECT, 4 / 3);
});

test('treasure crop pans and zooms while staying inside the source image', () => {
  const crop = treasureCropRect(1600, 900, { x: 100, y: 0, zoom: 2 });
  assert.deepEqual(crop, { left: 1000, top: 0, width: 600, height: 450 });
  assert.ok(crop.left >= 0 && crop.top >= 0);
  assert.ok(crop.left + crop.width <= 1600);
  assert.ok(crop.top + crop.height <= 900);
});

test('invalid dimensions fail instead of producing a blank crop', () => {
  assert.throws(() => treasureCropRect(0, 100, { x: 50, y: 50, zoom: 1 }), /invalid image dimensions/i);
});
