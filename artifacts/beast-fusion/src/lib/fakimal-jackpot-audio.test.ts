import test from 'node:test';
import assert from 'node:assert/strict';
import { playFakimalJackpotFanfare } from './fakimal-jackpot-audio';
import { setGameSoundsEnabled, unlockGameAudio } from './game-audio';

const oscillators: { stops: number; starts: number; frequency: number }[] = [];
const peaks: number[] = [];
const values = new Map<string, string>();
let audioState = 'running';
let resumeGate = Promise.resolve();
const fakeNode = () => ({ connect() { return this; }, disconnect() {} });
const fakeWindow = Object.assign(new EventTarget(), {
  AudioContext: class {
    get state() { return audioState; }
    currentTime = 10;
    destination = fakeNode();
    resume() { return resumeGate; }
    createDynamicsCompressor() { return fakeNode(); }
    createGain() {
      return Object.assign(fakeNode(), {
        gain: {
          value: 0,
          setValueAtTime() {},
          linearRampToValueAtTime(value: number) { peaks.push(value); },
          exponentialRampToValueAtTime() {},
        },
      });
    }
    createOscillator() {
      const record = { stops: 0, starts: 0, frequency: 0 };
      oscillators.push(record);
      return Object.assign(fakeNode(), {
        frequency: { setValueAtTime(value: number) { record.frequency = value; } },
        start() { record.starts++; },
        stop() { record.stops++; },
      });
    }
  },
});
Object.assign(globalThis, {
  window: fakeWindow,
  document: Object.assign(new EventTarget(), { hidden: false }),
  localStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) },
});

test('the original fanfare schedules finite notes at the existing quieter victory volume', () => {
  setGameSoundsEnabled(true);
  unlockGameAudio();
  const stop = playFakimalJackpotFanfare();
  assert.ok(oscillators.length > 30);
  assert.ok(oscillators.every(o => o.starts === 1 && o.stops === 1 && Number.isFinite(o.frequency)));
  assert.ok(Math.max(...peaks) <= .09 * .6);
  stop();
  assert.ok(oscillators.every(o => o.stops === 2));
});

test('shared SFX mute prevents the jackpot fanfare from starting', () => {
  setGameSoundsEnabled(false);
  const count = oscillators.length;
  playFakimalJackpotFanfare()();
  assert.equal(oscillators.length, count);
});

test('hiding the page prevents the jackpot fanfare from starting', () => {
  setGameSoundsEnabled(true);
  Object.assign(document, { hidden: true });
  const count = oscillators.length;
  playFakimalJackpotFanfare()();
  assert.equal(oscillators.length, count);
  Object.assign(document, { hidden: false });
});

test('a fast receipt waits for the gesture audio context to finish resuming', async () => {
  let resume!: () => void;
  audioState = 'suspended';
  resumeGate = new Promise(resolve => { resume = resolve; });
  unlockGameAudio();
  const count = oscillators.length;
  const stop = playFakimalJackpotFanfare();
  assert.equal(oscillators.length, count);
  audioState = 'running';
  resume();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(oscillators.length > count);
  stop();
});

test('closing a pending celebration prevents late audio', async () => {
  let resume!: () => void;
  audioState = 'suspended';
  resumeGate = new Promise(resolve => { resume = resolve; });
  unlockGameAudio();
  const count = oscillators.length;
  playFakimalJackpotFanfare()();
  audioState = 'running';
  resume();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(oscillators.length, count);
});

test('muting while audio resumes consumes the fanfare even after unmuting', async () => {
  let resume!: () => void;
  audioState = 'suspended';
  resumeGate = new Promise(resolve => { resume = resolve; });
  unlockGameAudio();
  const count = oscillators.length;
  playFakimalJackpotFanfare();
  setGameSoundsEnabled(false);
  setGameSoundsEnabled(true);
  audioState = 'running';
  resume();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(oscillators.length, count);
});
