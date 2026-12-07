import type { ReactNode } from 'react';
import { Trophy, Scale, Compass, Flag, Hourglass } from 'lucide-react';
import './result-hero.css';

export type ResultTone = 'win' | 'draw' | 'loss' | 'forfeit' | 'pending';

/** Maps a recorded outcome to a presentation tone. Only a recorded, non-forfeited win celebrates. */
export function resultTone(outcome: string | null | undefined, forfeited?: boolean | null): ResultTone {
  if (forfeited) return 'forfeit';
  if (outcome === 'win') return 'win';
  if (outcome === 'draw') return 'draw';
  if (outcome === 'loss') return 'loss';
  return 'pending';
}

export type ResultHeroProps = {
  tone: ResultTone;
  eyebrow: ReactNode;
  title: ReactNode;
  titleAccent?: ReactNode;
  titleTestId?: string;
  subtitle?: ReactNode;
  /** Real score text from the caller (never computed here). */
  score?: ReactNode;
  scoreLabel?: ReactNode;
  /** Reward pills / level-up status from actual receipts. */
  rewards?: ReactNode;
  /** Extra content inside the hero (e.g. MatchCoinBreakdown). */
  children?: ReactNode;
  actions?: ReactNode;
  testId?: string;
};

const ICONS = { win: Trophy, draw: Scale, loss: Compass, forfeit: Flag, pending: Hourglass };
const STAMP = { win: 'Victory', draw: 'Draw', loss: 'Defeat', forfeit: 'Forfeit', pending: 'Recording' };
const SPARKS = Array.from({ length: 14 }, (_, i) => i);

export function ResultHero({ tone, eyebrow, title, titleAccent, titleTestId, subtitle, score, scoreLabel, rewards, children, actions, testId = 'result-hero' }: ResultHeroProps) {
  const Icon = ICONS[tone];
  return <section className={`rh rh-${tone}`} data-testid={testId} data-tone={tone} aria-labelledby={`${testId}-title`}>
    {tone === 'win' && <div className="rh-sparks" aria-hidden="true" data-testid={`${testId}-celebration`}>
      {SPARKS.map((i) => <span key={i} style={{ ['--i' as string]: i }} />)}
    </div>}
    <div className="rh-body">
      <div className="rh-copy">
        <div className="rh-eyebrow">{eyebrow}</div>
        <h1 id={`${testId}-title`} className="rh-title" data-testid={titleTestId}>{title}{titleAccent && <><br /><span>{titleAccent}</span></>}</h1>
        {subtitle && <p className="rh-sub">{subtitle}</p>}
        {rewards && <div className="rh-rewards" data-testid={`${testId}-rewards`}>{rewards}</div>}
      </div>
      <div className="rh-medal" aria-hidden="true">
        <div className="rh-ring"><Icon size={54} strokeWidth={1.6} /></div>
        <div className="rh-stamp">{STAMP[tone]}</div>
      </div>
    </div>
    {score != null && score !== '' && <div className="rh-score" data-testid={`${testId}-score`}>
      <span className="rh-score-label">{scoreLabel || 'Final score'}</span>
      <strong>{score}</strong>
    </div>}
    {children && <div className="rh-extra">{children}</div>}
    {actions && <div className="rh-actions">{actions}</div>}
  </section>;
}
