import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Lightbulb, LoaderCircle, Send } from 'lucide-react';
import { playerErrorMessage } from '@/lib/player-message';
import { moderatePlayerTexts } from '@/lib/profanity-check';
import {
  loadMyComplexAbilityRequests,
  submitComplexAbilityRequest,
  type CustomAbilityRequest,
} from '@/lib/custom-card-abilities-db';
import './complex-ability-request-section.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;

const STATUS_LABEL: Record<CustomAbilityRequest['status'], string> = {
  pending: 'Awaiting review',
  approved: 'Approved for implementation',
  changes_requested: 'Changes requested',
  declined: 'Not approved',
};

export function ComplexAbilityRequestSection({ notify }: { notify: Notify }) {
  const [requests, setRequests] = useState<CustomAbilityRequest[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setRequests(await loadMyComplexAbilityRequests());
    } catch (cause) {
      setError(playerErrorMessage(cause, 'Could not load your ability requests.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const cleanName = name.trim();
    const cleanDescription = description.trim();
    if (cleanName.length < 2 || cleanName.length > 60 || cleanDescription.length < 10 || cleanDescription.length > 800) {
      setError('Use a 2–60 character name and a 10–800 character description.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await moderatePlayerTexts([
        { kind: 'custom_card_name', text: cleanName },
        { kind: 'custom_card_description', text: cleanDescription },
      ]);
      const saved = await submitComplexAbilityRequest(cleanName, cleanDescription, editingId);
      setRequests((current) => [
        saved,
        ...current.filter((request) => request.id !== saved.id),
      ].sort((a, b) => b.created_at.localeCompare(a.created_at)));
      setName('');
      setDescription('');
      setEditingId(null);
      notify(editingId ? 'Revised ability request sent for review.' : 'Ability request sent for review.', 'success');
    } catch (cause) {
      setError(playerErrorMessage(cause, 'Could not send your ability request.'));
    } finally {
      setBusy(false);
    }
  };

  const edit = (request: CustomAbilityRequest) => {
    if (request.status !== 'changes_requested') return;
    setEditingId(request.id);
    setName(request.name);
    setDescription(request.description);
    setError('');
  };

  return <section className="panel complex-ability-request" data-testid="section-complex-ability-requests">
    <div className="section-head" style={{ marginTop: 0 }}>
      <div><div className="eyebrow">Player proposals</div><h2>Request a new ability</h2></div>
      <Lightbulb size={19} aria-hidden="true" />
    </div>
    <p className="row-sub">Suggest an original Complex Mode ability by name and description. Admins can approve it, decline it, or ask for changes. Approval accepts the design for separate game implementation; it does not make an unimplemented effect playable yet.</p>
    <form className="complex-ability-request-form" onSubmit={(event) => void submit(event)}>
      <label className="field">
        <span>Ability name</span>
        <input className="input" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={60} required data-testid="input-complex-ability-request-name" />
      </label>
      <label className="field">
        <span>Description</span>
        <textarea className="input" value={description} onChange={(event) => setDescription(event.target.value)} minLength={10} maxLength={800} rows={3} required data-testid="input-complex-ability-request-description" />
      </label>
      <div className="complex-ability-request-actions">
        <button type="submit" className="btn" disabled={busy} data-testid="button-submit-complex-ability-request">
          {busy ? <LoaderCircle size={15} className="complex-ability-request-spinner" /> : <Send size={15} />}
          {busy ? 'Sending…' : editingId ? 'Resubmit changes' : 'Send ability request'}
        </button>
        {editingId && <button type="button" className="btn ghost" disabled={busy} onClick={() => { setEditingId(null); setName(''); setDescription(''); }} data-testid="button-cancel-complex-ability-edit">Cancel edit</button>}
      </div>
    </form>
    {error && <div className="notice error" role="alert" data-testid="error-complex-ability-request">{error}</div>}
    {loading
      ? <div className="loading-shimmer" style={{ height: 48 }} />
      : requests.length > 0 && <div className="complex-ability-request-history" data-testid="list-complex-ability-requests">
          <strong>Your requests</strong>
          {requests.map((request) => <article className="complex-ability-request-history-item" key={request.id} data-testid={`item-complex-ability-request-${request.id}`}>
            <div className="complex-ability-request-history-head">
              <strong>{request.name}</strong>
              <span className={`complex-ability-request-status is-${request.status}`}>{STATUS_LABEL[request.status]}</span>
            </div>
            <p>{request.description}</p>
            {request.admin_note && <div className="complex-ability-request-feedback"><b>Admin feedback:</b> {request.admin_note}</div>}
            {request.status === 'changes_requested' && <button type="button" className="btn secondary" onClick={() => edit(request)} data-testid={`button-revise-complex-ability-${request.id}`}>Revise and resubmit</button>}
          </article>)}
        </div>}
  </section>;
}
