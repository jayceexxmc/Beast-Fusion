import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ImagePlus, Move, Plus, RotateCcw, Save, Search } from 'lucide-react';
import { PlayerAvatar } from '@/components/player-avatar';
import {
  loadAvatarHatCatalog, refreshAvatarHatStyles, removeAvatarHatImage, saveAvatarHat,
  uploadAvatarHatImage, type AvatarHatCatalogItem,
} from '@/lib/avatar-hats-db';
import type { AvatarHatStyle } from '@/lib/avatar-cosmetics';
import './admin-avatar-hats.css';

type Draft = {
  key: string; name: string; imagePath: string | null; imageUrl: string | null;
  scale: number; x: number; y: number; oldImagePath: string | null; isExclusive: boolean;
};
type Notify = (text: string, tone?: 'error' | 'success') => void;
type HatSort = 'name_asc' | 'name_desc' | 'exclusive_first';
const HATS_PER_PAGE = 12;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function fromItem(item: AvatarHatCatalogItem): Draft {
  return {
    key: item.key, name: item.name, imagePath: item.imagePath, imageUrl: item.imageUrl ?? null,
    scale: item.imageScale ?? 1, x: item.imageOffsetX ?? 0, y: item.imageOffsetY ?? 0,
    oldImagePath: item.imagePath, isExclusive: item.isExclusive,
  };
}

export function AdminAvatarHats({ userId, notify }: { userId: string; notify: Notify }) {
  const [items, setItems] = useState<AvatarHatCatalogItem[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<HatSort>('name_asc');
  const [page, setPage] = useState(1);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ pointer: number; x: number; y: number } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try { setItems(await loadAvatarHatCatalog(true)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load the avatar hat catalog.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => () => { if (filePreview) URL.revokeObjectURL(filePreview); }, [filePreview]);

  const beginNew = () => {
    setError('');
    setFile(null); setFilePreview(null);
    setDraft({ key: `custom-hat-${crypto.randomUUID()}`, name: '', imagePath: null, imageUrl: null, scale: 1, x: 0, y: 0, oldImagePath: null, isExclusive: false });
  };
  const edit = (item: AvatarHatCatalogItem) => {
    setError('');
    setFile(null); setFilePreview(null);
    setDraft(fromItem(item));
  };
  const chooseFile = (picked?: File) => {
    if (!picked) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(picked.type)) {
      setError('Use a PNG, JPEG, or WebP image. Transparent PNG or WebP is recommended.');
      return;
    }
    if (picked.size < 1 || picked.size > 8 * 1024 * 1024) {
      setError('Avatar hat artwork must be 8 MB or smaller.');
      return;
    }
    setError('');
    setFile(picked);
    setFilePreview(URL.createObjectURL(picked));
  };
  const source = filePreview || draft?.imageUrl || null;
  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return items
      .filter(item => `${item.name} ${item.key} ${item.isExclusive ? 'exclusive' : ''}`.toLocaleLowerCase().includes(query))
      .sort((a, b) => {
        if (sort === 'exclusive_first' && a.isExclusive !== b.isExclusive) return a.isExclusive ? -1 : 1;
        const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        return sort === 'name_desc' ? -byName : byName;
      });
  }, [items, search, sort]);
  const pageCount = Math.max(1, Math.ceil(filteredItems.length / HATS_PER_PAGE));
  const pageItems = filteredItems.slice((page - 1) * HATS_PER_PAGE, page * HATS_PER_PAGE);
  useEffect(() => { setPage(1); }, [search, sort]);

  const previewStyle: AvatarHatStyle | undefined = useMemo(() => draft && source ? ({
    key: draft.key, name: draft.name || 'Hat preview', symbol: '', scale: 1,
    imageUrl: source, imageScale: draft.scale, imageOffsetX: draft.x, imageOffsetY: draft.y,
  }) : undefined, [draft, source]);

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!source || !draft) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const drag = (event: React.PointerEvent<HTMLDivElement>) => {
    const last = dragRef.current;
    if (!last || last.pointer !== event.pointerId) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    dragRef.current = { ...last, x: event.clientX, y: event.clientY };
    const unit = Math.max(20, 156 * .62);
    setDraft((current) => current ? ({
      ...current, x: clamp(current.x + dx / unit, -1.2, 1.2), y: clamp(current.y + dy / unit, -1.2, 1.2),
    }) : current);
  };
  const endDrag = () => { dragRef.current = null; };

  const save = async () => {
    if (!draft || busy) return;
    if (!draft.name.trim()) { setError('Give this hat a name.'); return; }
    if (!file && !draft.imagePath) { setError('Upload an image for this hat before saving.'); return; }
    setBusy(true); setError('');
    let freshPath: string | null = null;
    try {
      const imagePath = file ? await uploadAvatarHatImage(file, userId) : draft.imagePath!;
      if (file) freshPath = imagePath;
      await saveAvatarHat({
        key: draft.key, display_name: draft.name.trim(), image_path: imagePath,
        image_scale: draft.scale, image_offset_x: draft.x, image_offset_y: draft.y,
        is_exclusive: draft.isExclusive,
      });
      freshPath = null;
      if (draft.oldImagePath && draft.oldImagePath !== imagePath) {
        try { await removeAvatarHatImage(draft.oldImagePath); } catch { /* Old unreferenced art can be cleaned up later. */ }
      }
      await refreshAvatarHatStyles();
      await reload();
      setDraft(null); setFile(null); setFilePreview(null);
      notify('Avatar hat saved to the shared catalog.', 'success');
    } catch (e) {
      if (freshPath) { try { await removeAvatarHatImage(freshPath); } catch { /* Keep the original save error visible. */ } }
      setError(e instanceof Error ? e.message : 'Could not save this avatar hat.');
    } finally { setBusy(false); }
  };

  return <div className="page-wrap admin-avatar-hats">
    <div className="page-heading">
      <div><div className="eyebrow">Admin · shared avatar cosmetics</div><h1>Avatar hats</h1>
        <p className="subhead">Upload and position shared hat artwork. Exclusive hats stay out of random crate and level rewards, but can still be chosen for a specific reward.</p>
      </div>
      <button type="button" className="btn" onClick={beginNew} data-testid="button-admin-new-avatar-hat"><Plus size={16} />New image hat</button>
    </div>

    {draft && <section className="panel aha-editor" aria-label="Avatar hat image editor">
      <div className="aha-editor-heading"><div><div className="eyebrow">{draft.imagePath ? 'Edit shared hat' : 'Create shared hat'}</div><h2>{draft.name || 'New avatar hat'}</h2></div>
        <button type="button" className="btn secondary" onClick={() => { setDraft(null); setFile(null); setFilePreview(null); setError(''); }} aria-label="Back to hat catalog" disabled={busy}><ArrowLeft size={15} />Back</button>
      </div>
      <div className="aha-editor-grid">
        <div>
          <div className="aha-preview-stage" onPointerDown={startDrag} onPointerMove={drag} onPointerUp={endDrag} onPointerCancel={endDrag} data-testid="preview-admin-avatar-hat">
            <PlayerAvatar name="Beast Friend" hatKey={draft.key} hatPreview={previewStyle} size={156} decorative className="aha-preview-avatar" />
            {source && <div className="aha-drag-hint"><Move size={13} />Drag artwork to position</div>}
            {!source && <div className="aha-empty-preview">Choose an image to preview the hat.</div>}
          </div>
          <label className="btn secondary aha-upload" data-testid="button-admin-upload-avatar-hat"><ImagePlus size={16} />{source ? 'Replace image' : 'Choose image'}
            <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <p className="row-sub">PNG, JPEG or WebP · up to 8 MB. Transparent PNG/WebP works best.</p>
        </div>
        <div className="aha-controls">
          <label className="field"><span>Hat name</span><input className="input" value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Example: Feathered Cap" data-testid="input-admin-avatar-hat-name" /></label>
          <label className="field"><span>Size · {draft.scale.toFixed(2)}×</span><input type="range" min="0.4" max="2.2" step="0.02" value={draft.scale} onChange={(e) => setDraft({ ...draft, scale: Number(e.target.value) })} data-testid="input-admin-avatar-hat-scale" /></label>
          <label className="field"><span>Horizontal position · {draft.x.toFixed(2)}</span><input type="range" min="-1.2" max="1.2" step="0.02" value={draft.x} onChange={(e) => setDraft({ ...draft, x: Number(e.target.value) })} data-testid="input-admin-avatar-hat-x" /></label>
          <label className="field"><span>Vertical position · {draft.y.toFixed(2)}</span><input type="range" min="-1.2" max="1.2" step="0.02" value={draft.y} onChange={(e) => setDraft({ ...draft, y: Number(e.target.value) })} data-testid="input-admin-avatar-hat-y" /></label>
          <label className="aha-exclusive-toggle" data-testid="toggle-admin-avatar-hat-exclusive">
            <input type="checkbox" checked={draft.isExclusive} onChange={(e) => setDraft({ ...draft, isExclusive: e.currentTarget.checked })} />
            <span><strong>Exclusive hat</strong><small>Exclude from random rewards. Specific gifts and rewards can still include it.</small></span>
          </label>
          <button type="button" className="btn ghost" onClick={() => setDraft({ ...draft, scale: 1, x: 0, y: 0 })}><RotateCcw size={14} />Reset placement</button>
        </div>
      </div>
      {error && <div className="notice error" role="alert" data-testid="error-admin-avatar-hat">{error}</div>}
      <div className="aha-editor-actions">
        <button type="button" className="btn ghost" onClick={() => { setDraft(null); setFile(null); setFilePreview(null); }} disabled={busy}>Cancel</button>
        <button type="button" className="btn" onClick={() => void save()} disabled={busy || !draft.name.trim() || (!file && !draft.imagePath)} data-testid="button-admin-save-avatar-hat"><Save size={15} />{busy ? 'Saving…' : 'Save shared hat'}</button>
      </div>
    </section>}

    {error && !draft && <div className="notice error" role="alert">{error}</div>}
    {!loading && items.length > 0 && <div className="aha-tools">
      <label className="aha-search"><Search size={16} /><input className="input" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search avatar hats…" aria-label="Search avatar hats" data-testid="input-admin-avatar-hat-search" /></label>
      <label className="aha-sort"><span>Sort hats</span><select className="select" value={sort} onChange={event => setSort(event.target.value as HatSort)} data-testid="select-admin-avatar-hat-sort">
        <option value="name_asc">Name · A to Z</option>
        <option value="name_desc">Name · Z to A</option>
        <option value="exclusive_first">Exclusive first</option>
      </select></label>
    </div>}
    {loading ? <div className="loading-shimmer" style={{ height: 130 }} /> : !items.length
      ? <div className="empty-state"><h3>No hat styles found</h3><p>Check the avatar cosmetic catalog migration, then reload this page.</p></div>
      : !filteredItems.length ? <div className="empty-state"><h3>No hats match that search</h3><p>Try a different name or clear the search.</p></div>
      : <>
        <div className="aha-pagination" aria-label="Avatar hat pages">
          <span>Showing {(page - 1) * HATS_PER_PAGE + 1}–{Math.min(page * HATS_PER_PAGE, filteredItems.length)} of {filteredItems.length}</span>
          <div><button type="button" className="btn ghost" onClick={() => setPage(value => Math.max(1, value - 1))} disabled={page <= 1} data-testid="button-admin-avatar-hat-previous">Previous</button><span>Page {page} of {pageCount}</span><button type="button" className="btn ghost" onClick={() => setPage(value => Math.min(pageCount, value + 1))} disabled={page >= pageCount} data-testid="button-admin-avatar-hat-next">Next</button></div>
        </div>
        <div className="panel aha-list" data-testid="admin-avatar-hat-list">{pageItems.map((item) => <article className="aha-item" key={item.key}>
          <PlayerAvatar name={item.name} hatKey={item.key} size={48} decorative />
          <div className="aha-item-name"><strong>{item.name}</strong><small>{item.imagePath ? 'Custom image' : 'Built-in style'}{item.isExclusive ? ' · Exclusive' : ''}</small></div>
          <button type="button" className="btn secondary" onClick={() => edit(item)} data-testid={`button-edit-avatar-hat-${item.key}`}>Edit placement</button>
        </article>)}</div>
      </>}
  </div>;
}
