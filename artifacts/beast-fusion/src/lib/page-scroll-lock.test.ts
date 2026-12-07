import assert from 'node:assert/strict';
import test from 'node:test';
import { lockPageScroll, recoverStalePageScrollLock } from './page-scroll-lock';

test('nested modal locks keep the page fixed until the last dialog closes', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const scrollCalls: unknown[] = [];
  const bodyStyle = {
    position: 'relative', top: '1px', left: '2px', right: '3px', width: '90%', overflow: 'scroll',
  };
  const rootStyle = { overflow: 'auto' };
  const fakeDocument = {
    body: { style: bodyStyle },
    documentElement: { clientWidth: 385, style: rootStyle },
  };
  const fakeWindow = {
    innerWidth: 400,
    scrollX: 12,
    scrollY: 350,
    scrollTo: (position: unknown) => scrollCalls.push(position),
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });

  try {
    const releaseEditor = lockPageScroll();
    const lockedBody = { ...bodyStyle };
    assert.equal(bodyStyle.position, 'fixed');
    assert.equal(bodyStyle.top, '-350px');
    assert.equal(bodyStyle.left, '-12px');
    assert.equal(bodyStyle.right, '15px');
    assert.equal(bodyStyle.overflow, 'hidden');
    assert.equal(rootStyle.overflow, 'hidden');

    const releaseCropDialog = lockPageScroll();
    releaseEditor();
    assert.equal(bodyStyle.position, 'fixed');
    assert.equal(rootStyle.overflow, 'hidden');
    assert.deepEqual(lockedBody, {
      position: 'fixed', top: '-350px', left: '-12px', right: '15px', width: 'auto', overflow: 'hidden',
    });

    releaseCropDialog();
    releaseCropDialog();
    assert.deepEqual(bodyStyle, {
      position: 'relative', top: '1px', left: '2px', right: '3px', width: '90%', overflow: 'scroll',
    });
    assert.equal(rootStyle.overflow, 'auto');
    assert.deepEqual(scrollCalls, [{ left: 12, top: 350, behavior: 'instant' }]);
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('foreground recovery releases only stale locks after all modal dialogs close', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const bodyStyle = {
    position: '', top: '', left: '', right: '', width: '', overflow: '',
  };
  const rootStyle = { overflow: '' };
  const scrollCalls: unknown[] = [];
  let modalOpen = true;
  const fakeDocument = {
    body: { style: bodyStyle, classList: { contains: () => false } },
    documentElement: { clientWidth: 400, style: rootStyle },
    querySelector: () => modalOpen ? {} : null,
  };
  const fakeWindow = {
    innerWidth: 400,
    scrollX: 0,
    scrollY: 90,
    scrollTo: (position: unknown) => scrollCalls.push(position),
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });

  try {
    const release = lockPageScroll();
    assert.equal(recoverStalePageScrollLock(), false);
    assert.equal(bodyStyle.position, 'fixed');

    modalOpen = false;
    assert.equal(recoverStalePageScrollLock(), true);
    assert.equal(bodyStyle.position, '');
    assert.equal(bodyStyle.overflow, '');
    assert.equal(rootStyle.overflow, '');
    assert.deepEqual(scrollCalls, [{ left: 0, top: 90, behavior: 'instant' }]);

    // A delayed React cleanup from before recovery must not affect a new lock.
    release();
    const releaseNewLock = lockPageScroll();
    assert.equal(bodyStyle.position, 'fixed');
    releaseNewLock();
    assert.equal(bodyStyle.position, '');
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
