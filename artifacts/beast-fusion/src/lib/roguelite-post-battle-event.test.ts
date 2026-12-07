import assert from 'node:assert/strict';
import test from 'node:test';
import {
  consumeRoguelitePostBattleEvent,
  continueToRogueliteShop,
  markRoguelitePostBattleEvent,
} from './roguelite-post-battle-event';

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

test('post-battle event marker is consumed once after returning to the run', () => {
  const storage = createStorage();
  markRoguelitePostBattleEvent('battle-1', storage);

  assert.deepEqual(consumeRoguelitePostBattleEvent(storage), { battleId: 'battle-1' });
  assert.equal(consumeRoguelitePostBattleEvent(storage), null);
});

test('post-battle event marker safely handles unavailable storage', () => {
  assert.doesNotThrow(() => markRoguelitePostBattleEvent('battle-1', null));
  assert.equal(consumeRoguelitePostBattleEvent(null), null);
});

test('Continue to shop closes the popup and scrolls the shop after it closes', () => {
  const frames: FrameRequestCallback[] = [];
  let closed = false;
  let scrollOptions: ScrollIntoViewOptions | undefined;

  continueToRogueliteShop(
    () => { closed = true; },
    { scrollIntoView: (options) => { scrollOptions = options; } },
    (callback) => { frames.push(callback); return frames.length; },
  );

  assert.equal(closed, true);
  assert.equal(scrollOptions, undefined);
  assert.equal(frames.length, 1);
  frames.shift()!(0);
  assert.equal(scrollOptions, undefined);
  assert.equal(frames.length, 1);
  frames.shift()!(0);
  assert.deepEqual(scrollOptions, { behavior: 'smooth', block: 'start' });
});
