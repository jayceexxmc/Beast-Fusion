import { useCallback, useEffect, useRef, useState } from 'react';
import { arenaMusicUrl, loadArenaMusicLibrary, uploadMusicFile, type ArenaMusicTrack } from '@/lib/arena-music';
import { claimModeMusic } from '@/lib/music-state';
import { TROPHY_WARS_REALMS, type TrophyWarsRealm } from '@/lib/trophy-wars-maps';
import { loadTrophyWarsRealmMusicAdmin, setTrophyWarsRealmMusic, type TrophyWarsRealmMusic } from '@/lib/trophy-wars-music';

export function AdminTrophyWarsMusic() {
  const [settings, setSettings] = useState<TrophyWarsRealmMusic[]>([]);
  const [library, setLibrary] = useState<ArenaMusicTrack[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Partial<Record<TrophyWarsRealm, string>>>({});
  const [files, setFiles] = useState<Partial<Record<TrophyWarsRealm, File>>>({});
  const [stagedPaths, setStagedPaths] = useState<Partial<Record<TrophyWarsRealm, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<{ name: string; url: string } | null>(null);
  const previewRelease = useRef<(() => void) | null>(null);
  const inputs = useRef<Partial<Record<TrophyWarsRealm, HTMLInputElement | null>>>({});

  const reload = useCallback(async () => {
    const [nextSettings, nextLibrary] = await Promise.all([
      loadTrophyWarsRealmMusicAdmin(),
      loadArenaMusicLibrary(),
    ]);
    setSettings(nextSettings);
    setLibrary(nextLibrary);
    setSelectedPaths(Object.fromEntries(nextSettings.map((entry) => [entry.realm, entry.path])));
  }, []);

  useEffect(() => {
    void reload().catch((cause) => setError(cause instanceof Error ? cause.message : 'Trophy Wars music settings are unavailable.'));
    return () => {
      previewRelease.current?.();
      previewRelease.current = null;
    };
  }, [reload]);

  async function assignLibraryTrack(realm: TrophyWarsRealm) {
    const path = selectedPaths[realm];
    if (!path) return;
    const track = library.find((entry) => entry.path === path);
    const current = settings.find((entry) => entry.realm === realm);
    const name = track?.name ?? (current?.path === path ? current.name : '');
    if (!name) {
      setError('Choose an available MP3 track first.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      await setTrophyWarsRealmMusic(realm, path, name);
      await reload();
      setNotice(`${name} selected for the ${TROPHY_WARS_REALMS.find((entry) => entry.id === realm)?.name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The realm soundtrack could not be selected.');
    } finally {
      setBusy(false);
    }
  }

  async function uploadAndAssign(realm: TrophyWarsRealm) {
    const file = files[realm];
    if (!file) return;
    setBusy(true); setError(''); setNotice('');
    try {
      let path = stagedPaths[realm];
      if (!path) {
        path = await uploadMusicFile(file);
        setStagedPaths((current) => ({ ...current, [realm]: path }));
      }
      await setTrophyWarsRealmMusic(realm, path, file.name);
      await reload();
      setFiles((current) => ({ ...current, [realm]: undefined }));
      setStagedPaths((current) => ({ ...current, [realm]: undefined }));
      if (inputs.current[realm]) inputs.current[realm]!.value = '';
      setNotice(`${file.name} assigned to the ${TROPHY_WARS_REALMS.find((entry) => entry.id === realm)?.name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The soundtrack could not be uploaded.');
    } finally {
      setBusy(false);
    }
  }

  async function clearRealm(realm: TrophyWarsRealm) {
    setBusy(true); setError(''); setNotice('');
    try {
      await setTrophyWarsRealmMusic(realm, null, null);
      await reload();
      setNotice(`The ${TROPHY_WARS_REALMS.find((entry) => entry.id === realm)?.name} will use no custom soundtrack.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The realm soundtrack could not be cleared.');
    } finally {
      setBusy(false);
    }
  }

  async function previewCurrent(track: TrophyWarsRealmMusic) {
    setError('');
    try {
      const url = await arenaMusicUrl(track.path);
      previewRelease.current?.();
      previewRelease.current = null;
      setPreview({ name: track.name, url });
    } catch {
      setError('Could not load the selected MP3 for preview.');
    }
  }

  return <section className="panel" data-testid="admin-trophy-wars-music" style={{ marginBlock: 18 }}>
    <h2>Trophy Wars realm music</h2>
    <p className="row-sub">Choose one looping MP3 for each realm. All current maps use the Forest Realm; you can set up music for the future realms now. Select a track from the Arena music library or upload a separate MP3. Files can be up to 20 MB.</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice success" role="status">{notice}</p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))', gap: 12 }}>
      {TROPHY_WARS_REALMS.map((realm) => {
        const current = settings.find((entry) => entry.realm === realm.id);
        const value = selectedPaths[realm.id] ?? current?.path ?? '';
        const currentMissingFromLibrary = current && !library.some((track) => track.path === current.path);
        return <article key={realm.id} className="panel" data-testid={`trophy-wars-music-${realm.id}`} style={{ margin: 0 }}>
          <h3>{realm.name}</h3>
          <p>Current: <strong>{current?.name ?? 'No custom soundtrack'}</strong></p>
          <label className="field">
            <span>Choose from the shared Arena music library</span>
            <select value={value} disabled={busy} onChange={(event) => setSelectedPaths((previous) => ({ ...previous, [realm.id]: event.target.value }))}>
              <option value="">Select a library track</option>
              {currentMissingFromLibrary && <option value={current.path}>{current.name} · currently assigned</option>}
              {library.map((track) => <option key={track.id} value={track.path}>{track.name}</option>)}
            </select>
          </label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            <button type="button" className="btn" disabled={busy || !value || value === current?.path} onClick={() => void assignLibraryTrack(realm.id)}>Use selected track</button>
            {current && <button type="button" className="btn secondary" disabled={busy} onClick={() => void previewCurrent(current)}>Preview current</button>}
            {current && <button type="button" className="btn secondary" disabled={busy} onClick={() => void clearRealm(realm.id)}>Clear</button>}
          </div>
          <label className="field" style={{ marginTop: 12 }}>
            <span>Upload and assign an MP3</span>
            <input ref={(element) => { inputs.current[realm.id] = element; }} type="file" accept=".mp3,audio/mpeg" disabled={busy}
              onChange={(event) => {
                setFiles((previous) => ({ ...previous, [realm.id]: event.target.files?.[0] }));
                setStagedPaths((previous) => ({ ...previous, [realm.id]: undefined }));
                setError('');
              }} />
          </label>
          {files[realm.id] && <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="btn" disabled={busy} onClick={() => void uploadAndAssign(realm.id)}>
              {busy ? 'Saving…' : stagedPaths[realm.id] ? 'Retry assignment' : 'Upload and assign'}
            </button>
            <span className="row-sub">{files[realm.id]?.name}</span>
          </div>}
        </article>;
      })}
    </div>
    {preview && <audio controls src={preview.url} onPlay={() => {
      previewRelease.current?.();
      previewRelease.current = claimModeMusic();
    }} onPause={() => { previewRelease.current?.(); previewRelease.current = null; }}
      onEnded={() => { previewRelease.current?.(); previewRelease.current = null; }}
      style={{ width: '100%', marginTop: 12 }} aria-label={`Preview ${preview.name}`} />}
  </section>;
}
