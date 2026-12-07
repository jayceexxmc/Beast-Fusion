import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { announcementImageUrl, discardFreshAnnouncementImage, saveAnnouncement, uploadAnnouncementImage, type Announcement } from '@/lib/announcements-db';
import { Modal } from './modal';

export const TITLE_MAX = 160, BODY_MAX = 12000;
export type Draft = {
  id: string; version: number; isNew: boolean; title: string; body: string;
  image_path: string | null; savedImage: string | null; update_number: number | null; is_release_update: boolean;
};
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isConflict = (m: string) => /version|conflict|stale|changed|modified/i.test(m);

export function AnnouncementEditor({ initial, latest, onClose, onSaved }: {
  initial: Draft; latest: Announcement | null; onClose: () => void; onSaved: (p: Announcement) => void;
}) {
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState<'' | 'upload' | 'save'>('');
  const [err, setErr] = useState('');
  const [conflict, setConflict] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  /** Paths uploaded during this editor session and not yet persisted. */
  const fresh = useRef(new Set<string>());
  /** Paths sent in any save attempt. The DB may have committed them, so they are never auto-deleted. */
  const attempted = useRef(new Set<string>());
  const discard = (p: string) => { if (fresh.current.has(p) && !attempted.current.has(p)) void discardFreshAnnouncementImage(p); fresh.current.delete(p); };
  const fileRef = useRef<HTMLInputElement>(null);
  const saving = useRef(false);

  useEffect(() => {
    let live = true; setPreview(null);
    announcementImageUrl(d.image_path).then((u) => { if (live) setPreview(u); }).catch(() => { if (live) setPreview(null); });
    return () => { live = false; };
  }, [d.image_path]);

  const dropFresh = (keep: string | null) => {
    Array.from(fresh.current).forEach((p) => { if (p !== keep) discard(p); });
  };
  const cancel = () => { if (busy === 'save') return; dropFresh(null); onClose(); };

  const pick = async (file?: File) => {
    if (!file) return;
    setBusy('upload'); setErr('');
    try {
      const path = await uploadAnnouncementImage(file);
      fresh.current.add(path);
      setD((x) => { if (x.image_path) discard(x.image_path); return { ...x, image_path: path }; });
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(''); if (fileRef.current) fileRef.current.value = ''; }
  };
  const removeImage = () => setD((x) => {
    if (x.image_path) discard(x.image_path);
    return { ...x, image_path: null };
  });

  const title = d.title.trim(), body = d.body.trim();
  const valid = title.length > 0 && title.length <= TITLE_MAX && body.length > 0 && body.length <= BODY_MAX;
  const save = async () => {
    if (!valid || saving.current) return;
    if (d.image_path && fresh.current.has(d.image_path)) attempted.current.add(d.image_path);
    saving.current = true; setBusy('save'); setErr(''); setConflict(false);
    try {
      const saved = await saveAnnouncement({
        id: d.id, version: d.version, title, body, image_path: d.image_path,
        is_release_update: d.isNew && d.is_release_update,
      });
      dropFresh(saved.image_path); fresh.current.clear();
      onSaved(saved);
    } catch (e) {
      const m = errText(e);
      // Keep the draft, id and fresh image so a retry is idempotent.
      if (!d.isNew && isConflict(m)) setConflict(true); else setErr(m);
    } finally { saving.current = false; setBusy(''); }
  };
  const rebase = () => { if (latest) { setD((x) => ({ ...x, version: latest.version, savedImage: latest.image_path })); setConflict(false); } };

  return <Modal title={d.isNew ? 'New announcement' : 'Edit announcement'} onClose={cancel} wide testId="dialog-announcement-editor">
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {conflict && <div className="notice error" role="alert" data-testid="notice-edit-conflict">
        Someone saved a newer version while you were editing. Your draft is untouched.
        {latest ? <> Latest title: “{latest.title}”, saved {new Date(latest.updated_at).toLocaleString()}.
          <div className="ann-row-actions"><button type="button" className="btn secondary" onClick={rebase} data-testid="button-conflict-keep">Keep my draft over theirs</button>
            <button type="button" className="btn ghost" onClick={() => { dropFresh(null); setD({ ...d, version: latest.version, title: latest.title, body: latest.body, image_path: latest.image_path, savedImage: latest.image_path }); setConflict(false); }} data-testid="button-conflict-load">Load their version</button></div></>
          : <> This post may have been deleted. Copy your text before closing.</>}
      </div>}
      {err && <div className="notice error" role="alert" data-testid="error-editor">{err} {busy === '' && valid && <span>Your draft is kept; saving again is safe.</span>}</div>}
      <label className="field"><span>Title <em className="ann-count" aria-live="polite">{d.title.length}/{TITLE_MAX}</em></span>
        <input data-autofocus className="input" maxLength={TITLE_MAX} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} required data-testid="input-announcement-title" /></label>
      <label className="field"><span>Message <em className="ann-count">{d.body.length}/{BODY_MAX}</em></span>
        <textarea className="textarea ann-body-input" maxLength={BODY_MAX} value={d.body} onChange={(e) => setD({ ...d, body: e.target.value })} required data-testid="input-announcement-body" /></label>
      {d.isNew
        ? <div className="ann-release-option">
            <label className="ann-release-check">
              <input type="checkbox" checked={d.is_release_update} disabled={!!busy}
                onChange={(e) => setD({ ...d, is_release_update: e.target.checked })}
                data-testid="checkbox-numbered-release-update" />
              <span><strong>Number as a site update</strong><small>Assigns the next update number and shows it in the website footer.</small></span>
            </label>
          </div>
        : d.update_number !== null
          ? <div className="ann-release-saved" role="status">Published as Update #{d.update_number}. Numbered updates stay in the public history.</div>
          : null}
      <div className="field"><span>Image (optional, PNG, JPEG or WebP, up to 8 MB)</span>
        {d.image_path ? <div className="ann-editor-img">
          {preview ? <img src={preview} alt="Announcement image preview" /> : <div className="loading-shimmer" />}
          <div className="ann-row-actions"><button type="button" className="btn secondary" disabled={!!busy} onClick={() => fileRef.current?.click()} data-testid="button-replace-image"><ImagePlus /> Replace</button>
            <button type="button" className="btn ghost" disabled={!!busy} onClick={removeImage} data-testid="button-remove-image"><Trash2 /> Remove</button></div>
        </div> : <button type="button" className="ann-drop" disabled={!!busy} onClick={() => fileRef.current?.click()} data-testid="button-add-image">
          <ImagePlus size={20} /> {busy === 'upload' ? 'Uploading…' : 'Attach an image'}</button>}
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void pick(e.target.files?.[0])} data-testid="input-announcement-image" />
      </div>
      <div className="ann-row-actions end">
        <button type="button" className="btn ghost" onClick={cancel} disabled={busy === 'save'} data-testid="button-cancel-announcement">Cancel</button>
        <button type="submit" className="btn" disabled={!valid || !!busy || conflict} data-testid="button-save-announcement">
          {busy === 'save' ? 'Publishing…' : d.isNew ? d.is_release_update ? 'Publish numbered update' : 'Publish' : 'Save changes'}
        </button>
      </div>
    </form>
  </Modal>;
}
