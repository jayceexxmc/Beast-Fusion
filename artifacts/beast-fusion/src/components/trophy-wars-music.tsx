import { useEffect, useRef, useState } from 'react';
import { arenaMusicUrl } from '@/lib/arena-music';
import { claimModeMusic, musicEnabled, musicVolume, subscribeMusic, subscribeMusicVolume } from '@/lib/music-state';
import { SiteMusicPlayer, type SiteMusicStatus } from '@/lib/site-music-player';
import { TROPHY_WARS_REALMS, type TrophyWarsRealm } from '@/lib/trophy-wars-maps';
import { loadTrophyWarsRealmMusic } from '@/lib/trophy-wars-music';

export function TrophyWarsMusic({ realm }: { realm: TrophyWarsRealm | null }) {
  const [enabled, setEnabled] = useState(musicEnabled);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState<SiteMusicStatus>({ playing: false, blocked: false, error: '' });
  const audio = useRef<HTMLAudioElement>(null);
  const player = useRef<SiteMusicPlayer | null>(null);
  const releaseModeMusic = useRef<(() => void) | null>(null);
  const ownsModeMusic = useRef(false);
  const configured = useRef(false);
  const appliedPath = useRef<string | null | undefined>(undefined);
  const signedAt = useRef(0);
  const syncPlayback = useRef<(() => void) | null>(null);

  useEffect(() => {
    const engine = new SiteMusicPlayer(audio.current!, setStatus, false, 'Trophy Wars');
    player.current = engine;
    const sync = () => {
      setEnabled(musicEnabled());
      engine.setVolume(musicVolume());
      engine.setActive(configured.current && musicEnabled() && !document.hidden);
    };
    syncPlayback.current = sync;
    const syncVolume = () => engine.setVolume(musicVolume());
    const stopMusic = subscribeMusic(sync);
    const stopVolume = subscribeMusicVolume(syncVolume);
    const unlock = () => { if (!document.hidden) engine.unlock(); };
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    sync();
    if (navigator.userActivation?.hasBeenActive) unlock();
    return () => {
      stopMusic(); stopVolume();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      engine.dispose(); player.current = null; syncPlayback.current = null;
      configured.current = false; appliedPath.current = undefined; signedAt.current = 0;
      if (ownsModeMusic.current) {
        ownsModeMusic.current = false;
        releaseModeMusic.current?.();
        releaseModeMusic.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let live = true;
    let request = 0;
    const stopPreviousRealm = () => {
      configured.current = false;
      player.current?.setActive(false);
      player.current?.setTrack(null);
      appliedPath.current = null;
      signedAt.current = 0;
      if (ownsModeMusic.current) {
        ownsModeMusic.current = false;
        releaseModeMusic.current?.();
        releaseModeMusic.current = null;
      }
      syncPlayback.current?.();
    };
    stopPreviousRealm();
    setName('');
    setError('');
    if (!realm) return () => { live = false; };

    const load = async () => {
      const version = ++request;
      try {
        const track = await loadTrophyWarsRealmMusic(realm);
        if (!live || version !== request) return;
        if (!track?.path) {
          player.current?.setTrack(null);
          configured.current = false;
          setName('');
          setError('');
          syncPlayback.current?.();
          return;
        }
        if (track.path !== appliedPath.current || Date.now() - signedAt.current > 90 * 60_000) {
          const url = await arenaMusicUrl(track.path);
          if (!live || version !== request) return;
          player.current?.setTrack(url, track.path === appliedPath.current);
          appliedPath.current = track.path;
          signedAt.current = Date.now();
        }
        configured.current = true;
        setName(track.name);
        setError('');
        if (!ownsModeMusic.current) {
          ownsModeMusic.current = true;
          releaseModeMusic.current = claimModeMusic();
        }
        syncPlayback.current?.();
      } catch {
        if (live && version === request) setError('Trophy Wars realm music settings are unavailable. Try again when your connection is restored.');
      }
    };
    void load();
    const refresh = () => { if (!document.hidden) void load(); };
    const timer = window.setInterval(refresh, 300_000);
    window.addEventListener('bf:trophy-wars-music-changed', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('bf:trophy-wars-music-changed', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [realm]);

  const realmName = TROPHY_WARS_REALMS.find((entry) => entry.id === realm)?.name;
  return <span data-testid="trophy-wars-music" data-realm={realm ?? undefined} data-playing={status.playing}
    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
    <audio ref={audio} preload="none" data-testid="trophy-wars-music-audio" style={{ display: 'none' }} />
    {realm && enabled && name && <small>{realmName} music · {name}</small>}
    {realm && enabled && status.blocked && <button type="button" className="text-link" onClick={() => player.current?.unlock()}>Start Trophy Wars music</button>}
    {realm && enabled && (error || status.error) && <small role="status">{error || status.error}</small>}
  </span>;
}
