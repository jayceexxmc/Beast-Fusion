import { useEffect, useState } from 'react';
import { Eye, EyeOff, LoaderCircle } from 'lucide-react';
import { playerErrorMessage } from '@/lib/player-message';
import { loadCustomCardVisibility, setCustomCardVisibility } from '@/lib/ranked-db';
import './custom-card-visibility.css';

export function CustomCardVisibilityControl({
  cardId,
  onChanged,
}: {
  cardId: string;
  onChanged?: (isPublic: boolean) => void;
}) {
  const [canManage, setCanManage] = useState<boolean | null>(null);
  const [isPublic, setIsPublic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    setCanManage(null);
    setError('');
    setNotice('');
    void loadCustomCardVisibility(cardId).then((visibility) => {
      if (!active) return;
      setCanManage(visibility.can_manage);
      setIsPublic(visibility.is_public);
    }).catch((reason) => {
      if (!active) return;
      setCanManage(false);
      setError(playerErrorMessage(reason, 'Could not check this card’s sharing setting.'));
    });
    return () => { active = false; };
  }, [cardId]);

  if (canManage === null) {
    return <section className="custom-card-visibility" aria-label="Custom card sharing">
      <span className="row-sub"><LoaderCircle size={14} className="custom-card-visibility-spinner" /> Checking sharing permissions…</span>
    </section>;
  }
  if (!canManage && !error) return null;

  const changeVisibility = async () => {
    if (busy || !canManage) return;
    const next = !isPublic;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const confirmed = await setCustomCardVisibility(cardId, next);
      setIsPublic(confirmed);
      setNotice(confirmed
        ? 'This custom card is public and may appear in the Bestiary and future shared rewards.'
        : 'This custom card is exclusive to you and excluded from the public Bestiary and future shared rewards. Copies already awarded remain with their current owners.');
      onChanged?.(confirmed);
    } catch (reason) {
      setError(playerErrorMessage(reason, 'Could not change this card’s sharing setting.'));
    } finally {
      setBusy(false);
    }
  };

  return <section className="custom-card-visibility" aria-label="Custom card sharing" data-testid={`panel-custom-card-visibility-${cardId}`}>
    <div className="custom-card-visibility-copy">
      <strong>{canManage ? (isPublic ? 'Public custom card' : 'Exclusive to you') : 'Sharing setting unavailable'}</strong>
      <p>{canManage
        ? isPublic
          ? 'Other players can see this card in the Bestiary, and it may appear in future shared rewards.'
          : 'Only you can see this card in your collection. It is excluded from public pools.'
        : 'Only the card’s creator can change its sharing setting.'}</p>
      {notice && <p className="custom-card-visibility-notice" role="status">{notice}</p>}
      {error && <p className="custom-card-visibility-error" role="alert">{error}</p>}
    </div>
    {canManage && <button
      type="button"
      className="btn secondary custom-card-visibility-button"
      onClick={() => void changeVisibility()}
      disabled={busy}
      data-testid={`button-custom-card-visibility-${cardId}`}
    >
      {busy ? <LoaderCircle size={15} className="custom-card-visibility-spinner" /> : isPublic ? <EyeOff size={15} /> : <Eye size={15} />}
      {busy ? 'Saving…' : isPublic ? 'Make exclusive' : 'Make public'}
    </button>}
  </section>;
}
