import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, Check, Clock3, Globe2, LogOut, X } from 'lucide-react';
import { PlayerAvatar } from '@/components/player-avatar';
import { onlineAction } from '@/lib/online-db';
import {
  acknowledgePublicLobbyRequest,
  completePublicLobbyJoin,
  joinPublicComplexLobby,
  publicLobbyRequestState,
  respondToPublicLobbyRequest,
  type PublicLobbyHostResult,
  type PublicLobbyIncomingRequest,
  type PublicLobbyOutgoingRequest,
  type PublicLobbyRequestState,
} from '@/lib/public-lobby-requests-db';
import './public-lobby-request-monitor.css';

export const PUBLIC_ARENA_HOST_ROOM_KEY = 'bf-public-arena-host-room';

function secondsLeft(expiresAt: string) {
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));
}

function playerAvatar(name: string, imageUrl: string | null, borderKey: string | null, hatKey: string | null) {
  return <PlayerAvatar
    name={name}
    imageUrl={imageUrl}
    borderKey={borderKey}
    hatKey={hatKey}
    size={56}
    decorative
    previewable={false}
  />;
}

export function PublicLobbyRequestMonitor({ userId }: { userId: string }) {
  const [, setLocation] = useLocation();
  const [requests, setRequests] = useState<PublicLobbyRequestState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [hiddenDialogKey, setHiddenDialogKey] = useState('');
  const polling = useRef(false);

  const refresh = useCallback(async () => {
    if (polling.current) return;
    polling.current = true;
    try {
      const next = await publicLobbyRequestState();
      setRequests(next);
      setError('');
      if (next.outgoing?.status === 'cancelled') {
        await acknowledgePublicLobbyRequest(next.outgoing.id);
        setRequests((current) => current ? { ...current, outgoing: null } : current);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Room requests could not be checked.');
    } finally {
      polling.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 2000);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    const wake = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
    };
  }, [refresh, userId]);

  useEffect(() => {
    let live = true;
    const keepSimpleLobbyAlive = async () => {
      type StoredRoom = { roomId?: string; ownerId?: string };
      let stored: StoredRoom | null = null;
      try {
        const raw = window.localStorage.getItem(PUBLIC_ARENA_HOST_ROOM_KEY);
        stored = raw ? JSON.parse(raw) as StoredRoom : null;
      } catch {
        window.localStorage.removeItem(PUBLIC_ARENA_HOST_ROOM_KEY);
      }
      if (!stored?.roomId || stored.ownerId !== userId) {
        if (stored?.ownerId && stored.ownerId !== userId) window.localStorage.removeItem(PUBLIC_ARENA_HOST_ROOM_KEY);
        return;
      }
      try {
        const state = await onlineAction('heartbeat', { room_id: stored.roomId });
        if (live && (state?.room?.status !== 'waiting' || state.room.kind !== 'public')) {
          window.localStorage.removeItem(PUBLIC_ARENA_HOST_ROOM_KEY);
        }
      } catch {
        if (live) window.localStorage.removeItem(PUBLIC_ARENA_HOST_ROOM_KEY);
      }
    };
    void keepSimpleLobbyAlive();
    const timer = window.setInterval(() => { void keepSimpleLobbyAlive(); }, 5000);
    return () => { live = false; window.clearInterval(timer); };
  }, [userId]);

  const respond = async (request: PublicLobbyIncomingRequest, decision: 'accept' | 'decline') => {
    setBusy(true);
    setError('');
    try {
      await respondToPublicLobbyRequest(request.id, decision);
      await refresh();
      if (decision === 'accept') {
        setLocation(request.game === 'arena' ? `/online/room/${encodeURIComponent(request.lobby_id)}` : '/complex-match');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not respond to this room request.');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (request: PublicLobbyOutgoingRequest) => {
    setBusy(true);
    setError('');
    try {
      await respondToPublicLobbyRequest(request.id, 'cancel');
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not cancel this room request.');
    } finally {
      setBusy(false);
    }
  };

  const returnToLobby = async (request: PublicLobbyOutgoingRequest) => {
    setBusy(true);
    setError('');
    try {
      if (request.game === 'arena') {
        const result = await onlineAction('join_public', {
          room_id: request.lobby_id,
          deck_id: request.deck_id,
        });
        if (!result?.room?.id) throw new Error('The Arena room is no longer available.');
        await completePublicLobbyJoin(request.id);
        setLocation(`/online/room/${encodeURIComponent(result.room.id)}`);
      } else {
        await joinPublicComplexLobby(request.lobby_id, request.deck_id);
        await completePublicLobbyJoin(request.id);
        setLocation('/complex-match');
      }
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not return to the battle lobby.');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const dismiss = async (request: PublicLobbyOutgoingRequest | PublicLobbyHostResult) => {
    setBusy(true);
    try {
      await acknowledgePublicLobbyRequest(request.id);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const incoming = requests?.incoming[0] ?? null;
  const outgoing = requests?.outgoing ?? null;
  const hostResult = requests?.host_result ?? null;
  const incomingRemaining = incoming ? secondsLeft(incoming.expires_at) : 0;
  const outgoingRemaining = outgoing?.status === 'pending'
    ? secondsLeft(outgoing.expires_at)
    : 0;

  if (incoming && hiddenDialogKey !== `incoming:${incoming.id}`) {
    return <div className="plrm-backdrop" role="presentation">
      <section className="plrm-card" role="dialog" aria-modal="true" aria-labelledby="plrm-incoming-title" data-testid="dialog-public-lobby-incoming">
        <div className="plrm-icon"><Globe2 size={21} /></div>
        <div className="plrm-eyebrow">{incoming.game === 'arena' ? 'Battle Arena' : 'Complex Mode'} · public room</div>
        <h2 id="plrm-incoming-title">A player wants to join</h2>
        <button type="button" className="btn secondary" onClick={() => setHiddenDialogKey(`incoming:${incoming.id}`)} aria-label="Back to lobby"> <ArrowLeft size={15} />Back</button>
        <div className="plrm-player">
          {playerAvatar(incoming.guest_name, incoming.guest_avatar_url, incoming.guest_avatar_border, incoming.guest_avatar_hat)}
          <div><strong>{incoming.guest_name}</strong><span>Ready to join your room</span></div>
        </div>
        <p>Return to the battle lobby and get ready. Accept within <strong>{incomingRemaining}s</strong> or the room will close and the waiting player will be notified.</p>
        {error && <div className="notice error" role="alert">{error}</div>}
        <div className="plrm-actions">
          <button type="button" className="btn secondary" onClick={() => void respond(incoming, 'decline')} disabled={busy} data-testid="button-decline-public-lobby-request"><X size={16} />Decline</button>
          <button type="button" className="btn" onClick={() => void respond(incoming, 'accept')} disabled={busy || incomingRemaining <= 0} data-testid="button-accept-public-lobby-request"><Check size={16} />{busy ? 'Returning…' : 'Accept & return'}</button>
        </div>
      </section>
    </div>;
  }

  if (outgoing?.status === 'pending') {
    return <aside className="plrm-waiting" role="status" data-testid="panel-public-lobby-request-waiting">
      <div className="plrm-waiting-icon"><Clock3 size={17} /></div>
      <div className="plrm-waiting-copy">
        <strong>Waiting for {outgoing.host_name} · {outgoingRemaining}s</strong>
        <span>If the host declines or does not respond in 30 seconds, the room closes and you’ll be notified.</span>
      </div>
      <button type="button" className="btn ghost" onClick={() => setLocation('/minigames?waitingLobby=1')} data-testid="button-play-offline-minigames">Play offline minigames</button>
      <button type="button" className="icon-btn" aria-label="Cancel room request" onClick={() => void cancel(outgoing)} disabled={busy} data-testid="button-cancel-public-lobby-request"><LogOut size={16} /></button>
      {error && <span className="plrm-inline-error" role="alert">{error}</span>}
    </aside>;
  }

  if (outgoing?.status === 'accepted' && hiddenDialogKey !== `outgoing:${outgoing.id}:${outgoing.status}`) {
    return <div className="plrm-backdrop" role="presentation">
      <section className="plrm-card" role="dialog" aria-modal="true" aria-labelledby="plrm-accepted-title" data-testid="dialog-public-lobby-accepted">
        <div className="plrm-icon"><Check size={21} /></div>
        <div className="plrm-eyebrow">Room accepted</div>
        <h2 id="plrm-accepted-title">{outgoing.host_name} is ready</h2>
        <button type="button" className="btn secondary" onClick={() => setHiddenDialogKey(`outgoing:${outgoing.id}:${outgoing.status}`)} aria-label="Back to lobby"><ArrowLeft size={15} />Back</button>
        <div className="plrm-player">
          {playerAvatar(outgoing.host_name, outgoing.host_avatar_url, outgoing.host_avatar_border, outgoing.host_avatar_hat)}
          <div><strong>{outgoing.host_name}</strong><span>Accepted your room request</span></div>
        </div>
        <p>Return to the battle lobby to join and get ready. Your room will stay reserved for you until you join or cancel your request.</p>
        {error && <div className="notice error" role="alert">{error}</div>}
        <div className="plrm-actions">
          <button type="button" className="btn" onClick={() => void returnToLobby(outgoing)} disabled={busy} data-testid="button-return-to-public-lobby">{busy ? 'Joining…' : 'Return & join'}</button>
          <button type="button" className="btn ghost" onClick={() => void cancel(outgoing)} disabled={busy}>Cancel request</button>
        </div>
      </section>
    </div>;
  }

  if (outgoing && ['declined', 'expired'].includes(outgoing.status) && hiddenDialogKey !== `outgoing:${outgoing.id}:${outgoing.status}`) {
    const timedOut = outgoing.status === 'expired';
    return <div className="plrm-backdrop" role="presentation">
      <section className="plrm-card" role="dialog" aria-modal="true" aria-labelledby="plrm-result-title" data-testid="dialog-public-lobby-result">
        <div className="plrm-icon"><X size={21} /></div>
        <div className="plrm-eyebrow">Public room update</div>
        <h2 id="plrm-result-title">{timedOut ? 'The room timed out' : 'The host declined'}</h2>
        <button type="button" className="btn secondary" onClick={() => setHiddenDialogKey(`outgoing:${outgoing.id}:${outgoing.status}`)} aria-label="Back to lobby"><ArrowLeft size={15} />Back</button>
        <div className="plrm-player">
          {playerAvatar(outgoing.host_name, outgoing.host_avatar_url, outgoing.host_avatar_border, outgoing.host_avatar_hat)}
          <div><strong>{outgoing.host_name}</strong><span>{timedOut ? (outgoing.accepted_at ? 'Accepted, but the lobby return window ended' : 'Did not respond within 30 seconds') : 'Could not accept your request'}</span></div>
        </div>
        <p>The public room was closed. You can choose another room or play an offline minigame.</p>
        <div className="plrm-actions">
          <button type="button" className="btn secondary" onClick={() => void dismiss(outgoing)} disabled={busy}>Dismiss</button>
          <button type="button" className="btn" onClick={() => { void dismiss(outgoing); setLocation('/minigames?waitingLobby=1'); }}>Play a minigame</button>
        </div>
      </section>
    </div>;
  }

  if (hostResult && hiddenDialogKey !== `host:${hostResult.id}:${hostResult.status}`) {
    const timedOut = hostResult.status === 'expired';
    return <div className="plrm-backdrop" role="presentation">
      <section className="plrm-card" role="dialog" aria-modal="true" aria-labelledby="plrm-host-result-title" data-testid="dialog-public-lobby-host-result">
        <div className="plrm-icon"><X size={21} /></div>
        <div className="plrm-eyebrow">Public room closed</div>
        <h2 id="plrm-host-result-title">{timedOut ? 'The room request timed out' : 'The player declined'}</h2>
        <button type="button" className="btn secondary" onClick={() => setHiddenDialogKey(`host:${hostResult.id}:${hostResult.status}`)} aria-label="Back to lobby"><ArrowLeft size={15} />Back</button>
        <div className="plrm-player">
          {playerAvatar(hostResult.guest_name, hostResult.guest_avatar_url, hostResult.guest_avatar_border, hostResult.guest_avatar_hat)}
          <div><strong>{hostResult.guest_name}</strong><span>{timedOut ? (hostResult.accepted_at ? 'Accepted, but did not return within 30 seconds' : 'The 30-second response window ended') : 'Declined the room request'}</span></div>
        </div>
        <p>Your public room was dissolved. Create another room whenever you’re ready.</p>
        <div className="plrm-actions"><button type="button" className="btn" onClick={() => void dismiss(hostResult)} disabled={busy}>Dismiss</button></div>
      </section>
    </div>;
  }

  return error ? <div className="plrm-status-error" role="status">Room request status is temporarily unavailable.</div> : null;
}
