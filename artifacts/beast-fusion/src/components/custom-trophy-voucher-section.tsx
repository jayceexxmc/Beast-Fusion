import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { playerErrorMessage } from '@/lib/player-message';
import { uploadCustomTrophyArt, validateCustomVoucherArt } from '@/lib/admin-db';
import { rankedCustomArtUrl } from '@/lib/ranked-db';
import { submitCustomTrophyVoucher } from '@/lib/trophies-db';
import type { CustomTrophyVoucher } from '@/lib/store-db';
import './custom-card-voucher-section.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;

function TrophyVoucherForm({ voucher, notify, onRefresh }: { voucher: CustomTrophyVoucher; notify: Notify; onRefresh: () => void }) {
  const [name, setName] = useState(voucher.name ?? '');
  const [isPublic, setIsPublic] = useState(voucher.is_public ?? false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => () => { if (preview.startsWith('blob:')) URL.revokeObjectURL(preview); }, [preview]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) { setError('Enter a name for your trophy.'); return; }
    if (!file && !voucher.image_path) { setError('Choose an image for your trophy.'); return; }
    const fileError = file ? validateCustomVoucherArt(file) : null;
    if (fileError) { setError(fileError.replace('custom-card', 'trophy')); return; }
    setBusy(true);
    setError('');
    try {
      const image_path = file ? await uploadCustomTrophyArt(file) : voucher.image_path!;
      await submitCustomTrophyVoucher({ voucher_id: voucher.id, name: name.trim(), image_path, is_public: isPublic });
      notify('Trophy sent for review.', 'success');
      onRefresh();
    } catch (reason) {
      setError(playerErrorMessage(reason, 'Could not send your trophy for review.'));
    } finally {
      setBusy(false);
    }
  }

  return <form className="custom-voucher-form" onSubmit={(event) => void submit(event)} data-testid={`form-custom-trophy-${voucher.id}`}>
    <p className="row-sub">Create a trophy for review. You can choose to keep it just for yourself or share it in the Trophy Machine after approval.</p>
    {voucher.status === 'rejected' && voucher.admin_note && <div className="notice error" role="status">Please update your trophy: {voucher.admin_note}</div>}
    <label className="field"><span>Trophy name</span><input className="input" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} required data-testid="input-custom-trophy-name" /></label>
    <label className="field"><span>Trophy image {voucher.image_path ? '(optional replacement)' : '(required)'}</span><input className="input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => {
      const next = event.currentTarget.files?.[0] ?? null;
      setFile(next);
      setPreview(next ? URL.createObjectURL(next) : '');
      setError(next ? validateCustomVoucherArt(next)?.replace('custom-card', 'trophy') ?? '' : '');
    }} data-testid="input-custom-trophy-art" /></label>
    <p className="row-sub">PNG, JPEG, WebP, or GIF up to 8 MB. An admin reviews every submission.</p>
    {(preview || voucher.image_path) && <div className="custom-voucher-preview-wrap" style={{ aspectRatio: '1 / 1' }}>
      {preview ? <img className="custom-voucher-art-preview" src={preview} alt="Selected trophy preview" /> : <SavedTrophyArt path={voucher.image_path!} />}
    </div>}
    <label className="field" style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
      <input type="checkbox" checked={isPublic} onChange={(event) => setIsPublic(event.target.checked)} data-testid="checkbox-custom-trophy-public" />
      <span>Share it in the Trophy Machine after approval. If unchecked, only your account can own this trophy.</span>
    </label>
    {error && <div className="notice error" role="alert">{error}</div>}
    <button className="btn" type="submit" disabled={busy} data-testid="button-submit-custom-trophy">{busy ? 'Sending…' : 'Submit for review'}</button>
  </form>;
}

function SavedTrophyArt({ path }: { path: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true;
    void rankedCustomArtUrl(path).then((url) => { if (active) setSrc(url ?? ''); }).catch(() => setSrc(''));
    return () => { active = false; };
  }, [path]);
  return src ? <img className="custom-voucher-art-preview" src={src} alt="Current trophy artwork" /> : <div className="custom-voucher-art-placeholder">Loading artwork…</div>;
}

export function CustomTrophyVoucherSection({ vouchers, notify, onRefresh }: { vouchers: CustomTrophyVoucher[]; notify: Notify; onRefresh: () => void }) {
  const available = vouchers.filter((voucher) => voucher.status === 'available' || voucher.status === 'rejected');
  const history = vouchers.filter((voucher) => voucher.status !== 'available' && voucher.status !== 'rejected');
  return <section className="panel custom-voucher-section" id="custom-trophy-vouchers" data-testid="section-custom-trophy-vouchers">
    <div className="section-head" style={{ marginTop: 0 }}><h2>Custom-trophy vouchers</h2></div>
    <p className="row-sub">Each voucher lets you submit one trophy design for admin review. Public trophies join the main Trophy Machine after approval; exclusive trophies stay with you.</p>
    {available.map((voucher) => <TrophyVoucherForm key={voucher.id} voucher={voucher} notify={notify} onRefresh={onRefresh} />)}
    {history.map((voucher) => <div className="eco-row custom-voucher-history" key={voucher.id}>
      <div className="row-main">
        <div className="row-title">{voucher.name || 'Custom trophy'} · {voucher.status}</div>
        <div className="row-sub">{voucher.is_public ? 'Public Trophy Machine entry' : 'Only you can own this trophy'}{voucher.admin_note ? ` · ${voucher.admin_note}` : ''}</div>
      </div>
    </div>)}
    {!available.length && !history.length && <p className="row-sub">No custom-trophy vouchers are available yet. <Link className="text-link" href="/store#product-custom-trophy-voucher">Get a $2 voucher</Link> to create one.</p>}
  </section>;
}
