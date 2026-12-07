import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { chooseYouKnowHandGesture, youKnowHandScrollDelta } from './youknow-hand-gesture';

test('ordinary landscape hand scrolling follows the horizontal pointer axis', () => {
  assert.equal(youKnowHandScrollDelta('x', -24, 70, 1), -24);
});

test('the portrait landscape fallback maps vertical swipes to local horizontal scrolling', () => {
  assert.equal(youKnowHandScrollDelta('y', 0, -48, 1.2), -40);
  assert.equal(youKnowHandScrollDelta('y', 0, 36, 1.2), 30);
});

test('invalid rotated scale values never produce a non-finite scroll distance', () => {
  assert.equal(youKnowHandScrollDelta('y', 0, -16, 0), -16);
  assert.equal(youKnowHandScrollDelta('y', 0, -16, Number.NaN), -16);
});

test('short taps remain taps; only legal, aligned drags become plays', () => {
  const base = { canPlay: true, projectedTowardDiscard: 18, alignmentWithDiscard: 0.8, canScroll: true, scrollDelta: 0 };
  assert.equal(chooseYouKnowHandGesture({ ...base, moved: 7 }), 'pending');
  assert.equal(chooseYouKnowHandGesture({ ...base, moved: 20 }), 'play');
  assert.equal(chooseYouKnowHandGesture({ ...base, moved: 20, canPlay: false }), 'pending');
});

test('a hand scroll cannot accidentally play even if it points toward the discard pile', () => {
  assert.equal(chooseYouKnowHandGesture({
    moved: 20,
    canPlay: true,
    projectedTowardDiscard: 18,
    alignmentWithDiscard: 0.8,
    canScroll: true,
    scrollDelta: 12,
  }), 'scroll');
});

test('hand browsing does not capture a gesture when the row cannot scroll', () => {
  assert.equal(chooseYouKnowHandGesture({
    moved: 20,
    canPlay: false,
    projectedTowardDiscard: 0,
    alignmentWithDiscard: 0,
    canScroll: false,
    scrollDelta: 20,
  }), 'pending');
});

test('the fullscreen backdrop is mounted inside the same transformed canvas as the board', () => {
  const fullscreen = readFileSync(new URL('../components/game-fullscreen.tsx', import.meta.url), 'utf8');
  const styles = readFileSync(new URL('../components/youknow-avatar-table.css', import.meta.url), 'utf8');

  assert.match(fullscreen, /<div className="gsf-frame"[^>]*>\s*\{expanded \? expandedBackground : null\}/);
  assert.match(styles, /\.gsf-expanded\.ykat-focus > \.gsf-frame \{[^}]*position:relative;[^}]*isolation:isolate;/s);
  assert.match(styles, /\.gsf-expanded\.ykat-focus > \.gsf-frame > \.gbg \{[^}]*position:absolute;[^}]*inset:0;/s);
  assert.match(styles, /\.gsf-expanded\.ykat-focus\[data-yk-orient=\"landscape\"\] > \.gsf-frame \{[^}]*transform:translateX\(100vw\) rotate\(90deg\);[^}]*transform:translateX\(100dvw\) rotate\(90deg\);/s);
});
