import type { CSSProperties } from 'react';
import './_group.css';
import './trophy-wars-page.css';

type Outcome = 'hit' | 'miss' | 'protect' | 'counter';

const outcomes: Outcome[] = ['hit', 'miss', 'protect', 'counter'];
const labels: Record<Outcome, string> = {
  hit: 'Hit',
  miss: 'Miss',
  protect: 'Protect',
  counter: 'Counter',
};
const descriptions: Record<Outcome, string> = {
  hit: 'Damage the opposing trophy.',
  miss: 'The attack deals no damage.',
  protect: 'Ignore an incoming hit.',
  counter: 'Reflect an incoming hit back.',
};
const colors: Record<Outcome, string> = {
  hit: '#3d9a69',
  miss: '#a84f45',
  protect: '#557eb3',
  counter: '#c39943',
};

function slicesFor(odds: Record<Outcome, number>) {
  let cursor = 0;
  return outcomes.map((outcome) => {
    const start = cursor;
    cursor += odds[outcome];
    return { outcome, start, end: cursor, middle: start + odds[outcome] / 2 };
  });
}

function SpinnerWheel({
  label,
  odds,
  outcome,
}: {
  label: string;
  odds: Record<Outcome, number>;
  outcome: Outcome;
}) {
  const slices = slicesFor(odds);
  const gradient = `conic-gradient(${slices.map((slice) =>
    `${colors[slice.outcome]} ${slice.start}% ${slice.end}%`,
  ).join(', ')})`;

  return (
    <div className="tw-spinner-wheel-column">
      <strong className="tw-spinner-wheel-owner">{label}</strong>
      <div className="tw-spinner-wheel-frame">
        <div
          className="tw-spinner-wheel is-landed"
          role="img"
          aria-label={`${label} spinner. ${slices.map((slice) => `${labels[slice.outcome]} ${Math.round(odds[slice.outcome])} percent`).join(', ')}`}
          style={{ background: gradient }}
        >
          {slices.filter((slice) => odds[slice.outcome] > 0).map((slice) => {
            const radians = (slice.middle * 3.6 - 90) * Math.PI / 180;
            const x = Math.cos(radians) * 32;
            const y = Math.sin(radians) * 32;
            return (
              <span
                className={`tw-spinner-slice ${outcome === slice.outcome ? 'is-result' : ''}`}
                key={slice.outcome}
                style={{ left: `calc(50% + ${x}%)`, top: `calc(50% + ${y}%)` }}
              >
                <strong>{labels[slice.outcome]}</strong>
                <small>{Math.round(odds[slice.outcome])}%</small>
              </span>
            );
          })}
          <span className="tw-spinner-hub">{labels[outcome]}</span>
        </div>
        <span className="tw-spinner-pointer" aria-hidden="true" />
      </div>
    </div>
  );
}

export function PairedSpinner() {
  const spinnerStyle = {
    '--tw-spinner-outline': '#d27b83',
    '--tw-spinner-glow': '#e48a8880',
  } as CSSProperties;

  return (
    <div className="tw-spinner-cover" role="dialog" aria-modal="true" aria-labelledby="tw-spinner-title">
      <section className="tw-spinner-card" style={spinnerStyle}>
        <div className="eyebrow tw-spinner-matchup">TROPHY VS TROPHY · ATTACK + DEFENSE SPIN</div>
        <h2 id="tw-spinner-title">Silver Fox vs Moss Bear</h2>
        <p>The opponent’s attack and your defense are shown together. Both results are already decided by the game.</p>
        <div className="tw-spinner-wheels is-paired">
          <SpinnerWheel
            label="Opponent · Attack"
            odds={{ hit: 40, miss: 30, protect: 15, counter: 15 }}
            outcome="hit"
          />
          <SpinnerWheel
            label="You · Defense"
            odds={{ hit: 20, miss: 40, protect: 25, counter: 15 }}
            outcome="protect"
          />
        </div>
        <div className="tw-spinner-legend" aria-label="What each spinner result does">
          {outcomes.map((outcome) => (
            <div className="tw-spinner-legend-item" key={outcome}>
              <span className="tw-spinner-legend-dot" style={{ backgroundColor: colors[outcome] }} aria-hidden="true" />
              <span><strong>{labels[outcome]}</strong><small>{descriptions[outcome]}</small></span>
            </div>
          ))}
        </div>
        <button type="button" className="tw-button tw-button-primary">Continue</button>
      </section>
    </div>
  );
}
