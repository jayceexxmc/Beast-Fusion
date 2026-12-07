import { useEffect, useState } from 'react';
import type { cardPointPreview } from '@/lib/arena-scoring';
export function CardPointEstimate({ preview, strongestInHand = false }: { preview: ReturnType<typeof cardPointPreview>; strongestInHand?: boolean }) {
  const description = strongestInHand ? `Highest Power in your hand. ${preview.text}` : preview.text;
  return <span className={`arena-card-estimate ${strongestInHand ? 'is-strongest-in-hand' : ''}`} title={preview.text} aria-label={description} data-strongest-in-hand={strongestInHand || undefined}>
    <b>{preview.guaranteed} pts</b>
    {preview.powerGuaranteed > 0
      ? <small className="arena-power-guaranteed">+{preview.powerGuaranteed} Power!</small>
      : preview.conditional > 0 && <small>+{preview.conditional} Power?</small>}
  </span>;
}
import type { PointPart } from '@/lib/arena-scoring';

/** The server's awarded total remains authoritative, including legacy match rules. */
export function BattlePoints({ awarded, parts, compact = false }: { awarded: number; parts: PointPart[]; compact?: boolean }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(0);
    if (!awarded) return;
    const start = window.setTimeout(() => {
      const timer = window.setInterval(() => setShown(old => {
        if (old + 1 >= awarded) window.clearInterval(timer);
        return Math.min(awarded, old + 1);
      }), 280);
      interval = timer;
    }, 450);
    let interval: number | undefined;
    return () => { window.clearTimeout(start); window.clearInterval(interval); };
  }, [awarded]);
  const matchingBreakdown = parts.reduce((n, part) => n + part.points, 0) === awarded;
  const breakdownTitle = matchingBreakdown ? parts.map(part => `${part.label} +${part.points}`).join(' · ') : undefined;
  if (compact) return <span className="arena-point-burst compact" title={breakdownTitle}>
    <strong className="arena-point-total" aria-label={`${awarded} points this turn`}>+{shown}<small> pts</small></strong>
  </span>;
  return <span className="arena-point-burst">
    <span className="arena-point-parts">{matchingBreakdown && parts.map((part, i) => <span key={`${part.label}-${i}`} style={{ animationDelay: `${.4 + i * .45}s` }}>{part.label} +{part.points}</span>)}</span>
    <strong className="arena-point-total" aria-label={`${awarded} points this turn`}>+{shown}<small> points</small></strong>
  </span>;
}
