import assert from 'node:assert/strict';
import test from 'node:test';
import { trophyWarsFullscreenViewportSize } from './trophy-wars-fullscreen';

test('initial portrait fullscreen uses the current viewport dimensions', () => {
  assert.deepEqual(trophyWarsFullscreenViewportSize(412, 915), {
    width: '412px',
    height: '915px',
  });
});

test('viewport changes recalculate fullscreen dimensions after rotation', () => {
  assert.deepEqual(trophyWarsFullscreenViewportSize(915, 412), {
    width: '915px',
    height: '412px',
  });
});

test('fullscreen height follows the visual viewport when browser chrome changes', () => {
  assert.deepEqual(trophyWarsFullscreenViewportSize(412, 915, 840.4), {
    width: '412px',
    height: '840px',
  });
});
