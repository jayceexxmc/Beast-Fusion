import { shouldReduceMotion } from '@/lib/motion-preference';
import { useEffect, useState } from 'react';
import { COIN_TALLY_MS, shouldTally, slotDigitPhaseAt, slotTallyDuration, tallyStart, tallyValueAt } from '@/lib/coin-tally';
import './coin-tally.css';

const reducedMotion = shouldReduceMotion;
const fmt = (n: number, signed: boolean) => `${signed && n > 0 ? '+' : ''}${n}`;

/**
 * Presentation-only rolling coin count. Counts 0 -> value for positive safe integers;
 * zero/negative/reduced-motion render the final value immediately. `receiptKey` identifies
 * the payout so remounts or re-renders never restart the roll.
 */
export function CoinTally({ value, receiptKey, signed = false, suffix = '', prefix = '', duration = COIN_TALLY_MS, className = '', mode = 'slot' }: {
  value: number; receiptKey: string; signed?: boolean; suffix?: string; prefix?: string; duration?: number; className?: string; mode?: 'slot' | 'count';
}) {
  const animate = shouldTally(value) && !reducedMotion();
  const key = `${receiptKey}:${value}`;
  const totalDuration = mode === 'slot' ? slotTallyDuration(value) : duration;
  const [frame, setFrame] = useState(() => {
    if (!animate) return { key, elapsed: totalDuration };
    const now = performance.now();
    const start = tallyStart(`${receiptKey}:${value}`, now);
    return { key, elapsed: now - start };
  });
  const elapsed = animate ? frame.key === key ? frame.elapsed : performance.now() - tallyStart(key, performance.now()) : totalDuration;
  const shown = !animate || mode === 'slot' ? value : tallyValueAt(value, elapsed, duration);
  useEffect(() => {
    if (!animate) { setFrame({ key, elapsed: totalDuration }); return; }
    const start = tallyStart(`${receiptKey}:${value}`, performance.now());
    let raf = 0;
    const tick = () => {
      const t = performance.now() - start;
      setFrame({ key, elapsed: t });
      if (t < totalDuration) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [animate, value, receiptKey, totalDuration, key]);
  const slotDone = elapsed >= totalDuration;
  const rolling = animate && (mode === 'slot' ? !slotDone : shown !== value);
  const finalText = `${prefix}${fmt(value, signed)}${suffix}`;
  if (mode === 'slot' && shouldTally(value)) {
    const digits = String(value);
    return <span className={`coin-tally ${rolling ? 'is-rolling' : ''} ${animate && slotDone ? 'is-landed' : ''} ${className}`}
      role="img" aria-label={finalText} data-testid="coin-tally" data-target={value} data-value={slotDone ? value : 0} data-animating={rolling ? 'true' : 'false'} data-receipt-key={receiptKey}>
      <span aria-hidden="true">{prefix}{signed && value > 0 ? '+' : ''}<span className="coin-tally-digits">{digits.split('').map((digit, index) => {
        const placeFromRight = digits.length - index - 1;
        const phase = animate ? slotDigitPhaseAt(elapsed, placeFromRight) : 'locked';
        return phase === 'rolling'
          ? <span key={`${index}-${digit}`} className="coin-slot-window coin-slot-spinning" data-slot-state="rolling"><span className="coin-slot-reel">{Array.from({ length: 20 }, (_, n) => <i key={n}>{n % 10}</i>)}</span></span>
          : <span key={`${index}-${digit}`} className={`coin-slot-window coin-slot-number${animate && phase === 'locked' ? ' coin-slot-locked' : ''}`} data-slot-state={phase}>{phase === 'idle' ? '0' : digit}</span>;
      })}</span>{suffix}</span>
    </span>;
  }
  const digits = fmt(shown, signed);
  return <span className={`coin-tally ${rolling ? 'is-rolling' : ''} ${animate && !rolling ? 'is-landed' : ''} ${className}`}
    role="img" aria-label={finalText} data-testid="coin-tally" data-target={value} data-value={shown} data-animating={rolling ? 'true' : 'false'} data-receipt-key={receiptKey}>
    <span aria-hidden="true">{prefix}<span className="coin-tally-digits">{digits.split('').map((ch, i) => <span key={`${digits.length - i}`} className="coin-tally-d"><span key={ch} className="coin-tally-c">{ch}</span></span>)}</span>{suffix}</span>
  </span>;
}
