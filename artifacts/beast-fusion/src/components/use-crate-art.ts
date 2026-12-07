import { useCallback, useEffect, useState } from 'react';
import { cardImageUrl, SHARED_ART_PREFIX } from '@/lib/beast-db';
import { crateArt, type CrateArtFamily } from '@/lib/crate-art';

export type CrateArtState =
  | { kind: 'legacy' }
  | { kind: 'loading'; family: CrateArtFamily }
  | { kind: 'error'; family: CrateArtFamily; retry: () => void }
  | { kind: 'ready'; family: CrateArtFamily; closed: string; open: string; custom?: boolean };

type CratePackArtStatus = 'empty' | 'loading' | 'error' | 'ready';
type CratePackArtState = {
  signature: string;
  status: CratePackArtStatus;
  closed: string | null;
};

function preload(src: string) {
  return new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { (img.decode ? img.decode().catch(() => undefined) : Promise.resolve()).then(() => resolve()); };
    img.onerror = () => reject(new Error('Crate artwork failed to load.'));
    img.src = src;
  });
}

/** Resolves signed URLs for both crate states and decodes them before reporting ready. */
export function useCrateArt(crateKey?: string, closedImagePath?: string | null, openImagePath?: string | null): CrateArtState {
  const art = crateArt(crateKey);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; status: 'loading' | 'error' | 'ready'; closed?: string; open?: string }>({ key: '', status: 'loading' });
  const [customAttempt, setCustomAttempt] = useState(0);
  const [customState, setCustomState] = useState<{ path: string; status: 'loading' | 'error' | 'ready'; closed?: string; open?: string }>({ path: '', status: 'loading' });
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const retryCustom = useCallback(() => setCustomAttempt((n) => n + 1), []);
  const customClosedPath = closedImagePath || openImagePath || null;
  const customOpenPath = openImagePath || closedImagePath || null;
  const hasCustomArt = Boolean(customClosedPath || customOpenPath);
  const sig = art ? `${art.closed}|${art.open}|${attempt}` : '';
  const customSig = hasCustomArt ? `${customClosedPath ?? ''}|${customOpenPath ?? ''}|${customAttempt}` : '';

  useEffect(() => {
    if (hasCustomArt) return;
    if (!art) return;
    let live = true;
    setState({ key: sig, status: 'loading' });
    (async () => {
      const [closed, open] = await Promise.all([cardImageUrl(art.closed), cardImageUrl(art.open)]);
      if (!closed || !open) throw new Error('Artwork link unavailable.');
      await Promise.all([preload(closed), preload(open)]);
      return { closed, open };
    })().then((r) => { if (live) setState({ key: sig, status: 'ready', ...r }); })
      .catch(() => { if (live) setState({ key: sig, status: 'error' }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, hasCustomArt]);

  useEffect(() => {
    if (!hasCustomArt || !customClosedPath || !customOpenPath) return;
    let live = true;
    setCustomState({ path: customSig, status: 'loading' });
    const resolve = async (path: string) => {
      const sharedPath = path.startsWith(SHARED_ART_PREFIX) ? path : `${SHARED_ART_PREFIX}${path}`;
      const url = await cardImageUrl(sharedPath);
      if (!url) throw new Error('Artwork link unavailable.');
      await preload(url);
      return url;
    };
    (async () => {
      const closed = await resolve(customClosedPath);
      const open = customOpenPath === customClosedPath ? closed : await resolve(customOpenPath);
      return { closed, open };
    })()
      .then(({ closed, open }) => { if (live) setCustomState({ path: customSig, status: 'ready', closed, open }); })
      .catch(() => { if (live) setCustomState({ path: customSig, status: 'error' }); });
    return () => { live = false; };
  }, [customSig, hasCustomArt, customClosedPath, customOpenPath]);

  if (hasCustomArt) {
    if (customState.path !== customSig || customState.status === 'loading') return { kind: 'loading', family: 'general' };
    if (customState.status === 'error') return { kind: 'error', family: 'general', retry: retryCustom };
    return { kind: 'ready', family: 'general', closed: customState.closed!, open: customState.open!, custom: true };
  }
  if (!art) return { kind: 'legacy' };
  if (state.key !== sig || state.status === 'loading') return { kind: 'loading', family: art.family };
  if (state.status === 'error') return { kind: 'error', family: art.family, retry };
  return { kind: 'ready', family: art.family, closed: state.closed!, open: state.open! };
}

/** Resolves only sealed pack artwork; pack-opening views never load opened-pack art. */
export function useCratePackArt(closedImagePath?: string | null) {
  const [state, setState] = useState<CratePackArtState>({
    signature: '',
    status: 'empty',
    closed: null,
  });
  const signature = closedImagePath ?? '';

  useEffect(() => {
    let live = true;
    if (!closedImagePath) {
      setState({ signature, status: 'empty', closed: null });
      return () => { live = false; };
    }
    const resolve = async (path: string) => {
      const sharedPath = path.startsWith(SHARED_ART_PREFIX) ? path : `${SHARED_ART_PREFIX}${path}`;
      const url = await cardImageUrl(sharedPath);
      if (!url) throw new Error('Artwork link unavailable.');
      await preload(url);
      return url;
    };
    void resolve(closedImagePath!)
      .then((closed) => { if (live) setState({ signature, status: 'ready', closed }); })
      .catch(() => { if (live) setState({ signature, status: 'error', closed: null }); });
    return () => { live = false; };
  }, [signature, closedImagePath]);

  if (state.signature !== signature) {
    return { closed: null, loading: Boolean(signature) };
  }
  return {
    closed: state.closed,
    loading: state.status === 'loading',
  };
}
