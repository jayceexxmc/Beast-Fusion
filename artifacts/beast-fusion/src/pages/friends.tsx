import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { ArrowLeft, Check, Clock3, ExternalLink, Heart, LoaderCircle, Search, UserMinus, UserPlus, Users, X } from 'lucide-react';
import { Link, useSearch } from 'wouter';
import { PlayerAvatar } from '@/components/player-avatar';
import { FriendMessageComposer } from '@/components/friend-message-composer';
import { ProfileCareShowcase } from '@/components/profile-care-showcase';
import { TrophyProfile } from '@/components/trophy-profile';
import { TreasureProfileShowcase } from '@/components/treasures-ui';
import { PublicBfaProfileShowcase } from '@/components/bfa-profile-showcase';
import { PublicFakimalProfileShowcase } from '@/components/fakimal-profile-showcase';
import type { BfaProfileShowcaseEntry } from '@/lib/bfa-profile-showcase-db';
import { DevotionalProfileCount } from '@/components/devotional-progress';
import { cardImageUrl } from '@/lib/beast-db';
import {
  acceptFriendRequest, declineFriendRequest, loadFriendProfile, loadFriendsState,
  removeFriend, sendFriendRequest, type FriendProfile, type FriendRequestRow, type FriendsState,
} from '@/lib/friends-db';
import './friends.css';
import { loadLeaderboardProfile, type LeaderboardProfile } from '@/lib/leaderboard-profiles';
import { isWeeklyMinigame } from '@/lib/minigame-weekly-db';

type Notify = (text: string, tone?: 'error' | 'success') => void;

function FriendAvatar({ profile, size = 48, signedUrl = false }: { profile: Pick<FriendProfile, 'username' | 'avatar_url' | 'avatar_border' | 'avatar_hat'>; size?: number; signedUrl?: boolean }) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (signedUrl) setImage(profile.avatar_url);
    else cardImageUrl(profile.avatar_url).then((url) => { if (active) setImage(url); }).catch(() => { if (active) setImage(null); });
    return () => { active = false; };
  }, [profile.avatar_url, signedUrl]);
  return <PlayerAvatar name={profile.username} imageUrl={image} borderKey={profile.avatar_border} hatKey={profile.avatar_hat} size={size} />;
}

function RequestRow({ request, busy, onAccept, onDecline }: {
  request: FriendRequestRow; busy: boolean; onAccept: () => void; onDecline: () => void;
}) {
  return <div className="friends-row friends-row-with-actions" data-testid={`friend-request-${request.user_id}`}>
    <FriendAvatar profile={request} size={42} />
    <div className="friends-row-copy"><strong>{request.username}</strong><small>Level {request.level} · sent {new Date(request.created_at).toLocaleDateString()}</small></div>
    <div className="friends-row-actions">
      <button className="icon-btn friends-accept" type="button" onClick={onAccept} disabled={busy} aria-label={`Accept ${request.username}'s friend request`} data-testid={`button-friend-accept-${request.user_id}`}><Check size={16} /></button>
      <button className="icon-btn friends-decline" type="button" onClick={onDecline} disabled={busy} aria-label={`Decline ${request.username}'s friend request`} data-testid={`button-friend-decline-${request.user_id}`}><X size={16} /></button>
    </div>
  </div>;
}

export function FriendsPage({ userId, notify }: { userId: string; notify: Notify }) {
  const [state, setState] = useState<FriendsState | null>(null);
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [messageFriend, setMessageFriend] = useState<{ id: string; name: string } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try { setState(await loadFriendsState()); setError(''); }
    catch (e) { setError(playerErrorMessage(e, 'Could not load your friends.')); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { setState(null); void reload(); }, [userId, reload]);
  useEffect(() => {
    const focus = () => { if (document.visibilityState === 'visible') void reload(); };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => { window.removeEventListener('focus', focus); document.removeEventListener('visibilitychange', focus); };
  }, [reload]);

  const submitRequest = async (event: FormEvent) => {
    event.preventDefault();
    if (!username.trim() || busy) return;
    setBusy('send'); setError(''); setFeedback('');
    try {
      const result = await sendFriendRequest(username.trim());
      const messages = {
        sent: `Friend request sent to ${result.username}.`,
        pending: `Your request to ${result.username} is already waiting.`,
        accepted: `You and ${result.username} are now friends.`,
        already_friends: `You are already friends with ${result.username}.`,
      };
      setFeedback(messages[result.status]);
      if (result.status === 'sent') setUsername('');
      await reload();
    } catch (e) { setError(playerErrorMessage(e, 'Could not send the friend request.')); }
    finally { setBusy(''); }
  };

  const resolveRequest = async (action: 'accept' | 'decline', request: FriendRequestRow) => {
    setBusy(request.user_id); setError('');
    try {
      setState(action === 'accept' ? await acceptFriendRequest(request.user_id) : await declineFriendRequest(request.user_id));
      notify(action === 'accept' ? `You and ${request.username} are now friends.` : `Declined ${request.username}'s friend request.`, action === 'accept' ? 'success' : undefined);
    } catch (e) { setError(playerErrorMessage(e, `Could not ${action} that request.`)); }
    finally { setBusy(''); }
  };

  const unfriend = async (friend: FriendProfile) => {
    if (!window.confirm(`Remove ${friend.username} from your friends?`)) return;
    setBusy(friend.user_id); setError('');
    try {
      setState(await removeFriend(friend.user_id));
      notify(`${friend.username} was removed from your friends.`);
    } catch (e) { setError(playerErrorMessage(e, 'Could not remove this friend.')); }
    finally { setBusy(''); }
  };

  return <div className="page-wrap friends-page">
    <div className="friends-heading">
      <div><div className="eyebrow">Player connections · profiles and private mail</div><h1>Friends</h1><p className="subhead">Send a request by username. Current friends can view each other’s profiles, exchange private Inbox messages, and invite each other to supported game rooms.</p></div>
      <Link className="btn ghost" href="/profile"><ArrowLeft size={15} />Back to profile</Link>
    </div>

    <form className="panel friends-add" onSubmit={(event) => void submitRequest(event)}>
      <div className="friends-add-icon"><UserPlus size={20} /></div>
      <div className="friends-add-main"><h2>Add a friend</h2><p className="row-sub">Enter their exact username to send a request.</p>
        <div className="friends-add-controls">
          <label className="friends-search"><Search size={16} /><input className="input" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={24} placeholder="Player username" aria-label="Username to add" data-testid="input-friend-username" /></label>
          <button className="btn" type="submit" disabled={!username.trim() || busy === 'send'} data-testid="button-send-friend-request">{busy === 'send' ? <LoaderCircle className="spin" size={15} /> : <UserPlus size={15} />}Send request</button>
        </div>
        {feedback && <div className="friends-feedback" role="status">{feedback}</div>}
      </div>
    </form>
    {error && <div className="notice error friends-error" role="alert">{error}<button className="btn ghost" type="button" onClick={() => void reload()}>Retry</button></div>}

    <section className="friends-section panel" aria-labelledby="friends-incoming-heading">
      <div className="friends-section-title"><div><div className="eyebrow">Needs your response</div><h2 id="friends-incoming-heading">Requests received</h2></div><span className="friends-count">{state?.incoming.length ?? 0}</span></div>
      {loading ? <div className="loading-shimmer" style={{ height: 56 }} /> : state?.incoming.length
        ? state.incoming.map((request) => <RequestRow key={request.user_id} request={request} busy={busy === request.user_id} onAccept={() => void resolveRequest('accept', request)} onDecline={() => void resolveRequest('decline', request)} />)
        : <p className="row-sub friends-empty"><Clock3 size={15} />No pending requests.</p>}
    </section>

    <section className="friends-section panel" aria-labelledby="friends-list-heading">
      <div className="friends-section-title"><div><div className="eyebrow">Profiles you can open</div><h2 id="friends-list-heading">Your friends</h2></div><span className="friends-count">{state?.friends.length ?? 0}</span></div>
      {loading ? <div className="loading-shimmer" style={{ height: 56 }} /> : state?.friends.length
        ? state.friends.map((friend) => <div className="friends-row friends-row-with-actions" key={friend.user_id} data-testid={`friend-${friend.user_id}`}>
          <FriendAvatar profile={friend} size={46} />
          <div className="friends-row-copy"><strong>{friend.username}</strong><small>Level {friend.level} · {friend.wins} wins</small></div>
          <div className="friends-row-actions">
            <Link className="btn secondary" href={`/friends/profile/${friend.user_id}`} data-testid={`link-friend-profile-${friend.user_id}`}><ExternalLink size={14} />View profile</Link>
            <button type="button" className="btn secondary" onClick={() => setMessageFriend({ id: friend.user_id, name: friend.username })}
              data-testid={`button-message-friend-${friend.user_id}`}>Message</button>
            <button className="icon-btn friends-remove" type="button" onClick={() => void unfriend(friend)} disabled={busy === friend.user_id} aria-label={`Remove ${friend.username}`} data-testid={`button-friend-remove-${friend.user_id}`}><UserMinus size={15} /></button>
          </div>
        </div>)
        : <div className="friends-empty"><Users size={17} /><span>No friends yet. Add someone by username above.</span></div>}
    </section>

    {messageFriend && <FriendMessageComposer recipient={messageFriend} onClose={() => setMessageFriend(null)}
      onSent={() => { setMessageFriend(null); notify('Private message sent.', 'success'); }} />}
    {state?.outgoing.length ? <section className="friends-section panel" aria-labelledby="friends-outgoing-heading">
      <div className="friends-section-title"><div><div className="eyebrow">Waiting for a reply</div><h2 id="friends-outgoing-heading">Requests sent</h2></div><span className="friends-count">{state.outgoing.length}</span></div>
      {state.outgoing.map((request) => <div className="friends-row" key={request.user_id}><FriendAvatar profile={request} size={42} /><div className="friends-row-copy"><strong>{request.username}</strong><small>Request pending</small></div><span className="pill">Sent</span></div>)}
    </section> : null}
  </div>;
}

export function FriendProfilePage({ friendId, publicProfile = false }: { friendId: string; publicProfile?: boolean }) {
  const search = useSearch();
  const publicSearch = publicProfile ? search : '';
  const game = new URLSearchParams(publicSearch).get('game') ?? '';
  const week = new URLSearchParams(publicSearch).get('week');
  const board = game === 'ranked' ? '/ranked' : game === 'youknow' ? '/minigames/youknow-leaderboard' : isWeeklyMinigame(game) ? `/minigames/leaderboard/${game}` : '/minigames';
  const backHref = publicProfile ? `${board}${week && game !== 'ranked' ? `?week=${encodeURIComponent(week)}` : ''}` : '/friends';
  const backLabel = publicProfile ? 'Back to leaderboard' : 'Back to friends';
  const [profile, setProfile] = useState<FriendProfile | LeaderboardProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true); setProfile(null); setError('');
    (publicProfile ? loadLeaderboardProfile(friendId, publicSearch) : loadFriendProfile(friendId)).then((value) => { if (active) setProfile(value); })
      .catch((e: unknown) => { if (active) setError(playerErrorMessage(e, 'This profile is unavailable.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [friendId, publicProfile, publicSearch]);
  const rate = profile?.matches_played ? Math.round(profile.wins / profile.matches_played * 100) : 0;

  if (loading) return <div className="page-wrap"><div className="loading-shimmer" style={{ height: 220 }} /></div>;
  if (!profile) return <div className="page-wrap">
    <div className="friends-heading"><div><div className="eyebrow">{publicProfile ? 'Leaderboard · player profile' : 'Friends · profile access'}</div><h1>Profile unavailable</h1><p className="subhead">{error || (publicProfile ? 'This leaderboard profile is unavailable.' : 'You can only open the profiles of current friends.')}</p></div><Link className="btn ghost" href={backHref}><ArrowLeft size={15} />{backLabel}</Link></div>
  </div>;

  return <div className="page-wrap friends-page friend-profile-page">
    <div className="friends-heading"><div><div className="eyebrow">{publicProfile ? 'Public player profile · game progress' : 'Friend profile · account progress'}</div><h1>{profile.username}</h1><p className="subhead">{publicProfile ? 'Public game progress, selected BFA cards and Fakimals, Care Den pets and featured treasures. Other private cards and account details are not shared.' : 'This profile is visible because you are friends. You can send private Inbox messages from your Friends list.'}</p></div><Link className="btn ghost" href={backHref}><ArrowLeft size={15} />{backLabel}</Link></div>
    <section className="panel friend-profile-card">
      <div className="friend-profile-identity"><FriendAvatar profile={profile} size={76} signedUrl={publicProfile} /><div><div className="eyebrow">Level {profile.level} explorer</div><h2>{profile.username}</h2><p>{profile.total_xp.toLocaleString()} lifetime XP</p></div><Heart size={22} aria-hidden="true" /></div>
      <div className="friends-stats">
        <div><small>Victories</small><strong>{profile.wins.toLocaleString()}</strong></div>
        <div><small>Defeats</small><strong>{profile.losses.toLocaleString()}</strong></div>
        <div><small>Matches</small><strong>{profile.matches_played.toLocaleString()}</strong></div>
        <div><small>Win rate</small><strong>{rate}%</strong></div>
        {'collection_size' in profile && <div><small>Collection</small><strong>{profile.collection_size.toLocaleString()}</strong><span>card copies</span></div>}
      </div>
    </section>
    <ProfileCareShowcase profileId={profile.user_id} />
    <TrophyProfile profileId={profile.user_id} />
    <TreasureProfileShowcase profileId={profile.user_id} />
    <PublicBfaProfileShowcase entries={profile.bfa_graded_cards} />
    <PublicFakimalProfileShowcase entries={profile.fakimal_showcase} />
    <DevotionalProfileCount key={profile.user_id} profileId={profile.user_id} />
  </div>;
}
