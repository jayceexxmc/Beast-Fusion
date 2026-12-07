import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowLeft, ImagePlus, LoaderCircle, Plus, Save } from 'lucide-react';
import type { TrophyMachine } from './trophies-ui';
import { loadAdminTrophyMachines, saveAdminTrophyMachine } from '@/lib/trophies-db';

type Notify = (text: string, tone?: 'error' | 'success') => void;

export function AdminTrophyMachines({ notify, onUpload, onMachinesChanged }: {
  notify: Notify; onUpload: (file: File) => Promise<string>; onMachinesChanged?: () => void;
}) {
  const [machines, setMachines] = useState<TrophyMachine[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<TrophyMachine | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [rollCost, setRollCost] = useState('2000');
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [active, setActive] = useState(true);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    setError('');
    try { setMachines(await loadAdminTrophyMachines()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load Trophy Machines.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview); }, [imagePreview]);

  const begin = (machine?: TrophyMachine) => {
    setEditing(machine ?? null);
    setCreating(!machine);
    setName(machine?.name ?? '');
    setRollCost(String(machine?.roll_cost ?? 2000));
    setImagePath(machine?.image_path ?? null);
    setImagePreview('');
    setActive(machine?.active ?? true);
    setError('');
  };
  const close = () => {
    if (saving || uploading) return;
    setEditing(null);
    setCreating(false);
    setImagePreview('');
    setError('');
  };
  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Choose an image file.'); return; }
    setImagePreview(URL.createObjectURL(file));
    setUploading(true);
    setError('');
    try { setImagePath(await onUpload(file)); }
    catch (reason) {
      setImagePreview('');
      setError(reason instanceof Error ? reason.message : 'Image upload failed.');
    }
    finally { setUploading(false); }
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const cost = Number(rollCost);
    if (!name.trim()) { setError('Enter a name for this machine.'); return; }
    if (!Number.isSafeInteger(cost) || cost < 1 || cost > 2_147_483_647) {
      setError('Enter a whole-number price greater than zero.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await saveAdminTrophyMachine({
        id: editing?.id ?? null,
        name: name.trim(),
        roll_cost: cost,
        image_path: imagePath,
        active,
      });
      notify(creating ? 'Trophy Machine created.' : 'Trophy Machine updated.', 'success');
      await reload();
      onMachinesChanged?.();
      setEditing(null);
      setCreating(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Trophy Machine could not be saved.');
    } finally { setSaving(false); }
  };

  return <section className="trophy-admin panel trophy-machine-admin" aria-labelledby="trophy-machines-admin-title" data-testid="panel-admin-trophy-machines">
    <div className="trophy-section-head">
      <div><span className="trophy-kicker">SHOP SETTINGS</span><h2 id="trophy-machines-admin-title">Trophy Machines</h2>
        <p>Create machines, set each roll price and upload its artwork. Each machine has its own trophy catalog.</p></div>
      <button type="button" className="btn" onClick={() => begin()} data-testid="button-admin-add-trophy-machine"><Plus size={15} />Add machine</button>
    </div>
    {(creating || editing) && <form className="trophy-admin-form trophy-machine-admin-form" onSubmit={save} aria-label={editing ? `Edit ${editing.name}` : 'Add Trophy Machine'} data-testid="form-admin-trophy-machine">
      <div className="trophy-form-head"><div><span className="trophy-kicker">{editing ? 'EDIT MACHINE' : 'NEW MACHINE'}</span><h3>{editing ? `Edit ${editing.name}` : 'Create a Trophy Machine'}</h3></div>
        <button type="button" className="btn secondary" onClick={close} disabled={saving || uploading} aria-label="Back to trophy machines" data-testid="button-close-trophy-machine-editor"><ArrowLeft size={15} />Back</button></div>
      <label className="field"><span>Machine name</span><input className="input" value={name} maxLength={80} onChange={event => setName(event.target.value)} required data-testid="input-trophy-machine-name" /></label>
      <label className="field"><span>Coins per roll while active</span><input className="input" type="number" min={1} max={2147483647} step={1} inputMode="numeric"
        value={rollCost} onChange={event => setRollCost(event.target.value)} required data-testid="input-trophy-machine-cost" /></label>
      <div className="trophy-upload-field"><span className="trophy-field-label">Machine artwork</span><div className="trophy-upload-preview">
        {(imagePreview || editing?.image_url) ? <img src={imagePreview || editing?.image_url} alt={`${name || 'Trophy Machine'} preview`} /> : <ImagePlus size={25} aria-hidden="true" />}
        <div><strong>{imagePath ? 'Image ready' : 'Use default machine artwork'}</strong><small>Upload a still PNG, JPG or WebP; clear art works best.</small></div>
        <button type="button" className="btn secondary" disabled={saving || uploading} onClick={() => fileRef.current?.click()} data-testid="button-upload-trophy-machine-image">
          {uploading ? <><LoaderCircle size={14} className="trophy-spin" />Uploading…</> : <><ImagePlus size={14} />{imagePath ? 'Replace' : 'Upload'}</>}
        </button>
      </div><input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => void upload(event)} data-testid="input-trophy-machine-image" /></div>
      <label className="trophy-active-toggle"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} data-testid="checkbox-trophy-machine-active" />
        <span><strong>Available in the Shop</strong><small>When turned off, players can still roll for 50 gems or 100 medals.</small></span></label>
      {error && <div className="notice error" role="alert" data-testid="error-trophy-machine-admin">{error}</div>}
      <div className="trophy-form-actions"><button type="button" className="btn secondary" disabled={saving || uploading} onClick={close} data-testid="button-cancel-trophy-machine">Cancel</button>
        <button type="submit" className="btn" disabled={saving || uploading} data-testid="button-save-trophy-machine">{saving ? 'Saving…' : <><Save size={15} />Save machine</>}</button></div>
    </form>}
    {error && !creating && !editing && <div className="notice error" role="alert" data-testid="error-trophy-machine-list">{error}<button type="button" className="btn secondary" onClick={() => void reload()}>Retry</button></div>}
    {loading ? <div className="trophy-admin-list" aria-label="Loading machines" data-testid="loading-trophy-machines">{[0,1].map(index => <div className="trophy-admin-skeleton" key={index} />)}</div>
      : machines.length ? <div className="trophy-admin-list" data-testid="list-admin-trophy-machines">{machines.map(machine =>
        <article className="trophy-admin-row" key={machine.id} data-testid={`row-trophy-machine-${machine.id}`}>
          {machine.image_url ? <img className="trophy-machine-admin-art" src={machine.image_url} alt="" /> : <div className="trophy-machine-admin-art placeholder"><ImagePlus size={22} /></div>}
          <div className="trophy-admin-copy"><strong>{machine.name}</strong><span>{machine.active
            ? `${machine.roll_cost.toLocaleString()} coins per roll · Available in Shop`
            : 'Retired · 50 gems or 100 medals per roll'}</span></div>
          <span className={`trophy-status ${machine.active ? 'active' : ''}`}>{machine.active ? 'Active' : 'Retired'}</span>
          <button type="button" className="btn secondary trophy-admin-edit" onClick={() => begin(machine)} data-testid={`button-edit-trophy-machine-${machine.id}`}>Edit</button>
        </article>)}</div>
      : <div className="trophy-empty"><span className="trophy-empty-mark"><ImagePlus size={22} /></span><strong>No Trophy Machines yet.</strong><p>Create a machine to make one available in the Shop.</p></div>}
  </section>;
}
