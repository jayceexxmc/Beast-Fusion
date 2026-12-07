import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@/components/announcements/modal';
import { playerErrorMessage } from '@/lib/player-message';

export function ArenaForfeitButton({ disabled, onConfirm, testId, online = false }: {
  disabled?: boolean;
  onConfirm: () => Promise<void>;
  testId: string;
  online?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const close = () => { if (!submitting.current) setOpen(false); };
  const confirm = async () => {
    if (disabled || submitting.current) return;
    submitting.current = true; setPending(true); setError('');
    try { await onConfirm(); setOpen(false); }
    catch (cause) { setError(playerErrorMessage(cause, 'Could not forfeit the match. Please try again.')); }
    finally { submitting.current = false; setPending(false); }
  };
  return <>
    <button type="button" className="btn danger bt-forfeit" disabled={disabled || pending} onClick={() => { setError(''); setOpen(true); }} data-testid={testId}>Forfeit</button>
    {open && createPortal(<Modal title="Forfeit this battle?" onClose={close} testId="dialog-arena-forfeit">
      <p>This counts as a loss. <strong>You will receive no rewards: no coins, XP, or reward cards.</strong></p>
      {online && <p>A bot will finish your seat for the other players.</p>}
      <p>Are you sure you want to forfeit?</p>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="row-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end' }}>
        <button type="button" className="btn secondary" data-autofocus disabled={pending} onClick={close} data-testid="button-cancel-arena-forfeit">Keep playing</button>
        <button type="button" className="btn danger" disabled={disabled || pending} onClick={() => void confirm()} data-testid="button-confirm-arena-forfeit">{pending ? 'Forfeiting…' : 'Yes, forfeit'}</button>
      </div>
    </Modal>, document.body)}
  </>;
}

export function ArenaPlayHint() {
  return <p className="bt-play-hint" data-testid="hint-arena-double-tap"><strong>Double-tap a card to play it.</strong> Tap once to select, or use the Lock in button.</p>;
}
