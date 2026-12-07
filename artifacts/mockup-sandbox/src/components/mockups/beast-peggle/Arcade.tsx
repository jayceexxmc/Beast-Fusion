import { useMemo, useRef, useState } from 'react';
import './Arcade.css';

type PegKind = 'blue' | 'orange' | 'green' | 'purple' | 'card';
type Peg = { id: number; kind: PegKind; x: number; y: number; cleared: boolean };
type Power = 'marker' | 'cannon' | 'acidifier' | 'shotgun' | 'savior';

const layout: PegKind[] = [
  'blue','blue','orange','blue','green','purple','blue','orange','blue','blue','purple','blue','blue','green',
  'blue','orange','blue','blue','blue','purple','orange','blue','green','blue','blue','blue','orange','blue',
  'purple','blue','orange','blue','blue','green','blue','blue','orange','blue','purple','blue','orange','blue',
  'blue','blue','green','blue','orange','blue','blue','purple','blue','orange','blue','blue','green','blue',
];
const powerInfo: Record<Power, { name: string; sub: string }> = {
  marker: { name: 'Marker', sub: 'Path preview' },
  cannon: { name: 'Cannon', sub: 'Pierce pegs' },
  acidifier: { name: 'Acidifier', sub: 'Clears nearby pegs' },
  shotgun: { name: 'Shotgun', sub: 'Six paths, one ball' },
  savior: { name: 'Savior', sub: 'Protects the next two balls' },
};
const POWER_ORDER: Power[] = ['marker', 'cannon', 'acidifier', 'shotgun', 'savior'];
const pegColors: Record<PegKind, string> = {
  blue: '#55d9ed', orange: '#ff7b4f', green: '#b6ec53', purple: '#c49aff', card: '#ffd363',
};

function initialPegs(): Peg[] {
  return layout.map((kind, i) => {
    const row = Math.floor(i / 7);
    const col = i % 7;
    return {
      id: i,
      kind: i === 34 ? 'card' : kind,
      x: 126 + col * 125 + (row % 2 ? 28 : 0),
      y: 260 + row * 155,
      cleared: false,
    };
  });
}

function angleText(angle: number) {
  const degrees = Math.round(angle * 57.3);
  return degrees === 0 ? 'STRAIGHT' : `${degrees > 0 ? '+' : ''}${degrees}°`;
}

export function Arcade() {
  const [pegs, setPegs] = useState<Peg[]>(initialPegs);
  const [score, setScore] = useState(0);
  const [balls, setBalls] = useState(10);
  const [angle, setAngle] = useState(0.42);
  const [selectedPower, setSelectedPower] = useState<Power>('marker');
  const [charges, setCharges] = useState(0);
  const [shots, setShots] = useState(0);
  const [flightPaths, setFlightPaths] = useState<string[]>([]);
  const [previewPath, setPreviewPath] = useState('');
  const [animating, setAnimating] = useState(false);
  const [message, setMessage] = useState('Set your angle, then send it.');
  const [cardHits, setCardHits] = useState(0);
  const [returns, setReturns] = useState(0);
  const [saviorSaves, setSaviorSaves] = useState(0);
  const shotTimer = useRef<number | undefined>(undefined);

  const remaining = useMemo(() => pegs.filter((peg) => !peg.cleared), [pegs]);
  const oranges = remaining.filter((peg) => peg.kind === 'orange').length;
  const ended = oranges === 0 || balls === 0;
  const bucketX = 500 + Math.sin(shots * 1.43) * 190;

  const reset = () => {
    if (shotTimer.current !== undefined) window.clearTimeout(shotTimer.current);
    shotTimer.current = undefined;
    setPegs(initialPegs());
    setScore(0);
    setBalls(10);
    setAngle(0.42);
    setSelectedPower('marker');
    setCharges(0);
    setShots(0);
    setFlightPaths([]);
    setPreviewPath('');
    setAnimating(false);
    setMessage('Fresh board. Find your angle.');
    setCardHits(0);
    setReturns(0);
    setSaviorSaves(0);
  };

  const createPath = (shotAngle: number, spread = 0) => {
    const startX = 500;
    const startY = 80;
    const velocity = Math.sin(shotAngle + spread) * 5.6;
    let x = startX;
    let y = startY;
    let dx = velocity;
    const points = [`${x},${y}`];
    for (let step = 0; step < 28; step += 1) {
      x += dx * 10;
      y += 35 + step * 1.1;
      if (x < 45 || x > 955) dx *= -1;
      x = Math.max(45, Math.min(955, x));
      points.push(`${x.toFixed(0)},${y.toFixed(0)}`);
      if (y > 1350) break;
    }
    return { path: `M${points.join(' L')}`, endX: x };
  };

  const showMarkerPreview = () => {
    setPreviewPath(createPath(angle).path);
    setMessage('Marker path preview · visual demo');
  };

  const launch = () => {
    if (animating || ended || balls < 1) return;
    const hasCharge = charges > 0;
    const powerFired = hasCharge ? selectedPower : null;
    const spreads = powerFired === 'shotgun' ? [-0.24, -0.145, -0.05, 0.05, 0.145, 0.24] : [0];
    const paths = spreads.map((spread) => createPath(angle, spread).path);
    const { endX } = createPath(angle);
    setFlightPaths(paths);
    setPreviewPath('');
    setAnimating(true);
    setBalls((value) => value - 1);
    if (hasCharge) setCharges((value) => Math.max(0, value - 1));
    if (powerFired === 'savior') setSaviorSaves(2);
    shotTimer.current = window.setTimeout(() => {
      const factor = powerFired === 'acidifier' ? 5 : powerFired === 'cannon' ? 4 : powerFired === 'shotgun' ? 6 : 2;
      const targets = remaining
        .map((peg) => {
          const preferredX = 500 + Math.sin(angle) * 410;
          const targetY = 590 + ((shots * 3) % 4) * 130;
          return { peg, dist: Math.abs(peg.x - preferredX) + Math.abs(peg.y - targetY) * 0.75 };
        })
        .sort((a, b) => a.dist - b.dist)
        .slice(0, factor)
        .map(({ peg }) => peg);
      const hitIds = new Set(targets.map((peg) => peg.id));
      const pointsEarned = targets.reduce((sum, peg) => {
        if (peg.kind === 'blue') return sum + 100;
        if (peg.kind === 'orange') return sum + 250;
        if (peg.kind === 'purple') return sum + 500;
        if (peg.kind === 'card') return sum + 750;
        return sum;
      }, 0);
      const greensHit = targets.filter((peg) => peg.kind === 'green').length;
      const cardsHit = targets.filter((peg) => peg.kind === 'card').length;
      setPegs((current) => current.map((peg) => hitIds.has(peg.id) ? { ...peg, cleared: true } : peg));
      setScore((value) => value + pointsEarned);
      setCharges((value) => value + greensHit);
      if (cardsHit) setCardHits((value) => value + cardsHit);
      const returned = Math.abs(endX - bucketX) < 150;
      if (returned) {
        setBalls((value) => Math.min(20, value + 1));
        setReturns((value) => value + 1);
      } else if (saviorSaves > 0 && powerFired !== 'savior') {
        setBalls((value) => Math.min(20, value + 1));
        setSaviorSaves((value) => Math.max(0, value - 1));
      }
      setShots((value) => value + 1);
      const hitKinds = [...new Set(targets.map((peg) => peg.kind))];
      const hitNotes = [
        hitKinds.includes('blue') && 'blue points',
        hitKinds.includes('orange') && 'orange objective hit',
        hitKinds.includes('green') && `${powerInfo[selectedPower].name} charged`,
        hitKinds.includes('purple') && 'purple bonus',
        cardsHit > 0 && 'animal card target hit',
        returned && 'bucket returned a ball',
        !returned && saviorSaves > 0 && powerFired !== 'savior' && 'Savior protected a ball',
        powerFired && `${powerInfo[powerFired].name} visualized`,
      ].filter(Boolean);
      setMessage(hitNotes.length ? hitNotes.join(' · ') : 'Shot complete · illustrative local result');
      setAnimating(false);
      setFlightPaths([]);
      shotTimer.current = undefined;
    }, 1050);
  };

  return (
    <main className="arcade">
      <header className="arcade-head">
        <div className="arcade-brand">
          <div className="arcade-mark" aria-hidden="true"><span /><span /><span /></div>
          <div>
            <div className="arcade-kicker">BEAST FUSION <i /> ARCADE CHALLENGE</div>
            <h1>Beast <em>Peggle</em></h1>
            <p>One ball. Big bounce energy.</p>
          </div>
        </div>
        <button className="reset-button" type="button" onClick={reset} aria-label="Reset game">
          <span aria-hidden="true">↻</span> Reset
        </button>
      </header>

      <section className="machine" aria-label="Beast Peggle game">
        <div className="demo-notice"><b>VISUAL DEMO</b><span>Illustrative local play only — live game rules and results come from Beast Fusion.</span></div>
        <div className="machine-top">
          <div>
            <div className="machine-label">THE PEGGLE MACHINE <span>•</span> LEVEL 04</div>
            <div className="score-line"><strong>{score.toLocaleString()}</strong><span>DEMO SCORE</span></div>
          </div>
          <div className="ball-counter" aria-label={`${balls} balls remaining`}>
            <span className="ball-caption">BALLS LEFT</span>
            <div className="ball-pips">{Array.from({ length: 20 }, (_, i) => <i key={i} className={i < balls ? 'ready' : ''} />)}</div>
            <strong>{balls}<small> / 20</small></strong>
          </div>
        </div>

        <div className="power-strip">
          <div className="power-heading">
            <span className="power-badge">P</span>
            <div><b>{charges ? `${powerInfo[selectedPower].name} · ${charges} charge${charges === 1 ? '' : 's'}` : `Selected: ${powerInfo[selectedPower].name}`}</b><small>{powerInfo[selectedPower].sub} · green pegs charge this choice</small></div>
          </div>
          <div className="power-choices" role="group" aria-label="Choose a power-up">
            {POWER_ORDER.map((power) => (
              <button key={power} type="button" className={selectedPower === power ? 'chosen' : ''} aria-pressed={selectedPower === power} disabled={shots > 0 || animating} onClick={() => { setSelectedPower(power); setCharges(0); }}>
                <strong>{powerInfo[power].name}</strong><small>{powerInfo[power].sub}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="board-wrap">
          <div className="board-rim">
            <svg className={`peg-board${animating ? ' is-launching' : ''}`} viewBox="0 0 1000 1500" role="img" aria-label="Peg board with blue scoring pegs, orange objective pegs, green power pegs, purple bonus pegs and a card target">
              <defs>
                <linearGradient id="arcade-bg" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#123d52"/><stop offset=".55" stopColor="#102d49"/><stop offset="1" stopColor="#20234c"/></linearGradient>
                <radialGradient id="arcade-light"><stop stopColor="#54d7df" stopOpacity=".24"/><stop offset="1" stopColor="#54d7df" stopOpacity="0"/></radialGradient>
                <pattern id="arcade-dots" width="42" height="42" patternUnits="userSpaceOnUse"><circle cx="4" cy="7" r="1.5" fill="#d9f2ed" opacity=".2"/><circle cx="29" cy="25" r="1" fill="#d9f2ed" opacity=".14"/></pattern>
                <filter id="peg-shadow" x="-80%" y="-80%" width="260%" height="260%"><feDropShadow dx="0" dy="7" stdDeviation="5" floodColor="#061727" floodOpacity=".65"/></filter>
              </defs>
              <rect width="1000" height="1500" rx="42" fill="url(#arcade-bg)"/>
              <rect width="1000" height="1500" rx="42" fill="url(#arcade-light)"/>
              <rect width="1000" height="1500" rx="42" fill="url(#arcade-dots)"/>
              <path d="M500 10 L500 218" stroke="#f6e69e" strokeWidth="5" strokeDasharray="12 18" opacity=".58"/>
              <path d="M500 200 L483 176 M500 200 L517 176" fill="none" stroke="#f6e69e" strokeWidth="6" strokeLinecap="round"/>
              <circle cx="500" cy="79" r="28" fill="#e8fa83" stroke="#fff6c8" strokeWidth="7"/>
              <circle cx="500" cy="79" r="11" fill="#27727a"/>
              <path d="M70 230 Q500 90 930 230" fill="none" stroke="#ffe39a" strokeWidth="3" opacity=".28"/>
              <text x="500" y="165" textAnchor="middle" className="board-title">BOUNCE INTO THE WILD</text>
              {pegs.map((peg) => (
                <g key={peg.id} className={`peg peg-${peg.kind}${peg.cleared ? ' cleared' : ''}`} transform={`translate(${peg.x} ${peg.y})`} filter="url(#peg-shadow)">
                  <circle r={peg.kind === 'orange' ? 19 : peg.kind === 'card' ? 20 : 15} fill={pegColors[peg.kind]} stroke={peg.kind === 'card' ? '#fff2bd' : 'rgba(255,255,255,.8)'} strokeWidth="5"/>
                  <circle cx="-5" cy="-6" r="3.5" fill="#fff" opacity=".85"/>
                  {peg.kind === 'green' && <path d="M-5 1h10M0 -4v10" stroke="#36552d" strokeWidth="2.5" strokeLinecap="round"/>}
                  {peg.kind === 'card' && <path d="M-6 -7h12v14h-12z M-3 -3h6 M-3 0h6" fill="none" stroke="#765329" strokeWidth="1.8"/>}
                </g>
              ))}
              <line x1="45" y1="1448" x2="955" y2="1448" stroke="#d3efe0" strokeWidth="4" opacity=".36"/>
              <g className="moving-bucket" transform={`translate(${bucketX - 500} 0)`}>
                <animateTransform attributeName="transform" type="translate" additive="sum" values="-190 0;190 0;-190 0" dur="4.2s" repeatCount="indefinite"/>
                <path d="M397 1410 Q500 1481 603 1410" fill="#f5dd70" stroke="#102d49" strokeWidth="12" strokeLinecap="round"/>
                <path d="M418 1408 Q500 1459 582 1408" fill="none" stroke="#fff8d4" strokeWidth="7" strokeLinecap="round"/>
                <circle cx="500" cy="1430" r="7" fill="#fa8052"/>
              </g>
              {previewPath && <path className="marker-preview-path" d={previewPath}/>}
              {flightPaths.map((path, index) => <g key={`${path}-${index}`} className="flight-ball"><circle r={flightPaths.length > 1 ? 13 : 21} fill="#fff2b0" stroke="#ff8c4c" strokeWidth="7"><animateMotion dur="1.05s" fill="freeze" path={path}/></circle><circle r={flightPaths.length > 1 ? 4 : 7} fill="#fff"/></g>)}
              <text x="500" y="1384" textAnchor="middle" className="bucket-label">BALL RETURN</text>
            </svg>
          </div>
          <div className="board-meta">
            <span className="objective"><i /> <b>{oranges}</b> orange {oranges === 1 ? 'peg' : 'pegs'} to clear</span>
            <span>{remaining.length} targets remain</span>
          </div>
          <div className="legend" aria-label="Peg key">
            <span><i className="blue" />Blue <b>score</b></span>
            <span><i className="orange" />Orange <b>clear</b></span>
            <span><i className="green" />Green <b>charge</b></span>
            <span><i className="purple" />Purple <b>bonus</b></span>
            <span><i className="card" />Animal card <b>target</b></span>
          </div>
        </div>

        <div className="play-controls">
          <div className="aim-header">
            <div><span className="aim-icon">↗</span><b>Launch angle</b></div>
            <strong>{angleText(angle)}</strong>
          </div>
          <input aria-label="Choose launch angle" type="range" min="-1.2" max="1.2" step="0.01" value={angle} disabled={animating || ended} onChange={(event) => setAngle(Number(event.target.value))}/>
          <div className="angle-labels"><span>LEFT BANK</span><span>STRAIGHT</span><span>RIGHT BANK</span></div>
          <div className="control-bottom">
            <p className="shot-message" aria-live="polite">{message}</p>
            {selectedPower === 'marker' && charges > 0 && <button className="preview-button" type="button" onClick={showMarkerPreview} disabled={animating || ended}>Preview</button>}
            <button className="launch-button" type="button" onClick={ended ? reset : launch} disabled={animating}>
              <span>{ended ? '↻' : animating ? '•' : '↗'}</span>{ended ? 'Play again' : animating ? 'Ball in play…' : 'Launch ball'}
            </button>
          </div>
          <div className="tiny-stats">
            <span>Animal card <b>{cardHits ? 'hit' : 'on board'}</b></span>
            <span>Bucket returns <b>{returns}</b></span>
            <span>Savior protects <b>{saviorSaves} balls</b></span>
          </div>
        </div>
      </section>
      <footer className="arcade-footer"><span>THE RULES, QUICK</span><p>Blue pegs score; clear every orange peg. Green pegs charge the selected power, purple pegs are bonus targets, and the animal card target is optional. The moving bucket can return a ball; Savior separately protects the next two balls.</p></footer>
      {ended && <div className="game-over" role="status">{oranges === 0 ? 'Board cleared!' : 'Run over'} <span>{oranges === 0 ? 'Every orange target is gone.' : `${oranges} orange ${oranges === 1 ? 'peg remains' : 'pegs remain'}.`}</span></div>}
    </main>
  );
}
