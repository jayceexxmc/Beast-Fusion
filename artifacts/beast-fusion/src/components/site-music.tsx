import { useEffect, useRef, useState } from 'react';
import { useGameMusic } from './game-audio';
import { arenaMusicUrl, loadHomeMusic } from '@/lib/arena-music';
import { hasModeMusic, musicEnabled, musicVolume, subscribeModeMusic, subscribeMusic, subscribeMusicVolume } from '@/lib/music-state';
import { SiteMusicPlayer, type SiteMusicStatus } from '@/lib/site-music-player';
import { MusicVolumeControl } from './music-volume';

export function SiteMusic() {
  const [enabled, setEnabled] = useGameMusic();
  const [modeMusic, setModeMusic] = useState(hasModeMusic);
  const [status, setStatus] = useState<SiteMusicStatus>({ playing: false, blocked: false, error: '' });
  const [configError, setConfigError] = useState('');
  const [name, setName] = useState('Built-in browsing music');
  const audio = useRef<HTMLAudioElement>(null), player = useRef<SiteMusicPlayer | null>(null);
  useEffect(() => {
    const engine = new SiteMusicPlayer(audio.current!, setStatus); player.current = engine;
    const syncVolume = () => engine.setVolume(musicVolume());
    syncVolume();
    const stopVolume = subscribeMusicVolume(syncVolume);
    const sync = () => { setModeMusic(hasModeMusic()); engine.setActive(musicEnabled() && !document.hidden && !hasModeMusic()); };
    const unlock = () => { if (musicEnabled() && !document.hidden && !hasModeMusic()) engine.unlock(); };
    const stopPreference = subscribeMusic(sync), stopOwner = subscribeModeMusic(sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
    sync();
    if (navigator.userActivation?.hasBeenActive) unlock();
    return () => {
      stopPreference(); stopOwner(); stopVolume();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock);
      engine.dispose(); player.current = null;
    };
  }, []);
  useEffect(() => {
    let active = true, request = 0, applied: string | null | undefined, signedAt = 0;
    const load = async () => {
      const version = ++request;
      try {
        const track = await loadHomeMusic();
        if (!active || version !== request) return;
        const path = track?.path ?? null;
        if (path !== applied || (path && Date.now() - signedAt > 90 * 60000)) {
          const url = path ? await arenaMusicUrl(path) : null;
          if (!active || version !== request) return;
          player.current?.setTrack(url, path === applied); applied = path; signedAt = Date.now();
        }
        setName(track?.name || 'Built-in browsing music'); setConfigError('');
      } catch { if (active && version === request) setConfigError('Music settings are unavailable; using the current or built-in track.'); }
    };
    void load();
    const refresh = () => { if (!document.hidden) void load(); };
    const timer = window.setInterval(refresh, 300000);
    window.addEventListener('bf:home-music-changed', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('bf:home-music-changed', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  return <span className="site-music-controls" data-testid="site-music" data-playing={status.playing} data-mode-music={modeMusic} style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 8 }}>
    <audio ref={audio} preload="metadata" style={{ display: 'none' }} />
    <button className="btn secondary" type="button" aria-pressed={enabled} title={`${name}. Music preference is saved on this device.`} onClick={() => { setEnabled(!enabled); if (!enabled) player.current?.unlock(); }}>Music {enabled ? 'on' : 'off'}</button>
    <MusicVolumeControl />
    {enabled && modeMusic && <small>Mode soundtrack</small>}
    {enabled && !modeMusic && status.blocked && <button className="text-link" type="button" onClick={() => player.current?.unlock()}>Start music</button>}
    {enabled && (status.error || configError) && <small role="status">{status.error || configError}</small>}
  </span>;
}
