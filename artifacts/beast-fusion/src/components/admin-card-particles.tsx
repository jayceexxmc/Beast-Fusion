import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ImagePlus, Pencil, Plus, Save } from 'lucide-react';
import { prepareApng, type PreparedApng } from '@/lib/apng-assets';
import { customParticleCatalog, particleAssetUrl, saveParticleCosmetic, uploadParticleApng, type CustomParticleAsset } from '@/lib/particle-cosmetics-db';
import './admin-card-particles.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;

export function AdminCardParticles({ notify }: { notify: Notify }) {
  const [entries, setEntries] = useState<CustomParticleAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<CustomParticleAsset | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [name, setName] = useState('');
  const [exclusive, setExclusive] = useState(false);
  const [prepared, setPrepared] = useState<PreparedApng | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setEntries(await customParticleCatalog(true));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the particle catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => {
    if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const clearEditor = () => {
    setEditorOpen(false);
    setEditing(null);
    setName('');
    setExclusive(false);
    setPrepared(null);
    setPreviewUrl('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const edit = (entry: CustomParticleAsset) => {
    setEditorOpen(true);
    setEditing(entry);
    setName(entry.name);
    setExclusive(entry.exclusive);
    setPrepared(null);
    setPreviewUrl(particleAssetUrl(entry.image_path));
    if (fileRef.current) fileRef.current.value = '';
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    try {
      const result = await prepareApng(file);
      setPrepared(result);
      setPreviewUrl(URL.createObjectURL(result.file));
    } catch (e) {
      setPrepared(null);
      setPreviewUrl('');
      setError(e instanceof Error ? e.message : 'This file is not a valid APNG.');
    }
  };

  const save = async () => {
    if (busy) return;
    const displayName = name.trim();
    if (displayName.length < 2 || displayName.length > 48) {
      setError('Effect names must be 2 to 48 characters.');
      return;
    }
    if (!prepared && !editing) {
      setError('Choose an animated PNG for the new effect.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const imagePath = prepared ? await uploadParticleApng(prepared) : editing!.image_path;
      const effectKey = editing?.key ?? `custom-particle-${crypto.randomUUID()}`;
      await saveParticleCosmetic({
        key: effectKey,
        display_name: displayName,
        image_path: imagePath,
        particle_duration_ms: prepared?.durationMs ?? editing!.particle_duration_ms,
        exclusive,
      });
      await load();
      clearEditor();
      notify(editing ? 'Particle effect updated.' : 'Particle effect added to the catalog.', 'success');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the particle effect.');
    } finally {
      setBusy(false);
    }
  };

  return <main className="page-wrap admin-card-particles" data-testid="admin-card-particles">
    <header className="page-heading">
      <div>
        <div className="eyebrow">Admin · card cosmetics</div>
        <h1>Particle effects</h1>
        <p className="subhead">Upload APNG effects that play once over a card when it is revealed. Each animation must be 8 MB or smaller and finish within 8 seconds.</p>
      </div>
      <button className="btn" type="button" onClick={() => { clearEditor(); setEditorOpen(true); setError(''); }} data-testid="button-new-particle-effect"><Plus size={16} /> New effect</button>
    </header>

    {error && <div className="notice error" role="alert">{error}</div>}
    {editorOpen ? <section className="acp-editor" aria-label="Particle effect editor">
      <div className="acp-editor-heading">
        <div><div className="eyebrow">{editing ? 'Edit catalog entry' : 'New catalog entry'}</div><h2>{editing ? editing.name : 'Create particle effect'}</h2></div>
        <button className="btn secondary" type="button" onClick={clearEditor} aria-label="Back to particle catalog"><ArrowLeft size={15} />Back</button>
      </div>
      <div className="acp-editor-grid">
        <div className="acp-preview">
          {previewUrl ? <img src={previewUrl} alt="Particle effect preview" /> : <div className="acp-preview-empty"><ImagePlus size={30} /><span>Choose an APNG to preview</span></div>}
        </div>
        <div className="acp-fields">
          <label className="field"><span>Effect name</span><input maxLength={48} value={name} onChange={(event) => setName(event.target.value)} placeholder="Aurora burst" data-testid="input-particle-effect-name" /></label>
          <label className="field"><span>Animated PNG</span>
            <input ref={fileRef} type="file" accept=".apng,image/apng" onChange={(event) => { void onFile(event.target.files?.[0]); }} data-testid="input-particle-effect-file" />
          </label>
          {prepared && <p className="acp-file-info">{prepared.frames} frames · {(prepared.durationMs / 1000).toFixed(1)} seconds · plays once</p>}
          {editing && !prepared && <p className="acp-file-info">Current animation · {(editing.particle_duration_ms / 1000).toFixed(1)} seconds · choose a new file to replace it</p>}
          <label className="acp-check"><input type="checkbox" checked={exclusive} onChange={(event) => setExclusive(event.target.checked)} /> Keep out of random cosmetic rewards</label>
          <div className="acp-actions">
            <button className="btn ghost" type="button" onClick={clearEditor} disabled={busy}>Cancel</button>
            <button className="btn" type="button" onClick={() => void save()} disabled={busy} data-testid="button-save-particle-effect"><Save size={15} /> {busy ? 'Saving…' : 'Save effect'}</button>
          </div>
        </div>
      </div>
    </section> : null}

    <section className="acp-list" aria-label="Custom particle effects">
      <div className="acp-list-heading"><h2>Custom effects</h2><span>{entries.length} total</span></div>
      {loading ? <p className="eyebrow">Loading catalog…</p> : entries.length === 0
        ? <p className="acp-empty">No custom particle effects yet.</p>
        : entries.map((entry) => <article className="acp-entry" key={entry.key}>
          <div className="acp-entry-art"><img src={particleAssetUrl(entry.image_path)} alt="" /></div>
          <div className="acp-entry-copy"><strong>{entry.name}</strong><span>{(entry.particle_duration_ms / 1000).toFixed(1)} seconds · {entry.exclusive ? 'excluded from random rewards' : 'eligible for random rewards'}</span></div>
          <button className="btn ghost" type="button" onClick={() => edit(entry)} data-testid={`button-edit-particle-${entry.key}`}><Pencil size={15} /> Edit</button>
        </article>)}
    </section>
  </main>;
}
