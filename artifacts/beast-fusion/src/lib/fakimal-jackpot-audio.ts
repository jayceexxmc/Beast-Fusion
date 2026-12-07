import { activeGameAudioContext, gameAudioDestination, gameSoundsEnabled, registerGameAudioSource, subscribeGameSounds, whenGameAudioReady } from './game-audio';

/** Original, locally synthesized JRPG-style brass and chime fanfare. */
export function playFakimalJackpotFanfare(): () => void {
  if (!gameSoundsEnabled() || typeof document === 'undefined' || document.hidden) return () => {};
  const sources: OscillatorNode[] = [];
  let cancelled = false;
  let unsubscribe = () => {};
  const onVisibility = () => { if (document.hidden) stop(); };
  const stop = () => {
    cancelled = true;
    unsubscribe();
    document.removeEventListener('visibilitychange', onVisibility);
    for (const source of sources) {
      try { source.stop(); } catch { /* Already finished. */ }
    }
    sources.length = 0;
  };
  unsubscribe = subscribeGameSounds(() => { if (!gameSoundsEnabled()) stop(); });
  document.addEventListener('visibilitychange', onVisibility);
  const startFanfare = (ctx: AudioContext | null) => {
  if (!ctx || cancelled) return;
  try {
    const start = ctx.currentTime + .025;
    const note = (midi: number, offset: number, duration: number, volume: number, type: OscillatorType = 'triangle') => {
      const source = ctx.createOscillator();
      const envelope = ctx.createGain();
      const at = start + offset;
      source.type = type;
      source.frequency.setValueAtTime(440 * 2 ** ((midi - 69) / 12), at);
      envelope.gain.setValueAtTime(.0001, at);
      // Share the existing 40%-quieter victory mix, without changing other SFX.
      envelope.gain.linearRampToValueAtTime(volume * .6, at + .025);
      envelope.gain.exponentialRampToValueAtTime(.0001, at + duration);
      source.connect(envelope).connect(gameAudioDestination(ctx));
      sources.push(source);
      registerGameAudioSource(ctx, source, [envelope]);
      source.start(at);
      source.stop(at + duration);
    };
    // A new melody, not a reproduction of any existing game soundtrack.
    const melody = [
      [74, 0, .2], [69, .22, .18], [74, .44, .24], [78, .72, .35],
      [76, 1.1, .2], [74, 1.34, .32], [81, 1.72, .5], [78, 2.28, .34],
      [79, 2.7, .35], [76, 3.1, .35], [86, 3.58, 1.65],
    ];
    for (const [midi, offset, duration] of melody) {
      note(midi, offset, duration, .09, 'sawtooth');
      note(midi - 12, offset, duration, .055);
    }
    for (const [offset, chord] of [
      [0, [50, 57, 62]], [1.72, [55, 62, 67]],
      [2.7, [57, 64, 69]], [3.58, [50, 57, 62, 66]],
    ] as const) {
      for (const midi of chord) note(midi, offset, offset === 3.58 ? 2.1 : .8, .026);
    }
    [86, 90, 93, 98, 93, 90].forEach((midi, index) =>
      note(midi, 4.05 + index * .18, .65, .026, 'sine'));
  } catch {
    // A celebration must never prevent receipt delivery or card inspection.
    stop();
  }
  };
  const ready = activeGameAudioContext();
  if (ready) startFanfare(ready);
  else void whenGameAudioReady().then(startFanfare);
  return stop;
}
