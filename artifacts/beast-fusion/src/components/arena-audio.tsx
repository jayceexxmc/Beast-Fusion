import { useEffect, useRef, useState } from 'react';
import { arenaMusicUrl, loadArenaMusic } from '@/lib/arena-music';
import type { ScoringCard } from '@/lib/arena-scoring';
import { GameSoundToggle, useGameSounds, useGameVictory, useGameMusic } from './game-audio';
import { claimModeMusic, musicVolume, subscribeMusicVolume } from '@/lib/music-state';
import { MusicVolumeControl } from './music-volume';
import { activeGameAudioContext, gameAudioDestination, registerGameAudioSource } from '@/lib/game-audio';

let context: AudioContext | null = null;
let musicOutput: GainNode | null = null;
const musicSources = new Set<OscillatorNode>();
function audioContext() {
  context ??= new AudioContext();
  if (!musicOutput) { musicOutput = context.createGain(); musicOutput.gain.value = musicVolume(); musicOutput.connect(context.destination); }
  void context.resume().catch(() => {}); return context;
}
function noise(ctx: AudioContext, duration: number, frequency: number, at: number, volume: number) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * duration, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource(); source.buffer = buffer;
  const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = frequency;
  const gain = ctx.createGain(); gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(volume, at + .12); gain.gain.exponentialRampToValueAtTime(.001, at + duration);
  source.connect(filter).connect(gain).connect(gameAudioDestination(ctx)); registerGameAudioSource(ctx, source, [filter, gain]); source.start(at); source.stop(at + duration);
}
function tone(ctx: AudioContext, hz: number, at: number, duration: number, volume: number, endHz = hz) {
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = 'sine'; osc.frequency.setValueAtTime(hz, at); osc.frequency.exponentialRampToValueAtTime(endHz, at + duration);
  gain.gain.setValueAtTime(.001, at); gain.gain.linearRampToValueAtTime(volume, at + .05); gain.gain.exponentialRampToValueAtTime(.001, at + duration);
  osc.connect(gain).connect(ctx === context ? musicOutput! : gameAudioDestination(ctx)); registerGameAudioSource(ctx, osc, [gain]);
  if (ctx === context) { musicSources.add(osc); osc.addEventListener('ended', () => { musicSources.delete(osc); osc.disconnect(); gain.disconnect(); }); }
  osc.start(at); osc.stop(at + duration);
}
function playCard(card: ScoringCard, delay: number) {
  const ctx = activeGameAudioContext();
  if (!ctx) return;
  const at = ctx.currentTime + delay;
  if (card.category === 'Fusion') { tone(ctx, 160, at, .7, .07, 950); tone(ctx, 720, at + .15, .8, .045, 220); }
  else if (card.element === 'Water') noise(ctx, 1.4, 850, at, .13);
  else if (card.element === 'Air') noise(ctx, 1.1, 3200, at, .07);
  else { noise(ctx, .5, 220, at, .18); noise(ctx, .3, 500, at + .18, .08); tone(ctx, 65, at, .55, .07); }
}
export function ArenaAudioControls({ revealKey, cards = [], gameKey, won = false, active = false }: { revealKey?: string; cards?: ScoringCard[]; gameKey?: string; won?: boolean; active?: boolean }) {
  const effects = useGameSounds();
  useGameVictory(gameKey, won, active);
  const [music, setMusic] = useGameMusic();
  const [unlocked, setUnlocked] = useState(false);
  const [audioError, setAudioError] = useState('');
  const customMusic = useRef<HTMLAudioElement | null>(null);
  const lastReveal = useRef<string | undefined>(undefined);
  const cardsRef = useRef(cards); cardsRef.current = cards;
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const sync = () => {
      const volume = musicVolume();
      if (customMusic.current) customMusic.current.volume = .22 * volume;
      if (context && musicOutput) {
        const at = context.currentTime;
        musicOutput.gain.cancelScheduledValues(at);
        musicOutput.gain.setValueAtTime(musicOutput.gain.value, at);
        musicOutput.gain.linearRampToValueAtTime(volume, at + .03);
      }
    };
    sync(); return subscribeMusicVolume(sync);
  }, []);
  useEffect(() => { const change = () => setVisible(!document.hidden); document.addEventListener('visibilitychange', change); return () => document.removeEventListener('visibilitychange', change); }, []);
  useEffect(() => {
    if (!music || !visible) return;
    const unlock = () => {
      try {
        const ctx = audioContext();
        void ctx.resume().then(() => { if (ctx.state === 'running') setUnlocked(true); }).catch(() => {});
      } catch { setAudioError('Audio is not supported by this browser.'); }
    };
    unlock();
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, [music, visible]);
  useEffect(() => {
    if (!revealKey || lastReveal.current === revealKey) return;
    lastReveal.current = revealKey;
    if (effects && visible) cardsRef.current.slice(0, 4).forEach((card, i) => playCard(card, i * .28));
  }, [revealKey, effects, unlocked, visible]);
  useEffect(() => {
    if (!music || !unlocked || !visible) return;
    let active = true, audio: HTMLAudioElement | undefined, timer: number | undefined;
    let note = 0;
    const builtIn = () => {
      const play = () => { const ctx = audioContext(); const hz = [146.83, 174.61, 130.81, 164.81][note++ % 4]; tone(ctx, hz, ctx.currentTime, 1.8, .025); tone(ctx, hz * 1.5, ctx.currentTime + .15, 1.6, .012); };
      play(); timer = window.setInterval(play, 2000);
    };
    void loadArenaMusic().then(async track => {
      if (!active) return;
      if (!track) { builtIn(); return; }
      const url = await arenaMusicUrl(track.path);
      if (!active) return;
      audio = new Audio(url); customMusic.current = audio; audio.loop = true; audio.volume = .22 * musicVolume(); await audio.play();
    }).catch(() => { if (active) { setAudioError('Custom soundtrack unavailable. Using built-in music.'); builtIn(); } });
    return () => { active = false; audio?.pause(); if (audio) audio.src = ''; if (customMusic.current === audio) customMusic.current = null; window.clearInterval(timer); for (const source of musicSources) { try { source.stop(); } catch { /* Already ended. */ } } musicSources.clear(); };
  }, [music, unlocked, visible]);
  useEffect(() => claimModeMusic(), []);
  function toggleMusic() {
    try {
      audioContext(); setUnlocked(true); setAudioError('');
      const next = !music; setMusic(next);
    } catch { setAudioError('Audio is not supported by this browser.'); }
  }
  return <div className="arena-audio" aria-label="Battle audio">
    <GameSoundToggle />
    <button type="button" className="btn secondary" aria-pressed={music} onClick={toggleMusic}>Music {music ? 'on' : 'off'}</button>
    <MusicVolumeControl />
    {!unlocked && music && <small>Audio starts after a tap or key press.</small>}
    {audioError && <small role="status">{audioError}</small>}
  </div>;
}
