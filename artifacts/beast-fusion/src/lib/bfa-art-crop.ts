import { useEffect, useState } from 'react';
import { supabase } from './beast-db';

export type BfaArtCrop = { x: number; y: number; zoom: number };
type CropState = { editable: boolean; crop: BfaArtCrop | null };
const EMPTY: CropState = { editable: false, crop: null };
const cache = new Map<string, { value: CropState; expires: number }>();
const pending = new Map<string, Promise<CropState>>();
const listeners = new Set<(cardId?: string, clear?: boolean) => void>();
let authVersion = 0;
let cropRevision = 0;
let userId: string | null = null;

supabase?.auth.onAuthStateChange((event, session) => {
  const nextUser = session?.user.id ?? null;
  if (userId === nextUser && event !== 'SIGNED_OUT') return;
  userId = nextUser;
  authVersion++;
  cropRevision++;
  cache.clear();
  pending.clear();
  // Defer getSession/RPC calls until Supabase releases its auth callback lock.
  setTimeout(() => listeners.forEach(notify => notify(undefined, true)), 0);
});

function parseState(value: unknown): CropState {
  const result = value as CropState | null;
  const c = result?.crop;
  if (!result || typeof result.editable !== 'boolean'
    || (c !== null && (!c || !Number.isFinite(c.x) || c.x < 0 || c.x > 100
      || !Number.isFinite(c.y) || c.y < 0 || c.y > 100
      || !Number.isFinite(c.zoom) || c.zoom < 1 || c.zoom > 2.5))) {
    throw new Error('Your BFA artwork crop could not be loaded. Please try again.');
  }
  return result;
}

async function readCrop(cardId: string): Promise<CropState> {
  if (!supabase || !/^[0-9a-f-]{36}$/i.test(cardId)) return EMPTY;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!data.session) return EMPTY;
  const key = `${data.session.user.id}:${cardId}`;
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  const existing = pending.get(key);
  if (existing) return existing;
  const version = authVersion;
  const revision = cropRevision;
  const request = (async () => {
    const { data: raw, error: rpcError } = await supabase.rpc('bf_bfa_art_crop', { p_card: cardId });
    if (rpcError) throw rpcError;
    const value = parseState(raw);
    if (version !== authVersion || revision !== cropRevision) return EMPTY;
    cache.set(key, { value, expires: Date.now() + 30_000 });
    return value;
  })();
  pending.set(key, request);
  try { return await request; }
  finally { if (pending.get(key) === request) pending.delete(key); }
}

export async function saveBfaArtCrop(cardId: string, crop: BfaArtCrop) {
  if (!supabase) throw new Error('Sign in to crop your graded card.');
  const { data: before, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const uid = before.session?.user.id;
  if (!uid) throw new Error('Sign in to crop your graded card.');
  const { error, data } = await supabase.rpc('bf_bfa_art_crop_save', {
    p_card: cardId, p_x: crop.x, p_y: crop.y, p_zoom: crop.zoom,
  });
  if (error) throw error;
  const result = parseState(data);
  if (!result.editable || !result.crop) throw new Error('Your crop was not saved. Please try again.');
  const { data: after } = await supabase.auth.getSession();
  if (after.session?.user.id !== uid) throw new Error('Your account changed. Reopen the card to view its crop.');
  cropRevision++;
  cache.clear();
  pending.clear();
  cache.set(`${uid}:${cardId}`, { value: result, expires: Date.now() + 30_000 });
  listeners.forEach(notify => notify());
  return result.crop;
}

export function useBfaArtCrop(cardId?: string) {
  const [state, setState] = useState<CropState>(EMPTY);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    let request = 0;
    setState(EMPTY);
    setError(false);
    const load = async (changedId?: string, clear = false) => {
      if (changedId && changedId !== cardId) return;
      const current = ++request;
      if (clear) setState(EMPTY);
      try {
        const value = cardId ? await readCrop(cardId) : EMPTY;
        if (active && current === request) { setState(value); setError(false); }
      } catch { if (active && current === request) setError(true); }
    };
    const notify = (changedId?: string, clear?: boolean) => { void load(changedId, clear); };
    const focus = () => { void load(cardId); };
    listeners.add(notify);
    window.addEventListener('focus', focus);
    const timer = window.setInterval(focus, 30_000);
    void load();
    return () => { active = false; listeners.delete(notify); window.removeEventListener('focus', focus); window.clearInterval(timer); };
  }, [cardId]);
  return { ...state, error, retry: () => listeners.forEach(notify => notify(cardId, true)) };
}
