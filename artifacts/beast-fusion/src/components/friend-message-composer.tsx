import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { ArrowLeft, Send } from 'lucide-react';
import { loadFriendsState, type FriendProfile } from '@/lib/friends-db';
import { sendFriendInboxMessage } from '@/lib/inbox-db';
import './bf-modal.css';

const TITLE_MAX = 120;
const BODY_MAX = 2000;
const uuid = () => (crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`);

type Props = { recipient?: { id: string; name: string }; onClose: () => void; onSent: () => void };

export function FriendMessageComposer({ recipient, onClose, onSent }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [friends, setFriends] = useState<FriendProfile[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [targetId, setTargetId] = useState(recipient?.id ?? '');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const sendingRef = useRef(false);
  const pending = useRef<{ key: string; id: string } | null>(null);

  const load = useCallback(async () => {
    setFriends(null); setLoadError('');
    try { setFriends((await loadFriendsState()).friends); }
    catch (e) { setLoadError(playerErrorMessage(e, 'Could not load your friends.')); }
  }, []);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const d = ref.current;
    if (d && !d.open) d.showModal();
    void load();
    return () => { if (d?.open) d.close(); prev?.focus?.(); };
  }, [load]);

  const target = friends?.find((f) => f.user_id === targetId) ?? null;
  const recipientGone = !!recipient && friends !== null && !friends.some((f) => f.user_id === recipient.id);
  const t = title.trim(), b = body.trim();
  const valid = !!target && t.length > 0 && b.length > 0 && t.length <= TITLE_MAX && b.length <= BODY_MAX;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendingRef.current || !valid || !target) return;
    sendingRef.current = true; setSending(true); setError('');
    const key = JSON.stringify([target.user_id, t, b]);
    if (!pending.current || pending.current.key !== key) pending.current = { key, id: uuid() };
    try {
      await sendFriendInboxMessage({ request_id: pending.current.id, target_id: target.user_id, title: t, body: b });
      pending.current = null;
      onSent();
    } catch (err) {
      setError(playerErrorMessage(err, 'The message could not be sent. Please retry.'));
    } finally { sendingRef.current = false; setSending(false); }
  };

  const onCancel = (e: React.SyntheticEvent) => { e.preventDefault(); if (!sendingRef.current) closeRef.current(); };

  let content;
  if (friends === null && !loadError) content = <div aria-busy="true" aria-label="Loading friends" style={{ display: 'grid', gap: 12 }}><div className="fmc-skel" /><div className="fmc-skel" /><div className="fmc-skel" style={{ height: 140 }} /></div>;
  else if (loadError) content = <div className="notice error" role="alert">{loadError} <button type="button" className="btn secondary" onClick={() => void load()} style={{ marginTop: 10 }} data-testid="button-fmc-retry-load">Retry</button></div>;
  else if (recipientGone) content = <div className="notice" role="alert">{recipient!.name} is no longer on your friends list, so private messages cannot be sent to them.</div>;
  else if (!friends!.length) content = <div className="notice">You have no current friends yet. Add a friend from the Friends page to send private mail.</div>;
  else content = <div className="fmc-form">
    {recipient ? <p style={{ margin: 0 }}>To: <strong>{target?.username ?? recipient.name}</strong></p> : <label className="fmc-field">To
      <select value={targetId} onChange={(e) => setTargetId(e.target.value)} disabled={sending} required data-testid="select-fmc-friend">
        <option value="">Choose a friend</option>
        {friends!.map((f) => <option key={f.user_id} value={f.user_id}>{f.username} (Lv {f.level})</option>)}
      </select></label>}
    <label className="fmc-field">Title
      <input value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} disabled={sending} required data-testid="input-fmc-title" />
      <span className={`fmc-count${t.length > TITLE_MAX ? ' over' : ''}`}>{title.length}/{TITLE_MAX}</span>
    </label>
    <label className="fmc-field">Message
      <textarea value={body} maxLength={BODY_MAX} onChange={(e) => setBody(e.target.value)} disabled={sending} required data-testid="input-fmc-body" />
      <span className={`fmc-count${b.length > BODY_MAX ? ' over' : ''}`}>{body.length}/{BODY_MAX}</span>
    </label>
    <p style={{ margin: 0, fontSize: 12, opacity: .75 }}>Plain text only. Private messages cannot include gifts or attachments.</p>
  </div>;

  const canForm = friends !== null && !loadError && !recipientGone && friends.length > 0;

  return <dialog ref={ref} className="bf-modal" aria-labelledby="fmc-title" onCancel={onCancel} data-testid="dialog-friend-message">
    <form className="bf-modal-panel panel" onSubmit={submit} noValidate>
      <div className="bf-modal-head">
        <h2 id="fmc-title">Private message</h2>
        <button type="button" className="btn secondary" aria-label="Back to Inbox" disabled={sending} onClick={() => onClose()}><ArrowLeft aria-hidden="true" />Back</button>
      </div>
      <div className="bf-modal-body">{content}</div>
      <div className="bf-modal-foot">
        {error && <div className="notice error" role="alert">{error}</div>}
        <button type="button" className="btn secondary" disabled={sending} onClick={() => onClose()} data-testid="button-fmc-cancel">Cancel</button>
        {canForm && <button type="submit" className="btn" disabled={!valid || sending} data-testid="button-fmc-send"><Send aria-hidden="true" />{sending ? 'Sending...' : error ? 'Retry send' : 'Send'}</button>}
      </div>
    </form>
  </dialog>;
}
