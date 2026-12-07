import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, ImagePlus, LoaderCircle, Plus, Save, Shield, Trash2, Video, X } from 'lucide-react';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import { cropAtPosition, drawRect, minZoom, rasterizeCrop } from '@/lib/admin-art-crop';
import {
  loadAdminLoginFeatures,
  loginFeatureMediaUrl,
  reorderAdminLoginFeatures,
  saveAdminLoginFeature,
  uploadLoginFeatureMedia,
  type LoginFeature,
  type LoginFeatureMedia,
} from '@/lib/login-features-db';
import './admin-login-features.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type DraftMedia = LoginFeatureMedia & { id: string; file?: File };
type FeatureDraft = Omit<LoginFeature, 'media'> & { media: DraftMedia[] };

function newFeature(sortOrder: number): FeatureDraft {
  return { id: crypto.randomUUID(), eyebrow: '', title: '', description: '', media: [], sort_order: sortOrder, active: true };
}

function FeatureMediaPreview({ media, controls = false }: { media: DraftMedia; controls?: boolean }) {
  const [localUrl, setLocalUrl] = useState('');
  useEffect(() => {
    if (!media.file) { setLocalUrl(''); return; }
    const url = URL.createObjectURL(media.file);
    setLocalUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [media.file]);
  const url = localUrl || loginFeatureMediaUrl(media.path);
  if (media.kind === 'video') return <video src={url || undefined} poster={media.poster_path ? loginFeatureMediaUrl(media.poster_path) : undefined} controls={controls} muted={!controls} playsInline preload="metadata" />;
  return url ? <img src={url} alt={media.alt || 'Feature artwork preview'} /> : <div className="admin-login-feature-media-empty"><ImagePlus size={19} />Image preview</div>;
}

function LoginFeatureCropDialog({ file, close, cropped }: { file: File; close: () => void; cropped: (file: File) => void }) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState('');
  const [x, setX] = useState(50);
  const [y, setY] = useState(50);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const frameRef = useRef<HTMLDivElement>(null);
  const sourceUrl = useRef('');
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; }, [close]);
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(() => setFrameSize({ width: frame.clientWidth, height: frame.clientHeight }));
    observer.observe(frame);
    setFrameSize({ width: frame.clientWidth, height: frame.clientHeight });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const unlock = lockPageScroll();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    const url = URL.createObjectURL(file);
    sourceUrl.current = url;
    const loaded = new Image();
    loaded.onload = () => setImage(loaded);
    loaded.onerror = () => setError('This image could not be opened. Try a PNG, JPEG, or WebP file.');
    loaded.src = url;
    return () => {
      unlock();
      window.removeEventListener('keydown', onKeyDown);
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const createCrop = async () => {
    if (!image || busy) return;
    setBusy(true);
    setError('');
    try {
      const frameAspect = 9 / 16;
      const crop = cropAtPosition(x, y, zoom, image.naturalWidth, image.naturalHeight, frameAspect);
      const output = await rasterizeCrop(image, crop, 900, 'image/webp', frameAspect);
      cropped(new File([output], `${file.name.replace(/\.[^.]+$/, '')}-feature.webp`, { type: 'image/webp' }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The crop could not be created.');
    } finally {
      setBusy(false);
    }
  };

  const frameAspect = 9 / 16;
  const crop = image ? cropAtPosition(x, y, zoom, image.naturalWidth, image.naturalHeight, frameAspect) : null;
  const previewRect = image && frameSize.width && frameSize.height
    ? drawRect(crop!, image.naturalWidth, image.naturalHeight, frameSize.width, frameSize.height)
    : null;
  const zoomMin = image ? minZoom(image.naturalWidth, image.naturalHeight, frameAspect) : 1;
  return createPortal(<div className="admin-login-feature-crop-backdrop" role="presentation" onClick={close}>
    <section className="admin-login-feature-crop" role="dialog" aria-modal="true" aria-busy={busy} aria-labelledby="login-feature-crop-title" onClick={event => event.stopPropagation()}>
      <div className="admin-login-feature-crop-head">
        <div><div className="eyebrow">Feature image</div><h2 id="login-feature-crop-title">Crop to the slide frame</h2><p>Move the image inside the 9:16 preview. The cropped image is saved as WebP.</p></div>
        <button type="button" className="btn secondary" onClick={close} disabled={busy} aria-label="Cancel image crop"><X size={16} /></button>
      </div>
      <div ref={frameRef} className="admin-login-feature-crop-preview" style={{ aspectRatio: '9 / 16' }} data-testid="preview-login-feature-crop">
        {image && previewRect && <img src={sourceUrl.current} alt="Crop preview" style={{ left: previewRect.x, top: previewRect.y, width: previewRect.w, height: previewRect.h }} />}
      </div>
      <label className="field"><span>Horizontal position · {x}%</span><input type="range" min="0" max="100" value={x} disabled={!image || busy} onChange={event => setX(Number(event.target.value))} aria-label="Horizontal feature image position" /></label>
      <label className="field"><span>Vertical position · {y}%</span><input type="range" min="0" max="100" value={y} disabled={!image || busy} onChange={event => setY(Number(event.target.value))} aria-label="Vertical feature image position" /></label>
      <label className="field"><span>Zoom · {Math.round(zoom * 100)}%</span><input type="range" min={zoomMin} max="3" step="0.01" value={Math.max(zoomMin, zoom)} disabled={!image || busy} onChange={event => setZoom(Number(event.target.value))} aria-label="Feature image zoom" /></label>
      {error && <div className="notice error" role="alert">{error}</div>}
      <div className="admin-login-feature-crop-actions">
        <button type="button" className="btn ghost" onClick={close} disabled={busy}>Cancel</button>
        <button type="button" className="btn" onClick={() => void createCrop()} disabled={!image || busy}>{busy ? <><LoaderCircle size={15} />Cropping…</> : 'Use cropped image'}</button>
      </div>
    </section>
  </div>, document.body);
}

export function AdminLoginFeatures({ userId, notify }: { userId: string; notify: Notify }) {
  const [features, setFeatures] = useState<LoginFeature[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<FeatureDraft | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const list = await loadAdminLoginFeatures();
      setFeatures(list);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The login feature list could not be loaded.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  const beginEdit = (feature?: LoginFeature) => {
    if (!feature) {
      const maxOrder = Math.max(0, ...features.map(item => item.sort_order));
      setDraft(newFeature(maxOrder + 10));
      return;
    }
    setDraft({
      ...feature,
      media: feature.media.map((item, index) => ({ ...item, id: item.id || `${feature.id}-media-${index}` })),
    });
  };

  const addVideo = async (file?: File) => {
    if (!file || !draft) return;
    if (file.type !== 'video/mp4' || !file.name.toLowerCase().endsWith('.mp4')) {
      setError('Choose an MP4 recording.');
      return;
    }
    if (file.size < 1 || file.size > 20 * 1024 * 1024) {
      setError('Recordings must be 20 MB or smaller.');
      return;
    }
    const signature = String.fromCharCode(...new Uint8Array(await file.slice(4, 8).arrayBuffer()));
    if (signature !== 'ftyp') {
      setError('This file does not contain a valid MP4 video.');
      return;
    }
    if (draft.media.length >= 5) { setError('A feature can include up to 5 media items.'); return; }
    setError('');
    setDraft(current => current ? { ...current, media: [...current.media, {
      id: crypto.randomUUID(), kind: 'video', path: '', alt: file.name.replace(/\.mp4$/i, ''), file,
    }] } : current);
  };

  const addCroppedImage = (file: File) => {
    setCropFile(null);
    setError('');
    setDraft(current => current && current.media.length < 5 ? {
      ...current,
      media: [...current.media, { id: crypto.randomUUID(), kind: 'image', path: '', alt: file.name, file }],
    } : current);
  };

  const save = async () => {
    if (!draft || busy) return;
    if (!draft.title.trim()) { setError('Add a feature title.'); return; }
    if (!draft.description.trim()) { setError('Add a feature description.'); return; }
    if (!draft.media.length) { setError('Add at least one image or recording.'); return; }
    setBusy(true);
    setError('');
    try {
      const media: LoginFeatureMedia[] = [];
      for (const item of draft.media) {
        const path = item.file ? await uploadLoginFeatureMedia(item.file, userId, item.id) : item.path;
        if (!path) throw new Error('A media upload is missing. Add the image or recording again.');
        media.push({ kind: item.kind, path, alt: item.alt.trim(), poster_path: item.poster_path ?? null });
      }
      const next: LoginFeature = { ...draft, eyebrow: draft.eyebrow.trim(), title: draft.title.trim(), description: draft.description.trim(), media };
      try {
        await saveAdminLoginFeature(next);
      } catch (saveError) {
        const current = await loadAdminLoginFeatures().catch(() => null);
        const alreadySaved = current?.find(item => item.id === next.id);
        const matches = alreadySaved
          && alreadySaved.title === next.title
          && alreadySaved.description === next.description
          && JSON.stringify(alreadySaved.media) === JSON.stringify(next.media);
        if (!matches) throw new Error(`The save could not be confirmed. Your uploads are preserved; retrying will reuse the same slide. ${saveError instanceof Error ? saveError.message : String(saveError)}`);
      }
      const updated = await loadAdminLoginFeatures();
      setFeatures(updated);
      setDraft(null);
      notify('Login feature saved.', 'success');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The login feature could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const moveFeature = async (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= features.length || busy) return;
    const reordered = [...features];
    [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
    setFeatures(reordered);
    setBusy(true);
    setError('');
    try {
      await reorderAdminLoginFeatures(reordered.map(item => item.id));
      setFeatures(reordered.map((item, position) => ({ ...item, sort_order: (position + 1) * 10 })));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The slide order could not be saved.');
      await load();
    } finally {
      setBusy(false);
    }
  };

  return <div className="page-wrap admin-login-features" data-testid="admin-login-features">
    <div className="page-heading">
      <div><div className="eyebrow">Admin · login page</div><h1>Login feature slides</h1><p className="subhead">Manage the feature carousel shown before sign-in. Add images or MP4 recordings, crop images to the slide frame, and edit the title and description.</p></div>
      <button type="button" className="btn" onClick={() => beginEdit()} disabled={busy} data-testid="button-add-login-feature"><Plus size={16} />Add feature</button>
    </div>
    <div className="admin-login-features-note"><Shield size={17} /><span>Active slides are public on the login page. Only admins can upload media or change slide content.</span></div>
    {error && <div className="notice error" role="alert" data-testid="error-login-features">{error}<button type="button" className="btn secondary" onClick={() => void load()} disabled={busy}>Reload</button></div>}
    {draft && <section className="panel admin-login-feature-editor" aria-label="Login feature editor">
      <header className="admin-login-feature-editor-head">
        <div><div className="eyebrow">{features.some(item => item.id === draft.id) ? 'Edit feature' : 'New feature'}</div><h2>{draft.title || 'Untitled feature'}</h2></div>
        <button type="button" className="btn secondary" onClick={() => { setDraft(null); setError(''); }} disabled={busy}><X size={15} />Close</button>
      </header>
      <div className="admin-login-feature-fields">
        <label className="field"><span>Small section label</span><input className="input" maxLength={50} value={draft.eyebrow} onChange={event => setDraft({ ...draft, eyebrow: event.target.value })} placeholder="For example, Care Den" data-testid="input-login-feature-eyebrow" /></label>
        <label className="field"><span>Feature title</span><input className="input" maxLength={100} required value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} data-testid="input-login-feature-title" /></label>
        <label className="field admin-login-feature-description"><span>Description</span><textarea className="input" rows={3} maxLength={500} required value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} data-testid="input-login-feature-description" /></label>
        <label className="admin-login-feature-active"><input type="checkbox" checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })} /><span>Show this slide on the login page</span></label>
      </div>
      <div className="admin-login-feature-media-head">
        <div><h3>Images and recordings</h3><p>Add up to five. Still images are cropped to a vertical 9:16 frame.</p></div>
        <div className="admin-login-feature-media-actions">
          <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" hidden onChange={event => {
            const file = event.currentTarget.files?.[0]; event.currentTarget.value = '';
            if (!file) return;
            if (file.size < 1 || file.size > 20 * 1024 * 1024) { setError('Images must be 20 MB or smaller.'); return; }
            if (!draft || draft.media.length >= 5) { setError('A feature can include up to 5 media items.'); return; }
            setError(''); setCropFile(file);
          }} data-testid="input-login-feature-image" />
          <input ref={videoInput} type="file" accept="video/mp4,.mp4" hidden onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; void addVideo(file); }} data-testid="input-login-feature-video" />
          <button type="button" className="btn secondary" onClick={() => imageInput.current?.click()} disabled={busy || draft.media.length >= 5} data-testid="button-login-feature-add-image"><ImagePlus size={15} />Add image</button>
          <button type="button" className="btn secondary" onClick={() => videoInput.current?.click()} disabled={busy || draft.media.length >= 5} data-testid="button-login-feature-add-video"><Video size={15} />Add recording</button>
        </div>
      </div>
      {draft.media.length > 0 && <div className="admin-login-feature-media-list">
        {draft.media.map((media, index) => <article className="admin-login-feature-media-row" key={media.id}>
          <div className="admin-login-feature-media-preview"><FeatureMediaPreview media={media} controls={media.kind === 'video'} /></div>
          <div className="admin-login-feature-media-fields">
            <span className="eyebrow">{media.kind === 'video' ? 'MP4 recording' : 'Image'} · {index + 1}</span>
            <label className="field"><span>Image description for accessibility</span><input className="input" maxLength={160} value={media.alt} onChange={event => setDraft({ ...draft, media: draft.media.map((item, i) => i === index ? { ...item, alt: event.target.value } : item) })} data-testid={`input-login-feature-media-alt-${index}`} /></label>
            <div className="admin-login-feature-media-row-actions">
              <button type="button" className="btn ghost" onClick={() => setDraft({ ...draft, media: draft.media.filter((_, i) => i !== index) })} disabled={busy || draft.media.length <= 1} aria-label={`Remove media ${index + 1}`}><Trash2 size={14} />Remove</button>
              <button type="button" className="icon-btn" onClick={() => setDraft({ ...draft, media: draft.media.map((item, i, list) => i === index - 1 ? list[index] : i === index ? list[index - 1] : item) })} disabled={busy || index === 0} aria-label={`Move media ${index + 1} up`}><ArrowUp size={15} /></button>
              <button type="button" className="icon-btn" onClick={() => setDraft({ ...draft, media: draft.media.map((item, i, list) => i === index ? list[index + 1] : i === index + 1 ? list[index] : item) })} disabled={busy || index === draft.media.length - 1} aria-label={`Move media ${index + 1} down`}><ArrowDown size={15} /></button>
            </div>
          </div>
        </article>)}
      </div>}
      {draft.media.length === 0 && <div className="admin-login-feature-media-empty-state">Add at least one image or MP4 recording for this feature.</div>}
      <footer className="admin-login-feature-editor-actions">
        <button type="button" className="btn ghost" onClick={() => { setDraft(null); setError(''); }} disabled={busy}>Cancel</button>
        <button type="button" className="btn" onClick={() => void save()} disabled={busy || draft.media.length === 0} data-testid="button-save-login-feature">{busy ? <><LoaderCircle size={15} />Saving…</> : <><Save size={15} />Save feature</>}</button>
      </footer>
    </section>}
    {loading ? <div className="admin-login-feature-skeleton loading-shimmer" /> : features.length === 0 ? <div className="empty-state"><h3>No feature slides yet</h3><p>Add the first feature to show players what they can explore.</p></div> : <div className="admin-login-feature-list">
      {features.map((feature, index) => <article className={`admin-login-feature-row${feature.active ? '' : ' is-inactive'}`} key={feature.id} data-testid={`row-login-feature-${feature.id}`}>
        <div className="admin-login-feature-thumbnails">{feature.media.slice(0, 3).map((media, mediaIndex) => <div className="admin-login-feature-thumbnail" key={`${feature.id}-${mediaIndex}`}><FeatureMediaPreview media={{ ...media, id: media.id || `${feature.id}-${mediaIndex}` }} /></div>)}{feature.media.length > 3 && <span className="admin-login-feature-more">+{feature.media.length - 3}</span>}</div>
        <div className="admin-login-feature-row-copy"><span className="eyebrow">{feature.eyebrow || 'Feature'} · {feature.active ? 'Active' : 'Hidden'}</span><strong>{feature.title}</strong><p>{feature.description}</p><small>{feature.media.length} media item{feature.media.length === 1 ? '' : 's'}</small></div>
        <div className="admin-login-feature-row-actions">
          <button type="button" className="icon-btn" onClick={() => void moveFeature(index, -1)} disabled={busy || index === 0} aria-label={`Move ${feature.title} up`}><ArrowUp size={15} /></button>
          <button type="button" className="icon-btn" onClick={() => void moveFeature(index, 1)} disabled={busy || index === features.length - 1} aria-label={`Move ${feature.title} down`}><ArrowDown size={15} /></button>
          <button type="button" className="btn secondary" onClick={() => beginEdit(feature)} disabled={busy}>Edit</button>
        </div>
      </article>)}
    </div>}
    {cropFile && <LoginFeatureCropDialog file={cropFile} close={() => setCropFile(null)} cropped={addCroppedImage} />}
  </div>;
}
