import { useEffect, useRef, useState } from 'react';
import { backgroundImageUrl, loadGameBackgrounds, type BackgroundTarget, type GameBackground, type HubBackgroundTarget } from '@/lib/game-backgrounds-db';
import { selectGameBackground } from '@/lib/game-background-selection';
import './game-backdrop.css';

/* Shared, cosmetic-only background pool. One poll for the whole app. */
let pool: GameBackground[] = [];
const listeners = new Set<(p: GameBackground[]) => void>();
let timer: number | null = null;
let inflight = false;
function fetchPool() {
  if (inflight) return; inflight = true;
  loadGameBackgrounds().then((p) => { pool = p; listeners.forEach((l) => l(pool)); })
    .catch(() => undefined) // keep the last known pool; fallback theme shows if it is empty
    .finally(() => { inflight = false; });
}
const onFocus = () => fetchPool();
const onVis = () => { if (document.visibilityState === 'visible') fetchPool(); };
function subscribe(l: (p: GameBackground[]) => void) {
  listeners.add(l);
  if (listeners.size === 1) {
    fetchPool();
    timer = window.setInterval(fetchPool, 30000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('bf:backgrounds-changed', onFocus);
  }
  return () => {
    listeners.delete(l);
    if (!listeners.size) {
      if (timer) window.clearInterval(timer); timer = null;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('bf:backgrounds-changed', onFocus);
    }
  };
}
export function useGameBackgroundPool() {
  const [p, setP] = useState<GameBackground[]>(pool);
  useEffect(() => subscribe(setP), []);
  return p;
}

/** A manually selected, persistent backdrop for one hub page. */
export function useHubBackground(target: HubBackgroundTarget | null) {
  const [p, setP] = useState<GameBackground[]>(pool);
  useEffect(() => target ? subscribe(setP) : undefined, [target]);
  return target ? p.find((background) => background.target === target && background.is_active) ?? null : null;
}

/** Freeze a biome-appropriate pick for the displayed turn, including its reveal. */
export function useArenaBackground(biome: string | null | undefined, matchId: string, turn: number) {
  const p = useGameBackgroundPool();
  const frozen = useRef<{ key: string; entry: GameBackground | null }>({ key: '', entry: null });
  if (!biome || !matchId) return null;
  const key = `${matchId}:${turn}:${biome}`;
  if (frozen.current.key !== key || !frozen.current.entry) {
    frozen.current = { key, entry: selectGameBackground(p, `arena_${biome.toLowerCase()}` as BackgroundTarget, key) };
  }
  return frozen.current.entry;
}

/** Table games: deterministic pick per room, frozen until the room changes. */
export function useRoomBackground(target: BackgroundTarget | null, roomId: string) {
  const p = useGameBackgroundPool();
  const frozen = useRef<{ key: string; entry: GameBackground | null }>({ key: '', entry: null });
  const key = `${target}:${roomId}`;
  if (!target) return null;
  if (frozen.current.key !== key || !frozen.current.entry) {
    frozen.current = { key, entry: selectGameBackground(p, target, roomId) };
  }
  return frozen.current.entry;
}

/** Signed URL that renews itself so long sessions never lose the image. */
export function useBackgroundUrl(path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (!path) return;
    const get = () => backgroundImageUrl(path).then((u) => { if (alive && u) setUrl(u); }).catch(() => undefined);
    void get();
    const t = window.setInterval(get, 20 * 60 * 1000);
    return () => { alive = false; window.clearInterval(t); };
  }, [path, nonce]);
  return { url, retry: () => setNonce((n) => n + 1) };
}

export function GameBackdrop({ entry, tone }: { entry: GameBackground | null; tone: 'arena' | 'felt' }) {
  const { url, retry } = useBackgroundUrl(entry?.image_path);
  const [shown, setShown] = useState(false);
  const retried = useRef<string>('');
  useEffect(() => { setShown(false); }, [url]);
  if (!entry || !url) return null;
  return <div className={`gbg gbg-${tone}`} aria-hidden="true" data-testid={`backdrop-${entry.target}`}>
    <img src={url} alt="" className={shown ? 'on' : ''} onLoad={() => setShown(true)}
      onError={() => { if (retried.current !== entry.image_path) { retried.current = entry.image_path; retry(); } else setShown(false); }} />
    <span className="gbg-scrim" />
  </div>;
}

export function HubPageBackdrop({ entry }: { entry: GameBackground | null }) {
  const { url, retry } = useBackgroundUrl(entry?.image_path);
  const [shown, setShown] = useState(false);
  const retried = useRef('');
  useEffect(() => { setShown(false); }, [url]);
  if (!entry || !url) return null;
  return <div className="hub-page-background" aria-hidden="true" data-testid={`backdrop-${entry.target}`}>
    <img src={url} alt="" className={shown ? 'on' : ''} onLoad={() => setShown(true)}
      onError={() => { if (retried.current !== entry.image_path) { retried.current = entry.image_path; retry(); } else setShown(false); }} />
  </div>;
}
