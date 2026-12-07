import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { BookOpen } from 'lucide-react';
import { dismissWelcomeGuide, loadWelcomeGuide } from '@/lib/welcome-guide';
import { HowToPlayDialog } from './how-to-play-dialog';

const OPEN_GUIDE = 'bf:open-how-to-play';
export const WELCOME_GUIDE_SETTLED_EVENT = 'bf-welcome-guide-settled';
const settledGuideUsers = new Set<string>();

export function isWelcomeGuideSettled(userId: string) {
  return settledGuideUsers.has(userId);
}

function markWelcomeGuideSettled(userId: string) {
  settledGuideUsers.add(userId);
  window.dispatchEvent(new CustomEvent(WELCOME_GUIDE_SETTLED_EVENT, { detail: { userId } }));
}

export function HowToPlayButton() {
  return <button type="button" className="btn secondary" data-testid="button-how-to-play"
    onClick={() => window.dispatchEvent(new Event(OPEN_GUIDE))}><BookOpen size={16} />How to play</button>;
}

/** Mounted in the account-keyed shell, never in an individual route. */
export function WelcomeGuide({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const autoPrompt = useRef(false);
  const dismissed = useRef<boolean | null>(null);
  const saving = useRef(false);
  const alive = useRef(true);
  const load = useCallback(async () => {
    try {
      const result = await loadWelcomeGuide();
      if (!alive.current) return;
      dismissed.current = result.dismissed;
      setLoadError(false);
      if (!result.dismissed) { autoPrompt.current = true; setOpen(true); }
      else markWelcomeGuideSettled(userId);
    } catch {
      if (alive.current) { setLoadError(true); markWelcomeGuideSettled(userId); }
    }
  }, [userId]);
  useEffect(() => {
    alive.current = true;
    void load();
    const show = () => {
      autoPrompt.current = dismissed.current === false;
      setError(''); setOpen(true);
    };
    window.addEventListener(OPEN_GUIDE, show);
    return () => { alive.current = false; window.removeEventListener(OPEN_GUIDE, show); };
  }, [userId, load]);
  const close = async () => {
    if (saving.current) return;
    // Previously dismissed guides, including offline manual opens, need no write.
    if (!autoPrompt.current) { setOpen(false); return; }
    saving.current = true; setBusy(true); setError('');
    try {
      await dismissWelcomeGuide();
      if (alive.current) {
        dismissed.current = true;
        autoPrompt.current = false;
        setOpen(false);
        markWelcomeGuideSettled(userId);
      }
    } catch (e) {
      if (alive.current) setError(playerErrorMessage(e, 'Could not save. Please retry.'));
    } finally { saving.current = false; if (alive.current) setBusy(false); }
  };
  return <>
    {loadError && <div className="notice" role="status">The welcome guide could not sync.
      {' '}<button type="button" className="text-link" onClick={() => void load()}>Retry</button></div>}
    {open && <HowToPlayDialog onClose={() => void close()} busy={busy} error={error} />}
  </>;
}
