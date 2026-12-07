import { useEffect, useRef, useState } from 'react';
import { Music2 } from 'lucide-react';
import { activateBossRaidMusic, loadBossRaidMusic, uploadMusicFile, type BossRaidMusic, type RaidMusicScope } from '@/lib/arena-music';

export function AdminRaidBossMusic({ kind, id }: RaidMusicScope) {
  const [open, setOpen] = useState(false);
  const [track, setTrack] = useState<BossRaidMusic>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const staged = useRef<{ file: File; path: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const refresh = async () => {
    setBusy(true); setError('');
    try { const value = await loadBossRaidMusic({ kind, id }); if (alive.current) { setTrack(value); setLoaded(true); } }
    catch (cause) { if (alive.current) setError((cause as Error).message); }
    finally { if (alive.current) setBusy(false); }
  };
  useEffect(() => { if (open && !loaded) void refresh(); }, [open, kind, id]); // lazy: no request per collapsed boss
  const save = async (clear: boolean) => {
    if (!clear && !file) return;
    setBusy(true); setError(''); setMessage('');
    try {
      let path: string | null = null;
      if (!clear && file) {
        if (staged.current?.file === file) path = staged.current.path;
        else { path = await uploadMusicFile(file); staged.current = { file, path }; }
      }
      // Retain the uploaded object on uncertain outcomes; retry uses the same path.
      await activateBossRaidMusic({ kind, id }, path, clear ? null : file!.name.slice(0, 80));
      const current = await loadBossRaidMusic({ kind, id });
      if (!alive.current) return;
      setTrack(current); setFile(null); staged.current = null;
      setMessage(clear ? 'This boss now uses the shared raid soundtrack.' : 'Boss soundtrack saved.');
    } catch (cause) { if (alive.current) setError((cause as Error).message); }
    finally { if (alive.current) setBusy(false); }
  };
  return <div style={{ gridColumn: '1 / -1', minWidth: 0 }} data-testid={`boss-music-${kind}-${id}`}>
    <button type="button" className="btn secondary" aria-expanded={open} onClick={() => setOpen(!open)} data-testid={`button-boss-music-${id}`}><Music2 size={15} />Boss soundtrack</button>
    {open && <div className="soft-panel" style={{ marginTop: 10 }}>
      <p className="row-sub">Optional music for this boss only. Rooms created from the same boss share its track. Without a custom track, the shared raid music plays.</p>
      {loaded && <p data-testid={`text-boss-music-${id}`}>{track?.custom ? `Custom track: ${track.name}` : `Shared soundtrack${track ? `: ${track.name}` : ' (none selected)'}`}</p>}
      <label className="field"><span>Upload boss MP3 (up to 20 MB)</span><input type="file" accept=".mp3,audio/mpeg,audio/mp3" disabled={busy || !loaded}
        onChange={event => { setFile(event.target.files?.[0] ?? null); event.target.value = ''; setError(''); setMessage(''); }}
        data-testid={`input-boss-music-${id}`} /></label>
      {preview && <audio controls src={preview} preload="none" aria-label="Preview selected boss soundtrack" style={{ width: '100%', maxWidth: 360 }} />}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        <button type="button" className="btn" disabled={busy || !loaded || !file} onClick={() => void save(false)} data-testid={`button-save-boss-music-${id}`}>{busy ? 'Saving…' : 'Save boss soundtrack'}</button>
        {track?.custom && <button type="button" className="btn secondary" disabled={busy} onClick={() => void save(true)} data-testid={`button-clear-boss-music-${id}`}>Use shared raid music</button>}
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void refresh()}>Refresh</button>
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </div>}
  </div>;
}
