import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, Check, HandHeart, LockKeyhole, RefreshCw, Send, Trash2 } from 'lucide-react';
import './bible-prayer-inbox.css';

export type PrayerRequest = {
  id: string;
  text: string;
  author_name: string;
  anonymous: boolean;
  created_at: string;
  prayer_count: number;
  prayed: boolean;
  mine: boolean;
};

type BiblePrayerInboxProps = {
  onLoad: () => Promise<PrayerRequest[]>;
  onSubmit: (input: { text: string; anonymous: boolean }) => Promise<void>;
  onPray: (input: { id: string; prayed: boolean }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
};

const MAX_REQUEST_LENGTH = 240;

function formatRequestDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function BiblePrayerInbox({ onLoad, onSubmit, onPray, onDelete }: BiblePrayerInboxProps) {
  const [requests, setRequests] = useState<PrayerRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [mutationError, setMutationError] = useState('');
  const [notice, setNotice] = useState('');
  const [text, setText] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const loadLock = useRef(false);
  const mounted = useRef(false);

  const loadRequests = useCallback(async (showLoading = true) => {
    if (loadLock.current) return;
    loadLock.current = true;
    if (mounted.current && showLoading) setLoading(true);
    if (mounted.current) setLoadError('');
    try {
      const next = await onLoad();
      if (mounted.current) setRequests(next);
    } catch (error) {
      if (mounted.current) setLoadError(messageFor(error, 'Prayer requests could not be loaded.'));
    } finally {
      if (mounted.current && showLoading) setLoading(false);
      loadLock.current = false;
    }
  }, [onLoad]);

  useEffect(() => {
    let active = true;
    mounted.current = true;
    void loadRequests();
    const refresh = window.setInterval(() => {
      if (active && document.visibilityState === 'visible') void loadRequests(false);
    }, 60_000);
    return () => { active = false; mounted.current = false; window.clearInterval(refresh); };
  }, [loadRequests]);

  const submitRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanText = text.trim();
    if (!cleanText) {
      setMutationError('Write a short request before sharing it.');
      return;
    }
    if (cleanText.length > MAX_REQUEST_LENGTH) {
      setMutationError(`Keep your request to ${MAX_REQUEST_LENGTH} characters or fewer.`);
      return;
    }
    setSubmitting(true);
    setMutationError('');
    setNotice('');
    try {
      await onSubmit({ text: cleanText, anonymous });
      setText('');
      setAnonymous(false);
      setNotice('Your request has been shared with the community.');
      await loadRequests(false);
    } catch (error) {
      setMutationError(messageFor(error, 'Your request could not be shared. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const togglePrayed = async (request: PrayerRequest) => {
    if (busyId) return;
    setBusyId(request.id);
    setMutationError('');
    setNotice('');
    try {
      await onPray({ id: request.id, prayed: !request.prayed });
      setNotice(request.prayed ? 'Your prayer mark was removed.' : 'Marked as prayed. Thank you for showing care.');
      await loadRequests(false);
    } catch (error) {
      setMutationError(messageFor(error, 'That prayer mark could not be saved. Please try again.'));
    } finally {
      setBusyId(null);
    }
  };

  const deleteRequest = async (request: PrayerRequest) => {
    if (busyId) return;
    if (!window.confirm('Delete your prayer request? This cannot be undone.')) return;
    setBusyId(request.id);
    setMutationError('');
    setNotice('');
    try {
      await onDelete(request.id);
      setNotice('Your request has been deleted.');
      await loadRequests(false);
    } catch (error) {
      setMutationError(messageFor(error, 'Your request could not be deleted. Please try again.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bible-prayer" aria-labelledby="bible-prayer-heading" data-testid="panel-bible-prayer-inbox">
      <header className="bible-prayer__header">
        <div className="bible-prayer__heading-copy">
          <span className="bible-prayer__eyebrow"><HandHeart size={14} aria-hidden="true" /> Bible Hub community</span>
          <h2 id="bible-prayer-heading">A place to hold one another</h2>
          <p>Share a brief request. Read, remember, and pray alongside the community.</p>
        </div>
        <div className="bible-prayer__community-mark" aria-hidden="true"><HandHeart size={22} /></div>
      </header>

      <aside id="bible-prayer-privacy" className="bible-prayer__privacy" role="note" data-testid="note-prayer-privacy">
        <LockKeyhole size={16} aria-hidden="true" />
        <p><strong>A note on privacy</strong> Requests are visible to all players. Please do not include private contact information or identifying details.</p>
      </aside>

      <form className="bible-prayer__form" onSubmit={submitRequest} data-testid="form-prayer-request">
        <label className="bible-prayer__label" htmlFor="bible-prayer-text">What would you like the community to pray for?</label>
        <textarea
          id="bible-prayer-text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={MAX_REQUEST_LENGTH}
          rows={3}
          placeholder="Keep it short, and share only what feels comfortable."
          aria-describedby="bible-prayer-count bible-prayer-privacy"
          data-testid="input-prayer-request"
        />
        <div className="bible-prayer__form-footer">
          <label className="bible-prayer__anonymous" htmlFor="bible-prayer-anonymous">
            <input
              id="bible-prayer-anonymous"
              type="checkbox"
              checked={anonymous}
              onChange={(event) => setAnonymous(event.target.checked)}
              data-testid="input-prayer-anonymous"
            />
            <span>Post anonymously</span>
          </label>
          <span id="bible-prayer-count" className="bible-prayer__count" aria-live="polite" data-testid="text-prayer-character-count">
            {text.length}/{MAX_REQUEST_LENGTH}
          </span>
        </div>
        <button className="bible-prayer__submit" type="submit" disabled={submitting} data-testid="button-prayer-submit">
          {submitting ? <><span className="bible-prayer__button-pulse" aria-hidden="true" />Sharing request…</> : <><Send size={15} aria-hidden="true" />Share request</>}
        </button>
      </form>

      {(mutationError || notice) && <div className={`bible-prayer__feedback${mutationError ? ' is-error' : ' is-success'}`} role={mutationError ? 'alert' : 'status'} data-testid={mutationError ? 'status-prayer-error' : 'status-prayer-success'}>
        {mutationError && <AlertCircle size={15} aria-hidden="true" />}
        {!mutationError && <Check size={15} aria-hidden="true" />}
        <span>{mutationError || notice}</span>
      </div>}

      <div className="bible-prayer__list-head">
        <div>
          <span className="bible-prayer__eyebrow">Together in prayer</span>
          <h3>Community requests</h3>
        </div>
        {!loading && !loadError && <div className="bible-prayer__list-tools">
          <span className="bible-prayer__total" data-testid="text-prayer-request-count">{requests.length} {requests.length === 1 ? 'request' : 'requests'}</span>
          <button type="button" className="bible-prayer__refresh" onClick={() => void loadRequests()} disabled={loading} aria-label="Refresh prayer requests" data-testid="button-prayer-refresh">
            <RefreshCw size={13} aria-hidden="true" />Refresh
          </button>
        </div>}
      </div>

      {loading ? <div className="bible-prayer__skeletons" aria-label="Loading prayer requests" data-testid="loading-prayer-requests">
        {[0, 1].map((item) => <div className="bible-prayer__skeleton" key={item}><span /><span /><span /></div>)}
      </div> : loadError ? <div className="bible-prayer__load-error" role="alert" data-testid="status-prayer-load-error">
        <AlertCircle size={17} aria-hidden="true" />
        <span>{loadError}</span>
        <button type="button" onClick={() => void loadRequests()} data-testid="button-prayer-retry">Try again</button>
      </div> : requests.length === 0 ? <div className="bible-prayer__empty" data-testid="empty-prayer-requests">
        <div className="bible-prayer__empty-mark" aria-hidden="true"><HandHeart size={22} /></div>
        <h4>Be the first to share</h4>
        <p>There are no active requests just yet. If something is on your heart, this community is here.</p>
      </div> : <div className="bible-prayer__requests" data-testid="list-prayer-requests">
        {requests.map((request) => {
          const requestBusy = busyId === request.id;
          const author = request.anonymous ? 'Community member' : request.author_name || 'Community member';
          return <article className="bible-prayer__request" key={request.id} data-testid={`card-prayer-request-${request.id}`}>
            <div className="bible-prayer__request-top">
              <div className="bible-prayer__author-mark" aria-hidden="true">{request.anonymous ? 'A' : (author.trim().charAt(0).toLocaleUpperCase() || 'C')}</div>
              <div className="bible-prayer__byline">
                <strong data-testid={`text-prayer-author-${request.id}`}>{author}</strong>
                <time dateTime={request.created_at} data-testid={`text-prayer-date-${request.id}`}>{formatRequestDate(request.created_at)}</time>
              </div>
              {request.mine && <span className="bible-prayer__yours">Your request</span>}
            </div>
            <p className="bible-prayer__request-text" data-testid={`text-prayer-request-${request.id}`}>{request.text}</p>
            <div className="bible-prayer__request-actions">
              <button
                className={`bible-prayer__pray${request.prayed ? ' is-prayed' : ''}`}
                type="button"
                onClick={() => void togglePrayed(request)}
                disabled={!!busyId}
                aria-pressed={request.prayed}
                data-testid={`button-prayer-mark-${request.id}`}
              >
                <HandHeart size={15} aria-hidden="true" />
                {request.prayed ? 'Remove prayer mark' : 'I prayed'}
                <span className="bible-prayer__prayer-count" data-testid={`text-prayer-count-${request.id}`}>{request.prayer_count}</span>
              </button>
              {request.mine && <button
                className="bible-prayer__delete"
                type="button"
                onClick={() => void deleteRequest(request)}
                disabled={!!busyId}
                aria-label={`Delete your request: ${request.text.slice(0, 42)}`}
                data-testid={`button-prayer-delete-${request.id}`}
              ><Trash2 size={14} aria-hidden="true" />Delete</button>}
              {requestBusy && <span className="bible-prayer__saving" role="status">Saving…</span>}
            </div>
          </article>;
        })}
      </div>}
    </section>
  );
}
