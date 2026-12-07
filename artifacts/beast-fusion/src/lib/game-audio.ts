export type GameSound = 'card' | 'soft-card' | 'slide' | 'place' | 'capture' | 'jump'
  | 'trophy-move' | 'trophy-hit' | 'trophy-miss' | 'trophy-protect' | 'trophy-counter' | 'trophy-powerup'
  | 'trophy-explosion' | 'peg-launch' | 'peg-hit' | 'peg-clear'
  | 'correct' | 'incorrect' | 'victory' | 'defeat' | 'cha-ching' | 'trophy-reward';
let context: AudioContext | null = null;
let master: GainNode | null = null;
let pendingResume: Promise<void> | null = null;
const listeners = new Set<() => void>();
const sources = new Set<AudioScheduledSourceNode>();
function saved(): boolean {
  try { return (localStorage.getItem('bf:game-sfx') ?? localStorage.getItem('bf:arena-sfx')) !== 'false'; }
  catch { return true; }
}
let enabled = saved();
export const gameSoundsEnabled = () => enabled;
export function subscribeGameSounds(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function activeGameAudioContext() {
  if (!enabled || typeof document === 'undefined' || document.hidden) return null;
  return context?.state === 'running' ? context : null;
}
/** Wait only for audio already unlocked by a real player gesture. */
export async function whenGameAudioReady() {
  await pendingResume;
  return activeGameAudioContext();
}
export function unlockGameAudio() {
  try {
    const Constructor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Constructor) return false;
    if (!context) {
      context = new Constructor();
      master = context.createGain(); master.gain.value = .45;
      const limiter = context.createDynamicsCompressor();
      master.connect(limiter).connect(context.destination);
    }
    pendingResume = context.resume().catch(() => { /* The next player gesture may retry. */ });
    return true;
  } catch { return false; }
}
function stopEffects() {
  for (const source of sources) { try { source.stop(); } catch { /* Already ended. */ } }
  sources.clear();
}
export function gameAudioDestination(ctx: AudioContext): AudioNode { return ctx === context && master ? master : ctx.destination; }
export function registerGameAudioSource(ctx: AudioContext, source: AudioScheduledSourceNode, nodes: AudioNode[]) {
  if (ctx === context) track(source, nodes);
}
export function setGameSoundsEnabled(value: boolean) {
  enabled = value;
  try { localStorage.setItem('bf:game-sfx', String(value)); localStorage.setItem('bf:arena-sfx', String(value)); } catch { /* Device-only memory still works. */ }
  if (!value) stopEffects();
  listeners.forEach(listener => listener());
}
function track(source: AudioScheduledSourceNode, nodes: AudioNode[]) {
  sources.add(source);
  source.onended = () => { sources.delete(source); source.disconnect(); nodes.forEach(node => node.disconnect()); };
}
function tone(ctx: AudioContext, hz: number, at: number, duration: number, volume: number, type: OscillatorType = 'sine', endHz = hz, attack = .012) {
  const source = ctx.createOscillator(), gain = ctx.createGain();
  source.type = type; source.frequency.setValueAtTime(hz, at); source.frequency.exponentialRampToValueAtTime(endHz, at + duration);
  gain.gain.setValueAtTime(.001, at); gain.gain.linearRampToValueAtTime(volume, at + attack);
  gain.gain.exponentialRampToValueAtTime(.001, at + duration);
  source.connect(gain).connect(master!); track(source, [gain]); source.start(at); source.stop(at + duration);
}
function brush(ctx: AudioContext, at: number, duration: number, frequency: number, volume: number, attack = .012, type: BiquadFilterType = 'bandpass') {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  source.buffer = buffer; filter.type = type; filter.frequency.value = frequency;
  if (type === 'lowpass') filter.Q.value = .5;
  gain.gain.setValueAtTime(.001, at); gain.gain.linearRampToValueAtTime(volume, at + attack); gain.gain.exponentialRampToValueAtTime(.001, at + duration);
  source.connect(filter).connect(gain).connect(master!); track(source, [filter, gain]); source.start(at); source.stop(at + duration);
}
/** Generated locally: no audio downloads or server work, including offline play. */
export function playGameSound(sound: GameSound, delay = 0) {
  const ctx = activeGameAudioContext();
  if (!ctx) return;
  try {
    const at = ctx.currentTime + Math.max(0, delay);
    if (sound === 'card') { brush(ctx, at, .13, 2800, .34); tone(ctx, 180, at + .055, .09, .18, 'triangle', 90); }
    if (sound === 'soft-card') {
      // Card tables: quiet, rounded paper rustle without a bass thump or sharp crack.
      brush(ctx, at, .24, 1100, .07, .045, 'lowpass');
      tone(ctx, 420, at + .035, .18, .018, 'sine', 360, .045);
    }
    if (sound === 'slide') {
      brush(ctx, at, .105, 700, .04, .03, 'lowpass');
      tone(ctx, 330, at, .1, .022, 'sine', 395, .022);
    }
    if (sound === 'place') {
      // Rounded, lightly bouncing landing, without a sharp impact.
      tone(ctx, 460, at, .09, .055, 'sine', 350, .018);
      tone(ctx, 300, at + .045, .075, .022, 'sine', 360, .018);
    }
    if (sound === 'cha-ching') {
      // A short, bright two-note coin chime for confirmed purchases.
      tone(ctx, 820, at, .2, .11, 'triangle', 1080, .012);
      tone(ctx, 1318.5, at + .12, .34, .12, 'sine', 1760, .012);
      tone(ctx, 659.25, at + .08, .22, .045, 'triangle', 523.25, .025);
    }
    if (sound === 'trophy-reward') {
      // A soft coin cascade followed by a rising, sparkling treasure flourish.
      brush(ctx, at, .32, 4200, .018, .004, 'highpass');
      [1318.5, 1760, 2093].forEach((hz, i) => {
        const start = at + i * .085;
        tone(ctx, hz, start, .14, .052 - i * .008, 'sine', hz * .82, .004);
        tone(ctx, hz * 1.5, start + .012, .09, .014, 'sine', hz * 1.18, .003);
      });
      [659.25, 987.77, 1318.5].forEach((hz, i) =>
        tone(ctx, hz, at + .2 + i * .085, .28, .07, 'triangle', hz * 1.015, .009),
      );
      tone(ctx, 1760, at + .46, .42, .06, 'sine', 1975.5, .01);
      tone(ctx, 987.77, at + .46, .38, .035, 'sine');
    }
    if (sound === 'capture') {
      // Gentle, rounded capture cue instead of the loud metallic clang.
      tone(ctx, 440, at, .18, .038, 'sine', 330, .035);
      tone(ctx, 660, at + .045, .16, .016, 'sine', 495, .035);
    }
    if (sound === 'jump') {
      tone(ctx, 330, at, .075, .045, 'sine', 520, .02);
      tone(ctx, 470, at + .06, .085, .035, 'sine', 310, .02);
    }
    if (sound === 'peg-launch') {
      // A quiet, rounded pluck with a short upward shimmer.
      tone(ctx, 255, at, .2, .027, 'triangle', 430, .025);
      tone(ctx, 690, at + .045, .16, .012, 'sine', 880, .03);
    }
    if (sound === 'peg-hit') {
      // Soft crystal/wood plink; intentionally low volume for repeated hits.
      tone(ctx, 720, at, .105, .024, 'sine', 560, .008);
      tone(ctx, 1046.5, at + .018, .11, .009, 'sine', 880, .008);
    }
    if (sound === 'peg-clear') {
      [523.25, 659.25, 783.99, 1046.5].forEach((hz, i) =>
        tone(ctx, hz, at + i * .12, .28, .035 - i * .004, 'sine', hz * 1.015, .02),
      );
    }
    if (sound === 'trophy-move') {
      brush(ctx, at, .16, 1500, .025, .035, 'lowpass');
      tone(ctx, 300, at, .13, .035, 'sine', 430, .025);
      tone(ctx, 420, at + .09, .1, .022, 'sine', 360, .02);
    }
    if (sound === 'trophy-hit') {
      brush(ctx, at, .12, 380, .04, .008, 'lowpass');
      tone(ctx, 215, at, .14, .055, 'sine', 145, .012);
      tone(ctx, 330, at + .035, .11, .025, 'triangle', 240, .018);
    }
    if (sound === 'trophy-explosion') {
      // A soft, short low-end thump and filtered debris burst for Exploder clashes.
      brush(ctx, at, .36, 380, .028, .01, 'lowpass');
      tone(ctx, 96, at, .3, .035, 'sine', 48, .015);
      tone(ctx, 180, at + .055, .18, .012, 'triangle', 88, .02);
    }
    if (sound === 'trophy-miss') {
      brush(ctx, at, .17, 1100, .022, .045, 'lowpass');
      tone(ctx, 490, at, .18, .035, 'sine', 260, .035);
    }
    if (sound === 'trophy-protect') {
      tone(ctx, 523.25, at, .16, .047, 'sine', 587.33, .02);
      tone(ctx, 783.99, at + .09, .2, .04, 'triangle', 659.25, .025);
    }
    if (sound === 'trophy-counter') {
      tone(ctx, 620, at, .12, .04, 'triangle', 420, .018);
      tone(ctx, 420, at + .105, .15, .045, 'sine', 740, .02);
      tone(ctx, 880, at + .2, .12, .025, 'sine', 660, .02);
    }
    if (sound === 'trophy-powerup') {
      brush(ctx, at, .22, 3500, .014, .02, 'highpass');
      [523.25, 659.25, 783.99, 1046.5].forEach((hz, i) =>
        tone(ctx, hz, at + i * .07, .16, .04 - i * .004, 'sine', hz * 1.04, .015),
      );
    }
    if (sound === 'correct') [659.25, 880, 1318.5].forEach((hz, i) => tone(ctx, hz, at + i * .075, .4, .13));
    if (sound === 'incorrect') { tone(ctx, 110, at, .28, .13, 'sawtooth', 82); tone(ctx, 116, at, .25, .07, 'square', 87); }
    if (sound === 'defeat') {
      // A gentle, descending minor-key theme: brief feedback, not a harsh buzzer.
      [392, 349.23, 311.13, 261.63].forEach((hz, i) => {
        const start = at + i * .2, length = i === 3 ? .65 : .26;
        tone(ctx, hz, start, length, .16, 'triangle');
        tone(ctx, hz / 2, start, length, .045, 'sine');
      });
      [130.81, 155.56, 196].forEach(hz => tone(ctx, hz, at + .6, .7, .035, 'sine'));
    }
    if (sound === 'victory') {
      // A short major-key brass fanfare with a sustained final chord.
      const volume = .6; // 40% quieter across every game's victory cue.
      [392, 392, 523.25, 659.25, 783.99].forEach((hz, i) => {
        const start = at + [0, .18, .39, .65, .93][i], length = i === 4 ? 1.15 : .22;
        tone(ctx, hz, start, length, .13 * volume, 'sawtooth');
        tone(ctx, hz * 2, start, length, .035 * volume, 'triangle');
      });
      [261.63, 329.63, 392].forEach(hz => tone(ctx, hz, at + .93, 1.2, .055 * volume, 'triangle'));
    }
  } catch { /* Audio must never interrupt a move or reward. */ }
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopEffects(); });
  window.addEventListener('storage', event => {
    if (event.key !== 'bf:game-sfx' && event.key !== 'bf:arena-sfx') return;
    enabled = saved(); if (!enabled) stopEffects();
    listeners.forEach(listener => listener());
  });
}
