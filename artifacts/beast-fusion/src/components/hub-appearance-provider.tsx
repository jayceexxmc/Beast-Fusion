import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { requireDb } from '@/lib/beast-db';
import { getAmericanSeason, type AmericanSeason } from '@/lib/seasons';

type Appearance = { seasonal_hubs: boolean; updated_at: string };
const SEASON_PREVIEW_KEY = 'bf-admin-season-preview';
const VALID_SEASONS = new Set<AmericanSeason>(['winter', 'spring', 'summer', 'fall']);
function readSeasonPreview(): AmericanSeason | null {
  try {
    const value = window.sessionStorage.getItem(SEASON_PREVIEW_KEY);
    return VALID_SEASONS.has(value as AmericanSeason) ? value as AmericanSeason : null;
  } catch { return null; }
}
type HubAppearance = {
  seasonal: boolean;
  season: AmericanSeason;
  seasonOverride: AmericanSeason | null;
  loading: boolean;
  saving: boolean;
  error: string;
  reload: () => Promise<void>;
  save: (seasonal: boolean) => Promise<void>;
  setSeasonOverride: (season: AmericanSeason | null) => void;
};
const Context = createContext<HubAppearance | null>(null);

export function HubAppearanceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Appearance | null>(null);
  const [calendarSeason, setCalendarSeason] = useState<AmericanSeason>(() => getAmericanSeason());
  const [seasonOverride, setSeasonOverrideState] = useState<AmericanSeason | null>(() => readSeasonPreview());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const sequence = useRef(0);
  const inFlight = useRef(false);
  const writing = useRef(false);
  const accept = useCallback((data: unknown) => {
    const value = data as Appearance;
    if (typeof value?.seasonal_hubs !== 'boolean' || typeof value.updated_at !== 'string') {
      throw new Error('Invalid website appearance response.');
    }
    setState(value);
    setError('');
  }, []);
  const reload = useCallback(async () => {
    if (inFlight.current || writing.current) return;
    inFlight.current = true;
    const request = ++sequence.current;
    try {
      const { data, error: rpcError } = await requireDb().rpc('bf_hub_appearance_state');
      if (rpcError) throw rpcError;
      if (request === sequence.current) accept(data);
    } catch (e) {
      if (request === sequence.current) setError((e as { message?: string })?.message || 'Could not load website appearance.');
    } finally { inFlight.current = false; }
  }, [accept]);
  const save = useCallback(async (seasonal: boolean) => {
    if (writing.current) throw new Error('An appearance update is already being saved.');
    writing.current = true;
    setSaving(true);
    const request = ++sequence.current;
    try {
      const { data, error: rpcError } = await requireDb().rpc('bf_admin_hub_appearance', { p_seasonal: seasonal });
      if (rpcError) throw rpcError;
      if (request === sequence.current) accept(data);
    } catch (e) {
      const message = (e as { message?: string })?.message || 'Could not save website appearance.';
      if (request === sequence.current) setError(message);
      throw new Error(message);
    } finally { writing.current = false; setSaving(false); }
  }, [accept]);
  const setSeasonOverride = useCallback((season: AmericanSeason | null) => {
    try {
      if (season) window.sessionStorage.setItem(SEASON_PREVIEW_KEY, season);
      else window.sessionStorage.removeItem(SEASON_PREVIEW_KEY);
    } catch { /* The current page still previews the selected season if storage is unavailable. */ }
    setSeasonOverrideState(season);
  }, []);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void reload(); };
    void reload();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);
  const seasonal = state?.seasonal_hubs ?? true;
  const season = seasonOverride ?? calendarSeason;
  useEffect(() => {
    document.documentElement.dataset.hubAppearance = seasonal || seasonOverride ? 'seasonal' : 'classic';
    return () => { delete document.documentElement.dataset.hubAppearance; };
  }, [seasonal, seasonOverride]);
  useEffect(() => {
    const updateSeason = () => { setCalendarSeason(getAmericanSeason()); };
    const refreshSeason = () => {
      if (document.visibilityState === 'visible') updateSeason();
    };
    updateSeason();
    const timer = window.setInterval(updateSeason, 60 * 60 * 1000);
    window.addEventListener('focus', updateSeason);
    document.addEventListener('visibilitychange', refreshSeason);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', updateSeason);
      document.removeEventListener('visibilitychange', refreshSeason);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.calendarSeason = season;
    return () => { delete document.documentElement.dataset.calendarSeason; };
  }, [season]);
  return <Context.Provider value={{ seasonal, season, seasonOverride, loading: !state, saving, error, reload, save, setSeasonOverride }}>{children}</Context.Provider>;
}

export function useHubAppearance() {
  const value = useContext(Context);
  if (!value) throw new Error('Hub appearance must be used inside its provider.');
  return value;
}

export function AdminHubAppearance({ notify }: { notify: (text: string, tone?: 'success' | 'error') => void }) {
  const { seasonal, loading, saving, error, reload, save } = useHubAppearance();
  const [confirm, setConfirm] = useState(false);
  const apply = async () => {
    try {
      await save(!seasonal);
      setConfirm(false);
      notify(seasonal ? 'Classic appearance is now enabled across the signed-in site.' : 'Seasonal appearance is now enabled across the signed-in site.', 'success');
    } catch (e) { notify((e as Error).message, 'error'); }
  };
  return <section className="panel" style={{ marginBottom: 18 }} data-testid="panel-hub-appearance">
    <h2>Website seasonal appearance</h2>
    <p className="row-sub">Switch all signed-in player pages and admin screens between the seasonal visual design and the earlier classic appearance. This applies to everyone, not just this device.</p>
    <p className="row-sub">This changes presentation only; gameplay, rewards, player data, artwork and saved drafts stay unchanged. Open sessions update within 30 seconds or when players return to the app.</p>
    {error && <div className="notice error" role="alert">Could not sync the global appearance setting: {error} <button type="button" className="btn ghost" onClick={() => void reload()}>Retry</button></div>}
    {!loading ? <>
      <p><strong data-testid="text-hub-appearance">{seasonal ? 'Site-wide seasonal appearance is ON' : 'Classic appearance is ON'}</strong></p>
      {confirm ? <div role="alertdialog" aria-label="Confirm global website appearance">
        <p>{seasonal ? 'Revert the site-wide seasonal redesign to its classic appearance for everyone?' : 'Restore the seasonal appearance across the signed-in site for everyone?'}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn" disabled={saving} onClick={() => void apply()} data-testid="button-confirm-hub-appearance">{saving ? 'Saving…' : 'Confirm for everyone'}</button>
          <button type="button" className="btn secondary" disabled={saving} onClick={() => setConfirm(false)}>Cancel</button>
        </div>
      </div> : <button type="button" className="btn secondary" onClick={() => setConfirm(true)} data-testid="button-toggle-hub-appearance">{seasonal ? 'Revert global site appearance' : 'Restore global site appearance'}</button>}
    </> : !error && <p className="row-sub">Loading global appearance setting…</p>}
  </section>;
}
