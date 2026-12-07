import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isGameFullscreenActive,
  setGameFullscreenActive,
  setNativeFullscreenActive,
  subscribeGameFullscreenState,
} from './game-fullscreen-state';

afterEach(() => {
  setGameFullscreenActive('fullscreen-test-a', false);
  setGameFullscreenActive('fullscreen-test-b', false);
  setNativeFullscreenActive(false);
});

describe('game fullscreen state', () => {
  it('keeps level-up notices deferred until every expanded game and native fullscreen exit', () => {
    let notifications = 0;
    const unsubscribe = subscribeGameFullscreenState(() => { notifications += 1; });

    setGameFullscreenActive('fullscreen-test-a', true);
    assert.equal(isGameFullscreenActive(), true);
    setGameFullscreenActive('fullscreen-test-b', true);
    setGameFullscreenActive('fullscreen-test-a', false);
    assert.equal(isGameFullscreenActive(), true);

    setNativeFullscreenActive(true);
    setGameFullscreenActive('fullscreen-test-b', false);
    assert.equal(isGameFullscreenActive(), true);
    setNativeFullscreenActive(false);
    assert.equal(isGameFullscreenActive(), false);
    assert.equal(notifications, 6);

    unsubscribe();
  });
});
