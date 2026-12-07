import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveOfflineBackAction } from './offline-navigation';

test('Android Back closes the last open disclosure before closing a game', () => {
  assert.equal(resolveOfflineBackAction({
    hasOpenDisclosure: true,
    hasOpenGame: true,
    canGoBack: false,
  }), 'close-disclosure');
});

test('Android Back closes Word Rush before leaving the app', () => {
  assert.equal(resolveOfflineBackAction({
    hasOpenDisclosure: false,
    hasOpenGame: true,
    canGoBack: false,
  }), 'close-game');
});

test('Android Back follows web history, then exits at the root screen', () => {
  assert.equal(resolveOfflineBackAction({
    hasOpenDisclosure: false,
    hasOpenGame: false,
    canGoBack: true,
  }), 'navigate-back');
  assert.equal(resolveOfflineBackAction({
    hasOpenDisclosure: false,
    hasOpenGame: false,
    canGoBack: false,
  }), 'exit-app');
});
