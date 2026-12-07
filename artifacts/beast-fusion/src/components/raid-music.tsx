import { useEffect, useRef, useState } from 'react';
import { arenaMusicUrl, loadRaidMusic, loadBossRaidMusic, type RaidMusicScope } from '@/lib/arena-music';
import { musicEnabled, musicVolume, subscribeMusic, subscribeMusicVolume } from '@/lib/music-state';
import { activeRaidMusicScope, raidMusicActive, subscribeRaidMusic } from '@/lib/raid-music-state';
import { SiteMusicPlayer, type SiteMusicStatus } from '@/lib/site-music-player';

/** Never route-mounted: changing raid pages pauses/resumes the same audio element. */
export function RaidMusic() {
  const [owned, setOwned] = useState(raidMusicActive);
  const [scope, setScope] = useState<RaidMusicScope | null>(activeRaidMusicScope);
  const [enabled, setEnabled] = useState(musicEnabled);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState<SiteMusicStatus>({ playing: false, blocked: false, error: '' });
  const audio = useRef<HTMLAudioElement>(null), player = useRef<SiteMusicPlayer | null>(null);
  const configured = useRef(false), applied = useRef<string | null | undefined>(undefined), signedAt = useRef(0);
  const syncPlayback = useRef<(() => void) | null>(null);
  useEffect(() => {
    const engine = new SiteMusicPlayer(audio.current!, setStatus, false);
    player.current = engine;
    const sync = () => {
      const next = activeRaidMusicScope();
      setScope(previous => previous?.kind === next?.kind && previous?.id === next?.id ? previous : next);
      setOwned(raidMusicActive()); setEnabled(musicEnabled());
      engine.setActive(raidMusicActive() && musicEnabled() && !document.hidden && configured.current);
    };
    syncPlayback.current = sync;
    const volume = () => engine.setVolume(musicVolume());
    volume();
    const stopVolume = subscribeMusicVolume(volume), stopMusic = subscribeMusic(sync), stopScope = subscribeRaidMusic(sync);
    // Unlocking does not play muted music, but lets a later Music-on click work.
    const unlock = () => { if (!document.hidden) engine.unlock(); };
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
    sync();
    if (navigator.userActivation?.hasBeenActive) unlock();
    return () => {
      stopVolume(); stopMusic(); stopScope();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock);
      engine.dispose(); player.current = null; syncPlayback.current = null;
      configured.current = false; applied.current = undefined; signedAt.current = 0;
    };
  }, []);
  useEffect(() => {
    if (!owned) return;
    let live = true, request = 0;
    const load = async () => {
      const version = ++request;
      try {
        const track = scope ? await loadBossRaidMusic(scope) : await loadRaidMusic();
        if (!live || version !== request) return;
        const path = track?.path ?? null;
        if (path !== applied.current || (path && Date.now() - signedAt.current > 90 * 60000)) {
          const url = path ? await arenaMusicUrl(path) : null;
          if (!live || version !== request) return;
          player.current?.setTrack(url, path !== null && path === applied.current);
          applied.current = path; signedAt.current = Date.now();
        }
        configured.current = Boolean(path);
        setName(track?.name || 'No raid soundtrack selected'); setError('');
        syncPlayback.current?.();
      } catch {
        if (live && version === request) setError('Raid music settings are unavailable. Your current track has been kept; return to this tab to retry.');
      }
    };
    void load();
    const refresh = () => { if (!document.hidden) void load(); };
    const timer = window.setInterval(refresh, 300000);
    window.addEventListener('bf:raid-music-changed', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      live = false; window.clearInterval(timer);
      window.removeEventListener('bf:raid-music-changed', refresh); document.removeEventListener('visibilitychange', refresh);
    };
  }, [owned, scope?.kind, scope?.id]);
  return <span data-testid="raid-music" data-active={owned} data-playing={status.playing} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
    <audio ref={audio} preload="none" data-testid="raid-music-audio" style={{ display: 'none' }} />
    {owned && enabled && <>
      {name && <small>Raid music · {name}</small>}
      {(status.blocked || status.error) && <button type="button" className="text-link" onClick={() => player.current?.unlock()}>Start raid music</button>}
      {(error || status.error) && <small role="status">{error || status.error}</small>}
    </>}
  </span>;
}
