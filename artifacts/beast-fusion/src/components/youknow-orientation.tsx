import { useEffect, useRef, useState } from 'react';
import { RotateCw, Smartphone } from 'lucide-react';

type OrientationLock = ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void };
// A stale successful request must not unlock a newer request. While one is pending,
// subsequent clicks (including after reopening fullscreen) use the CSS fallback.
const pendingLocks = new WeakSet<OrientationLock>();

/** Landscape / Auto for the YouKnow full-screen host only. Native lock when possible, otherwise CSS rotation in portrait. */
export function YouKnowOrientationToggle({ host, initialMode = 'auto' }: { host: HTMLElement; initialMode?: 'auto' | 'landscape' }) {
  const [mode, setMode] = useState<'auto' | 'landscape'>(initialMode);
  const [native, setNative] = useState(false);
  const owned = useRef(false);
  const gen = useRef(0); // bumped by Auto, exit, unmount: invalidates any pending lock request
  const alive = useRef(true);
  const release = () => {
    if (!owned.current) return;
    owned.current = false;
    try { (screen.orientation as OrientationLock | undefined)?.unlock?.(); } catch { /* ignore */ }
  };
  useEffect(() => {
    if (mode === 'landscape') host.dataset.ykOrient = native ? 'native' : 'landscape';
    else delete host.dataset.ykOrient;
  }, [host, mode, native]);
  // Close / unmount / native-fullscreen exit: restore layout, release only our lock.
  useEffect(() => { alive.current = true; return () => { alive.current = false; gen.current++; delete host.dataset.ykOrient; release(); }; }, [host]);
  useEffect(() => {
    const f = () => { if (document.fullscreenElement !== host) { gen.current++; if (owned.current) { release(); setNative(false); } } };
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, [host]);
  const choose = async (next: 'auto' | 'landscape') => {
    if (next === mode && next === 'auto') return;
    const my = ++gen.current;
    if (next === 'auto') { release(); setNative(false); setMode('auto'); return; }
    const o = screen.orientation as OrientationLock | undefined;
    // On mobile the game may already be in the app's CSS fullscreen shell.
    // Upgrade it to native fullscreen from this user gesture before locking.
    const nativeFullscreen = document.fullscreenElement === host
      ? Promise.resolve()
      : document.fullscreenEnabled && host.requestFullscreen
        ? host.requestFullscreen().catch(() => undefined)
        : Promise.resolve();
    setMode('landscape');
    if (!o?.lock || pendingLocks.has(o)) return;
    pendingLocks.add(o);
    try {
      await nativeFullscreen;
      if (document.fullscreenElement !== host) return;
      await o.lock('landscape');
      if (my !== gen.current || !alive.current || document.fullscreenElement !== host) {
        // Late success after Auto / exit / unmount: this lock is ours, release it immediately.
        try { o?.unlock?.(); } catch { /* ignore */ }
        return;
      }
      owned.current = true; setNative(true);
    } catch { if (my === gen.current && alive.current) setNative(false); }
    finally { pendingLocks.delete(o); }
  };
  return <div className="ykor-seg" role="radiogroup" aria-label="Table orientation" data-testid="toggle-youknow-orientation">
    <button type="button" role="radio" aria-checked={mode === 'auto'} className={mode === 'auto' ? 'on' : ''} onClick={() => void choose('auto')} data-testid="button-youknow-orientation-auto"><Smartphone size={14} aria-hidden="true" />Auto</button>
    <button type="button" role="radio" aria-checked={mode === 'landscape'} className={mode === 'landscape' ? 'on' : ''} onClick={() => void choose('landscape')} data-testid="button-youknow-orientation-landscape"><RotateCw size={14} aria-hidden="true" />Landscape</button>
  </div>;
}
