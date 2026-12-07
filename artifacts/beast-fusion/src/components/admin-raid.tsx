import { nextEasternMonday } from '@/lib/game-time';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Plus, RefreshCw, Search, Unlock } from 'lucide-react';
import { adminRaidEvents, saveRaidEvent, type RaidConfig, type RaidEvent } from '@/lib/raid-db';
import { adminCatalog, ART_TYPES, VARIANT_ART_TYPES, discardFreshUpload, uploadSharedArt, uploadVariantArt, validateArt, validateVariantArt, type AdminCatalogEntry, type AdminKind } from '@/lib/admin-db';
import { SHARED_ART_PREFIX, type ElementType } from '@/lib/beast-db';
import type { VariantCardStats } from '@/lib/discovery-art-db';
import { RaidArt } from './raid-art';
import { RaidArtInput as ArtInput } from './raid-art-input';
import { AdminRaidBossMusic } from './admin-raid-boss-music';
import { RaidComplexAbilityPicker } from './raid-complex-ability-picker';
import { errText, newRequestId } from '@/lib/raid-ui';
import '@/pages/raid.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Pick = { identity: string; name: string; image: string | null };
const ELS: ElementType[] = ['Air', 'Water', 'Earth'];
const RARITIES: VariantCardStats['rarity'][] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'];
const EMPTY_STANDALONE_STATS: VariantCardStats = { element: 'Earth', secondary_element: null, tertiary_element: null, power: 1, rarity: 'common', category: 'Animal', complex_ability_id: null };

function nextMonday() { return nextEasternMonday(); }
const isMonday = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).getUTCDay() === 1;
const frozen = (e: RaidEvent) => e.status === 'settled' || (e.status === 'published' && new Date(e.starts_at).getTime() <= Date.now());
const rawShared = (p: string | null) => (p && p.startsWith(SHARED_ART_PREFIX) ? p.slice(SHARED_ART_PREFIX.length) : null);

function CatalogPicker({ label, kinds, value, onPick, testId, combineKinds = false }: { label: string; kinds: AdminKind[]; value: Pick | null; onPick: (p: Pick) => void; testId: string; combineKinds?: boolean }) {
  const [kind, setKind] = useState<AdminKind>(kinds[0]);
  const [q, setQ] = useState(''); const [results, setResults] = useState<AdminCatalogEntry[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const gen = useRef(0);
  const kindsKey = kinds.join('|');
  useEffect(() => {
    const term = q.trim(); if (!term) { setResults([]); return; }
    const t = window.setTimeout(async () => {
      const my = ++gen.current; setBusy(true); setErr('');
      try {
        const searchKinds = combineKinds ? kinds : [kind];
        const pages = await Promise.all(searchKinds.map((searchKind) => adminCatalog(searchKind, term, 1)));
        if (my === gen.current) {
          const unique = new Map(pages.flatMap((page) => page?.entries ?? []).map((entry) => [entry.identity, entry]));
          setResults([...unique.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })));
        }
      }
      catch (e) { if (my === gen.current) setErr(errText(e)); }
      finally { if (my === gen.current) setBusy(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [q, kind, combineKinds, kindsKey]);
  return <div className="field"><span>{label}</span>
    {value && <div className="raid-admin-pick on" data-testid={`${testId}-selected`}><RaidArt path={value.image} label={value.name} small /><div><b>{value.name}</b><div className="row-sub"><code style={{ fontSize: 10 }}>{value.identity}</code></div></div></div>}
    {kinds.length > 1 && !combineKinds && <div className="ol-tabs" role="tablist" style={{ margin: '8px 0' }}>{kinds.map((k) => <button type="button" key={k} role="tab" aria-selected={kind === k} className={`ol-tab ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)} data-testid={`${testId}-kind-${k}`}>{k === 'animal' ? 'Animals' : k === 'fusion' ? 'Fusions' : 'Starters'}</button>)}</div>}
    <div style={{ position: 'relative', marginTop: 6 }}><Search size={13} style={{ position: 'absolute', left: 10, top: 13, opacity: .6 }} /><input className="input" style={{ paddingLeft: 30 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder={combineKinds ? 'Search animals and fusions' : 'Search catalog name or identity'} aria-label={`Search ${label}`} data-testid={`${testId}-search`} /></div>
    {err && <div className="notice error" role="alert" data-testid={`${testId}-error`}>{err}</div>}
    {busy ? <div className="loading-shimmer" style={{ height: 48, marginTop: 8 }} /> : q.trim() && <div className="raid-admin-results">{results.length ? results.map((r) => <button type="button" key={r.identity} className={`raid-admin-pick ${value?.identity === r.identity ? 'on' : ''}`} onClick={() => { onPick({ identity: r.identity, name: r.name, image: r.shared_image_path ? SHARED_ART_PREFIX + r.shared_image_path : null }); setQ(''); }} data-testid={`${testId}-option-${r.identity}`}><RaidArt path={r.shared_image_path ? SHARED_ART_PREFIX + r.shared_image_path : null} label={r.name} small /><div style={{ minWidth: 0 }}><b>{r.name}</b><div className="row-sub">{[r.element, r.secondary_element].filter(Boolean).join('/')} · {r.category}</div></div></button>) : <p className="row-sub">No catalog matches.</p>}</div>}
  </div>;
}

function RaidForm({ event, unlockLocked = false, done, cancel }: { event: RaidEvent | null; unlockLocked?: boolean; done: (msg: string) => void; cancel: () => void }) {
  const [week, setWeek] = useState(event ? event.starts_at.slice(0, 10) : nextMonday());
  const [boss, setBoss] = useState<Pick | null>(event ? { identity: event.boss.identity, name: event.boss.name, image: event.boss.image_path } : null);
  const [standalone, setStandalone] = useState(event ? event.prize.standalone === true : true);
  const [parent, setParent] = useState<Pick | null>(() => event?.prize.parent_identity
    ? { identity: event.prize.parent_identity, name: event.prize.parent_name ?? '', image: null }
    : null);
  const [stats, setStats] = useState<VariantCardStats>(event?.prize.standalone_stats ?? EMPTY_STANDALONE_STATS);
  const [label, setLabel] = useState(event?.prize.label ?? '');
  const [boost, setBoost] = useState<ElementType | ''>(event?.boosted_element ?? '');
  const [bossFile, setBossFile] = useState<File | null>(null); const [prizeFile, setPrizeFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<'' | 'draft' | 'publish' | 'unlock'>(''); const [error, setError] = useState('');
  const requestId = useRef(newRequestId());
  // Uploaded paths cached per file so an uncertain retry reuses the same object and request id.
  const prizeUploads = useRef(new Map<File, string>());
  const bossUploads = useRef(new Map<File, string>());
  const saveAttempted = useRef(false);
  const existingPrizeRaw = rawShared(event?.prize.image_path ?? null);
  const existingBossRaw = boss?.identity === event?.boss.identity ? rawShared(event?.boss.image_path ?? null) : null;
  const cleanupUnused = useCallback(async () => {
    // A lost save response may still have committed references to these objects.
    if (!saveAttempted.current) for (const p of [...prizeUploads.current.values(), ...bossUploads.current.values()]) await discardFreshUpload(p);
    prizeUploads.current.clear(); bossUploads.current.clear();
  }, []);
  const ensurePrizeUpload = async (f: File) => { const have = prizeUploads.current.get(f); if (have) return have; const p = await uploadVariantArt(f); prizeUploads.current.set(f, p); return p; };
  const ensureBossUpload = async (f: File) => { const have = bossUploads.current.get(f); if (have) return have; const p = await uploadSharedArt(f); bossUploads.current.set(f, p); return p; };

  const submit = async (publish: boolean) => {
    setError('');
    const lbl = label.trim();
    if (!isMonday(week)) return setError('Week must start on a Monday (midnight Eastern).');
    if (!boss) return setError('Choose a boss from the catalog.');
    if (!standalone && !parent) return setError('Choose the prize parent card.');
    if (!lbl || lbl.length > (standalone ? 40 : 48)) return setError(`Prize label must be 1 to ${standalone ? 40 : 48} characters.`);
    if (standalone && (!Number.isInteger(stats.power) || stats.power < 0 || stats.power > 10
      || (stats.secondary_element && stats.secondary_element === stats.element)
      || (stats.tertiary_element && (!stats.secondary_element || stats.tertiary_element === stats.element || stats.tertiary_element === stats.secondary_element)))) {
      return setError('Choose card power from 0 to 10 and distinct elements.');
    }
    if (!prizeFile && !existingPrizeRaw) return setError('Upload the exclusive prize image.');
    setBusy(unlockLocked ? 'unlock' : publish ? 'publish' : 'draft');
    try {
      const prizePath = prizeFile ? await ensurePrizeUpload(prizeFile) : existingPrizeRaw!;
      const bossPath = bossFile ? await ensureBossUpload(bossFile) : existingBossRaw;
      const payload: RaidConfig = { ...(event ? { id: event.id } : {}), request_id: requestId.current, week, boss_identity: boss.identity, boss_image_path: bossPath, prize_parent_identity: standalone ? null : parent?.identity ?? null, prize_standalone: standalone, ...(standalone ? { prize_standalone_stats: stats } : {}), prize_label: lbl, prize_image_path: prizePath, boosted_element: boost || null, publish, ...(unlockLocked ? { unlock_locked: true } : {}) };
      saveAttempted.current = true;
      await saveRaidEvent(payload);
      prizeUploads.current.clear(); bossUploads.current.clear(); requestId.current = newRequestId();
      done(unlockLocked ? 'Locked raid edits saved; its status and recorded damage were preserved.' : publish ? 'Raid published. It locks once its week begins.' : 'Raid draft saved.');
    } catch (e) { setError(`${errText(e)} Your inputs are kept; retrying reuses the same request.`); }
    finally { setBusy(''); }
  };
  return <form className="raid-card" style={{ marginBottom: 16 }} onSubmit={(e) => { e.preventDefault(); void submit(false); }} data-testid="form-admin-raid">
    <h3>{unlockLocked ? 'Unlock and edit raid event' : event ? 'Edit raid event' : 'New raid event'}</h3>
    <p className="row-sub">{unlockLocked ? 'This overrides the edit lock. The event status and credited damage stay unchanged; saved boss and prize settings will be updated.' : 'Drafts are private. Published events appear to players and freeze once their week begins.'}</p>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12, marginTop: 10 }}>
      <label className="field"><span>Week (Monday, Eastern)</span><input className="input" type="date" value={week} onChange={(e) => setWeek(e.target.value)} required data-testid="input-admin-raid-week" /></label>
      <label className="field"><span>Boosted element (x2)</span><select className="select" value={boost} onChange={(e) => setBoost(e.target.value as ElementType | '')} data-testid="select-admin-raid-boost"><option value="">None</option>{ELS.map((x) => <option key={x}>{x}</option>)}</select></label>
    </div>
    <CatalogPicker label="Boss identity" kinds={['animal', 'fusion']} value={boss} onPick={setBoss} testId="admin-raid-boss" />
    <ArtInput label="Boss art override" file={bossFile} setFile={setBossFile} existing={boss?.image ?? null} testId="upload-admin-raid-boss" onError={setError} />
    <div className="field">
      <span>Prize card type</span>
      <div className="ol-tabs" role="tablist" aria-label="Prize card type">
        <button type="button" role="tab" aria-selected={standalone} className={`ol-tab ${standalone ? 'on' : ''}`} onClick={() => setStandalone(true)} data-testid="button-admin-raid-standalone">Standalone solo card</button>
        <button type="button" role="tab" aria-selected={!standalone} className={`ol-tab ${!standalone ? 'on' : ''}`} onClick={() => setStandalone(false)} data-testid="button-admin-raid-linked">Linked to a parent</button>
      </div>
    </div>
    {standalone
      ? <>
        <p className="row-sub">This prize becomes its own playable card. It does not need or grant a parent card.</p>
        <div className="rr-admin-grid" data-testid="admin-raid-standalone-stats">
          <label className="field"><span>Power (0–10)</span><input className="input" type="number" min={0} max={10} step={1} value={stats.power} onChange={e => setStats({ ...stats, power: Number(e.target.value) })} data-testid="input-admin-raid-power" /></label>
          <label className="field"><span>Rarity</span><select className="select" value={stats.rarity} onChange={e => setStats({ ...stats, rarity: e.target.value as VariantCardStats['rarity'] })} data-testid="select-admin-raid-rarity">{RARITIES.map(r => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</select></label>
          <label className="field"><span>Primary element</span><select className="select" value={stats.element} onChange={e => setStats({ ...stats, element: e.target.value as ElementType, secondary_element: null, tertiary_element: null })} data-testid="select-admin-raid-element">{ELS.map(el => <option key={el}>{el}</option>)}</select></label>
          <label className="field"><span>Second element</span><select className="select" value={stats.secondary_element ?? ''} onChange={e => setStats({ ...stats, secondary_element: e.target.value as ElementType || null, tertiary_element: null })} data-testid="select-admin-raid-secondary"><option value="">None</option>{ELS.filter(el => el !== stats.element).map(el => <option key={el}>{el}</option>)}</select></label>
          <label className="field"><span>Third element</span><select className="select" value={stats.tertiary_element ?? ''} disabled={!stats.secondary_element} onChange={e => setStats({ ...stats, tertiary_element: e.target.value as ElementType || null })} data-testid="select-admin-raid-tertiary"><option value="">None</option>{ELS.filter(el => el !== stats.element && el !== stats.secondary_element).map(el => <option key={el}>{el}</option>)}</select></label>
        </div>
        <RaidComplexAbilityPicker value={stats.complex_ability_id} onChange={(complex_ability_id) => setStats({ ...stats, complex_ability_id })} testId="select-admin-raid-ability" label="Standalone prize card ability" />
      </>
      : <>
        <CatalogPicker label="Prize parent card" kinds={['animal', 'fusion']} value={parent} onPick={setParent} testId="admin-raid-prize" combineKinds />
        <p className="row-sub">This variant uses the selected animal or fusion’s stats; it can be different from the boss.</p>
      </>}
    <label className="field"><span>Prize label ({label.trim().length}/{standalone ? 40 : 48})</span><input className="input" value={label} maxLength={standalone ? 40 : 48} onChange={(e) => setLabel(e.target.value)} required data-testid="input-admin-raid-label" /></label>
    <ArtInput label="Prize variant image" required file={prizeFile} setFile={setPrizeFile} existing={event?.prize.image_path ?? null} testId="upload-admin-raid-prize" onError={setError} variantArt />
    {event?.prize.image_path && !existingPrizeRaw && !prizeFile && <p className="row-sub">The saved prize art is not a shared catalog upload; upload a new image to save.</p>}
    {error && <div className="notice error" role="alert" data-testid="error-admin-raid">{error}</div>}
    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: 10 }}>
      <button type="button" className="btn ghost" disabled={!!busy} onClick={() => { void cleanupUnused(); cancel(); }} data-testid="button-admin-raid-cancel">Cancel</button>
      {unlockLocked ? <button type="button" className="btn" disabled={!!busy} onClick={() => void submit(event?.status === 'published')} data-testid="button-admin-raid-unlocked-save">{busy === 'unlock' ? 'Saving...' : 'Save unlocked edits'}</button> : <>
        <button type="submit" className="btn secondary" disabled={!!busy} data-testid="button-admin-raid-draft">{busy === 'draft' ? 'Saving...' : 'Save draft'}</button>
        <button type="button" className="btn" disabled={!!busy} onClick={() => void submit(true)} data-testid="button-admin-raid-publish">{busy === 'publish' ? 'Publishing...' : 'Publish'}</button>
      </>}
    </div>
  </form>;
}

export function AdminRaid({ notify }: { notify: Notify }) {
  const [events, setEvents] = useState<RaidEvent[] | null>(null);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<RaidEvent | 'new' | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const stopEditing = () => { setEditing(null); setUnlocking(false); };
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setEvents((await adminRaidEvents())?.events ?? []); } catch (e) { setError(errText(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return <div className="page-wrap raid" data-testid="admin-raid">
    <div className="page-heading"><div><div className="eyebrow">Admin · weekly boss raid</div><h1>Boss <span>raid</span></h1><p className="subhead">Schedule weekly bosses and rewards. Started events lock by default; admins can explicitly unlock one to correct its settings.</p></div>
      <div style={{ display: 'flex', gap: 8 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-admin-raid-refresh"><RefreshCw size={15} />Refresh</button>{!editing && <button className="btn" onClick={() => { setUnlocking(false); setEditing('new'); }} data-testid="button-admin-raid-new"><Plus size={15} />New event</button>}</div></div>
    {editing && <RaidForm key={editing === 'new' ? 'new' : `${editing.id}-${unlocking ? 'unlock' : 'edit'}`} event={editing === 'new' ? null : editing} unlockLocked={unlocking} cancel={stopEditing} done={(m) => { notify(m, 'success'); stopEditing(); void load(); }} />}
    {error ? <div className="notice error" role="alert" data-testid="error-admin-raid-events">Could not load raid events: {error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry</button></div>
      : loading && !events ? <div className="grid"><div className="loading-shimmer" style={{ height: 64 }} /><div className="loading-shimmer" style={{ height: 64 }} /></div>
      : !events?.length ? <div className="empty-state" data-testid="empty-admin-raid"><h3>No raid events yet</h3><p>Create a draft for an upcoming Monday.</p></div>
      : <section className="raid-card" data-testid="list-admin-raid-events">{events.map((e) => { const locked = frozen(e); return <div key={e.id} className="raid-row" style={{ gridTemplateColumns: '52px minmax(0,1fr) auto' }} data-testid={`row-admin-raid-${e.id}`}>
        <RaidArt path={e.boss.image_path} label={e.boss.name} small />
        <div style={{ minWidth: 0 }}><div className="t">{e.boss.name} · {e.prize.label}</div><div className="s">Week of {e.starts_at.slice(0, 10)} · {e.status} · {e.prize.standalone ? 'Standalone card' : 'Linked variant'}{e.boosted_element ? ` · ${e.boosted_element} x2` : ''} · {e.total_damage.toLocaleString()} dmg</div></div>
        {locked ? <button type="button" className="btn secondary" title="Explicitly unlock this event for editing" onClick={() => { setUnlocking(true); setEditing(e); }} aria-label={`Unlock and edit raid ${e.boss.name}`} data-testid={`button-admin-raid-unlock-${e.id}`}><Unlock size={14} /> Unlock &amp; edit</button> : <button className="icon-btn" onClick={() => { setUnlocking(false); setEditing(e); }} aria-label={`Edit raid ${e.boss.name}`} data-testid={`button-admin-raid-edit-${e.id}`}><Pencil size={15} /></button>}
        <AdminRaidBossMusic kind="weekly" id={e.id} />
      </div>; })}</section>}
  </div>;
}
