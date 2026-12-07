import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { AlertCircle, ArrowLeft, Check, ChevronLeft, ChevronRight, Inbox, LifeBuoy, LockKeyhole, MessageSquareText, Plus, RefreshCw, Send } from 'lucide-react';
import { requireDb } from '@/lib/beast-db';
import {
  createFeedback, getFeedbackThread, listFeedback, markFeedbackRead, replyToFeedback, setFeedbackStatus,
  type FeedbackCategory, type FeedbackPage, type FeedbackReply, type FeedbackStatus, type FeedbackTicket,
} from '@/lib/feedback-db';
import './feedback-support.css';

const CATEGORIES: { value: FeedbackCategory; label: string }[] = [
  { value: 'account', label: 'Account' }, { value: 'bug', label: 'Bug report' }, { value: 'content', label: 'Content' },
  { value: 'feature', label: 'Feature idea' }, { value: 'other', label: 'Other' },
];
const FILTERS: { value: FeedbackStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'Every status' }, { value: 'open', label: 'Open' }, { value: 'in_progress', label: 'In progress' },
  { value: 'answered', label: 'Answered' }, { value: 'closed', label: 'Closed' },
];
const STATUS_LABEL: Record<FeedbackStatus, string> = { open: 'Open', in_progress: 'In progress', answered: 'Answered', closed: 'Closed' };
const PAGE_SIZE = 20;
const messageOf = playerErrorMessage;
const dateTime = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Just now' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};
const previewText = (value: string | null) => value?.replace(/\s+/g, ' ').trim() || 'No replies yet';

type Thread = { ticket: FeedbackTicket; replies: FeedbackReply[] };
type NewDraft = { id: string; subject: string; category: FeedbackCategory; body: string };

export function FeedbackSupportPage() {
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<FeedbackStatus | 'all'>('all');
  const [data, setData] = useState<FeedbackPage | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState('');
  const [compose, setCompose] = useState(false);
  const [newDraft, setNewDraft] = useState<NewDraft>(() => ({ id: crypto.randomUUID(), subject: '', category: 'bug', body: '' }));
  const [replyBody, setReplyBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [receipts, setReceipts] = useState<Set<string>>(() => new Set());
  const [sentReplyIds, setSentReplyIds] = useState<Set<string>>(() => new Set());
  const replyRequest = useRef<{ ticketId: string; body: string; id: string } | null>(null);
  const inflight = useRef(false);
  const queued = useRef(false);
  const modeRef = useRef<'mine' | 'all'>('mine');
  const pageRef = useRef(page); pageRef.current = page;
  const filterRef = useRef(filter); filterRef.current = filter;
  const selectedRef = useRef(selectedId); selectedRef.current = selectedId;
  const dataRef = useRef(data); dataRef.current = data;
  const threadLoadToken = useRef(0);

  const loadList = useCallback(async () => {
    if (inflight.current) { queued.current = true; return; }
    inflight.current = true;
    const wantedPage = pageRef.current;
    const wantedFilter = filterRef.current;
    try {
      const result = await listFeedback(modeRef.current, wantedFilter, wantedPage);
      if (result.is_admin && modeRef.current === 'mine') {
        modeRef.current = 'all';
        queued.current = true;
      }
      if (wantedPage === pageRef.current && wantedFilter === filterRef.current) {
        setData(result);
        setError('');
        if (selectedRef.current && !result.tickets.some((t) => t.id === selectedRef.current)) {
          const stillExists = dataRef.current?.tickets.some((t) => t.id === selectedRef.current);
          if (!stillExists && result.tickets.length) setSelectedId(result.tickets[0].id);
        }
      }
    } catch (e) { setError(messageOf(e)); }
    finally {
      inflight.current = false;
      setLoading(false);
      if (queued.current) { queued.current = false; void loadList(); }
    }
  }, []);

  const loadThread = useCallback(async (id: string) => {
    const token = ++threadLoadToken.current;
    setThreadLoading(true);
    setThreadError('');
    try {
      const next = await getFeedbackThread(id);
      if (token !== threadLoadToken.current || selectedRef.current !== id) return;
      setThread(next);
      if (next.ticket.unread) {
        try {
          await markFeedbackRead(id);
          setReceipts((old) => new Set(old).add(id));
          setThread((current) => current?.ticket.id === id ? { ...current, ticket: { ...current.ticket, unread: false } } : current);
          setData((current) => current && ({ ...current, tickets: current.tickets.map((ticket) => ticket.id === id ? { ...ticket, unread: false } : ticket) }));
        } catch { /* The unread marker is only a hint; the thread remains readable. */ }
      }
    } catch (e) {
      if (token === threadLoadToken.current) setThreadError(messageOf(e));
    } finally { if (token === threadLoadToken.current) setThreadLoading(false); }
  }, []);

  useEffect(() => { setLoading(true); void loadList(); }, [page, filter, loadList]);
  useEffect(() => {
    if (!selectedId || compose) return;
    setThread(null);
    setReplyBody('');
    replyRequest.current = null;
    void loadThread(selectedId);
  }, [selectedId, compose, loadThread]);
  useEffect(() => {
    const db = requireDb();
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const channel = db.channel(`feedback-page-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bf_feedback_tickets' }, () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          void loadList();
          const selected = selectedRef.current;
          if (selected) void loadThread(selected);
        }, 240);
      }).subscribe();
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => { clearInterval(timer); timer = setInterval(() => { void loadList(); if (selectedRef.current) void loadThread(selectedRef.current); }, 30000); };
    const visibility = () => {
      if (document.hidden) clearInterval(timer);
      else { void loadList(); if (selectedRef.current) void loadThread(selectedRef.current); start(); }
    };
    const focus = () => { if (!document.hidden) { void loadList(); if (selectedRef.current) void loadThread(selectedRef.current); } };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', focus);
    return () => {
      clearTimeout(debounce); clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility); window.removeEventListener('focus', focus);
      void db.removeChannel(channel);
    };
  }, [loadList, loadThread]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const tickets = data?.tickets ?? [];
  const selectedTicket = useMemo(() => (thread?.ticket.id === selectedId ? thread.ticket : null) ?? tickets.find((ticket) => ticket.id === selectedId) ?? null, [tickets, selectedId, thread]);
  const totalPages = data ? Math.max(1, Math.ceil(data.total / (data.page_size || PAGE_SIZE))) : 1;
  const isAdmin = data?.is_admin ?? false;

  const openCompose = () => {
    setSelectedId(null);
    setThread(null);
    setCompose(true);
  };
  const cancelCompose = () => {
    setCompose(false);
    setNewDraft({ id: crypto.randomUUID(), subject: '', category: 'bug', body: '' });
    if (!selectedId && tickets[0]) setSelectedId(tickets[0].id);
  };
  const submitNew = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !newDraft.subject.trim() || !newDraft.body.trim()) return;
    setBusy(true);
    try {
      const result = await createFeedback({ id: newDraft.id, subject: newDraft.subject.trim(), category: newDraft.category, body: newDraft.body.trim() });
      setNotice({ text: 'Your message is in the queue.', tone: 'success' });
      setCompose(false);
      setNewDraft({ id: crypto.randomUUID(), subject: '', category: 'bug', body: '' });
      setSelectedId(result.ticket.id);
      setThread(null);
      if (page !== 0) setPage(0); else void loadList();
    } catch (e) {
      setNotice({ text: `Could not send your message: ${messageOf(e)}. Your draft is still here; retry is safe.`, tone: 'error' });
    } finally { setBusy(false); }
  };
  const submitReply = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedId || !replyBody.trim() || busy || !thread) return;
    const body = replyBody.trim();
    const request = replyRequest.current?.ticketId === selectedId && replyRequest.current.body === body
      ? replyRequest.current : { ticketId: selectedId, body, id: crypto.randomUUID() };
    replyRequest.current = request;
    setBusy(true);
    try {
      const result = await replyToFeedback(selectedId, request.id, body);
      setThread((old) => old?.ticket.id === selectedId ? { ticket: result.ticket, replies: old.replies.some((reply) => reply.id === result.reply.id) ? old.replies : [...old.replies, result.reply] } : old);
      setData((old) => old && ({ ...old, tickets: old.tickets.map((ticket) => ticket.id === selectedId ? result.ticket : ticket) }));
      setSentReplyIds((old) => new Set(old).add(result.reply.id));
      setReplyBody('');
      replyRequest.current = null;
      setNotice({ text: 'Reply sent.', tone: 'success' });
      void loadList();
    } catch (e) {
      setNotice({ text: `Reply not sent: ${messageOf(e)}. Your draft is still here; retry to continue this reply.`, tone: 'error' });
      void loadThread(selectedId);
      void loadList();
    } finally { setBusy(false); }
  };
  const changeStatus = async (status: FeedbackStatus) => {
    if (!thread || !isAdmin || busy || thread.ticket.status === status) return;
    const targetId = thread.ticket.id;
    const expected = thread.ticket.version;
    setBusy(true);
    try {
      const result = await setFeedbackStatus(targetId, expected, status);
      setThread((old) => old?.ticket.id === targetId ? { ...old, ticket: result.ticket } : old);
      setData((old) => old && ({ ...old, tickets: old.tickets.map((ticket) => ticket.id === targetId ? result.ticket : ticket) }));
      setNotice({ text: `Status changed to ${STATUS_LABEL[status].toLowerCase()}.`, tone: 'success' });
    } catch (e) {
      setNotice({ text: `Status was not changed: ${messageOf(e)}. The latest version has been loaded; your reply draft is safe.`, tone: 'error' });
      void loadThread(targetId);
      void loadList();
    } finally { setBusy(false); }
  };
  const chooseTicket = (ticket: FeedbackTicket) => {
    setCompose(false);
    setThread(null);
    setSelectedId(ticket.id);
  };
  const otherAuthor = (reply: FeedbackReply) => {
    const ownRole = isAdmin ? 'admin' : 'player';
    return reply.author_role === ownRole ? 'You' : reply.author_role === 'admin' ? 'Beast Fusion support' : reply.author_name;
  };

  return <div className="page-wrap fs-page" data-testid="page-feedback-support">
    <header className="page-heading fs-heading">
      <div><div className="eyebrow">Player care · {data ? `${data.total} ${data.total === 1 ? 'conversation' : 'conversations'}` : 'support desk'}</div>
        <h1>Feedback &amp; Support</h1>
        <p className="subhead">Tell us what’s going on or what you’d like to see. Keep messages concise and leave private account details out.</p></div>
      <div className="fs-toolbar">
        <button type="button" className="btn secondary" onClick={() => { setLoading(true); void loadList(); if (selectedId) void loadThread(selectedId); }} data-testid="button-refresh-feedback"><RefreshCw size={15} /> Refresh</button>
        {!isAdmin && <button type="button" className="btn fs-desktop-new" onClick={openCompose} data-testid="button-new-feedback"><Plus size={16} /> New message</button>}
      </div>
    </header>
    {notice && <div className={`notice fs-notice ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'} data-testid="notice-feedback">{notice.text}</div>}
    {error && <div className="fs-error-box fs-notice" role="alert" data-testid="error-feedback"><AlertCircle size={16} /> Feedback could not be loaded: {error} <button className="text-link eco-linkbtn" type="button" onClick={() => { setLoading(true); void loadList(); }}>Retry</button></div>}

    <div className="fs-layout">
      <section className="fs-panel" aria-label={isAdmin ? 'All player tickets' : 'Your tickets'}>
        <div className="fs-list-head">
          <div className="fs-list-title"><h2>{isAdmin ? 'Player queue' : 'Your conversations'}</h2>
            {!isAdmin && <button type="button" className="btn fs-new-mobile" onClick={openCompose}><Plus size={15} /> New</button>}</div>
          <label className="fs-field"><span className="sr-only">Filter tickets by status</span>
            <select className="fs-filter" value={filter} onChange={(event) => { setPage(0); setFilter(event.target.value as FeedbackStatus | 'all'); }} data-testid="select-feedback-status">
              {FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select></label>
        </div>
        {loading && !data ? <div className="fs-load-lines" aria-busy="true" aria-label="Loading feedback"><div className="loading-shimmer" /><div className="loading-shimmer" /><div className="loading-shimmer" /></div>
          : !data && error ? <div className="empty-state"><div className="empty-mark"><AlertCircle size={21} /></div><h3>Tickets unavailable</h3><p>We couldn’t load your conversations just now.</p><button type="button" className="btn secondary" onClick={() => { setLoading(true); void loadList(); }}>Retry</button></div>
          : tickets.length === 0 ? <div className="empty-state"><div className="empty-mark"><Inbox size={22} /></div><h3>{page ? 'No tickets on this page' : filter === 'all' ? 'A clear inbox' : `No ${FILTERS.find((f) => f.value === filter)?.label.toLowerCase()} tickets`}</h3>
            <p>{isAdmin ? 'The queue is clear for now.' : 'Start a conversation when you need a hand or have an idea to share.'}</p>
            {page > 0 ? <button type="button" className="btn secondary" onClick={() => setPage(0)}>Back to newest</button> : !isAdmin && <button type="button" className="btn secondary" onClick={openCompose}>Write to support</button>}</div>
          : <div className="fs-ticket-list" data-testid="list-feedback-tickets">
            {tickets.map((ticket) => <button type="button" key={ticket.id} className={`fs-ticket-row${selectedId === ticket.id && !compose ? ' selected' : ''}`} onClick={() => chooseTicket(ticket)} data-testid={`row-feedback-${ticket.id}`}>
              <MessageSquareText size={17} aria-hidden="true" />
              <div className="fs-ticket-main"><div className="fs-ticket-top"><span className="fs-ticket-title">{ticket.subject}</span><span className={`fs-badge ${ticket.status}`}>{STATUS_LABEL[ticket.status]}</span></div>
                <p className="fs-preview">{previewText(ticket.last_message)}</p>
                <div className="fs-ticket-sub"><span>{isAdmin ? `${ticket.player_name} · ` : ''}{CATEGORIES.find((c) => c.value === ticket.category)?.label ?? ticket.category}</span><span>{ticket.unread && <i className="fs-unread" aria-label="Unread" />} {dateTime(ticket.updated_at)}</span></div>
              </div>
            </button>)}
          </div>}
        {data && totalPages > 1 && <nav className="fs-pager" aria-label="Ticket pages">
          <button type="button" className="btn secondary" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))} aria-label="Previous page"><ChevronLeft size={16} /> Previous</button>
          <span className="row-sub">Page {page + 1} of {totalPages}</span>
          <button type="button" className="btn secondary" disabled={page + 1 >= totalPages} onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))} aria-label="Next page">Next <ChevronRight size={16} /></button>
        </nav>}
      </section>

      <section className="fs-panel fs-detail" aria-label={compose ? 'New feedback message' : 'Feedback conversation'}>
        {compose && !isAdmin ? <form className="fs-compose" onSubmit={(event) => void submitNew(event)} data-testid="form-new-feedback">
          <button className="btn ghost" type="button" onClick={cancelCompose}><ArrowLeft size={15} /> Back to tickets</button>
          <h2 style={{ marginTop: 18 }}>Write to support</h2>
          <p className="fs-compose-intro">A short, specific note helps us get to the right answer faster.</p>
          <div className="fs-fields">
            <label className="fs-field">Subject<input className="input" required maxLength={120} value={newDraft.subject} onChange={(event) => setNewDraft((draft) => ({ ...draft, subject: event.target.value }))} placeholder="What can we help with?" data-testid="input-feedback-subject" /></label>
            <label className="fs-field">Category<select className="select" value={newDraft.category} onChange={(event) => setNewDraft((draft) => ({ ...draft, category: event.target.value as FeedbackCategory }))} data-testid="select-feedback-category">
              {CATEGORIES.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
            </select></label>
            <label className="fs-field">Message<textarea className="textarea" required maxLength={5000} value={newDraft.body} onChange={(event) => setNewDraft((draft) => ({ ...draft, body: event.target.value }))} placeholder="Describe the issue or idea. Please don’t include passwords, sign-in codes, or payment details." data-testid="textarea-feedback-body" /></label>
            <div className="fs-char-note"><span>Brief details are best. Never include passwords or financial account details.</span><span>{newDraft.body.length}/5000</span></div>
            <div className="fs-privacy"><LockKeyhole size={16} /><span>Your ticket is private to you and the support team. Passwords, sign-in codes, and financial details are never needed here.</span></div>
            <div className="fs-form-row"><span className="row-sub">Replies stay in this conversation.</span><button className="btn" type="submit" disabled={busy || !newDraft.subject.trim() || !newDraft.body.trim()} data-testid="button-submit-feedback">{busy ? 'Sending…' : 'Send message'} <Send size={15} /></button></div>
          </div>
        </form> : !selectedId ? <div className="fs-empty-detail"><div><div className="fs-empty-icon"><LifeBuoy size={25} /></div><h2>{isAdmin ? 'Choose a ticket' : 'A direct line to the team'}</h2>
          <p>{isAdmin ? 'Select a player conversation to review and reply.' : 'Ask for help, report a bug, or send a concise idea for Beast Fusion.'}</p>
          {!isAdmin && <button type="button" className="btn" onClick={openCompose}><Plus size={16} /> Start a conversation</button>}</div></div>
          : <>
            {threadError && <div className="fs-error-box" role="alert" style={{ margin: 14 }}>{threadError} <button type="button" className="text-link eco-linkbtn" onClick={() => selectedId && void loadThread(selectedId)}>Retry</button></div>}
            <div className="fs-detail-head">
              <div className="fs-detail-meta"><span className={`fs-badge ${selectedTicket?.status ?? 'open'}`}>{selectedTicket ? STATUS_LABEL[selectedTicket.status] : 'Loading'}</span>
                {isAdmin && selectedTicket && <label className="fs-field"><span className="sr-only">Change ticket status</span><select className="select fs-status-select" disabled={busy} value={selectedTicket.status} onChange={(event) => void changeStatus(event.target.value as FeedbackStatus)} data-testid="select-ticket-status">
                  {(['open', 'in_progress', 'answered', 'closed'] as FeedbackStatus[]).map((status) => <option value={status} key={status}>{STATUS_LABEL[status]}</option>)}
                </select></label>}
                <button type="button" className="btn ghost" onClick={() => { setSelectedId(null); setThread(null); setCompose(false); }} aria-label="Back to conversations"><ArrowLeft size={15} />Back to list</button>
              </div>
              <h2 className="fs-detail-title">{thread?.ticket.subject ?? selectedTicket?.subject ?? 'Loading conversation…'}</h2>
              <div className="fs-detail-desc">{isAdmin && selectedTicket ? `${selectedTicket.player_name} · ` : ''}{selectedTicket ? CATEGORIES.find((category) => category.value === selectedTicket.category)?.label : ''} {selectedTicket && <>· Updated {dateTime(selectedTicket.updated_at)}</>}</div>
            </div>
            <div className="fs-thread" aria-live="polite" data-testid="thread-feedback">
              {threadLoading && !thread ? <div className="fs-load-lines" aria-busy="true"><div className="loading-shimmer" /><div className="loading-shimmer" /></div>
                : thread && thread.ticket.id === selectedId ? thread.replies.length ? thread.replies.map((reply) => <article key={reply.id} className={`fs-message ${reply.author_role}`} data-testid={`reply-feedback-${reply.id}`}>
                  <div className="fs-message-meta"><strong>{otherAuthor(reply)}</strong><span>·</span><time dateTime={reply.created_at}>{dateTime(reply.created_at)}</time>{sentReplyIds.has(reply.id) && <span className="fs-badge answered"><Check size={12} /> Sent</span>}</div>
                  <p className="fs-message-body">{reply.body}</p>
                </article>) : <div className="empty-state"><div className="empty-mark"><MessageSquareText size={20} /></div><h3>Conversation started</h3><p>Your original note is ready below. Replies will appear here.</p></div>
                : null}
            </div>
            {thread && thread.ticket.id === selectedId && <form className="fs-reply-form" onSubmit={(event) => void submitReply(event)} data-testid="form-feedback-reply">
              <label className="fs-field" htmlFor="feedback-reply">{isAdmin ? 'Reply to player' : 'Your reply'}</label>
              <textarea id="feedback-reply" className="textarea" maxLength={5000} value={replyBody} onChange={(event) => setReplyBody(event.target.value)} placeholder="Write a concise reply. Don’t include passwords, sign-in codes, or financial details." data-testid="textarea-feedback-reply" />
              <div className="fs-char-note"><span>Private thread · no sensitive credentials needed</span><span>{replyBody.length}/5000</span></div>
              <div className="fs-form-row"><span className="row-sub">{receipts.has(selectedId) ? 'You’ve read this conversation' : 'Only you and support can read this thread.'}</span><button className="btn" type="submit" disabled={busy || !replyBody.trim()} data-testid="button-send-feedback-reply">{busy ? 'Sending…' : 'Send reply'} <Send size={15} /></button></div>
            </form>}
          </>}
      </section>
    </div>
  </div>;
}
export default FeedbackSupportPage;
