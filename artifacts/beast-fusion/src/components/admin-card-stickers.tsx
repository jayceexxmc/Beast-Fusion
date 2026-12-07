import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ImagePlus, Plus, Save } from 'lucide-react';
import {
  loadCardStickerCatalog, removeCardStickerImage, saveCardSticker, uploadCardStickerImage,
  type CardStickerCatalogItem,
} from '@/lib/card-stickers-db';
import './admin-card-stickers.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Draft = { key: string; name: string; imagePath: string | null; imageUrl: string | null; oldImagePath: string | null; exclusive: boolean };

export function AdminCardStickers({ userId, notify }: { userId: string; notify: Notify }) {
  const [items, setItems] = useState<CardStickerCatalogItem[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const stagedUpload = useRef<{ file: File; path: string } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try { setItems(await loadCardStickerCatalog(true)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load the card sticker catalog.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => () => { if (filePreview) URL.revokeObjectURL(filePreview); }, [filePreview]);

  const closeEditor = () => {
    if (busy) return;
    setDraft(null); setFile(null); setFilePreview(null); setError('');
  };
  const beginNew = () => {
    setError(''); setFile(null); setFilePreview(null);
    stagedUpload.current = null;
    setDraft({ key: `custom-sticker-${crypto.randomUUID()}`, name: '', imagePath: null, imageUrl: null, oldImagePath: null, exclusive: false });
  };
  const edit = (item: CardStickerCatalogItem) => {
    setError(''); setFile(null); setFilePreview(null);
    stagedUpload.current = null;
    setDraft({ key: item.key, name: item.name, imagePath: item.imagePath, imageUrl: item.imageUrl, oldImagePath: item.imagePath, exclusive: item.exclusive });
  };
  const chooseFile = (picked?: File) => {
    if (!picked) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(picked.type)) {
      setError('Use a PNG, JPEG, or WebP image. Animated GIFs are not supported for stickers.');
      return;
    }
    if (picked.size < 1 || picked.size > 8 * 1024 * 1024) {
      setError('Sticker artwork must be 8 MB or smaller.');
      return;
    }
    setError(''); setFile(picked); setFilePreview(URL.createObjectURL(picked));
  };
  const source = filePreview || draft?.imageUrl || null;

  const save = async () => {
    if (!draft || busy) return;
    const name = draft.name.trim();
    if (!name) { setError('Give this sticker a name.'); return; }
    if (!file && !draft.imagePath) { setError('Choose an image before saving.'); return; }
    setBusy(true); setError('');
    try {
      let imagePath = draft.imagePath!;
      if (file) {
        if (stagedUpload.current?.file === file) imagePath = stagedUpload.current.path;
        else { imagePath = await uploadCardStickerImage(file, userId); stagedUpload.current = { file, path: imagePath }; }
      }
      await saveCardSticker({ key: draft.key, display_name: name, image_path: imagePath, exclusive: draft.exclusive });
      if (draft.oldImagePath && draft.oldImagePath !== imagePath) {
        try { await removeCardStickerImage(draft.oldImagePath); } catch { /* The saved catalog item remains valid; clean up later if needed. */ }
      }
      await reload();
      setDraft(null); setFile(null); setFilePreview(null);
      notify('Card sticker saved to the shared catalog.', 'success');
    } catch (e) {
      // A failed response/refetch can follow a committed save. Keep its image and
      // reuse the staged upload on retry rather than deleting referenced artwork.
      setError(e instanceof Error ? e.message : 'Could not save this card sticker.');
    } finally { setBusy(false); }
  };

  return <div className="page-wrap admin-card-stickers">
    <div className="page-heading">
      <div><div className="eyebrow">Admin · shared card cosmetics</div><h1>Card stickers</h1>
        <p className="subhead">Upload static sticker artwork for players to collect and equip on their cards. Transparent PNG or WebP works best; animated GIFs are not supported.</p>
      </div>
      <button type="button" className="btn" onClick={beginNew} data-testid="button-admin-new-card-sticker"><Plus size={16} />New image sticker</button>
    </div>
    <div className="notice acs-notice">Non-exclusive stickers can be found through random cosmetic drops. Exclusive stickers are reserved for explicitly configured rewards, such as event crates and raid boss rewards. Existing owned stickers stay usable.</div>

    {draft && <section className="panel acs-editor" aria-label="Card sticker editor">
      <div className="acs-editor-heading">
        <div><div className="eyebrow">{draft.imagePath ? 'Edit shared sticker' : 'Create shared sticker'}</div><h2>{draft.name || 'New card sticker'}</h2></div>
        <button type="button" className="btn secondary" onClick={closeEditor} aria-label="Back to sticker catalog" disabled={busy}><ArrowLeft size={15} />Back</button>
      </div>
      <div className="acs-editor-grid">
        <div>
          <div className="acs-preview-card" data-testid="preview-admin-card-sticker">
            <div className="acs-preview-art">{source
              ? <img src={source} alt="Sticker artwork preview" />
              : <span className="acs-preview-empty">Choose an image</span>}
            </div>
            <div className="acs-preview-copy"><strong>Sample creature</strong><span>{draft.name || 'Sticker preview'}</span></div>
          </div>
          <button type="button" className="btn secondary acs-upload" onClick={() => inputRef.current?.click()} data-testid="button-admin-upload-card-sticker">
            <ImagePlus size={16} />{source ? 'Replace image' : 'Choose image'}
          </button>
          <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { chooseFile(e.target.files?.[0]); e.currentTarget.value = ''; }} />
          <p className="row-sub">PNG, JPEG or WebP · up to 8 MB. Transparent artwork works best.</p>
        </div>
        <div className="acs-controls">
          <label className="field"><span>Sticker name</span><input className="input" value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Example: Moonlit Fox" data-testid="input-admin-card-sticker-name" /></label>
          <label className="field" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <input type="checkbox" checked={draft.exclusive} onChange={e => setDraft({ ...draft, exclusive: e.target.checked })} data-testid="checkbox-admin-card-sticker-exclusive" />
            <span>Exclusive — specific rewards only</span>
          </label>
          <p className="row-sub">Exclusive stickers never enter random drop pools. They can still be chosen for explicit rewards, and players who already own them can keep using them.</p>
          <p className="row-sub">The sticker appears in the card’s artwork corner and uses the same size across card views.</p>
        </div>
      </div>
      {error && <div className="notice error" role="alert" data-testid="error-admin-card-sticker">{error}</div>}
      <div className="acs-actions">
        <button type="button" className="btn ghost" onClick={closeEditor} disabled={busy}>Cancel</button>
        <button type="button" className="btn" onClick={() => void save()} disabled={busy || !draft.name.trim() || (!file && !draft.imagePath)} data-testid="button-admin-save-card-sticker"><Save size={15} />{busy ? 'Saving…' : 'Save sticker'}</button>
      </div>
    </section>}

    {error && !draft && <div className="notice error" role="alert" data-testid="error-admin-card-sticker-list">{error}</div>}
    {loading ? <div className="loading-shimmer" style={{ height: 130 }} /> : !items.length
      ? <div className="empty-state" data-testid="empty-admin-card-stickers"><h3>No uploaded card stickers yet</h3><p>Use “New image sticker” to add the first one.</p></div>
      : <div className="panel acs-list" data-testid="admin-card-sticker-list">{items.map((item) => <article className="acs-item" key={item.key}>
        <span className="acs-item-art"><img src={item.imageUrl} alt="" /></span>
        <div className="acs-item-name"><strong>{item.name}</strong><small>{item.exclusive ? 'Exclusive · specific rewards only' : 'Available in random drops'}</small></div>
        <button type="button" className="btn secondary" onClick={() => edit(item)} data-testid={`button-edit-card-sticker-${item.key}`}>Edit</button>
      </article>)}</div>}
  </div>;
}
