import { useCallback, useEffect, useState } from 'react';
import { Check, Clock3, RefreshCw, Sparkles, Upload, X } from 'lucide-react';
import { uploadSharedArt } from '@/lib/admin-db';
import {
  completeAdminTrophyWarsEvolutionRemake,
  loadAdminTrophyWarsEvolutionRemakes,
  reviewAdminTrophyWarsEvolutionRemake,
  type AdminTrophyWarsEvolutionRemake,
} from '@/lib/trophy-wars-db';
import './admin-trophy-evolution-remakes.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;

const REASON_LABELS: Record<AdminTrophyWarsEvolutionRemake['reason'], string> = {
  prompt_mismatch: 'The art did not match the prompt',
  visible_art_issues: 'The art has visible errors',
  different_design: 'The player would like a different design',
};

export function AdminTrophyEvolutionRemakes({ notify }: { notify: Notify }) {
  const [requests, setRequests] = useState<AdminTrophyWarsEvolutionRemake[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});

  const reload = useCallback(async () => {
    setError('');
    try {
      setRequests(await loadAdminTrophyWarsEvolutionRemakes());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load remake requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const updateRequest = async (
    request: AdminTrophyWarsEvolutionRemake,
    action: 'start' | 'decline',
  ) => {
    const note = notes[request.id]?.trim() ?? '';
    if (action === 'decline' && note.length < 3) {
      setError('Add a short note before declining a remake request.');
      return;
    }
    setBusyId(request.id);
    setError('');
    try {
      await reviewAdminTrophyWarsEvolutionRemake(request.id, action, note);
      notify(action === 'start' ? 'Remake marked in progress.' : 'Remake request declined.', 'success');
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update this remake request.');
    } finally {
      setBusyId('');
    }
  };

  const finishRemake = async (
    request: AdminTrophyWarsEvolutionRemake,
    file: File | undefined,
  ) => {
    if (!file) return;
    setBusyId(request.id);
    setError('');
    try {
      const imagePath = await uploadSharedArt(file);
      await completeAdminTrophyWarsEvolutionRemake(request.id, imagePath, notes[request.id]);
      notify(`Replacement art saved for ${request.trophy_name}.`, 'success');
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the replacement art.');
    } finally {
      setBusyId('');
    }
  };

  return <section className="admin-evolution-remakes" aria-labelledby="admin-evolution-remakes-title"
    data-testid="admin-trophy-evolution-remakes">
    <div className="admin-evolution-remakes-heading">
      <div>
        <div className="eyebrow">Trophy Wars</div>
        <h2 id="admin-evolution-remakes-title">Evolution remake requests</h2>
        <p>Review player feedback and upload replacement art for the shared public trophy.</p>
      </div>
      <button type="button" className="admin-tw-remake-button" onClick={() => void reload()} disabled={loading || Boolean(busyId)}>
        <RefreshCw size={15} /> Refresh
      </button>
    </div>
    <p className="admin-evolution-remakes-warning">
      Saving replacement art updates the public trophy for every player who owns it.
    </p>
    {error && <p className="admin-tw-remake-error" role="alert">{error}</p>}
    {loading && <p>Loading remake requests…</p>}
    {!loading && !requests.length && <p className="admin-evolution-remakes-empty">No open trophy remake requests.</p>}
    <div className="admin-evolution-remakes-list">
      {requests.map((request) => <article className="admin-evolution-remake-card" key={request.id}>
        <div className="admin-evolution-remake-main">
          {request.trophy_image_url
            ? <img src={request.trophy_image_url} alt="" />
            : <div className="admin-evolution-remake-art-empty"><Sparkles size={18} /></div>}
          <div>
            <h3>{request.trophy_name}</h3>
            <p>Requested by {request.username || 'a player'} · evolved from {request.source_trophy_name}</p>
            <p><strong>Reason:</strong> {REASON_LABELS[request.reason]}</p>
            <p><strong>Original art prompt:</strong> {request.custom_prompt}</p>
            <span className={`admin-evolution-remake-status admin-evolution-remake-status-${request.status}`}>
              <Clock3 size={13} />{request.status === 'pending' ? 'Pending review' : 'In progress'}
            </span>
          </div>
        </div>
        <label className="admin-evolution-remake-note">
          <span>Admin note</span>
          <textarea value={notes[request.id] ?? request.admin_note ?? ''} maxLength={1000} rows={2}
            onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))}
            disabled={busyId === request.id} placeholder="Optional progress update or completion note" />
        </label>
        <div className="admin-evolution-remake-actions">
          {request.status === 'pending' && <button type="button" className="admin-tw-remake-button"
            onClick={() => void updateRequest(request, 'start')} disabled={Boolean(busyId)}>
            <Clock3 size={15} />Mark in progress
          </button>}
          <label className={`admin-tw-remake-button admin-tw-remake-button-primary admin-evolution-remake-upload ${busyId === request.id ? 'is-busy' : ''}`}>
            <Upload size={15} />{busyId === request.id ? 'Saving…' : 'Upload replacement art & complete'}
            <input type="file" accept="image/png,image/jpeg,image/webp" disabled={Boolean(busyId)}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                void finishRemake(request, file);
              }} />
          </label>
          <button type="button" className="admin-tw-remake-button admin-tw-remake-button-danger" onClick={() => void updateRequest(request, 'decline')}
            disabled={Boolean(busyId)}>
            <X size={15} />Decline
          </button>
        </div>
        {request.status === 'in_progress' && <p className="admin-evolution-remake-in-progress">
          <Check size={14} />The player can see that an admin is working on this request.
        </p>}
      </article>)}
    </div>
  </section>;
}
