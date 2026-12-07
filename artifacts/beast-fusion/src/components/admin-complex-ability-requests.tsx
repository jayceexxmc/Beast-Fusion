import { useCallback, useEffect, useState } from 'react';
import { Check, MessageSquareMore, RefreshCw, Shield, X } from 'lucide-react';
import { playerErrorMessage } from '@/lib/player-message';
import {
  loadAdminComplexAbilityRequests,
  reviewComplexAbilityRequest,
  type CustomAbilityRequest,
} from '@/lib/custom-card-abilities-db';

type Notify = (text: string, tone?: 'error' | 'success') => void;
type Decision = 'approved' | 'changes_requested' | 'declined';

export function AdminComplexAbilityRequests({ notify }: { notify: Notify }) {
  const [requests, setRequests] = useState<CustomAbilityRequest[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const pendingRequests = requests.filter((request) => request.status === 'pending');
  const implementationQueue = requests.filter((request) => request.status === 'approved');

  const load = useCallback(async () => {
    setError('');
    try {
      setRequests(await loadAdminComplexAbilityRequests());
    } catch (cause) {
      setError(playerErrorMessage(cause, 'Could not load ability requests.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const review = async (request: CustomAbilityRequest, decision: Decision) => {
    const note = notes[request.id] ?? '';
    if (decision !== 'approved' && !note.trim()) {
      setError('Add a note before requesting changes or declining a design.');
      return;
    }
    setBusyId(request.id);
    setError('');
    try {
      await reviewComplexAbilityRequest(request.id, decision, note);
      notify(
        decision === 'approved' ? 'Ability design approved for implementation.' :
          decision === 'changes_requested' ? 'Feedback sent to the player.' : 'Ability request declined with feedback.',
        'success',
      );
      setNotes((current) => { const next = { ...current }; delete next[request.id]; return next; });
      await load();
    } catch (cause) {
      setError(playerErrorMessage(cause, 'Could not review this ability request.'));
    } finally {
      setBusyId(null);
    }
  };

  return <section className="panel inbox-custom-review" data-testid="panel-admin-complex-ability-requests">
    <div className="section-head" style={{ marginTop: 0 }}>
      <h2>Complex Mode ability requests{pendingRequests.length ? ` · ${pendingRequests.length} pending` : ''}</h2>
      <button type="button" className="btn secondary" disabled={loading || !!busyId} onClick={() => void load()} data-testid="button-refresh-complex-ability-requests">
        <RefreshCw size={15} /> Refresh
      </button>
    </div>
    <p className="row-sub">Approving accepts the ability design for separate implementation work. It does not add an unimplemented effect to the game.</p>
    {error && <div className="notice error" role="alert" data-testid="error-admin-complex-ability-requests">{error}</div>}
    {loading && !requests.length
      ? <div className="loading-shimmer" style={{ height: 54 }} />
      : !pendingRequests.length
        ? <p className="row-sub" data-testid="text-no-complex-ability-requests">No requests awaiting review.</p>
        : <div className="inbox-custom-review-list">
          {pendingRequests.map((request) => <article className="admin-complex-ability-review-item" key={request.id} data-testid={`card-admin-complex-ability-request-${request.id}`}>
            <div className="inbox-custom-review-copy">
              <div className="row-title">{request.name}</div>
              <div className="row-sub">{request.username || request.user_id} · Submitted {new Date(request.created_at).toLocaleDateString()}</div>
              <p className="inbox-custom-review-description">{request.description}</p>
              <label className="field">
                <span>Feedback for the player</span>
                <textarea
                  className="input"
                  rows={3}
                  maxLength={1000}
                  value={notes[request.id] ?? ''}
                  onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))}
                  data-testid={`input-complex-ability-request-note-${request.id}`}
                />
              </label>
              <div className="complex-ability-review-actions">
                <button type="button" className="btn" disabled={busyId === request.id || !!busyId} onClick={() => void review(request, 'approved')} data-testid={`button-approve-complex-ability-${request.id}`}>
                  <Check size={15} />{busyId === request.id ? 'Saving…' : 'Queue for implementation'}
                </button>
                <button type="button" className="btn secondary" disabled={busyId === request.id || !!busyId} onClick={() => void review(request, 'changes_requested')} data-testid={`button-request-complex-ability-changes-${request.id}`}>
                  <MessageSquareMore size={15} />Request changes
                </button>
                <button type="button" className="btn ghost" disabled={busyId === request.id || !!busyId} onClick={() => void review(request, 'declined')} data-testid={`button-decline-complex-ability-${request.id}`}>
                  <X size={15} />Decline
                </button>
              </div>
              <div className="row-sub"><Shield size={12} /> Feedback and the decision will be delivered to the player’s Inbox.</div>
            </div>
          </article>)}
        </div>}
    {implementationQueue.length > 0 && <div className="complex-ability-implementation-queue" data-testid="list-complex-ability-implementation-queue">
      <h3>Approved for implementation · {implementationQueue.length}</h3>
      <p className="row-sub">These player designs are approved and waiting for the game mechanic to be added separately.</p>
      {implementationQueue.map((request) => <article className="complex-ability-implementation-item" key={request.id} data-testid={`card-complex-ability-implementation-${request.id}`}>
        <div className="row-title">{request.name}</div>
        <div className="row-sub">{request.username || request.user_id} · Approved {new Date(request.reviewed_at ?? request.updated_at).toLocaleDateString()}</div>
        <p>{request.description}</p>
        {request.admin_note && <div className="row-sub"><strong>Admin note:</strong> {request.admin_note}</div>}
      </article>)}
    </div>}
  </section>;
}
