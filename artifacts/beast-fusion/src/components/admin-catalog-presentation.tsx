import { useCallback, useEffect, useState } from 'react';
import { adminCatalogPresentation, type CatalogPresentation } from '@/lib/admin-db';
import { useEconomy } from './economy-provider';
import { AdminHubAppearance } from './hub-appearance-provider';

export function AdminCatalogPresentation({ version, onChanged, notify }: {
  version: number; onChanged: () => void; notify: (text: string, tone?: 'success' | 'error') => void;
}) {
  const [state, setState] = useState<CatalogPresentation | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const economy = useEconomy();
  const load = useCallback(async () => {
    try { setState(await adminCatalogPresentation()); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30000);
    return () => window.clearInterval(timer);
  }, [load, version]);
  const save = async (enabled: boolean) => {
    setBusy(true);
    try {
      setState(await adminCatalogPresentation(enabled)); setError(''); setConfirm(false);
      void economy.reload(); onChanged();
      notify(enabled ? 'Only cards with published art appear in the Bestiary, crate drops, new minigame decks and Complex Mode bot decks.' : 'All catalog cards are visible again; Complex Mode bot decks still require art.', 'success');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return <><AdminHubAppearance notify={notify} /><section className="panel" style={{ marginBottom: 18 }} data-testid="panel-art-only-setting">
    <h2>Bestiary, crates &amp; minigame presentation</h2>
    <p className="row-sub">Only show cards with admin-published artwork. Cards without shared uploaded art are hidden from the public Bestiary, excluded from every crate type including free crates, and excluded from new Blackjack and YouKnow decks. Complex Mode bots always exclude cards without usable art; with art-only mode on, they use only shared published art. Private player artwork does not count for art-only eligibility.</p>
    <p className="row-sub">Owned cards, decks, Care Den companions, active minigame matches and match history stay unchanged. All cards remain editable in this admin catalog.</p>
    {error && <div className="notice error" role="alert">{error} <button className="btn ghost" onClick={() => void load()}>Retry</button></div>}
    {state ? <>
      <p data-testid="text-art-only-counts"><strong>{state.art_only ? 'Art-only mode is ON' : 'Art-only mode is OFF'}</strong> · {state.illustrated_animals.toLocaleString()} of {state.total_animals.toLocaleString()} animals have shared uploaded art.</p>
      <div className="notice" style={{ marginBottom: 12 }}>Crates need enough eligible cards and, for improved-odds tiers, every required rarity. Crates with insufficient illustrated cards become unavailable—no hidden cards are used as a fallback.</div>
      {state.art_only && <p className="row-sub" data-testid="text-art-only-crates">Available crates: {state.crates.filter((c) => c.available).map((c) => c.name).join(', ') || 'None yet. Upload more shared card art.'}</p>}
      {confirm ? <div role="alertdialog" aria-label="Enable art-only catalog">
        <p>Enable globally? Only {state.illustrated_animals.toLocaleString()} illustrated animals will be eligible. Crates may become unavailable until more artwork is published.</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button className="btn" disabled={busy} onClick={() => void save(true)} data-testid="button-confirm-art-only">{busy ? 'Saving…' : 'Confirm art-only mode'}</button>
          <button className="btn secondary" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
        </div>
      </div> : <button className="btn secondary" aria-pressed={state.art_only} disabled={busy} onClick={() => state.art_only ? void save(false) : setConfirm(true)} data-testid="button-toggle-art-only">{busy ? 'Saving…' : state.art_only ? 'Turn off art-only mode' : 'Hide cards without uploaded art'}</button>}
    </> : !error && <p className="row-sub">Loading catalog presentation…</p>}
  </section></>;
}
