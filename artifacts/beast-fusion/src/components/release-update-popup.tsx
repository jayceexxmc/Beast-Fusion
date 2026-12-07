import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { ArrowLeft } from 'lucide-react';
import { claimHomeReleaseUpdate, subscribeAnnouncements, type HomeReleaseUpdate } from '@/lib/announcements-db';
import { isWelcomeGuideSettled, WELCOME_GUIDE_SETTLED_EVENT } from './welcome-guide';
import './bf-modal.css';
import './release-update-popup.css';

function currentPath(location: string) {
  return location.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
}

function anotherModalIsOpen(ownDialog?: HTMLDialogElement | null) {
  return Array.from(document.querySelectorAll<HTMLElement>('dialog[open],[role="dialog"][aria-modal="true"]'))
    .some((dialog) => dialog !== ownDialog);
}

export function ReleaseUpdatePopup({ userId, location }: { userId: string; location: string }) {
  const [update, setUpdate] = useState<HomeReleaseUpdate | null>(null);
  const [error, setError] = useState('');
  const checking = useRef(false);
  const alive = useRef(true);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const activeUpdate = useRef<HomeReleaseUpdate | null>(null);

  const checkForUpdate = useCallback(async () => {
    if (currentPath(location) !== '/' || document.hidden || !isWelcomeGuideSettled(userId)
      || checking.current || activeUpdate.current || anotherModalIsOpen(dialogRef.current)) return;
    checking.current = true;
    try {
      const newest = await claimHomeReleaseUpdate();
      if (alive.current) {
        setError('');
        if (newest) {
          activeUpdate.current = newest;
          setUpdate(newest);
        }
      }
    } catch (e) {
      if (alive.current) setError(playerErrorMessage(e, 'Could not load the latest update.'));
    } finally {
      checking.current = false;
    }
  }, [location, userId]);

  useEffect(() => {
    if (!update) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    let retryTimer: number | undefined;
    const showWhenAvailable = () => {
      if (!dialog || !dialog.isConnected) return;
      if (anotherModalIsOpen(dialog)) {
        retryTimer = window.setTimeout(showWhenAvailable, 200);
        return;
      }
      if (!dialog.open) dialog.showModal();
    };
    showWhenAvailable();
    return () => {
      if (retryTimer != null) window.clearTimeout(retryTimer);
      if (dialog?.open) dialog.close();
      previous?.focus?.();
    };
  }, [update?.update_number, location]);

  useEffect(() => {
    alive.current = true;
    const check = () => { void checkForUpdate(); };
    const onGuideSettled = (event: Event) => {
      if ((event as CustomEvent<{ userId?: string }>).detail?.userId === userId) check();
    };
    const onVisibility = () => { if (!document.hidden) check(); };
    window.addEventListener(WELCOME_GUIDE_SETTLED_EVENT, onGuideSettled);
    window.addEventListener('bf-release-update-published', check);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', onVisibility);
    const unsubscribe = subscribeAnnouncements(check);
    const poll = window.setInterval(check, 60_000);
    check();
    return () => {
      alive.current = false;
      window.removeEventListener(WELCOME_GUIDE_SETTLED_EVENT, onGuideSettled);
      window.removeEventListener('bf-release-update-published', check);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(poll);
      unsubscribe();
    };
  }, [checkForUpdate, userId]);

  const close = () => {
    activeUpdate.current = null;
    setUpdate(null);
    window.setTimeout(() => { void checkForUpdate(); }, 0);
  };
  if (currentPath(location) !== '/') return null;
  if (!update) return error
    ? <div className="notice error release-update-error" role="status" data-testid="notice-release-update">
        The latest site update could not load. <button type="button" className="text-link" onClick={() => { setError(''); void checkForUpdate(); }}>Retry</button>
      </div>
    : null;

  return <dialog ref={dialogRef} className="bf-modal release-update-dialog" aria-modal="true" aria-labelledby="release-update-title"
    onCancel={(event) => { event.preventDefault(); close(); }}
    onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}
    data-testid="dialog-release-update">
    <div className="bf-modal-panel panel">
      <div className="bf-modal-head">
        <h2 id="release-update-title">New update #{update.update_number}</h2>
        <button type="button" className="btn secondary" aria-label="Back to home" onClick={close} data-testid="button-release-update-x"><ArrowLeft size={15} />Back</button>
      </div>
      <div className="bf-modal-body release-update-content">
        <div className="eyebrow release-update-date">{new Date(update.created_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}</div>
        <h3>{update.title}</h3>
        <p className="release-update-copy">{update.body}</p>
      </div>
      <div className="bf-modal-foot release-update-actions">
        <Link href={`/announcements#release-update-${update.update_number}`} className="text-link" onClick={close} data-testid="link-release-update-history">View update history</Link>
        <button type="button" className="btn" onClick={close} autoFocus data-testid="button-release-update-dismiss">Got it</button>
      </div>
    </div>
  </dialog>;
}
