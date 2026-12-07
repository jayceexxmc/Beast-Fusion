import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ArrowLeft, ArrowRight, Gift, Maximize, RefreshCw } from 'lucide-react';

/** Keeps BiblePage mounted: changing reading mode never resets reading rewards. */
export type BibleFullscreenHandle = { open: (trigger?: HTMLElement) => void };
function ReadingRewardCue({ busy, onClaim }: { busy: boolean; onClaim: () => void }) {
  return <div className="bible-reader-reward-ready" data-testid="indicator-bible-reading-claim-ready">
    <span className="bible-reader-reward-copy" role="status" aria-live="polite">
      <Gift size={15} aria-hidden="true" />
      <span>10-minute reading reward ready</span>
    </span>
    <button type="button" className="bible-reader-reward-claim" onClick={onClaim} disabled={busy}
      aria-label="Claim 10-minute Bible reading reward" data-testid="button-bible-reader-claim-ready">
      {busy ? <><RefreshCw size={14} aria-hidden="true" /> Claiming</> : 'Claim'}
    </button>
  </div>;
}

export function BibleFullscreen({
  children, title, previous, next, audioControls, readingKind = 'bible', controlRef,
  rewardReady = false, rewardBusy = false, onClaimReward,
}: {
  children: ReactNode;
  title: string;
  previous?: () => void;
  next?: () => void;
  audioControls?: ReactNode;
  readingKind?: 'bible' | 'devotional';
  controlRef?: Ref<BibleFullscreenHandle>;
  rewardReady?: boolean;
  rewardBusy?: boolean;
  onClaimReward?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const nativeEntered = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const pagePosition = useRef({ x: 0, y: 0 });

  const restoreFocus = () => requestAnimationFrame(() => {
    window.scrollTo(pagePosition.current.x, pagePosition.current.y);
    const target = opener.current?.isConnected ? opener.current : button.current;
    target?.focus({ preventScroll: true });
  });

  const close = () => {
    if (document.fullscreenElement === host.current) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setExpanded(false);
    restoreFocus();
  };
  useEffect(() => {
    if (!expanded) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    button.current?.focus();
    const change = () => {
      if (document.fullscreenElement === host.current) nativeEntered.current = true;
      else if (nativeEntered.current) {
        nativeEntered.current = false;
        setExpanded(false);
        restoreFocus();
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab' && host.current) {
        const targets = Array.from(host.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], select:not(:disabled), [tabindex="0"]',
        ));
        const first = targets[0], last = targets.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('fullscreenchange', change);
    document.addEventListener('keydown', key);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.removeEventListener('fullscreenchange', change);
      document.removeEventListener('keydown', key);
      if (document.fullscreenElement === host.current) void document.exitFullscreen().catch(() => undefined);
      nativeEntered.current = false;
    };
  }, [expanded]);

  const open = (trigger?: HTMLElement) => {
    if (expanded) return;
    opener.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : button.current);
    pagePosition.current = { x: window.scrollX, y: window.scrollY };
    // Commit the portal synchronously so the native API retains click activation.
    flushSync(() => setExpanded(true));
    if (host.current?.requestFullscreen && document.fullscreenEnabled) {
      void host.current.requestFullscreen().catch(() => {
        // The in-app full-window reader remains available on iOS/denied browsers.
      });
    }
  };
  useImperativeHandle(controlRef, () => ({ open }));
  const toolbar = <div className={`bible-fullscreen-toolbar${readingKind === 'devotional' ? ' devotional-reader-toolbar' : ''}`}>
    <strong>{title}</strong>
    {audioControls}
    {readingKind === 'bible' && <div className="bible-fullscreen-steps" role="group" aria-label="Bible chapter navigation">
      <button type="button" className="bible-chapter-step" onClick={previous} disabled={!previous}
        aria-label="Previous chapter" data-testid="button-bible-reader-previous">
        <ArrowLeft size={18} />{!expanded && <span>Previous</span>}
      </button>
      <button type="button" className="bible-chapter-step" onClick={next} disabled={!next}
        aria-label="Next chapter" data-testid="button-bible-reader-next">
        {!expanded && <span>Next</span>}<ArrowRight size={18} />
      </button>
    </div>}
    <button ref={button} type="button" className="bible-chapter-step" onClick={expanded ? close : () => open(button.current ?? undefined)}
      aria-expanded={expanded} data-testid={expanded ? 'button-bible-exit-fullscreen' : 'button-bible-fullscreen'}>
      {expanded ? <ArrowLeft size={18} /> : <Maximize size={18} />}
      {expanded ? 'Back to reader' : 'Full screen'}
    </button>
  </div>;
  const rewardCue = rewardReady && onClaimReward
    ? <ReadingRewardCue busy={rewardBusy} onClaim={onClaimReward} />
    : null;
  return expanded ? createPortal(
    <div ref={host} className="bible-page bible-fullscreen-reader" role="dialog" aria-modal="true" aria-label={readingKind === 'devotional' ? 'Full-screen devotional reader' : 'Full-screen Bible reader'} data-testid="bible-fullscreen-reader">
      {toolbar}<div className="bible-fullscreen-content">{rewardCue}{children}</div>
    </div>, document.body,
  ) : <div className="bible-reader-shell">{toolbar}{rewardCue}{children}</div>;
}
