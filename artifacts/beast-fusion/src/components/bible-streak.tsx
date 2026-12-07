import { Check, Gift } from 'lucide-react';
import type { BibleStreakState, BibleStreakReceipt } from '@/lib/bible-db';
import './bible-streak.css';

export function BibleStreak({ streak, busy, receipt, error, onClaim, placement }: {
  streak?: BibleStreakState; busy: boolean; receipt: BibleStreakReceipt | null;
  error: string; onClaim: () => void; placement: 'top' | 'bottom';
}) {
  if (!streak) return null;
  const claimed = streak.claimed_today || receipt?.claim_date === streak.date;
  return <section className="bible-card bible-streak" aria-label="Daily Bible streak" data-testid={`panel-bible-streak-${placement}`}>
    <div className="bible-card-heading"><Gift size={18} /><h2>Time with the Lord</h2></div>
    <p className="bible-progress-note">Read for one eligible minute each day, then claim that day’s coins and 1 Variant Token.</p>
    {placement === 'top' && <ol className="bible-streak-days" aria-label="Seven-day reward cycle">
      {Array.from({ length: 7 }, (_, i) => i + 1).map(day => <li key={day} className={`${day <= streak.completed_days ? 'done' : ''} ${day === streak.day ? 'current' : ''}`}>
        <span>Day {day}{day <= streak.completed_days && <Check size={12} aria-label="Claimed" />}</span>
        <strong>{(day * 1000).toLocaleString()}</strong><small>coins<br />+1 Variant Token</small>
      </li>)}
    </ol>}
    <p className="bible-progress-note" data-testid={`text-bible-streak-progress-${placement}`}>
      Day {streak.day} · {claimed ? 'Claimed today' : `${streak.seconds}/${streak.required_seconds} eligible seconds`}
    </p>
    <button type="button" className="bible-action bible-claim-action" disabled={busy || claimed || !streak.eligible} onClick={onClaim} data-testid={`button-bible-streak-${placement}`}>
      {busy ? 'Claiming…' : claimed ? 'Claimed · return tomorrow' : `Claim ${streak.coins.toLocaleString()} coins + ${streak.variant_tokens} Variant Token${streak.variant_tokens === 1 ? '' : 's'}`}
    </button>
    {receipt && <p className="bible-progress-note" role="status" data-testid={`text-bible-streak-result-${placement}`}>
      Day {receipt.day} claimed: +{receipt.coins.toLocaleString()} coins{receipt.variant_tokens ? ` · +${receipt.variant_tokens} Variant Token${receipt.variant_tokens === 1 ? '' : 's'}` : ''}.
    </p>}
    {error && <p className="bible-status error" role="alert">{error}</p>}
    <p className="bible-progress-note">Missing a daily claim breaks the streak. Claiming Day 7 completes the cycle; it stays complete until midnight Eastern, then Day 1 begins. Separate from ten-minute reading rewards.</p>
  </section>;
}
