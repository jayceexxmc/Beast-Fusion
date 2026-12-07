import { useEffect, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { ArrowLeft, ArrowRight, Check, UserPlus, Users, X } from 'lucide-react';
import { Link } from 'wouter';
import { createPortal } from 'react-dom';
import { loadFriendsState } from '@/lib/friends-db';
import { sendRoomFriendInvite } from '@/lib/room-friend-invites-db';
import './room-friend-invite.css';

type Props = { roomType: 'minigame' | 'raid'; roomId: string; disabled?: boolean };
type SendResult = { friendId: string; alreadySent: boolean; error?: string };

export function RoomFriendInviteButton({ roomType, roomId, disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const [friends, setFriends] = useState<Awaited<ReturnType<typeof loadFriendsState>>['friends']>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<SendResult[] | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true); setError(''); setResults(null); setSelected([]);
    loadFriendsState().then((state) => { if (active) setFriends(state.friends); })
      .catch((e: unknown) => { if (active) setError(playerErrorMessage(e, 'Could not load your friends.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open]);

  const toggle = (friendId: string) => setSelected((current) =>
    current.includes(friendId) ? current.filter((id) => id !== friendId) : [...current, friendId]);

  const send = async () => {
    if (sending || selected.length === 0) return;
    setSending(true); setError(''); setResults(null);
    const sent = await Promise.all(selected.map(async (friendId): Promise<SendResult> => {
      try {
        const result = await sendRoomFriendInvite(roomType, roomId, friendId);
        return { friendId, alreadySent: result.already_sent };
      } catch (e) {
        return { friendId, alreadySent: false, error: playerErrorMessage(e, 'Invite failed.') };
      }
    }));
    setResults(sent);
    setSending(false);
  };

  const noun = roomType === 'raid' ? 'raid' : 'minigame room';
  const sentCount = results?.filter((r) => !r.error && !r.alreadySent).length ?? 0;
  const existingCount = results?.filter((r) => !r.error && r.alreadySent).length ?? 0;
  const failures = results?.filter((r) => r.error) ?? [];

  return <>
    <button type="button" className="btn secondary room-friend-invite-trigger" disabled={disabled} onClick={() => setOpen(true)} data-testid={`button-invite-friends-${roomType}`}>
      <UserPlus size={15} />Invite friends
    </button>
    {open && createPortal(<div className={`rfi-overlay${roomType === 'raid' ? ' rfi-overlay-raid' : ''}`} role="presentation">
      <section className="rfi-dialog" role="dialog" aria-modal="true" aria-labelledby="rfi-title" data-testid={`dialog-invite-friends-${roomType}`}>
        <div className="rfi-heading">
          <div><div className="eyebrow">Room invitation</div><h2 id="rfi-title">Invite friends</h2></div>
          <button type="button" className="btn secondary" onClick={() => setOpen(false)} aria-label="Back to game"><ArrowLeft size={15} />Back</button>
        </div>
        <p className="row-sub">Choose friends to send an Inbox invitation to this {noun}. Only accepted friends can be invited.</p>
        {loading && <div className="loading-shimmer" style={{ height: 54 }} aria-label="Loading friends" />}
        {error && <div className="notice error" role="alert">{error}</div>}
        {!loading && !error && friends.length === 0 && <div className="rfi-empty"><Users size={20} /><p>You do not have any friends to invite yet.</p><Link href="/friends" className="btn secondary" onClick={() => setOpen(false)}>Find friends <ArrowRight size={14} /></Link></div>}
        {!loading && friends.length > 0 && <div className="rfi-friends" aria-label="Choose friends">
          {friends.map((friend) => <label className="rfi-friend" key={friend.user_id}>
            <input type="checkbox" checked={selected.includes(friend.user_id)} onChange={() => toggle(friend.user_id)} disabled={sending} />
            <span className="rfi-friend-copy"><strong>{friend.username}</strong><small>Level {friend.level}</small></span>
            {selected.includes(friend.user_id) && <Check size={16} aria-hidden="true" />}
          </label>)}
        </div>}
        {results && <div className={failures.length ? 'notice' : 'notice success'} role="status" data-testid="status-room-friend-invites">
          {sentCount > 0 && `${sentCount} invite${sentCount === 1 ? '' : 's'} sent. `}
          {existingCount > 0 && `${existingCount} friend${existingCount === 1 ? ' was' : 's were'} already invited. `}
          {failures.map((f) => `${friends.find((x) => x.user_id === f.friendId)?.username ?? 'A friend'}: ${f.error}`).join(' ')}
        </div>}
        <div className="rfi-actions">
          <button type="button" className="btn" onClick={() => void send()} disabled={loading || sending || selected.length === 0 || friends.length === 0} data-testid={`button-send-room-invites-${roomType}`}>
            <UserPlus size={15} />{sending ? 'Sending…' : `Send invite${selected.length === 1 ? '' : 's'}${selected.length ? ` · ${selected.length}` : ''}`}
          </button>
          <button type="button" className="btn secondary" onClick={() => setOpen(false)}><ArrowLeft size={15} />Back</button>
        </div>
      </section>
    </div>, document.body)}
  </>;
}
