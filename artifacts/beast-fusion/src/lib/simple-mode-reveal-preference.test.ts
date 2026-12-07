import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readDefaultSimpleModeFastRevealPreference,
  readSimpleModeFastRevealPreference,
  setSimpleModeFastRevealPreference,
} from './simple-mode-reveal-preference';

test('Simple Mode 2× reveal defaults on and preserves an explicit opt-out', () => {
  assert.equal(readDefaultSimpleModeFastRevealPreference(null), true);
  assert.equal(readDefaultSimpleModeFastRevealPreference('true'), true);
  assert.equal(readDefaultSimpleModeFastRevealPreference('false'), false);
});

test('Simple Mode 2× reveal preference survives reloads on this device', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const stored = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
      },
    },
  });

  try {
    assert.equal(readSimpleModeFastRevealPreference(), true);
    setSimpleModeFastRevealPreference(false);
    assert.equal(readSimpleModeFastRevealPreference(), false);
    setSimpleModeFastRevealPreference(true);
    assert.equal(readSimpleModeFastRevealPreference(), true);
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
