import { useCallback, useEffect, useState } from 'react';
import { loadAdminCustomTrophies, reviewCustomTrophy, type CustomTrophyRequest } from '@/lib/trophies-db';

type Notify = (text: string, tone?: 'error' | 'success') => void;

export function AdminCustomTrophyReview({ notify }: { notify: Notify }) {
  const [requests, setRequests] = useState<CustomTrophyRequest[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    setError('');
    try { setRequests(await loadAdminCustomTrophies()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load trophy submissions.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  async function review(request: CustomTrophyRequest, approve: boolean) {
    if (!approve && !notes[request.id]?.trim()) {
      setError('Write a note before returning a trophy for revision.');
      return;
    }
    setBusy(request.id);
    setError('');
    try {
      await reviewCustomTrophy(request.id, approve, notes[request.id] ?? '');
      notify(approve ? 'Trophy approved and delivered.' : 'Trophy returned for revision.', 'success');
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not review this trophy.');
    } finally { setBusy(null); }
  }

  const pending = requests.filter(request => request.status === 'pending');
  return <section className="panel" data-testid="panel-custom-trophy-review">
    <div className="section-head"><h2>Player trophy submissions</h2><button type="button" className="btn secondary" onClick={() => void reload()} disabled={loading} data-testid="button-refresh-custom-trophies">Refresh</button></div>
    <p className="row-sub">Approve public submissions for the main Trophy Machine or keep creator-only designs exclusive. Approved trophies are delivered once.</p>
    {loading && <p role="status">Loading submissions…</p>}
    {error && <div className="notice error" role="alert">{error}</div>}
    {!loading && pending.length === 0 && <p className="row-sub">No trophies are waiting for review.</p>}
    {pending.map(request => <article className="soft-panel" key={request.id} style={{ display: 'grid', gap: 10, marginTop: 10 }} data-testid={`custom-trophy-request-${request.id}`}>
      <strong>{request.name}</strong>
      <span className="row-sub">From {request.username || 'player'} · {request.is_public ? 'Public Trophy Machine entry' : 'Creator-only'} · Submitted {new Date(request.created_at).toLocaleDateString()}</span>
      {request.image_url && <img src={request.image_url} alt={`${request.name} trophy submission`} style={{ width: 'min(100%, 260px)', aspectRatio: '1 / 1', objectFit: 'contain', borderRadius: 12 }} />}
      <label className="field"><span>Revision note (required when returning)</span><textarea className="input" rows={2} maxLength={1000} value={notes[request.id] ?? ''} onChange={event => setNotes(current => ({ ...current, [request.id]: event.target.value }))} /></label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" className="btn" disabled={busy === request.id} onClick={() => void review(request, true)} data-testid={`button-approve-custom-trophy-${request.id}`}>{busy === request.id ? 'Saving…' : 'Approve and deliver'}</button>
        <button type="button" className="btn secondary" disabled={busy === request.id} onClick={() => void review(request, false)} data-testid={`button-return-custom-trophy-${request.id}`}>Return for changes</button>
      </div>
    </article>)}
  </section>;
}
