import { useEffect, useRef } from 'react';
import type { DevotionalCompletion } from '@/lib/devotionals-db';

/** Only the bottom-of-text sentinel is observed, including inside the fullscreen scroller. */
export function DevotionalEnd({ completed, busy, error, receipt, onReached }: {
  completed: boolean; busy: boolean; error?: string; receipt?: DevotionalCompletion; onReached: () => void;
}) {
  const marker = useRef<HTMLDivElement>(null), callback = useRef(onReached), fired = useRef(false);
  callback.current = onReached;
  useEffect(() => {
    if (completed || !marker.current) return;
    const observer = new IntersectionObserver(entries => {
      if (!fired.current && document.visibilityState === 'visible' && entries.some(entry => entry.isIntersecting)) {
        fired.current = true; callback.current();
      }
    }, { threshold: .25 });
    const watch = () => { observer.disconnect(); if (document.visibilityState === 'visible' && marker.current) observer.observe(marker.current); };
    watch(); document.addEventListener('visibilitychange', watch);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', watch); };
  }, [completed]);
  return <div ref={marker} className="devotional-end" data-testid="devotional-end">
    {completed ? <p role="status"><strong>Devotional completed.</strong> {receipt
      ? receipt.rewarded === false
        ? 'This reading was completed under an earlier daily AI reward limit and did not grant a bonus.'
        : `Reward recorded: ${receipt.coins.toLocaleString()} coins + ${receipt.account_xp.toLocaleString()} account XP.`
      : 'Rereading is welcome; each devotional rewards you only once.'}</p>
      : busy ? <p role="status">Recording your devotional completion…</p>
        : error ? <div role="alert"><p>{error}</p><button type="button" className="btn secondary" onClick={onReached}>Retry completion</button></div>
          : <p>You’ve reached the end. Your first completion will be recorded automatically.</p>}
  </div>;
}
