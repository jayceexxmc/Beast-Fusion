import { useCallback, useEffect, useRef, useState } from 'react';
import './raid-critical-callout.css';

export type RaidCriticalNotice = { id: number; damage: number };

export function useRaidCriticalCallout() {
  const [notice, setNotice] = useState<RaidCriticalNotice | null>(null);
  const sequence = useRef(0);
  const timer = useRef<number | null>(null);
  const show = useCallback((damage: number) => {
    if (damage <= 0) return;
    if (timer.current !== null) window.clearTimeout(timer.current);
    const id = ++sequence.current;
    setNotice({ id, damage });
    timer.current = window.setTimeout(() => {
      setNotice(current => current?.id === id ? null : current);
      timer.current = null;
    }, 2800);
  }, []);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);
  return { notice, show };
}

export function RaidCriticalCallout({ notice, testId }: {
  notice: RaidCriticalNotice | null;
  testId: string;
}) {
  if (!notice) return null;
  return <div className="raid-critical-callout" role="status" aria-live="polite" data-testid={testId} key={notice.id}>
    Nice a Critical! {notice.damage.toLocaleString()} Damage
  </div>;
}
