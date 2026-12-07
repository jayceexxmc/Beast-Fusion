import { useCallback, useEffect, useRef, useState } from 'react';
import {
  arenaMusicUrl,
  loadArenaMusicLibrary,
  loadHomeMusic,
  loadRaidMusic,
  registerArenaMusic,
  removeArenaMusic,
  saveHomeMusic,
  saveRaidMusic,
  selectArenaMusic,
  uploadMusicFile,
  type ArenaMusic,
  type ArenaMusicTrack,
  type MusicTarget,
} from '@/lib/arena-music';
import { claimModeMusic } from '@/lib/music-state';
import './admin-arena-music.css';

export function AdminArenaMusic({ target = 'arena' }: { target?: MusicTarget }) {
  return target === 'arena' ? <AdminArenaPlaylist /> : <SingleMusicSetting target={target} />;
}

function AdminArenaPlaylist() {
  const [tracks, setTracks] = useState<ArenaMusicTrack[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [stagedPath, setStagedPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const releasePreview = useRef<(() => void) | null>(null);
  const active = tracks.find(track => track.active) ?? null;
  const reload = useCallback(async () => {
    const next = await loadArenaMusicLibrary();
    setTracks(next);
    return next;
  }, []);

  useEffect(() => {
    let mounted = true;
    void loadArenaMusicLibrary().then(value => { if (mounted) setTracks(value); })
      .catch(e => { if (mounted) setError(e instanceof Error ? e.message : 'Arena music settings unavailable.'); });
    return () => { mounted = false; releasePreview.current?.(); };
  }, []);

  async function addTrack() {
    if (!file || tracks.length >= 4) return;
    setBusy(true); setError(''); setNotice('');
    try {
      let path = stagedPath;
      if (!path) {
        path = await uploadMusicFile(file);
        setStagedPath(path);
      }
      await registerArenaMusic(path, file.name);
      const nextTracks = await reload();
      setStagedPath(''); setFile(null);
      if (fileInput.current) fileInput.current.value = '';
      setNotice(nextTracks.some(track => track.path === path && track.active)
        ? 'Track added and selected for new battles.'
        : 'Track added. Choose it below to use it in new battles.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Track could not be added.');
    } finally {
      setBusy(false);
    }
  }

  async function chooseTrack(id: string | null) {
    setBusy(true); setError(''); setNotice(''); setPreviewUrl('');
    try {
      await selectArenaMusic(id);
      await reload();
      setNotice(id ? 'Active track saved. New battles will use it.' : 'Built-in Arena music restored.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The active track could not be changed.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteTrack(track: ArenaMusicTrack) {
    if (!window.confirm(`Remove “${track.name}” from the Arena music list? The uploaded file will be kept in storage.`)) return;
    setBusy(true); setError(''); setNotice(''); setPreviewUrl('');
    try {
      await removeArenaMusic(track.id);
      await reload();
      setNotice(track.active ? 'Track removed. Built-in Arena music is active.' : 'Track removed from the list.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Track could not be removed.');
    } finally {
      setBusy(false);
    }
  }

  async function previewTrack(track: ArenaMusicTrack) {
    setError('');
    try {
      setPreviewUrl(await arenaMusicUrl(track.path));
    } catch {
      setError('Could not load that MP3 for preview.');
    }
  }

  return <section className="panel admin-arena-playlist" data-testid="admin-arena-music" style={{ marginBlock: 18 }}>
    <h2>Arena music</h2>
    <p className="row-sub">Add up to four looping MP3s, then choose which one plays in new Battle Arena matches. Up to 20 MB each. Only upload music you have permission to use. Players can mute music separately from sound effects.</p>
    <p>Current: <strong>{active?.name || 'Built-in battle music'}</strong></p>
    <p className="arena-playlist-count">{tracks.length} of 4 tracks</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice success" role="status">{notice}</p>}

    <div className="arena-music-track-list">
      {tracks.map(track => <article className={`arena-music-track${track.active ? ' is-active' : ''}`} key={track.id}>
        <div className="arena-music-track-info">
          <strong>{track.name}</strong>
          <span>{track.active ? 'Currently selected for new battles' : 'Available track'}</span>
        </div>
        <div className="arena-music-track-actions">
          {!track.active && <button type="button" className="btn" disabled={busy} onClick={() => void chooseTrack(track.id)}>Use this track</button>}
          <button type="button" className="btn secondary" disabled={busy} onClick={() => void previewTrack(track)}>Preview</button>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => void deleteTrack(track)}>Remove</button>
        </div>
      </article>)}
    </div>

    {active && <button type="button" className="btn secondary" disabled={busy} onClick={() => void chooseTrack(null)}>Use built-in Arena music</button>}
    <label className="field arena-music-upload"><span>Add another MP3</span>
      <input ref={fileInput} type="file" accept=".mp3,audio/mpeg" disabled={busy || tracks.length >= 4} onChange={e => {
        const next = e.target.files?.[0] || null;
        setFile(next); setStagedPath(''); setError('');
      }} />
    </label>
    <div className="arena-music-track-actions">
      <button type="button" className="btn" data-testid="button-add-arena-track" disabled={busy || !file || tracks.length >= 4} onClick={() => void addTrack()}>
        {busy ? 'Saving…' : 'Add track'}
      </button>
      {file && <span className="arena-selected-file">{file.name}</span>}
    </div>
    {previewUrl && <audio controls src={previewUrl} onPlay={() => {
      releasePreview.current?.();
      releasePreview.current = claimModeMusic();
    }} onPause={() => { releasePreview.current?.(); releasePreview.current = null; }}
      onEnded={() => { releasePreview.current?.(); releasePreview.current = null; }}
      style={{ width: '100%', marginTop: 12 }} />}
  </section>;
}

function SingleMusicSetting({ target }: { target: Exclude<MusicTarget, 'arena'> }) {
  const home = target === 'home';
  const loadMusic = home ? loadHomeMusic : loadRaidMusic;
  const saveMusic = home ? saveHomeMusic : saveRaidMusic;
  const label = home ? 'Home & site music' : 'Raid music';
  const builtIn = home ? 'Built-in browsing music' : 'No raid soundtrack selected';
  const [track, setTrack] = useState<ArenaMusic>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [notice, setNotice] = useState(''), [url, setUrl] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const releasePreview = useRef<(() => void) | null>(null);
  const stopPreview = () => { releasePreview.current?.(); releasePreview.current = null; };
  useEffect(() => stopPreview, [url]);
  useEffect(() => {
    let mounted = true;
    void loadMusic().then(value => { if (mounted) setTrack(value); })
      .catch(e => { if (mounted) setError(e instanceof Error ? e.message : 'Music settings unavailable.'); });
    return () => { mounted = false; };
  }, [loadMusic]);

  async function save(clear = false) {
    if (!clear && !file) return;
    setBusy(true); setError(''); setNotice(''); setUrl('');
    try {
      await saveMusic(clear ? null : file);
      setTrack(await loadMusic()); setFile(null);
      if (input.current) input.current.value = '';
      setNotice(clear ? home ? 'Built-in browsing music restored.' : 'Raid soundtrack removed.' :
        home ? 'Soundtrack saved. Players pick it up within five minutes or when they return to the tab.' :
          'Soundtrack saved. New raid visits use this MP3.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Music could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function preview() {
    if (!track) return;
    setError('');
    try { setUrl(await arenaMusicUrl(track.path)); }
    catch { setError('Could not load the current soundtrack.'); }
  }

  return <section className="panel" data-testid={`admin-${target}-music`} style={{ marginBlock: 18 }}>
    <h2>{label}</h2>
    <p className="row-sub">{home
      ? 'Upload a looping MP3 that continues from Home through the site. It pauses for modes with their own soundtrack and resumes afterward.'
      : 'Upload a looping MP3 shared by Weekly Global Boss and Room Raids. It continues between raid pages and pauses browsing music. Removing it leaves raids without background music.'}
      {' '}Up to 20 MB. Only upload music you have permission to use. Music is on by default; browsers may require a first tap. Players can mute it separately from sound effects.</p>
    <p>Current: <strong>{track?.name || builtIn}</strong></p>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice success" role="status">{notice}</p>}
    <label className="field"><span>New soundtrack (MP3)</span><input ref={input} type="file" accept=".mp3,audio/mpeg" disabled={busy} onChange={e => setFile(e.target.files?.[0] || null)} /></label>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
      <button type="button" className="btn" disabled={busy || !file} onClick={() => void save()}>{busy ? 'Saving…' : home ? 'Save site soundtrack' : 'Save raid soundtrack'}</button>
      {track && <>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => void preview()}>Preview current MP3</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => void save(true)}>{home ? 'Use built-in music' : 'Remove raid soundtrack'}</button>
      </>}
    </div>
    {url && <audio controls src={url} onPlay={() => { stopPreview(); releasePreview.current = claimModeMusic(); }}
      onPause={stopPreview} onEnded={stopPreview} style={{ width: '100%', marginTop: 12 }} />}
  </section>;
}
