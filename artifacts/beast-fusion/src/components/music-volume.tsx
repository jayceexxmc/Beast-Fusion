import { useId, useSyncExternalStore } from 'react';
import { musicVolume, setMusicVolume, subscribeMusicVolume } from '@/lib/music-state';

export function MusicVolumeControl() {
  const id = useId();
  const value = useSyncExternalStore(subscribeMusicVolume, musicVolume, () => 1);
  const percent = Math.round(value * 100);
  return <label htmlFor={id} className="music-volume-control" title="Music volume. Saved on this device; sound effects are separate."
    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%', fontSize: 12, lineHeight: 1.5, margin: 0 }}>
    <span>Volume</span>
    <input id={id} type="range" min={0} max={100} step={1} value={percent} aria-label="Music volume" aria-valuetext={percent === 0 ? 'Muted' : `${percent}%`}
      onChange={event => setMusicVolume(Number(event.target.value) / 100)} data-testid="music-volume-slider"
      style={{ width: 100, minWidth: 72, maxWidth: '30vw', height: 32, padding: 0, margin: 0, border: 0, background: 'transparent', accentColor: '#d4ad55' }} />
    <output htmlFor={id} style={{ minWidth: '4ch', fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{percent}%</output>
  </label>;
}
