import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ImagePlus, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { ART_TYPES, validateArt } from '@/lib/admin-db';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import { discardFreshUpload, loadGameBackgrounds, removeGameBackground, saveGameBackground, setHubBackgroundActive, uploadGameBackground, type BackgroundTarget, type GameBackground, type HubBackgroundTarget } from '@/lib/game-backgrounds-db';
import { useBackgroundUrl } from '@/components/game-backdrop';
import '@/components/game-backdrop.css';
import { AdminArenaMusic } from '@/components/admin-arena-music';
import { AdminTrophyWarsMusic } from '@/components/admin-trophy-wars-music';
import { useHubAppearance } from '@/components/hub-appearance-provider';
import { seasonLabel, type AmericanSeason } from '@/lib/seasons';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const POOL_MAX = 50;
const NAME_MAX = 80;
const TARGETS: { id: BackgroundTarget; label: string; note: string; pool: boolean }[] = [
  { id: 'arena_air', label: 'Air arena', note: 'Each Air turn picks an image from this pool and keeps it through the reveal, solo and online.', pool: true },
  { id: 'arena_water', label: 'Water arena', note: 'Each Water turn picks an image from this pool and keeps it through the reveal, solo and online.', pool: true },
  { id: 'arena_earth', label: 'Earth arena', note: 'Each Earth turn picks an image from this pool and keeps it through the reveal, solo and online.', pool: true },
  { id: 'youknow', label: 'YouKnow tables', note: 'Each live table draws one image from this pool and keeps it for the whole game.', pool: true },
  { id: 'blackjack', label: 'Blackjack tables', note: 'Each live table draws one image from this pool and keeps it for the whole game.', pool: true },
];
const HUB_TARGETS: { id: HubBackgroundTarget; label: string; note: string }[] = [
  { id: 'hub_care_den', label: 'Care Den', note: 'Choose the background shown in the Care Den.' },
  { id: 'hub_market', label: 'Market Hub', note: 'Choose the background shown in the Market Hub.' },
  { id: 'hub_minigames', label: 'Minigames', note: 'Choose the background shown in Minigames.' },
  { id: 'hub_bible', label: 'Bible Hub', note: 'Choose the background shown in the Bible Hub.' },
  { id: 'hub_fusion_lab', label: 'Fusion Lab', note: 'Choose the background shown in the Fusion Lab.' },
];

function Thumb({ path, name }: { path: string | null; name: string }) {
  const { url } = useBackgroundUrl(path);
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [url]);
  return <div className="bga-thumb">{url && !bad ? <img src={url} alt={name} onError={() => setBad(true)} /> : <span className="row-sub">{path ? (bad ? 'Preview unavailable' : 'Loading preview...') : 'No image'}</span>}</div>;
}

export function AdminBackgrounds({ notify }: { notify: Notify }) {
  const { season, seasonOverride, setSeasonOverride } = useHubAppearance();
  const [rows, setRows] = useState<GameBackground[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ target: BackgroundTarget; entry?: GameBackground } | null>(null);
  const [removing, setRemoving] = useState<GameBackground | null>(null);
  const load = useCallback(async () => {
    setError('');
    try { setRows(await loadGameBackgrounds()); } catch (e) { setError(errText(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const list = rows ?? [];
  return <div className="page-wrap">
    <AdminArenaMusic />
    <AdminArenaMusic target="home" />
    <AdminArenaMusic target="raid" />
    <AdminTrophyWarsMusic />
    <div className="page-heading"><div><div className="eyebrow">Admin · cosmetic</div><h1>Game backgrounds</h1><p className="subhead">Backdrops behind the battle arenas and the YouKnow and Blackjack tables. Purely visual: rules, cards and scoring never change. Pools refresh within about 30 seconds for new turns and tables. Earlier images stay stored so screens already displaying them keep theirs.</p></div>
      <button className="btn ghost" onClick={() => void load()} data-testid="button-backgrounds-refresh"><RefreshCw size={15} />Refresh</button></div>
    <section className="panel bga-season-preview" aria-labelledby="bga-season-preview-title" data-testid="panel-season-color-preview">
      <div><h2 id="bga-season-preview-title">Season color preview</h2>
        <p className="row-sub">Preview the site’s seasonal light-mode colors while checking backgrounds. This override is saved only in this browser tab and does not change the season for other players.</p></div>
      <label className="field">
        <span>Preview season</span>
        <select className="select" value={seasonOverride ?? 'auto'} onChange={(event) => setSeasonOverride(event.target.value === 'auto' ? null : event.target.value as AmericanSeason)} data-testid="select-season-color-preview">
          <option value="auto">Automatic · {seasonLabel(season)}</option>
          <option value="winter">Winter</option>
          <option value="spring">Spring</option>
          <option value="summer">Summer</option>
          <option value="fall">Fall</option>
        </select>
      </label>
      <p role="status" data-testid="text-season-color-preview-status">Showing {seasonLabel(season)} seasonal colors{seasonOverride ? ' · forced for this tab' : ' · automatic calendar'}</p>
    </section>
    {error && <div className="notice error" role="alert" data-testid="error-backgrounds"><strong>Could not load backgrounds</strong><br />{error}<div style={{ marginTop: 10 }}><button className="btn secondary" onClick={() => void load()} data-testid="button-backgrounds-retry"><RefreshCw size={15} />Retry</button></div></div>}
    {rows === null && !error ? <div className="bga-grid">{[0, 1, 2].map((i) => <div key={i} className="loading-shimmer" style={{ height: 160 }} />)}</div>
      : rows !== null && <><div className="bga-grid">{TARGETS.map((t) => {
        const items = list.filter((b) => b.target === t.id);
        const single = items[0];
        return <section key={t.id} className="panel bga-target" data-testid={`section-bg-${t.id}`}>
          <div className="bga-head"><div><div className="eyebrow">{t.pool ? `Pool · ${items.length}/${POOL_MAX}` : 'One image'}</div><h2>{t.label}</h2><p className="row-sub">{t.note}</p></div>
            {t.pool ? <button className="btn" disabled={items.length >= POOL_MAX} onClick={() => setEditing({ target: t.id })} data-testid={`button-bg-add-${t.id}`}><Plus size={15} />Add image</button>
              : <button className="btn" onClick={() => setEditing({ target: t.id, entry: single })} data-testid={`button-bg-set-${t.id}`}>{single ? <><Pencil size={15} />Replace</> : <><ImagePlus size={15} />Add image</>}</button>}</div>
          {t.pool ? (items.length ? <div className="bga-tiles">{items.map((b) => <div key={b.id} className="bga-tile" data-testid={`tile-bg-${b.id}`}><Thumb path={b.image_path} name={b.name} />
              <div className="bga-meta"><div className="row-main"><div className="row-title">{b.name}</div><div className="row-sub">Updated {new Date(b.updated_at).toLocaleDateString()}</div></div>
                <button className="icon-btn" onClick={() => setEditing({ target: t.id, entry: b })} aria-label={`Replace ${b.name}`} data-testid={`button-bg-edit-${b.id}`}><Pencil size={14} /></button>
                <button className="icon-btn" onClick={() => setRemoving(b)} aria-label={`Remove ${b.name}`} data-testid={`button-bg-remove-${b.id}`}><Trash2 size={14} /></button></div></div>)}</div>
            : <button className="bga-add" onClick={() => setEditing({ target: t.id })} data-testid={`button-bg-empty-${t.id}`}><ImagePlus size={20} /><strong>No images yet</strong><span className="row-sub">The game uses its standard theme until you add one.</span></button>)
            : single ? <div className="bga-tile bga-wide"><Thumb path={single.image_path} name={single.name} /><div className="bga-meta"><div className="row-main"><div className="row-title">{single.name}</div><div className="row-sub">Updated {new Date(single.updated_at).toLocaleDateString()}</div></div>
                <button className="icon-btn" onClick={() => setRemoving(single)} aria-label={`Remove ${single.name}`} data-testid={`button-bg-remove-${single.id}`}><Trash2 size={14} /></button></div></div>
            : <button className="bga-add" onClick={() => setEditing({ target: t.id })} data-testid={`button-bg-empty-${t.id}`}><ImagePlus size={20} /><strong>No image</strong><span className="row-sub">The arena keeps its standard theme.</span></button>}
        </section>;
      })}</div><HubBackgrounds rows={list} setRows={setRows} openEditor={(target, entry) => setEditing({ target, entry })} openRemove={setRemoving} notify={notify} /></>}
    {editing && <BackgroundEditor target={editing.target} entry={editing.entry} label={TARGETS.find((t) => t.id === editing.target)?.label ?? HUB_TARGETS.find((t) => t.id === editing.target)?.label ?? 'Hub'}
      close={() => setEditing(null)} done={(bgs, msg) => { setRows(bgs); setEditing(null); notify(msg, 'success'); }} />}
    {removing && <RemoveDialog entry={removing} close={() => setRemoving(null)} done={(bgs) => { setRows(bgs); notify(`${removing.name} removed.`, 'success'); setRemoving(null); }} />}
  </div>;
}

function HubBackgrounds({ rows, setRows, openEditor, openRemove, notify }: {
  rows: GameBackground[];
  setRows: (rows: GameBackground[]) => void;
  openEditor: (target: HubBackgroundTarget, entry?: GameBackground) => void;
  openRemove: (entry: GameBackground) => void;
  notify: Notify;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const activate = async (entry: GameBackground, active: boolean) => {
    setBusyId(entry.id); setError('');
    try {
      const result = await setHubBackgroundActive(entry.id, active);
      setRows(result.backgrounds);
      notify(`${entry.name} ${active ? 'activated' : 'deactivated'} for ${HUB_TARGETS.find((hub) => hub.id === entry.target)?.label ?? 'hub'}.`, 'success');
    } catch (e) { setError(`${entry.name}: ${errText(e)}`); }
    finally { setBusyId(null); }
  };
  return <section className="bga-hubs" aria-labelledby="bga-hubs-title" data-testid="section-bg-hubs">
    <div className="section-head" style={{ alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
      <div><div className="eyebrow">Single selection · per hub</div><h2 id="bga-hubs-title">Hub backgrounds</h2></div>
      <span className="pill">0 or 1 active per hub</span>
    </div>
    <p className="subhead bga-hubs-intro">Upload alternate artwork for each hub and choose which one is displayed. Stored images remain available when inactive; selecting a new image only changes the active choice.</p>
    {error && <div className="notice error" role="alert" data-testid="error-bg-hub-action"><strong>Could not update hub background</strong><br />{error}</div>}
    <div className="bga-grid">{HUB_TARGETS.map((hub) => {
      const items = rows.filter((entry) => entry.target === hub.id);
      const full = items.length >= POOL_MAX;
      return <section key={hub.id} className="panel bga-hub" data-testid={`section-bg-${hub.id}`}>
        <div className="bga-head">
          <div><div className="eyebrow">Hub selection</div><h2>{hub.label}</h2><p className="row-sub">{hub.note}</p></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
            <span className="pill bga-hub-count" data-testid={`text-bg-count-${hub.id}`}>{items.length}/{POOL_MAX} images</span>
            <button className="btn" disabled={full} onClick={() => openEditor(hub.id)} data-testid={`button-bg-add-${hub.id}`}><Plus size={15} />Add image</button>
          </div>
        </div>
        {items.length ? <div className="bga-tiles">{items.map((entry) => {
          const isBusy = busyId === entry.id;
          return <article key={entry.id} className={`bga-tile bga-hub-tile ${entry.is_active ? 'is-active' : ''}`} data-testid={`tile-bg-${entry.id}`}>
            <Thumb path={entry.image_path} name={entry.name} />
            <div className="bga-hub-meta">
              <div className="row-main">
                <div className="row-title">{entry.name}</div>
                <div className={`bga-hub-state ${entry.is_active ? 'on' : ''}`} data-testid={`status-bg-${entry.id}`}>{entry.is_active && <Check size={12} />}{entry.is_active ? 'Active' : 'Inactive'}</div>
              </div>
              <div className="bga-hub-actions">
                <button className="btn secondary" disabled={busyId !== null || entry.is_active} onClick={() => void activate(entry, true)} aria-label={`Activate ${entry.name} for ${hub.label}`} data-testid={`button-bg-activate-${entry.id}`}>{isBusy ? 'Saving' : 'Activate'}</button>
                {entry.is_active && <button className="btn ghost" disabled={isBusy} onClick={() => void activate(entry, false)} aria-label={`Deactivate ${entry.name} for ${hub.label}`} data-testid={`button-bg-deactivate-${entry.id}`}>Deactivate</button>}
                <button className="icon-btn" onClick={() => openEditor(hub.id, entry)} aria-label={`Rename or replace ${entry.name}`} title="Rename or replace" data-testid={`button-bg-edit-${entry.id}`}><Pencil size={14} /></button>
                <button className="icon-btn" onClick={() => openRemove(entry)} aria-label={`Remove ${entry.name}`} title="Remove" data-testid={`button-bg-remove-${entry.id}`}><Trash2 size={14} /></button>
              </div>
            </div>
          </article>;
        })}</div> : <button className="bga-add bga-hub-empty" onClick={() => openEditor(hub.id)} data-testid={`button-bg-empty-${hub.id}`}><ImagePlus size={20} /><strong>No images yet</strong><span className="row-sub">The standard hub appearance remains in place.</span></button>}
        <p className="row-sub bga-hub-limit">Up to {POOL_MAX} images per hub. PNG, JPEG or WebP, maximum 8 MB each.</p>
        {full && <p className="row-sub" role="status" data-testid={`status-bg-limit-${hub.id}`}>Image limit reached. Remove an image to add another.</p>}
      </section>;
    })}</div>
  </section>;
}

function Dialog({ title, eyebrow, close, children }: { title: string; eyebrow: string; close: () => void; children: React.ReactNode }) {
  const closeRef = useRef(close); closeRef.current = close;
  useEffect(() => lockPageScroll(), []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  return <div className="overlay" role="dialog" aria-modal="true" aria-label={title} onClick={close}>
    <div className="dialog" onClick={(e) => e.stopPropagation()}>
      <div className="dialog-head"><div><div className="eyebrow">{eyebrow}</div><h2 style={{ margin: '6px 0 0' }}>{title}</h2></div><button type="button" className="btn secondary" onClick={close} aria-label="Back to backgrounds" data-testid="button-bg-close"><ArrowLeft size={15} />Back</button></div>
      {children}
    </div>
  </div>;
}

/** True only if we could confirm the path is not referenced by any saved background. */
async function isUnpublished(path: string) {
  try { return !(await loadGameBackgrounds()).some((b) => b.image_path === path); } catch { return false; }
}

function BackgroundEditor({ target, entry, label, close, done }: { target: BackgroundTarget; entry?: GameBackground; label: string; close: () => void; done: (bgs: GameBackground[], msg: string) => void }) {
  const [name, setName] = useState(entry?.name ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const requestId = useRef(crypto.randomUUID());
  const uploaded = useRef<string | null>(null); // fresh, not yet confirmed published
  const { url: current } = useBackgroundUrl(entry?.image_path);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const cleanup = async () => {
    const p = uploaded.current; uploaded.current = null;
    if (p && await isUnpublished(p)) await discardFreshUpload(p);
  };
  const choose = async (f?: File) => {
    if (!f) return;
    const v = validateArt(f) || (!f.size ? 'The image file is empty.' : null);
    if (v) { setError(v); return; }
    setError('');
    await cleanup();
    requestId.current = crypto.randomUUID();
    setFile(f); setPreview(URL.createObjectURL(f));
    if (!name.trim()) setName(f.name.replace(/\.[^.]+$/, '').slice(0, NAME_MAX));
  };
  const cancel = () => { if (busy) return; void cleanup(); close(); };
  const trimmed = name.trim();
  const needsImage = !entry && !file;
  const dirty = !!file || (!!entry && trimmed !== entry.name);
  const save = async () => {
    if (!trimmed) { setError('Give the background a name.'); return; }
    if (needsImage) { setError('Choose an image first.'); return; }
    setBusy(true); setError('');
    try {
      let path = entry?.image_path ?? '';
      if (file) {
        if (!uploaded.current) uploaded.current = await uploadGameBackground(file);
        path = uploaded.current;
      }
      const res = await saveGameBackground({ ...(entry ? { id: entry.id } : {}), request_id: requestId.current, target, name: trimmed, image_path: path });
      uploaded.current = null;
      done(res.backgrounds, entry ? `${trimmed} updated.` : `${trimmed} added to ${label}.`);
    } catch (e) {
      // Uncertain outcome: keep the uploaded path and request id for a safe retry.
      const p = uploaded.current;
      if (p) {
        try {
          const now = await loadGameBackgrounds();
          if (now.some((b) => b.image_path === p)) { uploaded.current = null; done(now, `${trimmed} saved.`); return; }
        } catch { /* stay in retry state */ }
      }
      setError(`${errText(e)} Your upload is kept, so Save again retries without re-uploading.`);
    } finally { setBusy(false); }
  };
  const shown = preview || current;
  return <Dialog title={entry ? `Replace ${entry.name}` : `Add to ${label}`} eyebrow={`Background · ${label}`} close={cancel}>
    <label className="field"><span>Name ({trimmed.length}/{NAME_MAX})</span><input className="input" value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder="e.g. Salt flats at dusk" disabled={busy} data-testid="input-bg-name" /></label>
    <div className="field"><span>Image</span>
      <div className="bga-preview">{shown ? <img src={shown} alt="Background preview" data-testid="img-bg-preview" /> : <span className="row-sub">{entry ? 'Loading current image...' : 'No image chosen'}</span>}</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <label className="btn secondary" style={{ cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? .6 : 1 }} data-testid="button-bg-choose"><ImagePlus size={15} />{shown ? 'Choose a different image' : 'Choose image'}
          <input type="file" accept={ART_TYPES.join(',')} hidden disabled={busy} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} data-testid="input-bg-file" /></label>
        {file && <button type="button" className="btn ghost" disabled={busy} onClick={() => { void cleanup(); setFile(null); setPreview(null); requestId.current = crypto.randomUUID(); }} data-testid="button-bg-clear"><X size={15} />{entry ? 'Keep current image' : 'Clear'}</button>}
      </div>
      <p className="row-sub" style={{ marginTop: 8 }}>PNG, JPEG or WebP up to 8 MB. Wide landscape images crop best; the centre stays visible on phones.</p>
    </div>
    {entry && file && <div className="notice" style={{ marginBottom: 10 }}>{target.startsWith('hub_') ? 'The record keeps its active or inactive status. The previous uploaded file remains stored.' : 'Saving replaces this image for new views. The previous file is kept for games in progress.'}</div>}
    {error && <div className="notice error" role="alert" data-testid="error-bg-edit">{error}</div>}
    <div className="bga-actions"><button className="btn ghost" disabled={busy} onClick={cancel}>Cancel</button><button className="btn" disabled={busy || !dirty || !trimmed} onClick={() => void save()} data-testid="button-bg-save">{busy ? 'Saving...' : entry ? 'Save changes' : 'Add background'}</button></div>
  </Dialog>;
}

function RemoveDialog({ entry, close, done }: { entry: GameBackground; close: () => void; done: (bgs: GameBackground[]) => void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const go = async () => {
    setBusy(true); setError('');
    try { done((await removeGameBackground(entry.id)).backgrounds); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return <Dialog title={`Remove ${entry.name}?`} eyebrow="Confirm removal" close={() => { if (!busy) close(); }}>
    <p className="subhead">{entry.target.startsWith('hub_') ? 'This background record will be removed from hub selection. If it is active, the hub will have no selected background until another is activated. The stored file is not deleted.' : 'New turns and tables will stop drawing this image. Screens already using it keep their current background. The stored file is not deleted.'}</p>
    {error && <div className="notice error" role="alert" data-testid="error-bg-remove">{error}</div>}
    <div className="bga-actions"><button className="btn ghost" disabled={busy} onClick={close}>Keep it</button><button className="btn danger" disabled={busy} onClick={() => void go()} data-testid="button-bg-confirm-remove"><Trash2 size={15} />{busy ? 'Removing...' : error ? 'Try again' : 'Remove background'}</button></div>
  </Dialog>;
}
