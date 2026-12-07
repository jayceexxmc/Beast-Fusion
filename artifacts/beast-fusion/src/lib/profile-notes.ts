import { useCallback, useEffect, useRef, useState } from 'react';
import { requireDb } from './beast-db';
import { bibleFavoriteVerse, type BibleTranslationId, type BibleVerseFavorite } from './bible-db';

export type ProfileNotes = {
  favorite_ids: string[]; favorite_verses: BibleVerseFavorite[]; coins_earned: number; first_discoveries: number;
  discoveries: { fusions: number; mythicals: number; variants: number };
};
export function useProfileNotes(userId?: string) {
  const [state, setState] = useState<ProfileNotes | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const busyRef = useRef(false);
  const reload = useCallback(async () => {
    if (!userId || busyRef.current) return;
    const current = ++generation.current;
    try {
      const { data, error: e } = await requireDb().rpc('bf_profile_notes_state');
      if (e) throw new Error(e.message);
      if (current === generation.current) { setState(data as ProfileNotes); setError(''); }
    } catch (e) { if (current === generation.current) setError(e instanceof Error ? e.message : String(e)); }
  }, [userId]);
  useEffect(() => {
    setState(null); setError(''); void reload();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void reload(); }, 30000);
    return () => { generation.current++; window.clearInterval(timer); };
  }, [reload]);
  const toggle = useCallback(async (cardId: string, enabled: boolean) => {
    if (!userId || busyRef.current) return;
    busyRef.current = true; setBusy(true); const current = ++generation.current;
    try {
      const { data, error: e } = await requireDb().rpc('bf_profile_favorite', { p_card: cardId, p_enabled: enabled });
      if (e) throw new Error(e.message);
      if (current === generation.current) { setState(data as ProfileNotes); setError(''); }
    } finally { busyRef.current = false; setBusy(false); }
  }, [userId]);
  const toggleVerse = useCallback(async (reference: { book_id: string; chapter: number; verse: number; translation: BibleTranslationId; enabled: boolean }) => {
    if (!userId || busyRef.current) return;
    busyRef.current = true; setBusy(true); const current = ++generation.current;
    try {
      const result = await bibleFavoriteVerse(reference);
      if (current === generation.current) {
        setState(previous => previous ? { ...previous, favorite_verses: result.favorite_verses } : previous);
        setError('');
      }
    } catch (e) {
      if (current === generation.current) setError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally { busyRef.current = false; setBusy(false); }
  }, [userId]);
  return { state, error, busy, reload, toggle, toggleVerse };
}
