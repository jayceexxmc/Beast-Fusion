import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './fakimal-jackpot-celebration.css';

const DURATION_MS = 7000;
// Reduced motion changes the visuals, not the time allowed for the fanfare.
const REDUCED_DURATION_MS = 7000;

// Deterministic pseudo-random sequence so placement is stable per eventKey.
function seeded(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const GOLDS = ['#f6d36b', '#e8b53c', '#fff0b0', '#d99a24'];
const RAINBOW = ['#ff5a6a', '#ffb43e', '#f2e84a', '#46dc8c', '#4cbcff', '#b35cf5'];

function buildScene(key: string, compact: boolean) {
  const r = seeded(key);
  const fireworks = Array.from({ length: compact ? 5 : 7 }, (_, i) => ({
    fromLeft: i % 2 === 0,
    startY: 62 + r() * 26,
    endX: 18 + r() * 64,
    endY: 14 + r() * 52,
    delay: 0.25 + i * 0.85 + r() * 0.25,
    hue: RAINBOW[i % RAINBOW.length],
    sparks: compact ? 14 : 18,
  }));
  const confetti = Array.from({ length: compact ? 56 : 84 }, (_, i) => ({
    left: r() * 100,
    delay: 0.15 + r() * 3.9,
    dur: 2.6 + r() * 1.2,
    drift: (r() - 0.5) * 18,
    spin: 360 + Math.round(r() * 540),
    w: 5 + r() * 5,
    h: 8 + r() * 6,
    color: GOLDS[i % GOLDS.length],
    round: i % 4 === 0,
  }));
  const glitter = Array.from({ length: compact ? 10 : 16 }, (_, i) => ({
    left: 4 + r() * 92,
    top: 6 + r() * 86,
    delay: 1 + r() * 5,
    size: 4 + r() * 5,
    color: RAINBOW[i % RAINBOW.length],
  }));
  return { fireworks, confetti, glitter };
}

function motionReduced() {
  return typeof document !== 'undefined' && document.documentElement.getAttribute('data-motion-effects') === 'reduced';
}

export function FakimalJackpotCelebration({ eventKey, onComplete }: { eventKey: string; onComplete: () => void }) {
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const [reduced] = useState(motionReduced);
  const [compact] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  const [scene] = useState(() => buildScene(eventKey, compact));
  const [done, setDone] = useState(false);

  useEffect(() => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      setDone(true);
      onCompleteRef.current();
    };
    const timer = window.setTimeout(finish, reduced ? REDUCED_DURATION_MS : DURATION_MS);
    const onVisibility = () => { if (document.visibilityState === 'hidden') finish(); };
    document.addEventListener('visibilitychange', onVisibility);
    if (document.visibilityState === 'hidden') finish();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [eventKey, reduced]);

  if (done || typeof document === 'undefined') return null;

  return createPortal(
    <div className={`fjc-root${reduced ? ' is-reduced' : ''}`} data-testid="fakimal-jackpot-celebration">
      <div className="fjc-announce" role="status" aria-live="polite">
        <span className="fjc-announce-kicker">Jackpot</span>
        <strong className="fjc-announce-title">One of One</strong>
        <span className="fjc-announce-sub">The only one in existence is yours.</span>
      </div>
      {!reduced && <div className="fjc-stage" aria-hidden="true">
        {scene.fireworks.map((f, i) => {
          const sx = f.fromLeft ? -4 : 104;
          return <span
            key={`fw${i}`}
            className="fjc-firework"
            style={{
              left: `${f.endX}vw`, top: `${f.endY}vh`,
              '--fjc-dx': `${sx - f.endX}vw`, '--fjc-dy': `${f.startY - f.endY}vh`,
              '--fjc-c': f.hue, animationDelay: `${f.delay}s`,
            } as React.CSSProperties}
          >
            <span className="fjc-rocket" style={{ animationDelay: `${f.delay}s` }} />
            {Array.from({ length: f.sparks }, (_, s) => <i
              key={s}
              className="fjc-spark"
              style={{ '--fjc-a': `${(360 / f.sparks) * s}deg`, animationDelay: `${f.delay + 0.7}s` } as React.CSSProperties}
            />)}
          </span>;
        })}
        {scene.confetti.map((c, i) => <i
          key={`c${i}`}
          className={`fjc-confetti${c.round ? ' is-round' : ''}`}
          style={{
            left: `${c.left}%`, width: c.w, height: c.round ? c.w : c.h, background: c.color,
            animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s`,
            '--fjc-drift': `${c.drift}vw`, '--fjc-spin': `${c.spin}deg`,
          } as React.CSSProperties}
        />)}
        {scene.glitter.map((g, i) => <i
          key={`g${i}`}
          className="fjc-glitter"
          style={{ left: `${g.left}%`, top: `${g.top}%`, width: g.size, height: g.size, background: g.color, animationDelay: `${g.delay}s` }}
        />)}
      </div>}
      {reduced && <div className="fjc-static" aria-hidden="true">
        {scene.glitter.slice(0, 8).map((g, i) => <i key={i} className="fjc-static-dot" style={{ left: `${g.left}%`, top: `${g.top}%`, background: g.color }} />)}
      </div>}
    </div>,
    document.body,
  );
}

export default FakimalJackpotCelebration;
