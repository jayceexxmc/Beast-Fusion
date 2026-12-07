import { useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link, useLocation } from 'wouter';
import { RotateCcw } from 'lucide-react';
import { startArenaReplay, type ArenaReplaySource } from '@/lib/arena-replay';
import { sendRoomFriendInvite } from '@/lib/room-friend-invites-db';

export function ArenaPlayAgain({ userId, source, ranked, previousOpponents, onStarted, notify }: {
  userId?: string | null; source: ArenaReplaySource; ranked: boolean;
  previousOpponents?: { userId: string; username: string }[];
  onStarted?: () => void;
  notify: (text: string, tone?: 'error' | 'success') => void;
}) {
  const [, navigate] = useLocation();
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const playAgain = async () => {
    if (!userId || locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try {
      const result = await startArenaReplay(userId, source);
      if (result.warning) notify(result.warning, 'error');
      if (source.roomId && result.roomId && previousOpponents?.length) {
        if (result.inviteable) {
          const outcomes = await Promise.allSettled(previousOpponents.map(({ userId: friendId }) =>
            sendRoomFriendInvite('online', result.roomId!, friendId)));
          const sent = outcomes.filter((outcome) => outcome.status === 'fulfilled'
            && (outcome.value.sent || outcome.value.already_sent)).length;
          const failed = outcomes.length - sent;
          notify(
            failed
              ? `New Arena room opened. Invited ${sent} previous opponent${sent === 1 ? '' : 's'}; the rest could not be invited. Only accepted friends can receive these invites.`
              : `New Arena room opened. Invited ${sent} previous opponent${sent === 1 ? '' : 's'}.`,
            failed ? 'error' : 'success',
          );
        } else {
          notify('New quick-match room opened. Quick-match queues cannot send direct rematch invites.', 'error');
        }
      }
      onStarted?.();
      navigate(result.href);
    } catch (e) {
      setError(playerErrorMessage(e, 'The next battle could not be started. Please try again.'));
    } finally {
      locked.current = false; setBusy(false);
    }
  };
  const hasPreviousOpponents = source.roomId && Boolean(previousOpponents?.length);
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <button type="button" className="btn" onClick={() => void playAgain()} disabled={busy || !userId}
      data-testid="button-arena-play-again"><RotateCcw size={15} />{busy ? 'Starting next battle…' : hasPreviousOpponents ? 'Play again · invite previous opponents' : 'Play again · same setup'}</button>
    {error && <div role="alert" className="notice error" data-testid="error-arena-play-again">{error}</div>}
    <Link href={source.roomId ? `/online${ranked ? '?ranked=1' : ''}` : ranked ? '/simple-mode' : '/play'}
      className="text-link" data-testid="link-arena-change-setup">Change setup</Link>
    {source.roomId && <small>New lobby, same settings. Other players need to join again.</small>}
  </div>;
}
