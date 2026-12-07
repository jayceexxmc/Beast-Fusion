import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Coins, Crop, Heart, ImagePlus, LoaderCircle, RefreshCw, Save, Shield, Sparkles, Star, Tag, X } from 'lucide-react';
import { Link } from 'wouter';
import type { OwnedTreasure, TreasureCatalogItem, TreasureRarity, TreasureState } from '@/lib/treasures-db';
import { loadAdminTreasureCatalog, loadTreasureProfileShowcase, removeTreasureImage, saveAdminTreasure, uploadTreasureImage } from '@/lib/treasures-db';
import { frameTreasureImage, TREASURE_FRAME_ASPECT } from '@/lib/treasure-image-framing';
import './treasures-ui.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
export const TREASURE_RARITIES: TreasureRarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical', 'one_of_one'];
export const TREASURE_RARITY_LABEL: Record<TreasureRarity, string> = {
  common: 'Common', uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic',
  legendary: 'Legendary', mythical: 'Mythical', one_of_one: '1/1',
};

function TreasureImage({ item, large = false }: { item: Pick<TreasureCatalogItem, 'id' | 'name' | 'image_url'>; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [item.image_url]);
  return <div className={`treasure-art${large ? ' is-large' : ''}`} data-testid={`treasure-art-${item.id}`}>
    {item.image_url && !failed ? <img src={item.image_url} alt={`${item.name} artwork`} loading="lazy" decoding="async" fetchPriority="low" onError={() => setFailed(true)} /> : <Sparkles size={25} aria-hidden="true" />}
  </div>;
}

export function TreasureCollectionPanel({ state, loading, error, busy, onRetry, onToggleFavorite, onSell }: {
  state: TreasureState | null; loading: boolean; error: string; busy: boolean; onRetry: () => void;
  onToggleFavorite: (id: string) => void; onSell: (treasure: OwnedTreasure, quantity: number) => Promise<void>;
}) {
  const [saleItem, setSaleItem] = useState<OwnedTreasure | null>(null);
  const [saleQuantity, setSaleQuantity] = useState('1');
  const [saleBusy, setSaleBusy] = useState(false);
  const [saleError, setSaleError] = useState('');
  const favorites = state?.favorite_ids ?? [];
  const closeSale = () => { if (!saleBusy) { setSaleItem(null); setSaleError(''); setSaleQuantity('1'); } };
  const submitSale = async () => {
    if (!saleItem) return;
    const quantity = Number(saleQuantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > saleItem.quantity) {
      setSaleError(`Choose a quantity from 1 to ${saleItem.quantity}.`); return;
    }
    setSaleBusy(true); setSaleError('');
    try { await onSell(saleItem, quantity); setSaleItem(null); }
    catch (e) { setSaleError(e instanceof Error ? e.message : 'The sale could not be confirmed. Retry to safely recover it.'); }
    finally { setSaleBusy(false); }
  };
  if (loading) return <section className="treasure-surface" aria-label="Loading treasures" data-testid="loading-treasures"><div className="treasure-intro-skeleton loading-shimmer" /><div className="treasure-grid">{[0, 1, 2].map(key => <div className="loading-shimmer treasure-skeleton" key={key} />)}</div></section>;
  if (error) return <section className="treasure-surface"><div className="treasure-state treasure-state-error" role="alert"><Shield size={24} /><h2>Collection not confirmed</h2><p>{error}</p><button className="btn secondary" type="button" onClick={onRetry} data-testid="button-retry-treasures"><RefreshCw size={15} />Retry</button></div></section>;
  const owned = state?.owned ?? [];
  return <section className="treasure-surface" data-testid="treasure-collection">
    <header className="treasure-intro">
      <div><div className="eyebrow">Care Den keepsakes</div><h2>Found along the way</h2><p>Keep a favorite close, show it on your profile, or trade a copy for coins.</p></div>
      <div className="treasure-favorite-meter" aria-live="polite"><Heart size={16} /><strong>{favorites.length}</strong><span>/ 5 featured</span></div>
    </header>
    {!owned.length ? <div className="treasure-state treasure-empty" data-testid="empty-treasures"><span className="treasure-empty-mark"><Sparkles size={24} /></span><div className="eyebrow">A place for the unexpected</div><h3>No treasures collected yet</h3><p>Items found on future Care Den journeys will be kept here.</p></div>
      : <div className="treasure-grid">{owned.map(item => {
        const featured = favorites.includes(item.id);
        return <article className={`treasure-card${featured ? ' is-featured' : ''}`} key={item.id} data-rarity={item.rarity} data-testid={`card-owned-treasure-${item.id}`}>
          <div className="treasure-card-top"><span className={`treasure-rarity rarity-${item.rarity}`}>{TREASURE_RARITY_LABEL[item.rarity]}</span><span className="treasure-quantity">×{item.quantity}</span></div>
          <TreasureImage item={item} />
          <div className="treasure-card-copy"><h3>{item.name}</h3><p>Found {new Date(item.acquired_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</p></div>
          <div className="treasure-card-actions">
            <button type="button" className={`btn secondary treasure-favorite${featured ? ' selected' : ''}`} aria-pressed={featured} disabled={busy} onClick={() => onToggleFavorite(item.id)} data-testid={`button-treasure-favorite-${item.id}`}>
              <Heart size={15} fill={featured ? 'currentColor' : 'none'} />{busy ? 'Saving…' : featured ? 'Featured' : 'Feature'}
            </button>
            <button type="button" className="btn ghost treasure-sell" disabled={busy} onClick={() => { setSaleItem(item); setSaleQuantity('1'); setSaleError(''); }} data-testid={`button-treasure-sell-${item.id}`}><Coins size={15} />Sell</button>
          </div>
          <div className="treasure-card-value"><span>{item.sell_value.toLocaleString()} coins each</span><span>Owned {item.quantity}</span></div>
        </article>;
      })}</div>}
    {saleItem && <div className="treasure-modal-backdrop" role="presentation" onClick={closeSale}>
      <section className="treasure-modal" role="dialog" aria-modal="true" aria-labelledby="treasure-sale-title" onClick={event => event.stopPropagation()} data-testid="dialog-treasure-sale">
        <button type="button" className="treasure-modal-close" onClick={closeSale} aria-label="Close sale dialog" disabled={saleBusy}><X size={18} /></button>
        <div className="eyebrow">Confirm a sale</div><h2 id="treasure-sale-title">Trade in {saleItem.name}</h2>
        <p>This can’t be undone. Selling your final copy will also remove it from your profile showcase.</p>
        <label className="field"><span>Copies to sell · {saleItem.sell_value.toLocaleString()} coins each</span><input className="input" type="number" min="1" max={saleItem.quantity} step="1" value={saleQuantity} onChange={event => setSaleQuantity(event.target.value)} data-testid="input-treasure-sale-quantity" /></label>
        <div className="treasure-sale-total"><span>Coins received</span><strong>{(Math.max(0, Number(saleQuantity) || 0) * saleItem.sell_value).toLocaleString()}</strong></div>
        {saleError && <div className="notice error" role="alert" data-testid="error-treasure-sale">{saleError}</div>}
        <div className="treasure-modal-actions"><button className="btn ghost" type="button" onClick={closeSale} disabled={saleBusy}>Keep it</button><button className="btn" type="button" onClick={() => void submitSale()} disabled={saleBusy} data-testid="button-confirm-treasure-sale">{saleBusy ? <><LoaderCircle size={15} />Selling…</> : <><Coins size={15} />Confirm sale</>}</button></div>
      </section>
    </div>}
  </section>;
}

export function TreasureProfileShowcase({ profileId, editable = false }: { profileId?: string | null; editable?: boolean }) {
  const [items, setItems] = useState<Pick<TreasureCatalogItem, 'id' | 'name' | 'rarity' | 'image_path' | 'image_url'>[]>([]);
  const [loading, setLoading] = useState(Boolean(profileId));
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!profileId) { setItems([]); setLoading(false); return; }
    setLoading(true); setError('');
    try {
      setItems(await loadTreasureProfileShowcase(profileId));
    } catch (e) { setError(e instanceof Error ? e.message : 'Featured treasures could not be loaded.'); }
    finally { setLoading(false); }
  }, [profileId]);
  useEffect(() => { void load(); }, [load]);
  return <section className="treasure-profile" aria-labelledby="treasure-profile-title" data-testid="treasure-profile-showcase">
    <div className="treasure-profile-head"><div><div className="eyebrow">Care Den keepsakes</div><h2 id="treasure-profile-title">Treasures</h2><p>Selected pieces from this explorer’s journey.</p></div>{editable && <Link className="btn secondary" href="/collection" data-testid="link-manage-profile-treasures"><Star size={15} />Manage in collection</Link>}</div>
    {loading ? <div className="treasure-profile-grid">{[0, 1, 2].map(key => <div className="loading-shimmer" key={key} />)}</div>
      : error ? <div className="treasure-profile-message" role="alert">{error}<button type="button" className="btn secondary" onClick={() => void load()} data-testid="button-retry-profile-treasures">Retry</button></div>
        : items.length ? <div className="treasure-profile-grid">{items.map(item => <article className="treasure-profile-item" key={item.id} data-rarity={item.rarity}><TreasureImage item={item} /><strong>{item.name}</strong><span className={`treasure-rarity rarity-${item.rarity}`}>{TREASURE_RARITY_LABEL[item.rarity]}</span></article>)}</div>
          : <div className="treasure-profile-empty"><Sparkles size={19} /><span>No treasures have been featured here.</span></div>}
  </section>;
}

export function AdminTreasureCatalog({ userId, notify }: { userId: string; notify: Notify }) {
  const PAGE_SIZE = 48;
  const [items, setItems] = useState<TreasureCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [sortMode, setSortMode] = useState<'newest' | 'rarity-asc' | 'rarity-desc'>('newest');
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState<{ id?: string; name: string; rarity: TreasureRarity | ''; sellValue: string; active: boolean; imagePath: string; imageUrl: string } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [cropX, setCropX] = useState(50);
  const [cropY, setCropY] = useState(50);
  const [cropZoom, setCropZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [savedUpload, setSavedUpload] = useState<{ source: File | string; frameKey: string; path: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const reload = useCallback(async () => {
    setLoading(true); setListError('');
    setPage(0);
    try { setItems(await loadAdminTreasureCatalog()); }
    catch (e) { setListError(e instanceof Error ? e.message : 'Could not load the treasure catalog.'); }
    finally { setLoading(false); }
  }, []);
  const rarityOrder = useMemo(() => new Map(TREASURE_RARITIES.map((rarity, index) => [rarity, index])), []);
  const sortedItems = useMemo(() => {
    if (sortMode === 'newest') return items;
    const direction = sortMode === 'rarity-asc' ? 1 : -1;
    return [...items].sort((a, b) => {
      const rarityDifference = direction * ((rarityOrder.get(a.rarity) ?? 0) - (rarityOrder.get(b.rarity) ?? 0));
      return rarityDifference || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });
  }, [items, rarityOrder, sortMode]);
  const pageCount = Math.ceil(sortedItems.length / PAGE_SIZE);
  const pageItems = sortedItems.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const begin = (item?: TreasureCatalogItem) => {
    setFile(null); setPreview(''); setError(''); setSavedUpload(null);
    setCropX(50); setCropY(50); setCropZoom(1);
    setDraft(item ? { id: item.id, name: item.name, rarity: item.rarity, sellValue: String(item.sell_value), active: item.active, imagePath: item.image_path, imageUrl: item.image_url ?? '' }
      : { name: '', rarity: '', sellValue: '', active: true, imagePath: '', imageUrl: '' });
  };
  const choose = (picked?: File) => {
    if (!picked) return;
    if (picked.type !== 'image/png' || !picked.name.toLowerCase().endsWith('.png')) { setError('Choose a PNG image.'); return; }
    if (picked.size < 1 || picked.size > 8 * 1024 * 1024) { setError('Treasure artwork must be 8 MB or smaller.'); return; }
    if (preview) URL.revokeObjectURL(preview);
    setFile(picked); setPreview(URL.createObjectURL(picked)); setCropX(50); setCropY(50); setCropZoom(1); setSavedUpload(null); setError('');
  };
  const save = async () => {
    if (!draft || busy) return;
    const name = draft.name.trim(); const value = Number(draft.sellValue);
    if (!name) { setError('Enter a treasure name.'); return; }
    if (!draft.rarity) { setError('Choose a rarity.'); return; }
    if (!Number.isSafeInteger(value) || value < 1) { setError('Enter a whole-number sale value of at least 1 coin.'); return; }
    if (!file && !draft.imagePath) { setError('Upload PNG artwork before saving.'); return; }
    setBusy(true); setError('');
    try {
      const frameKey = `${cropX}:${cropY}:${cropZoom}`;
      const needsReframe = Boolean(file || cropX !== 50 || cropY !== 50 || cropZoom !== 1);
      let imagePath = draft.imagePath;
      if (needsReframe) {
        const source: File | string = file ?? draft.imagePath;
        let savedPath = savedUpload?.source === source && savedUpload.frameKey === frameKey ? savedUpload.path : null;
        if (!savedPath) {
          let sourceBlob: Blob;
          if (file) {
            sourceBlob = file;
          } else {
            const response = await fetch(draft.imageUrl);
            if (!response.ok) throw new Error('Could not reload this treasure image. Upload the original image again to reframe it.');
            sourceBlob = await response.blob();
          }
          const framed = await frameTreasureImage(sourceBlob, { x: cropX, y: cropY, zoom: cropZoom });
          savedPath = await uploadTreasureImage(framed, userId);
          setSavedUpload({ source, frameKey, path: savedPath });
        }
        imagePath = savedPath;
      }
      await saveAdminTreasure({ id: draft.id, display_name: name, rarity: draft.rarity, image_path: imagePath, sell_value: value, active: draft.active });
      if (draft.imagePath && draft.imagePath !== imagePath) {
        try { await removeTreasureImage(draft.imagePath); } catch { /* Published catalog art remains valid if cleanup is unavailable. */ }
      }
      setDraft(null); setFile(null); setPreview(''); setSavedUpload(null); await reload(); notify('Treasure catalog entry saved.', 'success');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save this treasure. Retry safely; the uploaded image will be reused.'); }
    finally { setBusy(false); }
  };
  const cancel = () => { if (busy) return; setDraft(null); setFile(null); setPreview(''); setSavedUpload(null); setError(''); };
  const image = preview || draft?.imageUrl || '';
  return <div className="page-wrap treasure-admin" data-testid="admin-treasure-catalog">
    <div className="page-heading"><div><div className="eyebrow">Admin · Care Den rewards</div><h1>Treasure catalog</h1><p className="subhead">Set the keepsakes available to future Care Den journeys. Every item needs admin-uploaded PNG art; catalog changes never invent artwork or reward values.</p></div><button type="button" className="btn" onClick={() => begin()} data-testid="button-new-treasure"><ImagePlus size={16} />Add treasure</button></div>
    <div className="treasure-admin-note"><Shield size={17} /><span>PNG only · 8 MB maximum · uploaded art is stored in the shared treasure catalog. Inactive entries remain in records but won’t be issued as rewards.</span></div>
    {draft && <section className="panel treasure-editor" aria-label="Treasure editor">
      <div className="treasure-editor-heading"><div><div className="eyebrow">{draft.id ? 'Catalog entry' : 'New catalog entry'}</div><h2>{draft.name || 'Untitled treasure'}</h2></div><button type="button" className="btn secondary" onClick={cancel} disabled={busy}><X size={15} />Cancel</button></div>
      <div className="treasure-editor-grid"><div><div className="treasure-upload-preview" style={{ aspectRatio: `${TREASURE_FRAME_ASPECT}` }}>{image ? <img src={image} alt="Treasure artwork crop preview" style={{ objectPosition: `${cropX}% ${cropY}%`, transform: `scale(${cropZoom})`, transformOrigin: `${cropX}% ${cropY}%` }} /> : <div><ImagePlus size={24} /><span>PNG artwork required</span></div>}</div><button type="button" className="btn secondary" onClick={() => inputRef.current?.click()} disabled={busy} data-testid="button-upload-treasure-art"><ImagePlus size={15} />{image ? 'Replace artwork' : 'Upload PNG artwork'}</button><input ref={inputRef} type="file" accept="image/png,.png" hidden onChange={event => { choose(event.target.files?.[0]); event.currentTarget.value = ''; }} data-testid="input-treasure-art" /><p className="row-sub">Transparent PNG · maximum 8 MB</p>
        {image && <div className="treasure-frame-controls" data-testid="treasure-frame-controls">
          <div className="treasure-frame-heading"><span><Crop size={15} />Crop and frame · 4:3</span><button type="button" className="btn ghost" disabled={busy} onClick={() => { setCropX(50); setCropY(50); setCropZoom(1); }} data-testid="button-reset-treasure-frame">Reset</button></div>
          <label className="field"><span>Horizontal frame · {cropX}%</span><input type="range" min="0" max="100" step="1" value={cropX} disabled={busy} onChange={event => setCropX(Number(event.target.value))} aria-label="Horizontal treasure crop" data-testid="input-treasure-crop-x" /></label>
          <label className="field"><span>Vertical frame · {cropY}%</span><input type="range" min="0" max="100" step="1" value={cropY} disabled={busy} onChange={event => setCropY(Number(event.target.value))} aria-label="Vertical treasure crop" data-testid="input-treasure-crop-y" /></label>
          <label className="field"><span>Zoom · {Math.round(cropZoom * 100)}%</span><input type="range" min="1" max="3" step="0.05" value={cropZoom} disabled={busy} onChange={event => setCropZoom(Number(event.target.value))} aria-label="Treasure image zoom" data-testid="input-treasure-crop-zoom" /></label>
          <small>Drag the sliders to position the image inside the frame. Saving creates a framed PNG used throughout the catalog.</small>
        </div>}
      </div>
        <div className="treasure-editor-fields"><label className="field"><span>Display name</span><input className="input" value={draft.name} maxLength={60} onChange={event => setDraft({ ...draft, name: event.target.value })} data-testid="input-treasure-name" /></label><label className="field"><span>Rarity label</span><select className="input" value={draft.rarity} onChange={event => setDraft({ ...draft, rarity: event.target.value as TreasureRarity | '' })} data-testid="select-treasure-rarity"><option value="">Choose rarity</option>{TREASURE_RARITIES.map(value => <option key={value} value={value}>{TREASURE_RARITY_LABEL[value]}</option>)}</select></label><label className="field"><span>Coins per copy when sold</span><input className="input" type="number" min="1" step="1" value={draft.sellValue} onChange={event => setDraft({ ...draft, sellValue: event.target.value })} data-testid="input-treasure-sell-value" /></label><label className="treasure-active-toggle"><input type="checkbox" checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })} data-testid="checkbox-treasure-active" /><span><strong>Active in Care Den rewards</strong><small>Players keep existing copies if this is turned off.</small></span></label></div></div>
      {error && <div className="notice error" role="alert" data-testid="error-treasure-editor">{error}</div>}<div className="treasure-editor-actions"><button type="button" className="btn ghost" onClick={cancel} disabled={busy}>Cancel</button><button type="button" className="btn" onClick={() => void save()} disabled={busy} data-testid="button-save-treasure">{busy ? <><LoaderCircle size={15} />Saving…</> : <><Save size={15} />Save catalog entry</>}</button></div>
    </section>}
    {listError && <div className="notice error" role="alert" data-testid="error-admin-treasures">{listError}<button type="button" className="btn secondary" onClick={() => void reload()} data-testid="button-retry-admin-treasures"><RefreshCw size={15} />Retry</button></div>}
    {loading ? <div className="treasure-admin-list">{[0, 1, 2].map(key => <div className="loading-shimmer" key={key} />)}</div> : !listError && !items.length ? <div className="empty-state treasure-admin-empty" data-testid="empty-admin-treasures"><div className="empty-mark"><Tag size={21} /></div><h3>No treasure entries</h3><p>Add a real catalog item with PNG artwork before treasures can be granted.</p><button type="button" className="btn" onClick={() => begin()}><ImagePlus size={15} />Add first entry</button></div>
       : !listError && <>
         <div className="treasure-admin-controls">
           <span>Showing {sortedItems.length ? page * PAGE_SIZE + 1 : 0}–{Math.min((page + 1) * PAGE_SIZE, sortedItems.length)} of {sortedItems.length} treasures</span>
           <label className="field"><span>Sort by</span><select className="input" value={sortMode} onChange={event => { setSortMode(event.target.value as typeof sortMode); setPage(0); }} data-testid="select-treasure-sort"><option value="newest">Recently added</option><option value="rarity-asc">Rarity · Common to 1/1</option><option value="rarity-desc">Rarity · 1/1 to Common</option></select></label>
         </div>
          <div className="treasure-admin-list">{pageItems.map(item => <article className={`treasure-admin-row${item.active ? '' : ' is-inactive'}`} key={item.id} data-rarity={item.rarity} data-testid={`row-admin-treasure-${item.id}`}><TreasureImage item={item} /><div className="treasure-admin-row-copy"><strong>{item.name}</strong><span><span className={`treasure-rarity rarity-${item.rarity}`}>{TREASURE_RARITY_LABEL[item.rarity]}</span><span>{item.sell_value.toLocaleString()} coins per copy</span></span></div><span className={`treasure-status${item.active ? ' active' : ''}`}>{item.active ? 'Active' : 'Inactive'}</span><button type="button" className="btn secondary" onClick={() => begin(item)} data-testid={`button-edit-admin-treasure-${item.id}`}>Edit</button></article>)}</div>
         {pageCount > 1 && <nav className="treasure-admin-pagination" aria-label="Treasure catalog pages">
           <button type="button" className="btn secondary" onClick={() => setPage(current => Math.max(0, current - 1))} disabled={page === 0} data-testid="button-treasure-prev-page"><ArrowLeft size={15} />Previous</button>
           <span>Page {page + 1} of {pageCount}</span>
           <button type="button" className="btn secondary" onClick={() => setPage(current => Math.min(pageCount - 1, current + 1))} disabled={page + 1 >= pageCount} data-testid="button-treasure-next-page">Next<ArrowRight size={15} /></button>
         </nav>}
       </>}
  </div>;
}
